import test from 'node:test';
import assert from 'node:assert/strict';
import type { Attachment, ChatMessage } from '../types';
import { detectChatImageIntent, findLatestImageInMessages } from './imageIntent';

const sampleImageAttachment: Attachment = {
  id: 'att-1',
  name: 'photo.jpg',
  mimeType: 'image/jpeg',
  size: 1024,
  data: 'AAAA',
  previewUrl: 'data:image/jpeg;base64,AAAA',
  kind: 'image',
};

const sampleGeneratedMsg: ChatMessage = {
  id: 'img-1',
  role: 'assistant',
  type: 'image',
  content: 'cat',
  imageUrl: 'data:image/png;base64,BBBB',
  imageMimeType: 'image/png',
  createdAt: 100,
};

test('detectChatImageIntent routes uploaded image + Arabic edit verb ("غيّر") to image edit', () => {
  assert.deepEqual(
    detectChatImageIntent({
      text: 'غيّر',
      mode: 'chat',
      attachments: [sampleImageAttachment],
      editingImage: null,
      historyMessages: [],
    }),
    { action: 'edit', source: 'attached' }
  );

  assert.deepEqual(
    detectChatImageIntent({
      text: 'غيّر الخلفية لغروب شمس',
      mode: 'chat',
      attachments: [sampleImageAttachment],
      editingImage: null,
      historyMessages: [],
    }),
    { action: 'edit', source: 'attached' }
  );

  assert.deepEqual(
    detectChatImageIntent({
      text: 'خليها أبيض وأسود',
      mode: 'chat',
      attachments: [sampleImageAttachment],
      editingImage: null,
      historyMessages: [],
    }),
    { action: 'edit', source: 'attached' }
  );

  // Any non-Q&A request with an attached photo defaults to edit (even without explicit edit verb)
  assert.deepEqual(
    detectChatImageIntent({
      text: 'في باريس وقت الغروب',
      mode: 'chat',
      attachments: [sampleImageAttachment],
      editingImage: null,
      historyMessages: [],
    }),
    { action: 'edit', source: 'attached' }
  );

  assert.deepEqual(
    detectChatImageIntent({
      text: 'البسني بدلة سوداء',
      mode: 'chat',
      attachments: [sampleImageAttachment],
      editingImage: null,
      historyMessages: [],
    }),
    { action: 'edit', source: 'attached' }
  );
});

test('detectChatImageIntent keeps vision Q&A on uploaded image in normal chat', () => {
  const visionQueries = [
    'ايه اللي في الصورة دي؟',
    'اوصفلي الصورة',
    'اشرح الصورة دي',
    'اقرأ النص اللي هنا',
    'ترجم المكتوب للعربي',
    'مين ده؟',
    'translate this text',
  ];

  for (const text of visionQueries) {
    assert.deepEqual(
      detectChatImageIntent({
        text,
        mode: 'chat',
        attachments: [sampleImageAttachment],
        editingImage: null,
        historyMessages: [],
      }),
      { action: 'chat' },
      `Expected vision Q&A query "${text}" to stay in chat`
    );
  }
});

test('detectChatImageIntent detects natural-language image generation ("اعمل صورة")', () => {
  assert.deepEqual(
    detectChatImageIntent({
      text: 'اعمل صورة قطة برتقالية على مكتب خشبي',
      mode: 'chat',
      attachments: [],
      editingImage: null,
      historyMessages: [],
    }),
    { action: 'generate' }
  );

  assert.deepEqual(
    detectChatImageIntent({
      text: 'كيف اعمل صورة بالذكاء الاصطناعي؟',
      mode: 'chat',
      attachments: [],
      editingImage: null,
      historyMessages: [],
    }),
    { action: 'chat' }
  );
});

test('detectChatImageIntent supports Egyptian follow-up edit expressions on latest image in conversation history', () => {
  const egyptianFollowUpPrompts = [
    'عدّل الصورة وخلي السما زرقاء',
    'ممكن تعدل لي الخلفية؟',
    'تقدر تشيل العربية اللي ورا؟',
    'غيرلي الخلفية لليل',
    'عدلهالي وخلي الإضاءة أدفى',
    'البسني بدلة رسمية',
    'خليني لابس جاكيت جلد',
  ];

  for (const text of egyptianFollowUpPrompts) {
    assert.deepEqual(
      detectChatImageIntent({
        text,
        mode: 'chat',
        attachments: [],
        editingImage: null,
        historyMessages: [sampleGeneratedMsg],
      }),
      { action: 'edit', source: 'history' },
      `Expected Egyptian follow-up "${text}" to trigger history image edit`
    );
  }

  // Without any prior image in history, those phrases stay in normal chat so AI can prompt to attach an image
  assert.deepEqual(
    detectChatImageIntent({
      text: 'غيرلي الخلفية',
      mode: 'chat',
      attachments: [],
      editingImage: null,
      historyMessages: [],
    }),
    { action: 'chat' }
  );

  assert.equal(findLatestImageInMessages([sampleGeneratedMsg])?.id, 'img-1');
});
