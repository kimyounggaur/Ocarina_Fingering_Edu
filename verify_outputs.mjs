import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STRIP_ORDER, miniStripData } from "./src/hand.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, "out");
const notes = JSON.parse(await readFile(path.join(root, "src", "notes.json"), "utf8"));
const rootFiles = await readdir(output);
const ghostFiles = await readdir(path.join(output, "ghost"));
const rootSvgs = rootFiles.filter((name) => name.endsWith(".svg"));
const ghostSvgs = ghostFiles.filter((name) => name.endsWith(".svg"));

assert.equal(notes.length, 20, "notes.json must contain 20 notes");
assert.equal(rootSvgs.length, 21, "out must contain 20 note SVGs and one poster SVG");
assert.equal(ghostSvgs.length, 20, "out/ghost must contain 20 SVGs");
await stat(path.join(output, "chart.html"));

for (const filename of rootSvgs) {
  const source = await readFile(path.join(output, filename), "utf8");
  assert.doesNotMatch(source, /<filter\b/i, `${filename} must not use SVG filters`);
  assert.doesNotMatch(source, /<(mask|clipPath)\b/i, `${filename} must not use masks or clip paths`);
  // Cards are standalone files (PDF, print, other renderers): colours must be concrete.
  assert.doesNotMatch(source, /var\(--/, `${filename} must not depend on CSS variables`);
}

// Line look (the default): every hole carries its state, so the drawn disc can be audited.
const lineLook = process.env.OCARINA_LOOK !== "color";
if (lineLook) {
  for (const note of notes) {
    const source = await readFile(path.join(output, `note_${note.id}.svg`), "utf8");
    for (const id of STRIP_ORDER) {
      const expected = (note.half || []).includes(id)
        ? "half"
        : note.closed.includes(id) ? "closed" : "open";
      const marker = source.match(new RegExp(`data-hole="${id}" data-state="(open|closed|half)"`));
      assert.ok(marker, `${note.id}/${id} hole marker missing in the card`);
      assert.equal(marker[1], expected, `${note.id}/${id} is drawn as ${marker[1]} but the note says ${expected}`);
    }
  }
}

for (const note of notes) {
  const strip = miniStripData(note);
  assert.equal(strip.length, 12, `${note.id} strip must expose 12 holes`);
  for (const entry of strip) {
    const expected = (note.half || []).includes(entry.id)
      ? "half"
      : note.closed.includes(entry.id) ? "closed" : "open";
    assert.equal(entry.status, expected, `${note.id}/${entry.id} strip mismatch`);
  }
}

const doNote = notes.find((note) => note.id === "do");
const doStrip = miniStripData(doNote).map((entry) => entry.symbol);
assert.deepEqual(doStrip, ["●", "●", "●", "●", "●", "●", "●", "●", "●", "○", "○", "○"]);

const lowLa = await readFile(path.join(output, "note_lowLa.svg"), "utf8");
assert.match(lowLa, /data-bridge="L2"/);
assert.match(lowLa, /data-bridge="R5"/);
const lowLaSharp = await readFile(path.join(output, "note_lowLaS.svg"), "utf8");
assert.doesNotMatch(lowLaSharp, /data-bridge="R5"/);
const highDoSharp = await readFile(path.join(output, "note_highDoS.svg"), "utf8");
assert.match(highDoSharp, />½<\/text>/);

console.log(`OUTPUT AUDIT PASS · SVG 41 · chart.html 1 · filter/mask/clipPath 0 · css-var 0${lineLook ? " · hole states 240/240" : ""}`);
