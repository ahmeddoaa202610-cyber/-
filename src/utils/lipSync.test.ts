import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAudioAmplitudeFromBytes,
  computeSpeakingMouthState,
  stepLipOpenness,
} from './lipSync';

test('computeAudioAmplitudeFromBytes returns 0 for silence and bounded positive value for speech', () => {
  const silence = new Uint8Array(64).fill(128);
  assert.equal(computeAudioAmplitudeFromBytes(silence), 0);

  const loud = new Uint8Array(64);
  for (let i = 0; i < loud.length; i += 1) {
    loud[i] = i % 2 === 0 ? 180 : 76;
  }
  const amp = computeAudioAmplitudeFromBytes(loud);
  assert.ok(amp > 0.5 && amp <= 1);
});

test('stepLipOpenness opens during speech and settles completely to 0 when speaking stops', () => {
  let openness = 0;
  for (let i = 0; i < 10; i += 1) {
    openness = stepLipOpenness({
      currentOpenness: openness,
      targetOpenness: 0.9,
      dtMs: 16,
      isSpeaking: true,
    });
  }
  assert.ok(openness > 0.6);

  for (let i = 0; i < 35; i += 1) {
    openness = stepLipOpenness({
      currentOpenness: openness,
      targetOpenness: 0,
      dtMs: 16,
      isSpeaking: false,
    });
  }
  assert.equal(openness, 0);
});

test('computeSpeakingMouthState yields zero movement when closed and proportional jaw drop when speaking', () => {
  const closed = computeSpeakingMouthState(0);
  assert.equal(closed.jawDropRatio, 0);
  assert.equal(closed.cavityAlpha, 0);
  assert.equal(closed.headScale, 1);

  const open = computeSpeakingMouthState(0.8);
  assert.ok(open.jawDropRatio > 0.01);
  assert.ok(open.cavityAlpha > 0.5);
  assert.ok(open.headScale > 1);
});
