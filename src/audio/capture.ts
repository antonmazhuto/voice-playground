export interface CaptureHandle {
  audioContext: AudioContext;
  workletNode: AudioWorkletNode;
  analyser: AnalyserNode;
  stop(): void;
}

export type WorkletMessage =
  | { type: 'rms'; value: number }
  | { type: 'pcm'; data: Int16Array<ArrayBuffer> };

export async function createCapture(): Promise<CaptureHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
    },
  });

  const audioContext = new AudioContext();
  await audioContext.audioWorklet.addModule('/pcm-processor.js');

  const source = audioContext.createMediaStreamSource(stream);
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 256;
  source.connect(analyser);

  const workletNode = new AudioWorkletNode(audioContext, 'pcm-processor');
  source.connect(workletNode);

  return {
    audioContext,
    workletNode,
    analyser,
    stop() {
      stream.getTracks().forEach((t) => t.stop());
      void audioContext.close();
    },
  };
}
