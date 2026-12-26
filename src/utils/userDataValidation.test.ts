import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLUEPRINT_LIMITS,
  buildChatMessageWriteData,
  buildConversationWriteData,
  buildUserMemoryWriteData,
  buildUserProfileWriteData,
  isValidFirestoreId,
  sanitizeFirestoreId,
  translateFirebaseAuthError,
} from './userDataValidation.ts';
import { DEFAULT_SETTINGS } from './chatLogic.ts';

test('isValidFirestoreId accepts valid IDs and rejects poisoned IDs', () => {
  assert.equal(isValidFirestoreId('user_123-ABC'), true);
  assert.equal(isValidFirestoreId(''), false);
  assert.equal(isValidFirestoreId('bad id with spaces'), false);
  assert.equal(isValidFirestoreId('bad/slash'), false);
  assert.equal(isValidFirestoreId('a'.repeat(129)), false);
  assert.equal(sanitizeFirestoreId('bad id/with spaces'), 'bad_id_with_spaces');
});

test('buildUserProfileWriteData enforces schema keys, bounds, and enums', () => {
  const payload = buildUserProfileWriteData(
    'uid_abc_1',
    {
      ...DEFAULT_SETTINGS,
      displayName: 'أحمد '.repeat(30),
      email: `${'a'.repeat(180)}@example.com`,
      speechRate: 4.5,
      customInstruction: 'x'.repeat(2500),
    },
    'fallback@example.com',
    'Fallback'
  );

  assert.equal(payload.uid, 'uid_abc_1');
  assert.ok(payload.displayName.length <= BLUEPRINT_LIMITS.displayNameMax);
  assert.ok(payload.email.length <= BLUEPRINT_LIMITS.emailMax);
  assert.equal(payload.speechRate, BLUEPRINT_LIMITS.speechRateMax);
  assert.ok(payload.customInstruction.length <= BLUEPRINT_LIMITS.customInstructionMax);
});

test('buildUserMemoryWriteData caps preferences at 12 items and clamps strings', () => {
  const prefs = Array.from({ length: 20 }, (_, i) => `Preference ${i} ${'z'.repeat(150)}`);
  const payload = buildUserMemoryWriteData('uid_1', {
    userName: 'مستخدم '.repeat(30),
    lastTopic: 'موضوع '.repeat(50),
    lastSummary: 'ملخص '.repeat(120),
    preferences: prefs,
    updatedAt: 1000,
  });

  assert.equal(payload.ownerId, 'uid_1');
  assert.equal(payload.preferences.length, BLUEPRINT_LIMITS.memoryPreferencesMaxCount);
  assert.ok(payload.preferences.every((p) => p.length <= BLUEPRINT_LIMITS.memoryPreferenceItemMax));
  assert.ok(payload.userName.length <= BLUEPRINT_LIMITS.memoryUserNameMax);
  assert.ok(payload.lastTopic.length <= BLUEPRINT_LIMITS.memoryLastTopicMax);
  assert.ok(payload.lastSummary.length <= BLUEPRINT_LIMITS.memoryLastSummaryMax);
});

test('buildConversationWriteData and buildChatMessageWriteData drop oversized image blobs and clamp content', () => {
  const convPayload = buildConversationWriteData('uid_1', {
    id: 'conv/123',
    title: 'عنوان '.repeat(40),
    createdAt: 100,
    updatedAt: 200,
    messages: [],
  });
  assert.equal(isValidFirestoreId(convPayload.id), true);
  assert.ok(convPayload.title.length <= BLUEPRINT_LIMITS.conversationTitleMax);

  const msgPayload = buildChatMessageWriteData('uid_1', convPayload.id, {
    id: 'msg-1',
    role: 'assistant',
    type: 'image',
    content: 'a'.repeat(45000),
    createdAt: 200,
    imageUrl: `data:image/png;base64,${'A'.repeat(550000)}`,
    feedback: 'like',
    attachments: Array.from({ length: 14 }, (_, i) => ({
      id: `${i}`,
      name: `file_${i}.pdf`,
      mimeType: 'application/pdf',
      size: 100,
      data: '',
      kind: 'document' as const,
    })),
  });

  assert.ok(msgPayload.content.length <= BLUEPRINT_LIMITS.messageContentMax);
  assert.equal(msgPayload.imageUrl, '');
  assert.equal(msgPayload.attachmentNames.length, BLUEPRINT_LIMITS.attachmentNamesMaxCount);
  assert.equal(msgPayload.feedback, 'like');
});

test('translateFirebaseAuthError maps common Firebase error codes to helpful Arabic messages', () => {
  assert.match(
    translateFirebaseAuthError({ code: 'auth/invalid-credential' }, 'ar'),
    /البريد الإلكتروني أو كلمة المرور غير صحيحة/
  );
  assert.match(
    translateFirebaseAuthError({ code: 'auth/email-already-in-use' }, 'ar'),
    /مسجّل بالفعل/
  );
  assert.match(
    translateFirebaseAuthError({ code: 'auth/operation-not-allowed' }, 'ar'),
    /Email\/Password/
  );
});
