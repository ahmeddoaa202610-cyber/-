import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMusicContextForGemini,
  clampVolume,
  computeDuckVolume,
  DEFAULT_DUCK_VOLUME,
  formatPlayerStatusReply,
  mapToolCallToAlexaCommand,
  MUSIC_LIVE_TOOLS,
  MusicCommandDeduplicator,
  parseAlexaMusicCommand,
  resolveVolumeCommandBase,
} from './musicController.ts';

test('parseAlexaMusicCommand supports full Egyptian Arabic music command suite', () => {
  assert.deepEqual(parseAlexaMusicCommand('شغّل أغاني عمرو دياب'), {
    type: 'play',
    query: 'عمرو دياب',
  });
  assert.deepEqual(parseAlexaMusicCommand('شغّل أغنية تملي معاك'), {
    type: 'play',
    query: 'تملي معاك',
  });
  assert.deepEqual(parseAlexaMusicCommand('شغّل قائمة أغاني هادئة'), {
    type: 'playlist',
    playlistName: 'أغاني هادئة',
    query: 'أغاني هادئة',
  });
  assert.deepEqual(parseAlexaMusicCommand('شغّل أغاني طرب'), {
    type: 'playlist',
    playlistName: 'أغاني طرب',
    query: 'أغاني طرب',
  });
  assert.deepEqual(parseAlexaMusicCommand('عايز أغاني هادئة'), {
    type: 'playlist',
    playlistName: 'أغاني هادئة',
    query: 'أغاني هادئة',
  });
  assert.deepEqual(parseAlexaMusicCommand('شغلنا أغاني رومانسية'), {
    type: 'playlist',
    playlistName: 'أغاني رومانسية',
    query: 'أغاني رومانسية',
  });
  assert.deepEqual(parseAlexaMusicCommand('هات مهرجان'), {
    type: 'play',
    query: 'مهرجان',
  });
  assert.deepEqual(parseAlexaMusicCommand('شغل أي حاجة'), {
    type: 'play',
    query: 'أي حاجة',
  });
  assert.deepEqual(parseAlexaMusicCommand('أغنية حزينة'), {
    type: 'play',
    query: 'أغنية حزينة',
  });
  assert.deepEqual(parseAlexaMusicCommand('سمعني تامر حسني'), {
    type: 'play',
    query: 'تامر حسني',
  });

  // Pause (keeps mini bar open) vs Explicit Close vs Resume
  assert.deepEqual(parseAlexaMusicCommand('وقف', { hasActiveTrack: true }), {
    type: 'pause',
  });
  assert.deepEqual(parseAlexaMusicCommand('إيقاف مؤقت', { hasActiveTrack: true }), {
    type: 'pause',
  });
  assert.deepEqual(parseAlexaMusicCommand('اقفل الأغنية', { hasActiveTrack: true }), {
    type: 'stop',
  });
  assert.deepEqual(parseAlexaMusicCommand('وقف الأغنية', { hasActiveTrack: true }), {
    type: 'stop',
  });
  assert.deepEqual(parseAlexaMusicCommand('وقف الموسيقى', { hasActiveTrack: false }), {
    type: 'stop',
  });
  assert.deepEqual(parseAlexaMusicCommand('اقفل المشغل', { hasActiveTrack: true }), {
    type: 'stop',
  });
  // Bare "اقفل" / "اسكت" / "كفاية" must NOT silently close the music player
  assert.deepEqual(parseAlexaMusicCommand('اقفل', { hasActiveTrack: true }), {
    type: 'none',
  });
  assert.deepEqual(parseAlexaMusicCommand('كفاية', { hasActiveTrack: true }), {
    type: 'none',
  });
  assert.deepEqual(parseAlexaMusicCommand('اسكت', { hasActiveTrack: true }), {
    type: 'none',
  });
  assert.deepEqual(parseAlexaMusicCommand('كمّل', { hasActiveTrack: true, isPlaying: false }), {
    type: 'resume',
  });
  assert.deepEqual(parseAlexaMusicCommand('كمّل تشغيل', { hasActiveTrack: true }), {
    type: 'resume',
  });
  assert.deepEqual(parseAlexaMusicCommand('شغّل تاني', { hasActiveTrack: true }), {
    type: 'resume',
  });
  assert.deepEqual(parseAlexaMusicCommand('كمّل', { hasActiveTrack: false, hasLastPlayed: true }), {
    type: 'resume',
  });
  assert.deepEqual(parseAlexaMusicCommand('كمّل', { hasActiveTrack: false, hasLastPlayed: false }), {
    type: 'none',
  });

  // Next & Previous (including Egyptian forms & "أحمد اسمعني" wake prefix)
  assert.deepEqual(parseAlexaMusicCommand('التالي', { hasActiveTrack: true }), {
    type: 'next',
  });
  assert.deepEqual(parseAlexaMusicCommand('اللي بعدها', { hasActiveTrack: true }), {
    type: 'next',
  });
  assert.deepEqual(parseAlexaMusicCommand('شغّل الأغنية اللي بعدها', { hasActiveTrack: true }), {
    type: 'next',
  });
  assert.deepEqual(parseAlexaMusicCommand('ارجع للأغنية السابقة', { hasActiveTrack: true }), {
    type: 'previous',
  });
  assert.deepEqual(parseAlexaMusicCommand('اللي قبلها', { hasActiveTrack: true }), {
    type: 'previous',
  });
  assert.deepEqual(parseAlexaMusicCommand('أحمد اسمعني وقف', { hasActiveTrack: true }), {
    type: 'pause',
  });

  // Volume (short Egyptian forms & standard forms)
  assert.deepEqual(parseAlexaMusicCommand('وطي'), {
    type: 'volume_down',
    delta: 25,
  });
  assert.deepEqual(parseAlexaMusicCommand('وطي الصوت'), {
    type: 'volume_down',
    delta: 25,
  });
  assert.deepEqual(parseAlexaMusicCommand('علّي'), {
    type: 'volume_up',
    delta: 25,
  });
  assert.deepEqual(parseAlexaMusicCommand('علي الصوت'), {
    type: 'volume_up',
    delta: 25,
  });
  assert.deepEqual(parseAlexaMusicCommand('خلي الصوت متوسط'), {
    type: 'set_volume',
    volume: 50,
    muted: false,
  });
  assert.deepEqual(parseAlexaMusicCommand('اكتم الصوت'), {
    type: 'set_volume',
    volume: 0,
    muted: true,
  });
  assert.deepEqual(parseAlexaMusicCommand('خلي الصوت على 80%'), {
    type: 'set_volume',
    volume: 80,
    muted: false,
  });

  // Status
  assert.deepEqual(parseAlexaMusicCommand('إيه اللي شغال دلوقتي؟'), {
    type: 'status',
  });
  assert.deepEqual(parseAlexaMusicCommand('اسم الأغنية إيه؟'), {
    type: 'status',
  });
});

test('parseAlexaMusicCommand ignores normal questions, video requests, and lyrics inquiries', () => {
  assert.deepEqual(parseAlexaMusicCommand('اشرح لي كلمات أغنية تملي معاك'), { type: 'none' });
  assert.deepEqual(parseAlexaMusicCommand('شغّل فيديو أهداف صلاح'), { type: 'none' });
  assert.deepEqual(parseAlexaMusicCommand('اعمل صورة نيل في الغروب'), { type: 'none' });
  assert.deepEqual(parseAlexaMusicCommand('كيف حالك يا أحمد؟'), { type: 'none' });
});

test('MusicCommandDeduplicator prevents rapid duplicate triggers inside window', () => {
  const dedup = new MusicCommandDeduplicator(1200);
  const pauseCmd = { type: 'pause' } as const;
  assert.equal(dedup.shouldSkip(pauseCmd, 1000), false);
  assert.equal(dedup.shouldSkip(pauseCmd, 1500), true);
  assert.equal(dedup.shouldSkip({ type: 'next' }, 1600), false);
  assert.equal(dedup.shouldSkip({ type: 'next' }, 3000), false);
});

test('MUSIC_LIVE_TOOLS and mapToolCallToAlexaCommand map all 9 Gemini Live music tools accurately', () => {
  const names = MUSIC_LIVE_TOOLS[0].functionDeclarations.map((d) => d.name);
  assert.deepEqual(names, [
    'play_music',
    'play_playlist',
    'pause_music',
    'resume_music',
    'stop_music',
    'next_song',
    'previous_song',
    'set_volume',
    'get_player_status',
  ]);
  const playMusicTool = MUSIC_LIVE_TOOLS[0].functionDeclarations.find((d) => d.name === 'play_music');
  assert.ok(playMusicTool);
  assert.match(playMusicTool.description, /NEVER ask/i);
  assert.match(playMusicTool.description, /هات مهرجان/);
  assert.match(playMusicTool.description, /شغل أي حاجة/);
  assert.match(playMusicTool.description, /أغنية حزينة/);

  assert.deepEqual(mapToolCallToAlexaCommand('play_music', { query: 'Tamally Maak' }), {
    type: 'play',
    query: 'Tamally Maak',
  });
  assert.deepEqual(mapToolCallToAlexaCommand('play_playlist', { mood_or_name: 'هادئة' }), {
    type: 'playlist',
    playlistName: 'هادئة',
    query: 'هادئة',
  });
  assert.deepEqual(mapToolCallToAlexaCommand('set_volume', { action: 'medium' }), {
    type: 'set_volume',
    volume: 50,
    muted: false,
  });
  assert.deepEqual(mapToolCallToAlexaCommand('set_volume', { action: 'down' }), {
    type: 'volume_down',
    delta: 25,
  });
  assert.deepEqual(mapToolCallToAlexaCommand('previous_song', {}), { type: 'previous' });
  assert.deepEqual(mapToolCallToAlexaCommand('stop_music', {}), { type: 'stop' });
  assert.deepEqual(mapToolCallToAlexaCommand('get_player_status', {}), { type: 'status' });
  assert.equal(clampVolume(150), 100);
  assert.equal(clampVolume(-10), 0);
});

test('formatPlayerStatusReply and buildMusicContextForGemini accurately reflect live player state', () => {
  const activeState = {
    tracks: [
      {
        id: 'itunes:1',
        title: 'Tamly Maak',
        artist: 'Amr Diab',
        audioUrl: 'https://example.com/audio.m4a',
        source: 'itunes' as const,
      },
    ],
    currentIndex: 0,
    currentTrack: {
      id: 'itunes:1',
      title: 'Tamly Maak',
      artist: 'Amr Diab',
      audioUrl: 'https://example.com/audio.m4a',
      source: 'itunes' as const,
    },
    desiredPlayback: 'play' as const,
    isPlaying: true,
    isLoading: false,
    currentTimeSec: 12,
    durationSec: 30,
    volume: 75,
    isMuted: false,
  };

  const statusAr = formatPlayerStatusReply(activeState, 'ar');
  assert.ok(statusAr.includes('Tamly Maak'));
  assert.ok(statusAr.includes('Amr Diab'));
  assert.ok(statusAr.includes('75%'));

  const ctx = buildMusicContextForGemini(activeState, 'ar');
  assert.ok(ctx.includes('Tamly Maak'));
  assert.ok(ctx.includes('playing'));

  const emptyReply = formatPlayerStatusReply(
    { ...activeState, tracks: [], currentTrack: null, isPlaying: false },
    'ar'
  );
  assert.ok(emptyReply.includes('مفيش'));
});

test('ducking helpers lower playing music volume and preserve pre-duck base volume for commands', () => {
  assert.deepEqual(computeDuckVolume(80, false), {
    nextVolume: DEFAULT_DUCK_VOLUME,
    savedPreDuckVolume: 80,
  });
  assert.equal(computeDuckVolume(15, false), null);
  assert.equal(computeDuckVolume(80, true), null);

  assert.equal(resolveVolumeCommandBase(20, 80), 80);
  assert.equal(resolveVolumeCommandBase(65, null), 65);
  assert.equal(resolveVolumeCommandBase(20, 120), 100);
});
