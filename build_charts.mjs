import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { COLORS, FONT, renderNoteCard } from "./src/hand.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, "out");
const notes = JSON.parse(await readFile(path.join(root, "src", "notes.json"), "utf8"));
const naturalMidis = new Set([69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86, 88]);
const naturalNotes = notes.filter((note) => naturalMidis.has(note.midi));
// OCARINA_LOOK=color regenerates the previous painted-skin charts; the default is the line look.
const look = process.env.OCARINA_LOOK === "color" ? "color" : "line";

await mkdir(path.join(output, "ghost"), { recursive: true });

for (const note of notes) {
  await writeFile(path.join(output, `note_${note.id}.svg`), renderNoteCard(note, { look }), "utf8");
  await writeFile(path.join(output, "ghost", `note_${note.id}.svg`), renderNoteCard(note, { look, ghost: true }), "utf8");
}

function cardBody(svg) {
  return svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
}

function posterLegend() {
  return [
    `<g transform="translate(42 96)" font-family="${FONT}">`,
    `<circle cx="10" cy="10" r="9" fill="${COLORS.left}"/><text x="28" y="15" font-size="14" font-weight="700" fill="${COLORS.ink}">● 막기 · 왼손</text>`,
    `<circle cx="180" cy="10" r="9" fill="${COLORS.right}"/><text x="198" y="15" font-size="14" font-weight="700" fill="${COLORS.ink}">● 막기 · 오른손</text>`,
    `<circle cx="372" cy="10" r="9" fill="#fff" stroke="${COLORS.openStroke}" stroke-width="2"/><text x="390" y="15" font-size="14" font-weight="700" fill="${COLORS.ink}">○ 열기</text>`,
    `<circle cx="477" cy="10" r="9" fill="#fff" stroke="${COLORS.openStroke}" stroke-width="2"/><path d="M468 10 A9 9 0 0 0 486 10 L468 10Z" fill="${COLORS.left}"/><text x="495" y="15" font-size="14" font-weight="700" fill="${COLORS.ink}">◐ 반만 막기</text>`,
    `<text x="680" y="15" font-size="13" fill="${COLORS.muted}">카드 아래 12칸은 LT·RT | 왼손 | 오른손 순서입니다.</text>`,
    `</g>`,
  ].join("");
}

const posterWidth = 1200;
const posterHeight = 1510;
const cardScale = 0.78;
const cardWidth = 460 * cardScale;
const cardHeight = 400 * cardScale;
const gapX = 22;
const gapY = 17;
const startX = 42;
const startY = 136;
const cards = naturalNotes.map((note, index) => {
  const column = index % 3;
  const row = Math.floor(index / 3);
  const x = startX + column * (cardWidth + gapX);
  const y = startY + row * (cardHeight + gapY);
  return `<svg x="${x}" y="${y}" width="${cardWidth}" height="${cardHeight}" viewBox="0 0 460 400">${cardBody(renderNoteCard(note, { look }))}</svg>`;
}).join("");

const poster = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${posterWidth} ${posterHeight}" width="${posterWidth}" height="${posterHeight}" font-family="${FONT}">`,
  `<rect width="${posterWidth}" height="${posterHeight}" fill="${COLORS.background}"/><rect width="${posterWidth}" height="8" fill="${COLORS.cobalt}"/>`,
  `<text x="42" y="58" font-size="34" font-weight="800" fill="${COLORS.ink}">오카리나 리얼 핸드 온음 운지표 · 12공 알토 C</text>`,
  `<text x="44" y="82" font-size="14" fill="${COLORS.muted}">낮은 라(A4) → 높은 미(E6) · 실제 손 모양 + 12칸 상태 스트립</text>`,
  posterLegend(),
  cards,
  `<text x="42" y="1482" font-size="12" fill="${COLORS.muted}">● 막기 · ○ 열기 · ◐ 반홀 / 노래구멍은 항상 열어 둡니다.</text>`,
  `<text x="1158" y="1482" text-anchor="end" font-size="12" fill="${COLORS.muted}">오카리나 손끝 교실</text>`,
  `</svg>`,
].join("");

await writeFile(path.join(output, "poster_natural.svg"), poster, "utf8");

const chartHtml = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>오카리나 리얼 핸드 운지 차트 · 20음</title>
  <style>
    :root{--paper:#FAF6EF;--ink:#2B2B2B;--cobalt:#2E5AAC;--line:#ECE4D6}
    *{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:Pretendard,"Noto Sans KR","Noto Sans CJK KR",sans-serif}
    header{max-width:1120px;margin:auto;padding:48px 24px 24px}h1{margin:0 0 8px;font-size:34px}header p{margin:0;color:#7E776E;line-height:1.7}.guide{margin-top:18px;padding:15px 18px;border-left:4px solid var(--cobalt);background:#fff;border-radius:0 12px 12px 0}
    main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;max-width:1120px;margin:auto;padding:20px 24px 64px}.card{break-inside:avoid;page-break-inside:avoid}.card img{display:block;width:100%;height:auto}.card a{display:block;color:inherit;text-decoration:none}
    @media(max-width:720px){main{grid-template-columns:1fr;padding-inline:12px}header{padding-inline:18px}}
    @page{size:A4 portrait;margin:9mm}
    @media print{body{background:#fff}header{padding:0 0 6mm}header h1{font-size:20pt}.guide{font-size:9pt;margin-top:3mm;padding:2mm 3mm}main{grid-template-columns:repeat(2,1fr);gap:4mm;padding:0;max-width:none}.card{break-inside:avoid;page-break-inside:avoid}}
  </style>
</head>
<body>
  <header>
    <h1>오카리나 리얼 핸드 운지 차트</h1>
    <p>12공 알토 C · 낮은 라(A4)부터 높은 미(E6)까지 20음</p>
    <p class="guide"><strong>조옮김 안내</strong> · 이 차트는 알토 C 기준입니다. 다른 조의 오카리나는 같은 손 모양을 사용하되 실제 울리는 음 이름이 달라집니다. 악기 표기와 합주 악보를 함께 확인하세요.</p>
  </header>
  <main>
    ${notes.map((note) => `<article class="card"><a href="note_${note.id}.svg"><img src="note_${note.id}.svg" alt="${note.name} ${note.pitch} 운지 카드"></a></article>`).join("\n    ")}
  </main>
</body>
</html>`;

await writeFile(path.join(output, "chart.html"), chartHtml, "utf8");

const generated = 20 + 20 + 1;
const doSize = Buffer.byteLength(renderNoteCard(notes.find((note) => note.id === "do"), { look }), "utf8");
console.log(`Generated ${generated} SVG files + chart.html in ${output} (look: ${look})`);
console.log(`note_do.svg: ${doSize.toLocaleString()} bytes`);
console.log(`PDF: python -c "import cairosvg; cairosvg.svg2pdf(url='out/poster_natural.svg', write_to='out/poster.pdf')"`);
