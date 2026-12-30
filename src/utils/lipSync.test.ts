import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAudioAmplitudeFromBytes,
  computeBlinkProgress,
  computeListeningPose,
  computeSpeakingMouthState,
  computeSpeechGesture,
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

test('computeBlinkProgress returns isBlinking only during active blink window and reaches peak at midpoint', () => {
  const duration = 160;
  const t0 = 1000;

  const before = computeBlinkProgress(900, t0, duration);
  assert.equal(before.isBlinking, false);
  assert.equal(before.blinkProgress, 0);

  const mid = computeBlinkProgress(1080, t0, duration);
  assert.equal(mid.isBlinking, true);
  assert.ok(mid.blinkProgress > 0.95 && mid.blinkProgress <= 1);

  const after = computeBlinkProgress(1200, t0, duration);
  assert.equal(after.isBlinking, false);
  assert.equal(after.blinkProgress, 0);
});

test('computeListeningPose applies attentive tilt and nodding when listening and relaxes when idle', () => {
  const idle = computeListeningPose(5.0, false);
  assert.equal(idle.nodOffsetPx, 0);
  assert.ok(Math.abs(idle.headTiltRad) < 0.01);
  assert.ok(Math.abs(idle.breathingOffsetPx) <= 2.5);

  const listening = computeListeningPose(5.0, true);
  assert.ok(listening.headTiltRad > 0.01);
  assert.ok(typeof listening.nodOffsetPx === 'number');
});

test('computeSpeechGesture returns 0 motion when closed and rhythmic nodding with hand motion during speech', () => {
  const silent = computeSpeechGesture(2.0, 0);
  assert.equal(silent.speechNodPx, 0);
  assert.equal(silent.handOffsetPx, 0);
  assert.equal(silent.headScale, 1);

  const speaking = computeSpeechGesture(2.0, 0.75);
  assert.ok(speaking.headScale > 1);
  assert.ok(typeof speaking.speechNodPx === 'number');
  assert.ok(typeof speaking.handOffsetPx === 'number');
});

