import test from 'node:test';
import assert from 'node:assert/strict';
import type { GoogleGenAI } from '@google/genai';
import {
  AUDIO_ANALYSIS_MODELS,
  SERVER_INLINE_AUDIO_MAX_BYTES,
  analyzeAudioWithGemini,
  extractGeminiFileName,
  initiateGeminiResumableUpload,
  waitForGeminiFileActive,
} from './audioAnalysisService.ts';
import { buildGenerateContentHistory } from '../serverUtils.ts';

test('extractGeminiFileName validates Gemini Files URIs and rejects untrusted URLs', () => {
  assert.equal(
    extractGeminiFileName('https://generativelanguage.googleapis.com/v1beta/files/abc123_def'),
    'files/abc123_def'
  );
  assert.equal(
    extractGeminiFileName('https://generativelanguage.googleapis.com/v1alpha/files/xyz999'),
    'files/xyz999'
  );
  assert.equal(extractGeminiFileName('https://evil.example.com/v1beta/files/abc123'), null);
  assert.equal(extractGeminiFileName('file:///etc/passwd'), null);
});

test('initiateGeminiResumableUpload sends resumable headers and rejects oversized or invalid files', async () => {
  let capturedHeaders: Record<string, string> = {};
  const mockFetch = (async (_url: string, init?: RequestInit) => {
    capturedHeaders = (init?.headers as Record<string, string>) || {};
    return new Response(null, {
      status: 200,
      headers: {
        'x-goog-upload-url':
          'https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=test-session-123&upload_protocol=resumable',
      },
    });
  }) as unknown as typeof fetch;

  const session = await initiateGeminiResumableUpload({
    apiKey: 'secret-test-key',
    fileName: 'song.mp3',
    mimeType: 'audio/mpeg',
    size: 10 * 1024 * 1024,
    language: 'ar',
    fetchFn: mockFetch,
  });

  assert.equal(capturedHeaders['x-goog-api-key'], 'secret-test-key');
  assert.equal(capturedHeaders['X-Goog-Upload-Protocol'], 'resumable');
  assert.equal(capturedHeaders['X-Goog-Upload-Command'], 'start');
  assert.equal(capturedHeaders['X-Goog-Upload-Header-Content-Length'], String(10 * 1024 * 1024));
  assert.ok(session.uploadUrl.startsWith('https://generativelanguage.googleapis.com/'));
  assert.ok(!session.uploadUrl.includes('secret-test-key'));

  await assert.rejects(
    () =>
      initiateGeminiResumableUpload({
        apiKey: 'secret-test-key',
        fileName: 'huge.wav',
        mimeType: 'audio/wav',
        size: 21 * 1024 * 1024,
        language: 'ar',
        fetchFn: mockFetch,
      }),
    /20 ميجابايت/
  );
});

test('waitForGeminiFileActive polls until ACTIVE state', async () => {
  let calls = 0;
  const mockAi = {
    files: {
      get: async () => {
        calls += 1;
        return {
          name: 'files/test1',
          uri: 'https://generativelanguage.googleapis.com/v1beta/files/test1',
          mimeType: 'audio/mpeg',
          state: calls >= 2 ? 'ACTIVE' : 'PROCESSING',
        };
      },
    },
  } as unknown as GoogleGenAI;

  const res = await waitForGeminiFileActive({
    ai: mockAi,
    fileName: 'files/test1',
    delayFn: async () => {},
  });
  assert.equal(calls, 2);
  assert.equal(res.state, 'ACTIVE');
});

test('analyzeAudioWithGemini falls back across free audio models on quota error and supports fileUri and inline fallback', async () => {
  const triedModels: string[] = [];
  const mockAi = {
    files: {
      get: async () => ({
        name: 'files/clip99',
        uri: 'https://generativelanguage.googleapis.com/v1beta/files/clip99',
        mimeType: 'audio/wav',
        state: 'ACTIVE',
      }),
      upload: async () => ({
        name: 'files/promoted1',
        uri: 'https://generativelanguage.googleapis.com/v1beta/files/promoted1',
        mimeType: 'audio/mpeg',
        state: 'ACTIVE',
      }),
    },
    models: {
      generateContent: async (params: { model: string; contents: unknown }) => {
        triedModels.push(params.model);
        if (params.model === AUDIO_ANALYSIS_MODELS[0]) {
          const err = new Error('429 RESOURCE_EXHAUSTED quota exceeded') as Error & { status?: number };
          err.status = 429;
          throw err;
        }
        return { text: '1. الاسم والمغني والملحن: مش متأكد، جرب Shazam' };
      },
    },
  } as unknown as GoogleGenAI;

  const res = await analyzeAudioWithGemini({
    ai: mockAi,
    fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/clip99',
    mimeType: 'audio/wav',
    fileName: 'clip99.wav',
    language: 'ar',
  });

  assert.equal(res.ok, true);
  assert.equal(res.modelUsed, AUDIO_ANALYSIS_MODELS[1]);
  assert.ok(triedModels.includes(AUDIO_ANALYSIS_MODELS[0]));
  assert.ok(triedModels.includes(AUDIO_ANALYSIS_MODELS[1]));

  // Oversized base64 rejected cleanly
  const tooLargeBase64 = Buffer.alloc(SERVER_INLINE_AUDIO_MAX_BYTES + 1024).toString('base64');
  await assert.rejects(
    () =>
      analyzeAudioWithGemini({
        ai: mockAi,
        audioBase64: tooLargeBase64,
        mimeType: 'audio/mpeg',
        fileName: 'too-big.mp3',
      }),
    /AUDIO_PAYLOAD_TOO_LARGE_FOR_SERVER/
  );
});

test('buildGenerateContentHistory preserves fileData URI for follow-up chat turns on audio files', () => {
  const turns = buildGenerateContentHistory([
    {
      role: 'user',
      content: 'حلل الملف الصوتي',
      attachments: [
        {
          name: 'oud.mp3',
          mimeType: 'audio/mpeg',
          data: '',
          kind: 'audio',
          fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/oud123',
          fileExpiresAt: Date.now() + 3600_000,
        },
      ],
    },
    { role: 'assistant', content: 'المقام التقديري هو البياتي...' },
    { role: 'user', content: 'كم سرعة الإيقاع؟' },
  ]);

  assert.equal(turns.length, 3);
  assert.deepEqual(turns[0].parts[0], {
    fileData: {
      fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/oud123',
      mimeType: 'audio/mpeg',
    },
  });
});
