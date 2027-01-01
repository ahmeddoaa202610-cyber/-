import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_ANALYSIS_MAX_BYTES,
  buildAudioAnalysisPrompt,
  computeMonoResampleAndBitratePlan,
  downmixToMonoFloat32,
  encodeMonoFloat32ToMp3,
  formatServerErrorWithStatus,
  isSupportedAudioFile,
  resampleMonoLinear,
  resolveAudioMimeType,
  uploadAudioForAnalysis,
  validateAudioAnalysisFile,
} from './audioAnalysis';
import { parseMarkdownBlocks } from './markdown';

test('audio file validation accepts mp3, m4a, wav, aac, ogg, flac up to 20 MB and rejects invalid files', () => {
  const validExts = ['track.mp3', 'song.m4a', 'clip.wav', 'voice.aac', 'pod.ogg', 'master.flac'];
  for (const name of validExts) {
    assert.equal(isSupportedAudioFile({ name, type: '' }), true, `Expected ${name} supported`);
    const v10 = validateAudioAnalysisFile({ name, type: '', size: 10 * 1024 * 1024 }, 'ar');
    assert.equal(v10.valid, true);
    const v20 = validateAudioAnalysisFile({ name, type: '', size: AUDIO_ANALYSIS_MAX_BYTES }, 'ar');
    assert.equal(v20.valid, true);
  }

  assert.equal(resolveAudioMimeType({ name: 'test.mp3', type: 'audio/mp3' }), 'audio/mpeg');
  assert.equal(resolveAudioMimeType({ name: 'test.m4a', type: 'audio/x-m4a' }), 'audio/mp4');
  assert.equal(resolveAudioMimeType({ name: 'test.flac', type: '' }), 'audio/flac');

  const tooBig = validateAudioAnalysisFile(
    { name: 'huge.mp3', type: 'audio/mpeg', size: AUDIO_ANALYSIS_MAX_BYTES + 1 },
    'ar'
  );
  assert.equal(tooBig.valid, false);
  assert.ok(tooBig.error?.includes('20 ميجابايت'));

  const badType = validateAudioAnalysisFile(
    { name: 'doc.pdf', type: 'application/pdf', size: 5000 },
    'ar'
  );
  assert.equal(badType.valid, false);
  assert.ok(badType.error?.includes('mp3'));

  const emptyFile = validateAudioAnalysisFile({ name: 'empty.wav', type: 'audio/wav', size: 0 }, 'ar');
  assert.equal(emptyFile.valid, false);
});

test('buildAudioAnalysisPrompt enforces full 8-point format, anti-fabrication, no full lyrics, speech rule, and partial notice', () => {
  const fullPrompt = buildAudioAnalysisPrompt({
    userPrompt: '',
    language: 'ar',
    fileName: 'track.mp3',
  });
  assert.ok(fullPrompt.includes('1. **الاسم والمغني والملحن**'));
  assert.ok(fullPrompt.includes('مش متأكد'));
  assert.ok(fullPrompt.includes('Shazam'));
  assert.ok(fullPrompt.includes('2. **النوع والطابع**'));
  assert.ok(fullPrompt.includes('3. **المقام (تقديري) مع السبب**'));
  assert.ok(fullPrompt.includes('4. **الإيقاع والسرعة التقريبية BPM**'));
  assert.ok(fullPrompt.includes('5. **الآلات**'));
  assert.ok(fullPrompt.includes('6. **الصوت والأداء لو فيه غناء**'));
  assert.ok(fullPrompt.includes('7. **التركيب بالتوقيت'));
  assert.ok(fullPrompt.includes('8. **ملاحظات على صعوبة العزف**'));
  assert.ok(fullPrompt.includes('كلمات الأغنية كاملة'));
  assert.ok(fullPrompt.includes('كلام فقط'));

  const qaPartial = buildAudioAnalysisPrompt({
    userPrompt: 'ما هي الآلات في البداية؟',
    language: 'ar',
    fileName: 'long_mix.wav',
    trimmedPartial: true,
    analyzedDurationSec: 180,
    totalDurationSec: 900,
  });
  assert.ok(qaPartial.includes('ما هي الآلات في البداية؟'));
  assert.ok(qaPartial.includes('وقصّه'));
  assert.ok(qaPartial.includes('180'));
  assert.ok(qaPartial.includes('900'));
});

test('computeMonoResampleAndBitratePlan chooses quality cleanly and marks trimming for long tracks', () => {
  const shortPlan = computeMonoResampleAndBitratePlan({ durationSec: 180 });
  assert.equal(shortPlan.targetKbps, 64);
  assert.equal(shortPlan.willTrim, false);

  const mediumPlan = computeMonoResampleAndBitratePlan({ durationSec: 400 });
  assert.equal(mediumPlan.targetKbps, 48);
  assert.equal(mediumPlan.willTrim, false);

  const longPlan = computeMonoResampleAndBitratePlan({ durationSec: 1200 });
  assert.equal(longPlan.targetKbps, 32);
  assert.equal(longPlan.willTrim, true);
  assert.ok(longPlan.analyzedDurationSec < 1200);
});

test('downmixToMonoFloat32, resampleMonoLinear, and encodeMonoFloat32ToMp3 produce valid MP3 strictly under maxBytes', () => {
  const left = new Float32Array(22050 * 4);
  const right = new Float32Array(22050 * 4);
  for (let i = 0; i < left.length; i += 1) {
    left[i] = Math.sin((2 * Math.PI * 440 * i) / 22050) * 0.4;
    right[i] = Math.sin((2 * Math.PI * 220 * i) / 22050) * 0.4;
  }

  const mono = downmixToMonoFloat32([left, right]);
  assert.equal(mono.length, left.length);
  const resampled = resampleMonoLinear(mono, 22050, 16000);
  assert.ok(resampled.length > 50000 && resampled.length < 70000);

  // Encode normally (4 seconds @ 48kbps is ~24KB)
  const fullMp3 = encodeMonoFloat32ToMp3({
    samples: resampled,
    sampleRate: 16000,
    kbps: 48,
    maxBytes: 200_000,
  });
  assert.equal(fullMp3.trimmedByEncoder, false);
  assert.ok(fullMp3.mp3Bytes.length > 4000);

  // Encode with artificially strict ceiling (e.g. 9 KB) to verify automatic trimming safety cap
  const cappedMp3 = encodeMonoFloat32ToMp3({
    samples: resampled,
    sampleRate: 16000,
    kbps: 48,
    maxBytes: 9000,
  });
  assert.equal(cappedMp3.trimmedByEncoder, true);
  assert.ok(cappedMp3.mp3Bytes.length <= 9000, `Expected <= 9000 bytes, got ${cappedMp3.mp3Bytes.length}`);
  assert.ok(cappedMp3.keptSampleRatio < 1);
});

test('parseMarkdownBlocks preserves starting numbers on interrupted ordered lists', () => {
  const md = [
    '1. **الاسم والمغني والملحن:**',
    '- مش متأكد',
    '',
    '2. **النوع والطابع:**',
    '- موسيقى إلكترونية',
    '',
    '8. **ملاحظات على صعوبة العزف:**',
    '- متوسط',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  const olBlocks = blocks.filter((b) => b.type === 'ol');
  assert.equal(olBlocks.length, 3);
  assert.equal(olBlocks[0].start, undefined);
  assert.equal(olBlocks[1].start, 2);
  assert.equal(olBlocks[2].start, 8);
});

test('formatServerErrorWithStatus appends HTTP status code without duplicating it and uploadAudioForAnalysis shows status on failure', async () => {
  assert.equal(
    formatServerErrorWithStatus('تعذّر بدء جلسة رفع الملف الصوتي. حاول مرة أخرى.', 500),
    'تعذّر بدء جلسة رفع الملف الصوتي. حاول مرة أخرى. (HTTP 500)'
  );
  assert.equal(
    formatServerErrorWithStatus('خطأ في السيرفر (HTTP 502)', 502),
    'خطأ في السيرفر (HTTP 502)'
  );
  assert.equal(formatServerErrorWithStatus('مكتمل', 200), 'مكتمل');

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: 'تعذّر بدء جلسة رفع الملف الصوتي.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  try {
    const fakeFile = new File([new Uint8Array(1024)], 'sample.mp3', { type: 'audio/mpeg' });
    await assert.rejects(
      () => uploadAudioForAnalysis({ file: fakeFile, language: 'ar' }),
      (err: Error) => err.message.includes('تعذّر بدء جلسة رفع الملف الصوتي.') && err.message.includes('500')
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
