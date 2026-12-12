import test from 'node:test';
import assert from 'node:assert/strict';
import { CONSENT_VERSION, analyticsAllowedOnPath, cookieDomains, parseConsent, readCookie, serializeConsent } from '../lib/consent.mjs';

test('consent round-trips and defaults to asking again', () => {
  assert.deepEqual(parseConsent(serializeConsent(true, 1_700_000_000_000)), { version: CONSENT_VERSION, analytics: true, at: 1_700_000_000 });
  assert.equal(parseConsent(serializeConsent(false)).analytics, false);
  assert.equal(parseConsent(serializeConsent('yes')).analytics, false);
  assert.equal(parseConsent(null), null);
  assert.equal(parseConsent('garbage'), null);
  assert.equal(parseConsent(encodeURIComponent(JSON.stringify({ v: CONSENT_VERSION + 1, a: true, t: 1 }))), null);
  assert.equal(parseConsent(encodeURIComponent(JSON.stringify({ v: CONSENT_VERSION, a: 'true', t: 1 }))), null);
});

test('cookies are read by exact name', () => {
  assert.equal(readCookie('a=1; be_consent=xyz; be_consent_old=2', 'be_consent'), 'xyz');
  assert.equal(readCookie('', 'be_consent'), null);
});

test('analytics never runs on private or ticket pages', () => {
  for (const path of ['/', '/tickets', '/tickets/success', '/about']) assert.equal(analyticsAllowedOnPath(path), true, path);
  for (const path of ['/admin', '/admin/tickets', '/t/abc', '/api/checkout']) assert.equal(analyticsAllowedOnPath(path), false, path);
  assert.equal(analyticsAllowedOnPath('/talks'), true);
});

test('withdrawal clears analytics cookies on every parent domain', () => {
  assert.deepEqual(cookieDomains('www.buildeurope.io'), ['', '.www.buildeurope.io', '.buildeurope.io']);
  assert.deepEqual(cookieDomains('localhost'), ['']);
  assert.deepEqual(cookieDomains('127.0.0.1'), ['']);
});
