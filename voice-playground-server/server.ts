import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '../src/protocol.ts';

const PORT = 8080;
const CHUNK_DELAY_MS = 15;

const wss = new WebSocketServer({ port: PORT });

wss.on('connection', (ws) => {
  console.log('Client connected');

  let recordedChunks: Buffer[] = [];
  let activeGenerationId: string | null = null;
  let abortRequested = false;

  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      recordedChunks.push(data as Buffer);
      return;
    }

    const message = parseClientMessage(data.toString());
    if (!message) return;

    if (message.type === 'voice_end') {
      const chunks = recordedChunks;
      recordedChunks = [];
      startEchoResponse(chunks);
    } else if (message.type === 'abort') {
      abortRequested = true;
      console.log('Abort requested:', message.generationId);
    }
  });

  ws.on('close', () => {
    // Cancel any in-flight generation so its setTimeout loop exits.
    activeGenerationId = null;
    abortRequested = true;
    console.log('Client disconnected');
  });

  function startEchoResponse(chunks: Buffer[]) {
    if (chunks.length === 0) {
      console.log('Nothing recorded, skipping response');
      return;
    }

    const generationId = randomUUID();
    activeGenerationId = generationId;
    abortRequested = false;

    console.log(`Starting echo response ${generationId} (${chunks.length} chunks)`);
    sendServer(ws, { type: 'generation_start', generationId });

    let index = 0;
    const sendNextChunk = () => {
      if (abortRequested || activeGenerationId !== generationId) {
        console.log('Generation stopped/superseded:', generationId);
        return;
      }
      if (index >= chunks.length) {
        sendServer(ws, { type: 'generation_end', generationId });
        console.log('Generation complete:', generationId);
        return;
      }

      sendServer(ws, { type: 'audio_chunk', generationId });
      ws.send(chunks[index]!);
      index++;
      setTimeout(sendNextChunk, CHUNK_DELAY_MS);
    };

    sendNextChunk();
  }
});

function parseClientMessage(raw: string): ClientMessage | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (isClientMessage(parsed)) return parsed;
  } catch {
    // fall through
  }
  console.warn('Ignoring malformed message:', raw);
  return null;
}

function isClientMessage(value: unknown): value is ClientMessage {
  if (typeof value !== 'object' || value === null) return false;
  const type = (value as { type?: unknown }).type;
  if (type === 'voice_end') return true;
  if (type === 'abort') return typeof (value as { generationId?: unknown }).generationId === 'string';
  return false;
}

function sendServer(ws: WebSocket, message: ServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

console.log(`WebSocket server running on ws://localhost:${PORT}`);
