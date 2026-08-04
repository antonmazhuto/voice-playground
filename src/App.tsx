import { FrequencyBars } from './FrequencyBars';
import { useVoiceSession } from './useVoiceSession';

const VAD_THRESHOLD = 0.02;

function App() {
  const { isRecording, rms, analyser, start, stop, triggerResponse } = useVoiceSession();

  return (
    <div style={{ padding: 24, fontFamily: 'sans-serif', maxWidth: 720, margin: '0 auto' }}>
      <h1>Voice Playground</h1>
      <p style={{ marginBottom: 16 }}>
        RMS: {rms.toFixed(4)} {rms > VAD_THRESHOLD ? '🔊 speaking' : '🤫 silence'}
      </p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button onClick={isRecording ? stop : () => void start()}>
          {isRecording ? 'Stop' : 'Start'}
        </button>
        <button onClick={triggerResponse} disabled={!isRecording}>
          Trigger response
        </button>
      </div>

      <FrequencyBars analyser={analyser} />
    </div>
  );
}

export default App;
