import assert from 'node:assert/strict';
import test from 'node:test';
import { parseVideoCommand } from './videoIntent.ts';

test('parseVideoCommand parses Arabic video requests cleanly', () => {
  assert.deepEqual(parseVideoCommand('هات فيديو أهداف محمد صلاح'), {
    type: 'search',
    query: 'أهداف محمد صلاح',
  });
  assert.deepEqual(parseVideoCommand('شغّل فيديو طريقة عمل الكنافة'), {
    type: 'search',
    query: 'طريقة عمل الكنافة',
  });
  assert.deepEqual(parseVideoCommand('ممكن هاتلي فيديوهات عن الفضاء؟'), {
    type: 'search',
    query: 'الفضاء',
  });
});

test('parseVideoCommand parses English video requests cleanly', () => {
  assert.deepEqual(parseVideoCommand('play video Python crash course'), {
    type: 'search',
    query: 'Python crash course',
  });
  assert.deepEqual(parseVideoCommand('find a video about Egyptian pyramids'), {
    type: 'search',
    query: 'Egyptian pyramids',
  });
});

test('parseVideoCommand does not steal song requests, image prompts, or normal chat', () => {
  assert.deepEqual(parseVideoCommand('شغّل أغنية تملي معاك'), { type: 'none' });
  assert.deepEqual(parseVideoCommand('شغل مهرجان إخواتي'), { type: 'none' });
  assert.deepEqual(parseVideoCommand('اعمل صورة مدينة جميلة'), { type: 'none' });
  assert.deepEqual(parseVideoCommand('اشرح لي الفيزياء'), { type: 'none' });
});
