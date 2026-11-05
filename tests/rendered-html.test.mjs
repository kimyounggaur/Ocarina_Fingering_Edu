import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  LABEL_RULES,
  applyNote,
  changedHoleIds,
  describeHole,
  holeStatus,
  interpolateScene,
  renderFrontSVG,
  renderNoteCard,
} from "../src/hand.js";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the Korean ocarina learning app", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<html lang="ko">/i);
  assert.match(html, /오카리나 손끝 교실/);
  assert.match(html, /손의 움직임/);
  assert.match(html, /20음 전체 차트/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
});

test("ships the learning aids switched on, with their controls", async () => {
  const html = await (await render()).text();
  // finger numbers + hand names are drawn into the first paint, so there is no layout jump
  assert.equal((html.match(/data-badge="/g) ?? []).length, 10);
  assert.match(html, /class="hand-label"/);
  for (const label of ["번호·이름 표시", "바뀐 구멍 표시", "좌우 반전", "그림 스타일", "피부톤"]) {
    assert.ok(html.includes(label), `missing control: ${label}`);
  }
  // the ocarina voice: sound on by default, with its own switches (they are only enabled while the sound is on)
  for (const label of ["음정 소리", "비브라토", "오카리나 음색", "소리 길이", "균형", "맑고 밝게", "따뜻하고 부드럽게", "짧게", "보통", "길게"]) {
    assert.ok(html.includes(label), `missing sound control: ${label}`);
  }
  assert.doesNotMatch(html, /toggle-control is-disabled/, "the sound switches start enabled");
  assert.match(html, /손가락이나 아래 12칸을 눌러/);
  assert.match(html, /점선 원 = 직전 음에서 바뀐 구멍/);
  // the 12 hole cells are buttons (keyboard + touch), not decoration
  assert.equal((html.match(/<button[^>]*class="state-dot[^"]*"/g) ?? []).length, 12);
  assert.doesNotMatch(html, /<filter\b/i);
});

test("keeps the immutable 20-note data and geometry workflow", async () => {
  const [notesSource, handSource, packageSource] = await Promise.all([
    readFile(new URL("../src/notes.json", import.meta.url), "utf8"),
    readFile(new URL("../src/hand.js", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);
  const notes = JSON.parse(notesSource);
  assert.equal(notes.length, 20);
  assert.deepEqual(notes.map((note) => note.midi), Array.from({ length: 20 }, (_, index) => 69 + index));
  assert.match(handSource, /export function solveIK/);
  assert.match(handSource, /export function skinFinger/);
  assert.match(handSource, /export function renderHand/);
  assert.doesNotMatch(handSource, /<filter\b/i);
  assert.match(packageSource, /"charts": "node build_charts\.mjs"/);
  assert.match(packageSource, /"verify":/);
  assert.doesNotMatch(packageSource, /react-loading-skeleton/);
});

const notes = JSON.parse(await readFile(new URL("../src/notes.json", import.meta.url), "utf8"));
const noteOf = (id) => notes.find((note) => note.id === id);

test("line look reads holes as discs: open = dark disc, covered = rim only", () => {
  const svg = renderFrontSVG(noteOf("do"));
  assert.match(svg, /data-hole="R4" data-state="open"/);
  assert.match(svg, /data-hole="R3" data-state="closed"/);
  assert.doesNotMatch(svg, /linearGradient/);
  assert.doesNotMatch(svg, /var\(--/);
});

test("the previous painted look stays available and unchanged in kind", () => {
  const svg = renderFrontSVG(noteOf("do"), { look: "color" });
  assert.match(svg, /linearGradient/);
  assert.doesNotMatch(svg, /data-state=/);
});

test("learning aids are opt-in, so cards and posters stay clean", () => {
  const plain = renderFrontSVG(noteOf("re"));
  assert.doesNotMatch(plain, /finger-badge|hand-label|change-ring|focus-ring|mirrored/);
  const rich = renderFrontSVG(noteOf("re"), {
    numbers: true,
    labels: true,
    mirror: true,
    changed: ["R3"],
    focus: "L3",
  });
  assert.equal((rich.match(/class="finger-badge"/g) ?? []).length, 8);
  assert.match(rich, /class="mirrored"/);
  assert.match(rich, /class="change-ring"/);
  assert.match(rich, /class="focus-ring"/);
  assert.match(rich, new RegExp(`viewBox="${LABEL_RULES.viewBox.front.labelled}"`));
  // text inside the mirrored scene is flipped back so Korean stays readable
  assert.match(rich, /<text class="hand-label"[^>]*transform="translate\(\d+ 0\) scale\(-1 1\)"/);
  // the card embeds the same scenes and must not grow badges unless asked
  assert.doesNotMatch(renderNoteCard(noteOf("re")), /finger-badge/);
});

test("hole helpers agree with the note data", () => {
  assert.deepEqual(changedHoleIds(noteOf("do"), noteOf("re")), ["R3"]);
  assert.deepEqual(changedHoleIds(noteOf("do"), noteOf("do")), []);
  assert.equal(holeStatus(noteOf("highDoS"), "LT"), "half");
  assert.equal(holeStatus(noteOf("lowLa"), "RS"), "closed");
  assert.equal(describeHole("L2").label, "왼손 검지(2번)");
  assert.equal(describeHole("LS").label, "왼손 검지(2번) 보조구멍");
  assert.equal(describeHole("RT").number, 1);
  assert.equal(describeHole("nope"), null);
});

test("a hole is not drawn covered before the fingertip lands", () => {
  const from = applyNote(noteOf("si"));
  const to = applyNote(noteOf("la"));
  const early = interpolateScene(from, to, 20);
  assert.equal(early.done, false);
  assert.match(renderFrontSVG(noteOf("la"), {}, early.scene), /data-hole="L2" data-state="open"/);
  assert.match(renderFrontSVG(noteOf("la"), {}, to), /data-hole="L2" data-state="closed"/);
});

test("index finger lands on its main hole first, then slides over the auxiliary hole", () => {
  const from = applyNote(noteOf("si"));
  const to = applyNote(noteOf("la"));
  const landed = interpolateScene(from, to, 0.4 * 190).scene.chains.L2;
  const tip = landed.points[2];
  const hole = landed.finger.hole;
  assert.ok(Math.hypot(tip.x - hole.x, tip.y - hole.y) < 8, "fingertip should sit on the main hole");
  assert.equal(landed.bridge, 0, "no bridge to the auxiliary hole yet");
  const sliding = interpolateScene(from, to, 0.9 * 190).scene.chains.L2;
  assert.ok(sliding.bridge > 0.5, "bridge to the auxiliary hole is forming");
});
