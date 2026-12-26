import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PUBLISHED_SERVER_ORIGIN,
  buildWebSocketUrlFromOrigin,
  getFullServerUrl,
  getFullWebSocketUrl,
  resolveOriginFromLocation,
} from './apiConfig';

test('resolveOriginFromLocation uses published HTTPS domain for file://, capacitor://, and non-3000 localhost', () => {
  assert.equal(
    resolveOriginFromLocation({ protocol: 'file:', hostname: '', port: '', origin: 'file://' }),
    PUBLISHED_SERVER_ORIGIN
  );
  assert.equal(
    resolveOriginFromLocation({ protocol: 'capacitor:', hostname: 'localhost', port: '', origin: 'capacitor://localhost' }),
    PUBLISHED_SERVER_ORIGIN
  );
  assert.equal(
    resolveOriginFromLocation({ protocol: 'http:', hostname: 'localhost', port: '', origin: 'http://localhost' }),
    PUBLISHED_SERVER_ORIGIN
  );
  assert.equal(
    resolveOriginFromLocation({ protocol: 'https:', hostname: 'localhost', port: '', origin: 'https://localhost' }),
    PUBLISHED_SERVER_ORIGIN
  );
});

test('resolveOriginFromLocation allows localhost:3000 local dev server and deployed HTTPS domains', () => {
  assert.equal(
    resolveOriginFromLocation({ protocol: 'http:', hostname: 'localhost', port: '3000', origin: 'http://localhost:3000' }),
    'http://localhost:3000'
  );
  assert.equal(
    resolveOriginFromLocation({
      protocol: 'https:',
      hostname: 'ais-pre-wndjs5pjw2ipc6lclnzxze-744487182746.europe-west2.run.app',
      port: '',
      origin: PUBLISHED_SERVER_ORIGIN,
    }),
    PUBLISHED_SERVER_ORIGIN
  );
});

test('buildWebSocketUrlFromOrigin enforces wss:// for remote domains and preserves query params', () => {
  const remoteWs = buildWebSocketUrlFromOrigin(PUBLISHED_SERVER_ORIGIN, '/api/live', {
    voice: 'ar-eg-concierge-1',
    lang: 'ar',
  });
  assert.ok(remoteWs.startsWith('wss://ais-pre-'));
  assert.ok(remoteWs.includes('/api/live?'));
  assert.ok(remoteWs.includes('voice=ar-eg-concierge-1'));

  const localWs = buildWebSocketUrlFromOrigin('http://localhost:3000', '/api/live', { lang: 'ar' });
  assert.equal(localWs, 'ws://localhost:3000/api/live?lang=ar');
});

test('getFullServerUrl and getFullWebSocketUrl resolve full URLs in headless environment', () => {
  assert.equal(getFullServerUrl('/api/voice/turn'), `${PUBLISHED_SERVER_ORIGIN}/api/voice/turn`);
  const wsUrl = getFullWebSocketUrl('/api/live', { voice: 'ar-eg-concierge-1', lang: 'ar' });
  assert.ok(wsUrl.startsWith('wss://'));
  assert.ok(!wsUrl.includes('localhost'));
  assert.ok(!wsUrl.includes('file://'));
});
