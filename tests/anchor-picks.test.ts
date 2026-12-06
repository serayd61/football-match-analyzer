import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorFromEngineRow, anchorFromStatAgent, anchorFromMarketModel, pickAnchor, picksFromAnchor, applyAnchor, anchoredBestBet } from '../src/lib/unified-consensus/anchor-picks';

const row = { model_version: 'dc-1.0', p_home: 0.30, p_draw: 0.27, p_away: 0.43, p_over25: 0.58, p_btts_yes: 0.44, lambda_home: 1.2, lambda_away: 1.6 };
const base = () => ({
  matchResult: { prediction: '1', confidence: 62, reasoning: 'llm', scorePrediction: '2-1' },
  overUnder: { prediction: 'Under', confidence: 60, reasoning: 'llm', expectedGoals: 2.1 },
  btts: { prediction: 'Yes', confidence: 55, reasoning: 'llm' },
});

test('motor satırı → seçimler ve güven', () => {
  const a = anchorFromEngineRow(row)!;
  assert.equal(a.source, 'engine');
  const p = picksFromAnchor(a);
  assert.deepEqual(p.matchResult, { prediction: '2', confidence: 43 });
  assert.deepEqual(p.overUnder, { prediction: 'Over', confidence: 58 });
  assert.deepEqual(p.btts, { prediction: 'No', confidence: 56 });
});

test('bozuk motor satırı reddedilir', () => {
  assert.equal(anchorFromEngineRow({ p_home: 0.9, p_draw: 0.9, p_away: 0.1 }), null);
  assert.equal(anchorFromEngineRow({ p_home: null, p_draw: 0.3, p_away: 0.3 }), null);
  assert.equal(anchorFromEngineRow(null), null);
});

test('applyAnchor: üç pazar çıpaya, LLM oyu saklanır, girdi değişmez', () => {
  const pred = base();
  const { predictions, llmVote, changed } = applyAnchor(pred, anchorFromEngineRow(row));
  assert.equal(predictions.matchResult.prediction, '2');
  assert.equal(predictions.overUnder.prediction, 'Over');
  assert.equal(predictions.overUnder.expectedGoals, 2.8);
  assert.equal(predictions.btts.prediction, 'No');
  assert.equal(predictions.matchResult.scorePrediction, '2-1', 'diğer alanlar korunur');
  assert.deepEqual(changed.sort(), ['btts', 'matchResult', 'overUnder']);
  assert.equal(llmVote.overUnder.prediction, 'Under');
  assert.equal(pred.overUnder.prediction, 'Under', 'girdi mutasyona uğramaz');
});

test('piyasa modeli yalnız 1X2 çıpalar; Ü/A ve KG konsensüste kalır', () => {
  const mm = anchorFromMarketModel({ matchResult: { probabilities: { home: 0.55, draw: 0.25, away: 0.20 } } });
  const { predictions, changed } = applyAnchor(base(), mm);
  assert.equal(predictions.matchResult.prediction, '1');
  assert.equal(predictions.matchResult.confidence, 55);
  assert.equal(predictions.overUnder.prediction, 'Under');
  assert.equal(predictions.btts.prediction, 'Yes');
  assert.deepEqual(changed, []);
});

test('çıpa yoksa hiçbir şey değişmez', () => {
  const pred = base();
  const r = applyAnchor(pred, pickAnchor(null, null));
  assert.equal(r.predictions, pred);
  assert.deepEqual(r.changed, []);
});

test('öncelik: motor → Dixon-Coles → piyasa', () => {
  const sa = anchorFromStatAgent({ matchResult: { probabilities: { home: 0.5, draw: 0.3, away: 0.2 } }, groundTruth: { overUnder: { '2.5': { over: 0.4 } }, btts: { yes: 0.6 } }, expectedGoals: { home: 1.3, away: 1.0 } });
  const mm = anchorFromMarketModel({ matchResult: { probabilities: { home: 0.2, draw: 0.3, away: 0.5 } } });
  assert.equal(pickAnchor(anchorFromEngineRow(row), sa, mm)!.source, 'engine');
  assert.equal(pickAnchor(null, sa, mm)!.source, 'dixonColes');
  assert.equal(pickAnchor(null, null, mm)!.source, 'marketModel');
  assert.deepEqual(picksFromAnchor(sa!).overUnder, { prediction: 'Under', confidence: 60 });
});

test('en iyi bahis çıpalı pazarlardan, çekimser 1X2 hariç', () => {
  const { predictions } = applyAnchor(base(), anchorFromEngineRow(row));
  const bb = anchoredBestBet(predictions, { overUnder: true, btts: true })!;
  assert.equal(bb.market, 'Over/Under 2.5');
  assert.equal(bb.selection, 'Over');
  const ab = anchoredBestBet({ ...predictions, matchResult: { ...predictions.matchResult, abstain: true } }, { overUnder: false, btts: false });
  assert.equal(ab, null);
});
