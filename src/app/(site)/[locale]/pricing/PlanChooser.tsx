'use client';

import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import PlayPurchase, { type PlayLabels } from './PlayPurchase';
import { PLAY_PAY_ALT_URL, type PlayAlt } from '@/lib/site/play-methods';

type Labels = {
  title: string; lead: string;
  freeName: string; freeSub: string; freePrice: string; freeFor: string; free: string[]; freeNot: string; freeCta: string;
  proName: string; proSub: string; mostPopular: string; perMonth: string; perYear: string; noteMonthly: string; noteYearly: string; regionalNote: string;
  billingWeekly: string; perWeek: string; noteWeekly: string;
  billingMonthly: string; billingYearly: string; saveBadge: string; promoNote: string; promoShort: string;
  pro: string[]; proCta: string; proCtaSignedIn: string; loading: string; signInFirst: string; error: string;
  twaSignIn: string;
  appUpdateNote: string; appUpdateCta: string; playUnavailable: string; playRetry: string;
  playNote: string; playSuccess: string; playPending: string; playError: string; playManage: string;
  playAltTitle: string; playAltText: string; playAltCta: string; playAltCancelled: string;
  founderTitle: string; founderText: string; founderLeft: string; founderSignIn: string;
};

export type Billing = 'weekly' | 'monthly' | 'yearly';

// Client half of the pricing page: the plan columns and the checkout call.
// `purchasable=false` is the Google Play (TWA) build: the plan comparison stays,
// but the price and the checkout button are not
// rendered (Play payments policy — see src/lib/site/twa.ts).
// 2026-11-04: monthly / yearly toggle (yearly only when the server says the
// Stripe price exists) and the year-end promo note on the monthly view.
export default function PlanChooser({ locale, signedIn, isPro, purchasable = true, accountId = null, price, yearlyPrice, yearlyEnabled = false, weeklyPrice, weeklyEnabled = false, regional = false, promo, founder = null, founderLink = null, playAlt = null, cancelled = false, labels: l }: {
  locale: string; signedIn: boolean; isPro: boolean; purchasable?: boolean;
  /** signed-in user id — Play Billing attribution (obfuscatedExternalAccountId) */
  accountId?: string | null;
  /** monthly Pro price, formatted */ price: string;
  /** yearly Pro price, formatted */ yearlyPrice?: string;
  yearlyEnabled?: boolean;
  /** weekly Pro price, formatted ($2.99, Africa $0.99) */ weeklyPrice?: string;
  weeklyEnabled?: boolean;
  /** prices are the regional ones ($2.99 / $19 Africa) — shows the regionalNote on both views (lib/site/regional.ts) */
  regional?: boolean;
  /** active promotion code for the monthly plan (null when the campaign is over) */
  promo?: string | null;
  /** verified founder offer for this account (lib/site/founder-offer.ts) */
  founder?: { exp: string; token: string; expiresAt: number } | null;
  /** raw ?fo/&ft from the URL — kept through the sign-in redirect */
  founderLink?: { exp: string; token: string } | null;
  /** Africa: Google Play as a second way to pay (lib/site/play-methods.ts); null hides the box */
  playAlt?: PlayAlt | null;
  /** back from a Stripe checkout closed without paying (?payment=cancelled) */
  cancelled?: boolean;
  labels: Labels;
}) {
  const router = useRouter();
  // No Stripe trial (weekly removed 2026-10-13). Yearly is the default when
  // available: the toggle shows the cheaper per-month figure first.
  // Kurucu teklifi yalnız aylıkta geçer → sayfa aylıkla açılır.
  const [billing, setBilling] = useState<Billing>(yearlyEnabled && !founder ? 'yearly' : 'monthly');
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!founder) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, [founder]);
  const hoursLeft = founder && now != null ? Math.max(0, Math.ceil((founder.expiresAt - now) / 3_600_000)) : null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const yearly = yearlyEnabled && billing === 'yearly';
  const weekly = weeklyEnabled && billing === 'weekly';
  const planKey = yearly ? 'PRO_YEARLY' : weekly ? 'PRO_WEEKLY' : 'PRO';

  useEffect(() => { track.viewPricing(); }, []);

  const subscribe = async () => {
    if (!signedIn) {
      track.ctaClick('pricing_page', yearly ? 'subscribe_logged_out_yearly' : weekly ? 'subscribe_logged_out_weekly' : 'subscribe_logged_out');
      const back = founderLink ? `/${locale}/pricing?fo=${encodeURIComponent(founderLink.exp)}&ft=${encodeURIComponent(founderLink.token)}` : `/${locale}/pricing`;
      router.push(`/login?callbackUrl=${encodeURIComponent(back)}`);
      return;
    }
    track.beginCheckout();
    setLoading(true); setError('');
    try {
      const res = await fetch('/api/stripe/create-checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: planKey, ...(founder && planKey === 'PRO' ? { founder: { exp: founder.exp, token: founder.token } } : {}) }),
      });
      const data = await res.json();
      if (data?.url) { window.location.href = data.url; return; }
      setError(l.error);
    } catch { setError(l.error); }
    setLoading(false);
  };

  const playBox = purchasable && !isPro && playAlt ? (
    <div className={`rounded-[10px] border px-4 py-3 text-[14px] ${cancelled ? 'border-s-accent bg-s-surface' : 'border-s-line bg-s-surface'}`} data-play-alt={playAlt.country}>
      <p className="font-semibold">{l.playAltTitle}</p>
      <p className="mt-1 text-s-muted">{l.playAltText}</p>
      <a href={PLAY_PAY_ALT_URL} target="_blank" rel="noopener" className="btn btn-secondary btn-sm mt-3" data-cta="pricing_play_alt"
        onClick={() => track.ctaClick(cancelled ? 'pricing_play_alt_cancelled' : 'pricing_play_alt', playAlt.country)}>{l.playAltCta}</a>
    </div>
  ) : null;

  return (
    <>
      {/* Top grid */}
      <div className="grid items-end gap-6 pb-8 pt-12 lg:grid-cols-2 lg:pt-16">
        <h1 className="max-w-[16ch] text-[36px] sm:text-[48px]">{l.title}</h1>
        <div>
          <p className="max-w-[440px] text-[16px] text-s-muted">{l.lead}</p>
        </div>
      </div>

      {purchasable && !isPro && (founder || (founderLink && !signedIn)) && (
        <div className="mb-6 rounded-[12px] border-2 border-s-accent bg-s-surface px-5 py-4" data-founder-offer>
          <p className="text-[18px] font-extrabold">{l.founderTitle}</p>
          {founder ? <p className="mt-1 text-[15px]">{l.founderText}</p> : <p className="mt-1 text-[15px]">{l.founderSignIn}</p>}
          {hoursLeft != null && <p className="num mt-2 text-[14px] font-semibold text-s-accent-700">{l.founderLeft.replace('{h}', String(hoursLeft))}</p>}
        </div>
      )}

      {cancelled && playBox && <p role="status" className="mb-3 text-[14px] font-semibold text-s-accent-700">{l.playAltCancelled}</p>}
      {cancelled && playBox && <div className="mb-6">{playBox}</div>}

      {/* Billing toggle (only when the yearly or weekly plan exists and prices are shown) */}
      {purchasable && (yearlyEnabled || weeklyEnabled) && (
        <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label={[weeklyEnabled && l.billingWeekly, l.billingMonthly, yearlyEnabled && l.billingYearly].filter(Boolean).join(' / ')}>
          {weeklyEnabled && <button type="button" onClick={() => setBilling('weekly')} aria-pressed={billing === 'weekly'} className={`btn btn-sm ${billing === 'weekly' ? 'btn-primary' : 'btn-secondary'}`}>{l.billingWeekly}</button>}
          <button type="button" onClick={() => setBilling('monthly')} aria-pressed={billing === 'monthly'} className={`btn btn-sm ${billing === 'monthly' ? 'btn-primary' : 'btn-secondary'}`}>{l.billingMonthly}</button>
          {yearlyEnabled && <button type="button" onClick={() => setBilling('yearly')} aria-pressed={billing === 'yearly'} className={`btn btn-sm ${billing === 'yearly' ? 'btn-primary' : 'btn-secondary'}`}>
            {l.billingYearly} <span className="tag tag-accent ml-1">{l.saveBadge}</span>
          </button>}
          {promo && <span className="text-[13px] text-s-muted">{l.promoShort}</span>}
        </div>
      )}

      {/* Plan columns */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card card-flat !gap-5" aria-labelledby="plan-free">
          <div>
            <h3 id="plan-free" className="text-[24px]">{l.freeName}</h3>
            <p className="mt-1 text-[14px] text-s-muted">{l.freeSub}</p>
          </div>
          <p className="flex items-baseline gap-2"><span className="num text-[48px] font-extrabold leading-none">{l.freePrice}</span><span className="text-[14px] text-s-muted">{l.freeFor}</span></p>
          <ul className="flex flex-col gap-2.5 border-t border-s-line pt-4 text-[15px]">
            {l.free.map((f) => <li key={f} className="flex gap-2.5"><Check size={18} className="mt-0.5 shrink-0 text-s-win" aria-hidden />{f}</li>)}
            <li className="pt-1 text-[14px] text-s-muted">{l.freeNot}</li>
          </ul>
          <Link href="/login?mode=register" className="btn btn-secondary btn-lg btn-block mt-auto">{l.freeCta}</Link>
        </section>

        <section className="card card-accent !gap-5" aria-labelledby="plan-pro">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 id="plan-pro" className="text-[24px]">{l.proName}</h3>
              <p className="mt-1 text-[14px] text-s-muted">{l.proSub}</p>
            </div>
            <span className="tag tag-accent">{l.mostPopular}</span>
          </div>
          {purchasable && (
            <div>
              <p className="flex items-baseline gap-2">
                <span className="num text-[48px] font-extrabold leading-none">{yearly ? yearlyPrice : weekly ? weeklyPrice : price}</span>
                {/* eğik çizgi burada: çeviri değeri "/mese" olunca Google onu adres sanıp taradı (SC 404, 2026-11-12) */}
                <span className="text-[14px] text-s-muted">/{yearly ? l.perYear : weekly ? l.perWeek : l.perMonth}</span>
              </p>
              <p className="mt-2 text-[14px] text-s-accent-700">{yearly ? l.noteYearly : weekly ? l.noteWeekly : l.noteMonthly}</p>
              {regional && <p className="mt-2 rounded-[8px] border border-s-line bg-s-surface px-3 py-2 text-[13px]">{l.regionalNote}</p>}
              {/* Promo note on both views (2026-11-04): the page opens on Yearly, so a monthly-only note was invisible. */}
              {promo && <p className="mt-2 rounded-[8px] border border-s-line bg-s-surface px-3 py-2 text-[13px]">{l.promoNote}</p>}
            </div>
          )}
          <ul className="flex flex-col gap-2.5 border-t border-s-line pt-4 text-[15px]">
            {l.pro.map((f) => <li key={f} className="flex gap-2.5"><Check size={18} className="mt-0.5 shrink-0 text-s-win" aria-hidden />{f}</li>)}
          </ul>
          {!purchasable ? (
            // Google Play app: Play Billing when the app bridge supports it
            // (v1.3.0+), otherwise the old no-price policy-safe body.
            <PlayPurchase
              locale={locale}
              signedIn={signedIn}
              isPro={isPro}
              accountId={accountId}
              labels={{
                perMonth: l.perMonth, perYear: l.perYear, perWeek: l.perWeek, loading: l.loading,
                twaSignIn: l.twaSignIn,
                appUpdateNote: l.appUpdateNote, appUpdateCta: l.appUpdateCta, playUnavailable: l.playUnavailable, playRetry: l.playRetry,
                playNote: l.playNote, playSuccess: l.playSuccess, playPending: l.playPending, playError: l.playError, playManage: l.playManage,
              } satisfies PlayLabels}
            />
          ) : isPro ? (
            <Link href="/account" className="btn btn-secondary btn-block">{l.proCtaSignedIn}</Link>
          ) : (
            <button type="button" onClick={subscribe} disabled={loading} className="btn btn-primary btn-lg btn-block mt-auto">
              {loading ? l.loading : signedIn ? l.proCtaSignedIn : l.proCta}
            </button>
          )}
          {purchasable && !signedIn && <p className="text-[13px] text-s-muted">{l.signInFirst}</p>}
          {!cancelled && playBox}
          {error && <p role="alert" className="risk-note">{error}</p>}
        </section>
      </div>
    </>
  );
}
