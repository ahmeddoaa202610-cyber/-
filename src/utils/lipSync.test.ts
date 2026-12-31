import test from 'node:test';
import assert from 'node:assert/strict';
import {
  charToArabicViseme,
  computeAudioAmplitudeFromBytes,
  computeBlinkProgress,
  computeListeningPose,
  computeSpeakingMouthState,
  computeSpeechGesture,
  computeVisemeFromSpectrum,
  REST_VISEME_STATE,
  stepLipOpenness,
  stepVisemeState,
  visemeIdToTarget,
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

test('computeSpeechGesture returns 0 motion when closed and subtle nodding with zero hand motion during speech', () => {
  const silent = computeSpeechGesture(2.0, 0);
  assert.equal(silent.speechNodPx, 0);
  assert.equal(silent.handOffsetPx, 0);
  assert.equal(silent.handRotationRad, 0);
  assert.equal(silent.headScale, 1);

  const speaking = computeSpeechGesture(2.0, 0.75);
  assert.ok(speaking.headScale > 1);
  assert.ok(typeof speaking.speechNodPx === 'number');
  assert.equal(speaking.handOffsetPx, 0);
  assert.equal(speaking.handRotationRad, 0);
});

test('charToArabicViseme maps Arabic vowels and consonants accurately', () => {
  assert.equal(charToArabicViseme('ب'), 'mbp');
  assert.equal(charToArabicViseme('م'), 'mbp');
  assert.equal(charToArabicViseme('و'), 'oo');
  assert.equal(charToArabicViseme('ي'), 'ee');
  assert.equal(charToArabicViseme('س'), 'ss');
  assert.equal(charToArabicViseme('ا'), 'aa');
  assert.equal(charToArabicViseme(' '), 'rest');
});

test('computeVisemeFromSpectrum returns rest for silence and distinguishes vowel/sibilant formants', () => {
  const silentTime = new Uint8Array(128).fill(128);
  const flatFreq = new Uint8Array(128).fill(0);
  assert.equal(computeVisemeFromSpectrum(flatFreq, silentTime).viseme, 'rest');

  // Loud time waveform
  const speechTime = new Uint8Array(128);
  for (let i = 0; i < 128; i += 1) {
    speechTime[i] = i % 2 === 0 ? 185 : 71;
  }

  // Dominant F1 (low-mid bins ~ 2..4 at 48kHz / 128 bins => ~187Hz/bin) -> rounded oo
  const ooFreq = new Uint8Array(128).fill(5);
  ooFreq[2] = 240;
  ooFreq[3] = 230;
  const ooRes = computeVisemeFromSpectrum(ooFreq, speechTime, 48000);
  assert.equal(ooRes.viseme, 'oo');
  assert.ok(ooRes.widthScale < 0.9);

  // Dominant F2 (mid-high bins ~ 6..12) -> spread ee
  const eeFreq = new Uint8Array(128).fill(5);
  for (let i = 6; i <= 12; i += 1) eeFreq[i] = 230;
  const eeRes = computeVisemeFromSpectrum(eeFreq, speechTime, 48000);
  assert.equal(eeRes.viseme, 'ee');
  assert.ok(eeRes.widthScale > 1.0);

  // Dominant sibilant high bins (>16) -> ss
  const ssFreq = new Uint8Array(128).fill(5);
  for (let i = 16; i <= 32; i += 1) ssFreq[i] = 220;
  const ssRes = computeVisemeFromSpectrum(ssFreq, speechTime, 48000);
  assert.equal(ssRes.viseme, 'ss');
});

test('stepVisemeState transitions cleanly into speech and returns fully to rest on silence', () => {
  const target = visemeIdToTarget('aa', 0.85);
  let state = { ...REST_VISEME_STATE };
  for (let i = 0; i < 10; i += 1) {
    state = stepVisemeState(state, target, 16, true);
  }
  assert.equal(state.viseme, 'aa');
  assert.ok(state.openness > 0.6);

  for (let i = 0; i < 40; i += 1) {
    state = stepVisemeState(state, REST_VISEME_STATE, 16, false);
  }
  assert.equal(state.viseme, 'rest');
  assert.equal(state.openness, 0);
  assert.equal(state.jawDropRatio, 0);
});


