import test from 'node:test';
import assert from 'node:assert/strict';
import { base64Int16ToFloat32, calculateRms, float32ToInt16Base64, resampleTo16k } from './audioPcm';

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

test('resampleTo16k returns same buffer when sample rate is already 16kHz', () => {
  const input = new Float32Array([0.1, 0.2, 0.3]);
  const res = resampleTo16k(input, 16000);
  assert.equal(res, input);
});

test('resampleTo16k downsamples 48kHz audio to 16kHz accurately', () => {
  // 48 samples at 48kHz is 1ms of audio. At 16kHz it should be 16 samples.
  const input48k = new Float32Array(48);
  for (let i = 0; i < 48; i += 1) {
    input48k[i] = Math.sin((i / 48) * Math.PI * 2);
  }
  const output16k = resampleTo16k(input48k, 48000);
  assert.equal(output16k.length, 16);
  assert.ok(Math.abs(output16k[0] - input48k[0]) < 0.01);
});
