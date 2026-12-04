import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveLanguage } from '../electron/i18n';

test('System setting gives Turkish only on Turkish systems; a fixed choice wins', () => {
  assert.equal(resolveLanguage('system', 'tr-TR'), 'tr');
  assert.equal(resolveLanguage('system', 'tr'), 'tr');
  assert.equal(resolveLanguage('system', 'en-US'), 'en');
  assert.equal(resolveLanguage('system', 'de-DE'), 'en');
  assert.equal(resolveLanguage('system', undefined), 'en');
  assert.equal(resolveLanguage('en', 'tr-TR'), 'en');
  assert.equal(resolveLanguage('tr', 'en-US'), 'tr');
});
