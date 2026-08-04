# voice-playground

A small PoC for the audio pipeline behind interruptible voice assistants:
`getUserMedia → AudioWorklet → WebSocket → VAD → barge-in → PCM playback`.

I built this to get hands-on with browser real-time audio — mic capture, PCM
chunking in an AudioWorklet, streaming both ways over WebSocket, energy-based
VAD, and barge-in (stop playback the instant the user starts talking again).

The server has no real STT/LLM/TTS — it just echoes back whatever you said, so
the audio pipeline can be exercised end-to-end without any API keys. The
barge-in/playback logic doesn't care where the audio comes from, so swapping
the echo for a real Whisper/LLM/TTS pipeline is a server-side change, not a
client one.

## What's here

- Mic capture via `getUserMedia` (echo cancellation / noise suppression constraints)
- `AudioWorklet` for PCM chunking (Float32 → Int16, 20ms frames, transferable buffers — no deprecated `ScriptProcessorNode`)
- WebSocket streaming, binary audio both directions, typed JSON headers for metadata
- RMS-based VAD with two thresholds: end-of-utterance and barge-in
- Barge-in: stops all scheduled sources, invalidates the current `generationId` so late chunks get dropped, sends abort to the server
- Playback queue scheduled via `AudioContext.currentTime` to avoid seams between chunks

## What's intentionally missing

No real STT/LLM/TTS (mocked as echo), no WebRTC (WebSocket only), no ML-based
VAD (plain RMS threshold), no tests, no reconnect handling, no real AEC beyond
browser constraints. Cut to keep the scope to "prove out the audio mechanics,"
not "ship a product."

## Project layout

```
src/
  useVoiceSession.ts   orchestrator hook — ws + capture + playback + VAD
  protocol.ts          shared WS message types
  audio/
    capture.ts         getUserMedia + AudioWorklet wiring
    playback.ts         chunk queue with barge-in cancellation
    vad.ts              VAD state machine

public/pcm-processor.js   AudioWorkletProcessor

voice-playground-server/server.ts   ws server, echoes recorded audio back
```

## Running it

```
cd voice-playground-server && pnpm install && pnpm dev   # ws://localhost:8080
pnpm install && pnpm dev                                  # http://localhost:5173
```

Press Start, talk, pause — it'll echo your phrase back. Start talking while it's
playing and it cuts off mid-word.

Tune sensitivity in `VAD_CONFIG` inside `useVoiceSession.ts` if the mic/room is noisy.
