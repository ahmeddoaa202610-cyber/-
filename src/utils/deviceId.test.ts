import test from 'node:test';
import assert from 'node:assert/strict';
import { generateUuidV4, isValidDeviceUuid } from './deviceId.ts';

test('generateUuidV4 generates valid RFC-4122 UUIDs consistently', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 20; i += 1) {
    const id = generateUuidV4();
    assert.equal(isValidDeviceUuid(id), true);
    assert.equal(seen.has(id), false);
    seen.add(id);
  }
});

test('isValidDeviceUuid rejects non-UUID strings safely', () => {
  assert.equal(isValidDeviceUuid('11111111-2222-4333-8444-555555555555'), true);
  assert.equal(isValidDeviceUuid('client_123456'), false);
  assert.equal(isValidDeviceUuid(''), false);
  assert.equal(isValidDeviceUuid(null), false);
});
