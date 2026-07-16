import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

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
