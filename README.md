# voice-playground

A minimal PoC for the audio pipeline behind two-way voice assistants:
`getUserMedia → AudioWorklet → WebSocket → VAD → barge-in → PCM playback`.

The goal is to demonstrate the browser-side mechanics that make an interruptible
voice UX feel responsive — not to ship a full assistant. STT / LLM / TTS are out
of scope; the server echoes recorded audio back so the barge-in and playback
paths can be exercised end-to-end.

## What this demonstrates

- **Mic capture** via `getUserMedia` with `echoCancellation` + `noiseSuppression` constraints.
- **`AudioWorklet` PCM pipeline** — Float32 → 20 ms Int16 frames (no deprecated `ScriptProcessorNode`), streamed with transferable `ArrayBuffer`s.
- **WebSocket streaming** — mic frames go up as binary; TTS chunks come back as binary interleaved with typed JSON headers.
- **Energy-based VAD** on per-quantum RMS, with two thresholds:
  - `silenceFramesToEnd` — end-of-utterance detection while `listening`.
  - `speechFramesForBargeIn` — barge-in trigger while `speaking`.
- **Barge-in** — the moment the VAD sees the user speaking during playback:
  1. `AudioBufferSourceNode.stop()` on every scheduled source (silences the current TTS immediately),
  2. the current `generationId` is invalidated locally so any late chunks in flight are dropped,
  3. an `abort` message goes to the server so it stops emitting further chunks.
- **Playback queue** — TTS chunks are decoded to Float32 and scheduled with
  `AudioContext.currentTime`-based start times to avoid seams between chunks.

## What this does *not* do (on purpose)

Cut from scope to keep the PoC focused on the audio pipeline:

- **No STT / LLM / TTS integration.** The server is an echo; it replays recorded audio as the "response". The barge-in / playback / generation-id logic is source-agnostic — swapping the mock for real Whisper + OpenRouter + streaming TTS is a change in the server, not the pipeline.
- **No WebRTC.** WebSocket is the transport. For lower-latency production paths (SRTP/DTLS, congestion control) WebRTC would be added alongside.
- **No ML VAD.** Simple energy-based detector; adaptive noise-floor and Silero-style models are the natural next step.
- **No tests.**
- **No reconnect / backpressure.** One-shot session; if the socket dies you press Start again.
- **Echo cancellation** is done through `getUserMedia` constraints only — no custom AEC.

## Architecture

```
Browser                                         Server (Node + ws)
────────────────────────────────────────────    ────────────────────
mic ─► getUserMedia                              WebSocket :8080
        │
        ▼
     AudioContext ─► AnalyserNode ─► viz         on binary  → recordedChunks.push
        │
        ▼
     AudioWorkletNode (pcm-processor.js)
        │  rms   ─────► VAD ──► voice_end / barge-in
        │
        └─ pcm  (Int16, 20ms) ─── binary ───► ws.send
                                                  │
                                                  ▼
                                            'voice_end' ─► startEchoResponse()
                                                              │
                                                              ▼
                                                        generation_start (JSON)
                                                        audio_chunk (JSON) + <binary>
                                                        audio_chunk (JSON) + <binary>
                                                        ...
                                                        generation_end (JSON)
        ◄──────────────────────────────────────────────────────────┘
     PlaybackQueue.enqueuePcm16
        │
        └─► AudioBufferSourceNode(s) scheduled via AudioContext.currentTime

     PlaybackQueue.cancel()  ◄── VAD barge-in
        │
        └─► every scheduled source .stop()
        └─► send { type:'abort', generationId } to server
```

## WebSocket protocol

Shared types live in [`src/protocol.ts`](src/protocol.ts).

| Direction         | Type                | Payload                                     |
| ----------------- | ------------------- | ------------------------------------------- |
| Client → server   | binary              | Int16 PCM frame (20 ms, 48 kHz mono)        |
| Client → server   | `voice_end`         | end of user utterance, ask for a response   |
| Client → server   | `abort`             | `{ generationId }` — barge-in on this gen   |
| Server → client   | `generation_start`  | `{ generationId }` — playback session opens |
| Server → client   | `audio_chunk`       | `{ generationId }` — next binary belongs to |
| Server → client   | binary              | Int16 PCM frame                             |
| Server → client   | `generation_end`    | `{ generationId }`                          |

Every audio binary is preceded by an `audio_chunk` JSON header so the client knows
which `generationId` the frame belongs to (barge-in invalidates stale chunks).

## Project layout

```
src/
  App.tsx              UI shell — Start / Stop / Trigger response / RMS readout / viz
  useVoiceSession.ts   Orchestrator hook: WS + capture + playback + VAD
  FrequencyBars.tsx    <canvas> visualisation bound to an AnalyserNode
  protocol.ts          WS message types (shared with server)
  audio/
    capture.ts         getUserMedia + AudioWorklet wiring
    playback.ts        Int16 chunk queue with barge-in cancellation
    vad.ts             Pure VAD state machine (frame counting)

public/
  pcm-processor.js     AudioWorkletProcessor (Float32 → Int16, per-quantum RMS)

voice-playground-server/
  server.ts            ws server that echoes recorded audio back as "TTS"
```

## Getting started

Requires Node 20+ and pnpm.

```bash
# 1. Server
cd voice-playground-server
pnpm install
pnpm dev            # ws://localhost:8080

# 2. Client (in another terminal, from repo root)
pnpm install
pnpm dev            # http://localhost:5173
```

Open the client, press **Start**, grant mic access, and talk. Pause and the server
will echo your phrase back. Start speaking while it echoes — playback stops mid-word.

The **Trigger response** button forces a `voice_end` if the VAD is too conservative
for your environment (useful when tuning `VAD_CONFIG`).

## Tuning

`VAD_CONFIG` in [`src/useVoiceSession.ts`](src/useVoiceSession.ts):

- `threshold` — RMS gate. Raise in noisy rooms; lower for quiet mics.
- `silenceFramesToEnd` — how many quiet frames (~128 samples each) end the utterance.
- `speechFramesForBargeIn` — how many loud frames during playback trigger barge-in.
  Lower = snappier interrupt, more sensitive to coughs / feedback loops.

## Next steps if this were going to production

- Real STT / LLM / TTS behind the same WS contract — barge-in already works because playback is source-agnostic.
- Silero / WebRTC VAD with adaptive noise floor.
- Playback via ring-buffer AudioWorklet instead of `AudioBufferSourceNode` queue — lower latency, less scheduling drift.
- WebRTC transport for the mic path.
- Reconnect + backpressure + heartbeat.
- Real AEC (WebRTC AEC3 or Krisp/RNNoise) — the `getUserMedia` constraints alone are not enough on some devices.
- Playwright coverage for the Start/Stop/barge-in flows.
