export interface GeminiLiveMessageParseResult {
  rawText: string;
  data: Record<string, any> | null;
}

/**
 * Decodes incoming WebSocket frame data (string, Blob, or ArrayBuffer) from Gemini Live API.
 * Browser WebSockets receive Gemini Live frames as binary Blobs containing UTF-8 JSON.
 */
export async function decodeWsMessageData(
  rawData: unknown
): Promise<GeminiLiveMessageParseResult> {
  let rawText = '';
  if (typeof rawData === 'string') {
    rawText = rawData;
  } else if (typeof Blob !== 'undefined' && rawData instanceof Blob) {
    rawText = await rawData.text();
  } else if (rawData instanceof ArrayBuffer) {
    rawText = new TextDecoder().decode(rawData);
  } else if (ArrayBuffer.isView(rawData)) {
    rawText = new TextDecoder().decode(rawData);
  } else if (rawData && typeof (rawData as { text?: () => Promise<string> }).text === 'function') {
    rawText = await (rawData as { text: () => Promise<string> }).text();
  }

  if (!rawText || !rawText.trim()) {
    return { rawText: '', data: null };
  }

  try {
    const parsed = JSON.parse(rawText);
    return {
      rawText,
      data: parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : null,
    };
  } catch {
    return { rawText, data: null };
  }
}

export function buildGeminiLiveSetupPayload(params: {
  voiceName: string;
  systemInstructionText: string;
  tools?: unknown[];
  model?: string;
  sessionResumptionHandle?: string | null;
  enableContextWindowCompression?: boolean;
}): Record<string, unknown> {
  const modelId = params.model || 'models/gemini-4-live';
  const normalizedModel = modelId.startsWith('models/') ? modelId : `models/${modelId}`;
  const cleanHandle =
    typeof params.sessionResumptionHandle === 'string' && params.sessionResumptionHandle.trim().length > 0
      ? params.sessionResumptionHandle.trim()
      : null;

  const setup: Record<string, unknown> = {
    model: normalizedModel,
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: params.voiceName || 'Zephyr',
          },
        },
      },
    },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    sessionResumption: cleanHandle ? { handle: cleanHandle } : {},
    systemInstruction: {
      parts: [{ text: params.systemInstructionText }],
    },
  };

  if (params.enableContextWindowCompression !== false) {
    setup.contextWindowCompression = {
      slidingWindow: {},
    };
  }

  if (Array.isArray(params.tools) && params.tools.length > 0) {
    setup.tools = params.tools;
  }

  return { setup };
}

export function parseGoAwayTimeLeftMs(timeLeft: unknown): number {
  if (typeof timeLeft !== 'string' || !timeLeft.trim()) {
    return 15000;
  }
  const s = timeLeft.trim().toLowerCase();
  const msMatch = s.match(/^(\d+(?:\.\d+)?)ms$/);
  if (msMatch) {
    return Math.max(0, Math.round(Number(msMatch[1])));
  }
  const secMatch = s.match(/^(\d+(?:\.\d+)?)s$/);
  if (secMatch) {
    return Math.max(0, Math.round(Number(secMatch[1]) * 1000));
  }
  const minMatch = s.match(/^(\d+(?:\.\d+)?)m$/);
  if (minMatch) {
    return Math.max(0, Math.round(Number(minMatch[1]) * 60_000));
  }
  const num = Number(s);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 1000) : 15000;
}

export function buildGeminiLiveAudioPayload(base64Pcm16k: string): Record<string, unknown> {
  return {
    realtimeInput: {
      audio: {
        mimeType: 'audio/pcm;rate=16000',
        data: base64Pcm16k,
      },
    },
  };
}

export function buildGeminiLiveAudioEndPayload(): Record<string, unknown> {
  return {
    realtimeInput: {
      audioStreamEnd: true,
    },
  };
}

export function buildGeminiLiveTextTurnPayload(text: string): Record<string, unknown> {
  return {
    clientContent: {
      turns: [
        {
          role: 'user',
          parts: [{ text }],
        },
      ],
      turnComplete: true,
    },
  };
}
