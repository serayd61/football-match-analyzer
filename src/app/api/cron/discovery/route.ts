// ============================================================================
// KEŞİF AJANI — elle tetikleme (haftalık çalıştırma engine-weekly-review içinde;
// Vercel cron sınırı 40 olduğu için ayrı cron yok)
// ----------------------------------------------------------------------------
// Tahmin defterini (prediction_ledger) tarar; sistematik hataları model_findings'e,
// özeti engine_learning_log'a yazar. Model DEĞİŞMEZ: bulgular gölge sürümle denenir.
//   GET /api/cron/discovery                 → dc-1.0, son 120 gün
//   GET /api/cron/discovery?since=2026-11-07 → belirli tarihten (ör. son ayar değişikliği)
//   GET /api/cron/discovery?version=dc-1.4-elo
//   GET /api/cron/discovery?dry=1           → yazmadan sonuç döndür
//   GET /api/cron/discovery?shadows=1       → ayrıca auto_x12 gölgelerini yeniden uydur (dry ile yazmaz)
// Authorization: Bearer $CRON_SECRET zorunlu (engine-weekly-review ile aynı).
// ============================================================================

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { runDiscovery } from '@/lib/learning/discovery-run';
import { refreshAutoShadows } from '@/lib/learning/x12-run';

function sb() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
    global: { fetch: (i, init) => fetch(i, { ...init, cache: 'no-store' }) },
  });
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const sp = request.nextUrl.searchParams;
  const version = sp.get('version') || 'dc-1.0';
  const dry = sp.get('dry') === '1';
  const sinceRaw = sp.get('since');
  const sinceIso = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(sinceRaw).toISOString() : undefined;
  try {
    const db = sb();
    const res = await runDiscovery(db, { modelVersion: version, dry, sinceIso });
    const autoShadows = sp.get('shadows') === '1' ? await refreshAutoShadows(db, { dry }) : undefined;
    return NextResponse.json({ ok: true, ...res, autoShadows });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? String(e) }, { status: 500 });
  }
}
