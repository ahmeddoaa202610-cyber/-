import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRobotEffectToWavBuffer } from './robotAudio.ts';

function buildTestWav(samples: number[], sampleRate = 16000): Buffer {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  samples.forEach((s, idx) => {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(s))), 44 + idx * 2);
  });
  return buf;
}

test('applyRobotEffectToWavBuffer preserves WAV header and modulates PCM samples', () => {
  const sampleRate = 16000;
  const inputSamples = Array.from({ length: 800 }, (_, i) =>
    Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 16000)
  );
  const inputWav = buildTestWav(inputSamples, sampleRate);
  const processed = applyRobotEffectToWavBuffer(inputWav);

  assert.equal(processed.length, inputWav.length);
  assert.equal(processed.toString('ascii', 0, 4), 'RIFF');
  assert.equal(processed.toString('ascii', 8, 12), 'WAVE');
  assert.equal(processed.toString('ascii', 36, 40), 'data');

  let diffCount = 0;
  for (let i = 0; i < inputSamples.length; i += 1) {
    if (processed.readInt16LE(44 + i * 2) !== inputWav.readInt16LE(44 + i * 2)) {
      diffCount += 1;
    }
  }
  assert.ok(diffCount > 500, 'Expected robotic modulation to transform WAV PCM samples');
});

test('applyRobotEffectToWavBuffer safely passes through non-WAV buffers untouched', () => {
  const nonWav = Buffer.from('not-a-wav-buffer', 'utf8');
  const out = applyRobotEffectToWavBuffer(nonWav);
  assert.equal(out, nonWav);
});
