// ============================================================================
// LLM DÜZELTMELERİ — çıpa + isimli, sınırlı sapma (saf; DB/ağ yok, testli)
// ----------------------------------------------------------------------------
// 2026-12-06: AI seçimleri artık resmi modelden (anchor-picks.ts). LLM'in katkısı
// GÖLGEDE ölçülür: tek Claude çağrısı en çok 3 isimli düzeltme önerir, kod sınırlar,
// sonuç engine_intel'e (agent_version ADJ_VERSION) baseline + final olarak yazılır,
// maç bitince ikisi de puanlanır. Sitede seçim değişmez.
// Kurallar (protokol: .claude/skills/fa-prediction-lab/references/match-analysis.md):
//   - faktör başına |delta| ≤ 0.08; pazar başına toplam |Σdelta| ≤ 0.12
//   - 1X2 hedefine verilen olasılık diğer iki sonuçtan ORANLI alınır (toplam 1 kalır)
//   - her olasılık [0.02, 0.96]; Ü/A ve KG [0.03, 0.97]
//   - isimsiz / gerekçesiz / bilinmeyen hedefli öneri atılır (warnings'e yazılır)
// ============================================================================

import { score1x2, scoreBinary, outcomeOf } from './scoring';

// adj-1.1 (2026-12-07): bağlama keşif ajanının istatistiksel hafıza notları eklendi.
// adj-1.2 (2026-12-07): bağlama eksikler/kadro (fotmob4) eklendi.
export const ADJ_VERSION = 'adj-1.2';
export const PER_FACTOR = 0.08;
export const PER_MARKET = 0.12;
export const MAX_FACTORS = 3;

export type Target = 'home' | 'draw' | 'away' | 'over25' | 'btts';
export interface Baseline { home: number; draw: number; away: number; over25: number | null; btts: number | null }
export interface Deviation { factor: string; target: Target; delta: number; evidence: string }
export interface AdjustOut {
  final: Baseline;
  applied: Deviation[];
  warnings: string[];
}

const TARGETS: Target[] = ['home', 'draw', 'away', 'over25', 'btts'];
const r4 = (x: number) => Math.round(x * 10000) / 10000;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Model metninden JSON gövdeyi çıkarır ({...} ilk-son süslü parantez). */
export function parseLlmJson(text: string | null | undefined): any | null {
  if (!text) return null;
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}

/** Ham öneri listesi → geçerli, kırpılmış sapmalar (+ uyarılar). */
export function sanitizeDeviations(raw: unknown): { devs: Deviation[]; warnings: string[] } {
  const warnings: string[] = [];
  const list = Array.isArray(raw) ? raw : [];
  const devs: Deviation[] = [];
  for (const d of list) {
    if (devs.length >= MAX_FACTORS) { warnings.push('max_factors'); break; }
    const target = String((d as any)?.target ?? '').toLowerCase() as Target;
    const factor = String((d as any)?.factor ?? '').trim();
    const evidence = String((d as any)?.evidence ?? '').trim();
    const delta = Number((d as any)?.delta);
    if (!TARGETS.includes(target)) { warnings.push(`bad_target:${target}`); continue; }
    if (!factor || !evidence) { warnings.push(`unnamed:${target}`); continue; }
    if (!Number.isFinite(delta) || delta === 0) { warnings.push(`bad_delta:${target}`); continue; }
    const c = clamp(delta, -PER_FACTOR, PER_FACTOR);
    if (c !== delta) warnings.push(`clipped_factor:${target}`);
    devs.push({ factor: factor.slice(0, 120), target, delta: r4(c), evidence: evidence.slice(0, 300) });
  }
  return { devs, warnings };
}

/** Çıpaya sapmaları uygular. Girdi değişmez. */
export function applyDeviations(base: Baseline, devs: Deviation[]): AdjustOut {
  const warnings: string[] = [];
  const applied: Deviation[] = [];
  let p = { home: base.home, draw: base.draw, away: base.away };
  const s0 = p.home + p.draw + p.away;
  p = { home: p.home / s0, draw: p.draw / s0, away: p.away / s0 };

  // 1X2: pazar toplamı sınırı (|Σ| her hedef için ayrı değil, pazar genelinde mutlak toplam)
  let used1x2 = 0;
  let over = base.over25, btts = base.btts;
  let usedOu = 0, usedBtts = 0;
  for (const d of devs) {
    if (d.target === 'over25' || d.target === 'btts') {
      const cur = d.target === 'over25' ? over : btts;
      if (cur == null) { warnings.push(`no_baseline:${d.target}`); continue; }
      const used = d.target === 'over25' ? usedOu : usedBtts;
      const room = PER_MARKET - used;
      if (room <= 0) { warnings.push(`market_cap:${d.target}`); continue; }
      const delta = clamp(d.delta, -room, room);
      if (delta !== d.delta) warnings.push(`clipped_market:${d.target}`);
      const next = clamp(cur + delta, 0.03, 0.97);
      if (d.target === 'over25') { over = next; usedOu += Math.abs(delta); } else { btts = next; usedBtts += Math.abs(delta); }
      applied.push({ ...d, delta: r4(delta) });
      continue;
    }
    const room = PER_MARKET - used1x2;
    if (room <= 0) { warnings.push('market_cap:1x2'); continue; }
    const delta = clamp(d.delta, -room, room);
    if (delta !== d.delta) warnings.push(`clipped_market:${d.target}`);
    const k = d.target;
    const others = (['home', 'draw', 'away'] as const).filter((x) => x !== k);
    const target = clamp(p[k] + delta, 0.02, 0.96);
    const realDelta = target - p[k];
    const restSum = others.reduce((s, o) => s + p[o], 0);
    const np = { ...p, [k]: target } as typeof p;
    for (const o of others) np[o] = Math.max(0.02, p[o] - realDelta * (restSum > 0 ? p[o] / restSum : 0.5));
    const s = np.home + np.draw + np.away;
    p = { home: np.home / s, draw: np.draw / s, away: np.away / s };
    used1x2 += Math.abs(delta);
    applied.push({ ...d, delta: r4(delta) });
  }
  return {
    final: { home: r4(p.home), draw: r4(p.draw), away: r4(p.away), over25: over == null ? null : r4(over), btts: btts == null ? null : r4(btts) },
    applied,
    warnings,
  };
}

export interface IntelScores {
  result: 'H' | 'D' | 'A';
  ll_baseline: number; ll_final: number;
  brier_baseline: number; brier_final: number;
  brier_ou25_baseline: number | null; brier_ou25_final: number | null;
  brier_btts_baseline: number | null; brier_btts_final: number | null;
  grade: 'correct' | 'partial' | 'wrong';
}

/** Çıpa ve düzeltilmiş tahmini aynı sonuçla puanlar. grade: düzeltme LL'yi iyileştirdi mi. */
export function scoreIntel(base: Baseline, fin: Baseline, homeGoals: number, awayGoals: number): IntelScores {
  const y = outcomeOf(homeGoals, awayGoals);
  const b = score1x2(base, y), f = score1x2(fin, y);
  const over = homeGoals + awayGoals >= 3, both = homeGoals > 0 && awayGoals > 0;
  const bin = (p: number | null, yy: boolean) => (p == null ? null : scoreBinary(p, yy).brier);
  const d = f.ll - b.ll;
  return {
    result: y,
    ll_baseline: b.ll, ll_final: f.ll, brier_baseline: b.brier, brier_final: f.brier,
    brier_ou25_baseline: bin(base.over25, over), brier_ou25_final: bin(fin.over25, over),
    brier_btts_baseline: bin(base.btts, both), brier_btts_final: bin(fin.btts, both),
    grade: Math.abs(d) < 1e-4 ? 'partial' : d < 0 ? 'correct' : 'wrong',
  };
}

/** Claude'a gidecek sistem talimatı: sayı üretme, yalnız isimli sapma öner. */
export const ADJ_SYSTEM = `Sen bir futbol analistisin. Sana istatistiksel modelin maç olasılıkları (ÇIPA) ve maç hakkında toplanan bilgiler verilecek.
Görevin olasılık üretmek DEĞİL. Yalnızca modelin bilmediği, ADIYLA söylenebilen somut bir bilgi varsa (ör. kesin sakat/cezalı kilit oyuncu, kadro rotasyonu, hoca değişikliği, motivasyon farkı) en fazla 3 düzeltme öner.
Her düzeltme: {"factor": kısa ad, "target": "home"|"draw"|"away"|"over25"|"btts", "delta": -0.08..0.08 (olasılık puanı, ör. -0.04), "evidence": verilen bilgilerden kaynak cümle}.
"MODEL HAFIZASI" notları verilirse: bunlar modelin geçmişte bu lig/takımda istatistiksel olarak test edilmiş sistematik hatalarıdır; ilgili yönde küçük (≤0.04) bir düzeltme önerebilirsin, evidence olarak notu yaz.
Somut bilgi yoksa boş liste döndür; bu doğru ve beklenen bir cevaptır. Genel kanaat ("form iyi", "ev avantajı") düzeltme DEĞİLDİR, model bunları zaten biliyor.
Yalnızca şu JSON'u döndür: {"deviations": [...], "narrative": "2-3 cümle Türkçe maç yorumu"}`;
