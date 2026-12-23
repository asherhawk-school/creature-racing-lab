/** Small sounds made in code, so there are no files to load. */
type Sound = 'tick' | 'go' | 'fall' | 'finish' | 'win' | 'sad' | 'pop' | 'improve';

const KEY = 'creature-lab-muted';
let context: AudioContext | null = null;
let muted = read();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === 'yes';
  } catch {
    return false; // Storage may be switched off. Sound still works.
  }
}

export const isMuted = (): boolean => muted;

export function setMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(KEY, value ? 'yes' : 'no');
  } catch { /* It will simply not be remembered. */ }
}

function note(c: AudioContext, at: number, from: number, to: number, length: number, volume: number, type: OscillatorType = 'triangle'): void {
  const tone = c.createOscillator();
  const gain = c.createGain();
  tone.type = type;
  tone.frequency.setValueAtTime(from, at);
  tone.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  tone.connect(gain).connect(c.destination);
  tone.start(at);
  tone.stop(at + length + 0.02);
}

/** A burst of soft noise: a thud when short, a cheering crowd when long. */
function noise(c: AudioContext, at: number, length: number, volume: number, pitch: number, swell: number): void {
  const buffer = c.createBuffer(1, Math.ceil(c.sampleRate * length), c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = c.createBufferSource();
  source.buffer = buffer;
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = pitch;
  filter.Q.value = 0.8;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + swell);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  source.connect(filter).connect(gain).connect(c.destination);
  source.start(at);
}

export function play(sound: Sound): void {
  if (muted) return;
  try {
    context ??= new AudioContext();
    // Browsers keep sound off until the player has clicked somewhere.
    if (context.state === 'suspended') void context.resume();
    const c = context;
    const t = c.currentTime + 0.01;
    switch (sound) {
      case 'tick': note(c, t, 440, 440, 0.12, 0.12); break;
      case 'go': note(c, t, 880, 880, 0.35, 0.14); break;
      case 'pop': note(c, t, 320, 520, 0.07, 0.07); break;
      case 'fall':
        note(c, t, 330, 90, 0.4, 0.08, 'sawtooth');
        noise(c, t + 0.32, 0.18, 0.16, 140, 0.01);
        break;
      case 'finish': note(c, t, 660, 990, 0.18, 0.1); break;
      case 'improve': [523, 784].forEach((f, i) => note(c, t + i * 0.09, f, f, 0.2, 0.07)); break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => note(c, t + i * 0.12, f, f, i === 3 ? 0.6 : 0.2, 0.12));
        noise(c, t, 2.2, 0.07, 1100, 0.5);
        break;
      case 'sad': [392, 370, 349, 294].forEach((f, i) => note(c, t + i * 0.22, f, i === 3 ? f * 0.85 : f, i === 3 ? 0.7 : 0.24, 0.08)); break;
    }
  } catch { /* No sound card, or sound is blocked. The game goes on. */ }
}
