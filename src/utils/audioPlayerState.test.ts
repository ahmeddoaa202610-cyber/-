import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePlaybackDisplayState,
  estimateSpeechDurationSeconds,
  formatAudioTime,
  WAVEFORM_BAR_HEIGHTS,
} from './audioPlayerState.ts';

test('formatAudioTime formats seconds cleanly as M:SS', () => {
  assert.equal(formatAudioTime(0), '0:00');
  assert.equal(formatAudioTime(-4), '0:00');
  assert.equal(formatAudioTime(NaN), '0:00');
  assert.equal(formatAudioTime(7), '0:07');
  assert.equal(formatAudioTime(65), '1:05');
  assert.equal(formatAudioTime(125.4), '2:05');
});

test('estimateSpeechDurationSeconds scales with text length and speechRate', () => {
  assert.equal(estimateSpeechDurationSeconds(''), 0);
  const normal = estimateSpeechDurationSeconds('أهلاً بك يا صديقي في التطبيق');
  const fast = estimateSpeechDurationSeconds('أهلاً بك يا صديقي في التطبيق', 2);
  assert.ok(normal >= 1);
  assert.ok(fast <= normal);
});

test('computePlaybackDisplayState returns accurate progress and remaining formatted duration', () => {
  const start = computePlaybackDisplayState({ currentTimeSec: 0, durationSec: 7 });
  assert.equal(start.progress, 0);
  assert.equal(start.formattedDuration, '0:07');

  const mid = computePlaybackDisplayState({ currentTimeSec: 3.5, durationSec: 7 });
  assert.equal(mid.progress, 0.5);
  assert.equal(mid.formattedDuration, '0:04');

  const end = computePlaybackDisplayState({ currentTimeSec: 10, durationSec: 7 });
  assert.equal(end.progress, 1);
  assert.equal(end.formattedDuration, '0:00');
});

test('WAVEFORM_BAR_HEIGHTS contains valid bounded percentages', () => {
  assert.ok(WAVEFORM_BAR_HEIGHTS.length >= 20);
  for (const h of WAVEFORM_BAR_HEIGHTS) {
    assert.ok(h > 0 && h <= 100);
  }
});
