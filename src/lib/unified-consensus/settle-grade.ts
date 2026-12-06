// ============================================================================
// UNIFIED ANALYSIS PUANLAMA — saf (ağ/DB yok, test edilebilir)
// ----------------------------------------------------------------------------
// 2026-12-06: KG karşılaştırması büyük/küçük harfe duyarlıydı ('Yes'/'No' dışı
// her yazım yanlış sayılıyordu). Eylül–Aralık 1.389 satırın ~%55'i küçük harfli
// 'no'/'yes' idi → karnede KG %19,8, gerçek ~%53. Üç pazar da artık aynı
// normalleştirmeden geçer; tanınmayan tahmin null (puanlanmaz) döner.
// ============================================================================

export type MR = '1' | 'X' | '2';
export type OU = 'Over' | 'Under';
export type YN = 'Yes' | 'No';

export function normalizeMR(pred: string | null | undefined): MR | null {
  if (!pred) return null;
  const p = String(pred).toLowerCase().trim();
  if (['1', 'home', 'ev sahibi', 'home_win', 'homewin'].includes(p)) return '1';
  if (['2', 'away', 'deplasman', 'away_win', 'awaywin'].includes(p)) return '2';
  if (['x', 'draw', 'beraberlik', 'tie', 'd'].includes(p)) return 'X';
  if (p.includes('home') && !p.includes('away')) return '1';
  if (p.includes('away') && !p.includes('home')) return '2';
  if (p.includes('draw')) return 'X';
  return null;
}

export function normalizeOU(pred: string | null | undefined): OU | null {
  if (!pred) return null;
  const p = String(pred).toLowerCase().trim();
  if (p.includes('over') || p.includes('üst') || p === 'o') return 'Over';
  if (p.includes('under') || p.includes('alt') || p === 'u') return 'Under';
  return null;
}

export function normalizeYN(pred: string | boolean | null | undefined): YN | null {
  if (pred === true) return 'Yes';
  if (pred === false) return 'No';
  if (!pred) return null;
  const p = String(pred).toLowerCase().trim();
  if (['yes', 'y', 'var', 'evet', 'true', 'btts_yes'].includes(p)) return 'Yes';
  if (['no', 'n', 'yok', 'hayır', 'hayir', 'false', 'btts_no'].includes(p)) return 'No';
  return null;
}

export interface UnifiedGrade {
  actualMatchResult: MR;
  actualOverUnder: OU;
  actualBtts: boolean;
  totalGoals: number;
  matchResultCorrect: boolean | null;
  overUnderCorrect: boolean | null;
  bttsCorrect: boolean | null;
}

export function gradeUnified(
  pred: { match_result_prediction?: string | null; over_under_prediction?: string | null; btts_prediction?: string | boolean | null },
  homeScore: number,
  awayScore: number,
): UnifiedGrade {
  const totalGoals = homeScore + awayScore;
  const actualMatchResult: MR = homeScore > awayScore ? '1' : homeScore < awayScore ? '2' : 'X';
  const actualOverUnder: OU = totalGoals > 2.5 ? 'Over' : 'Under';
  const actualBtts = homeScore > 0 && awayScore > 0;
  const mr = normalizeMR(pred.match_result_prediction);
  const ou = normalizeOU(pred.over_under_prediction);
  const yn = normalizeYN(pred.btts_prediction);
  return {
    actualMatchResult, actualOverUnder, actualBtts, totalGoals,
    matchResultCorrect: mr === null ? null : mr === actualMatchResult,
    overUnderCorrect: ou === null ? null : ou === actualOverUnder,
    bttsCorrect: yn === null ? null : (yn === 'Yes') === actualBtts,
  };
}
