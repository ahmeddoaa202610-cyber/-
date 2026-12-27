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
});

test('detectChatImageIntent keeps vision Q&A on uploaded image in normal chat', () => {
  assert.deepEqual(
    detectChatImageIntent({
      text: 'ايه اللي في الصورة دي؟',
      mode: 'chat',
      attachments: [sampleImageAttachment],
      editingImage: null,
      historyMessages: [],
    }),
    { action: 'chat' }
  );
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

test('detectChatImageIntent supports follow-up edit on latest image in conversation history', () => {
  assert.deepEqual(
    detectChatImageIntent({
      text: 'عدّل الصورة وخلي السما زرقاء',
      mode: 'chat',
      attachments: [],
      editingImage: null,
      historyMessages: [sampleGeneratedMsg],
    }),
    { action: 'edit', source: 'history' }
  );
  assert.equal(findLatestImageInMessages([sampleGeneratedMsg])?.id, 'img-1');
});
