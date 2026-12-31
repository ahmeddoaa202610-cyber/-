import { parseGoAwayTimeLeftMs } from './geminiLiveProtocol.ts';

export const LIVE_STALL_TIMEOUT_MS = 10_000;

export type LiveSessionStatus = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'muted';

export function shouldReconnectOnWsClose(params: {
  userEndedCall: boolean;
}): boolean {
  // Any non-user-initiated close (including 1000 and 1001) must reconnect with a fresh token
  return !params.userEndedCall;
}

export function extractSessionResumptionUpdate(data: Record<string, unknown> | null | undefined): {
  hasUpdate: boolean;
  resumable: boolean;
  newHandle: string | null;
} {
  const upd = data?.sessionResumptionUpdate as
    | { resumable?: unknown; newHandle?: unknown }
    | undefined;
  if (!upd || typeof upd !== 'object') {
    return { hasUpdate: false, resumable: false, newHandle: null };
  }
  const resumable = Boolean(upd.resumable);
  const newHandle =
    typeof upd.newHandle === 'string' && upd.newHandle.trim().length > 0
      ? upd.newHandle.trim()
      : null;
  return { hasUpdate: true, resumable, newHandle };
}

export function extractGoAwayDelayMs(
  data: Record<string, unknown> | null | undefined
): number | null {
  const goAway = data?.goAway as { timeLeft?: unknown } | undefined;
  if (!goAway || typeof goAway !== 'object') {
    return null;
  }
  const timeLeftMs = parseGoAwayTimeLeftMs(goAway.timeLeft);
  // Proactively reconnect a few seconds before the server aborts the connection
  if (timeLeftMs <= 3000) {
    return 250;
  }
  return Math.min(12_000, Math.max(500, timeLeftMs - 3000));
}

export function isLiveTurnStalled(params: {
  status: LiveSessionStatus;
  lastServerActivityAtMs: number;
  nowMs: number;
  isAudioActivelyPlaying: boolean;
  timeoutMs?: number;
}): boolean {
  const {
    status,
    lastServerActivityAtMs,
    nowMs,
    isAudioActivelyPlaying,
    timeoutMs = LIVE_STALL_TIMEOUT_MS,
  } = params;

  if (status !== 'connecting' && status !== 'thinking' && status !== 'speaking') {
    return false;
  }
  if (status === 'speaking' && isAudioActivelyPlaying) {
    return false;
  }
  if (lastServerActivityAtMs <= 0) {
    return false;
  }
  return nowMs - lastServerActivityAtMs >= timeoutMs;
}

export interface ForegroundRecoveryPlan {
  resumeMicCtx: boolean;
  resumePlaybackCtx: boolean;
  rebuildPlaybackCtx: boolean;
  restartMic: boolean;
  reconnectLiveWs: boolean;
}

export function evaluateForegroundRecovery(params: {
  isActive: boolean;
  userEndedCall: boolean;
  isMicMuted: boolean;
  micSupported: boolean;
  micTrackLive: boolean;
  micCtxState: AudioContextState | 'none';
  playbackCtxState: AudioContextState | 'none';
  transportMode: 'live-ws' | 'http-fallback';
  wsReady: boolean;
  wsReadyState: number | null;
}): ForegroundRecoveryPlan {
  if (!params.isActive || params.userEndedCall) {
    return {
      resumeMicCtx: false,
      resumePlaybackCtx: false,
      rebuildPlaybackCtx: false,
      restartMic: false,
      reconnectLiveWs: false,
    };
  }

  const rebuildPlaybackCtx =
    params.playbackCtxState === 'closed' || params.playbackCtxState === 'none';
  const resumePlaybackCtx = params.playbackCtxState === 'suspended';
  const resumeMicCtx = params.micCtxState === 'suspended';

  const restartMic =
    params.micSupported &&
    (!params.micTrackLive || params.micCtxState === 'closed' || params.micCtxState === 'none');

  // WebSocket.OPEN === 1
  const wsOpenAndReady = params.wsReady && params.wsReadyState === 1;
  const reconnectLiveWs = !wsOpenAndReady;

  return {
    resumeMicCtx,
    resumePlaybackCtx,
    rebuildPlaybackCtx,
    restartMic,
    reconnectLiveWs,
  };
}
