// ============================================================================
// ÇIPA SEÇİMLERİ — AI analizinin 1X2 / Ü-A 2,5 / KG seçimi tek kaynaktan (saf, testli)
// ----------------------------------------------------------------------------
// 2026-12-06 ölçümü (unified_analysis ⨝ engine_predictions, aynı 645 maç):
//   1X2  AI oylaması %50,5  ·  resmi motor %54,0
//   Ü/A  AI %46 (maçların %85'ine "Alt")  ·  motor %59
// Oylamada LLM ajanları sayıca baskın; sonucu modelden kötüye çekiyorlardı.
// Kural: seçim ve güven ÇIPA olasılığından gelir; LLM oyu yalnız kayıt olarak
// (`llmVote`) saklanır ki ileride gölge karşılaştırma yapılabilsin.
// Çıpa önceliği: resmi motor satırı (engine_predictions) → TS Dixon-Coles
// (statAgent, oran harmanlı) → piyasa modeli (YALNIZ 1X2: Ü/A tek taraflı,
// KG güvenilmez — bkz. lib/market-model.ts ölçüm notları).
// Bir pazarın çıpası yoksa o pazar eskisi gibi konsensüsten kalır.
// ============================================================================

export type AnchorSource = 'engine' | 'dixonColes' | 'marketModel';

export interface AnchorProbs {
  source: AnchorSource;
  version?: string | null;
  home: number;
  draw: number;
  away: number;
  over25: number | null;
  bttsYes: number | null;
  expectedGoals: number | null;
}

const ok = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1;

export function anchorFromEngineRow(row: any): AnchorProbs | null {
  if (!row) return null;
  const h = Number(row.p_home), d = Number(row.p_draw), a = Number(row.p_away);
  if (![h, d, a].every(ok)) return null;
  const s = h + d + a;
  if (s < 0.97 || s > 1.03) return null;
  const o = row.p_over25 == null ? null : Number(row.p_over25);
  const b = row.p_btts_yes == null ? null : Number(row.p_btts_yes);
  const lh = Number(row.lambda_home), la = Number(row.lambda_away);
  return {
    source: 'engine', version: row.model_version ?? null,
    home: h / s, draw: d / s, away: a / s,
    over25: ok(o) ? o : null, bttsYes: ok(b) ? b : null,
    expectedGoals: Number.isFinite(lh) && Number.isFinite(la) ? lh + la : null,
  };
}

export function anchorFromStatAgent(sa: any): AnchorProbs | null {
  const p = sa?.matchResult?.probabilities;
  if (!p || ![p.home, p.draw, p.away].every(ok)) return null;
  const gt = sa.groundTruth;
  const o = gt?.overUnder?.['2.5']?.over;
  const b = gt?.btts?.yes;
  const eg = sa.expectedGoals;
  return {
    source: 'dixonColes', home: p.home, draw: p.draw, away: p.away,
    over25: ok(o) ? o : null, bttsYes: ok(b) ? b : null,
    expectedGoals: eg && Number.isFinite(eg.home) && Number.isFinite(eg.away) ? eg.home + eg.away : null,
  };
}

export function anchorFromMarketModel(mm: any): AnchorProbs | null {
  const p = mm?.matchResult?.probabilities;
  if (!p || ![p.home, p.draw, p.away].every(ok)) return null;
  return { source: 'marketModel', home: p.home, draw: p.draw, away: p.away, over25: null, bttsYes: null, expectedGoals: null };
}

export function pickAnchor(...cands: Array<AnchorProbs | null>): AnchorProbs | null {
  return cands.find((c) => c != null) ?? null;
}

const pct = (p: number) => Math.round(Math.min(95, Math.max(20, p * 100)));

export interface PickSet {
  matchResult: { prediction: '1' | 'X' | '2'; confidence: number };
  overUnder: { prediction: 'Over' | 'Under'; confidence: number } | null;
  btts: { prediction: 'Yes' | 'No'; confidence: number } | null;
}

/** Çıpa olasılıkları → seçim + güven (güven = seçilen tarafın olasılığı, %). */
export function picksFromAnchor(a: AnchorProbs): PickSet {
  const mr: Array<['1' | 'X' | '2', number]> = [['1', a.home], ['X', a.draw], ['2', a.away]];
  mr.sort((x, y) => y[1] - x[1]);
  return {
    matchResult: { prediction: mr[0][0], confidence: pct(mr[0][1]) },
    overUnder: a.over25 == null ? null
      : a.over25 >= 0.5 ? { prediction: 'Over', confidence: pct(a.over25) } : { prediction: 'Under', confidence: pct(1 - a.over25) },
    btts: a.bttsYes == null ? null
      : a.bttsYes >= 0.5 ? { prediction: 'Yes', confidence: pct(a.bttsYes) } : { prediction: 'No', confidence: pct(1 - a.bttsYes) },
  };
}

export interface LlmVote {
  matchResult: { prediction: string; confidence: number };
  overUnder: { prediction: string; confidence: number };
  btts: { prediction: string; confidence: number };
}

/**
 * Konsensüs tahminlerini çıpaya bağlar. Dönen `predictions` yeni nesnedir (girdi değişmez);
 * `llmVote` eski oylama sonucudur, `changed` hangi pazarların değiştiğini söyler.
 */
export function applyAnchor<P extends {
  matchResult: { prediction: string; confidence: number; reasoning?: string; [k: string]: any };
  overUnder: { prediction: string; confidence: number; reasoning?: string; expectedGoals?: number; [k: string]: any };
  btts: { prediction: string; confidence: number; reasoning?: string; [k: string]: any };
}>(predictions: P, anchor: AnchorProbs | null): { predictions: P; llmVote: LlmVote; changed: string[] } {
  const llmVote: LlmVote = {
    matchResult: { prediction: predictions.matchResult.prediction, confidence: predictions.matchResult.confidence },
    overUnder: { prediction: predictions.overUnder.prediction, confidence: predictions.overUnder.confidence },
    btts: { prediction: predictions.btts.prediction, confidence: predictions.btts.confidence },
  };
  if (!anchor) return { predictions, llmVote, changed: [] };
  const picks = picksFromAnchor(anchor);
  const tag = anchor.source === 'engine' ? `resmi model${anchor.version ? ` (${anchor.version})` : ''}` : anchor.source === 'dixonColes' ? 'Dixon-Coles' : 'piyasa modeli';
  const changed: string[] = [];
  const out: any = { ...predictions };

  const mrDiff = picks.matchResult.prediction !== String(predictions.matchResult.prediction).toUpperCase();
  if (mrDiff) changed.push('matchResult');
  out.matchResult = {
    ...predictions.matchResult,
    prediction: picks.matchResult.prediction,
    confidence: picks.matchResult.confidence,
    reasoning: `Seçim ${tag} olasılığından (%${picks.matchResult.confidence}).`,
  };
  if (picks.overUnder) {
    if (picks.overUnder.prediction.toLowerCase() !== String(predictions.overUnder.prediction).toLowerCase()) changed.push('overUnder');
    out.overUnder = {
      ...predictions.overUnder,
      prediction: picks.overUnder.prediction,
      confidence: picks.overUnder.confidence,
      reasoning: `Seçim ${tag} olasılığından (%${picks.overUnder.confidence}).`,
      ...(anchor.expectedGoals != null ? { expectedGoals: Math.round(anchor.expectedGoals * 100) / 100 } : {}),
    };
  }
  if (picks.btts) {
    if (picks.btts.prediction.toLowerCase() !== String(predictions.btts.prediction).toLowerCase()) changed.push('btts');
    out.btts = {
      ...predictions.btts,
      prediction: picks.btts.prediction,
      confidence: picks.btts.confidence,
      reasoning: `Seçim ${tag} olasılığından (%${picks.btts.confidence}).`,
    };
  }
  return { predictions: out as P, llmVote, changed };
}

/** En iyi bahis: çıpalı pazarlar arasında en yüksek güven (çekimser 1X2 hariç). */
export function anchoredBestBet(
  predictions: { matchResult: { prediction: string; confidence: number; abstain?: boolean }; overUnder: { prediction: string; confidence: number }; btts: { prediction: string; confidence: number } },
  anchored: { overUnder: boolean; btts: boolean },
) {
  const bets = [
    ...(predictions.matchResult.abstain ? [] : [{ market: 'Match Result', selection: predictions.matchResult.prediction, confidence: predictions.matchResult.confidence }]),
    ...(anchored.overUnder ? [{ market: 'Over/Under 2.5', selection: predictions.overUnder.prediction, confidence: predictions.overUnder.confidence }] : []),
    ...(anchored.btts ? [{ market: 'BTTS', selection: predictions.btts.prediction, confidence: predictions.btts.confidence }] : []),
  ];
  if (!bets.length) return null;
  bets.sort((a, b) => b.confidence - a.confidence);
  const best = bets[0];
  return {
    market: best.market,
    selection: best.selection,
    confidence: best.confidence,
    value: (best.confidence >= 70 ? 'high' : best.confidence >= 60 ? 'medium' : 'low') as 'low' | 'medium' | 'high',
    reasoning: `${best.market}: model olasılığı %${best.confidence}`,
    recommendedStake: (best.confidence >= 75 ? 'high' : best.confidence >= 65 ? 'medium' : 'low') as 'low' | 'medium' | 'high',
  };
}
