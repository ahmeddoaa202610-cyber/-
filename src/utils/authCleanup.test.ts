import test from 'node:test';
import assert from 'node:assert/strict';
import { isAuthIndexedDbName, isAuthStorageKey } from './authCleanup';

test('isAuthStorageKey matches Firebase Auth and OAuth keys only', () => {
  assert.equal(isAuthStorageKey('firebase:authUser:AIza123:[DEFAULT]'), true);
  assert.equal(isAuthStorageKey('firebase:redirectUser:AIza123:[DEFAULT]'), true);
  assert.equal(isAuthStorageKey('firebase:host:gen-lang-client.firebaseapp.com'), true);
  assert.equal(isAuthStorageKey('firebaseLocalStorage'), true);
  assert.equal(isAuthStorageKey('g_state'), true);
});

test('isAuthStorageKey never matches conversations, settings, memory, or SW version keys', () => {
  assert.equal(isAuthStorageKey('aan_ai_conversations_v1'), false);
  assert.equal(isAuthStorageKey('aan_ai_settings_v1'), false);
  assert.equal(isAuthStorageKey('aan_ai_memory_v1'), false);
  assert.equal(isAuthStorageKey('aan_sw_cache_version'), false);
});

test('isAuthIndexedDbName matches only auth IndexedDB databases', () => {
  assert.equal(isAuthIndexedDbName('firebaseLocalStorageDb'), true);
  assert.equal(isAuthIndexedDbName('firebase-auth-db'), true);
  assert.equal(isAuthIndexedDbName('aan_ai_conversations'), false);
  assert.equal(isAuthIndexedDbName('workbox-precache-v2'), false);
});
