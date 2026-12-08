// ============================================================================
// Checkout kurtarma maili — GÜNLÜK CRON (2026-11-10'dan beri; önceki tek
// seferlik backfill: 2026-11-04, anahtar 'checkout-recovery-2026-11').
// vercel.json: /api/cron/checkout-recovery?days=3&limit=25 @ 50 8 * * *
//   GET ?dry=1                    kim alacak (gönderim yok)
//   GET ?canary=1                 yalnız admin'e örnek
//   GET ?days=3                   kayan pencere (varsayılan 3 gün)
//   GET ?since=2026-10-13T..Z     mutlak pencere başlangıcı (days'i ezer)
//   GET ?limit=25                 parti boyu (varsayılan 50)
// Alıcılar: penceredeki SÜRESİ DOLMUŞ (expired) + unpaid Stripe Checkout
// oturumları (lib/site/checkout-recovery). 'open' oturumlar sayılmaz —
// checkout 24 saat geçerli, ortasındaki kişiye mail gitmesin.
// Mükerrer engeli: email_campaign_log (campaign_key, email) UNIQUE; yalnız
// status='sent' engeller, 'failed' bir sonraki koşuda yeniden denenir
// (world-cup-campaign kalıbı).
// ============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { stripe } from '@/lib/stripe';
import { sendCheckoutRecoveryEmail, sendCheckoutRecoveryFollowupEmail, SITE_URL } from '@/lib/email';
import { unsubscribeUrl } from '@/lib/campaign';
import { ADMIN_EMAILS } from '@/lib/admin/emails';
import { CHECKOUT_RECOVERY_KEY, CHECKOUT_FOLLOWUP_KEY, selectFollowupRecipients, selectRecoveryRecipients, type RecoverySession } from '@/lib/site/checkout-recovery';
import { PROMO, promoActive, promoMonthly } from '@/lib/site/plans';
import { offerFor } from '@/lib/site/regional';
import { loadMemberCountries } from '@/lib/site/member-country';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const DEFAULT_WINDOW_DAYS = 3;

function db(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase credentials yok');
  // cache: 'no-store' — bkz. world-cup-campaign (2026-07-10 mükerrer gönderim vakası)
  return createClient(url, key, { auth: { persistSession: false }, global: { fetch: (i: any, init?: any) => fetch(i, { ...init, cache: 'no-store' }) } });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function loadSessions(sinceIso: string): Promise<RecoverySession[]> {
  const since = Math.floor(Date.parse(sinceIso) / 1000);
  const out: RecoverySession[] = [];
  let starting_after: string | undefined;
  for (let page = 0; page < 10; page++) {
    const res = await stripe.checkout.sessions.list({ limit: 100, created: { gte: since }, ...(starting_after ? { starting_after } : {}) });
    for (const s of res.data) {
      // Canary oturumları (metadata.canary) ve abonelik dışı modlar hariç.
      if (s.metadata?.canary || s.mode !== 'subscription') continue;
      out.push({ email: s.customer_details?.email || s.customer_email || null, country: s.metadata?.ipCountry || null, status: s.status || 'open', paymentStatus: s.payment_status, created: s.created });
    }
    if (!res.has_more) break;
    starting_after = res.data[res.data.length - 1]?.id;
  }
  return out;
}

export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization');
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const dry = sp.get('dry') === '1';
  const canary = sp.get('canary') === '1';
  const limitParam = parseInt(sp.get('limit') || '', 10);
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 50;
  const daysParam = parseInt(sp.get('days') || '', 10);
  const days = Number.isFinite(daysParam) && daysParam > 0 ? daysParam : DEFAULT_WINDOW_DAYS;
  const since = sp.get('since') || new Date(Date.now() - days * 86_400_000).toISOString();
  if (!Number.isFinite(Date.parse(since))) return NextResponse.json({ ok: false, error: 'since geçersiz' }, { status: 400 });
  const sb = db();

  const [sessions, { data: unsub, error: unErr }, { data: sent, error: sErr }, { data: subs, error: pErr }] = await Promise.all([
    loadSessions(since),
    sb.from('email_unsubscribes').select('email'),
    sb.from('email_campaign_log').select('email').eq('campaign_key', CHECKOUT_RECOVERY_KEY).eq('status', 'sent'),
    sb.from('profiles').select('email').in('subscription_status', ['active', 'trialing', 'past_due']),
  ]);
  const err = unErr || sErr || pErr;
  if (err) return NextResponse.json({ ok: false, aborted: true, error: err.message }, { status: 500 });

  const lower = (rows: any[] | null) => new Set((rows || []).map((r) => String(r.email || '').toLowerCase()).filter(Boolean));
  let recipients = selectRecoveryRecipients(sessions, {
    unsubscribed: lower(unsub as any[]),
    alreadySent: lower(sent as any[]),
    subscribed: lower(subs as any[]),
    exclude: new Set(ADMIN_EMAILS.map((e) => e.toLowerCase())),
    onlyExpired: true,
  });
  if (canary) recipients = [{ email: ADMIN_EMAILS[0].toLowerCase(), attempts: 2, lastAttempt: new Date().toISOString() }];
  const total = recipients.length;
  recipients = recipients.slice(0, limit);

  const common = { pricingUrl: `${SITE_URL}/pricing`, promoMonthly: promoMonthly(), promoMonths: PROMO.months };
  // Bölgesel fiyat (2026-11-17): ödemeyi yarıda bırakan kişi checkout'ta hangi fiyatı gördüyse
  // mail de onu yazar. Ülke önce oturumun kendi metadata.ipCountry'sinden (en yeni oturum),
  // yoksa profiles'tan; bölgesel fiyatta kupon geçmediği için kupon satırı çıkmaz.
  const sessionCountry = new Map<string, string>();
  for (const s of [...sessions].sort((a, b) => a.created - b.created)) if (s.email && s.country) sessionCountry.set(s.email.toLowerCase(), s.country);
  const countries = await loadMemberCountries(sb);
  const offerOf = (email: string) => {
    const o = offerFor(sessionCountry.get(email.toLowerCase()) ?? countries.get(email.toLowerCase()) ?? null);
    return { monthly: o.monthly, yearly: o.yearly, promoCode: o.promo && promoActive() ? PROMO.code : null };
  };

  // İkinci dokunuş (2026-12-08): ilk mailden 3–14 gün sonra, ödememiş ve ankete cevap vermemiş kişiye bir kez.
  const [{ data: firstRows, error: fErr }, { data: followRows, error: f2Err }, { data: answeredRows, error: aErr }] = await Promise.all([
    sb.from('email_campaign_log').select('email, sent_at').eq('campaign_key', CHECKOUT_RECOVERY_KEY).eq('status', 'sent'),
    sb.from('email_campaign_log').select('email').eq('campaign_key', CHECKOUT_FOLLOWUP_KEY).eq('status', 'sent'),
    sb.from('funnel_events').select('email').eq('event', 'checkout_reason'),
  ]);
  if (fErr || f2Err) return NextResponse.json({ ok: false, aborted: true, error: (fErr || f2Err)!.message }, { status: 500 });
  // funnel_events okunamazsa (tablo/kısıt yoksa) cevaplayan bilinmez; ikinci dokunuş yine gider.
  if (aErr) console.error('[checkout-recovery] funnel_events read failed', aErr.message);
  let followups = selectFollowupRecipients(
    ((firstRows || []) as any[]).map((r) => ({ email: String(r.email || ''), sentAt: String(r.sent_at || '') })),
    {
      followupSent: lower(followRows as any[]),
      subscribed: lower(subs as any[]),
      unsubscribed: lower(unsub as any[]),
      answered: lower(answeredRows as any[]),
      exclude: new Set(ADMIN_EMAILS.map((e) => e.toLowerCase())),
    },
  );
  if (canary) followups = [];
  const followupTotal = followups.length;
  followups = followups.slice(0, Math.max(0, limit - recipients.length));

  if (dry) return NextResponse.json({ ok: true, dry: true, key: CHECKOUT_RECOVERY_KEY, since, sessions: sessions.length, total, recipients: recipients.map((r) => ({ ...r, offer: offerOf(r.email) })), followupTotal, followups: followups.length, offer: common });

  let ok = 0, failed = 0;
  for (const r of recipients) {
    try {
      await sendCheckoutRecoveryEmail(r.email, { ...common, ...offerOf(r.email), unsubscribeUrl: unsubscribeUrl(r.email) });
      ok++;
      if (!canary) await sb.from('email_campaign_log').upsert({ campaign_key: CHECKOUT_RECOVERY_KEY, email: r.email, status: 'sent' }, { onConflict: 'campaign_key,email' });
    } catch (e: any) {
      failed++;
      console.error(`[checkout-recovery] ${r.email}:`, e?.message);
      if (!canary) await sb.from('email_campaign_log').upsert({ campaign_key: CHECKOUT_RECOVERY_KEY, email: r.email, status: 'failed', error: String(e?.message || e).slice(0, 300) }, { onConflict: 'campaign_key,email' });
    }
    await sleep(150); // Resend hız sınırı
  }
  let fOk = 0, fFailed = 0;
  for (const email of followups) {
    try {
      await sendCheckoutRecoveryFollowupEmail(email, { ...common, ...offerOf(email), unsubscribeUrl: unsubscribeUrl(email) });
      fOk++;
      await sb.from('email_campaign_log').upsert({ campaign_key: CHECKOUT_FOLLOWUP_KEY, email, status: 'sent' }, { onConflict: 'campaign_key,email' });
    } catch (e: any) {
      fFailed++;
      console.error(`[checkout-recovery] followup ${email}:`, e?.message);
      await sb.from('email_campaign_log').upsert({ campaign_key: CHECKOUT_FOLLOWUP_KEY, email, status: 'failed', error: String(e?.message || e).slice(0, 300) }, { onConflict: 'campaign_key,email' });
    }
    await sleep(150);
  }
  return NextResponse.json({ ok: failed === 0 && fFailed === 0, key: CHECKOUT_RECOVERY_KEY, since, total, sent: ok, failed, followupTotal, followupSent: fOk, followupFailed: fFailed, canary });
}
