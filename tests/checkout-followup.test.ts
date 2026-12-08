import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectFollowupRecipients } from '../src/lib/site/checkout-recovery';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

test('follow-up goes 3–14 days after the first mail, once, only to non-payers who did not answer', () => {
  const out = selectFollowupRecipients([
    { email: 'Fresh@x', sentAt: ago(1) },
    { email: 'due@x', sentAt: ago(4) },
    { email: 'old@x', sentAt: ago(30) },
    { email: 'paid@x', sentAt: ago(5) },
    { email: 'answered@x', sentAt: ago(5) },
    { email: 'done@x', sentAt: ago(5) },
    { email: 'unsub@x', sentAt: ago(5) },
    { email: 'due@x', sentAt: ago(4) },
  ], {
    now: NOW,
    subscribed: new Set(['paid@x']),
    answered: new Set(['answered@x']),
    followupSent: new Set(['done@x']),
    unsubscribed: new Set(['unsub@x']),
  });
  assert.deepEqual(out, ['due@x']);
});

test('reason link token verifies for its own email only and differs from the unsubscribe token', async () => {
  const { reasonToken, verifyReasonToken, unsubscribeToken, checkoutReasonUrl } = await import('../src/lib/campaign');
  const t = reasonToken('A@x.com');
  assert.ok(verifyReasonToken('a@x.com', t));
  assert.ok(!verifyReasonToken('b@x.com', t));
  assert.notEqual(t, unsubscribeToken('a@x.com'));
  assert.match(checkoutReasonUrl('a@x.com', 'card'), /\/api\/checkout-reason\?email=a%40x\.com&token=[0-9a-f]{24}&r=card$/);
});
