import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bhAdjust, twoSidedP, binaryBias, discover, memoryNotesFor, type LedgerRow } from '../src/lib/learning/discovery';

// Basit deterministik RNG (mulberry32)
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function poisson(lam: number, u: () => number) {
  const L = Math.exp(-lam); let k = 0; let p = 1;
  do { k++; p *= u(); } while (p > L);
  return k - 1;
}
/** λ'lardan bağımsız Poisson ile skor üretir; olasılıklar aynı modelden → kalibre. */
function probs(lh: number, la: number) {
  const pmf = (l: number, k: number) => Math.exp(-l) * l ** k / [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800][k];
  let h = 0, d = 0, a = 0, o = 0;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const p = pmf(lh, i) * pmf(la, j);
    if (i > j) h += p; else if (i === j) d += p; else a += p;
    if (i + j >= 3) o += p;
  }
  const s = h + d + a;
  return { pH: h / s, pD: d / s, pA: a / s, pO25: o };
}
function makeRows(n: number, seed: number, opts: { leagueId?: number; extraDraw?: number } = {}): LedgerRow[] {
  const u = rng(seed);
  const rows: LedgerRow[] = [];
  for (let i = 0; i < n; i++) {
    const lh = 0.9 + u() * 1.2; const la = 0.6 + u() * 1.0;
    const p = probs(lh, la);
    let hs = poisson(lh, u); let as = poisson(la, u);
    if (opts.extraDraw && u() < opts.extraDraw) as = hs; // beraberliği yapay artır
    rows.push({
      fixtureId: seed * 100000 + i, leagueId: opts.leagueId ?? (i % 4), leagueName: `L${opts.leagueId ?? i % 4}`,
      homeId: 1000 + (i % 40), homeName: `T${i % 40}`, awayId: 1000 + ((i + 7) % 40), awayName: `T${(i + 7) % 40}`,
      kickoff: Date.UTC(2026, 5, 1) + i * 3600_000 * 6,
      ...p, lh, la, hs, as, llModel: null, market: null,
    });
  }
  return rows;
}

test('BH q-değerleri monoton ve p ≤ q', () => {
  const ps = [0.001, 0.04, 0.03, 0.5];
  const q = bhAdjust(ps);
  ps.forEach((p, i) => assert.ok(q[i] >= p));
  assert.ok(Math.abs(q[0] - 0.004) < 1e-9);
  assert.equal(bhAdjust([]).length, 0);
});

test('p-değeri: z=1.96 → ≈0.05', () => {
  assert.ok(Math.abs(twoSidedP(1.96) - 0.05) < 0.001);
  assert.equal(twoSidedP(NaN), 1);
});

test('ikili sapma: kalibre veride etki ≈ 0', () => {
  const s = binaryBias([1, 0, 1, 0], [0.5, 0.5, 0.5, 0.5])!;
  assert.equal(s.effect, 0);
  assert.equal(s.z, 0);
});

test('kalibre veride güçlü bulgu yok (yanlış alarm denetimi)', () => {
  const f = discover(makeRows(3000, 7));
  assert.equal(f.filter((x) => x.strong).length, 0, f.filter((x) => x.strong).map((x) => x.suggestion).join('\n'));
});

test('bir ligde yapay beraberlik fazlası bulunur ve tekrar eder', () => {
  const rows = [...makeRows(2400, 11), ...makeRows(600, 13, { leagueId: 99, extraDraw: 0.15 })];
  const f = discover(rows);
  const hit = f.find((x) => x.segmentType === 'league' && x.segmentKey === '99' && x.metric === 'draw_bias');
  assert.ok(hit, 'bulgu yok');
  assert.ok(hit!.strong, JSON.stringify(hit));
  assert.ok(hit!.effect > 0.05);
  assert.match(hit!.suggestion, /beraberlik/);
  // Güçlü bulgular listenin başında
  assert.equal(f[0].strong, true);
  // Hafıza notu: o ligdeki maç için not döner
  const notes = memoryNotesFor(f, 1, 2, 99);
  assert.ok(notes.some((n) => /beraberlik/.test(n)));
});
