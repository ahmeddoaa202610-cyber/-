import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SILENT_WAV_DATA_URI,
  UNIFIED_VOICE_ID,
  VOICE_OPTIONS,
  formatPersonalVoiceMissingMessage,
  getVoiceLabel,
  isSupportedVoiceId,
  migrateVoiceSettings,
  resolveServerVoice,
} from './voiceProfile.ts';
import { DEFAULT_SETTINGS } from './chatLogic.ts';

test('default settings use unified ahmed-personal voice, autoSpeak enabled, and gemini engine', () => {
  assert.equal(DEFAULT_SETTINGS.geminiVoice, UNIFIED_VOICE_ID);
  assert.equal(DEFAULT_SETTINGS.voiceEngine, 'gemini');
  assert.equal(DEFAULT_SETTINGS.autoSpeak, true);
  assert.equal(VOICE_OPTIONS[0].id, 'ahmed-personal');
  assert.ok(SILENT_WAV_DATA_URI.startsWith('data:audio/wav;base64,'));
});

test('resolveServerVoice prioritizes ElevenLabs or Gemini replicated voice and NEVER substitutes prebuilt for ahmed-personal', () => {
  const unconfigured = resolveServerVoice('ahmed-personal', {});
  assert.deepEqual(unconfigured, {
    requestedId: 'ahmed-personal',
    mode: 'unconfigured',
    voiceId: '',
  });

  const withElevenLabs = resolveServerVoice('ahmed-personal', {
    elevenLabsApiKey: 'el_test_key',
    elevenLabsVoiceId: 'voice_el_123',
    geminiReplicatedVoiceId: 'voice_gemini_456',
  });
  assert.deepEqual(withElevenLabs, {
    requestedId: 'ahmed-personal',
    mode: 'elevenlabs',
    voiceId: 'voice_el_123',
  });

  const withGeminiReplicated = resolveServerVoice('ahmed-personal', {
    geminiReplicatedVoiceId: 'voice_gemini_456',
  });
  assert.deepEqual(withGeminiReplicated, {
    requestedId: 'ahmed-personal',
    mode: 'gemini-replicated',
    voiceId: 'voice_gemini_456',
  });
});

test('resolveServerVoice preserves explicit secondary prebuilt voices and routes unknown IDs safely', () => {
  assert.deepEqual(
    resolveServerVoice('ar-eg-techagent-12', { geminiReplicatedVoiceId: 'voice_abc123' }),
    {
      requestedId: 'ar-eg-techagent-12',
      mode: 'prebuilt',
      voiceId: 'ar-eg-techagent-12',
    }
  );

  assert.deepEqual(resolveServerVoice('unknown-voice', {}), {
    requestedId: 'ahmed-personal',
    mode: 'unconfigured',
    voiceId: '',
  });
});

test('migrateVoiceSettings upgrades legacy Zephyr/browser defaults once while keeping explicit selections', () => {
  const legacy = migrateVoiceSettings(
    { geminiVoice: 'Zephyr', voiceEngine: 'browser' },
    DEFAULT_SETTINGS
  );
  assert.equal(legacy.geminiVoice, 'ahmed-personal');
  assert.equal(legacy.voiceEngine, 'gemini');
  assert.equal(legacy.voiceProfileV2, true);

  const explicitAfterMigration = migrateVoiceSettings(
    { geminiVoice: 'Zephyr', voiceProfileV2: true },
    DEFAULT_SETTINGS
  );
  assert.equal(explicitAfterMigration.geminiVoice, 'Zephyr');
});

test('voice labels, validation, and missing-key messages work for ar and en', () => {
  assert.equal(isSupportedVoiceId('ar-eg-concierge-1'), true);
  assert.equal(isSupportedVoiceId('nope'), false);
  assert.match(getVoiceLabel('ahmed-personal', 'ar'), /أحمد/);
  assert.match(getVoiceLabel('ahmed-personal', 'en'), /Ahmed/);
  assert.match(formatPersonalVoiceMissingMessage('ar'), /ELEVENLABS_API_KEY/);
  assert.match(formatPersonalVoiceMissingMessage('en'), /ELEVENLABS_API_KEY/);
});
