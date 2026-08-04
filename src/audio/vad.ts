export type Phase = 'idle' | 'listening' | 'speaking';

export interface VadConfig {
  threshold: number;
  silenceFramesToEnd: number;
  speechFramesForBargeIn: number;
}

export interface VadCallbacks {
  onUserSpeechEnd: () => void;
  onUserBargeIn: () => void;
}

export interface Vad {
  processFrame(rms: number, phase: Phase): void;
  reset(): void;
}

export function createVad(config: VadConfig, callbacks: VadCallbacks): Vad {
  let silenceFrames = 0;
  let speechFrames = 0;
  let userSpeaking = false;

  return {
    processFrame(rms, phase) {
      const loud = rms > config.threshold;

      if (phase === 'listening') {
        if (loud) {
          userSpeaking = true;
          silenceFrames = 0;
        } else if (userSpeaking) {
          silenceFrames++;
          if (silenceFrames >= config.silenceFramesToEnd) {
            userSpeaking = false;
            silenceFrames = 0;
            callbacks.onUserSpeechEnd();
          }
        }
        return;
      }

      if (phase === 'speaking') {
        if (loud) {
          speechFrames++;
          if (speechFrames >= config.speechFramesForBargeIn) {
            speechFrames = 0;
            callbacks.onUserBargeIn();
          }
        } else {
          speechFrames = 0;
        }
      }
    },
    reset() {
      silenceFrames = 0;
      speechFrames = 0;
      userSpeaking = false;
    },
  };
}
