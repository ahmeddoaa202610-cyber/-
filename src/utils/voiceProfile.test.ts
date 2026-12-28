import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GEMINI_VOICE,
  DEFAULT_VOICE_PRESET,
  SILENT_WAV_DATA_URI,
  VOICE_OPTIONS,
  VOICE_PREFERENCE_STORAGE_KEY,
  VOICE_PRESETS,
  getVoiceLabel,
  getVoicePreset,
  isSupportedVoiceId,
  isSupportedVoicePreset,
  loadSavedVoicePreference,
  migrateVoiceSettings,
  resolveServerVoice,
  resolveVoiceProfile,
  saveVoicePreference,
} from './voiceProfile.ts';
import { DEFAULT_SETTINGS } from './chatLogic.ts';

test('default settings use natural voice preset and standard Gemini AI voice with autoSpeak disabled by default', () => {
  assert.equal(DEFAULT_SETTINGS.voicePreset, DEFAULT_VOICE_PRESET);
  assert.equal(DEFAULT_SETTINGS.voicePreset, 'natural');
  assert.equal(DEFAULT_SETTINGS.geminiVoice, DEFAULT_GEMINI_VOICE);
  assert.equal(DEFAULT_SETTINGS.geminiVoice, 'ar-eg-concierge-1');
  assert.equal(DEFAULT_SETTINGS.voiceEngine, 'gemini');
  assert.equal(DEFAULT_SETTINGS.autoSpeak, false);
  assert.equal(VOICE_PREFERENCE_STORAGE_KEY, 'ahmed_voice_preference');
  assert.equal(VOICE_OPTIONS.some((v) => String(v.id) === 'ahmed-personal'), false);
  assert.ok(SILENT_WAV_DATA_URI.startsWith('data:audio/wav;base64,'));
});

test('all 5 voice presets match required Arabic labels, descriptions, and distinct voice configs', () => {
  assert.deepEqual(
    VOICE_PRESETS.map((v) => v.id),
    ['female', 'robot', 'natural', 'child', 'mature']
  );
  assert.equal(getVoicePreset('female').name, 'صوت بنت');
  assert.equal(getVoicePreset('robot').name, 'صوت روبوت');
  assert.equal(getVoicePreset('natural').name, 'صوت إنسان عادي');
  assert.equal(getVoicePreset('child').name, 'صوت طفل');
  assert.equal(getVoicePreset('mature').name, 'صوت امرأة كبيرة');
  assert.equal(getVoicePreset('robot').audioEffect, 'robot');
  assert.equal(getVoicePreset('unknown-preset').id, 'natural');
  assert.equal(isSupportedVoicePreset('child'), true);
  assert.equal(isSupportedVoicePreset('invalid-id'), false);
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

test('resolveVoiceProfile maps all 5 presets accurately including robot DSP flag', () => {
  const robot = resolveVoiceProfile('ar-eg-concierge-1', 'robot');
  assert.equal(robot.presetId, 'robot');
  assert.equal(robot.voiceId, 'Charon');
  assert.equal(robot.audioEffect, 'robot');

  const female = resolveVoiceProfile(undefined, 'female');
  assert.equal(female.presetId, 'female');
  assert.equal(female.voiceId, 'Kore');
  assert.equal(female.audioEffect, 'none');

  const child = resolveVoiceProfile(undefined, 'child');
  assert.equal(child.presetId, 'child');
  assert.equal(child.voiceId, 'Puck');

  const mature = resolveVoiceProfile(undefined, 'mature');
  assert.equal(mature.presetId, 'mature');
  assert.equal(mature.voiceId, 'Kore');
  assert.notEqual(mature.speechStyleAr, female.speechStyleAr);
});

test('ahmed_voice_preference localStorage helpers default to natural and persist valid selections', () => {
  const store = new Map<string, string>();
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  try {
    assert.equal(loadSavedVoicePreference(), 'natural');
    saveVoicePreference('mature');
    assert.equal(store.get('ahmed_voice_preference'), 'mature');
    assert.equal(loadSavedVoicePreference(), 'mature');
    saveVoicePreference('invalid-voice' as never);
    assert.equal(loadSavedVoicePreference(), 'mature');
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
  }
});

test('migrateVoiceSettings migrates legacy ahmed-personal onto standard Gemini voice while keeping valid selections', () => {
  const migrated = migrateVoiceSettings(
    { geminiVoice: 'ahmed-personal' as never, voiceEngine: 'gemini' },
    DEFAULT_SETTINGS
  );
  assert.equal(migrated.geminiVoice, 'ar-eg-concierge-1');
  assert.equal(migrated.voicePreset, 'natural');
  assert.equal(migrated.voiceEngine, 'gemini');
  assert.equal(migrated.voiceProfileV3, true);

  const kept = migrateVoiceSettings(
    { geminiVoice: 'Zephyr', voicePreset: 'child', voiceProfileV3: true },
    DEFAULT_SETTINGS
  );
  assert.equal(kept.geminiVoice, 'Zephyr');
  assert.equal(kept.voicePreset, 'child');
});

test('voice labels and validation work for standard Gemini voices', () => {
  assert.equal(isSupportedVoiceId('ar-eg-concierge-1'), true);
  assert.equal(isSupportedVoiceId('ahmed-personal'), false);
  assert.match(getVoiceLabel('ar-eg-concierge-1', 'ar'), /المصري/);
  assert.match(getVoiceLabel('ar-eg-concierge-1', 'en'), /Egyptian/);
});

