// ============================================================================
// KEŞİF AJANI — çalıştırıcı (DB okuma/yazma)
// ----------------------------------------------------------------------------
// prediction_ledger görünümünden sonuçlanmış tahminleri sayfalar, discover() ile
// tarar, model_findings'e yazar, engine_learning_log'a özet düşer.
// Haftalık: engine-weekly-review (Pazartesi 05:00 UTC) sonunda; elle: /api/cron/discovery.
// ============================================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import { discover, memoryNotesFor, type Finding, type LedgerRow, type DiscoveryOptions } from './discovery';

const PAGE = 1000;
const num = (x: any): number | null => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));

export function rowFromLedger(r: any): LedgerRow | null {
  const pH = num(r.p_home), pD = num(r.p_draw), pA = num(r.p_away);
  const hs = num(r.home_score), as = num(r.away_score);
  if (pH == null || pD == null || pA == null || hs == null || as == null) return null;
  const mh = num(r.p_home_market), md = num(r.p_draw_market), ma = num(r.p_away_market);
  return {
    fixtureId: Number(r.fixture_id), leagueId: Number(r.league_id), leagueName: r.league_name ?? '',
    homeId: Number(r.home_id), homeName: r.home_name ?? '', awayId: Number(r.away_id), awayName: r.away_name ?? '',
    kickoff: new Date(r.kickoff).getTime(),
    pH, pD, pA, pO25: num(r.p_over25), lh: num(r.lambda_home), la: num(r.lambda_away),
    hs, as, llModel: num(r.ll_1x2),
    market: mh != null && md != null && ma != null ? { h: mh, d: md, a: ma } : null,
  };
}

export async function loadLedger(db: SupabaseClient, modelVersion: string, sinceIso?: string): Promise<LedgerRow[]> {
  const out: LedgerRow[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = db.from('prediction_ledger')
      .select('fixture_id, league_id, league_name, home_id, home_name, away_id, away_name, kickoff, p_home, p_draw, p_away, p_over25, lambda_home, lambda_away, home_score, away_score, ll_1x2, p_home_market, p_draw_market, p_away_market')
      .eq('model_version', modelVersion)
      .lte('kickoff', new Date().toISOString())
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (sinceIso) q = q.gte('kickoff', sinceIso);
    const { data, error } = await q;
    if (error) throw new Error(`ledger: ${error.message}`);
    for (const r of data || []) { const x = rowFromLedger(r); if (x) out.push(x); }
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export interface DiscoveryRunResult {
  runId: string;
  modelVersion: string;
  rows: number;
  tests: number;
  strong: number;
  stored: number;
  top: Pick<Finding, 'segmentType' | 'segmentLabel' | 'metric' | 'n' | 'effect' | 'q' | 'suggestion'>[];
}

/** Saklama: güçlü, q ≤ 0.25 veya genel segment (eğilim izleme). Gerisi gürültü. */
const keep = (f: Finding) => f.strong || f.q <= 0.25 || f.segmentType === 'all';

/** Varsayılan pencere. 2026-12-07: tüm geçmiş taranınca 6 Kasım'da açılan Ü/A–KG
 *  kalibrasyonundan ÖNCEKİ hatalar yeni bulgu gibi göründü. Model ayarı değiştikçe eski
 *  satırlar bugünkü modeli temsil etmez; son 120 gün yeterli örneklem verir (≈5–6 bin maç). */
export const DEFAULT_WINDOW_DAYS = 120;

export async function runDiscovery(
  db: SupabaseClient,
  { modelVersion = 'dc-1.0', sinceIso, windowDays = DEFAULT_WINDOW_DAYS, dry = false, options }:
    { modelVersion?: string; sinceIso?: string; windowDays?: number; dry?: boolean; options?: DiscoveryOptions } = {},
): Promise<DiscoveryRunResult & { sinceIso: string }> {
  const since = sinceIso ?? new Date(Date.now() - windowDays * 86_400_000).toISOString();
  const rows = await loadLedger(db, modelVersion, since);
  const findings = discover(rows, options);
  const runId = randomUUID();
  const kept = findings.filter(keep);

  if (!dry && kept.length) {
    const payload = kept.map((f) => ({
      run_id: runId, model_version: modelVersion,
      segment_type: f.segmentType, segment_key: f.segmentKey, segment_label: f.segmentLabel, metric: f.metric,
      n: f.n, observed: f.observed, expected: f.expected, effect: f.effect, se: f.se, z: f.z, p: f.p, q: f.q,
      recent_n: f.recentN, recent_effect: f.recentEffect, replicated: f.replicated, strong: f.strong,
      suggestion: f.suggestion,
    }));
    for (let i = 0; i < payload.length; i += 500) {
      const { error } = await db.from('model_findings').insert(payload.slice(i, i + 500));
      if (error) throw new Error(`model_findings: ${error.message}`);
    }
  }

  const strong = findings.filter((f) => f.strong);
  const top = strong.slice(0, 15).map(({ segmentType, segmentLabel, metric, n, effect, q, suggestion }) =>
    ({ segmentType, segmentLabel, metric, n, effect, q, suggestion }));

  if (!dry) {
    const { error } = await db.from('engine_learning_log').insert({
      layer: 'discovery', action: 'report', subject: modelVersion,
      after: { runId, rows: rows.length, tests: findings.length, strong: strong.length, since },
      evidence: { top },
      actor: 'discovery-agent',
      note: `Haftalık keşif: ${strong.length} güçlü bulgu (${findings.length} test, ${rows.length} maç). Model değişmedi; öneriler gölgede denenmeli.`,
    });
    if (error) console.error('[discovery] learning log insert failed:', error.message);
  }

  return { runId, modelVersion, sinceIso: since, rows: rows.length, tests: findings.length, strong: strong.length, stored: dry ? 0 : kept.length, top };
}

/** Maç analizi için hafıza notları: son çalıştırmanın güçlü bulgularından. */
export async function memoryNotes(
  db: SupabaseClient, homeId: number, awayId: number, leagueId: number, modelVersion = 'dc-1.0',
): Promise<string[]> {
  const { data: last } = await db.from('model_findings').select('run_id')
    .eq('model_version', modelVersion).order('run_at', { ascending: false }).limit(1);
  const runId = last?.[0]?.run_id;
  if (!runId) return [];
  const { data } = await db.from('model_findings')
    .select('segment_type, segment_key, segment_label, metric, n, effect, q, strong, suggestion')
    .eq('run_id', runId).eq('strong', true)
    .or(`and(segment_type.eq.team,segment_key.in.(${homeId},${awayId})),and(segment_type.eq.league,segment_key.eq.${leagueId})`);
  const fs: Finding[] = (data || []).map((r: any) => ({
    segmentType: r.segment_type, segmentKey: r.segment_key, segmentLabel: r.segment_label, metric: r.metric,
    n: r.n, observed: 0, expected: 0, effect: Number(r.effect), se: 0, z: 0, p: 0, q: Number(r.q),
    recentN: 0, recentEffect: null, replicated: true, strong: true, suggestion: r.suggestion,
  }));
  return memoryNotesFor(fs, homeId, awayId, leagueId);
}
