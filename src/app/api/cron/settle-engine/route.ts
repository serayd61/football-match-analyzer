// ============================================================================
// CRON: engine_predictions settlement — ince sarmalayıcı
// Gövde: src/lib/engine/settle.ts (haftalık inceleme cron'u da aynı fonksiyonu
// çağırır). Saatlik (vercel.json). Açık (diğer cron'larla aynı desen);
// CRON_SECRET ayarlıysa Bearer ister.
//
//   GET /api/cron/settle-engine[?limit=900]   → bekleyenleri sonuçlandır
//   GET /api/cron/settle-engine?backfill=1    → Faz 1 satır skorlarını geri doldur
//                                               (kayıtlı skordan, API çağrısı yok;
//                                               1000 satır/çağrı, `remaining` döner)
// ============================================================================

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

import { NextRequest, NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { settleEnginePredictions, backfillRowScores } from '@/lib/engine/settle';

let _sb: SupabaseClient | null = null;
function sb(): SupabaseClient {
  if (!_sb) {
    _sb = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: { persistSession: false },
        // 2026-09-06: Next.js, PostgREST GET'lerini URL bazında önbelleğe alıyordu.
        // Backfill seçimi sabit URL'li olduğundan her sayfa aynı 1000 satırı döndürdü
        // ("updated 20000", gerçekte 1000). Saatlik yol kickoff<now ile URL'i değiştirdiği
        // için etkilenmiyordu. Tüm okuma/yazmalar önbelleksiz.
        global: { fetch: (i, init) => fetch(i, { ...init, cache: 'no-store' }) },
      },
    );
  }
  return _sb;
}

export async function GET(request: NextRequest) {
  // Vercel cron Authorization: Bearer $CRON_SECRET gönderir; x-vercel-cron başlığı taklit
  // edilebildiği için muafiyet kaldırıldı (denetim 2026-09-19). Sır yoksa kapalı.
  const secrets = [process.env.CRON_SECRET, process.env.PREDICTIONS_API_SECRET].filter((x): x is string => !!x);
  const auth = request.headers.get('authorization')?.replace('Bearer ', '');
  if (!secrets.length || !auth || !secrets.includes(auth)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);

  try {
    if (searchParams.get('backfill') === '1') {
      const limit = parseInt(searchParams.get('limit') || '1000', 10) || 1000;
      // 300 sn fonksiyon sınırı; 240 sn bütçeyle sayfa sayfa ilerle, kalanı `remaining` bildirir
      const res = await backfillRowScores(sb(), limit, 240_000);
      return NextResponse.json({ ok: true, mode: 'backfill', ...res });
    }

    const limit = parseInt(searchParams.get('limit') || '900', 10) || 900;
    // Akış kesintisinde football-data.org yedeği (yalnız büyük ligler, void yok).
    // Dinamik import: modül 'server-only' çeker, rota koruma testleri handler'ı yükleyebilsin.
    const { fallbackDay } = await import('@/lib/site/feed-fallback');
    const res = await settleEnginePredictions(sb(), { limit, fallback: async (d) => (await fallbackDay(d, true)).matches });
    // LLM düzeltmeleri gölge karnesi (engine_intel, adj-1.0): motor satırı sonuçlandıktan sonra.
    let llmAdjust: { checked: number; settled: number } | { error: string } | undefined;
    try {
      llmAdjust = await (await import('@/lib/engine/llm-adjust-run')).settleLlmAdjust(sb());
    } catch (e: any) {
      llmAdjust = { error: e?.message || String(e) };
    }
    if (res.checked === 0 && res.dates === 0) {
      return NextResponse.json({ ok: true, ...res, llmAdjust, note: 'no pending past matches' });
    }
    return NextResponse.json({ ok: true, ...res, llmAdjust });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
