/**
 * Live check of the sound in the running app (headless Chromium, real-time AudioContext).
 * It taps what reaches the speakers with an AnalyserNode and counts every audio source that starts and ends.
 *
 *   npm run build:vercel && npx next start -p 3000      # in another terminal
 *   node tests/audio/app_check.mjs [--url http://127.0.0.1:3000/]
 *
 * Needs Playwright with a Chromium build (not a dependency of the app); exits 1 if a check fails.
 */
import { createRequire } from "node:module";

const args = process.argv.slice(2);
const at = args.indexOf("--url");
const url = at >= 0 && args[at + 1] ? args[at + 1] : "http://127.0.0.1:3000/";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  console.error("Playwright를 찾지 못했습니다. `npm i --no-save playwright && npx playwright install chromium` 후 다시 실행하세요.");
  process.exit(2);
}

const rows = [];
const check = (name, ok, detail) => {
  rows.push([name, Boolean(ok)]);
  console.log(`  ${ok ? "✔" : "✘"} ${name} — ${detail}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Default autoplay policy on purpose: the AudioContext must start from the learner's own click or key press.
const browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  await page.addInitScript(() => {
    const audio = { contexts: [], started: 0, ended: 0, peakAlive: 0, taps: [] };
    window.__audio = audio;
    const NativeContext = window.AudioContext;
    window.AudioContext = class extends NativeContext {
      constructor(...rest) {
        super(...rest);
        audio.contexts.push(this);
      }
    };
    // Oscillators, buffer sources and constant sources each have their own start(); count them all.
    for (const Source of [OscillatorNode, AudioBufferSourceNode, ConstantSourceNode]) {
      const nativeStart = Source.prototype.start;
      Source.prototype.start = function (...rest) {
        audio.started += 1;
        audio.peakAlive = Math.max(audio.peakAlive, audio.started - audio.ended);
        this.addEventListener("ended", () => {
          audio.ended += 1;
        });
        return nativeStart.apply(this, rest);
      };
    }
    const nativeConnect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (destination, ...rest) {
      const result = nativeConnect.call(this, destination, ...rest);
      if (destination instanceof AudioDestinationNode) {
        const analyser = destination.context.createAnalyser();
        analyser.fftSize = 2048;
        nativeConnect.call(this, analyser); // tap: the analyser is not connected onwards
        audio.taps.push(analyser);
      }
      return result;
    };
  });

  /** Loudest 2048-sample RMS (dBFS) seen at the output during `ms`. */
  const level = (ms) => page.evaluate(async (duration) => {
    const tap = window.__audio.taps.at(-1);
    if (!tap) return -Infinity;
    const buffer = new Float32Array(tap.fftSize);
    let peak = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < duration) {
      tap.getFloatTimeDomainData(buffer);
      let sum = 0;
      for (const v of buffer) sum += v * v;
      peak = Math.max(peak, Math.sqrt(sum / buffer.length));
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    return 20 * Math.log10(Math.max(peak, 1e-9));
  }, ms);
  const stats = () => page.evaluate(() => ({
    contexts: window.__audio.contexts.length,
    state: window.__audio.contexts[0]?.state ?? null,
    started: window.__audio.started,
    ended: window.__audio.ended,
    peakAlive: window.__audio.peakAlive,
  }));
  const toggle = (text) => page.locator("label.toggle-control", { hasText: text });
  const select = (optionText) => page.locator("select").filter({ has: page.locator("option", { hasText: optionText }) });

  console.log(`\n■ 실제 앱 소리 점검 — ${url}`);
  await page.goto(url, { waitUntil: "networkidle" });

  let s = await stats();
  check("L1 첫 클릭 전에는 오디오를 만들지 않는다", s.contexts === 0 && s.started === 0, `AudioContext ${s.contexts}개, 소리 원 ${s.started}개`);

  await page.locator(".note-button").nth(3).click(); // 도 (C5)
  await sleep(150);
  const first = await level(450);
  s = await stats();
  check("L2 클릭하면 소리가 난다", s.contexts === 1 && s.state === "running" && first > -40, `AudioContext ${s.contexts}개(${s.state}), 출력 ${first.toFixed(1)} dBFS (기준 > -40)`);

  await sleep(2200);
  const startedBefore = (await stats()).started;
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press("ArrowRight");
    await sleep(110); // faster than the attack settles: every note is tongued again
  }
  const fast = await level(250);
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press("ArrowLeft");
    await sleep(260); // a breath apart: notes slur into each other
  }
  const slow = await level(250);
  s = await stats();
  check("L3 빠르게 넘겨도 하나의 오디오와 소리", s.contexts === 1 && fast > -45 && slow > -45 && s.started > startedBefore,
    `연타 출력 ${fast.toFixed(1)} dBFS, 이어 부는 속도 ${slow.toFixed(1)} dBFS, 동시에 살아 있던 소리 원 최대 ${s.peakAlive}개, AudioContext ${s.contexts}개`);
  check("L4 겹쳐 쌓이지 않는다", s.peakAlive <= 28, `소리 원 동시 최대 ${s.peakAlive}개 (기준 ≤ 28 = 4음, 한 음 = 소리 원 7개)`);

  let before = (await stats()).started;
  await toggle("비브라토").click();
  await sleep(120);
  const afterVibrato = (await stats()).started;
  await select("따뜻하고 부드럽게").selectOption("warm");
  await sleep(120);
  const afterVoicing = (await stats()).started;
  await select("짧게").selectOption("short");
  await sleep(120);
  const afterLength = (await stats()).started;
  check("L5 설정을 바꾸면 바로 들려준다", afterVibrato > before && afterVoicing > afterVibrato && afterLength > afterVoicing,
    `비브라토 +${afterVibrato - before}, 음색 +${afterVoicing - afterVibrato}, 소리 길이 +${afterLength - afterVoicing} (소리 원 수)`);

  await sleep(900);
  await toggle("음정 소리").click();
  await page.locator(".note-button").nth(6).click();
  await sleep(450);
  const muted = await level(200);
  s = await stats();
  const disabled = [
    await toggle("비브라토").locator("input").isDisabled(),
    await select("따뜻하고 부드럽게").isDisabled(),
    await select("짧게").isDisabled(),
  ];
  before = s.started;
  await page.locator(".note-button").nth(8).click();
  await sleep(200);
  check("L6 소리를 끄면 조용하고 관련 설정이 잠긴다", muted < -60 && disabled.every(Boolean) && (await stats()).started === before,
    `출력 ${muted.toFixed(1)} dBFS (기준 < -60), 잠김 ${disabled.join("/")}, 끈 뒤 새 소리 원 ${(await stats()).started - before}개`);

  await toggle("음정 소리").click();
  await sleep(150);
  const back = await level(450);
  check("L7 다시 켜면 들려준다", back > -40, `출력 ${back.toFixed(1)} dBFS (기준 > -40)`);

  await sleep(200);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await sleep(450);
  const hidden = await level(200);
  check("L8 탭을 떠나면 소리를 멈춘다", hidden < -60, `출력 ${hidden.toFixed(1)} dBFS (기준 < -60)`);

  await sleep(4500);
  s = await stats();
  check("L9 끝난 소리는 모두 정리된다", s.started > 0 && s.ended === s.started && s.contexts === 1,
    `시작 ${s.started}개 / 끝 ${s.ended}개, AudioContext ${s.contexts}개`);
  check("L10 오류가 없다", errors.length === 0, errors.length ? errors.slice(0, 3).join(" | ") : "페이지 오류·콘솔 오류 0건");
} finally {
  await browser.close();
}

const failed = rows.filter(([, ok]) => !ok);
console.log(`\n통과 ${rows.length - failed.length} / 실패 ${failed.length}`);
process.exit(failed.length ? 1 : 0);
