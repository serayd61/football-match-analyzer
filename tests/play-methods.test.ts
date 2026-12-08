import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAY_PAY_ALT_URL, playAltFor } from '../src/lib/site/play-methods';

test('Play alternative only for regional (Africa) countries', () => {
  assert.equal(playAltFor('CH'), null);
  assert.equal(playAltFor(null), null);
  assert.deepEqual(playAltFor('ng'), { country: 'NG', methods: ['Verve'] });
  assert.deepEqual(playAltFor('GH')?.methods, ['MTN Mobile Money', 'Vodafone Cash']);
  assert.deepEqual(playAltFor('KE')?.methods, ['Airtel Money']);
  // regional country without a verified local wallet: generic line
  assert.deepEqual(playAltFor('CI'), { country: 'CI', methods: [] });
});

test('Play link is the store listing with its own campaign tag', () => {
  assert.match(PLAY_PAY_ALT_URL, /^https:\/\/play\.google\.com\/store\/apps\/details\?id=pro\.footballanalytics&/);
  assert.match(PLAY_PAY_ALT_URL, /utm_campaign=pay_with_play/);
});
