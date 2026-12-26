import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyServerErrorString,
  diagnoseWsFailure,
  getNextWsRetryDelayMs,
} from './wsDiagnostics';

test('classifyServerErrorString identifies api_key, model, quota, and network errors', () => {
  assert.equal(classifyServerErrorString('API_KEY_INVALID: bad key'), 'api_key');
  assert.equal(classifyServerErrorString('403 PERMISSION_DENIED'), 'api_key');
  assert.equal(classifyServerErrorString('429 RESOURCE_EXHAUSTED quota exceeded'), 'quota');
  assert.equal(classifyServerErrorString('404 NOT_FOUND model gemini-x not found'), 'model');
  assert.equal(classifyServerErrorString('connect ECONNREFUSED 127.0.0.1'), 'network');
});

test('diagnoseWsFailure prioritizes explicit server category and distinguishes proxy-blocked WS vs unreachable server', () => {
  const quotaDiag = diagnoseWsFailure({
    serverCategory: 'quota',
    closeCode: 4000,
    errorDetail: '429 quota exceeded',
  });
  assert.equal(quotaDiag.category, 'quota');
  assert.match(quotaDiag.titleAr, /الحصة/);

  const proxyBlockedDiag = diagnoseWsFailure({
    closeCode: 1006,
    isOnline: true,
    health: { reachable: true, geminiConfigured: true },
  });
  assert.equal(proxyBlockedDiag.category, 'network');
  assert.match(proxyBlockedDiag.titleAr, /WebSocket/);

  const missingKeyFromHealth = diagnoseWsFailure({
    closeCode: 1006,
    isOnline: true,
    health: { reachable: true, geminiConfigured: false },
  });
  assert.equal(missingKeyFromHealth.category, 'api_key');
});

test('getNextWsRetryDelayMs returns progressive delays for silent retries', () => {
  assert.equal(getNextWsRetryDelayMs(0), 600);
  assert.equal(getNextWsRetryDelayMs(1), 1200);
  assert.equal(getNextWsRetryDelayMs(2), 2000);
  assert.equal(getNextWsRetryDelayMs(5), 2000);
});
