// ============================================================================
// Kurucu teklifi — TEK SEFERLİK gönderim (2026-12-08). vercel.json'da YOK
// (cron sınırı 40); elle tetiklenir, CRON_SECRET ister.
//   GET ?dry=1           kaç kişi alacak, görüntü sayısı dağılımı (adres yok)
//   GET ?canary=1        yalnız admin'e örnek (log'a yazılmaz)
//   GET ?min=5           son 30 günde en az kaç maç açmış olmalı (varsayılan 5)
//   GET ?limit=50        parti boyu
// Alıcı: deneme bitmiş, aktif aboneliği olmayan, son 30 günde ≥ min maç açmış
// üye. Adres başına bir kez (email_campaign_log, FOUNDER_CAMPAIGN_KEY).
// Teklif: lib/site/founder-offer.ts (48 saat, %50 × 3 ay, aylık plan).
// ============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { sendFounderOfferEmail, SITE_URL } from '@/lib/email';
import { unsubscribeUrl } from '@/lib/campaign';
import { ADMIN_EMAILS } from '@/lib/admin/emails';
import { fetchAllRows } from '@/lib/site/page-all';
import { offerFor } from '@/lib/site/regional';
import { playAltFor, PLAY_PAY_ALT_URL } from '@/lib/site/play-methods';
import {
  FOUNDER_CAMPAIGN_KEY, FOUNDER_HOURS, FOUNDER_MONTHS, FOUNDER_PERCENT_OFF,
  founderExpiry, founderOfferUrl, selectFounderRecipients, type FounderCandidate,
} from '@/lib/site/founder-offer';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function db(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase credentials yok');
  return createClient(url, key, { auth: { persistSession: false }, global: { fetch: (i: any, init?: any) => fetch(i, { ...init, cache: 'no-store' }) } });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization');
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const dry = sp.get('dry') === '1';
  const canary = sp.get('canary') === '1';
  const minParam = parseInt(sp.get('min') || '', 10);
  const minViews = Number.isFinite(minParam) && minParam > 0 ? minParam : 5;
  const limitParam = parseInt(sp.get('limit') || '', 10);
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 50;
  const sb = db();
  const now = Date.now();
  const since = new Date(now - 30 * 86_400_000).toISOString();

  let views: Array<{ user_email: string | null }>;
  let profiles: Array<{ email: string | null; trial_ends_at: string | null; subscription_status: string | null; last_country: string | null; signup_country: string | null }>;
  try {
    [views, profiles] = await Promise.all([
      fetchAllRows<{ user_email: string | null }>((from, to) => sb.from('site_match_views').select('user_email').gte('viewed_at', since).order('user_email').range(from, to)),
      fetchAllRows<any>((from, to) => sb.from('profiles').select('email, trial_ends_at, subscription_status, last_country, signup_country').order('email').range(from, to)),
    ]);
  } catch (e: any) {
    return NextResponse.json({ ok: false, aborted: true, error: e?.message }, { status: 500 });
  }
  const [{ data: unsub, error: unErr }, { data: sent, error: sErr }] = await Promise.all([
    sb.from('email_unsubscribes').select('email'),
    sb.from('email_campaign_log').select('email').eq('campaign_key', FOUNDER_CAMPAIGN_KEY).eq('status', 'sent'),
  ]);
  if (unErr || sErr) return NextResponse.json({ ok: false, aborted: true, error: (unErr || sErr)!.message }, { status: 500 });

  const count = new Map<string, number>();
  for (const v of views) { const e = String(v.user_email || '').toLowerCase().trim(); if (e) count.set(e, (count.get(e) || 0) + 1); }
  const country = new Map<string, string | null>();
  const rows: FounderCandidate[] = [];
  for (const p of profiles) {
    const e = String(p.email || '').toLowerCase().trim();
    if (!e) continue;
    country.set(e, p.last_country || p.signup_country || null);
    const free = Boolean(p.trial_ends_at) && Date.parse(p.trial_ends_at!) < now && !['active', 'trialing', 'past_due'].includes(String(p.subscription_status || ''));
    rows.push({ email: e, views30: count.get(e) || 0, free });
  }
  const lower = (r: any[] | null) => new Set((r || []).map((x) => String(x.email || '').toLowerCase()).filter(Boolean));
  let recipients = selectFounderRecipients(rows, {
    minViews,
    unsubscribed: lower(unsub as any[]),
    alreadySent: lower(sent as any[]),
    exclude: new Set(ADMIN_EMAILS.map((e) => e.toLowerCase())),
  });
  if (canary) recipients = [{ email: ADMIN_EMAILS[0].toLowerCase(), views30: 12, free: true }];
  const total = recipients.length;
  recipients = recipients.slice(0, limit);

  if (dry) {
    // Kişisel veri yok: yalnız toplu sayılar.
    const regional = recipients.filter((r) => offerFor(country.get(r.email) ?? null).regional).length;
    const buckets = { '5-7': 0, '8-19': 0, '20+': 0, other: 0 } as Record<string, number>;
    for (const r of recipients) buckets[r.views30 >= 20 ? '20+' : r.views30 >= 8 ? '8-19' : r.views30 >= 5 ? '5-7' : 'other']++;
    return NextResponse.json({ ok: true, dry: true, key: FOUNDER_CAMPAIGN_KEY, minViews, total, batch: recipients.length, regional, buckets });
  }

  let ok = 0, failed = 0;
  for (const r of recipients) {
    const c = country.get(r.email) ?? null;
    const offer = offerFor(c);
    const exp = founderExpiry();
    try {
      await sendFounderOfferEmail(r.email, {
        offerUrl: founderOfferUrl(`${SITE_URL}/en`, r.email, exp),
        views30: r.views30,
        monthly: offer.monthly,
        percentOff: FOUNDER_PERCENT_OFF,
        months: FOUNDER_MONTHS,
        hours: FOUNDER_HOURS,
        playUrl: playAltFor(c) ? PLAY_PAY_ALT_URL : null,
        trackUrl: `${SITE_URL}/en/performance`,
        unsubscribeUrl: unsubscribeUrl(r.email),
      });
      ok++;
      if (!canary) await sb.from('email_campaign_log').upsert({ campaign_key: FOUNDER_CAMPAIGN_KEY, email: r.email, status: 'sent' }, { onConflict: 'campaign_key,email' });
    } catch (e: any) {
      failed++;
      console.error('[founder-offer] send failed', e?.message);
      if (!canary) await sb.from('email_campaign_log').upsert({ campaign_key: FOUNDER_CAMPAIGN_KEY, email: r.email, status: 'failed', error: String(e?.message || e).slice(0, 300) }, { onConflict: 'campaign_key,email' });
    }
    await sleep(150);
  }
  return NextResponse.json({ ok: failed === 0, key: FOUNDER_CAMPAIGN_KEY, minViews, total, sent: ok, failed, canary });
}
