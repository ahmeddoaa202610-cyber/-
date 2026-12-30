import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deriveHandsFreeState,
  isStopHandsFreePhrase,
  shouldGateHandsFreeMic,
} from './handsFreeVoice.ts';

test('shouldGateHandsFreeMic suppresses mic during assistant speech and cooldown tail', () => {
  assert.equal(
    shouldGateHandsFreeMic({
      handsFreeEnabled: false,
      assistantSpeaking: false,
      ttsLoading: false,
      lastSpeechEndedAt: 0,
      now: 1000,
    }),
    true
  );

  assert.equal(
    shouldGateHandsFreeMic({
      handsFreeEnabled: true,
      assistantSpeaking: true,
      ttsLoading: false,
      lastSpeechEndedAt: 0,
      now: 1000,
    }),
    true
  );

  assert.equal(
    shouldGateHandsFreeMic({
      handsFreeEnabled: true,
      assistantSpeaking: false,
      ttsLoading: true,
      lastSpeechEndedAt: 0,
      now: 1000,
    }),
    true
  );

  // Within 450ms echo cooldown window after TTS finishes
  assert.equal(
    shouldGateHandsFreeMic({
      handsFreeEnabled: true,
      assistantSpeaking: false,
      ttsLoading: false,
      lastSpeechEndedAt: 1000,
      now: 1200,
      cooldownMs: 450,
    }),
    true
  );

  // After cooldown passes, mic resumes cleanly
  assert.equal(
    shouldGateHandsFreeMic({
      handsFreeEnabled: true,
      assistantSpeaking: false,
      ttsLoading: false,
      lastSpeechEndedAt: 1000,
      now: 1600,
      cooldownMs: 450,
    }),
    false
  );
});

test('deriveHandsFreeState and isStopHandsFreePhrase work accurately', () => {
  assert.equal(
    deriveHandsFreeState({
      enabled: false,
      assistantSpeaking: false,
      ttsLoading: false,
      isProcessingTurn: false,
      hasError: false,
    }),
    'off'
  );
  assert.equal(
    deriveHandsFreeState({
      enabled: true,
      assistantSpeaking: true,
      ttsLoading: false,
      isProcessingTurn: false,
      hasError: false,
    }),
    'paused_for_speech'
  );
  assert.equal(
    deriveHandsFreeState({
      enabled: true,
      assistantSpeaking: false,
      ttsLoading: false,
      isProcessingTurn: false,
      hasError: false,
    }),
    'listening'
  );

  assert.equal(isStopHandsFreePhrase('وقف الاستماع'), true);
  assert.equal(isStopHandsFreePhrase('اقفل المايك'), true);
  assert.equal(isStopHandsFreePhrase('stop listening'), true);
  assert.equal(isStopHandsFreePhrase('شغّل أغنية تملي معاك'), false);
});
