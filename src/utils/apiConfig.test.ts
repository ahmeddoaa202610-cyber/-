import test from 'node:test';
import assert from 'node:assert/strict';
import { getFullServerUrl, getFullWebSocketUrl } from './apiConfig';

test('getFullServerUrl leaves absolute URLs untouched', () => {
  assert.equal(getFullServerUrl('https://example.com/api/test'), 'https://example.com/api/test');
  assert.equal(getFullServerUrl('http://localhost:3000/api/test'), 'http://localhost:3000/api/test');
});

test('getFullServerUrl normalizes relative endpoint paths', () => {
  const result = getFullServerUrl('/api/health');
  assert.ok(result.endsWith('/api/health'));
  const noSlash = getFullServerUrl('api/health');
  assert.ok(noSlash.endsWith('/api/health'));
});

test('getFullWebSocketUrl generates valid websocket url with query parameters', () => {
  const wsUrl = getFullWebSocketUrl('/api/live', { voice: 'ar-eg-concierge-1', lang: 'ar' });
  assert.ok(wsUrl.startsWith('ws://') || wsUrl.startsWith('wss://'));
  assert.ok(wsUrl.includes('/api/live'));
  assert.ok(wsUrl.includes('voice=ar-eg-concierge-1'));
  assert.ok(wsUrl.includes('lang=ar'));
});
