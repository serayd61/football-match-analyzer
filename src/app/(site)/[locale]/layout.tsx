import type { Metadata, Viewport } from 'next';
import { Manrope } from 'next/font/google';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTimeZone, getTranslations, unstable_setRequestLocale } from 'next-intl/server';
import { Analytics } from '@vercel/analytics/react';
import GoogleAnalyticsTag from '@/components/GoogleAnalyticsTag';
import UtmTracker from '@/components/site/UtmTracker';
import CtaTracker from '@/components/site/CtaTracker';
import ReturnPathTracker from '@/components/site/ReturnPathTracker';
import '../site.css';
import AuthProvider from '@/components/AuthProvider';
import GoogleAdsTag from '@/components/GoogleAdsTag';
import { routing, INTL_TAGS, type Locale } from '@/i18n/routing';
import { alternatesFor, SITE_URL } from '@/lib/site/seo';
import { pickMessages } from '@/lib/site/messages';
import SiteHeader from '@/components/site/SiteHeader';
import SiteFooter from '@/components/site/SiteFooter';
import MobileTabBar from '@/components/site/MobileTabBar';
import Onboarding from '@/components/site/Onboarding';
import UpgradeBanner from '@/components/site/UpgradeBanner';
import { PLAN_PRICES, money, yearlyEnabled, yearlySavingPct } from '@/lib/site/plans';
import { REGIONAL_MONTHLY, REGIONAL_YEARLY } from '@/lib/site/regional';
import RegionalStrip from '@/components/site/RegionalStrip';
import { SlipProvider } from '@/components/site/slip/SlipProvider';
import SlipBar from '@/components/site/slip/SlipBar';

// Root layout of the public site (route group `(site)`). It is deliberately
// separate from the legacy app root: no LanguageProvider mount gate, no
// neon navigation, no service-worker prompt — and a real <html lang>.
//
// Manrope (Google Fonts) for everything — v3 redesign 2026-09-26.
// Headings 700, body 400/500/600. One family under both CSS variables.
const manrope = Manrope({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-site-body',
  display: 'swap',
});

// Runs before paint inside the wrapper: applies the saved theme and the
// regional-price flag (fa_ppp cookie → data-ppp, see lib/site/regional.ts).
// Two try blocks: blocked localStorage must not stop the price flag.
const bootScript = `(function(){var s=document.currentScript,w=s&&s.parentElement;if(!w)return;try{var m=document.cookie.match(/(?:^|; )fa_ppp=(my|m|y)(?:;|$)/);if(m){w.setAttribute('data-ppp',m[1])}}catch(e){}try{var t=localStorage.getItem('site-theme');if(t==='light'||t==='dark'){w.setAttribute('data-theme',t)}}catch(e){}})();`;

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f7f5' },
    { media: '(prefers-color-scheme: dark)', color: '#0e1311' },
  ],
  width: 'device-width',
  initialScale: 1,
};

export async function generateMetadata({ params: { locale } }: { params: { locale: string } }): Promise<Metadata> {
  // generateMetadata runs before the layout's notFound() guard, so an unknown
  // first segment (e.g. /images/x.png before the file exists) must not throw.
  const safeLocale: Locale = routing.locales.includes(locale as Locale) ? (locale as Locale) : routing.defaultLocale;
  const t = await getTranslations({ locale: safeLocale, namespace: 'meta' });
  return {
    metadataBase: new URL(SITE_URL),
    title: { absolute: t('siteName'), template: `%s · ${t('siteName')}` },
    description: t('description'),
    alternates: alternatesFor(locale as Locale, '/'),
    // SEO denetimi 2026-10-10: og:locale must be ll_CC (was the bare "en"), the
    // other locales go in og:locale:alternate, and the card is "large image"
    // now that every page has an og:image (opengraph-image.tsx).
    openGraph: {
      siteName: t('siteName'),
      type: 'website',
      locale: INTL_TAGS[safeLocale].replace('-', '_'),
      alternateLocale: routing.locales.filter((l) => l !== safeLocale).map((l) => INTL_TAGS[l].replace('-', '_')),
    },
    twitter: { card: 'summary_large_image', site: '@fanalytics_pro' },
    manifest: '/manifest.json',
    icons: {
      icon: [
        { url: '/favicon.ico', sizes: '48x48' },
        { url: '/icons/favicon.svg', type: 'image/svg+xml' },
        { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
        { url: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
      ],
      apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
    },
  };
}

export default async function LocaleLayout({
  children,
  params: { locale },
}: {
  children: React.ReactNode;
  params: { locale: string };
}) {
  if (!routing.locales.includes(locale as Locale)) notFound();
  unstable_setRequestLocale(locale);
  // Only the namespaces client components read (lib/site/messages.ts) — SEO Faz 0.
  const messages = pickMessages(await getMessages());
  const timeZone = await getTimeZone();
  const t = await getTranslations('nav');
  // Pro şeridi (UpgradeBanner, 2026-11-14): metinler sunucudan; durum istemcide /api/site/access'ten.
  const tp = await getTranslations('paywall');

  return (
    <html lang={locale}>
      <body className={manrope.variable} style={{ ['--font-site-head' as string]: 'var(--font-site-body)' }}>
        {/* suppressHydrationWarning: boot script bu öğeye data-theme / data-ppp ekler (yalnız bu öğenin öznitelikleri) */}
        <div className="site flex min-h-screen flex-col" suppressHydrationWarning>
          <script dangerouslySetInnerHTML={{ __html: bootScript }} />
          <AuthProvider>
            <NextIntlClientProvider messages={messages} timeZone={timeZone}>
              {/* Kuponum (slip-1.0): kullanıcı kuponu istemcide durur; çubuk üyeye, bacak varken */}
              <SlipProvider>
                <a href="#main" className="skip-link">{t('skipToContent')}</a>
                <SiteHeader />
                <UpgradeBanner
                  pricingHref={`/${locale}/pricing`}
                  yearlyOnWeb={yearlyEnabled()}
                  labels={{
                    kickerTrial: tp('offerKicker'), kickerExpired: tp('bannerKicker'),
                    titleYearly: tp('offerTitleYearly', { pct: yearlySavingPct() }), titleMonthly: tp('bannerTitle', { price: money(PLAN_PRICES.monthly.amount) }), titleApp: tp('offerTitleApp'),
                    // Bölgesel ziyaretçi (fa_ppp): aynı cümleler bölgesel rakamlarla; seçim CSS'te (Regional.tsx).
                    titleYearlyRegional: tp('offerTitleYearly', { pct: yearlySavingPct(REGIONAL_MONTHLY.amount, REGIONAL_YEARLY.amount) }),
                    titleMonthlyRegional: tp('bannerTitle', { price: money(REGIONAL_MONTHLY.amount) }),
                    kickerRegional: tp('regionalKicker'),
                    lead: tp('bannerLead'), cta: tp('bannerCta'),
                    kickerUpdate: tp('updateKicker'), titleUpdate: tp('updateTitle'), ctaUpdate: tp('appUpdateCta'),
                    close: tp('bannerClose'),
                  }}
                />
                <RegionalStrip
                  pricingHref={`/${locale}/pricing`}
                  labels={{
                    kicker: tp('regionalKicker'),
                    title: tp('regionalStrip', { monthly: money(REGIONAL_MONTHLY.amount), stdMonthly: money(PLAN_PRICES.monthly.amount) }),
                    cta: tp('bannerCta'), close: tp('bannerClose'),
                  }}
                />
                <main id="main" className="flex-1">{children}</main>
                <SiteFooter />
                <MobileTabBar />
                <SlipBar />
                <Onboarding />
              </SlipProvider>
            </NextIntlClientProvider>
          </AuthProvider>
        </div>
        <Analytics />
        {/* GA4 on the public site too (2026-10-18): until now only the members' app layout loaded it, so
            organic visits to match/league/data pages were invisible. Same property, same env var. */}
        {process.env.NEXT_PUBLIC_GA_ID && <GoogleAnalyticsTag gaId={process.env.NEXT_PUBLIC_GA_ID} />}
        <UtmTracker />
        <CtaTracker />
        <ReturnPathTracker />
        {process.env.NEXT_PUBLIC_GOOGLE_ADS_ID && <GoogleAdsTag adsId={process.env.NEXT_PUBLIC_GOOGLE_ADS_ID} />}
      </body>
    </html>
  );
}
