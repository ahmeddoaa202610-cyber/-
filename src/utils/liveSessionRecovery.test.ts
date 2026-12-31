import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateForegroundRecovery,
  extractGoAwayDelayMs,
  extractSessionResumptionUpdate,
  isLiveTurnStalled,
  LIVE_STALL_TIMEOUT_MS,
  shouldReconnectOnWsClose,
} from './liveSessionRecovery.ts';

test('shouldReconnectOnWsClose reconnects on all non-user closes including 1000 and 1001', () => {
  assert.equal(shouldReconnectOnWsClose({ userEndedCall: false }), true);
  assert.equal(shouldReconnectOnWsClose({ userEndedCall: true }), false);
});

test('extractSessionResumptionUpdate parses resumable handle and ignores unrelated messages', () => {
  assert.deepEqual(extractSessionResumptionUpdate({ setupComplete: {} }), {
    hasUpdate: false,
    resumable: false,
    newHandle: null,
  });

  assert.deepEqual(
    extractSessionResumptionUpdate({
      sessionResumptionUpdate: {
        resumable: true,
        newHandle: 'handle-abc-123',
      },
    }),
    {
      hasUpdate: true,
      resumable: true,
      newHandle: 'handle-abc-123',
    }
  );

  assert.deepEqual(
    extractSessionResumptionUpdate({
      sessionResumptionUpdate: {
        resumable: false,
        newHandle: '',
      },
    }),
    {
      hasUpdate: true,
      resumable: false,
      newHandle: null,
    }
  );
});

test('extractGoAwayDelayMs returns safe pre-abort reconnect delay', () => {
  assert.equal(extractGoAwayDelayMs({ setupComplete: {} }), null);
  assert.equal(extractGoAwayDelayMs({ goAway: { timeLeft: '30s' } }), 12_000);
  assert.equal(extractGoAwayDelayMs({ goAway: { timeLeft: '6s' } }), 3000);
  assert.equal(extractGoAwayDelayMs({ goAway: { timeLeft: '2s' } }), 250);
});

test('isLiveTurnStalled detects connecting, thinking, and silent speaking stalls after 10s', () => {
  const base = 100_000;
  assert.equal(
    isLiveTurnStalled({
      status: 'connecting',
      lastServerActivityAtMs: base,
      nowMs: base + LIVE_STALL_TIMEOUT_MS,
      isAudioActivelyPlaying: false,
    }),
    true
  );

  assert.equal(
    isLiveTurnStalled({
      status: 'thinking',
      lastServerActivityAtMs: base,
      nowMs: base + LIVE_STALL_TIMEOUT_MS - 1,
      isAudioActivelyPlaying: false,
    }),
    false
  );

  assert.equal(
    isLiveTurnStalled({
      status: 'thinking',
      lastServerActivityAtMs: base,
      nowMs: base + LIVE_STALL_TIMEOUT_MS + 200,
      isAudioActivelyPlaying: false,
    }),
    true
  );

  // Speaking with active playback is NOT stalled; speaking with no active playback for >= 10s IS stalled
  assert.equal(
    isLiveTurnStalled({
      status: 'speaking',
      lastServerActivityAtMs: base,
      nowMs: base + LIVE_STALL_TIMEOUT_MS + 500,
      isAudioActivelyPlaying: true,
    }),
    false
  );
  assert.equal(
    isLiveTurnStalled({
      status: 'speaking',
      lastServerActivityAtMs: base,
      nowMs: base + LIVE_STALL_TIMEOUT_MS,
      isAudioActivelyPlaying: false,
    }),
    true
  );

  assert.equal(
    isLiveTurnStalled({
      status: 'listening',
      lastServerActivityAtMs: base,
      nowMs: base + 60_000,
      isAudioActivelyPlaying: false,
    }),
    false
  );
});

test('evaluateForegroundRecovery checks AudioContexts, mic stream, and WebSocket health', () => {
  assert.deepEqual(
    evaluateForegroundRecovery({
      isActive: true,
      userEndedCall: false,
      isMicMuted: false,
      micSupported: true,
      micTrackLive: false,
      micCtxState: 'suspended',
      playbackCtxState: 'suspended',
      transportMode: 'live-ws',
      wsReady: false,
      wsReadyState: 3,
    }),
    {
      resumeMicCtx: true,
      resumePlaybackCtx: true,
      rebuildPlaybackCtx: false,
      restartMic: true,
      reconnectLiveWs: true,
    }
  );

  assert.deepEqual(
    evaluateForegroundRecovery({
      isActive: true,
      userEndedCall: false,
      isMicMuted: false,
      micSupported: true,
      micTrackLive: true,
      micCtxState: 'running',
      playbackCtxState: 'running',
      transportMode: 'live-ws',
      wsReady: true,
      wsReadyState: 1,
    }),
    {
      resumeMicCtx: false,
      resumePlaybackCtx: false,
      rebuildPlaybackCtx: false,
      restartMic: false,
      reconnectLiveWs: false,
    }
  );
});
