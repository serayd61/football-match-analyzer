import { test } from 'node:test';
import assert from 'node:assert/strict';
import { founderExpiry, founderOfferUrl, founderToken, selectFounderRecipients, verifyFounderOffer } from '../src/lib/site/founder-offer';
import { founderOfferContent } from '../src/lib/email';

const NOW = Date.parse('2026-12-08T12:00:00Z');

test('founder link works only for its email and until it expires', () => {
  const exp = founderExpiry(NOW);
  assert.equal(exp - Math.floor(NOW / 1000), 48 * 3600);
  const t = founderToken('A@x.com', exp);
  assert.ok(verifyFounderOffer('a@x.com', String(exp), t, NOW));
  assert.ok(!verifyFounderOffer('b@x.com', String(exp), t, NOW), 'other account');
  assert.ok(!verifyFounderOffer('a@x.com', String(exp + 1), t, NOW), 'tampered expiry');
  assert.ok(!verifyFounderOffer('a@x.com', String(exp), t, (exp + 1) * 1000), 'expired');
  assert.ok(!verifyFounderOffer(null, String(exp), t, NOW));
  assert.match(founderOfferUrl('https://s/en', 'a@x.com', exp), new RegExp(`^https://s/en/pricing\\?fo=${exp}&ft=${t}$`));
});

test('recipients: free, enough views, not unsubscribed/sent/admin, heaviest first', () => {
  const out = selectFounderRecipients([
    { email: 'a@x', views30: 6, free: true },
    { email: 'B@x', views30: 30, free: true },
    { email: 'c@x', views30: 40, free: false },
    { email: 'd@x', views30: 2, free: true },
    { email: 'e@x', views30: 9, free: true },
    { email: 'f@x', views30: 9, free: true },
    { email: 'g@x', views30: 9, free: true },
  ], { minViews: 5, unsubscribed: new Set(['e@x']), alreadySent: new Set(['f@x']), exclude: new Set(['g@x']) });
  assert.deepEqual(out.map((r) => r.email), ['b@x', 'a@x']);
});

test('email states the discounted and full price and makes no profit claim', () => {
  const c = founderOfferContent({ offerUrl: 'https://s/o', views30: 12, monthly: 2.99, percentOff: 50, months: 3, hours: 48, playUrl: 'https://play', trackUrl: 'https://s/p', unsubscribeUrl: 'https://s/u' });
  assert.match(c.text, /\$1\.50\/month for your first 3 months, then \$2\.99\/month/);
  assert.match(c.text, /does not guarantee profit/);
  assert.match(c.html, /https:\/\/play/);
  assert.match(c.subject, /50% off Pro for 3 months \(48 hours\)/);
});
