export type HandsFreeState =
  | 'off'
  | 'listening'
  | 'paused_for_speech'
  | 'processing'
  | 'error';

export interface EchoGateInput {
  handsFreeEnabled: boolean;
  assistantSpeaking: boolean;
  ttsLoading: boolean;
  lastSpeechEndedAt: number;
  now: number;
  cooldownMs?: number;
}

/**
 * Prevents the assistant from hearing its own TTS voice or tail echo
 * while "أحمد، اسمعني" continuous listening is active.
 */
export function shouldGateHandsFreeMic(input: EchoGateInput): boolean {
  if (!input.handsFreeEnabled) return true;
  if (input.assistantSpeaking || input.ttsLoading) return true;
  const cooldown = input.cooldownMs ?? 450;
  if (input.lastSpeechEndedAt > 0 && input.now - input.lastSpeechEndedAt < cooldown) {
    return true;
  }
  return false;
}

export function deriveHandsFreeState(params: {
  enabled: boolean;
  assistantSpeaking: boolean;
  ttsLoading: boolean;
  isProcessingTurn: boolean;
  hasError: boolean;
}): HandsFreeState {
  if (!params.enabled) return 'off';
  if (params.hasError) return 'error';
  if (params.assistantSpeaking || params.ttsLoading) return 'paused_for_speech';
  if (params.isProcessingTurn) return 'processing';
  return 'listening';
}

const STOP_LISTENING_RE =
  /^(?:اقفل\s+المايك|وقف\s+الاستماع|خلاص\s+اسكت|خلاص\s+يا\s+احمد|بطل\s+تسمع|stop\s+listening|disable\s+listening)$/i;

export function isStopHandsFreePhrase(rawText: string): boolean {
  const cleaned = rawText
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[.,،!؟?]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return STOP_LISTENING_RE.test(cleaned);
}
