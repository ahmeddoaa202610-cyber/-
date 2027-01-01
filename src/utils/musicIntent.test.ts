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

  // Broad / mood / Egyptian colloquial requests (never ask for song name, search directly)
  assert.deepEqual(parseMusicCommand('هات مهرجان'), {
    type: 'play',
    query: 'مهرجان',
  });
  assert.deepEqual(parseMusicCommand('هات لي مهرجان'), {
    type: 'play',
    query: 'مهرجان',
  });
  assert.deepEqual(parseMusicCommand('شغل أي حاجة'), {
    type: 'play',
    query: 'أي حاجة',
  });
  assert.deepEqual(parseMusicCommand('شغلنا أي حاجة'), {
    type: 'play',
    query: 'أي حاجة',
  });
  assert.deepEqual(parseMusicCommand('أغنية حزينة'), {
    type: 'play',
    query: 'أغنية حزينة',
  });
  assert.deepEqual(parseMusicCommand('عايز أغنية حزينة'), {
    type: 'play',
    query: 'أغنية حزينة',
  });
  assert.deepEqual(parseMusicCommand('سمعني عصام صاصا'), {
    type: 'play',
    query: 'عصام صاصا',
  });
  assert.deepEqual(parseMusicCommand('شغلنا عمرو دياب'), {
    type: 'play',
    query: 'عمرو دياب',
  });
  assert.deepEqual(parseMusicCommand('عايز أسمع أي حاجة'), {
    type: 'play',
    query: 'أي حاجة',
  });
  assert.deepEqual(parseMusicCommand('هات لي حاجة تتسمع'), {
    type: 'play',
    query: 'حاجة تتسمع',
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
    query: 'أغنية',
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
    query: 'مهرجانات',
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
  assert.deepEqual(parseMusicCommand('play something sad'), {
    type: 'play',
    query: 'something sad',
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
  assert.deepEqual(parseMusicCommand('أغنية حزينة نزلت امبارح'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('عايز خطة مذاكرة'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('اعمل صورة مدينة مستقبلية'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('شغّل فيديو أهداف صلاح'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('هات فيديو طريقة عمل البيتزا'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('play video highlights'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('شغل دماغك معايا شوية'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('play chess with me'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('كيف حالك اليوم؟'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('أغنية تملي معاك بتاعت مين؟'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('موسيقى هادئة بتساعد على النوم؟'), { type: 'none' });
  assert.deepEqual(parseMusicCommand('هل أغاني أم كلثوم حلوة؟'), { type: 'none' });
});
