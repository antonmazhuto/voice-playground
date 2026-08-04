export type ServerMessage =
  | { type: 'generation_start'; generationId: string }
  | { type: 'audio_chunk'; generationId: string }
  | { type: 'generation_end'; generationId: string };

export type ClientMessage =
  | { type: 'voice_end' }
  | { type: 'abort'; generationId: string };

export const WS_URL = 'ws://localhost:8080';
