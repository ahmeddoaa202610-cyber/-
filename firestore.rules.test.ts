import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
);

test('firestore.rules enforces rules_version 2 and global default-deny safety net', () => {
  assert.match(rulesContent, /rules_version\s*=\s*'2'/);
  assert.match(rulesContent, /match \/\{document=\*\*\}[\s\S]*allow read, write: if false;/);
});

test('firestore.rules blocks listing /users and isolates user profile reads/writes to owner', () => {
  assert.match(rulesContent, /match \/users\/\{userId\}[\s\S]*allow list: if false;/);
  assert.match(rulesContent, /function isOwner\(userId\)[\s\S]*request\.auth\.uid == userId/);
  assert.match(rulesContent, /allow get: if isOwner\(userId\) && isValidId\(userId\);/);
});

test('firestore.rules covers every collection declared in firebase-blueprint.json', () => {
  const paths = Object.keys(blueprint.firestore);
  assert.ok(paths.includes('/users/{userId}'));
  assert.ok(paths.includes('/users/{userId}/memory/{memoryId}'));
  assert.ok(paths.includes('/users/{userId}/conversations/{conversationId}'));
  assert.ok(paths.includes('/users/{userId}/conversations/{conversationId}/messages/{messageId}'));

  assert.match(rulesContent, /match \/memory\/\{memoryId\}/);
  assert.match(rulesContent, /match \/conversations\/\{conversationId\}/);
  assert.match(rulesContent, /match \/messages\/\{messageId\}/);
  assert.equal((rulesContent.match(/resource == null \|\| existing\(\)\.ownerId == request\.auth\.uid/g) || []).length, 3);
});

test('firestore.rules guards Dirty Dozen attack vectors (ID poisoning, shadow keys, immutability, timestamps, query enforcement)', () => {
  // 1 & 2: Cross-user isolation & /users list block
  assert.match(rulesContent, /allow list: if isOwner\(userId\)\s*&& existing\(\)\.ownerId == request\.auth\.uid;/);
  // 3: Request authentication required
  assert.match(rulesContent, /function isSignedIn\(\)[\s\S]*request\.auth != null/);
  // 4: Strict keys on create and affectedKeys on update
  assert.match(rulesContent, /data\.keys\(\)\.hasAll\(/);
  assert.match(rulesContent, /data\.keys\(\)\.hasOnly\(/);
  assert.match(rulesContent, /affectedKeys\(\)\.hasOnly\(/);
  // 5 & 6: Immutable uid/ownerId and createdAt
  assert.match(rulesContent, /incoming\(\)\.uid == existing\(\)\.uid/);
  assert.match(rulesContent, /incoming\(\)\.ownerId == existing\(\)\.ownerId/);
  assert.match(rulesContent, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  // 7: Server timestamp checks
  assert.match(rulesContent, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesContent, /incoming\(\)\.updatedAt == request\.time/);
  // 8 & 9 & 10: Value bounds, ID regex, bounded arrays
  assert.match(rulesContent, /isValidId\(id\)[\s\S]*\^\[a-zA-Z0-9_\\\\-\]\+\$/);
  assert.match(rulesContent, /prefs\.size\(\) <= 12/);
  assert.match(rulesContent, /names\.size\(\) <= 10/);
  // 12: Master Gate parent check on messages create
  assert.match(rulesContent, /getAfter\(\/databases\/\$\(database\)\/documents\/users\/\$\(userId\)\/conversations\/\$\(conversationId\)\)\.data\.ownerId == request\.auth\.uid/);
});
