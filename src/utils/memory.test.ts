import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EMPTY_MEMORY,
  buildMemoryPromptBlock,
  buildWelcomeBackSubtitle,
  containsSensitiveInfo,
  deriveTopicFromMessage,
  extractNameFromText,
  extractPreferencesFromText,
  sanitizeMemoryForServer,
  updateMemoryFromUserTurn,
} from './memory.ts';

test('extractNameFromText extracts and corrects Arabic and English names', () => {
  assert.equal(extractNameFromText('اسمي جنى'), 'جنى');
  assert.equal(extractNameFromText('أنا اسمي أحمد'), 'أحمد');
  assert.equal(extractNameFromText('صحح اسمي لـ يوسف'), 'يوسف');
  assert.equal(extractNameFromText('My name is Jana'), 'Jana');
  assert.equal(extractNameFromText('call me Omar'), 'Omar');
});

test('containsSensitiveInfo blocks passwords, keys, OTPs, and card numbers', () => {
  assert.equal(containsSensitiveInfo('كلمة السر بتاعتي 123456'), true);
  assert.equal(containsSensitiveInfo('my password is secret'), true);
  assert.equal(containsSensitiveInfo('4111111111111111'), true);
  assert.equal(containsSensitiveInfo('بحب شرب القهوة السادة الصبح'), false);
});

test('updateMemoryFromUserTurn persists name, updates corrected name, saves preferences, skips sensitive data, and records topic', () => {
  let mem = updateMemoryFromUserTurn(EMPTY_MEMORY, 'اسمي جنى وبحب البرمجة وتصميم الواجهات', 1000);
  assert.equal(mem.userName, 'جنى');
  assert.ok(mem.preferences.some((p) => p.includes('البرمجة')));
  assert.ok(mem.lastTopic && mem.lastTopic.includes('البرمجة'));

  // Ignore sensitive info
  mem = updateMemoryFromUserTurn(mem, 'الباسورد بتاعي هو 987654321', 2000);
  assert.equal(mem.preferences.some((p) => p.includes('987654321')), false);

  // Correct name
  mem = updateMemoryFromUserTurn(mem, 'صحح اسمي إلى سارة', 3000);
  assert.equal(mem.userName, 'سارة');
});

test('deriveTopicFromMessage skips greetings and identity meta questions', () => {
  assert.equal(deriveTopicFromMessage('أهلاً'), null);
  assert.equal(deriveTopicFromMessage('السلام عليكم'), null);
  assert.equal(deriveTopicFromMessage('مين اللي عملك؟'), null);
  assert.equal(deriveTopicFromMessage('اسمي جنى'), null);
  assert.equal(
    deriveTopicFromMessage('اشرح لي نظرية النسبية بشكل مبسط'),
    'اشرح لي نظرية النسبية بشكل مبسط'
  );
});

test('buildWelcomeBackSubtitle and buildMemoryPromptBlock reference saved name and last topic', () => {
  const mem = {
    userName: 'جنى',
    lastTopic: 'تعلم لغة Python للمبتدئين',
    lastSummary: 'عايزة أبدأ أتعلم لغة Python للمبتدئين',
    preferences: ['يفضّل الشرح المبسط بأمثلة'],
    updatedAt: 5000,
  };
  const welcome = buildWelcomeBackSubtitle(mem, 'ar');
  assert.ok(welcome?.includes('جنى'));
  assert.ok(welcome?.includes('Python'));

  const promptBlock = buildMemoryPromptBlock(mem, 'ar');
  assert.ok(promptBlock.includes('جنى'));
  assert.ok(promptBlock.includes('Python'));
  assert.ok(promptBlock.includes('الشرح المبسط'));

  assert.equal(sanitizeMemoryForServer({ ...mem, userName: 'password123' })?.userName, null);
});
