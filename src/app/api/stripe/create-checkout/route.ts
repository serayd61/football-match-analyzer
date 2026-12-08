export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { createCheckoutSession, ensureFounderCoupon, PLANS, type PlanId } from '@/lib/stripe';
import { FOUNDER_COUPON_ID, FOUNDER_MONTHS, FOUNDER_PERCENT_OFF, FOUNDER_PLANS, verifyFounderOffer } from '@/lib/site/founder-offer';
import { logFunnelEvent } from '@/lib/site/funnel';
import { countryFromHeaders, isRegionalCountry, regionalMonthlyEnabled, regionalYearlyEnabled } from '@/lib/site/regional';

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Sign in required', code: 'auth' }, { status: 401 });
    }

    // Plan: aylık Pro (varsayılan) veya yıllık (2026-11-04). Stripe trial yok;
    // 7 ücretsiz gün kayıtta kartsız verilir (lib/site/access.ts).
    let requested: unknown = 'PRO';
    let founder: { exp?: unknown; token?: unknown } | null = null;
    try {
      const body = await request.json();
      requested = body?.plan ?? 'PRO';
      founder = body?.founder && typeof body.founder === 'object' ? body.founder : null;
    } catch {
      /* gövdesiz istek = aylık */
    }
    // Bölgesel fiyat (2026-11-16): istek Afrika IP'sinden geliyorsa yıllık $19
    // / aylık $2,99 price'ı seçilir. İstemcinin gönderdiği '*_PPP' dikkate
    // alınmaz; ülke yalnız sunucuda, Vercel başlığından okunur.
    const ipCountry = countryFromHeaders(request.headers);
    const inRegion = isRegionalCountry(ipCountry);
    // Haftalık (2026-12-08): Afrika'da yalnız bölgesel $0,99; price yoksa plan yok
    // (aşağıdaki stripePriceId kontrolü 503 döner), standart $2,99'a düşülmez.
    const planId: PlanId = requested === 'PRO_YEARLY'
      ? (inRegion && regionalYearlyEnabled() ? 'PRO_YEARLY_PPP' : 'PRO_YEARLY')
      : requested === 'PRO_WEEKLY'
        ? (inRegion ? 'PRO_WEEKLY_PPP' : 'PRO_WEEKLY')
        : (inRegion && regionalMonthlyEnabled() ? 'PRO_PPP' : 'PRO');
    const plan = PLANS[planId];
    if (!plan.stripePriceId) {
      console.error(`[create-checkout] price id missing for ${planId} (env not set)`);
      return NextResponse.json({ error: 'This plan is not available right now', code: 'unavailable' }, { status: 503 });
    }

    const userId = (session.user as any).id;
    const userEmail = session.user.email;
    // Kurucu teklifi (2026-12-08): imzalı 48 saatlik bağlantı bu hesaba aitse ve plan aylıksa
    // kupon otomatik uygulanır. Geçersiz/süresi geçmiş imza sessizce yok sayılır (normal fiyat).
    const founderOk = Boolean(founder) && FOUNDER_PLANS.has(planId) && verifyFounderOffer(userEmail, founder?.exp, founder?.token);
    const couponId = founderOk ? await ensureFounderCoupon(FOUNDER_COUPON_ID, FOUNDER_PERCENT_OFF, FOUNDER_MONTHS) : undefined;
    const baseUrl = process.env.NEXTAUTH_URL || 'https://footballanalytics.pro';

    const checkoutSession = await createCheckoutSession({
      userId,
      userEmail,
      priceId: plan.stripePriceId,
      successUrl: `${baseUrl}/dashboard?payment=success`,
      // Kurucu teklifiyle açılan checkout iptal edilirse teklif sayfada kalsın.
      cancelUrl: `${baseUrl}/pricing?payment=cancelled${couponId ? `&fo=${encodeURIComponent(String(founder?.exp))}&ft=${encodeURIComponent(String(founder?.token))}` : ''}`,
      trialDays: plan.trialDays,
      allowPromotionCodes: plan.allowPromotionCodes,
      couponId,
      metadata: { plan: planId, ...(ipCountry ? { ipCountry } : {}), ...(couponId ? { offer: 'founder' } : {}) },
    });

    // Huni (2026-12-08): başlatılan her checkout kaydedilir; ödeme/süre dolumu webhook'tan.
    await logFunnelEvent({ event: 'checkout_started', email: userEmail, plan: planId, country: ipCountry, channel: 'web', ref: couponId ? `founder:${checkoutSession.id}` : checkoutSession.id });

    return NextResponse.json({ success: true, url: checkoutSession.url, plan: planId, founder: Boolean(couponId) });
  } catch (error: any) {
    console.error('Stripe checkout error:', error);
    await logFunnelEvent({ event: 'checkout_error', country: countryFromHeaders(request.headers), channel: 'web' });
    return NextResponse.json({ error: 'Could not start checkout', code: 'checkout', details: error.message }, { status: 500 });
  }
}
