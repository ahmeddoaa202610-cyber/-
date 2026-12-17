import test from 'node:test';
import assert from 'node:assert/strict';
import { base64Int16ToFloat32, calculateRms, float32ToInt16Base64 } from './audioPcm';

test('PCM roundtrip encodes and decodes Float32 audio within Int16 precision', () => {
  const input = new Float32Array([0, 0.5, -0.5, 1, -1, 0.25, -0.25]);
  const b64 = float32ToInt16Base64(input);
  const output = base64Int16ToFloat32(b64);

  assert.equal(output.length, input.length);
  for (let i = 0; i < input.length; i += 1) {
    assert.ok(Math.abs(output[i] - input[i]) < 0.001, `Mismatch at ${i}: ${output[i]} vs ${input[i]}`);
  }
});

test('calculateRms returns 0 for silence and positive bounded value for signal', () => {
  assert.equal(calculateRms(new Float32Array([0, 0, 0, 0])), 0);
  const rms = calculateRms(new Float32Array([0.5, -0.5, 0.5, -0.5]));
  assert.ok(Math.abs(rms - 0.5) < 0.001);
  assert.equal(calculateRms(new Float32Array([])), 0);
});
