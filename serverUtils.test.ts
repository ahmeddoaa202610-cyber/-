import test from 'node:test';
import assert from 'node:assert/strict';
import { ThinkingLevel } from '@google/genai';
import {
  buildChatGenerateConfig,
  buildGenerateContentHistory,
  formatGeminiError,
  isRetryableBusyError,
  streamWithRetryAndFallback,
} from './serverUtils.ts';

test('isRetryableBusyError recognizes 503 and 429 overload errors', () => {
  assert.equal(isRetryableBusyError({ status: 503 }), true);
  assert.equal(isRetryableBusyError({ status: 429 }), true);
  assert.equal(isRetryableBusyError(new Error('503 Service Unavailable')), true);
  assert.equal(isRetryableBusyError(new Error('RESOURCE_EXHAUSTED quota exceeded')), true);
  assert.equal(isRetryableBusyError(new Error('Invalid argument')), false);
});

test('buildGenerateContentHistory builds multi-turn user/model contents including image, PDF, and TXT attachments', () => {
  const contents = buildGenerateContentHistory([
    { role: 'user', content: 'أهلاً' },
    { role: 'assistant', content: 'أهلاً بيك!' },
    {
      role: 'user',
      content: 'شوف الملفات دي',
      attachments: [
        { name: 'notes.txt', mimeType: 'text/plain', data: '', kind: 'text', textContent: 'hello' },
        { name: 'empty.txt', mimeType: 'text/plain', data: '', kind: 'text', textContent: '' },
        { name: 'doc.pdf', mimeType: 'application/pdf', data: 'JVBERi0=', kind: 'document' },
        { name: 'cam.jpg', mimeType: 'image/jpeg', data: '/9j/4AAQ', kind: 'image' },
      ],
    },
  ]);

  assert.equal(contents.length, 3);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[1].role, 'model');
  assert.equal(contents[2].role, 'user');
  assert.equal(contents[2].parts.length, 5);
  assert.deepEqual(contents[2].parts[2], {
    inlineData: { mimeType: 'application/pdf', data: 'JVBERi0=' },
  });
  assert.deepEqual(contents[2].parts[3], {
    inlineData: { mimeType: 'image/jpeg', data: '/9j/4AAQ' },
  });
});

test('buildChatGenerateConfig enables ThinkingLevel.HIGH only when deepThink is true', () => {
  const standard = buildChatGenerateConfig('sys', false);
  assert.equal(standard.systemInstruction, 'sys');
  assert.equal(standard.thinkingConfig, undefined);

  const deep = buildChatGenerateConfig('sys', true);
  assert.equal(deep.systemInstruction, 'sys');
  assert.deepEqual(deep.thinkingConfig, { thinkingLevel: ThinkingLevel.HIGH });
});

test('streamWithRetryAndFallback passes HIGH thinking level and prioritizes gemini-helium when deepThink is true', async () => {
  const seenConfigs: Array<{ model: string; thinkingLevel?: string }> = [];

  const modelsApi = {
    async generateContentStream({
      model,
      config,
    }: {
      model: string;
      config?: { thinkingConfig?: { thinkingLevel?: string } };
    }) {
      seenConfigs.push({ model, thinkingLevel: config?.thinkingConfig?.thinkingLevel });
      async function* gen() {
        yield { text: 'تحليل عميق' };
      }
      return gen();
    },
  };

  const deltas: string[] = [];
  const result = await streamWithRetryAndFallback({
    modelsApi,
    contents: [{ role: 'user', parts: [{ text: 'حلل المسألة' }] }],
    systemInstruction: 'sys',
    isClosed: () => false,
    onDelta: (t) => deltas.push(t),
    delayFn: async () => {},
    deepThink: true,
  });

  assert.equal(result.modelUsed, 'gemini-helium');
  assert.deepEqual(seenConfigs, [{ model: 'gemini-helium', thinkingLevel: ThinkingLevel.HIGH }]);
  assert.deepEqual(deltas, ['تحليل عميق']);
});

test('streamWithRetryAndFallback retries primary twice on 503/429 then falls back to next free model', async () => {
  const calls: string[] = [];
  const deltas: string[] = [];

  const modelsApi = {
    async generateContentStream({ model }: { model: string }) {
      calls.push(model);
      if (model === 'gemini-3.5-flash-lite') {
        const err = new Error('503 Service Unavailable') as Error & { status?: number };
        err.status = 503;
        throw err;
      }
      if (model === 'gemini-helium') {
        async function* gen() {
          yield { text: 'السطر الأول\n' };
          yield { text: 'السطر الثاني' };
        }
        return gen();
      }
      throw new Error('Unexpected model');
    },
  };

  const result = await streamWithRetryAndFallback({
    modelsApi,
    contents: [{ role: 'user', parts: [{ text: 'مرحبا' }] }],
    systemInstruction: 'test',
    isClosed: () => false,
    onDelta: (t) => deltas.push(t),
    delayFn: async () => {},
  });

  // Primary tried 3 times (initial + 2 retries), then fell back to gemini-helium
  assert.deepEqual(calls, [
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-helium',
  ]);
  assert.equal(result.modelUsed, 'gemini-helium');
  assert.deepEqual(deltas, ['السطر الأول\n', 'السطر الثاني']);
});

test('formatGeminiError hides raw JSON technical details on overload/error', () => {
  const formatted = formatGeminiError(new Error('{"error":{"code":503,"message":"raw json trace"}}'), 'ar');
  assert.equal(formatted.message, 'في ضغط دلوقتي، جرّب تاني بعد شوية');
  assert.equal(formatted.message.includes('raw json'), false);
});

test('CORE_IDENTITY_INSTRUCTION and SYSTEM_INSTRUCTION encode creator profile, disallow alternate real names, include 2026 history, and preserve app features', async () => {
  const { CORE_IDENTITY_INSTRUCTION, SYSTEM_INSTRUCTION } = await import('./serverUtils.ts');
  assert.ok(CORE_IDENTITY_INSTRUCTION.includes('أحمد أبو النيل'));
  assert.ok(CORE_IDENTITY_INSTRUCTION.includes('18 سنة'));
  assert.ok(CORE_IDENTITY_INSTRUCTION.includes('2026'));
  assert.ok(CORE_IDENTITY_INSTRUCTION.includes('شهرين وثلاثة أشهر'));
  assert.ok(CORE_IDENTITY_INSTRUCTION.includes('تقديرية وليست سجلاً موثقاً'));
  assert.ok(CORE_IDENTITY_INSTRUCTION.includes('التقدير الذكي'));
  assert.equal(CORE_IDENTITY_INSTRUCTION.includes('حسن محمد'), false);
  assert.equal(SYSTEM_INSTRUCTION.includes('حسن محمد'), false);
  assert.equal(CORE_IDENTITY_INSTRUCTION.includes('وطموحه وشغفه بالتكنولوجيا'), false);

  // Preserved existing app capabilities
  assert.ok(SYSTEM_INSTRUCTION.includes('ابعتلي الصورة من زرار + واكتب عايز تغير إيه'));
  assert.ok(SYSTEM_INSTRUCTION.includes('اكتب: شغل واسم الأغنية'));
});
