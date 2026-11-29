import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RETURN_MAX_AGE_MS, decodeReturn, encodeReturn, isLoginHref, isReturnablePath } from '@/lib/site/return-path';
import { REGISTER_HREF, SIGNIN_HREF } from '@/lib/site/auth-links';

test('return path: login links are recognised in every locale', () => {
  for (const h of [SIGNIN_HREF, REGISTER_HREF, '/login', '/tr/login', '/de/login?mode=register', '/it/login#x']) assert.equal(isLoginHref(h), true, h);
  for (const h of ['/tr/matches', '/loginx', '/tr/pricing', '//evil.example/login', 'https://evil.example/login', '', null]) assert.equal(isLoginHref(h), false, String(h));
});

test('return path: only same-origin content pages are a return target', () => {
  for (const p of ['/tr/matches/galatasaray-vs-fenerbahce-123', '/matches/today', '/de/teams/bayern-munchen', '/tr/predictions?league=super-lig']) assert.equal(isReturnablePath(p), true, p);
  for (const p of ['/', '/tr', '/tr/', '/login', '/it/login?mode=register', '//evil.example', '/\\evil.example', 'https://evil.example/x', 'javascript:alert(1)', '', null, '/' + 'a'.repeat(600)]) assert.equal(isReturnablePath(p), false, String(p));
});

test('return path: stored value expires after 30 minutes and rejects tampering', () => {
  const now = 1_800_000_000_000;
  const raw = encodeReturn('/tr/matches/today', now);
  assert.equal(decodeReturn(raw, now + 60_000), '/tr/matches/today');
  assert.equal(decodeReturn(raw, now + RETURN_MAX_AGE_MS + 1), null);
  assert.equal(decodeReturn(raw, now - 1), null);
  assert.equal(decodeReturn(JSON.stringify({ p: '//evil.example', t: now }), now), null);
  assert.equal(decodeReturn(JSON.stringify({ p: 'https://evil.example', t: now }), now), null);
  assert.equal(decodeReturn('not json', now), null);
  assert.equal(decodeReturn(null, now), null);
});

test('return path: wired into the layout and the form, explicit callbackUrl still wins', () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
  assert.match(read('src/app/(site)/[locale]/layout.tsx'), /<ReturnPathTracker \/>/);
  const form = read('src/app/(site)/[locale]/login/LoginForm.tsx');
  assert.match(form, /if \(explicitCallback\) return callbackUrl;/);
  assert.match(form, /window\.location\.assign\(target\(\)\)/);
  assert.match(form, /signIn\('google', \{ callbackUrl: target\(\) \}\)/);
  // Public sign-in links stay parameter-free: no per-page /login?callbackUrl= URLs.
  assert.equal(SIGNIN_HREF, '/login');
  assert.equal(REGISTER_HREF, '/login?mode=register');
});
