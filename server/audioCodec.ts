/**
 * Real-time G.711 mu-law <-> Linear PCM16 audio codec & resampler
 * Used to bridge Twilio Media Streams (8 kHz mu-law) with Gemini Live API (16 kHz in / 24 kHz out PCM16).
 */

const MULAW_BIAS = 0x84;
const MULAW_MAX = 32635;

/** Decode a single G.711 mu-law byte into signed 16-bit PCM sample. */
export function mulawByteToPcm16(uVal: number): number {
  const u = (~uVal) & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let sample = ((mantissa << 3) + MULAW_BIAS) << exponent;
  sample -= MULAW_BIAS;
  return sign !== 0 ? -sample : sample;
}

/** Encode a signed 16-bit PCM sample into a G.711 mu-law byte. */
export function pcm16ToMulawByte(sample: number): number {
  let sign = 0;
  let pcm = sample;
  if (pcm < 0) {
    sign = 0x80;
    pcm = -pcm;
  }
  if (pcm > MULAW_MAX) {
    pcm = MULAW_MAX;
  }
  pcm += MULAW_BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; (pcm & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {
    // find highest set bit
  }
  const mantissa = (pcm >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

/** Decode base64 8 kHz mu-law audio from Twilio into base64 16 kHz PCM16 for Gemini Live API. */
export function mulaw8kToPcm16kBase64(mulawBase64: string): string {
  const mulawBuf = Buffer.from(mulawBase64, 'base64');
  const inCount = mulawBuf.length;
  if (inCount === 0) return '';

  // Decode 8 kHz samples
  const pcm8k = new Int16Array(inCount);
  for (let i = 0; i < inCount; i++) {
    pcm8k[i] = mulawByteToPcm16(mulawBuf[i]);
  }

  // Linearly upsample 8 kHz -> 16 kHz (2x)
  const pcm16k = new Int16Array(inCount * 2);
  for (let i = 0; i < inCount; i++) {
    const curr = pcm8k[i];
    const next = i + 1 < inCount ? pcm8k[i + 1] : curr;
    pcm16k[i * 2] = curr;
    pcm16k[i * 2 + 1] = Math.round((curr + next) / 2);
  }

  return Buffer.from(pcm16k.buffer, pcm16k.byteOffset, pcm16k.byteLength).toString('base64');
}

/** Downsample base64 24 kHz PCM16 audio from Gemini Live API into base64 8 kHz mu-law for Twilio. */
export function pcm24kToMulaw8kBase64(pcm24kBase64: string): string {
  const pcmBuf = Buffer.from(pcm24kBase64, 'base64');
  const sampleCount = Math.floor(pcmBuf.length / 2);
  if (sampleCount < 3) return '';

  const outCount = Math.floor(sampleCount / 3);
  const mulawOut = Buffer.allocUnsafe(outCount);

  for (let i = 0; i < outCount; i++) {
    const idx = i * 3;
    // Simple 3-tap boxcar anti-aliasing average before 3:1 decimation (24 kHz -> 8 kHz)
    const s0 = pcmBuf.readInt16LE(idx * 2);
    const s1 = pcmBuf.readInt16LE((idx + 1) * 2);
    const s2 = pcmBuf.readInt16LE((idx + 2) * 2);
    const avg = Math.round((s0 + s1 + s2) / 3);
    mulawOut[i] = pcm16ToMulawByte(avg);
  }

  return mulawOut.toString('base64');
}
