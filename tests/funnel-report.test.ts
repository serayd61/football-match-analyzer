import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFunnel, funnelText } from '../src/lib/site/funnel-report';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const DAY = 86_400_000;
const iso = (offsetDays: number) => new Date(NOW + offsetDays * DAY).toISOString();

test('cohort counts only signups inside the window', () => {
  const f = buildFunnel([
    { email: 'a@x', createdAt: iso(-2), firstMatchViewAt: iso(-2), lastSeenAt: iso(-0.5) },
    { email: 'b@x', createdAt: iso(-3), firstMatchViewAt: null, lastSeenAt: iso(-3) },
    { email: 'c@x', createdAt: iso(-20), firstMatchViewAt: iso(-20), lastSeenAt: iso(-1) },
  ], [], { now: NOW });
  assert.deepEqual(f.cohort, { signups: 2, viewedMatch: 1, returnedNextDay: 1 });
});

test('trial ended in window and came back after the end', () => {
  const f = buildFunnel([
    { email: 'a@x', createdAt: iso(-10), trialEndsAt: iso(-3), lastSeenAt: iso(-1) },
    { email: 'b@x', createdAt: iso(-10), trialEndsAt: iso(-3), lastSeenAt: iso(-4) },
    { email: 'c@x', createdAt: iso(-30), trialEndsAt: iso(-23), lastSeenAt: iso(-1) },
  ], [], { now: NOW });
  assert.deepEqual(f.trialEnded, { count: 2, cameBack: 1 });
});

test('events count distinct people, outside the window ignored', () => {
  const f = buildFunnel([], [
    { event: 'checkout_started', email: 'A@x', createdAt: iso(-1) },
    { event: 'checkout_started', email: 'a@x', createdAt: iso(-0.5) },
    { event: 'checkout_started', email: 'b@x', createdAt: iso(-2) },
    { event: 'checkout_paid', email: 'a@x', createdAt: iso(-0.4) },
    { event: 'checkout_expired', email: 'b@x', createdAt: iso(-1) },
    { event: 'pricing_view', email: 'z@x', createdAt: iso(-9) },
  ], { now: NOW });
  assert.equal(f.events.checkoutStarted, 2);
  assert.equal(f.events.checkoutPaid, 1);
  assert.equal(f.events.checkoutExpired, 1);
  assert.equal(f.events.pricingView, 0);
  assert.equal(f.checkoutPayRate, 0.5);
});

test('no checkouts → null pay rate, text renders without division errors', () => {
  const f = buildFunnel([], [], { now: NOW });
  assert.equal(f.checkoutPayRate, null);
  const t = funnelText(f).join('\n');
  assert.match(t, /SON 7 GÜN HUNİSİ/);
  assert.doesNotMatch(t, /NaN|Infinity/);
});

test('checkout reasons: last answer per person, link scanners (3+ answers) ignored', () => {
  const f = buildFunnel([], [
    { event: 'checkout_reason', email: 'a@x', createdAt: iso(-2), ref: 'later' },
    { event: 'checkout_reason', email: 'a@x', createdAt: iso(-1), ref: 'card' },
    { event: 'checkout_reason', email: 'b@x', createdAt: iso(-1), ref: 'price' },
    { event: 'checkout_reason', email: 's@x', createdAt: iso(-1), ref: 'card' },
    { event: 'checkout_reason', email: 's@x', createdAt: iso(-1), ref: 'price' },
    { event: 'checkout_reason', email: 's@x', createdAt: iso(-1), ref: 'method' },
    { event: 'checkout_reason', email: 'c@x', createdAt: iso(-1), ref: 'bogus' },
  ], { now: NOW });
  assert.deepEqual(f.reasons, { card: 1, price: 1, method: 0, later: 0 });
});
