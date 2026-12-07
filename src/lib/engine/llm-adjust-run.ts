// ============================================================================
// LLM DÜZELTMELERİ — çalıştırma ve sonuçlandırma (DB + Claude). Saf kurallar: llm-adjust.ts
// ----------------------------------------------------------------------------
// runLlmAdjust: ai-picks her analizden sonra çağırır. Yalnız çıpa RESMİ MOTOR satırıysa
//   çalışır (baseline karnedeki tahminle aynı olsun). Tek Claude çağrısı → engine_intel
//   (agent_version ADJ_VERSION). Sitede hiçbir seçim değişmez.
// settleLlmAdjust: settle-engine her saat çağırır; motor satırı sonuçlanınca baseline ve
//   final aynı skorla puanlanır. Karne: engine_intel üzerinde ll_final − ll_baseline.
// Kapatma: AI_LLM_ADJUST=off.
// ============================================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import { CLAUDE_NO_THINKING, claudeText } from '@/lib/ai/claude-text';
import { memoryNotes } from '@/lib/learning/discovery-run';
import { teamNewsSummary } from '@/lib/data-sources/fotmob-teamnews';
import { ADJ_VERSION, ADJ_SYSTEM, parseLlmJson, sanitizeDeviations, applyDeviations, scoreIntel, type Baseline } from './llm-adjust';

const MODEL = 'claude-haiku-5-5';

export function llmAdjustEnabled(): boolean {
  return (process.env.AI_LLM_ADJUST || '').trim().toLowerCase() !== 'off' && !!process.env.ANTHROPIC_API_KEY;
}

/** Ajan çıktılarından LLM'e gidecek kısa bağlam (sayı değil, metin ve olgular). */
export function contextFromAnalysis(result: any, maxChars = 6000): string {
  const a = result?.sources?.agents || {};
  const pick = (o: any) => {
    if (!o || typeof o !== 'object') return undefined;
    const out: Record<string, unknown> = {};
    for (const k of ['summary', 'reasoning', 'analysis', 'keyFactors', 'injuries', 'missingPlayers', 'lineups', 'form', 'h2h', 'motivation', 'news', 'tactical', 'risks', 'notes']) {
      if (o[k] != null) out[k] = o[k];
    }
    return Object.keys(out).length ? out : undefined;
  };
  const ctx = {
    deepAnalysis: pick(a.deepAnalysis),
    masterStrategist: pick(a.masterStrategist),
    stats: pick(a.stats),
    geniusAnalyst: pick(a.geniusAnalyst),
    smart: pick(result?.sources?.ai?.smart),
  };
  const s = JSON.stringify(ctx);
  return s.length > maxChars ? s.slice(0, maxChars) + '…' : s;
}

export interface AdjustInput { fixtureId: number; homeTeam: string; awayTeam: string; league: string; matchDate?: string }

export async function runLlmAdjust(db: SupabaseClient, input: AdjustInput, result: any): Promise<{ ok: boolean; reason?: string; deviations?: number }> {
  if (!llmAdjustEnabled()) return { ok: false, reason: 'disabled' };
  const anchor = result?.anchor;
  if (!anchor || anchor.source !== 'engine' || !anchor.version) return { ok: false, reason: 'no_engine_anchor' };

  const { data: rows } = await db.from('engine_predictions')
    .select('league_id, league_name, home_id, home_name, away_id, away_name, kickoff, p_home, p_draw, p_away, p_over25, p_btts_yes, lambda_home, lambda_away')
    .eq('fixture_id', input.fixtureId).eq('model_version', anchor.version).limit(1);
  const ep: any = rows?.[0];
  if (!ep) return { ok: false, reason: 'no_engine_row' };
  const base: Baseline = {
    home: Number(ep.p_home), draw: Number(ep.p_draw), away: Number(ep.p_away),
    over25: ep.p_over25 == null ? null : Number(ep.p_over25),
    btts: ep.p_btts_yes == null ? null : Number(ep.p_btts_yes),
  };

  // Eksikler + kadro (af_fixture_context: API-Football ya da fotmob4). Somut, isimli bilgi.
  let teamNews: string | null = null;
  try {
    const { data: ctx } = await db.from('af_fixture_context').select('injuries, lineups')
      .eq('fixture_id', input.fixtureId).maybeSingle();
    if (ctx) teamNews = teamNewsSummary(ctx.injuries as any, ctx.lineups as any, input.homeTeam, input.awayTeam);
  } catch { teamNews = null; }

  let notes: string[] = [];
  try {
    notes = await memoryNotes(db, Number(ep.home_id), Number(ep.away_id), Number(ep.league_id), anchor.version);
  } catch { notes = []; }

  const user = [
    `Maç: ${input.homeTeam} – ${input.awayTeam} (${input.league}), başlama ${ep.kickoff}.`,
    `ÇIPA (model olasılıkları): ev ${(base.home * 100).toFixed(1)}%, beraberlik ${(base.draw * 100).toFixed(1)}%, deplasman ${(base.away * 100).toFixed(1)}%` +
      (base.over25 != null ? `, 2,5 üst ${(base.over25 * 100).toFixed(1)}%` : '') +
      (base.btts != null ? `, KG var ${(base.btts * 100).toFixed(1)}%` : '') + '.',
    `Toplanan bilgiler (ajan notları, JSON): ${contextFromAnalysis(result)}`,
    ...(teamNews ? [`EKSİKLER / KADRO (kaynak: maç verisi):\n${teamNews}`] : []),
    ...(notes.length ? [`MODEL HAFIZASI (keşif ajanı, test edilmiş):\n- ${notes.join('\n- ')}`] : []),
  ].join('\n');

  let text: string | null = null;
  let usage: any = null;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 25_000);
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, ...CLAUDE_NO_THINKING, max_tokens: 800, system: ADJ_SYSTEM, messages: [{ role: 'user', content: user }] }),
    });
    clearTimeout(t);
    if (!res.ok) return { ok: false, reason: `claude_${res.status}` };
    const data = await res.json();
    text = claudeText(data);
    usage = data?.usage ?? null;
  } catch (e: any) {
    return { ok: false, reason: `claude_error:${e?.name || 'unknown'}` };
  }

  const parsed = parseLlmJson(text);
  const { devs, warnings } = sanitizeDeviations(parsed?.deviations);
  if (!parsed) warnings.push('unparsed');
  const out = applyDeviations(base, devs);
  const kickoff = ep.kickoff ? new Date(ep.kickoff) : null;
  const top = (['home', 'draw', 'away'] as const).reduce((m, k) => (out.final[k] > out.final[m] ? k : m), 'home' as 'home' | 'draw' | 'away');

  const { error } = await db.from('engine_intel').upsert({
    fixture_id: input.fixtureId,
    agent_version: ADJ_VERSION,
    model_version: anchor.version,
    league_id: ep.league_id, league_name: ep.league_name,
    home_id: ep.home_id, home_name: ep.home_name, away_id: ep.away_id, away_name: ep.away_name,
    kickoff: ep.kickoff,
    baseline: { ...base, lambdaHome: ep.lambda_home, lambdaAway: ep.lambda_away, modelVersion: anchor.version },
    deviations: out.applied,
    final: { home: out.final.home, draw: out.final.draw, away: out.final.away },
    goals: { over25: out.final.over25, btts: out.final.btts, adjusted: out.applied.some((d) => d.target === 'over25' || d.target === 'btts') },
    pick: top === 'home' ? '1' : top === 'draw' ? 'X' : '2',
    narrative: typeof parsed?.narrative === 'string' ? parsed.narrative.slice(0, 1200) : null,
    lang: 'tr',
    intel: { memoryNotes: notes, teamNews },
    warnings: [...warnings, ...out.warnings],
    usage, llm_model: MODEL,
    issued_after_kickoff: kickoff ? kickoff.getTime() <= Date.now() : false,
    analyzed_at: new Date().toISOString(),
  }, { onConflict: 'fixture_id,agent_version' });
  if (error) return { ok: false, reason: `db:${error.message}` };
  return { ok: true, deviations: out.applied.length };
}

export async function settleLlmAdjust(db: SupabaseClient, limit = 200): Promise<{ checked: number; settled: number }> {
  const { data: pending } = await db.from('engine_intel')
    .select('id, fixture_id, model_version, baseline, final, goals')
    .like('agent_version', 'adj-%').eq('settled', false)
    .lt('kickoff', new Date(Date.now() - 2 * 3600_000).toISOString())
    .order('kickoff', { ascending: true }).limit(limit);
  if (!pending?.length) return { checked: 0, settled: 0 };
  const ids = pending.map((r: any) => r.fixture_id);
  const { data: eps } = await db.from('engine_predictions')
    .select('fixture_id, model_version, home_score, away_score, settled')
    .in('fixture_id', ids).eq('settled', true);
  const key = (f: any, v: any) => `${f}|${v}`;
  const done = new Map((eps || []).map((e: any) => [key(e.fixture_id, e.model_version), e]));
  let settled = 0;
  for (const r of pending as any[]) {
    const e: any = done.get(key(r.fixture_id, r.model_version));
    if (!e || e.home_score == null || e.away_score == null) continue;
    const b = r.baseline || {}, f = r.final || {}, g = r.goals || {};
    const base: Baseline = { home: b.home, draw: b.draw, away: b.away, over25: b.over25 ?? null, btts: b.btts ?? null };
    const fin: Baseline = { home: f.home, draw: f.draw, away: f.away, over25: g.over25 ?? base.over25, btts: g.btts ?? base.btts };
    const s = scoreIntel(base, fin, e.home_score, e.away_score);
    const { error } = await db.from('engine_intel').update({
      settled: true, settled_at: new Date().toISOString(), home_score: e.home_score, away_score: e.away_score, ...s,
    }).eq('id', r.id);
    if (!error) settled++;
  }
  return { checked: pending.length, settled };
}
