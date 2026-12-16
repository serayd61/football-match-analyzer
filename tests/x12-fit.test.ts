import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyX12, fitX12, X12_IDENTITY, type X12Row } from '../src/lib/learning/x12-fit';
import { autoConfig, x12FromFit, shadowParams, AUTO_X12_DEFAULTS } from '../src/lib/learning/x12-run';

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Model olasılıkları + λ; gerçek sonuç `truth` dönüşümünden örneklenir. */
function synth(n: number, truth: typeof X12_IDENTITY, seed = 7): X12Row[] {
  const u = rng(seed);
  const out: X12Row[] = [];
  for (let i = 0; i < n; i++) {
    const pH = 0.2 + 0.55 * u();
    const pD = 0.18 + 0.12 * u();
    const pA = Math.max(0.03, 1 - pH - pD);
    const s = pH + pD + pA;
    const lh = 0.7 + 1.5 * u(), la = 0.5 + 1.2 * u();
    const x = Math.min(Math.max(lh + la - truth.pivot, -1.5), 1.5);
    const q = applyX12(pH / s, pD / s, pA / s, x, truth);
    const r = u();
    const [hs, as] = r < q[0] ? [2, 1] : r < q[0] + q[1] ? [1, 1] : [0, 1];
    out.push({ pH: pH / s, pD: pD / s, pA: pA / s, lh, la, hs, as });
  }
  return out;
}

test('applyX12: kimlik paritedir, toplam 1', () => {
  const [h, d, a] = applyX12(0.5, 0.3, 0.2, 0.4, X12_IDENTITY);
  assert.ok(Math.abs(h - 0.5) < 1e-12 && Math.abs(d - 0.3) < 1e-12 && Math.abs(a - 0.2) < 1e-12);
  const q = applyX12(0.6, 0.25, 0.15, -0.8, { t: 0.8, h0: 0.1, d0: -0.2, d1: 0.15, pivot: 2.7 });
  assert.ok(Math.abs(q[0] + q[1] + q[2] - 1) < 1e-12);
});

test('fitX12: bilinen sapmayı geri bulur ve log-loss düşer', () => {
  const truth = { t: 0.8, h0: 0.1, d0: -0.2, d1: 0.15, pivot: 2.7 };
  const fit = fitX12(synth(20000, truth), { ridge: 1 });
  assert.ok(Math.abs(fit.t - truth.t) < 0.06, `t=${fit.t}`);
  assert.ok(Math.abs(fit.h0 - truth.h0) < 0.06, `h0=${fit.h0}`);
  assert.ok(Math.abs(fit.d0 - truth.d0) < 0.06, `d0=${fit.d0}`);
  assert.ok(Math.abs(fit.d1 - truth.d1) < 0.08, `d1=${fit.d1}`);
  assert.ok(fit.llFit < fit.llBase);
});

test('fitX12: kalibre veride kimliğe yakın kalır', () => {
  const fit = fitX12(synth(8000, X12_IDENTITY, 11));
  assert.ok(Math.abs(fit.t - 1) < 0.08 && Math.abs(fit.h0) < 0.08 && Math.abs(fit.d0) < 0.08 && Math.abs(fit.d1) < 0.1);
  assert.ok(fit.llBase - fit.llFit < 0.002);
});

test('fitX12: boş veri kimlik döner', () => {
  const fit = fitX12([]);
  assert.equal(fit.n, 0);
  assert.equal(fit.t, 1);
});

test('x12FromFit: az satır ya da önemsiz kazanç → kimlik', () => {
  const cfg = autoConfig({});
  assert.deepEqual(cfg, AUTO_X12_DEFAULTS);
  const base = { t: 0.8, h0: 0.1, d0: -0.2, d1: 0.1, pivot: 2.7, n: 2000, llBase: 1.0, llFit: 0.99, se: [0, 0, 0, 0] as [number, number, number, number], iterations: 4 };
  assert.equal(x12FromFit(base, cfg, 'now').status, 'fitted');
  assert.equal(x12FromFit(base, cfg, 'now').t, 0.8);
  const few = x12FromFit({ ...base, n: 100 }, cfg, 'now');
  assert.equal(few.status, 'identity:few_rows'); assert.equal(few.t, 1); assert.equal(few.d0, 0);
  assert.equal(x12FromFit({ ...base, llFit: 0.9999 }, cfg, 'now').status, 'identity:no_gain');
});

test('shadowParams: kaynak params (calib) birebir taşınır, eski x12 ezilir', () => {
  const src = { rho: -0.1, calib: { ou25: [0.233, 0.44], btts: [0.176, 0.36] }, x12: { t: 0.5 } };
  const p: any = shadowParams(src, { t: 0.9 }, AUTO_X12_DEFAULTS);
  assert.deepEqual(p.calib, src.calib);
  assert.equal(p.rho, -0.1);
  assert.deepEqual(p.x12, { t: 0.9 });
  assert.equal(p.auto_x12.source, 'dc-1.0');
});
