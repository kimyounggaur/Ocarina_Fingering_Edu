/**
 * Unit tests for the ocarina voice (src/ocarinaSynth.js) that need no browser:
 *   - voiceParameters() is a pure function: ranges, ordering, determinism
 *   - the OcarinaSynth class runs against a mock AudioContext that behaves like the real one where it matters
 *     (AudioParam rejects non-finite values and non-positive exponential ramps; sources record start/stop)
 * What the sound actually sounds like is checked on rendered audio: `npm run verify:audio`.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  DEFAULT_SETTINGS,
  DURATIONS,
  LOUDNESS_TRIM_DB,
  MIDI_HIGH,
  MIDI_LOW,
  OcarinaSynth,
  VOICINGS,
  airOf,
  bandNoiseRms,
  noteFrequency,
  registerOf,
  trimFor,
  voiceParameters,
} from "../src/ocarinaSynth.js";

const notes = JSON.parse(await readFile(new URL("../src/notes.json", import.meta.url), "utf8"));
const MIDIS = Array.from({ length: MIDI_HIGH - MIDI_LOW + 1 }, (_, i) => MIDI_LOW + i);

// ---------------------------------------------------------------------------------------------
// A mock Web Audio graph
// ---------------------------------------------------------------------------------------------
class Param {
  constructor(value = 0) {
    this.value = value;
    this.events = [];
  }

  _add(type, ...args) {
    for (const arg of args) {
      if (typeof arg === "number" && !Number.isFinite(arg)) throw new RangeError(`${type}: non-finite value ${arg}`);
    }
    this.events.push({ type, args });
    return this;
  }

  setValueAtTime(value, time) {
    return this._add("set", value, time);
  }

  linearRampToValueAtTime(value, time) {
    return this._add("linear", value, time);
  }

  exponentialRampToValueAtTime(value, time) {
    if (!(value > 0)) throw new RangeError("exponential ramp target must be > 0");
    return this._add("exp", value, time);
  }

  cancelScheduledValues(time) {
    return this._add("cancel", time);
  }
}

class Node {
  constructor() {
    this.outputs = [];
    this.disconnected = false;
  }

  connect(target) {
    if (!target) throw new TypeError("no connection target");
    this.outputs.push(target);
    return target;
  }

  disconnect() {
    this.disconnected = true;
    this.outputs = [];
  }
}

class Gain extends Node {
  constructor() {
    super();
    this.gain = new Param(1);
  }
}

class Delay extends Node {
  constructor() {
    super();
    this.delayTime = new Param(0);
  }
}

class Convolver extends Node {
  constructor() {
    super();
    this.buffer = null;
    this.normalize = true;
  }
}

class Biquad extends Node {
  constructor() {
    super();
    this.type = "lowpass";
    this.frequency = new Param(350);
    this.detune = new Param(0);
    this.Q = new Param(1);
    this.gain = new Param(0);
  }
}

class Oscillator extends Node {
  constructor() {
    super();
    this.type = "sine";
    this.frequency = new Param(440);
    this.detune = new Param(0);
    this.starts = [];
    this.stops = [];
    this.onended = null;
  }

  setPeriodicWave(wave) {
    if (!wave) throw new TypeError("no PeriodicWave");
    this.wave = wave;
  }

  start(...args) {
    this.starts.push(args);
  }

  stop(...args) {
    this.stops.push(args);
  }
}

class BufferSource extends Node {
  constructor() {
    super();
    this.buffer = null;
    this.loop = false;
    this.starts = [];
    this.stops = [];
  }

  start(...args) {
    if (!this.buffer) throw new TypeError("buffer source started without a buffer");
    this.starts.push(args);
  }

  stop(...args) {
    this.stops.push(args);
  }
}

class MockContext {
  constructor() {
    this.sampleRate = 48000;
    this.currentTime = 1;
    this.state = "running";
    this.destination = new Node();
    this.closed = 0;
    this.resumed = 0;
  }

  createGain() {
    return new Gain();
  }

  createDelay() {
    return new Delay();
  }

  createConvolver() {
    return new Convolver();
  }

  createBiquadFilter() {
    return new Biquad();
  }

  createOscillator() {
    return new Oscillator();
  }

  createBufferSource() {
    return new BufferSource();
  }

  createPeriodicWave(real, imag) {
    assert.equal(real.length, imag.length);
    return { real, imag };
  }

  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, getChannelData: (channel) => data[channel] };
  }

  resume() {
    this.resumed += 1;
    this.state = "running";
    return Promise.resolve();
  }

  close() {
    this.closed += 1;
    this.state = "closed";
    return Promise.resolve();
  }
}

const makeSynth = (settings = {}) => {
  const ctx = new MockContext();
  return { ctx, synth: new OcarinaSynth({ context: ctx, ...settings }) };
};
const finish = (voice) => voice.sources[0].onended?.(); // the body oscillator ends last and disposes the voice
const expEvents = (param) => param.events.filter((event) => event.type === "exp");

// ---------------------------------------------------------------------------------------------
// Pure functions
// ---------------------------------------------------------------------------------------------
test("pitch helpers: equal temperament, register and breath mapping", () => {
  assert.equal(noteFrequency(69), 440);
  assert.equal(noteFrequency(81), 880);
  assert.ok(Math.abs(noteFrequency(72, 442) - 442 * 2 ** (3 / 12)) < 1e-9);
  assert.equal(registerOf(MIDI_LOW), 0);
  assert.equal(registerOf(MIDI_HIGH), 1);
  assert.equal(registerOf(40), 0);
  assert.equal(registerOf(120), 1);
  assert.equal(airOf(1), 0);
  assert.equal(airOf(5), 1);
  assert.equal(airOf(undefined), 0.5);
  assert.equal(airOf(9), 1);
});

test("loudness trim table covers the 20 notes and stays small", () => {
  assert.equal(LOUDNESS_TRIM_DB.length, 20);
  assert.ok(LOUDNESS_TRIM_DB.every((db) => Number.isFinite(db) && Math.abs(db) < 3));
  MIDIS.forEach((midi, index) => assert.equal(trimFor(midi), LOUDNESS_TRIM_DB[index]));
  assert.equal(trimFor(10), LOUDNESS_TRIM_DB[0]);
  assert.equal(trimFor(200), LOUDNESS_TRIM_DB[19]);
});

test("band noise level: narrow bands are quieter, it saturates at the buffer level, and it is sample-rate aware", () => {
  assert.ok(bandNoiseRms(500, 12, 48000) < bandNoiseRms(500, 1, 48000));
  assert.equal(bandNoiseRms(20000, 0.1, 48000), 0.5);
  const expected = 0.5 * Math.sqrt(((Math.PI / 2) * (1000 / 5)) / 24000);
  assert.ok(Math.abs(bandNoiseRms(1000, 5, 48000) - expected) < 1e-12);
  assert.ok(bandNoiseRms(1000, 5, 96000) < bandNoiseRms(1000, 5, 44100));
});

const numbersIn = (value, path = "p") => {
  if (typeof value === "number") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((item, index) => numbersIn(item, `${path}[${index}]`));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, item]) => numbersIn(item, `${path}.${key}`));
  return [];
};

test("voiceParameters is finite and deterministic for every note, breath, voicing and variation", () => {
  for (const midi of MIDIS) {
    for (const breath of [1, 2, 3, 4, 5]) {
      for (const voicing of Object.keys(VOICINGS)) {
        for (const variation of [0, 0.5, 1]) {
          const a = voiceParameters(midi, breath, { voicing, variation });
          const b = voiceParameters(midi, breath, { voicing, variation });
          assert.deepEqual(a, b);
          for (const [path, value] of numbersIn(a)) assert.ok(Number.isFinite(value), `${path} = ${value} (midi ${midi}, breath ${breath}, ${voicing})`);
          assert.ok(a.attack >= 0.015 && a.attack <= 0.05, `attack ${a.attack}`);
          assert.ok(a.release >= 0.09 && a.release <= 0.16, `release ${a.release}`);
          assert.ok(a.level > 0.05 && a.level < 0.2, `level ${a.level}`);
        }
      }
    }
  }
});

test("voiceParameters: harder breath and higher notes are brighter, faster and noisier", () => {
  const soft = voiceParameters(72, 1);
  const hard = voiceParameters(72, 5);
  assert.ok(hard.attack < soft.attack);
  assert.ok(hard.filter.cutoff > soft.filter.cutoff);
  assert.ok(hard.noise.hissDb > soft.noise.hissDb);
  assert.ok(hard.vibrato.depth > soft.vibrato.depth);
  assert.ok(hard.body[0] > soft.body[0]);
  const low = voiceParameters(MIDI_LOW, 3);
  const high = voiceParameters(MIDI_HIGH, 3);
  assert.ok(high.attack < low.attack);
  assert.ok(high.release < low.release);
  assert.ok(high.filter.cutoff > low.filter.cutoff);
  assert.ok(high.noise.hissCenter > low.noise.hissCenter);
  assert.ok(high.pitch.scoop > low.pitch.scoop, "the scoop is shallower in the high register");
});

test("voiceParameters: an ocarina is nearly a pure tone, with harmonics falling away", () => {
  // Sustained 2nd harmonic relative to the fundamental: the body layer (gain 0.9) and the phase-locked edge
  // layer (gain edgeSustain once the onset has passed) add coherently. verify_audio.py asks for H2 <= -20 dB.
  const BODY_GAIN = 0.9;
  for (const midi of MIDIS) {
    for (const voicing of Object.keys(VOICINGS)) {
      const p = voiceParameters(midi, 5, { voicing });
      const h2 = (BODY_GAIN * p.body[0] + p.edgeSustain * p.edge[0]) / (BODY_GAIN + p.edgeSustain);
      assert.ok(h2 < 0.1, `H2 ${(20 * Math.log10(h2)).toFixed(1)} dB is too strong (midi ${midi}, ${voicing})`);
      assert.ok(p.body[0] > p.body[2], "body harmonics fall with the order");
    }
  }
});

test("voicing presets are ordered: warm < balanced < bright", () => {
  const [warm, balanced, bright] = ["warm", "balanced", "bright"].map((voicing) => voiceParameters(76, 3, { voicing }));
  assert.ok(warm.filter.cutoff < balanced.filter.cutoff && balanced.filter.cutoff < bright.filter.cutoff);
  assert.ok(warm.body[0] < balanced.body[0] && balanced.body[0] < bright.body[0]);
  assert.ok(warm.noise.hissDb > balanced.noise.hissDb && balanced.noise.hissDb > bright.noise.hissDb);
  assert.deepEqual(Object.keys(VOICINGS), ["balanced", "bright", "warm"]);
  for (const voicing of Object.values(VOICINGS)) assert.equal(typeof voicing.label, "string");
});

test("voiceParameters: vibrato and breath switches", () => {
  const plain = voiceParameters(76, 3, { vibrato: 0 });
  assert.equal(plain.vibrato.depth, 0);
  assert.equal(plain.vibrato.tremolo, 0);
  assert.equal(plain.vibrato.color, 0);
  const natural = voiceParameters(76, 3);
  assert.ok(natural.vibrato.depth > 3 && natural.vibrato.depth < 9, "vibrato depth in cents");
  assert.ok(natural.vibrato.rate > 4.5 && natural.vibrato.rate < 6);
  const dry = voiceParameters(76, 3, { breath: 0 });
  assert.ok(dry.noise.chiffDb < -150 && dry.noise.hissDb < -150 && dry.noise.breathDb < -150);
  assert.ok(voiceParameters(76, 3, { breath: 1.5 }).noise.hissDb > natural.noise.hissDb);
});

test("voiceParameters: tuning, sample rate and repeated notes", () => {
  assert.ok(Math.abs(voiceParameters(72, 3, { tuning: 442 }).frequency - noteFrequency(72, 442)) < 1e-9);
  const full = voiceParameters(MIDI_HIGH, 3);
  assert.ok(full.body.every((amp) => amp > 0) && full.edge.every((amp) => amp > 0), "48 kHz keeps every harmonic");
  const lowRate = voiceParameters(MIDI_HIGH, 3, { sampleRate: 11025 });
  assert.equal(lowRate.body.length, full.body.length);
  assert.ok(lowRate.body[0] > 0 && lowRate.body[1] > 0, "H2 and H3 fit below the Nyquist limit");
  assert.ok(lowRate.body.slice(2).every((amp) => amp === 0), "harmonics above ~0.46 x sample rate are dropped");
  const attacks = [0, 0.2, 0.4, 0.6, 0.8, 1].map((variation) => voiceParameters(72, 2, { variation }).attack);
  assert.equal(new Set(attacks).size, attacks.length, "each repetition differs a little");
  const ratio = Math.max(...attacks) / Math.min(...attacks);
  assert.ok(ratio > 1.1 && ratio < 1.35, `attack varies by ${((ratio - 1) * 100).toFixed(0)}%`);
});

// ---------------------------------------------------------------------------------------------
// The engine on a mock graph
// ---------------------------------------------------------------------------------------------
test("a note starts seven sources, schedules only finite values, and ends by itself", () => {
  const { ctx, synth } = makeSynth();
  const voice = synth.play(72, { breath: 2 });
  assert.ok(voice);
  assert.equal(voice.sources.length, 7);
  for (const source of voice.sources) {
    assert.equal(source.starts.length, 1);
    assert.ok(source.starts[0][0] >= ctx.currentTime, "never starts in the past");
    assert.ok(source.stops.length >= 1, "every source has a stop time");
    assert.ok(source.stops.at(-1)[0] > voice.start + DURATIONS.normal, "stops after the release");
  }
  assert.equal(synth.voices.length, 1);
  assert.equal(synth.active, voice);
  assert.equal(voice.end, voice.start + DURATIONS.normal);
  // the release is one exponential fall to silence, never to 0 (which a real AudioParam rejects)
  const release = expEvents(voice.sustainEnv.gain).at(-1);
  assert.equal(release.args[0], 0.0001);
  assert.ok(Math.abs(release.args[1] - (voice.end + voice.state.release)) < 1e-9);
});

test("envelope params carry their starting value as the initial value (no one-frame leak)", () => {
  const { synth } = makeSynth();
  const voice = synth.play(81, { breath: 3 });
  for (const name of ["toneEnv", "jetEnv", "breathEnv"]) {
    const param = voice.parts[name].gain;
    const first = param.events.find((event) => event.type === "set");
    assert.equal(param.value, first.args[0], `${name} starts at its first scheduled value`);
  }
});

test("a held note sounds until noteOff, which never cuts it before the attack is done", () => {
  const { ctx, synth } = makeSynth();
  const voice = synth.play(76, { breath: 3, hold: true });
  assert.equal(voice.end, Infinity);
  ctx.currentTime += 5;
  synth.noteOff(voice);
  assert.equal(voice.end, ctx.currentTime);
  assert.equal(synth.active, null);
  const early = synth.play(76, { hold: true });
  synth.noteOff(early, early.start - 1);
  assert.ok(early.end >= early.start + 0.1, "noteOff never ends a note before it has started");
});

test("notes that follow each other within the legato window slur: one voice, glided pitch", () => {
  const { ctx, synth } = makeSynth();
  const first = synth.play(72, { breath: 2 });
  ctx.currentTime += 0.3;
  const second = synth.play(74, { breath: 2 });
  assert.equal(second, first, "a slur retunes the sounding voice");
  assert.equal(synth.voices.length, 1);
  assert.equal(first.midi, 74);
  assert.ok(first.sources.every((source) => source.starts.length === 1), "no new sources");
  const glide = expEvents(first.parts.body.frequency).at(-1);
  assert.ok(Math.abs(glide.args[0] - noteFrequency(74)) < 1e-6, "glides to the new pitch");
  assert.ok(glide.args[1] - first.noteStart < 0.08 && glide.args[1] > first.noteStart, "glide of a few tens of ms");
  assert.equal(first.released, false);
});

test("a slur needs a voice that is settled, still sounding and inside the window", () => {
  const cases = [
    ["too soon after the attack", 0.05, {}, false],
    ["inside the window", 0.4, {}, true],
    ["outside the window", 1.0, {}, false],
    ["after the note ended", 2.0, {}, false],
    ["same pitch is tongued again", 0.4, { samePitch: true }, false],
    ["legato: false forces tongued", 0.4, { legato: false }, false],
    ["legato: true forces a slur, even for the same pitch", 1.0, { legato: true, samePitch: true }, true],
  ];
  for (const [name, advance, extra, slurred] of cases) {
    const { ctx, synth } = makeSynth();
    const first = synth.play(72, { breath: 2 });
    ctx.currentTime += advance;
    const second = synth.play(extra.samePitch ? 72 : 74, { breath: 2, legato: extra.legato });
    assert.equal(second === first, slurred, name);
    if (!slurred) assert.notEqual(second, first, name);
  }
});

test("a tongued note cuts the sounding one with a short fade, never to zero", () => {
  const { ctx, synth } = makeSynth();
  const first = synth.play(72, { breath: 2 });
  ctx.currentTime += 0.05;
  const second = synth.play(79, { breath: 3 });
  assert.notEqual(second, first);
  assert.equal(first.released, true);
  assert.equal(synth.active, second);
  const fade = expEvents(first.kill.gain).at(-1);
  assert.equal(fade.args[0], 0.0001);
  assert.ok(fade.args[1] - second.start > 0.04 && fade.args[1] - second.start < 0.1, "about 60 ms");
  assert.equal(second.released, false);
});

test("rapid taps never pile up: each new tongued note releases the previous one", () => {
  const { ctx, synth } = makeSynth();
  const voices = [];
  for (let i = 0; i < 12; i += 1) {
    voices.push(synth.play(69 + (i % 5), { breath: 3 }));
    ctx.currentTime += 0.05;
  }
  assert.equal(new Set(voices).size, 12, "every fast tap is a new voice");
  assert.ok(voices.slice(0, -1).every((voice) => voice.released));
  assert.equal(voices.at(-1).released, false);
  voices.forEach(finish);
  assert.equal(synth.voices.length, 0, "ended voices are removed");
});

test("play options: start time, gain, duration and invalid input", () => {
  const { ctx, synth } = makeSynth();
  const later = synth.play(72, { time: ctx.currentTime + 2, breath: 3, duration: 0.5 });
  assert.equal(later.start, ctx.currentTime + 2);
  assert.ok(Math.abs(later.end - (later.start + 0.5)) < 1e-9);
  const past = synth.play(72, { time: 0, breath: 3 });
  assert.ok(past.start >= ctx.currentTime, "a start time in the past is clamped to now");
  const loud = synth.play(74, { breath: 3, gain: 0.5, legato: false });
  assert.equal(loud.state.level, voiceParameters(74, 3).level * 0.5);
  assert.equal(synth.play(Number.NaN), null);
  assert.equal(synth.play(undefined), null);
  const { synth: short } = makeSynth({ length: "short" });
  const note = short.play(72, { breath: 3 });
  assert.ok(Math.abs(note.end - note.start - DURATIONS.short) < 1e-9);
});

test("disposal: when the body oscillator ends, the voice leaves the graph", () => {
  const { synth } = makeSynth();
  const voice = synth.play(72, { breath: 3 });
  assert.equal(typeof voice.sources[0].onended, "function");
  finish(voice);
  assert.equal(synth.voices.length, 0);
  assert.equal(synth.active, null);
  assert.ok(voice.nodes.every((node) => node.disconnected));
});

test("stopAll fades everything and leaves nothing active", () => {
  const { ctx, synth } = makeSynth();
  const a = synth.play(72, { breath: 3 });
  ctx.currentTime += 0.3;
  const b = synth.play(79, { breath: 3, legato: false });
  synth.stopAll();
  assert.ok(a.released && b.released);
  assert.equal(synth.active, null);
  assert.equal(expEvents(b.kill.gain).at(-1).args[0], 0.0001);
  synth.stopAll(); // safe to call again
});

test("setOptions clamps, falls back, and reaches the live graph", () => {
  const { synth } = makeSynth();
  synth.setOptions({ vibrato: 5, tuning: 100, voicing: "nope", length: "forever", legatoWindow: -3, volume: 9, reverb: 9 });
  assert.equal(synth.settings.vibrato, 1.5);
  assert.equal(synth.settings.tuning, 400);
  assert.equal(synth.settings.voicing, DEFAULT_SETTINGS.voicing);
  assert.equal(synth.settings.length, DEFAULT_SETTINGS.length);
  assert.equal(synth.settings.legatoWindow, 0);
  assert.equal(synth.settings.volume, 1.5);
  assert.equal(synth.settings.reverb, 2);
  synth.setOptions({ vibrato: Number.NaN, volume: Number.NaN });
  assert.equal(synth.settings.vibrato, 0);
  assert.equal(synth.settings.volume, 1);
  synth.setOptions({ reverb: 1, volume: 1 });
  synth.play(72, { breath: 3 });
  const wetAtOne = synth.nodes.wet.gain.value;
  synth.setOptions({ reverb: 0.5, volume: 0.8 });
  assert.ok(Math.abs(synth.nodes.wet.gain.value - wetAtOne / 2) < 1e-12);
  assert.equal(synth.nodes.out.gain.value, 0.8);
});

test("the voicing and tuning options change the sounding note", () => {
  const warm = makeSynth({ voicing: "warm" }).synth.play(76, { breath: 3 });
  const bright = makeSynth({ voicing: "bright" }).synth.play(76, { breath: 3 });
  assert.ok(warm.parts.lowpass.frequency.value < bright.parts.lowpass.frequency.value);
  const tuned = makeSynth({ tuning: 442 }).synth.play(72, { breath: 3 });
  assert.ok(Math.abs(tuned.parts.body.frequency.value - noteFrequency(72, 442)) < 1e-9);
  const plain = makeSynth({ vibrato: 0 }).synth.play(72, { breath: 3 });
  const ramp = plain.sources[3].outputs[0].gain.events.find((event) => event.type === "linear");
  assert.equal(ramp.args[0], 0, "vibrato depth ramps to 0");
});

test("offline contexts are never resumed or closed by the synth", async () => {
  const { ctx, synth } = makeSynth();
  ctx.startRendering = () => {};
  ctx.state = "suspended";
  synth.play(72, { breath: 3 });
  assert.equal(ctx.resumed, 0);
  await synth.close();
  assert.equal(ctx.closed, 0);
});

test("a context created by the synth: lazy, resumed, iOS playback mode, closed and re-created", async () => {
  const contexts = [];
  class Ctx extends MockContext {
    constructor() {
      super();
      this.state = "suspended";
      contexts.push(this);
    }
  }
  const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const audioSession = { type: "auto" };
  globalThis.window = { AudioContext: Ctx };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { audioSession } });
  try {
    const synth = new OcarinaSynth();
    assert.equal(contexts.length, 0, "no AudioContext before the first note");
    synth.stopAll(); // nothing to stop yet
    const voice = synth.play(72, { breath: 3 });
    assert.ok(voice);
    assert.equal(contexts.length, 1);
    assert.equal(contexts[0].resumed, 1, "a suspended context is resumed from the user's gesture");
    assert.equal(audioSession.type, "playback");
    synth.play(74, { breath: 3 });
    assert.equal(contexts.length, 1, "one context is reused");
    await synth.close();
    assert.equal(contexts[0].closed, 1);
    assert.equal(synth.ctx, null);
    assert.ok(synth.play(72, { breath: 3 }), "playing after close() starts a fresh context");
    assert.equal(contexts.length, 2);
    await synth.close();
    await synth.close(); // closing twice is harmless
  } finally {
    delete globalThis.window;
    if (navigatorBefore) Object.defineProperty(globalThis, "navigator", navigatorBefore);
    else delete globalThis.navigator;
  }
});

test("without Web Audio the synth stays silent instead of throwing", () => {
  const synth = new OcarinaSynth();
  assert.equal(synth.play(72, { breath: 3 }), null);
  assert.equal(synth.supported, false);
  synth.stopAll();
  synth.noteOff();
  synth.setOptions({ vibrato: 0 });
});

test("the chart's breath levels all reach the engine", () => {
  const { ctx, synth } = makeSynth();
  for (const note of notes) {
    ctx.currentTime += 2;
    const voice = synth.play(note.midi, { breath: note.breath, legato: false });
    assert.ok(voice, note.id);
    assert.equal(voice.breath, note.breath);
    assert.equal(voice.state.frequency, noteFrequency(note.midi));
  }
  assert.deepEqual(new Set(notes.map((note) => note.breath)), new Set([1, 2, 3, 4, 5]));
});
