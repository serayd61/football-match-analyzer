// Members-only surfaces (2026-09-08, restyled 2026-09-11). Server components.
//   <Paywall/>      — the page body for an account whose 7-day trial is over.
//   <TrialNotice/>  — one line above gated content while the trial runs.
//   <LockedBlock/>  — landing-page stand-in for a table an anonymous visitor
//                     must not see (count only, sign-up CTA).
//   <LockedPick/>   — the blurred pick text + "Unlock with Pro →" link used on
//                     prediction cards and the match page.
//   <AnonWall/>     — SEO Faz 0 (2026-10-17): the page body for an anonymous
//                     visitor on a members-only page (200 + noindex instead of
//                     a 307 to /login?callbackUrl=…).
// Sign-in / register links carry rel="nofollow": /login is noindex and was the
// most internally linked URL on the site.
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { signInHref, type SiteAccess } from '@/lib/site/access';
import { isTwa } from '@/lib/site/twa';
import { PLAN_PRICES, money } from '@/lib/site/plans';
import { REGIONAL_MONTHLY } from '@/lib/site/regional';
import Regional from '@/components/site/Regional';
import { PRICING_HREF, REGISTER_HREF, SIGNIN_HREF } from '@/lib/site/auth-links';
import AppPlansLink from '@/components/site/AppPlansLink';
import { RiskNote } from './Risk';

// Account and billing now live on the localized site. The constants live in a
// pure module (lib/site/auth-links.ts) so the anonymous ISR tree can import
// them without pulling `isTwa()` → next/headers in with them; re-exported here
// because most call sites already import them from this file.
export { REGISTER_HREF, SIGNIN_HREF, PRICING_HREF } from '@/lib/site/auth-links';

// Inside the Google Play app nothing may point at a non-Play checkout (Play
// payments policy, see lib/site/twa.ts). 2026-11-14: the app does sell Pro
// since v1.3.0 (Play Billing on /pricing), so the in-app paywall now carries
// <AppPlansLink>: "See plans" when the billing bridge is there, "Update the
// app" on older versions. It used to say "subscriptions are not available in
// this app" and offered no way to buy.
// 2026-12-08: "deneme bitti" duvarı yerine "ücretsiz plan" dili; `lockedCount`
// verilirse (ör. /picks) o gün kilitli kalan güçlü seçim sayısı da yazılır.
export async function Paywall({ lockedCount }: { lockedCount?: number } = {}) {
  const t = await getTranslations('paywall');
  const twa = isTwa();
  return (
    <section className="my-8 grid gap-6 rounded-[14px] border border-s-line bg-s-surface p-6 shadow-[var(--s-shadow)] lg:grid-cols-[1fr_1fr] lg:p-8" aria-labelledby="paywall-title">
      <div>
        <p className="kicker">{t('expiredKicker')}</p>
        <h2 id="paywall-title" className="mt-2 text-[30px]">{t('expiredTitle')}</h2>
        <p className="mt-3 max-w-xl text-[15px] text-s-muted">{twa ? t('twaLead') : t('expiredLead')}</p>
        {lockedCount != null && lockedCount > 0 && (
          <p className="num mt-3 text-[15px] font-semibold text-s-accent-700" data-locked-count={lockedCount}>{t('lockedToday', { n: lockedCount })}</p>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          {twa
            ? <AppPlansLink plans={t('expiredCta')} update={t('appUpdateCta')} className="btn btn-primary" location="paywall_app" />
            : <Link href={PRICING_HREF} className="btn btn-primary">{t('expiredCta')}</Link>}
          <Link href="/performance" className="btn btn-secondary">{t('expiredAlt')}</Link>
        </div>
      </div>
      <RiskNote className="max-w-md self-end lg:justify-self-end">{t('expiredNote')}</RiskNote>
    </section>
  );
}

export async function TrialNotice({ access }: { access: SiteAccess }) {
  if (access.state !== 'trial') return null;
  const t = await getTranslations('paywall');
  return (
    <p role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-s-line bg-s-surface px-4 py-2.5 text-[14px]">
      <span>{t('trialLeft', { days: access.trialDaysLeft })}</span>
      {isTwa()
        ? <AppPlansLink plans={`${t('trialCta')} →`} update={`${t('appUpdateCta')} →`} className="font-semibold text-s-accent hover:text-s-accent-600" location="trial_notice_app" />
        : <Link href={PRICING_HREF} className="font-semibold text-s-accent hover:text-s-accent-600">{t('trialCta')} →</Link>}
    </p>
  );
}

export async function LockedBlock({ count, lead }: { count: number; lead?: string }) {
  const t = await getTranslations('paywall');
  return (
    <div className="rule-b-1 mt-3 grid gap-4 py-6 sm:grid-cols-[1fr_auto] sm:items-end">
      <div>
        <p className="text-[20px] font-extrabold">{count > 0 ? t('lockedCount', { n: count }) : t('lockedTitle')}</p>
        <p className="mt-1 max-w-lg text-[14px] text-s-muted">{lead ?? t('lockedLead')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Link href={REGISTER_HREF} rel="nofollow" className="btn btn-primary">{t('lockedCta')}</Link>
        <Link href={SIGNIN_HREF} rel="nofollow" className="text-sm font-semibold hover:text-s-accent-600">{t('lockedSignIn')}</Link>
      </div>
    </div>
  );
}

export async function LockedPick({ size = 'sm' }: { size?: 'sm' | 'lg' }) {
  const t = await getTranslations('paywall');
  const cls = `font-semibold text-s-accent hover:text-s-accent-600 ${size === 'lg' ? 'btn btn-primary btn-block mt-2 !text-s-brand-ink' : 'text-[12px]'}`;
  return (
    <span className="flex flex-col gap-1">
      <span aria-hidden className={`blur-locked ${size === 'lg' ? 'text-[24px] font-extrabold' : 'text-[13px] font-semibold'}`} style={size === 'lg' ? { filter: 'blur(6px)' } : undefined}>{t('hiddenPick')}</span>
      <span className="sr-only">{t('hiddenPick')}</span>
      {/* In the app the label carries no price: Play shows its own localized one on /pricing. */}
      {isTwa()
        ? <AppPlansLink plans={t('unlock')} update={t('appUpdateCta')} className={cls} location="locked_pick_app" />
        : <Link href={PRICING_HREF} className={cls}>{size === 'lg' ? <Regional std={t('unlockLong', { price: money(PLAN_PRICES.monthly.amount) })} reg={t('unlockLong', { price: money(REGIONAL_MONTHLY.amount) })} /> : t('unlock')}</Link>}
    </span>
  );
}

/** Anonymous visitor on a members-only page: title, the locked copy and sign-up / sign-in that return to `path`. */
export async function AnonWall({ locale, path, title, lead }: { locale: string; path: string; title: string; lead?: string }) {
  const t = await getTranslations('paywall');
  return (
    <section className="my-8 grid gap-6 rounded-[14px] border border-s-line bg-s-surface p-6 shadow-[var(--s-shadow)] lg:grid-cols-[1fr_1fr] lg:p-8" aria-labelledby="anon-wall-title">
      <div>
        <p className="kicker">{t('lockedTitle')}</p>
        <h2 id="anon-wall-title" className="mt-2 text-[30px]">{title}</h2>
        <p className="mt-3 max-w-xl text-[15px] text-s-muted">{lead ?? t('lockedLead')}</p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link href={signInHref(locale, path, true)} rel="nofollow" className="btn btn-primary">{t('lockedCta')}</Link>
          <Link href={signInHref(locale, path)} rel="nofollow" className="text-sm font-semibold hover:text-s-accent-600">{t('lockedSignIn')}</Link>
        </div>
      </div>
      <RiskNote className="max-w-md self-end lg:justify-self-end">{t('expiredNote')}</RiskNote>
    </section>
  );
}
