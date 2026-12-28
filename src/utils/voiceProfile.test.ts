import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GEMINI_VOICE,
  SILENT_WAV_DATA_URI,
  VOICE_OPTIONS,
  getVoiceLabel,
  isSupportedVoiceId,
  migrateVoiceSettings,
  resolveServerVoice,
} from './voiceProfile.ts';
import { DEFAULT_SETTINGS } from './chatLogic.ts';

test('default settings use normal Gemini AI voice with autoSpeak disabled by default', () => {
  assert.equal(DEFAULT_SETTINGS.geminiVoice, DEFAULT_GEMINI_VOICE);
  assert.equal(DEFAULT_SETTINGS.geminiVoice, 'ar-eg-concierge-1');
  assert.equal(DEFAULT_SETTINGS.voiceEngine, 'gemini');
  assert.equal(DEFAULT_SETTINGS.autoSpeak, false);
  assert.equal(VOICE_OPTIONS.some((v) => String(v.id) === 'ahmed-personal'), false);
  assert.ok(SILENT_WAV_DATA_URI.startsWith('data:audio/wav;base64,'));
});

test('resolveServerVoice always resolves to a valid standard Gemini voice without unconfigured errors', () => {
  assert.deepEqual(resolveServerVoice('ahmed-personal'), {
    requestedId: 'ar-eg-concierge-1',
    mode: 'prebuilt',
    voiceId: 'ar-eg-concierge-1',
  });

  assert.deepEqual(resolveServerVoice('ar-eg-techagent-12'), {
    requestedId: 'ar-eg-techagent-12',
    mode: 'prebuilt',
    voiceId: 'ar-eg-techagent-12',
  });

  assert.deepEqual(resolveServerVoice('unknown-voice'), {
    requestedId: 'ar-eg-concierge-1',
    mode: 'prebuilt',
    voiceId: 'ar-eg-concierge-1',
  });
});

test('migrateVoiceSettings migrates legacy ahmed-personal onto standard Gemini voice while keeping valid selections', () => {
  const migrated = migrateVoiceSettings(
    { geminiVoice: 'ahmed-personal' as never, voiceEngine: 'gemini' },
    DEFAULT_SETTINGS
  );
  assert.equal(migrated.geminiVoice, 'ar-eg-concierge-1');
  assert.equal(migrated.voiceEngine, 'gemini');
  assert.equal(migrated.voiceProfileV3, true);

  const kept = migrateVoiceSettings(
    { geminiVoice: 'Zephyr', voiceProfileV3: true },
    DEFAULT_SETTINGS
  );
  assert.equal(kept.geminiVoice, 'Zephyr');
});

test('voice labels and validation work for standard Gemini voices', () => {
  assert.equal(isSupportedVoiceId('ar-eg-concierge-1'), true);
  assert.equal(isSupportedVoiceId('ahmed-personal'), false);
  assert.match(getVoiceLabel('ar-eg-concierge-1', 'ar'), /المصري/);
  assert.match(getVoiceLabel('ar-eg-concierge-1', 'en'), /Egyptian/);
});
