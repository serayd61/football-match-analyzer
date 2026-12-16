// ============================================================================
// KEŞİF → GÖLGE: otomatik yeniden uydurma (DB okuma/yazma)
// ----------------------------------------------------------------------------
// params.auto_x12 taşıyan her GÖLGE sürüm için (bugün dc-1.5-x12):
//   1. kaynak sürümün (auto_x12.source, varsayılan dc-1.0) son `window_days` günlük
//      sonuçlanmış defterinden 1X2 düzeltmesini uydurur (x12-fit.ts),
//   2. gölgenin params'ını  = kaynak params (calib dahil, birebir) + x12 + auto_x12  yapar,
//   3. engine_learning_log'a önce/sonra yazar.
// Yalnız status='shadow' satırı güncellenir (sorguda zorlanır): aktif sürüm ASLA değişmez,
// terfi yalnız admin `activate` ile, haftalık kapıdan (≥4 hafta, ≥600 eşleşme, ΔLL ≤ −0.003,
// CI < 0) geçtikten sonra ve kullanıcı onayıyla olur.
// Haftalık: engine-weekly-review sonunda keşiften hemen sonra; elle: /api/cron/discovery.
// ============================================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import { loadLedger } from './discovery-run';
import { fitX12, X12_IDENTITY, type X12Fit } from './x12-fit';

export interface AutoX12Config { source: string; window_days: number; ridge: number; min_rows: number; min_gain: number }
export const AUTO_X12_DEFAULTS: AutoX12Config = { source: 'dc-1.0', window_days: 28, ridge: 20, min_rows: 600, min_gain: 0.0005 };

export function autoConfig(raw: unknown): AutoX12Config {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = (k: keyof AutoX12Config) => (Number.isFinite(Number(r[k])) && r[k] !== null && r[k] !== '' ? Number(r[k]) : (AUTO_X12_DEFAULTS[k] as number));
  return {
    source: typeof r.source === 'string' && r.source ? r.source : AUTO_X12_DEFAULTS.source,
    window_days: n('window_days'), ridge: n('ridge'), min_rows: n('min_rows'), min_gain: n('min_gain'),
  };
}

/** Uydurma sonucundan yazılacak x12: az veri ya da önemsiz kazanç → kimlik (parite). */
export function x12FromFit(fit: X12Fit, cfg: AutoX12Config, nowIso: string) {
  const gain = fit.llBase - fit.llFit;
  const use = fit.n >= cfg.min_rows && gain >= cfg.min_gain;
  const p = use ? fit : X12_IDENTITY;
  return {
    t: p.t, h0: p.h0, d0: p.d0, d1: p.d1, pivot: p.pivot,
    fitted_at: nowIso, n: fit.n, train_gain: Math.round(gain * 1e5) / 1e5,
    status: use ? 'fitted' : fit.n < cfg.min_rows ? 'identity:few_rows' : 'identity:no_gain',
  };
}

/** Gölge params = kaynak params + x12 + auto_x12. Kaynağın leagues override'ı da taşınır. */
export function shadowParams(sourceParams: Record<string, unknown>, x12: Record<string, unknown>, auto: AutoX12Config) {
  const base = { ...(sourceParams || {}) };
  delete (base as any).x12; delete (base as any).auto_x12;
  return { ...base, kind: 'goals', x12, auto_x12: auto };
}

export interface AutoShadowResult { version: string; source: string; rows: number; x12: Record<string, unknown>; updated: boolean; error?: string }

export async function refreshAutoShadows(db: SupabaseClient, { dry = false, now = new Date() }: { dry?: boolean; now?: Date } = {}): Promise<AutoShadowResult[]> {
  const { data: shadows, error } = await db.from('engine_model_versions')
    .select('version, status, params').eq('status', 'shadow').not('params->auto_x12', 'is', null);
  if (error) throw new Error(`engine_model_versions: ${error.message}`);
  const out: AutoShadowResult[] = [];
  for (const s of shadows || []) {
    const cfg = autoConfig((s.params as any)?.auto_x12);
    try {
      const { data: src, error: e1 } = await db.from('engine_model_versions').select('params').eq('version', cfg.source).maybeSingle();
      if (e1 || !src) throw new Error(`kaynak sürüm ${cfg.source} yok`);
      const since = new Date(now.getTime() - cfg.window_days * 86_400_000).toISOString();
      const rows = await loadLedger(db, cfg.source, since);
      const fit = fitX12(rows.map((r) => ({ pH: r.pH, pD: r.pD, pA: r.pA, lh: r.lh, la: r.la, hs: r.hs, as: r.as })), { ridge: cfg.ridge });
      const x12 = x12FromFit(fit, cfg, now.toISOString());
      const params = shadowParams(src.params as Record<string, unknown>, x12, cfg);
      let updated = false;
      if (!dry) {
        const { data: upd, error: e2 } = await db.from('engine_model_versions')
          .update({ params }).eq('version', s.version).eq('status', 'shadow').select('version');
        if (e2) throw new Error(e2.message);
        updated = (upd || []).length === 1;
        await db.from('engine_learning_log').insert({
          layer: 'params', action: 'propose', subject: s.version,
          before: { x12: (s.params as any)?.x12 ?? null }, after: { x12 },
          evidence: { source: cfg.source, window_days: cfg.window_days, rows: fit.n, llBase: fit.llBase, llFit: fit.llFit, se: fit.se },
          actor: 'discovery-agent',
          note: `Keşif → gölge: ${s.version} 1X2 düzeltmesi ${cfg.source} son ${cfg.window_days} günden yeniden uyduruldu (${x12.status}). Aktif sürüm değişmedi.`,
        });
      }
      out.push({ version: s.version, source: cfg.source, rows: fit.n, x12, updated });
    } catch (e: any) {
      out.push({ version: s.version, source: cfg.source, rows: 0, x12: {}, updated: false, error: e?.message ?? String(e) });
    }
  }
  return out;
}
