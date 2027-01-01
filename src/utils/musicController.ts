import type { Language, MusicTrack } from '../types';
import { parseMusicCommand } from './musicIntent';

export type AlexaMusicCommand =
  | { type: 'play'; query: string }
  | { type: 'playlist'; playlistName: string; query: string }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'stop' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'volume_up'; delta: number }
  | { type: 'volume_down'; delta: number }
  | { type: 'set_volume'; volume: number; muted?: boolean }
  | { type: 'status' }
  | { type: 'none' };

export interface MusicPlayerSnapshot {
  tracks: MusicTrack[];
  currentIndex: number;
  currentTrack: MusicTrack | null;
  desiredPlayback: 'play' | 'pause';
  isPlaying: boolean;
  isLoading: boolean;
  currentTimeSec: number;
  durationSec: number;
  volume: number; // 0..100
  isMuted: boolean;
  playlistTitle?: string;
  error?: string | null;
  hasSavedHistory?: boolean;
}

export interface ParseAlexaMusicOptions {
  hasActiveTrack?: boolean;
  isPlaying?: boolean;
  hasLastPlayed?: boolean;
}

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;

export function normalizeArabicCommandText(text: string): string {
  return text
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[.,،!؟?;:"'()\[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const LEADING_FILLERS_RE =
  /^(?:(?:من\s+فضلك|لو\s+سمحت|بعد\s+اذنك|ممكن|تقدر|ينفع|عايزك|عاوزك)\s+)*(?:(?:يا\s+)?(?:احمد(?:\s+ابو\s+النيل)?|ابو\s+النيل|صاحبي|باشا|كابتن|معلم|برنس)(?:\s+اسمعني|\s+اسمع)?\s+)*(?:(?:من\s+فضلك|لو\s+سمحت|بعد\s+اذنك|ممكن|تقدر|ينفع|عايزك|عاوزك)\s+)*/;

const INFO_GUARD_RE =
  /(?:^|\s)(?:اشرح|شرح|وضح|توضيح|فسر|تفسير|حلل|تحليل|ترجم|ترجمه|كلمات|معني|تاريخ|معلومات|قصه|احكي|اذكر|مين\s+(?:اللي\s+)?غني|من\s+(?:اللي\s+)?غني|امتي\s+نزل|ليه|لماذا|ازاي|كيف|lyrics|explain|meaning|translate|who\s+sang)(?=$|\s)/i;

const NON_MUSIC_TARGET_RE =
  /(?:الفيديو|فيديو|مقطع\s+فيديو|كليب\s+فيديو|دماغك|عقلك|فكر\s+بعمق|الكاميرا|الصوره|صوره|التطبيق|البرنامج|الكود|السيرفر|الميكروفون|المايك\b|الاستماع\b)/;

// Explicit Stop/Close (closes mini player completely ONLY on explicit song/player close phrases)
const STOP_CLOSE_ACTIVE_RE =
  /^(?:(?:وقف|اوقف|اقفل|اسكت|انهي|ستوب)\s+(?:الاغنيه|الاغاني|الموسيقي|المزيكا|المهرجان|المشغل|التشغيل|الصوت\s+الموسيقي|ده|دي)|اقفلها|اقفل\s+كل\s+حاجه|كفايه\s+(?:اغاني|موسيقي|مزيكا)|stop\s+(?:playing|music|the\s+music|song|the\s+song|track|the\s+track)|close\s+(?:the\s+)?(?:music|player|song)|turn\s+off\s+(?:the\s+)?music|shut\s+off\s+(?:the\s+)?music)$/;

// Pause (temporary pause — keeps mini bar open so user can resume with "كمّل")
const PAUSE_EXPLICIT_RE =
  /^(?:ايقاف\s+(?:مؤقت|الاغنيه|الموسيقي|التشغيل)|وقف\s+(?:مؤقت|موقتا)|هات\s+ستوب|pause(?:\s+(?:the\s+)?(?:music|song|track|playback|it))?)$/;

const PAUSE_SHORT_ACTIVE_RE =
  /^(?:وقف|اقف|قف|اوقف|وقفها|وقف\s+شويه|وقف\s+ثانيه|ايقاف|ستوب|pause)$/;

// Resume / Replay
const RESUME_EXPLICIT_RE =
  /^(?:كمل\s+(?:تشغيل|الاغنيه|الموسيقي|المزيكا|المهرجان)|استكمل\s+(?:التشغيل|الاغنيه|الموسيقي)|ستانف\s+(?:التشغيل|الاغنيه)|استئناف\s+(?:التشغيل|الاغنيه)|رجع\s+(?:الاغنيه|التشغيل)|شغل\s+تاني|شغلها\s+تاني|شغل\s+الاغنيه\s+تاني|اعمل\s+استئناف|resume\s+(?:the\s+)?(?:music|song|track|playback)|continue\s+(?:playing|music|song)|unpause|play\s+again)$/;

const RESUME_SHORT_ACTIVE_RE = /^(?:كمل|شغل|ابدا|play|resume|continue)$/;

// Next track
const NEXT_EXPLICIT_RE =
  /^(?:(?:شغل|هات|حط|جيب)\s+(?:الاغنيه\s+)?(?:اللي\s+بعدها|اللي\s+بعده|التاليه|التالي)|الاغنيه\s+اللي\s+بعدها|المهرجان\s+اللي\s+بعده|تخطي\s+(?:الاغنيه|المقطع)?|next\s+(?:song|track|one)|skip(?:\s+(?:song|track|this))?)$/;

const NEXT_SHORT_ACTIVE_RE =
  /^(?:اللي\s+بعد(?:ها|ه)?|الي\s+بعد(?:ها|ه)?|التالي(?:ه)?|بعدها|غيرها|هات\s+غيرها|تخطي|عديها|اقلب|next|skip)$/;

// Previous track
const PREVIOUS_EXPLICIT_RE =
  /^(?:(?:ارجع|رجعني|شغل|هات|جيب)\s+(?:للاغنيه\s+|الاغنيه\s+|ل)?(?:السابقه|اللي\s+قبلها|اللي\s+قبله|القديمه)|الاغنيه\s+السابقه|الاغنيه\s+اللي\s+قبلها|ارجع\s+ورا|previous\s+(?:song|track|one)|prev\s+(?:song|track)|go\s+back(?:\s+a\s+song)?|back\s+song)$/;

const PREVIOUS_SHORT_ACTIVE_RE =
  /^(?:اللي\s+قبل(?:ها|ه)?|الي\s+قبل(?:ها|ه)?|السابق(?:ه)?|قبلها|ارجع|رجعني|previous|prev)$/;

// Status query ("إيه اللي شغال دلوقتي", "اسم الأغنية إيه")
const STATUS_QUERY_RE =
  /^(?:ايه\s+(?:اللي\s+)?شغال(?:\s+دلوقتي|\s+حالا)?|اسم\s+الاغنيه\s*(?:ايه|اي|ايه\s+دي)?|ايه\s+(?:اسم\s+)?الاغنيه\s*(?:دي|اللي\s+شغاله)?|مين\s+بيغني\s+دلوقتي|احنا\s+بنسمع\s+ايه|what(?:\s+is|'s)\s+playing(?:\s+now)?|what\s+song\s+is\s+this|current\s+(?:song|track))$/;

// Volume controls
const VOLUME_MUTE_RE =
  /^(?:اكتم\s+(?:الصوت|الاغنيه|الموسيقي)|كتم\s+الصوت|صمت\s+الموسيقي|اعمل\s+ميوت|ميوت|mute(?:\s+(?:music|audio|sound|player))?)$/;

const VOLUME_UNMUTE_RE =
  /^(?:رجع\s+الصوت|افتح\s+الصوت|فك\s+الكتم|الغي\s+الكتم|شغل\s+الصوت|unmute(?:\s+(?:music|audio|sound|player))?)$/;

const VOLUME_DOWN_RE =
  /^(?:وطي(?:ها)?(?:\s+(?:الصوت|الموسيقي|المزيكا|الاغنيه))?(?:\s+شويه)?|هدي\s+(?:الصوت|الموسيقي|المزيكا|الاغنيه)(?:\s+شويه)?|قلل\s*(?:الصوت|الموسيقي|المزيكا)|اخفض\s*(?:الصوت|الموسيقي)|نزل\s+الصوت|صوت\s+اقل|volume\s+down|turn\s+(?:the\s+)?(?:volume|music|it)\s+down|lower\s+(?:the\s+)?volume|quieter|softer)$/;

const VOLUME_UP_RE =
  /^(?:علي(?:ها)?(?:\s+(?:الصوت|الموسيقي|المزيكا|الاغنيه))?(?:\s+شويه)?|ارفع\s+(?:الصوت|الموسيقي|المزيكا|الاغنيه)(?:\s+شويه)?|زود\s*(?:الصوت|الموسيقي|المزيكا)|كبر\s+الصوت|اعلي\s+شويه|volume\s+up|turn\s+(?:the\s+)?(?:volume|music|it)\s+up|raise\s+(?:the\s+)?volume|louder)$/;

const VOLUME_MEDIUM_RE =
  /^(?:خلي\s+الصوت\s+(?:متوسط|وسط|عادي|نص)|اجعل\s+الصوت\s+متوسط|الصوت\s+(?:متوسط|وسط)|صوت\s+متوسط|medium\s+volume|set\s+volume\s+(?:to\s+)?medium)$/;

const VOLUME_LOW_RE =
  /^(?:خلي\s+الصوت\s+(?:واطي|هادي|خفيف|منخفض)|صوت\s+واطي|low\s+volume)$/;

const VOLUME_HIGH_RE =
  /^(?:خلي\s+الصوت\s+(?:عالي|اعلي\s+حاجه|اخر\s+حاجه|مرتفع|فول)|اعلي\s+صوت|max\s+volume|full\s+volume)$/;

const VOLUME_NUMERIC_RE =
  /^(?:خلي|حط|اضبط|اجعل|set)?\s*(?:ال)?صوت\s*(?:علي|الي|ل)?\s*(\d{1,3})\s*%?$|^(?:set\s+)?volume\s*(?:to\s+)?(\d{1,3})\s*%?$/;

// Playlist / Mood requests
const PLAYLIST_REQUEST_RE =
  /^(?:(?:عايز|عاوز|نفسي|محتاج|حابب)\s+(?:اسمع\s+|تسمعني\s+)?)?(?:(?:شغل|شغلي|شغللي|شغلنا|تشغل|تشغلنا|هات|هاتلي|هاتلنا|سمعني|تسمعني|سمعنا|ابدا|افتح|حط|اسمع|عايز|عاوز)\s+(?:لي\s+|ليا\s+|لنا\s+)?(?:قائمه|بلاي\s*ليست|بلايليست|ميكس|كولكشن|مجموعه)\s+(?:اغاني\s+|موسيقي\s+|مهرجانات\s+)?(.+)|(?:شغل|شغلي|شغللي|شغلنا|تشغل|تشغلنا|هات|هاتلي|هاتلنا|سمعني|تسمعني|سمعنا|اسمع|عايز|عاوز)\s+(?:لي\s+|ليا\s+|لنا\s+)?اغاني\s+(هادئه|هاديه|هادي|رايقه|رومانسيه|رومانسي|طرب|كلاسيك|حزينه|سعيده|حماسيه|رياضه|مذاكره|تركيز|شغل|قديمه|جديده)|(?:play|start)\s+(?:a\s+|the\s+)?(.+?)\s*(?:playlist|mix)|(?:play|start)\s+(?:playlist|mix)\s+(.+))$/i;

export const DEFAULT_DUCK_VOLUME = 20;

export function clampVolume(vol: number): number {
  if (!Number.isFinite(vol)) return 100;
  return Math.max(0, Math.min(100, Math.round(vol)));
}

export function resolveVolumeCommandBase(
  currentVolume: number,
  preDuckVolume: number | null | undefined
): number {
  if (typeof preDuckVolume === 'number' && Number.isFinite(preDuckVolume)) {
    return clampVolume(preDuckVolume);
  }
  return clampVolume(currentVolume);
}

export function computeDuckVolume(
  currentVolume: number,
  isMuted: boolean,
  duckLevel = DEFAULT_DUCK_VOLUME
): { nextVolume: number; savedPreDuckVolume: number } | null {
  if (isMuted) return null;
  const clamped = clampVolume(currentVolume);
  if (clamped <= duckLevel) return null;
  return {
    nextVolume: duckLevel,
    savedPreDuckVolume: clamped,
  };
}

export function normalizeCommandForDedup(cmd: AlexaMusicCommand): string {
  switch (cmd.type) {
    case 'play':
      return `play:${normalizeArabicCommandText(cmd.query)}`;
    case 'playlist':
      return `playlist:${normalizeArabicCommandText(cmd.query)}`;
    case 'set_volume':
      return `set_volume:${cmd.volume}:${Boolean(cmd.muted)}`;
    default:
      return cmd.type;
  }
}

export class MusicCommandDeduplicator {
  private lastKey = '';
  private lastAt = 0;
  private windowMs: number;

  constructor(windowMs = 1200) {
    this.windowMs = windowMs;
  }

  shouldSkip(cmd: AlexaMusicCommand, now = Date.now()): boolean {
    if (cmd.type === 'none') return false;
    const key = normalizeCommandForDedup(cmd);
    if (key === this.lastKey && now - this.lastAt < this.windowMs) {
      return true;
    }
    this.lastKey = key;
    this.lastAt = now;
    return false;
  }

  reset(): void {
    this.lastKey = '';
    this.lastAt = 0;
  }
}

export function parseAlexaMusicCommand(
  rawText: string,
  options: ParseAlexaMusicOptions = {}
): AlexaMusicCommand {
  const trimmed = rawText.trim();
  if (!trimmed) return { type: 'none' };

  const normalizedFull = normalizeArabicCommandText(trimmed);
  if (!normalizedFull) return { type: 'none' };

  if (/^(?:اعمل\s+صوره|انشئ\s+صوره|ارسم|صمم\s+صوره|عدل\s+(?:ال)?صوره)/.test(normalizedFull)) {
    return { type: 'none' };
  }

  if (INFO_GUARD_RE.test(normalizedFull)) {
    return { type: 'none' };
  }

  const normalized = normalizedFull.replace(LEADING_FILLERS_RE, '').trim();
  if (!normalized) return { type: 'none' };

  const hasActiveTrack = Boolean(options.hasActiveTrack);
  const hasAnyHistory = hasActiveTrack || Boolean(options.hasLastPlayed);

  // 1. Status queries
  if (STATUS_QUERY_RE.test(normalized)) {
    return { type: 'status' };
  }

  // 2. Volume commands
  if (VOLUME_MUTE_RE.test(normalized)) {
    return { type: 'set_volume', volume: 0, muted: true };
  }
  if (VOLUME_UNMUTE_RE.test(normalized)) {
    return { type: 'set_volume', volume: 75, muted: false };
  }
  if (VOLUME_DOWN_RE.test(normalized)) {
    return { type: 'volume_down', delta: 25 };
  }
  if (VOLUME_UP_RE.test(normalized)) {
    return { type: 'volume_up', delta: 25 };
  }
  if (VOLUME_MEDIUM_RE.test(normalized)) {
    return { type: 'set_volume', volume: 50, muted: false };
  }
  if (VOLUME_LOW_RE.test(normalized)) {
    return { type: 'set_volume', volume: 25, muted: false };
  }
  if (VOLUME_HIGH_RE.test(normalized)) {
    return { type: 'set_volume', volume: 100, muted: false };
  }
  const numVolMatch = normalized.match(VOLUME_NUMERIC_RE);
  if (numVolMatch) {
    const rawNum = Number(numVolMatch[1] ?? numVolMatch[2]);
    if (Number.isFinite(rawNum)) {
      const vol = clampVolume(rawNum);
      return { type: 'set_volume', volume: vol, muted: vol === 0 };
    }
  }

  // 3. Explicit Stop/Close vs Pause vs Resume
  if (STOP_CLOSE_ACTIVE_RE.test(normalized)) {
    return { type: 'stop' };
  }

  if (PAUSE_EXPLICIT_RE.test(normalized)) {
    return { type: 'pause' };
  }
  if (hasActiveTrack && PAUSE_SHORT_ACTIVE_RE.test(normalized)) {
    return { type: 'pause' };
  }

  if (hasAnyHistory && RESUME_EXPLICIT_RE.test(normalized)) {
    return { type: 'resume' };
  }
  if (hasAnyHistory && !options.isPlaying && RESUME_SHORT_ACTIVE_RE.test(normalized)) {
    return { type: 'resume' };
  }

  // 4. Previous / Next
  if (PREVIOUS_EXPLICIT_RE.test(normalized)) {
    return { type: 'previous' };
  }
  if (hasActiveTrack && PREVIOUS_SHORT_ACTIVE_RE.test(normalized)) {
    return { type: 'previous' };
  }

  if (NEXT_EXPLICIT_RE.test(normalized)) {
    return { type: 'next' };
  }
  if (hasActiveTrack && NEXT_SHORT_ACTIVE_RE.test(normalized)) {
    return { type: 'next' };
  }

  // Guard non-music targets (e.g., "شغّل الفيديو", "شغّل المايك")
  if (NON_MUSIC_TARGET_RE.test(normalized) && !/(?:اغنيه|اغاني|مهرجان|موسيقي|مزيكا)/.test(normalized)) {
    return { type: 'none' };
  }

  // 5. Playlist / mood requests — preserve user's exact query wording for YouTube
  const playlistMatch = normalized.match(PLAYLIST_REQUEST_RE);
  if (playlistMatch) {
    const rawMood = (
      playlistMatch[1] ||
      playlistMatch[2] ||
      playlistMatch[3] ||
      playlistMatch[4] ||
      ''
    ).trim();
    if (rawMood.length >= 2) {
      const cleanedOrig = trimmed
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
        .replace(/[.,،!؟?]+$/g, '')
        .replace(
          /^(?:(?:من\s+فضلك|لو\s+سمحت|بعد\s+[إا]ذنك)[،,\s]+)*(?:(?:يا\s+)?(?:[أا]حمد(?:\s+[أا]بو\s+النيل)?|[أا]بو\s+النيل)[،,\s]+)*(?:(?:عايز|عاوز|نفسي|محتاج|حابب)\s+(?:[أا]سمع\s+|تسمعني\s+)?)?(?:(?:شغ[ّل]?(?:لي|ي|نا)?|تشغل(?:نا)?|هات(?:لي|لنا)?|سمعني|تسمعني|سمعنا|عايز|عاوز|ابد[أا]|افتح|حط|اسمع)\s+(?:لي\s+|ليا\s+|لنا\s+)?(?:قائمة|بلاي\s*ليست|بلايليست|ميكس|كولكشن|مجموعة)?\s*)/i,
          ''
        )
        .trim();
      const userQuery = cleanedOrig.length >= 2 ? cleanedOrig : rawMood;
      return {
        type: 'playlist',
        playlistName: userQuery,
        query: userQuery,
      };
    }
  }

  // 6. Play song / artist via existing proven musicIntent parser
  const legacy = parseMusicCommand(trimmed, { hasActiveTrack });
  if (legacy.type === 'play') {
    return { type: 'play', query: legacy.query };
  }
  if (legacy.type === 'pause') {
    return { type: 'pause' };
  }
  if (legacy.type === 'next') {
    return { type: 'next' };
  }

  return { type: 'none' };
}

export function formatPlayerStatusReply(
  state: MusicPlayerSnapshot,
  language: Language
): string {
  const track = state.currentTrack;
  if (!track) {
    return language === 'ar'
      ? 'مفيش أي أغنية شغالة دلوقتي. قولي "شغّل" واسم الأغنية أو الفنان.'
      : 'Nothing is playing right now. Say "play" followed by a song or artist.';
  }

  const stateLabelAr = state.isPlaying
    ? 'شغالة حالياً'
    : state.desiredPlayback === 'play'
      ? 'جاهزة للتشغيل (اضغط تشغيل إذا منع المتصفح التشغيل التلقائي)'
      : 'متوقفة مؤقتاً';
  const stateLabelEn = state.isPlaying
    ? 'currently playing'
    : state.desiredPlayback === 'play'
      ? 'ready to play'
      : 'paused';

  const volNoteAr = state.isMuted || state.volume === 0 ? 'مكتوم' : `${state.volume}%`;
  const volNoteEn = state.isMuted || state.volume === 0 ? 'muted' : `${state.volume}%`;

  if (language === 'ar') {
    const previewTag = track.isPreview ? ' (مقطع معاينة رسمي)' : '';
    return `الأغنية الحالية: "${track.title}" — ${track.artist}${previewTag}. الحالة: ${stateLabelAr}، ومستوى الصوت ${volNoteAr}.`;
  }
  const previewTagEn = track.isPreview ? ' (official preview)' : '';
  return `Current track: "${track.title}" by ${track.artist}${previewTagEn}. Status: ${stateLabelEn}, volume ${volNoteEn}.`;
}

export function buildMusicContextForGemini(
  state: MusicPlayerSnapshot,
  language: Language
): string {
  if (!state.currentTrack) {
    return language === 'ar'
      ? 'حالة مشغل الموسيقى الآن: لا توجد أي أغنية مشغلة.'
      : 'Music player state: No active track.';
  }
  const statusWord = state.isPlaying ? 'playing' : 'paused';
  return `Music player state: track="${state.currentTrack.title}", artist="${state.currentTrack.artist}", status=${statusWord}, volume=${state.isMuted ? 0 : state.volume}%, queue=${state.currentIndex + 1}/${state.tracks.length}.`;
}

export interface LiveToolDeclaration {
  name: string;
  description: string;
  parameters: {
    type: string;
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const MUSIC_LIVE_TOOLS: Array<{ functionDeclarations: LiveToolDeclaration[] }> = [
  {
    functionDeclarations: [
      {
        name: 'play_music',
        description:
          'Search YouTube and immediately play the first matching song, artist, mood, or mahragan in the compact music player. NEVER ask the user for a specific song name or artist — even for broad Egyptian or English requests like "هات مهرجان", "شغل أي حاجة", "أغنية حزينة", or "play anything", call this immediately with the user phrasing.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: {
              type: 'STRING',
              description:
                'Song title, artist name, mahragan, mood (e.g. "أغنية حزينة"), or broad phrase (e.g. "مهرجان", "أي حاجة") passed directly from the user request.',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'play_playlist',
        description: 'Play a playlist or mood mix (e.g., calm/هادئة, romantic/رومانسية, tarab/طرب, mahraganat/مهرجانات).',
        parameters: {
          type: 'OBJECT',
          properties: {
            mood_or_name: {
              type: 'STRING',
              description: 'Playlist name or mood requested by the user.',
            },
          },
          required: ['mood_or_name'],
        },
      },
      {
        name: 'pause_music',
        description: 'Pause the currently playing song without closing the player.',
        parameters: {
          type: 'OBJECT',
          properties: {},
        },
      },
      {
        name: 'resume_music',
        description: 'Resume the paused song or replay the last song.',
        parameters: {
          type: 'OBJECT',
          properties: {},
        },
      },
      {
        name: 'stop_music',
        description: 'Stop playback completely and close the active music player.',
        parameters: {
          type: 'OBJECT',
          properties: {},
        },
      },
      {
        name: 'next_song',
        description: 'Skip to the next song in the current playlist or queue.',
        parameters: {
          type: 'OBJECT',
          properties: {},
        },
      },
      {
        name: 'previous_song',
        description: 'Go back to the previous song in the queue.',
        parameters: {
          type: 'OBJECT',
          properties: {},
        },
      },
      {
        name: 'set_volume',
        description: 'Adjust or set music volume (mute, unmute, up, down, medium, or percentage 0-100).',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: {
              type: 'STRING',
              description: 'One of: up, down, mute, unmute, medium, set',
            },
            level: {
              type: 'NUMBER',
              description: 'Volume percentage 0 to 100 when action is set.',
            },
          },
        },
      },
      {
        name: 'get_player_status',
        description: 'Get the current playing song title, artist, playback status, and volume level.',
        parameters: {
          type: 'OBJECT',
          properties: {},
        },
      },
    ],
  },
];

export function mapToolCallToAlexaCommand(
  name: string,
  args: Record<string, unknown> = {},
  currentVolume = 100
): AlexaMusicCommand {
  switch (name) {
    case 'play_music': {
      const q = typeof args.query === 'string' ? args.query.trim() : '';
      return q ? { type: 'play', query: q } : { type: 'none' };
    }
    case 'play_playlist': {
      const mood = typeof args.mood_or_name === 'string' ? args.mood_or_name.trim() : '';
      return mood ? { type: 'playlist', playlistName: mood, query: mood } : { type: 'none' };
    }
    case 'pause_music':
      return { type: 'pause' };
    case 'resume_music':
      return { type: 'resume' };
    case 'stop_music':
      return { type: 'stop' };
    case 'next_song':
      return { type: 'next' };
    case 'previous_song':
      return { type: 'previous' };
    case 'get_player_status':
      return { type: 'status' };
    case 'set_volume': {
      const action = typeof args.action === 'string' ? args.action.toLowerCase().trim() : '';
      const rawLevel = typeof args.level === 'number' ? args.level : Number(args.level);
      if (action === 'mute') return { type: 'set_volume', volume: 0, muted: true };
      if (action === 'unmute') return { type: 'set_volume', volume: Math.max(50, currentVolume || 75), muted: false };
      if (action === 'medium') return { type: 'set_volume', volume: 50, muted: false };
      if (action === 'down') return { type: 'volume_down', delta: 25 };
      if (action === 'up') return { type: 'volume_up', delta: 25 };
      if (Number.isFinite(rawLevel)) {
        const clamped = clampVolume(rawLevel);
        return { type: 'set_volume', volume: clamped, muted: clamped === 0 };
      }
      return { type: 'none' };
    }
    default:
      return { type: 'none' };
  }
}
