import test from 'node:test';
import assert from 'node:assert/strict';
import { transcribeAudioWithGemini } from './voiceService.ts';

test('transcribeAudioWithGemini returns empty string when audio is too short or empty', async () => {
  const fakeAi: any = {
    interactions: {
      create: async () => {
        throw new Error('Should not be called');
      },
    },
  };

  const emptyResult = await transcribeAudioWithGemini({
    audioAi: fakeAi,
    audioBase64: '',
    mimeType: 'audio/webm',
    language: 'ar',
  });
  assert.equal(emptyResult, '');

  const shortResult = await transcribeAudioWithGemini({
    audioAi: fakeAi,
    audioBase64: 'AAAA'.repeat(50), // 200 chars (< 1500)
    mimeType: 'audio/webm',
    language: 'ar',
  });
  assert.equal(shortResult, '');
});

test('transcribeAudioWithGemini passes language_codes ar-EG for Arabic and audio only', async () => {
  let capturedPayload: any = null;
  const fakeAi: any = {
    interactions: {
      create: async (payload: any) => {
        capturedPayload = payload;
        return { output_text: 'صباح الخير يا أحمد' };
      },
    },
  };

  const fakeAudioBase64 = 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='.repeat(50); // > 1500 chars
  const res = await transcribeAudioWithGemini({
    audioAi: fakeAi,
    audioBase64: fakeAudioBase64,
    mimeType: 'audio/wav',
    language: 'ar',
  });

  assert.equal(res, 'صباح الخير يا أحمد');
  assert.ok(capturedPayload);
  assert.equal(capturedPayload.model, 'gemini-3.5-transcribe');
  assert.equal(capturedPayload.store, false);
  // Input must contain audio only (no text item)
  assert.equal(Array.isArray(capturedPayload.input), true);
  assert.equal(capturedPayload.input.length, 1);
  assert.equal(capturedPayload.input[0].type, 'audio');
  assert.equal(capturedPayload.input[0].mime_type, 'audio/wav');
  assert.deepEqual(capturedPayload.generation_config?.transcription_config?.language_codes, ['ar-EG']);
});

test('transcribeAudioWithGemini passes language_codes en-US for English and audio only', async () => {
  let capturedPayload: any = null;
  const fakeAi: any = {
    interactions: {
      create: async (payload: any) => {
        capturedPayload = payload;
        return { output_text: 'Good morning' };
      },
    },
  };

  const fakeAudioBase64 = 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='.repeat(50);
  const res = await transcribeAudioWithGemini({
    audioAi: fakeAi,
    audioBase64: fakeAudioBase64,
    mimeType: 'audio/webm',
    language: 'en',
  });

  assert.equal(res, 'Good morning');
  assert.ok(capturedPayload);
  assert.equal(capturedPayload.input.length, 1);
  assert.equal(capturedPayload.input[0].type, 'audio');
  assert.deepEqual(capturedPayload.generation_config?.transcription_config?.language_codes, ['en-US']);
});

test('createLiveEphemeralToken generates valid auth token and constrained websocket URL', async () => {
  const { createLiveEphemeralToken } = await import('./voiceService.ts');
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return; // Skip if no real key in test environment
  }
  const result = await createLiveEphemeralToken({ apiKey });
  assert.ok(result.token, 'Token must not be empty');
  assert.ok(result.token.startsWith('auth_tokens/'), 'Token name must start with auth_tokens/');
  assert.ok(result.wsUrl.includes('BidiGenerateContentConstrained'), 'WS URL must use constrained BidiGenerateContent');
  assert.ok(result.wsUrl.includes(result.token), 'WS URL must include the ephemeral token');
  assert.ok(!result.wsUrl.includes(apiKey), 'WS URL must NEVER expose GEMINI_API_KEY');
});
