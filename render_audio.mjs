/**
 * Renders the ocarina voice offline in headless Chromium and writes WAV files + manifest.json.
 * verify_audio.py then analyses the files independently (pitch, harmonics, noise, envelope, clicks, loudness).
 *
 *   node render_audio.mjs [--out out/audio] [--only notes,hold,...] [--custom jobs.json]
 *
 * --custom renders your own material (group "custom"; combine with `--only custom --out out/demo` to skip the rest).
 * jobs.json is an array of jobs; settings, sampleRate and engine ("new" | "legacy" | "fable5") are optional:
 *   [{ "id": "my_scale", "seconds": 4, "settings": { "voicing": "warm" },
 *      "events": [{ "t": 0.1, "midi": 72, "breath": 2, "duration": 0.5, "legato": false },
 *                 { "t": 0.6, "midi": 74, "breath": 2, "duration": 0.5, "legato": "auto" }] }]
 * An event may also set hold + releaseAt (seconds) for a sustained note; t is seconds from the start.
 *
 * Needs Playwright with a Chromium build (not a dependency of the app):
 *   npm i --no-save playwright && npx playwright install chromium
 */
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ENGINE_VERSION, LOUDNESS_TRIM_DB } from "./src/ocarinaSynth.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};
const outDir = path.resolve(root, option("--out", "out/audio"));
const only = option("--only", "").split(",").filter(Boolean);

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  console.error("Playwright를 찾지 못했습니다. `npm i --no-save playwright && npx playwright install chromium` 후 다시 실행하세요.");
  process.exit(2);
}

const notes = JSON.parse(await readFile(path.join(root, "src", "notes.json"), "utf8"));
const breathOf = (midi) => notes.find((note) => note.midi === midi)?.breath ?? 3;
const LEAD = 0.1; // silence before the first note: gives the analysis a noise floor and a clean onset

// ---------------------------------------------------------------------------------------------
// Job list
// ---------------------------------------------------------------------------------------------
const jobs = [];
const add = (job) => jobs.push({ sampleRate: 48000, settings: {}, ...job });

for (const note of notes) {
  add({ id: `new_note_${note.id}`, group: "notes", engine: "new", seconds: 2.7, note: note.id,
    events: [{ t: LEAD, midi: note.midi, breath: note.breath }] });
}

for (const [key, midi] of [["C5", 72], ["A5", 81], ["E6", 88]]) {
  add({ id: `new_hold_${key}`, group: "hold", engine: "new", seconds: 5, note: key,
    events: [{ t: LEAD, midi, breath: breathOf(midi), hold: true, releaseAt: 3.6 }] });
}

const pairs = [["step_C5_D5", 72, 74], ["third_E5_G5", 76, 79], ["leap_A4_E6", 69, 88], ["leap_E6_A4", 88, 69]];
for (const [key, a, b] of pairs) {
  add({ id: `new_slur_${key}`, group: "legato", engine: "new", seconds: 3.2, note: key,
    events: [{ t: LEAD, midi: a, breath: breathOf(a) }, { t: LEAD + 0.7, midi: b, breath: breathOf(b) }] });
  add({ id: `new_tongued_${key}`, group: "legato", engine: "new", seconds: 4.2, note: key,
    events: [{ t: LEAD, midi: a, breath: breathOf(a) }, { t: LEAD + 1.8, midi: b, breath: breathOf(b) }] });
}
add({ id: "new_interrupt_C5_G5", group: "legato", engine: "new", seconds: 3.2, note: "interrupt_C5_G5",
  events: [{ t: LEAD, midi: 72, breath: 2 }, { t: LEAD + 1.1, midi: 79, breath: 3 }] });

add({ id: "new_repeat_C5", group: "repeat", engine: "new", seconds: 7.6, note: "C5",
  events: Array.from({ length: 6 }, (_, i) => ({ t: LEAD + i * 1.2, midi: 72, breath: 2, duration: 0.6 })) });

// "Ode to Joy" opening, 100 bpm: once played the way the app plays it (notes that follow each other
// slur, a repeated pitch is re-tongued) and once with every note tongued and separated.
const ode = [[76, 1], [76, 1], [77, 1], [79, 1], [79, 1], [77, 1], [76, 1], [74, 1],
  [72, 1], [72, 1], [74, 1], [76, 1], [76, 1.5], [74, 0.5], [74, 2]];
for (const [name, legato, ratio] of [["legato", "auto", 1], ["tongued", false, 0.82]]) {
  let t = LEAD;
  const events = [];
  for (const [midi, beats] of ode) {
    events.push({ t, midi, breath: breathOf(midi), duration: beats * 0.6 * ratio, legato: events.length ? legato : false });
    t += beats * 0.6;
  }
  add({ id: `new_melody_${name}`, group: "melody", engine: "new", seconds: t + 1.2, note: name, events });
}

for (const note of notes) {
  add({ id: `legacy_note_${note.id}`, group: "baseline", engine: "legacy", seconds: 2, note: note.id,
    events: [{ t: LEAD, midi: note.midi }] });
}
for (const note of notes) {
  add({ id: `fable5_note_${note.id}`, group: "baseline", engine: "fable5", seconds: 2, note: note.id,
    events: [{ t: 0.006, midi: note.midi, breath: note.breath }] });
}

// The same material without breath noise: the only thing left is the tone path, so any discontinuity
// (gain step, frequency jump, phase jump) stands out against a very quiet background. verify_audio.py
// runs its click test on these, with no part of the onset excluded.
const toneOnly = { breath: 0 };
for (const [key, midi] of [["A4", 69], ["C5", 72], ["A5", 81], ["E6", 88]]) {
  add({ id: `tone_note_${key}`, group: "tone", engine: "new", settings: toneOnly, seconds: 2.7, note: key,
    events: [{ t: LEAD, midi, breath: breathOf(midi) }] });
}
for (const [key, a, b] of pairs) {
  add({ id: `tone_slur_${key}`, group: "tone", engine: "new", settings: toneOnly, seconds: 3.2, note: key,
    events: [{ t: LEAD, midi: a, breath: breathOf(a) }, { t: LEAD + 0.7, midi: b, breath: breathOf(b) }] });
}
add({ id: "tone_interrupt_C5_G5", group: "tone", engine: "new", settings: toneOnly, seconds: 3.2, note: "interrupt_C5_G5",
  events: [{ t: LEAD, midi: 72, breath: 2 }, { t: LEAD + 1.1, midi: 79, breath: 3 }] });
add({ id: "tone_hold_C5", group: "tone", engine: "new", settings: toneOnly, seconds: 5, note: "C5",
  events: [{ t: LEAD, midi: 72, breath: breathOf(72), hold: true, releaseAt: 3.6 }] });
{
  let t = LEAD;
  const events = [];
  for (const [midi, beats] of ode) {
    events.push({ t, midi, breath: breathOf(midi), duration: beats * 0.6, legato: events.length ? "auto" : false });
    t += beats * 0.6;
  }
  add({ id: "tone_melody_legato", group: "tone", engine: "new", settings: toneOnly, seconds: t + 1.2, note: "melody", events });
}

for (const sampleRate of [44100, 96000]) {
  for (const [key, midi] of [["A4", 69], ["C5", 72], ["E6", 88]]) {
    add({ id: `new_sr${sampleRate}_${key}`, group: "samplerate", engine: "new", sampleRate, seconds: 2.7, note: key,
      events: [{ t: LEAD, midi, breath: breathOf(midi) }] });
  }
}

const variants = [
  ["bright", { voicing: "bright" }], ["warm", { voicing: "warm" }], ["novib", { vibrato: 0 }],
  ["short", { length: "short" }], ["long", { length: "long" }], ["a442", { tuning: 442 }],
];
for (const [name, settings] of variants) {
  for (const [key, midi] of [["C5", 72], ["A5", 81]]) {
    add({ id: `new_${name}_${key}`, group: "variants", engine: "new", settings, seconds: name === "long" ? 4.8 : 2.7,
      note: key, events: [{ t: LEAD, midi, breath: breathOf(midi) }] });
  }
}

// Extra jobs for experiments: --custom jobs.json (an array of job objects, group "custom" by default).
const customFile = option("--custom", "");
if (customFile) {
  for (const job of JSON.parse(await readFile(path.resolve(customFile), "utf8"))) {
    add({ group: "custom", engine: "new", seconds: 3, ...job });
  }
}

// ---------------------------------------------------------------------------------------------
// Static server for the harness page and the modules it imports
// ---------------------------------------------------------------------------------------------
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json" };
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost");
    const file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) throw new Error("outside root");
    const body = await readFile(file);
    response.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream", "access-control-allow-origin": "*" });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end("not found");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;

function wav(left, right, sampleRate) {
  const frames = left.length;
  const buffer = Buffer.alloc(44 + frames * 8);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + frames * 8, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(3, 20); // IEEE float
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 8, 28);
  buffer.writeUInt16LE(8, 32);
  buffer.writeUInt16LE(32, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(frames * 8, 40);
  for (let i = 0; i < frames; i += 1) {
    buffer.writeFloatLE(left[i], 44 + i * 8);
    buffer.writeFloatLE(right[i], 48 + i * 8);
  }
  return buffer;
}
const floats = (base64) => {
  const bytes = Buffer.from(base64, "base64");
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
};

await mkdir(outDir, { recursive: true });
let previousJobs = [];
try {
  previousJobs = JSON.parse(await readFile(path.join(outDir, "manifest.json"), "utf8")).jobs ?? [];
} catch {
  /* first run */
}
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const manifest = {
  engineVersion: ENGINE_VERSION,
  trimDb: LOUDNESS_TRIM_DB,
  rendered: new Date().toISOString(),
  jobs: [],
};
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error("[page error]", error.message));
  page.on("console", (message) => { if (message.type() === "error") console.error("[console]", message.text()); });
  await page.goto(`http://127.0.0.1:${port}/tests/audio/harness.html`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 15000 });
  const selected = jobs.filter((job) => !only.length || only.includes(job.group));
  for (const job of selected) {
    const result = await page.evaluate((payload) => window.renderJob(payload), job);
    const file = `${job.id}.wav`;
    await writeFile(path.join(outDir, file), wav(floats(result.left), floats(result.right), result.sampleRate));
    manifest.jobs.push({ ...job, file, onset: job.events[0].t });
  }
  console.log(`렌더 완료: ${selected.length}개 → ${path.relative(root, outDir)}`);
} finally {
  // With --only the other groups stay in the manifest, so a partial re-render does not lose them.
  if (only.length) {
    const fresh = new Set(manifest.jobs.map((job) => job.id));
    manifest.jobs = [...previousJobs.filter((job) => !fresh.has(job.id)), ...manifest.jobs];
  }
  await writeFile(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 1));
  await browser.close();
  server.close();
}
