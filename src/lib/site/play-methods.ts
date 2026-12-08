// Google Play as the payment route for Africa (2026-12-08).
//
// Why: 29 of 30 Stripe checkouts (Oct 13–Nov 16) closed unpaid and the
// audience is mostly African. Many local cards (Nigeria's Verve) and mobile
// money wallets are not accepted by Stripe, but Google Play takes them, and
// the Play prices are already localized (NG fa_pro_monthly NGN 4,380 ≈ $3,
// KE KES 500 ≈ $3.9, verified in Play Console 2026-12-08). Zero real Play
// purchases so far: web visitors never learn that the app is a way to pay.
//
// Rule: on the web /pricing page, a visitor from a regional (Africa) country
// sees a "pay with Google Play" box next to the card checkout. Steering from
// the web to Play is allowed; the reverse (app → web checkout) is not.
//
// Local methods per country from Google Play Help "Accepted payment methods"
// (support.google.com/googleplay/answer/2651410, read 2026-12-08). Countries
// without an entry get the generic line (cards via Google Play). Re-check the
// list when adding a country; do not promise a wallet that is not listed.
import { isRegionalCountry } from './regional';
import { PLAY_STORE_URL } from './app-links';

export const PLAY_LOCAL_METHODS: Readonly<Record<string, readonly string[]>> = {
  NG: ['Verve'],
  GH: ['MTN Mobile Money', 'Vodafone Cash'],
  KE: ['Airtel Money'],
};

/** Play listing link for this box (UTM so installs from it are countable). */
export const PLAY_PAY_ALT_URL = `${PLAY_STORE_URL}&utm_source=website&utm_medium=pricing&utm_campaign=pay_with_play`;

export type PlayAlt = { country: string; methods: string[] };

/** The Play alternative for this visitor, or null outside the regional countries. */
export function playAltFor(country: string | null | undefined): PlayAlt | null {
  if (!country || !isRegionalCountry(country)) return null;
  const c = country.toUpperCase();
  return { country: c, methods: [...(PLAY_LOCAL_METHODS[c] ?? [])] };
}
