// ============================================================================
// KEŞİF AJANI — saf fonksiyonlar (DB yok, ağ yok; birim testli)
// ----------------------------------------------------------------------------
// Tahmin defterindeki (sonuçlanmış tahminler) SİSTEMATİK hataları bulur:
//   1. Sonuç sapması   : bir segmentte ev/beraberlik/deplasman gerçekte modelin
//                        verdiğinden sık mı/seyrek mi? z = Σ(y−p)/√Σp(1−p)
//                        (model kalibre ise bu z standart normaldir — tam test).
//   2. Ü2.5 sapması    : aynı test, p = p_over25.
//   3. Gol sapması     : gerçek gol − beklenen gol (λ). SE ampirik (aşırı yayılım
//                        Poisson varsayımını bozar; ampirik SE daha temkinli).
//   4. Piyasa farkı    : model log-loss − kapanış piyasası log-loss (pozitif =
//                        piyasa daha iyi). Eşleştirilmiş, ampirik SE.
//   5. Takım hafızası  : takımın attığı/yediği gol − modelin beklediği.
//
// Segmentler: genel, lig, favori gücü, beklenen gol bandı, sezon dönemi, takım.
// Çoklu test: Benjamini–Hochberg (q ≤ 0.05) + asgari etki büyüklüğü. Ayrıca
// "tekrar" kontrolü: aynı etki segmentin EN YENİ üçte birinde de aynı yönde mi?
// Yalnız q ≤ 0.05, etki eşiği aşılmış VE tekrar eden bulgu "güçlü" sayılır.
//
// Bulgular kendi başına modeli DEĞİŞTİRMEZ: öneri olarak yazılır, gölge sürümle
// denenir, haftalık kapı (≥600 eşleşme, ΔLL CI) karar verir.
// ============================================================================

export interface LedgerRow {
  fixtureId: number;
  leagueId: number;
  leagueName: string;
  homeId: number;
  homeName: string;
  awayId: number;
  awayName: string;
  kickoff: number; // ms
  pH: number; pD: number; pA: number;
  pO25: number | null;
  lh: number | null; la: number | null;
  hs: number; as: number;
  llModel: number | null;
  market: { h: number; d: number; a: number } | null; // kapanış, marjı alınmış
}

export type Metric =
  | 'home_bias' | 'draw_bias' | 'away_bias'
  | 'over25_bias' | 'goals_bias'
  | 'market_gap'
  | 'team_attack' | 'team_defense';

export type SegmentType = 'all' | 'league' | 'fav_band' | 'xg_band' | 'season_phase' | 'team';

export interface Finding {
  segmentType: SegmentType;
  segmentKey: string;
  segmentLabel: string;
  metric: Metric;
  n: number;
  observed: number;
  expected: number;
  effect: number;
  se: number;
  z: number;
  p: number;
  q: number;
  recentN: number;
  recentEffect: number | null;
  replicated: boolean;
  strong: boolean;
  suggestion: string;
}

export interface DiscoveryOptions {
  minN?: number;          // segment başına asgari maç (takım hariç)
  minTeamN?: number;      // takım başına asgari maç
  qMax?: number;          // BH eşiği
  minProbEffect?: number; // olasılık sapması eşiği (ör. 0.03 = 3 puan)
  minGoalEffect?: number; // maç başı gol sapması eşiği
  minTeamGoalEffect?: number;
  minMarketGap?: number;  // log-loss farkı eşiği
}

const DEF: Required<DiscoveryOptions> = {
  minN: 150,
  minTeamN: 25,
  qMax: 0.05,
  minProbEffect: 0.03,
  minGoalEffect: 0.15,
  minTeamGoalEffect: 0.25,
  minMarketGap: 0.02,
};

const r4 = (x: number) => Math.round(x * 10000) / 10000;

// ---------------------------------------------------------------------------
// İstatistik yardımcıları
// ---------------------------------------------------------------------------

/** Standart normal CDF (Abramowitz–Stegun 7.1.26, hata < 1.5e-7). */
export function normCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t
    * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

export function twoSidedP(z: number): number {
  if (!Number.isFinite(z)) return 1;
  return Math.min(1, 2 * (1 - normCdf(Math.abs(z))));
}

/** Benjamini–Hochberg q-değerleri (girdi sırasıyla). */
export function bhAdjust(ps: number[]): number[] {
  const m = ps.length;
  if (!m) return [];
  const idx = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const q = new Array<number>(m);
  let min = 1;
  for (let k = m - 1; k >= 0; k--) {
    const [p, i] = idx[k];
    min = Math.min(min, (p * m) / (k + 1));
    q[i] = Math.min(1, min);
  }
  return q;
}

interface Stat { n: number; observed: number; expected: number; effect: number; se: number; z: number }

/** İkili sonuç kalibrasyon testi: y ∈ {0,1}, p model olasılığı. */
export function binaryBias(ys: number[], ps: number[]): Stat | null {
  const n = ys.length;
  if (!n) return null;
  let sy = 0, sp = 0, v = 0;
  for (let i = 0; i < n; i++) { sy += ys[i]; sp += ps[i]; v += ps[i] * (1 - ps[i]); }
  if (v <= 0) return null;
  const se = Math.sqrt(v) / n;
  const effect = (sy - sp) / n;
  return { n, observed: sy / n, expected: sp / n, effect, se, z: effect / se };
}

/** Ortalama fark testi (ampirik SE): d_i = gözlenen − beklenen. */
export function meanDiff(obs: number[], exp: number[]): Stat | null {
  const n = obs.length;
  if (n < 2) return null;
  let so = 0, se_ = 0;
  const d = new Array<number>(n);
  for (let i = 0; i < n; i++) { d[i] = obs[i] - exp[i]; so += obs[i]; se_ += exp[i]; }
  const mean = d.reduce((a, b) => a + b, 0) / n;
  const variance = d.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
  const se = Math.sqrt(variance / n);
  if (!(se > 0)) return null;
  return { n, observed: so / n, expected: se_ / n, effect: mean, se, z: mean / se };
}

// ---------------------------------------------------------------------------
// Segmentler
// ---------------------------------------------------------------------------

export function favBand(r: LedgerRow): string {
  const m = Math.max(r.pH, r.pD, r.pA);
  if (m < 0.4) return '<40';
  if (m < 0.5) return '40-50';
  if (m < 0.6) return '50-60';
  if (m < 0.7) return '60-70';
  return '70+';
}

export function xgBand(r: LedgerRow): string | null {
  if (r.lh == null || r.la == null) return null;
  const t = r.lh + r.la;
  if (t < 2.2) return '<2.2';
  if (t < 2.6) return '2.2-2.6';
  if (t < 3.0) return '2.6-3.0';
  return '3.0+';
}

/** Sezon dönemi (Avrupa takvimi; güney yarımküre ligleri için kaba). */
export function seasonPhase(r: LedgerRow): string {
  const m = new Date(r.kickoff).getUTCMonth() + 1;
  if (m >= 6 && m <= 8) return 'yaz/başlangıç';
  if (m >= 9 && m <= 11) return 'sonbahar';
  if (m === 12 || m <= 2) return 'kış';
  return 'bahar/son';
}

const FAV_LABEL: Record<string, string> = {
  '<40': 'net favori yok (<%40)', '40-50': 'favori %40-50', '50-60': 'favori %50-60',
  '60-70': 'favori %60-70', '70+': 'büyük favori (%70+)',
};

function groupBy<T>(xs: T[], key: (x: T) => string | null): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    if (k == null) continue;
    const arr = m.get(k);
    if (arr) arr.push(x); else m.set(k, [x]);
  }
  return m;
}

// ---------------------------------------------------------------------------
// Metrikler
// ---------------------------------------------------------------------------

type RowTest = (rows: LedgerRow[]) => Stat | null;

const outcomeTest = (o: 'H' | 'D' | 'A'): RowTest => (rows) => {
  const ys = rows.map((r) => (o === 'H' ? r.hs > r.as : o === 'D' ? r.hs === r.as : r.hs < r.as) ? 1 : 0);
  const ps = rows.map((r) => (o === 'H' ? r.pH : o === 'D' ? r.pD : r.pA));
  return binaryBias(ys, ps);
};

const over25Test: RowTest = (rows) => {
  const rs = rows.filter((r) => r.pO25 != null);
  return binaryBias(rs.map((r) => (r.hs + r.as >= 3 ? 1 : 0)), rs.map((r) => r.pO25 as number));
};

const goalsTest: RowTest = (rows) => {
  const rs = rows.filter((r) => r.lh != null && r.la != null);
  return meanDiff(rs.map((r) => r.hs + r.as), rs.map((r) => (r.lh as number) + (r.la as number)));
};

/** Piyasa log-loss'u (gerçekleşen sonucun piyasa olasılığı). */
export function marketLogLoss(r: LedgerRow): number | null {
  if (!r.market) return null;
  const p = r.hs > r.as ? r.market.h : r.hs === r.as ? r.market.d : r.market.a;
  if (!(p > 0)) return null;
  return -Math.log(Math.min(1 - 1e-6, Math.max(1e-6, p)));
}

const marketGapTest: RowTest = (rows) => {
  const obs: number[] = []; const exp: number[] = [];
  for (const r of rows) {
    const lm = marketLogLoss(r);
    if (lm == null || r.llModel == null) continue;
    obs.push(r.llModel); exp.push(lm);
  }
  return meanDiff(obs, exp);
};

const METRICS: { metric: Metric; test: RowTest; kind: 'prob' | 'goal' | 'market' }[] = [
  { metric: 'home_bias', test: outcomeTest('H'), kind: 'prob' },
  { metric: 'draw_bias', test: outcomeTest('D'), kind: 'prob' },
  { metric: 'away_bias', test: outcomeTest('A'), kind: 'prob' },
  { metric: 'over25_bias', test: over25Test, kind: 'prob' },
  { metric: 'goals_bias', test: goalsTest, kind: 'goal' },
  { metric: 'market_gap', test: marketGapTest, kind: 'market' },
];

// ---------------------------------------------------------------------------
// Öneri metni (Türkçe; kullanıcı/LLM bağlamı için)
// ---------------------------------------------------------------------------

function pct(x: number) { return `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)} puan`; }
function gl(x: number) { return `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} gol`; }

export function suggestionFor(metric: Metric, label: string, effect: number): string {
  switch (metric) {
    case 'home_bias': return `${label}: ev sahibi galibiyeti modelin verdiğinden ${pct(effect)} ${effect > 0 ? 'daha sık' : 'daha seyrek'}. Aday: ev avantajı ayarı (gölge).`;
    case 'draw_bias': return `${label}: beraberlik ${pct(effect)} ${effect > 0 ? 'eksik' : 'fazla'} tahmin ediliyor. Aday: beraberlik/ρ ayarı (gölge).`;
    case 'away_bias': return `${label}: deplasman galibiyeti ${pct(effect)} ${effect > 0 ? 'daha sık' : 'daha seyrek'}. Aday: ev avantajı ayarı (gölge).`;
    case 'over25_bias': return `${label}: 2.5 üst ${pct(effect)} ${effect > 0 ? 'eksik' : 'fazla'} tahmin ediliyor. Aday: gol seviyesi ayarı (gölge).`;
    case 'goals_bias': return `${label}: maç başı gol, beklenenden ${gl(effect)}. Aday: lig gol seviyesi ayarı (gölge).`;
    case 'market_gap': return effect > 0
      ? `${label}: kapanış piyasası modelden iyi (log-loss farkı ${effect.toFixed(3)}). Aday: bu segmentte piyasa harmanı/eksik bilgi araştırması.`
      : `${label}: model kapanış piyasasından iyi (log-loss farkı ${effect.toFixed(3)}). Bu segmentte model güvenilir.`;
    case 'team_attack': return `${label}: takım beklenenden ${gl(effect)} ${effect > 0 ? 'fazla' : 'az'} atıyor. Maç analizinde hafıza notu.`;
    case 'team_defense': return `${label}: takım beklenenden ${gl(effect)} ${effect > 0 ? 'fazla' : 'az'} yiyor. Maç analizinde hafıza notu.`;
  }
}

// ---------------------------------------------------------------------------
// Ana tarama
// ---------------------------------------------------------------------------

interface RawFinding extends Omit<Finding, 'q' | 'strong'> { kind: 'prob' | 'goal' | 'market' | 'team' }

/** Segmentin en yeni üçte birindeki etki (tekrar kontrolü). */
function recentSlice(rows: LedgerRow[]): LedgerRow[] {
  const sorted = [...rows].sort((a, b) => a.kickoff - b.kickoff);
  return sorted.slice(Math.floor((sorted.length * 2) / 3));
}

function replicatedOf(stat: Stat, recent: Stat | null): boolean {
  if (!recent || recent.n < 30) return false;
  if (Math.sign(recent.effect) !== Math.sign(stat.effect)) return false;
  return twoSidedP(recent.z) < 0.2; // yön aynı ve yeni dilimde de zayıf da olsa kanıt
}

function evaluate(
  segType: SegmentType, key: string, label: string, rows: LedgerRow[], out: RawFinding[],
) {
  for (const m of METRICS) {
    const stat = m.test(rows);
    if (!stat || stat.n < 30) continue;
    const recent = m.test(recentSlice(rows));
    out.push({
      segmentType: segType, segmentKey: key, segmentLabel: label, metric: m.metric, kind: m.kind,
      n: stat.n, observed: r4(stat.observed), expected: r4(stat.expected), effect: r4(stat.effect),
      se: r4(stat.se), z: r4(stat.z), p: twoSidedP(stat.z),
      recentN: recent?.n ?? 0, recentEffect: recent ? r4(recent.effect) : null,
      replicated: replicatedOf(stat, recent),
      suggestion: suggestionFor(m.metric, label, stat.effect),
    });
  }
}

/** Takım hafızası: takımın attığı/yediği gol − modelin o takıma verdiği λ. */
function evaluateTeams(rows: LedgerRow[], minTeamN: number, out: RawFinding[]) {
  type Obs = { kickoff: number; scored: number; expScored: number; conceded: number; expConceded: number };
  const byTeam = new Map<number, { name: string; obs: Obs[] }>();
  const add = (id: number, name: string, o: Obs) => {
    const e = byTeam.get(id);
    if (e) e.obs.push(o); else byTeam.set(id, { name, obs: [o] });
  };
  for (const r of rows) {
    if (r.lh == null || r.la == null) continue;
    add(r.homeId, r.homeName, { kickoff: r.kickoff, scored: r.hs, expScored: r.lh, conceded: r.as, expConceded: r.la });
    add(r.awayId, r.awayName, { kickoff: r.kickoff, scored: r.as, expScored: r.la, conceded: r.hs, expConceded: r.lh });
  }
  for (const [id, { name, obs }] of byTeam) {
    if (obs.length < minTeamN) continue;
    const sorted = [...obs].sort((a, b) => a.kickoff - b.kickoff);
    const recent = sorted.slice(Math.floor((sorted.length * 2) / 3));
    for (const metric of ['team_attack', 'team_defense'] as const) {
      const o = (x: Obs) => (metric === 'team_attack' ? x.scored : x.conceded);
      const e = (x: Obs) => (metric === 'team_attack' ? x.expScored : x.expConceded);
      const stat = meanDiff(obs.map(o), obs.map(e));
      if (!stat) continue;
      const rs = meanDiff(recent.map(o), recent.map(e));
      out.push({
        segmentType: 'team', segmentKey: String(id), segmentLabel: name, metric, kind: 'team',
        n: stat.n, observed: r4(stat.observed), expected: r4(stat.expected), effect: r4(stat.effect),
        se: r4(stat.se), z: r4(stat.z), p: twoSidedP(stat.z),
        recentN: rs?.n ?? 0, recentEffect: rs ? r4(rs.effect) : null,
        replicated: !!rs && rs.n >= 8 && Math.sign(rs.effect) === Math.sign(stat.effect) && twoSidedP(rs.z) < 0.3,
        suggestion: suggestionFor(metric, name, stat.effect),
      });
    }
  }
}

export function discover(rows: LedgerRow[], opts: DiscoveryOptions = {}): Finding[] {
  const o = { ...DEF, ...opts };
  const raw: RawFinding[] = [];

  evaluate('all', 'all', 'Tüm ligler', rows, raw);

  for (const [k, rs] of groupBy(rows, (r) => String(r.leagueId))) {
    if (rs.length >= o.minN) evaluate('league', k, rs[0].leagueName || `Lig ${k}`, rs, raw);
  }
  for (const [k, rs] of groupBy(rows, favBand)) {
    if (rs.length >= o.minN) evaluate('fav_band', k, FAV_LABEL[k] ?? k, rs, raw);
  }
  for (const [k, rs] of groupBy(rows, xgBand)) {
    if (rs.length >= o.minN) evaluate('xg_band', k, `beklenen gol ${k}`, rs, raw);
  }
  for (const [k, rs] of groupBy(rows, seasonPhase)) {
    if (rs.length >= o.minN) evaluate('season_phase', k, `sezon: ${k}`, rs, raw);
  }
  evaluateTeams(rows, o.minTeamN, raw);

  const qs = bhAdjust(raw.map((f) => f.p));
  return raw.map((f, i) => {
    const minEffect = f.kind === 'prob' ? o.minProbEffect
      : f.kind === 'goal' ? o.minGoalEffect
      : f.kind === 'market' ? o.minMarketGap
      : o.minTeamGoalEffect;
    const q = qs[i];
    const strong = q <= o.qMax && Math.abs(f.effect) >= minEffect && f.replicated;
    const { kind: _k, ...rest } = f;
    return { ...rest, p: r4(f.p), q: r4(q), strong };
  }).sort((a, b) => Number(b.strong) - Number(a.strong) || a.q - b.q);
}

/** İki takım için maç-önü hafıza notları (LLM bağlamı; yalnız güçlü bulgular). */
export function memoryNotesFor(findings: Finding[], homeId: number, awayId: number, leagueId: number): string[] {
  return findings
    .filter((f) => f.strong && (
      (f.segmentType === 'team' && (f.segmentKey === String(homeId) || f.segmentKey === String(awayId))) ||
      (f.segmentType === 'league' && f.segmentKey === String(leagueId))
    ))
    .slice(0, 6)
    .map((f) => `${f.suggestion} (n=${f.n})`);
}
