// Founder offer for regular free users (2026-12-08).
//
// Data (2026-12-08): payers come mostly from people who open many matches
// (2 of 18 heavy viewers paid; 0 of 46 at 5–19 views). 15 free users opened
// ≥ 8 matches in the last 30 days, 46 opened ≥ 3. These people use the site
// but never got a reason to decide now.
//
// Offer: 50% off the first 3 months of the monthly plan, applied
// automatically (no code to type) through a signed link that is valid for
// 48 hours. Works on the regional (Africa) monthly price as well — the
// "no coupons on regional prices" rule (regional.ts) is about the public
// PRO50 code, not this one-off, personal link.
//
// Pure module except the HMAC (node:crypto) — unit-testable.
import crypto from 'node:crypto';

export const FOUNDER_CAMPAIGN_KEY = 'founder-offer-2026-12';
/** Stripe coupon id, created on first use by ensureFounderCoupon (lib/stripe.ts). */
export const FOUNDER_COUPON_ID = 'FOUNDER50_3M';
export const FOUNDER_PERCENT_OFF = 50;
export const FOUNDER_MONTHS = 3;
export const FOUNDER_HOURS = 48;
/** Plans the coupon applies to (monthly only; yearly keeps its own discount). */
export const FOUNDER_PLANS: ReadonlySet<string> = new Set(['PRO', 'PRO_PPP']);

function secret(): string {
  return process.env.NEXTAUTH_SECRET || process.env.CRON_SECRET || 'fallback-unsub-secret';
}

/** Signature over (email, expiry): the link only works for that account, until that time. */
export function founderToken(email: string, exp: number): string {
  return crypto.createHmac('sha256', secret()).update(`founder:${email.toLowerCase().trim()}:${exp}`).digest('hex').slice(0, 24);
}

/** exp is unix seconds. False when expired, malformed, or signed for another email. */
export function verifyFounderOffer(email: string | null | undefined, exp: unknown, token: unknown, now = Date.now()): boolean {
  if (!email || typeof token !== 'string') return false;
  const e = typeof exp === 'string' ? parseInt(exp, 10) : typeof exp === 'number' ? exp : NaN;
  if (!Number.isFinite(e) || e * 1000 < now) return false;
  const expected = founderToken(email, e);
  if (token.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  } catch {
    return false;
  }
}

export const founderExpiry = (now = Date.now()) => Math.floor(now / 1000) + FOUNDER_HOURS * 3600;

/** /pricing link carried in the email. */
export function founderOfferUrl(siteUrl: string, email: string, exp: number): string {
  return `${siteUrl}/pricing?fo=${exp}&ft=${founderToken(email, exp)}`;
}

export interface FounderCandidate {
  email: string;
  /** matches opened in the last 30 days (site_match_views) */
  views30: number;
  /** trial over and no active subscription */
  free: boolean;
}

/** Who gets the offer: free users with at least minViews opened matches, once. */
export function selectFounderRecipients(
  rows: FounderCandidate[],
  opts: { minViews?: number; unsubscribed: Set<string>; alreadySent: Set<string>; exclude: Set<string> },
): FounderCandidate[] {
  const min = opts.minViews ?? 5;
  const seen = new Set<string>();
  const out: FounderCandidate[] = [];
  for (const r of rows) {
    const e = r.email.toLowerCase().trim();
    if (!e || seen.has(e)) continue;
    seen.add(e);
    if (!r.free || r.views30 < min) continue;
    if (opts.unsubscribed.has(e) || opts.alreadySent.has(e) || opts.exclude.has(e)) continue;
    out.push({ ...r, email: e });
  }
  return out.sort((a, b) => b.views30 - a.views30);
}
