/**
 * Server-side 16-bit PCM WAV robotic DSP processor.
 * Modulates TTS output with ring modulation and crisp metallic comb resonance
 * while keeping speech intelligible.
 */
export function applyRobotEffectToWavBuffer(wavBuffer: Buffer): Buffer {
  if (!Buffer.isBuffer(wavBuffer) || wavBuffer.length < 44) {
    return wavBuffer;
  }

  if (
    wavBuffer.toString('ascii', 0, 4) !== 'RIFF' ||
    wavBuffer.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    return wavBuffer;
  }

  let offset = 12;
  let audioFormat = 0;
  let numChannels = 1;
  let sampleRate = 24000;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    const chunkDataStart = offset + 8;
    const nextOffset = chunkDataStart + chunkSize + (chunkSize % 2);

    if (chunkDataStart > wavBuffer.length) break;

    if (chunkId === 'fmt ' && chunkSize >= 16 && chunkDataStart + 16 <= wavBuffer.length) {
      audioFormat = wavBuffer.readUInt16LE(chunkDataStart);
      numChannels = Math.max(1, wavBuffer.readUInt16LE(chunkDataStart + 2));
      sampleRate = Math.max(8000, wavBuffer.readUInt32LE(chunkDataStart + 4));
      bitsPerSample = wavBuffer.readUInt16LE(chunkDataStart + 14);
    } else if (chunkId === 'data') {
      dataOffset = chunkDataStart;
      dataSize = Math.min(chunkSize, wavBuffer.length - chunkDataStart);
      break;
    }

    if (nextOffset <= offset) break;
    offset = nextOffset;
  }

  // Only process standard uncompressed 16-bit PCM WAV
  if (audioFormat !== 1 || bitsPerSample !== 16 || dataOffset < 0 || dataSize < 4) {
    return wavBuffer;
  }

  const out = Buffer.from(wavBuffer);
  const totalSamples = Math.floor(dataSize / 2);
  const frames = Math.floor(totalSamples / numChannels);
  const delayFrames = Math.max(1, Math.round(sampleRate * 0.011));
  const drySamples = new Float32Array(totalSamples);

  for (let i = 0; i < totalSamples; i += 1) {
    drySamples[i] = out.readInt16LE(dataOffset + i * 2) / 32768;
  }

  for (let frame = 0; frame < frames; frame += 1) {
    const t = frame / sampleRate;
    // Metallic carrier ring modulation + subtle 2nd harmonic
    const mod = 0.72 + 0.28 * Math.sin(2 * Math.PI * 52 * t) + 0.1 * Math.sin(2 * Math.PI * 104 * t);

    for (let ch = 0; ch < numChannels; ch += 1) {
      const idx = frame * numChannels + ch;
      const dry = drySamples[idx];
      const delayed =
        frame >= delayFrames ? drySamples[(frame - delayFrames) * numChannels + ch] : 0;

      // Soft metallic comb + ring modulation while preserving clarity
      const effected = dry * mod * 0.85 + delayed * 0.34;
      const saturated = Math.tanh(effected * 1.18);
      const pcm = Math.max(-32768, Math.min(32767, Math.round(saturated * 32767)));
      out.writeInt16LE(pcm, dataOffset + idx * 2);
    }
  }

  return out;
}
