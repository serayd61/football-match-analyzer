import type { Metadata } from 'next';
import { getServerSession } from 'next-auth';
import { headers } from 'next/headers';
import { getTranslations, unstable_setRequestLocale } from 'next-intl/server';
import { authOptions } from '@/lib/auth';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { alternatesFor } from '@/lib/site/seo';
import { Page } from '@/components/site/ui';
import { getSiteAccess } from '@/lib/site/access';
import { PLAN_PRICES, PROMO, money, promoActive, promoMonthly, yearlyEnabled, yearlyPerMonth, yearlySavingPct } from '@/lib/site/plans';
import { countryFromHeaders, pricesFor, weeklyFor } from '@/lib/site/regional';
import { isTwa } from '@/lib/site/twa';
import { logFunnelEvent } from '@/lib/site/funnel';
import { playAltFor } from '@/lib/site/play-methods';
import { FOUNDER_MONTHS, FOUNDER_PERCENT_OFF, verifyFounderOffer } from '@/lib/site/founder-offer';
import PlanChooser from './PlanChooser';

// Pricing (Modernist redesign 2026-09-11), localized. Top grid: H1 + intro;
// two plan columns split by a 2px rule; an honest "what you are buying"
// paragraph at the bottom. Prices mirror src/lib/stripe.ts. Checkout goes
// through /api/stripe/create-checkout. 2026-11-04: monthly/yearly toggle
// (yearly only once STRIPE_PRICE_ID_YEARLY is set) + year-end promo note.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params: { locale } }: { params: { locale: string } }): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'v2.pricing' });
  // SEO denetimi 2026-10-10: the <title> is the descriptive metaTitle; the slogan stays as the H1.
  return { title: t('metaTitle'), description: t('lead'), alternates: alternatesFor(locale as Locale, '/pricing') };
}

export default async function PricingPage({ params: { locale }, searchParams }: { params: { locale: string }; searchParams?: { payment?: string; fo?: string; ft?: string } }) {
  unstable_setRequestLocale(locale);
  const t = await getTranslations('v2.pricing');
  const access = await getSiteAccess();
  // Google Play app: no Stripe checkout (Play payments policy, lib/site/twa.ts).
  // App v1.3.0+ sells through Play Billing instead (PlayPurchase.tsx), which
  // needs the signed-in user id to attribute the purchase.
  const purchasable = !isTwa();
  const accountId = purchasable ? null : (((await getServerSession(authOptions).catch(() => null))?.user as any)?.id as string | undefined) || null;
  const yearly = yearlyEnabled();
  // Bölgesel fiyat (2026-11-16, lib/site/regional.ts): Afrika IP'sine aylık
  // $2,99 / yıllık $19 gösterilir; checkout aynı başlıktan aynı kararı verir.
  // Bölgesel planlarda kupon alanı kapalı → PRO50 notu da gösterilmez.
  const { monthly: monthlyAmount, yearly: yearlyAmount, regional } = pricesFor(countryFromHeaders(headers()));
  const promo = promoActive() && !regional ? PROMO.code : null;
  // Haftalık (2026-12-08): standart $2,99, Afrika $0,99; price yoksa gizli.
  const weekly = weeklyFor(countryFromHeaders(headers()));
  // Kurucu teklifi (lib/site/founder-offer.ts): imza bu hesaba ait ve süresi dolmamışsa
  // aylık plana %50 × 3 ay otomatik uygulanır. Oturum yoksa bağlantı girişten sonra geri gelir.
  const fo = searchParams?.fo, ft = searchParams?.ft;
  const founderLink = purchasable && fo && ft ? { exp: fo, token: ft } : null;
  const founder = founderLink && access.state !== 'pro' && verifyFounderOffer(access.email, fo, ft)
    ? { ...founderLink, expiresAt: parseInt(fo!, 10) * 1000 } : null;
  // Afrika: kart yerine Google Play ile ödeme yolu (lib/site/play-methods.ts).
  const playAlt = purchasable && access.state !== 'pro' ? playAltFor(countryFromHeaders(headers())) : null;
  const cancelled = searchParams?.payment === 'cancelled';
  // Huni (2026-12-08): oturumlu ziyaret (anonim sayılmaz; rapor kişi başı tekil).
  if (access.email && access.state !== 'pro') {
    await logFunnelEvent({ event: 'pricing_view', email: access.email, country: countryFromHeaders(headers()), channel: purchasable ? 'web' : 'app' });
  }

  return (
    <Page>
      <PlanChooser
        locale={locale}
        signedIn={access.state !== 'anon'}
        isPro={access.state === 'pro'}
        purchasable={purchasable}
        accountId={accountId}
        price={money(monthlyAmount)}
        yearlyPrice={money(yearlyAmount)}
        yearlyEnabled={yearly}
        weeklyPrice={weekly ? money(weekly.amount) : undefined}
        weeklyEnabled={Boolean(weekly)}
        regional={regional}
        promo={founder ? null : promo}
        founder={founder}
        founderLink={founderLink}
        playAlt={playAlt}
        cancelled={cancelled}
        labels={{
          title: t('title'), lead: t('lead'),
          freeName: t('freeName'), freeSub: t('freeSub'), freePrice: t('freePrice'), freeFor: t('freeFor'),
          free: [t('free1'), t('free2'), t('free3')], freeNot: t('freeNot'), freeCta: t('freeCta'),
          proName: t('proName'), proSub: t('proSub'), mostPopular: t('mostPopular'), perMonth: t('perMonth'), perYear: t('perYear'),
          noteMonthly: t('noteMonthly'),
          noteYearly: t('noteYearly', { yearly: money(yearlyAmount), perMonth: money(yearlyPerMonth(yearlyAmount)) }),
          regionalNote: t('regionalNote', { monthly: money(monthlyAmount), yearly: money(yearlyAmount), stdMonthly: money(PLAN_PRICES.monthly.amount), stdYearly: money(PLAN_PRICES.yearly.amount) }),
          billingWeekly: t('billingWeekly'), perWeek: t('perWeek'), noteWeekly: t('noteWeekly'),
          billingMonthly: t('billingMonthly'), billingYearly: t('billingYearly'), saveBadge: t('saveBadge', { pct: yearlySavingPct(monthlyAmount, yearlyAmount) }),
          promoNote: t('promoNote', { code: PROMO.code, pct: PROMO.percentOff, months: PROMO.months, promoMonthly: money(promoMonthly()) }),
          promoShort: t('promoShort', { code: PROMO.code, pct: PROMO.percentOff }),
          pro: [t('pro1'), t('pro2'), t('pro3'), t('pro4'), t('pro5')],
          proCta: t('proCta'), proCtaSignedIn: t('proCtaSignedIn'), loading: t('loading'), signInFirst: t('signInFirst'), error: t('error'),
          twaSignIn: t('twaSignIn'),
          appUpdateNote: t('appUpdateNote'), appUpdateCta: t('appUpdateCta'), playUnavailable: t('playUnavailable'), playRetry: t('playRetry'),
          playAltTitle: t('playAltTitle'),
          playAltText: playAlt?.methods.length ? t('playAltText', { methods: playAlt.methods.join(', ') }) : t('playAltGeneric'),
          playAltCta: t('playAltCta'), playAltCancelled: t('playAltCancelled'),
          founderTitle: t('founderTitle', { pct: FOUNDER_PERCENT_OFF, months: FOUNDER_MONTHS }),
          founderText: t('founderText', { price: money(Math.round(monthlyAmount * (100 - FOUNDER_PERCENT_OFF)) / 100), months: FOUNDER_MONTHS, full: money(monthlyAmount) }),
          founderLeft: t('founderLeft', { h: '{h}' }), founderSignIn: t('founderSignIn'),
          playNote: t('playNote'), playSuccess: t('playSuccess'), playPending: t('playPending'), playError: t('playError'), playManage: t('playManage'),
        }}
      />
      <div className="mb-16 mt-10 grid gap-6 rounded-[14px] border border-s-line bg-s-surface p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:p-8">
        <h2 className="text-[22px]">{t('buyTitle')}</h2>
        <div>
          <p className="text-[15px] text-s-muted">{t('buyText')}</p>
          <p className="mt-3 text-[15px]"><Link href="/performance" className="font-semibold hover:text-s-accent-600">{t('trackLink')}</Link></p>
        </div>
      </div>
    </Page>
  );
}
