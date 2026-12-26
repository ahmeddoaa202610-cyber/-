import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMessageToConversation,
  createConversation,
  deleteConversation,
  deriveConversationTitle,
  filterConversations,
  getPersonalityPromptNote,
  isSafeUrl,
  renameConversation,
  stripMarkdownForSpeech,
  takeNextStreamSlice,
} from './chatLogic';
import { parseMarkdownBlocks, tokenizeInline } from './markdown';

test('deriveConversationTitle trims and caps long prompts', () => {
  assert.equal(deriveConversationTitle('  مرحباً   أحمد  '), 'مرحباً أحمد');
  const long = 'اكتب لي مقالاً طويلاً جداً عن تاريخ الذكاء الاصطناعي وتطوره عبر العقود الماضية';
  const title = deriveConversationTitle(long);
  assert.ok(title.endsWith('...'));
  assert.ok(title.length <= 45);
});

test('conversation CRUD: create, add message with auto-title, rename, search, delete', () => {
  const c1 = createConversation();
  const c2 = createConversation('رحلة إلى القاهرة');
  let list = [c1, c2];

  list = addMessageToConversation(
    list,
    c1.id,
    { id: 'm1', role: 'user', type: 'text', content: 'كيف أتعلم البرمجة بلغة بايثون؟', createdAt: Date.now() },
    true
  );

  const updatedC1 = list.find((c) => c.id === c1.id)!;
  assert.equal(updatedC1.title, 'كيف أتعلم البرمجة بلغة بايثون؟');
  assert.equal(updatedC1.messages.length, 1);

  list = renameConversation(list, c2.id, 'خطة سفر مصر');
  assert.equal(list.find((c) => c.id === c2.id)!.title, 'خطة سفر مصر');

  assert.equal(filterConversations(list, 'بايثون').length, 1);
  assert.equal(filterConversations(list, 'مصر').length, 1);
  assert.equal(filterConversations(list, 'كلمة غير موجودة').length, 0);

  list = deleteConversation(list, c1.id);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, c2.id);
});

test('stripMarkdownForSpeech removes code blocks and formatting symbols', () => {
  const input = '## عنوان\n**مرحباً** بكم في `التطبيق`.\n```js\nconsole.log(1);\n```\n- نقطة أولى';
  const cleaned = stripMarkdownForSpeech(input);
  assert.ok(!cleaned.includes('##'));
  assert.ok(!cleaned.includes('**'));
  assert.ok(!cleaned.includes('console.log'));
  assert.ok(cleaned.includes('مرحباً'));
  assert.ok(cleaned.includes('نقطة أولى'));
});

test('isSafeUrl allows only http, https, and mailto URLs', () => {
  assert.equal(isSafeUrl('https://example.com'), true);
  assert.equal(isSafeUrl('http://example.com/path'), true);
  assert.equal(isSafeUrl('mailto:test@example.com'), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('data:text/html,<script>alert(1)</script>'), false);
});

test('parseMarkdownBlocks parses headings, code blocks, lists, and tables', () => {
  const md = `# عنوان رئيسي

فقرة نصية مع **خط عريض** و \`كود\`.

| الاسم | الدور |
| --- | --- |
| أحمد | مطور |

- عنصر 1
- عنصر 2

\`\`\`python
print("Hello")
\`\`\``;

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'table');
  if (blocks[2].type === 'table') {
    assert.deepEqual(blocks[2].headers, ['الاسم', 'الدور']);
    assert.deepEqual(blocks[2].rows[0], ['أحمد', 'مطور']);
  }
  assert.equal(blocks[3].type, 'ul');
  assert.equal(blocks[4].type, 'code');
  if (blocks[4].type === 'code') {
    assert.equal(blocks[4].language, 'python');
    assert.equal(blocks[4].code, 'print("Hello")');
  }
});

test('tokenizeInline extracts bold, code, italic, and link tokens', () => {
  const tokens = tokenizeInline('نص **مهم** و `code` و [رابط](https://example.com) و *مائل*');
  assert.ok(tokens.some((t) => t.type === 'bold' && t.value === 'مهم'));
  assert.ok(tokens.some((t) => t.type === 'code' && t.value === 'code'));
  assert.ok(tokens.some((t) => t.type === 'link' && t.label === 'رابط'));
  assert.ok(tokens.some((t) => t.type === 'italic' && t.value === 'مائل'));
});

test('takeNextStreamSlice releases multi-line chunks one line at a time', () => {
  const first = takeNextStreamSlice('السطر الأول\nالسطر الثاني\nالسطر الثالث');
  assert.equal(first.slice, 'السطر الأول\n');
  assert.equal(first.rest, 'السطر الثاني\nالسطر الثالث');

  const second = takeNextStreamSlice(first.rest);
  assert.equal(second.slice, 'السطر الثاني\n');
  assert.equal(second.rest, 'السطر الثالث');

  const third = takeNextStreamSlice(second.rest);
  assert.equal(third.slice, 'السطر الثالث');
  assert.equal(third.rest, '');
});

test('getPersonalityPromptNote returns tailored instructions per personality', () => {
  assert.equal(getPersonalityPromptNote('friendly', 'ar'), '');
  assert.ok(getPersonalityPromptNote('formal', 'ar').includes('رسمي'));
  assert.ok(getPersonalityPromptNote('concise', 'en').includes('concise'));
  assert.ok(getPersonalityPromptNote('creative', 'ar').includes('إبداعي'));
});

