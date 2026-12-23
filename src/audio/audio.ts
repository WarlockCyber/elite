// Звук и музыка Elite 3 (Web Audio). Синтезированные эффекты и ситуативные темы.
// Внешние треки: положите файлы в src/assets/audio/ с именами
// title / space / combat / station (.ogg, .mp3, .m4a, .opus или .wav).
// Найденный файл заменит синтезированную тему этого режима и будет играть
// в цикле через musicGain; если файла нет — играет синтез.

export type MusicMode = 'title' | 'space' | 'combat' | 'station' | 'none';

interface TrackDef {
  bpm: number;
  steps: number;
  bass: number[]; // MIDI-ноты на шаг (0 = пауза)
  arp: number[];
  pad: number[][]; // аккорды по 4 шага
  lead?: number[];
  leadType?: OscillatorType;
}

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

// Простые «треки» по ситуациям. Сюда позже можно подставить загруженные файлы.
const TRACKS: Record<Exclude<MusicMode, 'none'>, TrackDef> = {
  title: {
    bpm: 84,
    steps: 64,
    bass: [33, 0, 0, 0, 33, 0, 0, 0, 36, 0, 0, 0, 36, 0, 0, 0, 40, 0, 0, 0, 40, 0, 0, 0, 38, 0, 0, 0, 38, 0, 0, 0,
      33, 0, 0, 0, 33, 0, 0, 0, 36, 0, 0, 0, 36, 0, 0, 0, 41, 0, 0, 0, 41, 0, 0, 0, 40, 0, 0, 0, 40, 0, 0, 0],
    arp: [69, 76, 72, 76, 69, 76, 72, 76, 72, 79, 76, 79, 72, 79, 76, 79, 76, 83, 79, 83, 76, 83, 79, 83, 74, 81, 77, 81, 74, 81, 77, 81,
      69, 76, 72, 76, 69, 76, 72, 76, 72, 79, 76, 79, 72, 79, 76, 79, 77, 84, 81, 84, 77, 84, 81, 84, 76, 83, 79, 83, 76, 83, 79, 83],
    pad: [[57, 60, 64, 69], [60, 64, 67, 72], [64, 67, 71, 76], [62, 65, 69, 74]],
    lead: [0, 0, 0, 0, 0, 0, 76, 0, 0, 0, 0, 0, 74, 0, 72, 0, 0, 0, 0, 0, 0, 0, 79, 0, 0, 0, 0, 0, 76, 0, 74, 0,
      0, 0, 0, 0, 0, 0, 76, 0, 0, 0, 0, 0, 79, 0, 81, 0, 0, 0, 0, 0, 0, 0, 84, 0, 0, 0, 0, 0, 81, 0, 79, 0],
    leadType: 'triangle',
  },
  space: {
    bpm: 96,
    steps: 64,
    bass: [36, 0, 0, 0, 0, 0, 36, 0, 39, 0, 0, 0, 0, 0, 39, 0, 41, 0, 0, 0, 0, 0, 41, 0, 36, 0, 0, 0, 0, 0, 36, 0,
      36, 0, 0, 0, 0, 0, 36, 0, 43, 0, 0, 0, 0, 0, 43, 0, 41, 0, 0, 0, 0, 0, 41, 0, 39, 0, 0, 0, 0, 0, 39, 0],
    arp: [72, 0, 75, 0, 79, 0, 75, 0, 75, 0, 78, 0, 82, 0, 78, 0, 77, 0, 81, 0, 84, 0, 81, 0, 72, 0, 75, 0, 79, 0, 75, 0,
      72, 0, 79, 0, 84, 0, 79, 0, 79, 0, 82, 0, 86, 0, 82, 0, 77, 0, 81, 0, 84, 0, 81, 0, 75, 0, 78, 0, 82, 0, 78, 0],
    pad: [[48, 55, 60, 64], [51, 58, 63, 67], [53, 60, 65, 69], [48, 55, 60, 64]],
    lead: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 79, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 81, 0, 0, 0, 79, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 84, 0, 0, 0, 81, 0, 0, 0, 79, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    leadType: 'sine',
  },
  combat: {
    bpm: 138,
    steps: 64,
    bass: [33, 33, 0, 33, 36, 36, 0, 36, 40, 40, 0, 40, 38, 38, 0, 38,
      33, 33, 0, 33, 36, 36, 0, 36, 41, 41, 0, 41, 40, 40, 0, 40,
      33, 33, 0, 33, 36, 36, 0, 36, 40, 40, 0, 40, 38, 38, 0, 38,
      33, 33, 0, 33, 36, 36, 0, 36, 41, 41, 0, 41, 40, 40, 0, 40],
    arp: [69, 72, 76, 72, 69, 72, 76, 72, 72, 75, 79, 75, 72, 75, 79, 75,
      76, 79, 83, 79, 76, 79, 83, 79, 74, 77, 81, 77, 74, 77, 81, 77,
      69, 72, 76, 72, 69, 72, 76, 72, 72, 75, 79, 75, 72, 75, 79, 75,
      77, 80, 84, 80, 77, 80, 84, 80, 76, 79, 83, 79, 76, 79, 83, 79],
    pad: [[45, 52, 57, 60], [48, 55, 60, 64], [52, 59, 64, 67], [50, 57, 62, 66]],
    lead: [0, 0, 81, 0, 0, 81, 0, 84, 0, 0, 81, 0, 79, 0, 0, 0,
      0, 0, 84, 0, 0, 84, 0, 87, 0, 0, 84, 0, 83, 0, 0, 0,
      0, 0, 81, 0, 0, 81, 0, 84, 0, 0, 86, 0, 84, 0, 0, 0,
      0, 0, 86, 0, 0, 86, 0, 89, 0, 0, 87, 0, 84, 0, 0, 0],
    leadType: 'sawtooth',
  },
  station: {
    bpm: 76,
    steps: 64,
    bass: [36, 0, 0, 0, 0, 0, 0, 0, 43, 0, 0, 0, 0, 0, 0, 0, 41, 0, 0, 0, 0, 0, 0, 0, 38, 0, 0, 0, 0, 0, 0, 0,
      36, 0, 0, 0, 0, 0, 0, 0, 43, 0, 0, 0, 0, 0, 0, 0, 45, 0, 0, 0, 0, 0, 0, 0, 41, 0, 0, 0, 0, 0, 0, 0],
    arp: [72, 0, 0, 76, 79, 0, 76, 0, 74, 0, 0, 77, 81, 0, 77, 0, 72, 0, 0, 76, 79, 0, 76, 0, 74, 0, 0, 79, 83, 0, 79, 0,
      72, 0, 0, 76, 79, 0, 76, 0, 74, 0, 0, 79, 84, 0, 79, 0, 76, 0, 0, 81, 84, 0, 81, 0, 77, 0, 0, 81, 84, 0, 81, 0],
    pad: [[48, 55, 60, 64], [50, 57, 62, 65], [52, 59, 64, 67], [53, 60, 65, 69]],
    lead: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    leadType: 'sine',
  },
};

// Прямые ссылки на треки (URL) — переопределяют поиск файлов в src/assets/audio/.
// Например: { space: './audio/space.ogg' } из public/audio/space.ogg.
export const TRACK_SOURCES: Partial<Record<MusicMode, string>> = {};

// Файлы треков подключаются сборщиком: отсутствующие файлы не запрашиваются
// и не дают 404 в консоли.
const TRACK_FILES = import.meta.glob('../assets/audio/*.{ogg,mp3,m4a,opus,wav}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const TRACK_EXTENSIONS = ['ogg', 'opus', 'mp3', 'm4a', 'wav'];

/** URL файла трека для режима: TRACK_SOURCES или src/assets/audio/<mode>.<ext>. */
export function findTrackUrl(mode: MusicMode): string | null {
  if (mode === 'none') return null;
  const direct = TRACK_SOURCES[mode];
  if (direct) return direct;
  for (const ext of TRACK_EXTENSIONS) {
    const want = `${mode}.${ext}`;
    for (const [path, url] of Object.entries(TRACK_FILES)) {
      if (path.toLowerCase().endsWith('/' + want)) return url;
    }
  }
  return null;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  musicGain: GainNode | null = null;
  sfxGain: GainNode | null = null;
  mode: MusicMode = 'none';
  nextStepTime = 0;
  currentStep = 0;
  schedulerId: number | null = null;
  enabled = true;
  musicEnabled = true;
  // Воспроизведение файловых треков (замена синтеза для режима)
  audioEl: HTMLAudioElement | null = null;
  mediaNode: MediaElementAudioSourceNode | null = null;
  fileMode: MusicMode | null = null;
  fileUrl: string | null = null;
  /** Прямое воспроизведение HTMLAudioElement (file://: Web Audio не читает такие файлы из-за CORS). */
  directFile = false;
  failedModes = new Set<MusicMode>();

  ensure(): void {
    if (this.ctx) return;
    const Ctor = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.38;
    this.musicGain.connect(this.master);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.55;
    this.sfxGain.connect(this.master);
  }

  resume(): void {
    this.ensure();
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    // Автозапуск файлового трека мог быть отклонён до жеста пользователя — повторяем.
    if (this.audioEl && this.fileMode && this.audioEl.paused) {
      const p = this.audioEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.05);
    }
    if (this.directFile && this.audioEl) this.audioEl.muted = !on;
  }

  setMusicMode(mode: MusicMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.currentStep = 0;
    this.stopSynth();
    this.stopFile();
    if (mode === 'none' || !this.enabled) return;
    this.ensure();
    if (!this.ctx) return;
    if (this.startFile(mode)) return;
    this.startSynth();
  }

  private startSynth(): void {
    if (!this.ctx || this.schedulerId !== null) return;
    this.nextStepTime = this.ctx.currentTime + 0.1;
    this.schedulerId = window.setInterval(() => this.schedule(), 60);
  }

  private stopSynth(): void {
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
  }

  private startFile(mode: MusicMode): boolean {
    if (!this.ctx || !this.musicGain || this.failedModes.has(mode)) return false;
    const url = findTrackUrl(mode);
    if (!url) return false;
    if (!this.audioEl) {
      const el = new Audio();
      el.loop = true;
      el.preload = 'auto';
      this.audioEl = el;
      // По протоколу file:// (автономная сборка без сервера) Web Audio не может
      // читать локальные файлы из-за CORS — играем трек напрямую через <audio>.
      if (window.location.protocol === 'file:') {
        this.directFile = true;
        el.volume = 0.2;
      } else {
        try {
          this.mediaNode = this.ctx.createMediaElementSource(el);
          this.mediaNode.connect(this.musicGain);
        } catch {
          this.failedModes.add(mode);
          return false;
        }
      }
    }
    const el = this.audioEl;
    el.onerror = () => {
      this.failedModes.add(mode);
      if (this.mode === mode) {
        this.stopFile();
        this.startSynth();
      }
    };
    this.fileMode = mode;
    if (this.fileUrl !== url) {
      this.fileUrl = url;
      el.src = url;
    }
    try { el.currentTime = 0; } catch { /* метаданные ещё не загружены */ }
    const p = el.play();
    if (p && typeof p.catch === 'function') p.catch(() => { /* до жеста — resume() повторит */ });
    return true;
  }

  private stopFile(): void {
    this.fileMode = null;
    if (this.audioEl) this.audioEl.pause();
  }

  private schedule(): void {
    if (!this.ctx || this.mode === 'none' || !this.musicEnabled) return;
    const track = TRACKS[this.mode];
    const stepDur = 60 / track.bpm / 4; // 16-е
    while (this.nextStepTime < this.ctx.currentTime + 0.25) {
      this.scheduleStep(track, this.currentStep, this.nextStepTime, stepDur);
      this.currentStep = (this.currentStep + 1) % track.steps;
      this.nextStepTime += stepDur;
    }
  }

  private note(freq: number, time: number, dur: number, type: OscillatorType, vol: number, dest: AudioNode, detune = 0): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = detune;
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + Math.max(0.05, dur));
    osc.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }

  private scheduleStep(track: TrackDef, step: number, time: number, stepDur: number): void {
    if (!this.musicGain) return;
    const bass = track.bass[step % track.bass.length];
    if (bass) this.note(midi(bass), time, stepDur * 3.2, 'triangle', 0.28, this.musicGain);
    const arp = track.arp[step % track.arp.length];
    if (arp) this.note(midi(arp), time, stepDur * 1.4, 'square', 0.055, this.musicGain, 4);
    if (track.lead) {
      const lead = track.lead[step % track.lead.length];
      if (lead) this.note(midi(lead), time, stepDur * 3.5, track.leadType ?? 'sine', 0.09, this.musicGain, -3);
    }
    if (step % 16 === 0) {
      const chord = track.pad[Math.floor(step / 16) % track.pad.length];
      for (const n of chord) {
        this.note(midi(n), time, stepDur * 15, 'sine', 0.035, this.musicGain, -7);
        this.note(midi(n), time, stepDur * 15, 'sine', 0.035, this.musicGain, 7);
      }
    }
    // лёгкая перкуссия
    if (step % 4 === 0) this.noise(time, 0.035, 0.05, 180, this.musicGain);
    if (step % 8 === 4) this.noise(time, 0.06, 0.09, 1400, this.musicGain);
  }

  private noise(time: number, dur: number, vol: number, filterFreq: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const gain = this.ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(time);
  }

  playSfx(name: string): void {
    if (!this.enabled) return;
    this.ensure();
    if (!this.ctx || !this.sfxGain) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const t = this.ctx.currentTime;
    const g = this.sfxGain;
    switch (name) {
      case 'laser':
      case 'enemyLaser': {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        const f0 = name === 'laser' ? 1200 : 700;
        osc.frequency.setValueAtTime(f0, t);
        osc.frequency.exponentialRampToValueAtTime(140, t + 0.16);
        gain.gain.setValueAtTime(0.22, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(gain); gain.connect(g);
        osc.start(t); osc.stop(t + 0.2);
        break;
      }
      case 'explosion':
      case 'blast':
      case 'hit': {
        const dur = name === 'explosion' ? 0.55 : 0.16;
        this.noise(t, dur, name === 'explosion' ? 0.6 : 0.35, name === 'explosion' ? 900 : 500, g);
        if (name === 'explosion') {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(120, t);
          osc.frequency.exponentialRampToValueAtTime(35, t + 0.4);
          gain.gain.setValueAtTime(0.5, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
          osc.connect(gain); gain.connect(g);
          osc.start(t); osc.stop(t + 0.55);
        }
        break;
      }
      case 'missile': {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, t);
        osc.frequency.exponentialRampToValueAtTime(880, t + 0.35);
        gain.gain.setValueAtTime(0.18, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
        osc.connect(gain); gain.connect(g);
        osc.start(t); osc.stop(t + 0.45);
        break;
      }
      case 'jump':
      case 'arrive':
      case 'launch':
      case 'dock':
      case 'docked':
      case 'escape': {
        const notes = name === 'jump' ? [220, 330, 440, 660, 880]
          : name === 'arrive' ? [520, 780, 1040]
          : name === 'docked' ? [440, 550, 660, 880]
          : [330, 440, 550, 660];
        notes.forEach((f, i) => {
          this.note(f, t + i * 0.07, 0.18, 'triangle', 0.18, g);
        });
        break;
      }
      case 'ecm':
      case 'bomb': {
        this.noise(t, 0.5, 0.45, name === 'bomb' ? 400 : 2200, g);
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(name === 'bomb' ? 70 : 1800, t);
        osc.frequency.exponentialRampToValueAtTime(name === 'bomb' ? 30 : 200, t + 0.45);
        gain.gain.setValueAtTime(0.16, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
        osc.connect(gain); gain.connect(g);
        osc.start(t); osc.stop(t + 0.55);
        break;
      }
      case 'lock':
      case 'ok':
      case 'trade':
      case 'buy':
      case 'beep': {
        const f = name === 'lock' ? 1100 : name === 'trade' || name === 'buy' ? 760 : 640;
        this.note(f, t, 0.09, 'square', 0.12, g);
        this.note(f * 1.25, t + 0.06, 0.1, 'square', 0.1, g);
        break;
      }
      case 'error': {
        this.note(180, t, 0.16, 'square', 0.14, g);
        this.note(140, t + 0.08, 0.16, 'square', 0.12, g);
        break;
      }
      case 'jEnter':
      case 'jExit': {
        const up = name === 'jEnter';
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(up ? 160 : 1200, t);
        osc.frequency.exponentialRampToValueAtTime(up ? 1200 : 140, t + 0.35);
        gain.gain.setValueAtTime(0.14, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        osc.connect(gain); gain.connect(g);
        osc.start(t); osc.stop(t + 0.46);
        this.noise(t, 0.35, 0.18, up ? 1600 : 700, g);
        break;
      }
      case 'scoop': {
        this.note(520, t, 0.08, 'sine', 0.12, g);
        this.note(780, t + 0.05, 0.1, 'sine', 0.1, g);
        break;
      }
      case 'alarm': {
        // Двухтональная сирена угрозы столкновения.
        for (let i = 0; i < 2; i++) {
          const tt = t + i * 0.16;
          this.note(880, tt, 0.07, 'square', 0.11, g);
          this.note(660, tt + 0.07, 0.07, 'square', 0.11, g);
        }
        break;
      }
      default:
        break;
    }
  }
}
