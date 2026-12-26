import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AppSettings,
  ChatMessage,
  Conversation,
  ImageAspectRatio,
} from '../types';
import { DEFAULT_SETTINGS } from '../utils/chatLogic';
import { EMPTY_MEMORY, sanitizeMemoryForServer, type UserMemory } from '../utils/memory';
import {
  BLUEPRINT_LIMITS,
  buildChatMessageWriteData,
  buildConversationWriteData,
  buildUserMemoryWriteData,
  buildUserProfileWriteData,
  sanitizeFirestoreId,
} from '../utils/userDataValidation';
import { migrateVoiceSettings } from '../utils/voiceProfile';

const MEMORY_DOC_ID = 'current';

function userDocRef(uid: string) {
  return doc(db, 'users', sanitizeFirestoreId(uid));
}

function userMemoryDocRef(uid: string) {
  return doc(db, 'users', sanitizeFirestoreId(uid), 'memory', MEMORY_DOC_ID);
}

function userConversationDocRef(uid: string, convId: string) {
  return doc(db, 'users', sanitizeFirestoreId(uid), 'conversations', sanitizeFirestoreId(convId));
}

function userMessageDocRef(uid: string, convId: string, msgId: string) {
  return doc(
    db,
    'users',
    sanitizeFirestoreId(uid),
    'conversations',
    sanitizeFirestoreId(convId),
    'messages',
    sanitizeFirestoreId(msgId)
  );
}

/**
 * Compresses large image data URLs cleanly via canvas WebP so generated images
 * stay well under Firestore's 1 MB document limit and restore across devices.
 */
async function compactImageUrlForFirestore(imageUrl?: string): Promise<string> {
  if (!imageUrl) return '';
  if (imageUrl.length <= BLUEPRINT_LIMITS.imageUrlMax) return imageUrl;
  if (!imageUrl.startsWith('data:image/') || typeof document === 'undefined') return '';

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = imageUrl;
    });
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(img, 0, 0, width, height);
    const webp = canvas.toDataURL('image/webp', 0.78);
    return webp.length <= BLUEPRINT_LIMITS.imageUrlMax ? webp : '';
  } catch {
    return '';
  }
}

export async function loadOrCreateUserProfile(
  user: User,
  fallbackSettings: AppSettings = DEFAULT_SETTINGS
): Promise<AppSettings> {
  const uid = sanitizeFirestoreId(user.uid);
  const path = `users/${uid}`;
  const ref = userDocRef(uid);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const authDisplayName =
    (user.displayName || '').trim() ||
    (user.email ? user.email.split('@')[0] : '') ||
    'مستخدم';
  const authEmail = (user.email || '').trim();

  if (snap.exists()) {
    const data = snap.data() as Partial<AppSettings> & Record<string, unknown>;
    const merged = migrateVoiceSettings(
      {
        ...fallbackSettings,
        displayName:
          typeof data.displayName === 'string' && data.displayName.trim()
            ? data.displayName
            : authDisplayName,
        email:
          typeof data.email === 'string' && data.email.trim() ? data.email : authEmail,
        language: data.language === 'en' || data.language === 'ar' ? data.language : fallbackSettings.language,
        theme: data.theme === 'light' || data.theme === 'dark' ? data.theme : fallbackSettings.theme,
        speechRate: typeof data.speechRate === 'number' ? data.speechRate : fallbackSettings.speechRate,
        autoSpeak: typeof data.autoSpeak === 'boolean' ? data.autoSpeak : fallbackSettings.autoSpeak,
        voiceEngine:
          data.voiceEngine === 'browser' || data.voiceEngine === 'gemini'
            ? data.voiceEngine
            : fallbackSettings.voiceEngine,
        geminiVoice:
          typeof data.geminiVoice === 'string'
            ? (data.geminiVoice as AppSettings['geminiVoice'])
            : fallbackSettings.geminiVoice,
        customInstruction:
          typeof data.customInstruction === 'string'
            ? data.customInstruction
            : fallbackSettings.customInstruction,
        assistantPersonality:
          data.assistantPersonality === 'friendly' ||
          data.assistantPersonality === 'formal' ||
          data.assistantPersonality === 'concise' ||
          data.assistantPersonality === 'creative'
            ? data.assistantPersonality
            : fallbackSettings.assistantPersonality,
        memoryEnabled:
          typeof data.memoryEnabled === 'boolean'
            ? data.memoryEnabled
            : fallbackSettings.memoryEnabled,
        notificationsEnabled:
          typeof data.notificationsEnabled === 'boolean'
            ? data.notificationsEnabled
            : fallbackSettings.notificationsEnabled,
        soundEffectsEnabled:
          typeof data.soundEffectsEnabled === 'boolean'
            ? data.soundEffectsEnabled
            : fallbackSettings.soundEffectsEnabled,
        saveChatHistory:
          typeof data.saveChatHistory === 'boolean'
            ? data.saveChatHistory
            : fallbackSettings.saveChatHistory,
        isSignedOut: false,
      },
      DEFAULT_SETTINGS
    );
    return merged;
  }

  const initialSettings: AppSettings = migrateVoiceSettings(
    {
      ...DEFAULT_SETTINGS,
      displayName: authDisplayName,
      email: authEmail,
      isSignedOut: false,
    },
    DEFAULT_SETTINGS
  );

  const payload = buildUserProfileWriteData(
    uid,
    initialSettings,
    authEmail,
    authDisplayName
  );

  try {
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return initialSettings;
}

export async function saveUserSettingsToFirestore(
  user: User,
  settings: AppSettings
): Promise<void> {
  const uid = sanitizeFirestoreId(user.uid);
  const path = `users/${uid}`;
  const ref = userDocRef(uid);

  const payload = buildUserProfileWriteData(
    uid,
    settings,
    user.email || '',
    user.displayName || ''
  );

  const { uid: _omitUid, ...updatableFields } = payload;

  try {
    await updateDoc(ref, {
      ...updatableFields,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // If the user document wasn't created yet, create it cleanly
    try {
      const existing = await getDoc(ref);
      if (!existing.exists()) {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return;
      }
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.WRITE, path);
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function loadUserMemoryFromFirestore(uid: string): Promise<UserMemory> {
  const safeUid = sanitizeFirestoreId(uid);
  const path = `users/${safeUid}/memory/${MEMORY_DOC_ID}`;
  const ref = userMemoryDocRef(safeUid);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return EMPTY_MEMORY;
    const data = snap.data() as Record<string, unknown>;
    const sanitized = sanitizeMemoryForServer({
      userName: typeof data.userName === 'string' && data.userName ? data.userName : null,
      lastTopic: typeof data.lastTopic === 'string' && data.lastTopic ? data.lastTopic : null,
      lastSummary:
        typeof data.lastSummary === 'string' && data.lastSummary ? data.lastSummary : null,
      preferences: Array.isArray(data.preferences)
        ? data.preferences.filter((p): p is string => typeof p === 'string')
        : [],
      updatedAt: Date.now(),
    });
    return sanitized ?? EMPTY_MEMORY;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserMemoryToFirestore(
  uid: string,
  memory: UserMemory
): Promise<void> {
  const safeUid = sanitizeFirestoreId(uid);
  const path = `users/${safeUid}/memory/${MEMORY_DOC_ID}`;
  const ref = userMemoryDocRef(safeUid);
  const payload = buildUserMemoryWriteData(safeUid, memory);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        userName: payload.userName,
        lastTopic: payload.lastTopic,
        lastSummary: payload.lastSummary,
        preferences: payload.preferences,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function clearUserMemoryInFirestore(uid: string): Promise<void> {
  const safeUid = sanitizeFirestoreId(uid);
  const path = `users/${safeUid}/memory/${MEMORY_DOC_ID}`;
  const ref = userMemoryDocRef(safeUid);

  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface LoadedConversationRecord extends Conversation {
  messagesLoaded: boolean;
}

export async function loadUserConversationsFromFirestore(
  uid: string
): Promise<LoadedConversationRecord[]> {
  const safeUid = sanitizeFirestoreId(uid);
  const path = `users/${safeUid}/conversations`;

  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', safeUid),
      limit(50)
    );
    const snap = await getDocs(q);
    const list: LoadedConversationRecord[] = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: typeof data.id === 'string' ? data.id : d.id,
        title: typeof data.title === 'string' ? data.title : 'محادثة',
        createdAt: Number(data.createdAtMs) || Date.now(),
        updatedAt: Number(data.updatedAtMs) || Date.now(),
        messages: [],
        messagesLoaded: false,
      };
    });
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadConversationMessagesFromFirestore(
  uid: string,
  conversationId: string
): Promise<ChatMessage[]> {
  const safeUid = sanitizeFirestoreId(uid);
  const safeConvId = sanitizeFirestoreId(conversationId);
  const path = `users/${safeUid}/conversations/${safeConvId}/messages`;

  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', safeUid),
      limit(200)
    );
    const snap = await getDocs(q);
    const messages: ChatMessage[] = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const attachmentNames = Array.isArray(data.attachmentNames)
        ? data.attachmentNames.filter((n): n is string => typeof n === 'string')
        : [];
      const feedbackVal =
        data.feedback === 'like' || data.feedback === 'dislike' ? data.feedback : null;
      const ratioVal =
        typeof data.aspectRatio === 'string' && data.aspectRatio
          ? (data.aspectRatio as ImageAspectRatio)
          : undefined;

      return {
        id: typeof data.id === 'string' ? data.id : d.id,
        role: data.role === 'user' ? 'user' : 'assistant',
        type: data.type === 'image' ? 'image' : 'text',
        content: typeof data.content === 'string' ? data.content : '',
        createdAt: Number(data.createdAtMs) || Date.now(),
        attachments:
          attachmentNames.length > 0
            ? attachmentNames.map((name, idx) => ({
                id: `${d.id}_att_${idx}`,
                name,
                mimeType: 'application/octet-stream',
                size: 0,
                data: '',
                kind: 'document' as const,
              }))
            : undefined,
        imageUrl: typeof data.imageUrl === 'string' && data.imageUrl ? data.imageUrl : undefined,
        imageMimeType:
          typeof data.imageMimeType === 'string' && data.imageMimeType
            ? data.imageMimeType
            : undefined,
        imagePrompt:
          typeof data.imagePrompt === 'string' && data.imagePrompt
            ? data.imagePrompt
            : undefined,
        aspectRatio: ratioVal,
        error: Boolean(data.error),
        isStreaming: false,
        feedback: feedbackVal,
      };
    });
    return messages.sort((a, b) => a.createdAt - b.createdAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function syncConversationToFirestore(
  uid: string,
  conv: Conversation,
  knownCreatedConvIds: Set<string>,
  knownSavedMessageFingerprints: Map<string, string>
): Promise<void> {
  const safeUid = sanitizeFirestoreId(uid);
  const safeConvId = sanitizeFirestoreId(conv.id);
  const convPath = `users/${safeUid}/conversations/${safeConvId}`;
  const convRef = userConversationDocRef(safeUid, safeConvId);

  const completedMessages = conv.messages.filter((m) => !m.isStreaming);
  if (completedMessages.length === 0) return;

  const convPayload = buildConversationWriteData(safeUid, conv);

  // Check if parent exists in Firestore if not in our local created set
  let parentExists = knownCreatedConvIds.has(safeConvId);
  if (!parentExists) {
    try {
      const snap = await getDoc(convRef);
      parentExists = snap.exists();
      if (parentExists) knownCreatedConvIds.add(safeConvId);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, convPath);
    }
  }

  // Prepare changed/new message payloads
  const pendingMsgs: Array<{
    msgId: string;
    fingerprint: string;
    payload: ReturnType<typeof buildChatMessageWriteData>;
  }> = [];

  for (const msg of completedMessages) {
    const safeMsgId = sanitizeFirestoreId(msg.id);
    const key = `${safeConvId}:${safeMsgId}`;
    const fingerprint = `${msg.content.length}:${msg.type}:${msg.feedback || ''}:${msg.error ? 1 : 0}:${msg.imageUrl ? msg.imageUrl.length : 0}`;
    if (knownSavedMessageFingerprints.get(key) === fingerprint) continue;

    const compactedImageUrl = await compactImageUrlForFirestore(msg.imageUrl);
    const msgPayload = buildChatMessageWriteData(safeUid, safeConvId, {
      ...msg,
      imageUrl: compactedImageUrl || undefined,
    });
    pendingMsgs.push({ msgId: safeMsgId, fingerprint, payload: msgPayload });
  }

  const batch = writeBatch(db);
  let writeOps = 0;

  if (!parentExists) {
    batch.set(convRef, {
      ...convPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    writeOps += 1;
  } else {
    batch.update(convRef, {
      title: convPayload.title,
      updatedAtMs: convPayload.updatedAtMs,
      updatedAt: serverTimestamp(),
    });
    writeOps += 1;
  }

  // Batch up to 400 message writes safely per batch
  const toWrite = pendingMsgs.slice(0, 400);
  for (const item of toWrite) {
    const msgRef = userMessageDocRef(safeUid, safeConvId, item.msgId);
    const key = `${safeConvId}:${item.msgId}`;
    const alreadySaved = knownSavedMessageFingerprints.has(key);
    if (!alreadySaved) {
      batch.set(msgRef, {
        ...item.payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(msgRef, {
        type: item.payload.type,
        content: item.payload.content,
        imageUrl: item.payload.imageUrl,
        imageMimeType: item.payload.imageMimeType,
        imagePrompt: item.payload.imagePrompt,
        aspectRatio: item.payload.aspectRatio,
        error: item.payload.error,
        feedback: item.payload.feedback,
        updatedAt: serverTimestamp(),
      });
    }
    writeOps += 1;
  }

  if (writeOps === 0) return;

  try {
    await batch.commit();
    knownCreatedConvIds.add(safeConvId);
    for (const item of toWrite) {
      knownSavedMessageFingerprints.set(`${safeConvId}:${item.msgId}`, item.fingerprint);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, convPath);
  }
}

export async function renameConversationInFirestore(
  uid: string,
  conversationId: string,
  newTitle: string
): Promise<void> {
  const safeUid = sanitizeFirestoreId(uid);
  const safeConvId = sanitizeFirestoreId(conversationId);
  const path = `users/${safeUid}/conversations/${safeConvId}`;
  const trimmed = newTitle.trim().slice(0, BLUEPRINT_LIMITS.conversationTitleMax);
  if (!trimmed) return;

  try {
    await updateDoc(userConversationDocRef(safeUid, safeConvId), {
      title: trimmed,
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateMessageFeedbackInFirestore(
  uid: string,
  conversationId: string,
  messageId: string,
  feedback: 'like' | 'dislike' | null
): Promise<void> {
  const safeUid = sanitizeFirestoreId(uid);
  const safeConvId = sanitizeFirestoreId(conversationId);
  const safeMsgId = sanitizeFirestoreId(messageId);
  const path = `users/${safeUid}/conversations/${safeConvId}/messages/${safeMsgId}`;

  try {
    await updateDoc(userMessageDocRef(safeUid, safeConvId, safeMsgId), {
      feedback: feedback === 'like' || feedback === 'dislike' ? feedback : 'none',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMessageInFirestore(
  uid: string,
  conversationId: string,
  messageId: string
): Promise<void> {
  const safeUid = sanitizeFirestoreId(uid);
  const safeConvId = sanitizeFirestoreId(conversationId);
  const safeMsgId = sanitizeFirestoreId(messageId);
  const path = `users/${safeUid}/conversations/${safeConvId}/messages/${safeMsgId}`;

  try {
    await deleteDoc(userMessageDocRef(safeUid, safeConvId, safeMsgId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteConversationInFirestore(
  uid: string,
  conversationId: string
): Promise<void> {
  const safeUid = sanitizeFirestoreId(uid);
  const safeConvId = sanitizeFirestoreId(conversationId);
  const msgsPath = `users/${safeUid}/conversations/${safeConvId}/messages`;
  const convPath = `users/${safeUid}/conversations/${safeConvId}`;

  try {
    const msgsSnap = await getDocs(
      query(collection(db, msgsPath), where('ownerId', '==', safeUid), limit(400))
    );
    const batch = writeBatch(db);
    for (const d of msgsSnap.docs) {
      batch.delete(d.ref);
    }
    batch.delete(userConversationDocRef(safeUid, safeConvId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, convPath);
  }
}

export async function clearAllConversationsInFirestore(uid: string): Promise<void> {
  const safeUid = sanitizeFirestoreId(uid);
  const convsPath = `users/${safeUid}/conversations`;

  try {
    const convsSnap = await getDocs(
      query(collection(db, convsPath), where('ownerId', '==', safeUid), limit(50))
    );
    for (const convDoc of convsSnap.docs) {
      await deleteConversationInFirestore(safeUid, convDoc.id);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, convsPath);
  }
}
