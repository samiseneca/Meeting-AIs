"use client";

export interface QueuedSpeechItem {
  speakerId: string;
  speakerName: string;
  caption: string;
  audioWavBase64: string;
  durationSec: number;
}

/**
 * Sequential Web Audio playback queue with real-time volume metering and instant barge-in stop.
 */
export class AudioSpeechQueue {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: QueuedSpeechItem[] = [];
  private playing = false;
  private cancelled = false;
  private rafId: number | null = null;

  public onStateChange?: (state: {
    speakerId: string | null;
    speakerName: string | null;
    caption: string;
    level: number;
  }) => void;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public enqueue(item: QueuedSpeechItem): void {
    this.cancelled = false;
    this.queue.push(item);
    if (!this.playing) {
      void this.pump();
    }
  }

  public stopAll(): void {
    this.cancelled = true;
    this.queue = [];
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.currentSource) {
      try {
        this.currentSource.stop();
      } catch {
        // already stopped
      }
      this.currentSource.disconnect();
      this.currentSource = null;
    }
    this.stopMeter();
    this.playing = false;
    this.onStateChange?.({ speakerId: null, speakerName: null, caption: "", level: 0 });
  }

  private startMeter(speakerId: string, speakerName: string, caption: string): void {
    this.stopMeter();
    const analyser = this.analyser;
    if (!analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      if (!this.playing || this.cancelled) return;
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.min(1, Math.sqrt(sum / data.length) * 3.5);
      this.onStateChange?.({ speakerId, speakerName, caption, level: rms });
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopMeter(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private async pump(): Promise<void> {
    this.playing = true;
    while (this.queue.length > 0 && !this.cancelled) {
      const next = this.queue.shift()!;
      this.onStateChange?.({
        speakerId: next.speakerId,
        speakerName: next.speakerName,
        caption: next.caption,
        level: 0.4,
      });

      if (!next.audioWavBase64) {
        // Fallback timing if TTS weights are not downloaded yet (captions still display).
        await new Promise<void>((resolve) => {
          this.fallbackTimer = setTimeout(resolve, Math.max(900, next.durationSec * 1000));
        });
        continue;
      }

      try {
        const ctx = this.ensureContext();
        const binStr = atob(next.audioWavBase64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) {
          bytes[i] = binStr.charCodeAt(i);
        }
        const audioBuf = await ctx.decodeAudioData(bytes.buffer.slice(0));
        if (this.cancelled) break;

        await new Promise<void>((resolve) => {
          const src = ctx.createBufferSource();
          src.buffer = audioBuf;
          src.connect(this.analyser!);
          this.currentSource = src;
          this.startMeter(next.speakerId, next.speakerName, next.caption);
          src.onended = () => {
            this.stopMeter();
            if (this.currentSource === src) {
              this.currentSource = null;
            }
            resolve();
          };
          src.start();
        });
      } catch {
        // Continue queue if a single chunk fails to decode
      }
    }

    this.playing = false;
    this.stopMeter();
    this.onStateChange?.({ speakerId: null, speakerName: null, caption: "", level: 0 });
  }
}

/**
 * Downsample Float32 audio from AudioContext sampleRate to 16 kHz mono PCM16 WAV base64.
 */
export function encodeWav16kBase64(samples: Float32Array, inputSampleRate: number): string {
  const targetRate = 16000;
  const ratio = inputSampleRate / targetRate;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const pcm16 = new Int16Array(outLen);

  for (let i = 0; i < outLen; i++) {
    const idx = Math.min(samples.length - 1, Math.floor(i * ratio));
    const clamped = Math.max(-1, Math.min(1, samples[idx]));
    pcm16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }

  const byteLen = pcm16.length * 2;
  const buf = new ArrayBuffer(44 + byteLen);
  const view = new DataView(buf);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + byteLen, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, byteLen, true);

  let offset = 44;
  for (let i = 0; i < pcm16.length; i++, offset += 2) {
    view.setInt16(offset, pcm16[i], true);
  }

  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
