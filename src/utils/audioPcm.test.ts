import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64Int16ToFloat32,
  calculateRms,
  encodeFloat32ChunksAsWavBase64,
  float32ToInt16Base64,
  resampleTo16k,
} from './audioPcm';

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

test('encodeFloat32ChunksAsWavBase64 generates valid 16kHz mono RIFF/WAVE header and payload', () => {
  assert.equal(encodeFloat32ChunksAsWavBase64([], 16000), '');
  const chunk1 = new Float32Array([0, 0.5]);
  const chunk2 = new Float32Array([-0.5, 0.25]);
  const b64 = encodeFloat32ChunksAsWavBase64([chunk1, chunk2], 16000);
  const bytes = Buffer.from(b64, 'base64');
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(bytes.subarray(36, 40).toString('ascii'), 'data');
  assert.equal(bytes.length, 44 + 4 * 2);
});
