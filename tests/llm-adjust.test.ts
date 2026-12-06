import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeDeviations, applyDeviations, scoreIntel, parseLlmJson, PER_FACTOR } from '../src/lib/engine/llm-adjust';

const base = { home: 0.45, draw: 0.27, away: 0.28, over25: 0.55, btts: 0.52 };
const sum = (p: any) => p.home + p.draw + p.away;

test('JSON ayrıştırma: çevre metni ve bozuk gövde', () => {
  assert.deepEqual(parseLlmJson('işte: {"deviations": []} bitti'), { deviations: [] });
  assert.equal(parseLlmJson('{bozuk'), null);
  assert.equal(parseLlmJson(null), null);
});

test('isimsiz, gerekçesiz, bilinmeyen hedef atılır; faktör sınırı kırpılır', () => {
  const { devs, warnings } = sanitizeDeviations([
    { factor: 'Golcü sakat', target: 'home', delta: -0.2, evidence: 'X dizinden sakat, kadroda yok' },
    { factor: '', target: 'away', delta: 0.03, evidence: 'a' },
    { factor: 'form', target: 'away', delta: 0.03, evidence: '' },
    { factor: 'z', target: 'corners', delta: 0.03, evidence: 'b' },
  ]);
  assert.equal(devs.length, 1);
  assert.equal(devs[0].delta, -PER_FACTOR);
  assert.ok(warnings.includes('clipped_factor:home'));
  assert.equal(warnings.filter((w) => w.startsWith('unnamed')).length, 2);
});

test('en çok 3 faktör', () => {
  const many = Array.from({ length: 5 }, (_, i) => ({ factor: `f${i}`, target: 'home', delta: 0.01, evidence: 'e' }));
  assert.equal(sanitizeDeviations(many).devs.length, 3);
});

test('1X2 sapması: toplam 1, diğerlerinden oranlı alınır, pazar sınırı 0.12', () => {
  const { devs } = sanitizeDeviations([
    { factor: 'a', target: 'away', delta: 0.08, evidence: 'e' },
    { factor: 'b', target: 'away', delta: 0.08, evidence: 'e' },
  ]);
  const out = applyDeviations(base, devs);
  assert.ok(Math.abs(sum(out.final) - 1) < 1e-3);
  assert.ok(Math.abs(out.final.away - 0.40) < 0.002, `away ${out.final.away}`);
  assert.equal(out.applied[1].delta, 0.04, 'ikinci faktör pazar sınırına kırpıldı');
  assert.ok(out.final.home < base.home && out.final.draw < base.draw);
  assert.ok(Math.abs(out.final.home / out.final.draw - base.home / base.draw) < 0.01, 'oranlı');
});

test('Ü/A ve KG ayrı sınırlar, çıpa yoksa atlanır', () => {
  const { devs } = sanitizeDeviations([
    { factor: 'yağmur', target: 'over25', delta: -0.05, evidence: 'e' },
    { factor: 'x', target: 'btts', delta: 0.05, evidence: 'e' },
  ]);
  const out = applyDeviations(base, devs);
  assert.equal(out.final.over25, 0.5);
  assert.equal(out.final.btts, 0.57);
  assert.deepEqual(out.final.home, 0.45);
  const noOu = applyDeviations({ ...base, over25: null }, devs);
  assert.ok(noOu.warnings.includes('no_baseline:over25'));
});

test('sapma yoksa final = çıpa; puanlama ve grade', () => {
  const out = applyDeviations(base, []);
  assert.deepEqual(out.final, base);
  const s = scoreIntel(base, out.final, 0, 2);
  assert.equal(s.result, 'A');
  assert.equal(s.ll_baseline, s.ll_final);
  assert.equal(s.grade, 'partial');
  const better = scoreIntel(base, { ...base, home: 0.37, away: 0.36 }, 0, 2);
  assert.equal(better.grade, 'correct');
  assert.ok(better.ll_final < better.ll_baseline);
  assert.equal(s.brier_ou25_baseline, Math.round(0.55 ** 2 * 1e4) / 1e4);
});
