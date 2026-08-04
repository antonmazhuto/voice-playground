import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, ServerMessage } from './protocol';
import { WS_URL } from './protocol';
import { createCapture, type CaptureHandle, type WorkletMessage } from './audio/capture';
import { PlaybackQueue } from './audio/playback';
import { createVad, type Phase, type Vad } from './audio/vad';

const VAD_CONFIG = {
  threshold: 0.02,
  silenceFramesToEnd: 40,
  speechFramesForBargeIn: 6,
};

function send(ws: WebSocket, message: ClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

export interface VoiceSession {
  isRecording: boolean;
  rms: number;
  analyser: AnalyserNode | null;
  start(): Promise<void>;
  stop(): void;
  triggerResponse(): void;
}

export function useVoiceSession(): VoiceSession {
  const [isRecording, setIsRecording] = useState(false);
  const [rms, setRms] = useState(0);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const captureRef = useRef<CaptureHandle | null>(null);
  const playbackRef = useRef<PlaybackQueue | null>(null);
  const vadRef = useRef<Vad | null>(null);
  const phaseRef = useRef<Phase>('idle');

  const stop = useCallback(() => {
    captureRef.current?.stop();
    captureRef.current = null;
    playbackRef.current?.dispose();
    playbackRef.current = null;
    wsRef.current?.close();
    wsRef.current = null;
    vadRef.current?.reset();
    vadRef.current = null;
    phaseRef.current = 'idle';
    setAnalyser(null);
    setIsRecording(false);
    setRms(0);
  }, []);

  const start = useCallback(async () => {
    try {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;
      ws.binaryType = 'arraybuffer';

      await new Promise<void>((resolve, reject) => {
        ws.addEventListener('open', () => resolve(), { once: true });
        ws.addEventListener('error', () => reject(new Error('WebSocket error')), { once: true });
      });

      const playback = new PlaybackQueue();
      playbackRef.current = playback;

      // Binary frames belong to the generationId announced in the last audio_chunk header.
      let pendingGenerationId: string | null = null;

      ws.onmessage = (event) => {
        if (typeof event.data === 'string') {
          const msg = safeParse(event.data);
          if (!msg) return;

          if (msg.type === 'generation_start') {
            phaseRef.current = 'speaking';
            playback.startGeneration(msg.generationId);
          } else if (msg.type === 'audio_chunk') {
            pendingGenerationId = msg.generationId;
          } else if (msg.type === 'generation_end') {
            phaseRef.current = 'listening';
          }
          return;
        }

        if (event.data instanceof ArrayBuffer && pendingGenerationId) {
          playback.enqueuePcm16(event.data, pendingGenerationId);
        }
      };

      const vad = createVad(VAD_CONFIG, {
        onUserSpeechEnd() {
          if (phaseRef.current !== 'listening') return;
          phaseRef.current = 'idle';
          send(ws, { type: 'voice_end' });
        },
        onUserBargeIn() {
          const abortedId = playback.cancel();
          phaseRef.current = 'listening';
          if (abortedId) send(ws, { type: 'abort', generationId: abortedId });
        },
      });
      vadRef.current = vad;

      const capture = await createCapture();
      captureRef.current = capture;
      setAnalyser(capture.analyser);

      capture.workletNode.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
        const msg = event.data;
        if (msg.type === 'rms') {
          setRms(msg.value);
          vad.processFrame(msg.value, phaseRef.current);
        } else if (msg.type === 'pcm' && ws.readyState === WebSocket.OPEN) {
          ws.send(msg.data);
        }
      };

      phaseRef.current = 'listening';
      setIsRecording(true);
    } catch (err) {
      console.error('Failed to start voice session:', err);
      stop();
      alert('Не удалось запустить голосовую сессию. Проверь микрофон и запущенный сервер на ws://localhost:8080.');
    }
  }, [stop]);

  const triggerResponse = useCallback(() => {
    const ws = wsRef.current;
    if (!ws) return;
    send(ws, { type: 'voice_end' });
  }, []);

  useEffect(() => stop, [stop]);

  return { isRecording, rms, analyser, start, stop, triggerResponse };
}

function safeParse(raw: string): ServerMessage | null {
  try {
    return JSON.parse(raw) as ServerMessage;
  } catch {
    return null;
  }
}
