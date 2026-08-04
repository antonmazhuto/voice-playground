export class PlaybackQueue {
  private ctx: AudioContext | null = null;
  private nextStartTime = 0;
  private scheduled: AudioBufferSourceNode[] = [];
  private activeGenerationId: string | null = null;

  startGeneration(generationId: string): void {
    this.activeGenerationId = generationId;
    this.nextStartTime = 0;
  }

  enqueuePcm16(buffer: ArrayBuffer, generationId: string): void {
    if (generationId !== this.activeGenerationId) return;

    const ctx = this.ensureContext();
    const int16 = new Int16Array(buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i]! / 0x8000;
    }

    const audioBuffer = ctx.createBuffer(1, float32.length, ctx.sampleRate);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const startAt = Math.max(this.nextStartTime, ctx.currentTime);
    source.start(startAt);
    this.nextStartTime = startAt + audioBuffer.duration;
    this.scheduled.push(source);
  }

  // Returns the generationId that was cancelled, or null if nothing was playing.
  cancel(): string | null {
    const cancelled = this.activeGenerationId;
    for (const source of this.scheduled) {
      try {
        source.stop();
      } catch {
        // source already finished — safe to ignore
      }
    }
    this.scheduled = [];
    this.activeGenerationId = null;
    this.nextStartTime = 0;
    return cancelled;
  }

  dispose(): void {
    this.cancel();
    this.ctx?.close();
    this.ctx = null;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  }
}
