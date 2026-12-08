// ============================================================================
// PUBLIC — "Ödeme neden yarım kaldı?" tek tıklık cevap (2026-12-08)
// Checkout kurtarma e-postasındaki dört bağlantı buraya gelir:
//   /api/checkout-reason?email=..&token=..&r=card|price|method|later
// İmzalı token (lib/campaign.ts reasonToken) doğrulanır, cevap funnel_events'e
// 'checkout_reason' olarak yazılır (ref = cevap), kişiye cevabına uygun kısa
// bir sayfa gösterilir. Kişisel veri sayfada gösterilmez.
// ============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { logFunnelEvent } from '@/lib/site/funnel';
import { isCheckoutReason, type CheckoutReason } from '@/lib/site/funnel-report';
import { SITE_URL, PLAY_STORE_URL, verifyReasonToken } from '@/lib/campaign';

export const dynamic = 'force-dynamic';

const COPY: Record<CheckoutReason, { title: string; body: string; cta: string; href: string }> = {
  card: {
    title: 'Thanks — card trouble is the most common one',
    body: 'The checkout also takes PayPal, Google Pay, Apple Pay and Link, so you can skip the card. On Android you can also subscribe inside our app with Google Play, which uses the payment methods your Play account already has.',
    cta: 'Try another payment method →',
    href: `${SITE_URL}/pricing`,
  },
  price: {
    title: 'Thanks — that helps us a lot',
    body: 'The yearly plan works out much cheaper per month than paying monthly, and some regions get a lower regional price automatically. The plans page shows the price for your country.',
    cta: 'See the price for your country →',
    href: `${SITE_URL}/pricing`,
  },
  method: {
    title: 'Thanks — tell us which method you use',
    body: 'Just reply to our email with the payment method you would use (for example mobile money or a local bank card). On Android, Google Play billing is already available inside our app.',
    cta: 'Get the Android app →',
    href: PLAY_STORE_URL,
  },
  later: {
    title: 'No problem',
    body: 'Your account stays on the free plan: every day a few matches are open in full, and the public track record is always open.',
    cta: "See today's free matches →",
    href: `${SITE_URL}/dashboard`,
  },
};

function page(title: string, body: string, cta?: { label: string; href: string }): NextResponse {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="robots" content="noindex"/>
  <title>${esc(title)}</title></head>
  <body style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;background:#0b1220;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">
    <div style="max-width:460px;padding:32px;text-align:center">
      <div style="font-size:32px;margin-bottom:8px">⚽</div>
      <h1 style="color:#10b981;font-size:20px;margin:0 0 12px">${esc(title)}</h1>
      <p style="color:#94a3b8;line-height:1.6">${esc(body)}</p>
      ${cta ? `<a href="${esc(cta.href)}" style="display:inline-block;margin-top:20px;background:#10b981;color:#06281d;font-weight:700;padding:12px 18px;border-radius:10px;text-decoration:none">${esc(cta.label)}</a>` : ''}
    </div>
  </body></html>`;
  return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams;
  const email = (sp.get('email') || '').toLowerCase().trim();
  const token = sp.get('token') || '';
  const r = sp.get('r');
  if (!email || !verifyReasonToken(email, token) || !isCheckoutReason(r)) {
    return page('Invalid link', 'This link is invalid or has expired.');
  }
  await logFunnelEvent({ event: 'checkout_reason', email, ref: r, channel: 'web' });
  const c = COPY[r];
  return page(c.title, c.body, { label: c.cta, href: c.href });
}
