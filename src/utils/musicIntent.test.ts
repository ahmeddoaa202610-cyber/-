import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMusicCommand } from './musicIntent.ts';

test('parseMusicCommand detects Arabic song and mahragan play requests in Egyptian forms', () => {
  assert.deepEqual(parseMusicCommand('شغّل أغنية تملي معاك'), {
    type: 'play',
    query: 'تملي معاك',
  });
  assert.deepEqual(parseMusicCommand('شغل مهرجان إخواتي'), {
    type: 'play',
    query: 'مهرجان إخواتي',
  });
  assert.deepEqual(parseMusicCommand('سمّعني أغنية يا ليلي.'), {
    type: 'play',
    query: 'يا ليلي',
  });
  assert.deepEqual(parseMusicCommand('شغّل عمرو دياب'), {
    type: 'play',
    query: 'عمرو دياب',
  });

  // Egyptian generic / titleless / artist / vocative forms
  assert.deepEqual(parseMusicCommand('هات لي مهرجان'), {
    type: 'play',
    query: 'أحدث مهرجانات',
  });
  assert.deepEqual(parseMusicCommand('عايز مهرجان لعصام صاصا'), {
    type: 'play',
    query: 'مهرجان لعصام صاصا',
  });
  assert.deepEqual(parseMusicCommand('ابعتلي مهرجان حمو بيكا'), {
    type: 'play',
    query: 'مهرجان حمو بيكا',
  });
  assert.deepEqual(parseMusicCommand('ممكن تشغل لي أغنية'), {
    type: 'play',
    query: 'أحدث أغاني',
  });
  assert.deepEqual(parseMusicCommand('يا أحمد شغل عمرو دياب'), {
    type: 'play',
    query: 'عمرو دياب',
  });
  assert.deepEqual(parseMusicCommand('يا أحمد شغل مهرجان إخواتي'), {
    type: 'play',
    query: 'مهرجان إخواتي',
  });
  assert.deepEqual(parseMusicCommand('هات مهرجانات'), {
    type: 'play',
    query: 'أحدث مهرجانات',
  });
});

test('parseMusicCommand detects English play commands', () => {
  assert.deepEqual(parseMusicCommand('play song Shape of You'), {
    type: 'play',
    query: 'Shape of You',
  });
  assert.deepEqual(parseMusicCommand('play Tamally Maak'), {
    type: 'play',
    query: 'Tamally Maak',
  });
});

test('parseMusicCommand handles pause and next commands only appropriately', () => {
  assert.deepEqual(parseMusicCommand('وقف', { hasActiveTrack: true }), { type: 'pause' });
  assert.deepEqual(parseMusicCommand('اللي بعده', { hasActiveTrack: true }), { type: 'next' });
  assert.deepEqual(parseMusicCommand('اللي بعده؟', { hasActiveTrack: true }), { type: 'next' });
  assert.deepEqual(parseMusicCommand('stop', { hasActiveTrack: true }), { type: 'pause' });
  assert.deepEqual(parseMusicCommand('next', { hasActiveTrack: true }), { type: 'next' });

  // Without an active track, plain "وقف" is not hijacked, while explicit "وقف الأغنية" is
  assert.deepEqual(parseMusicCommand('وقف', { hasActiveTrack: false }), { type: 'none' });
  assert.deepEqual(parseMusicCommand('وقف الأغنية', { hasActiveTrack: false }), { type: 'pause' });
});

test('parseMusicCommand ignores non-music commands, informational lyrics queries, video requests, and image prompts', () => {
  assert.deepEqual(parseMusicCommand('اشرح لي كلمات المهرجان'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('هات لي كلمات مهرجان إخواتي'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('مين غنى أغنية تملي معاك؟'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('مهرجان إخواتي حقق نجاح كبير'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('عايز خطة مذاكرة'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('اعمل صورة مدينة مستقبلية'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('شغّل فيديو أهداف صلاح'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('هات فيديو طريقة عمل البيتزا'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('play video highlights'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('شغل دماغك معايا شوية'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('play chess with me'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('كيف حالك اليوم؟'), { type: 'none' });
});
