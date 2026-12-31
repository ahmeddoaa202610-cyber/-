export type Language = 'ar' | 'en';
export type Theme = 'dark' | 'light';
export type ComposerMode = 'chat' | 'image';
export type ImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
export type VoiceEngine = 'browser' | 'gemini';
export type VoicePresetId = 'female' | 'robot' | 'natural' | 'child' | 'mature';
export type GeminiVoiceId =
  | 'ar-eg-concierge-1'
  | 'ar-eg-techagent-12'
  | 'ar-eg-concierge-4'
  | 'ar-eg-storyteller-3'
  | 'Kore'
  | 'Puck'
  | 'Charon'
  | 'Fenrir'
  | 'Zephyr';

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  data: string; // raw base64 without data URL prefix (for images/docs/fallback audio)
  previewUrl?: string; // data URL for thumbnail display
  kind: 'image' | 'document' | 'text' | 'audio';
  textContent?: string;
  audioObjectUrl?: string; // ephemeral browser blob URL for mini <audio> preview
  fileUri?: string; // Gemini Files API URI for resumable upload and follow-up turns
  fileExpiresAt?: number;
  uploadStatus?: 'uploading' | 'compressing' | 'ready' | 'error';
  uploadProgress?: number;
  uploadStatusText?: string;
  uploadError?: string;
  compressed?: boolean;
  compressedSizeBytes?: number;
  trimmedPartial?: boolean;
  analyzedDurationSec?: number;
  totalDurationSec?: number;
}

export interface VideoResultItem {
  provider: 'youtube' | 'dailymotion';
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  embedUrl: string;
}

export interface VideoSearchLinks {
  tiktok: string;
  facebook: string;
  googleVideo: string;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  audioUrl?: string;
  youtubeVideoId?: string;
  externalUrl?: string;
  durationSec?: number;
  isPreview?: boolean;
  source: 'audius' | 'itunes' | 'youtube';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  type: 'text' | 'image' | 'video' | 'music';
  content: string;
  createdAt: number;
  attachments?: Attachment[];
  imageUrl?: string;
  imageMimeType?: string;
  imagePrompt?: string;
  aspectRatio?: ImageAspectRatio;
  videoQuery?: string;
  videoResults?: VideoResultItem[];
  videoSearchLinks?: VideoSearchLinks;
  musicQuery?: string;
  musicPlaylistTitle?: string;
  musicTracks?: MusicTrack[];
  error?: boolean;
  errorDetail?: string;
  isStreaming?: boolean;
  feedback?: 'like' | 'dislike' | null;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export type AssistantPersonality = 'friendly' | 'formal' | 'concise' | 'creative';

export interface AppSettings {
  language: Language;
  theme: Theme;
  speechRate: number; // 0.6 to 1.8
  autoSpeak: boolean;
  voiceEngine: VoiceEngine;
  geminiVoice: GeminiVoiceId;
  voicePreset?: VoicePresetId;
  voiceProfileV2?: boolean;
  voiceProfileV3?: boolean;
  displayName: string;
  email: string;
  accountAvatar?: string;
  customInstruction: string;
  assistantPersonality: AssistantPersonality;
  memoryEnabled: boolean;
  notificationsEnabled: boolean;
  soundEffectsEnabled: boolean;
  saveChatHistory: boolean;
  isSignedOut: boolean;
}
