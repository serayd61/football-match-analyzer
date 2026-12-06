import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeUnified, normalizeYN, normalizeMR, normalizeOU } from '../src/lib/unified-consensus/settle-grade';

test('KG: büyük/küçük harften bağımsız (2026-12-06 hatası)', () => {
  for (const p of ['no', 'No', 'NO', ' no ']) assert.equal(gradeUnified({ btts_prediction: p }, 1, 0).bttsCorrect, true, p);
  for (const p of ['yes', 'Yes', 'YES']) assert.equal(gradeUnified({ btts_prediction: p }, 2, 1).bttsCorrect, true, p);
  assert.equal(gradeUnified({ btts_prediction: 'no' }, 2, 1).bttsCorrect, false);
  assert.equal(gradeUnified({ btts_prediction: 'yes' }, 0, 0).bttsCorrect, false);
});

test('tanınmayan ya da boş tahmin puanlanmaz (null)', () => {
  const g = gradeUnified({ btts_prediction: 'maybe', over_under_prediction: '', match_result_prediction: null }, 1, 1);
  assert.equal(g.bttsCorrect, null);
  assert.equal(g.overUnderCorrect, null);
  assert.equal(g.matchResultCorrect, null);
});

test('1X2 ve Ü/A eski davranışı korur', () => {
  assert.equal(normalizeMR('home'), '1');
  assert.equal(normalizeMR('AWAY'), '2');
  assert.equal(normalizeMR('Draw'), 'X');
  assert.equal(normalizeOU('under'), 'Under');
  assert.equal(normalizeOU('Over 2.5'), 'Over');
  const g = gradeUnified({ match_result_prediction: 'home', over_under_prediction: 'under' }, 2, 1);
  assert.equal(g.matchResultCorrect, true);
  assert.equal(g.overUnderCorrect, false);
  assert.equal(g.actualOverUnder, 'Over');
  assert.equal(g.totalGoals, 3);
});

test('boolean KG tahmini de kabul edilir', () => {
  assert.equal(normalizeYN(true), 'Yes');
  assert.equal(normalizeYN(false), 'No');
});
