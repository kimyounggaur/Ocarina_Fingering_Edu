/**
 * Ocarina voice for the fingering trainer — Web Audio API, no dependencies.
 *
 * A vessel flute is a Helmholtz resonator driven by an air jet, which gives the sound its character:
 *   tone    near-pure fundamental, harmonics far below it (two PeriodicWave layers: "body" + onset "edge")
 *   chiff   a broadband breath burst at the onset, then the resonance takes over
 *   breath  narrow-band noise around the pitch (jet turbulence shaped by the resonator) + a faint hiss
 *   pitch   flat scoop while pressure builds, slow random drift, delayed breath vibrato, a small fall at the end
 *   levels  the chart's breath level 1..5 sets loudness, brightness, noise and vibrato depth
 *
 * Every number is derived in voiceParameters(), a pure function, so it can be unit-tested without an
 * AudioContext. The class only turns those numbers into a Web Audio graph. It runs in a browser
 * AudioContext and in an OfflineAudioContext (used by render_audio.mjs / verify_audio.py).
 */

export const ENGINE_VERSION = 2;
export const MIDI_LOW = 69; // A4, lowest note of the 12-hole alto C ocarina chart
export const MIDI_HIGH = 88; // E6
export const DEFAULT_TUNING = 440;

/** RMS of the shared noise buffer; band-pass gains are derived from it. */
const NOISE_RMS = 0.5;

/**
 * The room is a short, damped impulse response mixed in quietly (about -20 dB under the dry tone). It is
 * generated from seeded noise at one fixed rate and resampled, so every device gets the same room.
 * ROOM_SEED was picked by an offline search: a random room has a ragged frequency response, and that
 * turns vibrato into a random amplitude wobble; this seed keeps it below about 7% on all 20 notes.
 */
const WET_GAIN = 0.055;
const ROOM_SECONDS = 0.4;
const ROOM_DECAY = 6.5; // amplitude falls by exp(-6.5) (-56 dB) over the impulse response
const ROOM_SEED = 0x524f5035;
const ROOM_MASTER_RATE = 48000;

/** Peak amplitude of the dry tone before the per-note trim. */
const BASE_LEVEL = 0.1058;

/**
 * Per-note loudness trim in dB for MIDI 69..88. Measured with verify_audio.py (BS.1770 K-weighted
 * loudness of the sustained tone) so that all 20 notes sound equally loud; re-run
 * `python verify_audio.py --calibrate` after changing the voice and paste the printed table here.
 */
export const LOUDNESS_TRIM_DB = [
  0.66, 0.98, 0.87, 0.79, 0.97, 0.74, 0.47, 0.54, 0.40, 0.26,
  -0.18, -0.24, 0.30, 0.01, -0.84, -0.53, -0.52, -1.31, -1.43, -1.94,
];

/** Voicing presets scale the harmonic, brightness, breath-noise and vibrato recipes. */
export const VOICINGS = {
  balanced: { label: "균형", harm: 1, cutoff: 1, noise: 1, vibrato: 1 },
  bright: { label: "맑고 밝게", harm: 1.35, cutoff: 1.28, noise: 0.8, vibrato: 0.9 },
  warm: { label: "따뜻하고 부드럽게", harm: 0.7, cutoff: 0.72, noise: 1.15, vibrato: 1.1 },
};

/** Sustain length (seconds, before the release) of one-shot notes. */
export const DURATIONS = { short: 0.7, normal: 1.35, long: 3 };

/**
 * @typedef {Object} SynthSettings
 * @property {"balanced"|"bright"|"warm"} [voicing]
 * @property {number} [vibrato] 0 = pure tone, 1 = natural breath vibrato
 * @property {number} [breath] 0..1.5 amount of breath noise (0 = none, 1 = natural)
 * @property {"short"|"normal"|"long"} [length] sustain of one-shot notes
 * @property {number} [tuning] reference pitch of A4 in Hz
 * @property {number} [volume] 0..1.5 output gain
 * @property {number} [reverb] 0..2 amount of room
 * @property {number} [legatoWindow] seconds in which a new note slurs from the sounding one
 */

/**
 * @typedef {Object} PlayOptions
 * @property {number} [breath] chart breath level 1..5 (default 3)
 * @property {boolean} [hold] sustain until noteOff()
 * @property {number} [duration] sustain in seconds for one-shot notes (default from settings)
 * @property {number} [time] AudioContext time to start at (default: now)
 * @property {boolean|"auto"} [legato] slur from the sounding note ("auto": only inside the legato window)
 * @property {number} [gain] extra linear gain
 */

/** @type {Required<SynthSettings>} */
export const DEFAULT_SETTINGS = {
  voicing: "balanced",
  vibrato: 1,
  breath: 1,
  length: "normal",
  tuning: DEFAULT_TUNING,
  volume: 1,
  reverb: 1,
  legatoWindow: 0.9,
};

export const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
export const dbToGain = (db) => 10 ** (db / 20);
export const gainToDb = (gain) => 20 * Math.log10(gain);
export const noteFrequency = (midi, tuning = DEFAULT_TUNING) => tuning * 2 ** ((midi - 69) / 12);
/** 0 at the lowest note, 1 at the highest. */
export const registerOf = (midi) => clamp((midi - MIDI_LOW) / (MIDI_HIGH - MIDI_LOW), 0, 1);
/** Chart breath level 1..5 -> 0..1. */
export const airOf = (breath) => clamp(((breath ?? 3) - 1) / 4, 0, 1);

export function trimFor(midi) {
  const index = clamp(Math.round(midi) - MIDI_LOW, 0, LOUDNESS_TRIM_DB.length - 1);
  return LOUDNESS_TRIM_DB[index] ?? 0;
}

/** RMS of the shared noise after a 2nd-order band-pass (equivalent noise bandwidth = pi/2 * fc/q). */
export function bandNoiseRms(fc, q, sampleRate) {
  const enbw = (Math.PI / 2) * (fc / q);
  return NOISE_RMS * Math.sqrt(Math.min(1, enbw / (sampleRate / 2)));
}

/**
 * Every number that defines one note. Pure: same input, same output.
 * @param {number} midi
 * @param {number} [breath] chart breath level 1..5
 * @param {SynthSettings & {variation?: number, sampleRate?: number}} [opts]
 */
export function voiceParameters(midi, breath = 3, opts = {}) {
  const voicing = VOICINGS[opts.voicing ?? "balanced"] ?? VOICINGS.balanced;
  const sampleRate = opts.sampleRate ?? 48000;
  const variation = clamp(opts.variation ?? 0.5, 0, 1);
  const jitter = variation - 0.5; // -0.5..0.5, differs from one repeated note to the next
  const reg = registerOf(midi);
  const air = airOf(breath);
  const frequency = noteFrequency(midi, opts.tuning ?? DEFAULT_TUNING);
  const vibratoAmount = clamp(opts.vibrato ?? 1, 0, 1.5) * voicing.vibrato;
  const breathAmount = clamp(opts.breath ?? 1, 0, 1.5);
  const noiseTrim = breathAmount > 0 ? 20 * Math.log10(voicing.noise * breathAmount) : -200; // dB; -200 = no breath noise

  // How many harmonics fit below ~0.46 * sample rate.
  const maxHarmonic = Math.max(3, Math.min(9, Math.floor((sampleRate * 0.46) / frequency)));
  const harmonics = (dbList, regDb, airDb) => dbList
    .map((db, i) => (i + 2 <= maxHarmonic ? dbToGain(db + regDb * reg + airDb * air) * voicing.harm : 0));

  const level = BASE_LEVEL * dbToGain(trimFor(midi)); // peak amplitude of the dry tone
  const toneRms = level * 0.7;

  return {
    midi,
    frequency,
    reg,
    air,
    sampleRate,
    level,
    toneRms,
    attack: (0.04 - 0.014 * air - 0.006 * reg) * (1 + 0.24 * jitter),
    release: 0.15 - 0.05 * reg,
    // Harmonic recipes (H2.. relative to the fundamental, in dB). The edge layer is phase-locked to the
    // body layer, so what is left of it in the sustain adds to the body harmonics.
    body: harmonics([-33, -38, -48, -49, -55], 6, 3),
    edge: harmonics([-23, -16, -32, -26, -36, -31, -40], 4, 0),
    edgePeak: 0.085 + 0.03 * air + 0.015 * reg,
    edgeSustain: 0.032 + 0.026 * air + 0.014 * reg,
    // Noise levels in dB relative to the tone RMS.
    noise: {
      chiffDb: -20 + 3 * air + 2 * reg + noiseTrim, // peak of the onset burst
      hissDb: -39 + 5 * air + 4 * reg + noiseTrim, // sustained jet hiss
      breathDb: -38 + 5 * air + 4 * reg + noiseTrim, // sustained narrow band around the pitch
      breathQ: 12 - 3 * reg,
      hissCenter: 2800 + 1800 * reg + 400 * air,
      hissQ: 0.55 + 0.25 * reg,
      hissHighpass: 900 + 600 * reg,
    },
    // Tone shaping.
    filter: {
      highpass: 85,
      presenceFreq: 1900 + 650 * reg,
      presenceGain: 0.45 + 0.85 * air,
      cutoff: (5200 + 3400 * reg + 500 * air) * voicing.cutoff * (0.985 + 0.03 * variation),
      cutoffStart: 0.62, // cutoff opens from 62% during the attack
      cutoffBase: 0.93, // and settles to 93% of it over the sustain
    },
    // Pitch behaviour, all in cents.
    pitch: {
      scoop: -(12 - 6 * reg) * (1.15 - 0.3 * air) * (1 + 0.2 * jitter),
      overshoot: 0.8 + 0.5 * air,
      settle: 0.085,
      releaseDrop: 5 + 4 * (1 - reg),
      drift: 1.2 + 0.8 * (1 - reg), // slow random wander, peak
      offset: jitter * 1.4, // static detune of this particular note
    },
    vibrato: {
      rate: 5.15 + 0.2 * reg + jitter * 0.3,
      depth: (4 + 3 * air) * vibratoAmount, // cents, peak
      tremolo: (0.03 + 0.008 * air) * (1 - 0.3 * reg) * vibratoAmount, // fractional amplitude
      color: (0.04 + 0.015 * air) * vibratoAmount, // fraction of the low-pass cutoff
      delay: 0.28,
      ramp: 0.3,
    },
    ampDrift: 0.025, // slow random amplitude wander, fractional
  };
}

// ---------------------------------------------------------------------------------------------
// Deterministic helpers
// ---------------------------------------------------------------------------------------------

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state / 4294967296) * 2 - 1; // uniform -1..1
  };
}

/**
 * White noise (so that bandNoiseRms() is exact at every sample rate), RMS = NOISE_RMS. Every consumer
 * is band-passed, so the tone of the breath comes from the filters, not from the buffer.
 */
function makeNoiseBuffer(ctx) {
  const length = Math.floor(ctx.sampleRate * 3.5);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const random = seededRandom(0x4f434152);
  let sum = 0;
  for (let i = 0; i < length; i += 1) {
    data[i] = random();
    sum += data[i] * data[i];
  }
  const scale = NOISE_RMS / Math.sqrt(sum / length);
  for (let i = 0; i < length; i += 1) data[i] *= scale;
  return buffer;
}

/**
 * Slow random wander, peak 1, exactly periodic so it loops without a seam: a sum of sinusoids
 * at multiples of 1/T Hz with random phases. Stored at 8 kHz (playback resamples it).
 */
function makeDriftBuffer(ctx, seed) {
  const rate = 8000;
  const seconds = 8;
  const length = rate * seconds;
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  const random = seededRandom(seed);
  const partials = [];
  for (let k = 1; k <= 18; k += 1) {
    const hz = k / seconds;
    partials.push({ hz, amp: 1 / Math.sqrt(1 + (hz / 0.9) ** 2), phase: (random() + 1) * Math.PI });
  }
  let peak = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / rate;
    let value = 0;
    for (const p of partials) value += p.amp * Math.sin(2 * Math.PI * p.hz * t + p.phase);
    data[i] = value;
    peak = Math.max(peak, Math.abs(value));
  }
  for (let i = 0; i < length; i += 1) data[i] /= peak;
  return buffer;
}

/**
 * A small, damped room: early reflections + a diffuse tail that loses highs as it decays. Built at
 * ROOM_MASTER_RATE and linearly resampled, so the room (and its response at the 20 notes) is the same
 * on every device. Energy-normalised: the mix level is WET_GAIN alone.
 */
function makeRoomImpulse(ctx) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * ROOM_SECONDS);
  const masterLength = Math.floor(ROOM_MASTER_RATE * ROOM_SECONDS);
  const buffer = ctx.createBuffer(2, length, rate);
  const taps = [0.011, 0.019, 0.029, 0.041];
  for (let channel = 0; channel < 2; channel += 1) {
    const raw = new Float32Array(masterLength + 2);
    const random = seededRandom(ROOM_SEED + channel * 977);
    let lowpassed = 0;
    for (let i = 0; i < masterLength; i += 1) {
      const x = i / masterLength;
      const brightness = 0.12 + 0.8 * Math.exp(-3 * x);
      lowpassed += (random() - lowpassed) * brightness;
      raw[i] = lowpassed * Math.exp(-ROOM_DECAY * x);
    }
    taps.forEach((tap, index) => {
      const at = Math.floor((tap + channel * 0.0017) * ROOM_MASTER_RATE);
      if (at < masterLength) raw[at] += (0.55 - index * 0.1) * (channel ? 0.92 : 1) * (index % 2 ? -1 : 1);
    });
    const data = buffer.getChannelData(channel);
    const step = ROOM_MASTER_RATE / rate;
    let energy = 0;
    for (let i = 0; i < length; i += 1) {
      const position = i * step;
      const at = Math.floor(position);
      const fraction = position - at;
      data[i] = raw[at] * (1 - fraction) + raw[at + 1] * fraction;
      energy += data[i] * data[i];
    }
    const scale = 1 / Math.sqrt(energy);
    for (let i = 0; i < length; i += 1) data[i] *= scale;
  }
  return buffer;
}

// ---------------------------------------------------------------------------------------------
// The synth
// ---------------------------------------------------------------------------------------------

/** Moves an AudioParam from `from` to `to` starting at `when` (nothing may be pending after `when`). */
function glide(param, from, to, when, duration, exponential = false) {
  param.cancelScheduledValues(when);
  param.setValueAtTime(from, when);
  if (exponential && from > 0 && to > 0) param.exponentialRampToValueAtTime(to, when + duration);
  else param.linearRampToValueAtTime(to, when + duration);
}

/** After this many seconds the attack automation of a voice is finished and it can be retuned. */
const SETTLE = 0.16;

export class OcarinaSynth {
  /**
   * @param {SynthSettings & {context?: BaseAudioContext}} [options] pass `context` to render offline
   */
  constructor(options = {}) {
    const { context = null, ...settings } = options;
    /** @type {Required<SynthSettings>} */
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.ctx = context;
    this.injectedContext = Boolean(context);
    this.supported = true;
    this.voices = [];
    this.active = null;
    this.playIndex = 0;
    this.input = null;
    this.noiseBuffer = null;
    this.unitBuffer = null;
    this.driftBuffers = null;
    this.waves = new Map();
    this.nodes = null;
  }

  /** @param {SynthSettings} patch */
  setOptions(patch) {
    const next = { ...this.settings, ...patch };
    if (!VOICINGS[next.voicing]) next.voicing = DEFAULT_SETTINGS.voicing;
    if (!DURATIONS[next.length]) next.length = DEFAULT_SETTINGS.length;
    next.vibrato = clamp(Number(next.vibrato) || 0, 0, 1.5);
    next.breath = clamp(Number.isFinite(next.breath) ? next.breath : 1, 0, 1.5);
    next.tuning = clamp(Number(next.tuning) || DEFAULT_TUNING, 400, 480);
    next.legatoWindow = clamp(Number.isFinite(next.legatoWindow) ? next.legatoWindow : DEFAULT_SETTINGS.legatoWindow, 0, 5);
    next.volume = clamp(Number.isFinite(next.volume) ? next.volume : 1, 0, 1.5);
    next.reverb = clamp(Number.isFinite(next.reverb) ? next.reverb : 1, 0, 2);
    this.settings = next;
    if (this.nodes) {
      this.nodes.out.gain.value = next.volume;
      this.nodes.wet.gain.value = WET_GAIN * next.reverb;
    }
  }

  /** Creates the AudioContext on first use (call from a user gesture). Returns false if unsupported. */
  _ensure() {
    if (this.ctx && this.ctx.state !== "closed") {
      if (!this.nodes) this._build();
      return true;
    }
    if (this.injectedContext) return false;
    if (this.ctx) this._reset();
    const AudioContextClass = typeof window !== "undefined"
      ? window.AudioContext || window.webkitAudioContext
      : null;
    if (!AudioContextClass) {
      this.supported = false;
      return false;
    }
    try {
      // iOS: let Web Audio play even when the ring/silent switch is on.
      if (typeof navigator !== "undefined" && navigator.audioSession) navigator.audioSession.type = "playback";
    } catch {
      /* optional API */
    }
    try {
      this.ctx = new AudioContextClass();
      this._build();
      return true;
    } catch {
      this.supported = false;
      this.ctx = null;
      return false;
    }
  }

  _reset() {
    this.ctx = null;
    this.nodes = null;
    this.input = null;
    this.noiseBuffer = null;
    this.unitBuffer = null;
    this.driftBuffers = null;
    this.waves = new Map();
    this.voices = [];
    this.active = null;
  }

  _build() {
    const ctx = this.ctx;
    const input = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const pre = ctx.createDelay(0.1);
    const room = ctx.createConvolver();
    const sum = ctx.createGain();
    const out = ctx.createGain();

    dry.gain.value = 0.94;
    wet.gain.value = WET_GAIN * this.settings.reverb;
    pre.delayTime.value = 0.012;
    room.normalize = false;
    room.buffer = makeRoomImpulse(ctx);
    out.gain.value = this.settings.volume;

    input.connect(dry);
    dry.connect(sum);
    input.connect(pre);
    pre.connect(room);
    room.connect(wet);
    wet.connect(sum);
    sum.connect(out);
    out.connect(ctx.destination);

    this.input = input;
    this.nodes = { input, dry, wet, pre, room, sum, out };
    this.noiseBuffer = makeNoiseBuffer(ctx);
    this.driftBuffers = [makeDriftBuffer(ctx, 0x44524631), makeDriftBuffer(ctx, 0x44524632)];
    // A looping buffer of ones: scaled by a GainNode it becomes a constant control signal.
    this.unitBuffer = ctx.createBuffer(1, 128, ctx.sampleRate);
    this.unitBuffer.getChannelData(0).fill(1);
  }

  /** Browsers start a context suspended until a user gesture; a no-op for offline contexts. */
  resume() {
    const ctx = this.ctx;
    if (!ctx || typeof ctx.resume !== "function" || typeof ctx.startRendering === "function") return;
    if (ctx.state === "suspended" || ctx.state === "interrupted") {
      try {
        const pending = ctx.resume();
        if (pending && typeof pending.catch === "function") pending.catch(() => {});
      } catch {
        /* the next gesture will retry */
      }
    }
  }

  _wave(p, layer) {
    const amps = layer === "edge" ? p.edge : p.body;
    const key = `${layer}|${amps.map((amp) => amp.toFixed(5)).join(",")}`;
    const cached = this.waves.get(key);
    if (cached) return cached;
    const real = new Float32Array(amps.length + 2);
    const imag = new Float32Array(amps.length + 2);
    imag[1] = 1;
    amps.forEach((amp, i) => {
      imag[i + 2] = amp;
    });
    const wave = this.ctx.createPeriodicWave(real, imag);
    this.waves.set(key, wave);
    return wave;
  }

  /**
   * A slur retunes the sounding voice in place (one continuous breath, no re-articulation). It needs a
   * voice that is still sounding and whose attack has finished. The same pitch twice is re-tongued
   * unless legato is forced.
   */
  _canSlur(previous, midi, when, opts) {
    if (!previous || previous.released || opts.legato === false) return false;
    if (when < previous.settled || when > previous.end + 1e-4) return false;
    if (opts.legato === true) return true;
    return midi !== previous.midi && when - previous.noteStart < this.settings.legatoWindow;
  }

  /**
   * Starts a note. Returns the voice (pass it to noteOff for held notes) or null if audio is unavailable.
   * A note that starts while the previous one is still sounding slurs from it when it begins inside the
   * legato window; otherwise it is tongued and the previous note is cut with a short fade.
   * @param {number} midi
   * @param {PlayOptions} [opts]
   */
  play(midi, opts = {}) {
    if (!Number.isFinite(midi) || !this._ensure()) return null;
    const ctx = this.ctx;
    this.resume();
    const settings = this.settings;
    const when = Math.max(opts.time ?? ctx.currentTime + 0.006, ctx.currentTime);
    const previous = this.active;
    const slur = this._canSlur(previous, midi, when, opts);
    let variation = previous?.variation ?? 0.5;
    if (!slur) {
      variation = (this.playIndex * 0.6180339887498949) % 1;
      this.playIndex += 1;
    }
    const breath = opts.breath ?? 3;
    const p = voiceParameters(midi, breath, { ...settings, variation, sampleRate: ctx.sampleRate });
    const hold = Boolean(opts.hold);
    const sustain = hold ? Infinity : Math.max(opts.duration ?? DURATIONS[settings.length] ?? DURATIONS.normal, p.attack + SETTLE);
    const gain = opts.gain ?? 1;

    if (slur) {
      this._retune(previous, midi, breath, p, when, sustain, gain);
      return previous;
    }
    const voice = this._createVoice(midi, breath, p, when, sustain, gain, variation);
    // One breath at a time: a new tongued note ends the sounding one with a short fade.
    if (previous && !previous.released && previous.end + previous.state.release > when) {
      this._release(previous, when, 0.06);
    }
    this.voices.push(voice);
    this.active = voice;
    return voice;
  }

  _createVoice(midi, breath, p, t, sustain, gain, variation) {
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const attack = p.attack;
    const level = p.level * gain;
    const toneRms = p.toneRms * gain;
    const n = p.noise;
    const f = p.filter;
    const c = p.pitch;
    const v = p.vibrato;

    // --- tone: body + edge layers -> attack envelope -> tremolo -> voice bus ----------------------
    const body = ctx.createOscillator();
    const edge = ctx.createOscillator();
    body.setPeriodicWave(this._wave(p, "body"));
    edge.setPeriodicWave(this._wave(p, "edge"));
    body.frequency.value = p.frequency;
    edge.frequency.value = p.frequency;
    const bodyGain = ctx.createGain();
    const edgeGain = ctx.createGain();
    const toneMix = ctx.createGain();
    const toneEnv = ctx.createGain();
    const tremolo = ctx.createGain();
    const voiceBus = ctx.createGain();
    const sustainEnv = ctx.createGain(); // release of the whole voice lives here, so it can be rescheduled
    bodyGain.gain.value = 0.9;
    tremolo.gain.value = 1;

    // Every envelope gets its starting value as the initial value too. A source whose start time is not on
    // a sample frame can run one frame before the automation takes effect; at a default gain of 1 that
    // frame would leak straight through (a -50 dBFS tick found by the tone-only click test).
    edgeGain.gain.value = 0.002;
    toneEnv.gain.value = 0.0001;
    edgeGain.gain.setValueAtTime(0.002, t);
    edgeGain.gain.linearRampToValueAtTime(p.edgePeak, t + attack * 1.15);
    edgeGain.gain.exponentialRampToValueAtTime(p.edgeSustain, t + 0.14);

    toneEnv.gain.setValueAtTime(0.0001, t);
    toneEnv.gain.linearRampToValueAtTime(level * 0.55, t + attack * 0.4);
    toneEnv.gain.linearRampToValueAtTime(level * 1.025, t + attack);
    toneEnv.gain.exponentialRampToValueAtTime(level, t + attack + 0.11);

    // --- breath noise: onset burst + hiss, and a narrow band around the pitch ---------------------
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const jetHP = ctx.createBiquadFilter();
    const jetBP = ctx.createBiquadFilter();
    const jetEnv = ctx.createGain();
    const breathBP = ctx.createBiquadFilter();
    const breathEnv = ctx.createGain();
    const noiseBus = ctx.createGain();
    const noiseRel = ctx.createGain(); // the breath dies a little faster than the tone
    jetHP.type = "highpass";
    jetHP.frequency.value = n.hissHighpass;
    jetBP.type = "bandpass";
    jetBP.frequency.value = n.hissCenter;
    jetBP.Q.value = n.hissQ;
    const hissSustain = (toneRms * dbToGain(n.hissDb)) / bandNoiseRms(n.hissCenter, n.hissQ, sr);
    const hissPeak = (toneRms * dbToGain(n.chiffDb)) / bandNoiseRms(n.hissCenter, n.hissQ, sr);
    jetEnv.gain.value = 0.0001;
    jetEnv.gain.setValueAtTime(0.0001, t);
    jetEnv.gain.linearRampToValueAtTime(hissPeak, t + 0.009);
    jetEnv.gain.exponentialRampToValueAtTime(hissSustain, t + 0.06);
    breathBP.type = "bandpass";
    breathBP.frequency.value = p.frequency;
    breathBP.Q.value = n.breathQ;
    const breathSustain = (toneRms * dbToGain(n.breathDb)) / bandNoiseRms(p.frequency, n.breathQ, sr);
    breathEnv.gain.value = 0.0001;
    breathEnv.gain.setValueAtTime(0.0001, t);
    breathEnv.gain.linearRampToValueAtTime(breathSustain * 2, t + 0.02);
    breathEnv.gain.exponentialRampToValueAtTime(breathSustain, t + 0.11);

    // --- tone colour: the low-pass opens during the attack through its own control path -----------
    const highpass = ctx.createBiquadFilter();
    const presence = ctx.createBiquadFilter();
    const lowpass = ctx.createBiquadFilter();
    const kill = ctx.createGain();
    highpass.type = "highpass";
    highpass.frequency.value = f.highpass;
    presence.type = "peaking";
    presence.frequency.value = f.presenceFreq;
    presence.Q.value = 0.62;
    presence.gain.value = f.presenceGain;
    lowpass.type = "lowpass";
    lowpass.Q.value = 0.34;
    lowpass.frequency.value = f.cutoff * f.cutoffBase;
    kill.gain.value = 1;
    const unit = ctx.createBufferSource();
    unit.buffer = this.unitBuffer;
    unit.loop = true;
    const sweep = ctx.createGain();
    sweep.gain.value = f.cutoff * (f.cutoffStart - f.cutoffBase);
    sweep.gain.setValueAtTime(f.cutoff * (f.cutoffStart - f.cutoffBase), t);
    sweep.gain.linearRampToValueAtTime(f.cutoff * (1 - f.cutoffBase), t + 0.085);
    sweep.gain.linearRampToValueAtTime(0, t + 0.4);
    unit.connect(sweep);
    sweep.connect(lowpass.frequency);

    // --- pitch: flat scoop while the breath builds, then settled; vibrato / drift added below -----
    const pitched = [body, edge];
    for (const osc of pitched) {
      osc.detune.value = c.scoop + c.offset;
      osc.detune.setValueAtTime(c.scoop + c.offset, t);
      osc.detune.linearRampToValueAtTime(c.overshoot + c.offset, t + attack);
      osc.detune.linearRampToValueAtTime(c.offset, t + c.settle);
    }

    // --- breath vibrato (pitch, level, colour) fades in after a short delay -----------------------
    const vibrato = ctx.createOscillator();
    vibrato.type = "sine";
    vibrato.frequency.value = v.rate;
    const vibratoDepth = ctx.createGain();
    const tremoloDepth = ctx.createGain();
    const colorDepth = ctx.createGain();
    for (const [param, depth] of [
      [vibratoDepth.gain, v.depth],
      [tremoloDepth.gain, v.tremolo],
      [colorDepth.gain, f.cutoff * v.color],
    ]) {
      param.value = 0;
      param.setValueAtTime(0, t);
      param.setValueAtTime(0, t + v.delay);
      param.linearRampToValueAtTime(depth, t + v.delay + v.ramp);
    }
    vibrato.connect(vibratoDepth);
    for (const osc of pitched) vibratoDepth.connect(osc.detune);
    vibrato.connect(tremoloDepth);
    tremoloDepth.connect(tremolo.gain);
    vibrato.connect(colorDepth);
    colorDepth.connect(lowpass.frequency);

    // --- slow random drift of pitch and level -----------------------------------------------------
    const driftPitch = ctx.createBufferSource();
    const driftAmp = ctx.createBufferSource();
    driftPitch.buffer = this.driftBuffers[0];
    driftAmp.buffer = this.driftBuffers[1];
    driftPitch.loop = true;
    driftAmp.loop = true;
    const driftPitchGain = ctx.createGain();
    const driftAmpGain = ctx.createGain();
    driftPitchGain.gain.value = c.drift;
    driftAmpGain.gain.value = p.ampDrift;
    driftPitch.connect(driftPitchGain);
    for (const osc of pitched) driftPitchGain.connect(osc.detune);
    driftAmp.connect(driftAmpGain);
    driftAmpGain.connect(tremolo.gain);

    // --- wiring -----------------------------------------------------------------------------------
    body.connect(bodyGain);
    bodyGain.connect(toneMix);
    edge.connect(edgeGain);
    edgeGain.connect(toneMix);
    toneMix.connect(toneEnv);
    toneEnv.connect(tremolo);
    tremolo.connect(voiceBus);
    noise.connect(jetHP);
    jetHP.connect(jetBP);
    jetBP.connect(jetEnv);
    jetEnv.connect(noiseBus);
    noise.connect(breathBP);
    breathBP.connect(breathEnv);
    breathEnv.connect(noiseBus);
    noiseBus.connect(noiseRel);
    noiseRel.connect(voiceBus);
    voiceBus.connect(sustainEnv);
    sustainEnv.connect(highpass);
    highpass.connect(presence);
    presence.connect(lowpass);
    lowpass.connect(kill);
    kill.connect(this.input);

    const sources = [body, edge, noise, vibrato, driftPitch, driftAmp, unit];
    const voice = {
      midi,
      breath,
      variation,
      start: t,
      noteStart: t,
      settled: t + SETTLE,
      end: Infinity,
      released: false,
      kill,
      sustainEnv,
      noiseRel,
      sources,
      detunes: pitched.map((osc) => osc.detune),
      pitchOffset: c.offset,
      parts: { body, edge, toneEnv, jetEnv, jetHP, jetBP, breathBP, breathEnv, lowpass, presence },
      state: {
        frequency: p.frequency,
        level,
        hissSustain,
        breathSustain,
        hissCenter: n.hissCenter,
        hissHighpass: n.hissHighpass,
        hissQ: n.hissQ,
        breathQ: n.breathQ,
        cutoff: f.cutoff * f.cutoffBase,
        presenceFreq: f.presenceFreq,
        presenceGain: f.presenceGain,
        release: p.release,
        releaseDrop: c.releaseDrop,
      },
      nodes: [
        ...sources, bodyGain, edgeGain, toneMix, toneEnv, tremolo, voiceBus, sustainEnv, jetHP, jetBP, jetEnv,
        breathBP, breathEnv, noiseBus, noiseRel, highpass, presence, lowpass, kill, sweep, vibratoDepth,
        tremoloDepth, colorDepth, driftPitchGain, driftAmpGain,
      ],
    };
    body.onended = () => this._dispose(voice);

    const noiseOffset = ((midi * 0.071 + variation * 0.913) % 1) * 3;
    const driftOffset = (variation * 5.3 + midi * 0.37) % 8;
    body.start(t);
    edge.start(t);
    noise.start(t, noiseOffset);
    vibrato.start(t);
    driftPitch.start(t, driftOffset);
    driftAmp.start(t, (driftOffset + 3.1) % 8);
    unit.start(t);
    this._setEnd(voice, t + sustain);
    return voice;
  }

  /** Slur: glide the sounding voice to the new note (continuous phase), keep breathing. */
  _retune(voice, midi, breath, p, when, sustain, gain) {
    const sr = this.ctx.sampleRate;
    const s = voice.state;
    const semitones = Math.abs(midi - voice.midi);
    const g = clamp(0.022 + 0.0022 * semitones, 0.024, 0.075);
    const level = p.level * gain;
    const toneRms = p.toneRms * gain;
    const n = p.noise;
    const f = p.filter;
    const { body, edge, toneEnv, jetEnv, jetHP, jetBP, breathBP, breathEnv, lowpass, presence } = voice.parts;

    glide(body.frequency, s.frequency, p.frequency, when, g, true);
    glide(edge.frequency, s.frequency, p.frequency, when, g, true);
    glide(breathBP.frequency, s.frequency, p.frequency, when, g, true);
    glide(breathBP.Q, s.breathQ, n.breathQ, when, g);
    glide(jetBP.frequency, s.hissCenter, n.hissCenter, when, g, true);
    glide(jetBP.Q, s.hissQ, n.hissQ, when, g);
    glide(jetHP.frequency, s.hissHighpass, n.hissHighpass, when, g, true);
    const cutoff = f.cutoff * f.cutoffBase;
    glide(lowpass.frequency, s.cutoff, cutoff, when, g);
    glide(presence.frequency, s.presenceFreq, f.presenceFreq, when, g, true);
    glide(presence.gain, s.presenceGain, f.presenceGain, when, g);

    // The level dips a little while the holes change, then settles on the new note's level.
    toneEnv.gain.cancelScheduledValues(when);
    toneEnv.gain.setValueAtTime(s.level, when);
    toneEnv.gain.linearRampToValueAtTime(level * 0.9, when + g * 0.5);
    toneEnv.gain.linearRampToValueAtTime(level, when + g + 0.02);
    const hissSustain = (toneRms * dbToGain(n.hissDb)) / bandNoiseRms(n.hissCenter, n.hissQ, sr);
    const breathSustain = (toneRms * dbToGain(n.breathDb)) / bandNoiseRms(p.frequency, n.breathQ, sr);
    glide(jetEnv.gain, s.hissSustain, hissSustain, when, g);
    glide(breathEnv.gain, s.breathSustain, breathSustain, when, g);

    voice.state = {
      ...s,
      frequency: p.frequency,
      level,
      hissSustain,
      breathSustain,
      hissCenter: n.hissCenter,
      hissHighpass: n.hissHighpass,
      hissQ: n.hissQ,
      breathQ: n.breathQ,
      cutoff,
      presenceFreq: f.presenceFreq,
      presenceGain: f.presenceGain,
      release: p.release,
      releaseDrop: p.pitch.releaseDrop,
    };
    voice.midi = midi;
    voice.breath = breath;
    voice.noteStart = when;
    voice.settled = when + g + 0.02;
    this._setEnd(voice, when + sustain);
  }

  /**
   * (Re)schedules where the voice ends: the release of the whole voice, the quicker release of the breath
   * and the small pitch fall. `end` is when the release starts; Infinity holds the note.
   */
  _setEnd(voice, end) {
    const { release, releaseDrop } = voice.state;
    const from = Math.min(voice.end, end);
    if (Number.isFinite(from)) {
      voice.sustainEnv.gain.cancelScheduledValues(from);
      voice.noiseRel.gain.cancelScheduledValues(from);
      for (const detune of voice.detunes) detune.cancelScheduledValues(from);
    }
    voice.end = end;
    const stopAt = Number.isFinite(end) ? end + release + 0.12 : this.ctx.currentTime + 36000;
    for (const source of voice.sources) {
      try {
        source.stop(stopAt);
      } catch {
        /* already stopped */
      }
    }
    if (!Number.isFinite(end)) return;
    voice.sustainEnv.gain.setValueAtTime(1, end);
    voice.sustainEnv.gain.exponentialRampToValueAtTime(0.0001, end + release);
    voice.noiseRel.gain.setValueAtTime(1, end);
    voice.noiseRel.gain.exponentialRampToValueAtTime(0.0001, end + release * 0.6);
    for (const detune of voice.detunes) {
      detune.setValueAtTime(voice.pitchOffset, end);
      detune.linearRampToValueAtTime(voice.pitchOffset - releaseDrop, end + release);
    }
  }

  /** Releases a held note (default: the sounding one) at `time`. */
  noteOff(voice = this.active, time) {
    if (!this.ctx || !voice || voice.released) return;
    const when = Math.max(time ?? this.ctx.currentTime, this.ctx.currentTime, voice.start + 0.1);
    this._setEnd(voice, when);
    if (this.active === voice) this.active = null;
  }

  /** Fades out everything that is sounding. */
  stopAll(time) {
    if (!this.ctx) return;
    const when = Math.max(time ?? this.ctx.currentTime, this.ctx.currentTime);
    for (const voice of [...this.voices]) this._release(voice, when, 0.07);
    this.active = null;
  }

  /** Quick fade through the voice's own kill gain (used to cut a note short). */
  _release(voice, when, fade) {
    if (!voice || voice.released || !this.ctx) return;
    voice.released = true;
    voice.end = Math.min(voice.end, when);
    const t = Math.max(when, this.ctx.currentTime);
    try {
      voice.kill.gain.cancelScheduledValues(t);
      voice.kill.gain.setValueAtTime(1, t);
      voice.kill.gain.exponentialRampToValueAtTime(0.0001, t + fade);
      for (const source of voice.sources) {
        try {
          source.stop(t + fade + 0.03);
        } catch {
          /* already stopped */
        }
      }
    } catch {
      /* the voice is already gone */
    }
    if (this.active === voice) this.active = null;
  }

  _dispose(voice) {
    for (const node of voice.nodes) {
      try {
        node.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.voices = this.voices.filter((candidate) => candidate !== voice);
    if (this.active === voice) this.active = null;
  }

  /** Stops everything and closes the AudioContext this synth created. */
  close() {
    this.stopAll();
    const ctx = this.ctx;
    const owned = !this.injectedContext;
    if (owned) this._reset();
    if (owned && ctx && typeof ctx.close === "function" && ctx.state !== "closed") {
      return ctx.close().catch(() => {});
    }
    return Promise.resolve();
  }
}
