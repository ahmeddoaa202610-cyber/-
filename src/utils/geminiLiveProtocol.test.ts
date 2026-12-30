import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGeminiLiveAudioEndPayload,
  buildGeminiLiveAudioPayload,
  buildGeminiLiveSetupPayload,
  buildGeminiLiveTextTurnPayload,
  decodeWsMessageData,
} from './geminiLiveProtocol';

test('decodeWsMessageData decodes string, Blob, and ArrayBuffer JSON payloads cleanly', async () => {
  const fromStr = await decodeWsMessageData('{"setupComplete":{}}');
  assert.deepEqual(fromStr.data, { setupComplete: {} });

  const blob = new Blob([JSON.stringify({ serverContent: { turnComplete: true } })], {
    type: 'application/json',
  });
  const fromBlob = await decodeWsMessageData(blob);
  assert.deepEqual(fromBlob.data, { serverContent: { turnComplete: true } });

  const bytes = new TextEncoder().encode('{"sessionResumptionUpdate":{"resumable":true}}');
  const fromBuf = await decodeWsMessageData(bytes.buffer);
  assert.deepEqual(fromBuf.data, { sessionResumptionUpdate: { resumable: true } });

  const badJson = await decodeWsMessageData('not-json');
  assert.equal(badJson.data, null);
});

test('buildGeminiLiveSetupPayload formats valid BidiGenerateContent setup payload', () => {
  const payload = buildGeminiLiveSetupPayload({
    voiceName: 'Zephyr',
    systemInstructionText: 'أنت أحمد أبو النيل',
    model: 'gemini-4-live',
  }) as { setup: Record<string, any> };

  assert.equal(payload.setup.model, 'models/gemini-4-live');
  assert.deepEqual(payload.setup.generationConfig.responseModalities, ['AUDIO']);
  assert.equal(payload.setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Zephyr');
  assert.deepEqual(payload.setup.inputAudioTranscription, {});
  assert.deepEqual(payload.setup.outputAudioTranscription, {});
  assert.equal(payload.setup.systemInstruction.parts[0].text, 'أنت أحمد أبو النيل');
});

test('buildGeminiLiveAudioPayload, End, and TextTurn build exact BidiGenerateContent schemas', () => {
  assert.deepEqual(buildGeminiLiveAudioPayload('AAAA'), {
    realtimeInput: {
      audio: {
        mimeType: 'audio/pcm;rate=16000',
        data: 'AAAA',
      },
    },
  });

  assert.deepEqual(buildGeminiLiveAudioEndPayload(), {
    realtimeInput: {
      audioStreamEnd: true,
    },
  });

  assert.deepEqual(buildGeminiLiveTextTurnPayload('ازيك يا أحمد'), {
    clientContent: {
      turns: [{ role: 'user', parts: [{ text: 'ازيك يا أحمد' }] }],
      turnComplete: true,
    },
  });
});
