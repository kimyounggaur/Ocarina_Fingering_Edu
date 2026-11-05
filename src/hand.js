/**
 * Ocarina real-hand renderer.
 * Dependency-free ES2017 module: usable in browsers and Node.
 */

export const FONT = "Pretendard, Noto Sans KR, Noto Sans CJK KR, sans-serif";

export const COLORS = Object.freeze({
  background: "#FAF6EF",
  card: "#FFFFFF",
  ink: "#2B2B2B",
  muted: "#8A8378",
  clayTop: "#E7A877",
  clayBottom: "#C97B4A",
  clayStroke: "#A2592E",
  cobalt: "#2E5AAC",
  left: "#E0407B",
  right: "#37474F",
  open: "#FFFFFF",
  openStroke: "#B0A89B",
  border: "#ECE4D6",
});

export const SKIN_TONES = Object.freeze({
  basic: { start: "#F4D8BE", end: "#E4B896" },
  deep: { start: "#C89A72", end: "#A9784F" },
  light: { start: "#FBE7D4", end: "#F0CCAB" },
});

export const LOOKS = Object.freeze(["line", "color"]);

/**
 * "line" look: flat fills and one uniform ink outline, the visual grammar of the
 * supplied fingering illustrations. Geometry (HOLES / HANDS / POSE_RULES) is shared
 * with the "color" look, so verify_hand.py audits exactly what is drawn.
 */
export const LINE_LOOK = Object.freeze({
  ink: COLORS.ink,
  strokeWidth: 3.6, // 8px on a 1964px artboard = 0.41% of the 900-unit viewBox
  creaseScale: 0.55,
  nailScale: 0.6,
  bodyFill: "#FFFFFF",
  handFills: Object.freeze({ basic: "#FFF3E6", deep: "#DDB48E", light: "#FFFAF4" }),
});

export const HOLES = Object.freeze({
  L5: { id: "L5", x: 228, y: 150, r: 13, side: "L", view: "front" },
  L4: { id: "L4", x: 315, y: 126, r: 17, side: "L", view: "front" },
  L3: { id: "L3", x: 402, y: 114, r: 19, side: "L", view: "front" },
  L2: { id: "L2", x: 487, y: 118, r: 18, side: "L", view: "front" },
  LS: { id: "LS", x: 516, y: 166, r: 8, side: "L", view: "front", owner: "L2" },
  R2: { id: "R2", x: 582, y: 178, r: 19, side: "R", view: "front" },
  R3: { id: "R3", x: 660, y: 190, r: 18, side: "R", view: "front" },
  R4: { id: "R4", x: 732, y: 200, r: 15, side: "R", view: "front" },
  R5: { id: "R5", x: 796, y: 206, r: 13, side: "R", view: "front" },
  RS: { id: "RS", x: 765, y: 242, r: 8, side: "R", view: "front", owner: "R5" },
  LT: { id: "LT", x: 606, y: 172, r: 21, side: "L", view: "back" },
  RT: { id: "RT", x: 360, y: 224, r: 19, side: "R", view: "back" },
});

const finger = (id, hole, mcp, L1, L2, wBase, wTip, side) => ({
  id,
  hole: { x: hole.x, y: hole.y, r: hole.r },
  mcp,
  L1,
  L2,
  wBase,
  wTip,
  side,
});

export const HANDS = Object.freeze({
  front: {
    left: {
      wrist: { x: 360, y: -150 },
      bend: -1,
      fingers: [
        finger("L2", HOLES.L2, { x: 497, y: -22 }, 82, 68, 44, 40, "L"),
        finger("L3", HOLES.L3, { x: 398, y: -41 }, 90, 75, 46, 42, "L"),
        finger("L4", HOLES.L4, { x: 305, y: -20 }, 85, 70, 42, 38, "L"),
        finger("L5", HOLES.L5, { x: 214, y: 37 }, 66, 54, 34, 30, "L"),
      ],
    },
    right: {
      wrist: { x: 700, y: 470 },
      bend: 1,
      fingers: [
        finger("R2", HOLES.R2, { x: 566, y: 319 }, 82, 68, 46, 42, "R"),
        finger("R3", HOLES.R3, { x: 652, y: 345 }, 90, 75, 46, 40, "R"),
        finger("R4", HOLES.R4, { x: 742, y: 346 }, 85, 70, 42, 34, "R"),
        finger("R5", HOLES.R5, { x: 808, y: 319 }, 66, 54, 34, 30, "R"),
      ],
    },
  },
  back: {
    LT: {
      ...finger("LT", HOLES.LT, { x: 598, y: 332 }, 95, 75, 52, 46, "L"),
      bend: 1,
      wrist: { x: 622, y: 510 },
    },
    RT: {
      ...finger("RT", HOLES.RT, { x: 348, y: 384 }, 95, 75, 50, 42, "R"),
      bend: -1,
      wrist: { x: 326, y: 535 },
    },
  },
});

export const POSE_RULES = Object.freeze({
  upClearance: 6,
  upHoleFactor: 1,
  upFanDegreesByFinger: { L2: 10, R2: 11, LT: 10 },
  slidAdvance: 7,
  maxReachRatio: 0.98,
  outwardBendIds: ["R5"],
  pipBulge: 1.08,
  sampleCount: 12,
  pressDuration: 190,
  releaseDuration: 160,
});

const FRONT_HOLE_ORDER = ["L5", "L4", "L3", "L2", "LS", "R2", "R3", "R4", "R5", "RS"];
export const STRIP_ORDER = Object.freeze(["LT", "RT", "L2", "L3", "L4", "L5", "LS", "R2", "R3", "R4", "R5", "RS"]);

/** Names used by finger badges, tap captions and the hole strip. */
export const FINGER_INFO = Object.freeze({
  LT: { hand: "왼손", number: 1, name: "엄지" },
  L2: { hand: "왼손", number: 2, name: "검지" },
  L3: { hand: "왼손", number: 3, name: "중지" },
  L4: { hand: "왼손", number: 4, name: "약지" },
  L5: { hand: "왼손", number: 5, name: "새끼" },
  RT: { hand: "오른손", number: 1, name: "엄지" },
  R2: { hand: "오른손", number: 2, name: "검지" },
  R3: { hand: "오른손", number: 3, name: "중지" },
  R4: { hand: "오른손", number: 4, name: "약지" },
  R5: { hand: "오른손", number: 5, name: "새끼" },
});

/**
 * Placement of the optional labels (finger badges, hand names, song-hole label).
 * dump_skeleton.mjs exports these so verify_hand.py can audit their clearance (C9/C10).
 */
export const LABEL_RULES = Object.freeze({
  badge: { radius: 17, fontSize: 20, thumbScale: 1.35, offsetFinger: 24, offsetThumb: 56 },
  handLabel: {
    positions: {
      left: { x: 78, y: -34, size: 24 },
      right: { x: 846, y: 508, size: 24 },
      LT: { x: 770, y: 508, size: 40 },
      RT: { x: 150, y: 508, size: 40 },
    },
    text: { left: "왼손", right: "오른손", LT: "왼손 엄지", RT: "오른손 엄지" },
  },
  // The back view is drawn small, so its labels are larger in viewBox units.
  edge: {
    x: 830,
    title: { text: "엣지", y: 204, size: 38 },
    subtitle: { text: "노래구멍", y: 240, size: 30 },
    leader: [[800, 258], [690, 268]],
  },
  ring: { change: 9, focus: 17 }, // concentric when a hole is both changed and focused
  viewBox: {
    front: { plain: "0 -70 900 610", labelled: "0 -88 900 628" },
    back: { plain: "0 -24 900 546", labelled: "0 -24 900 546" },
  },
});

export const BODY_PATHS = Object.freeze({
  front: "M 150 120 C 150 70 250 56 350 60 C 470 64 600 92 720 130 C 800 156 858 196 862 232 C 862 256 828 270 770 274 C 660 282 520 288 410 296 C 320 302 250 300 206 296 L 196 330 C 194 360 150 364 132 352 C 116 340 116 300 138 286 C 150 278 156 250 150 224 C 132 200 120 160 150 120 Z",
  back: "M 750 120 C 750 70 650 56 550 60 C 430 64 300 92 180 130 C 100 156 42 196 38 232 C 38 256 72 270 130 274 C 240 282 380 288 490 296 C 580 302 650 300 694 296 L 704 330 C 706 360 750 364 768 352 C 784 340 784 300 762 286 C 750 278 744 250 750 224 C 768 200 780 160 750 120 Z",
});

function allFingerEntries() {
  return [
    ...HANDS.front.left.fingers.map((value) => ({ value, bend: HANDS.front.left.bend, view: "front", hand: "left" })),
    ...HANDS.front.right.fingers.map((value) => ({ value, bend: HANDS.front.right.bend, view: "front", hand: "right" })),
    { value: HANDS.back.LT, bend: HANDS.back.LT.bend, view: "back", hand: "LT" },
    { value: HANDS.back.RT, bend: HANDS.back.RT.bend, view: "back", hand: "RT" },
  ];
}

function assertSkeleton() {
  for (const { value } of allFingerEntries()) {
    const reach = value.L1 + value.L2;
    const ratio = distance(value.mcp, value.hole) / reach;
    if (ratio > 0.97 || ratio < 0.9) {
      throw new Error(`${value.id}: MCP→hole/reach ratio ${ratio.toFixed(3)} is outside 0.90–0.97`);
    }
    const padR = value.wTip / 2;
    if (padR < value.hole.r + 1) {
      throw new Error(`${value.id}: pad radius must exceed its hole radius by at least 1px`);
    }
  }
}

function point(x, y) {
  return { x, y };
}

function add(a, b) {
  return point(a.x + b.x, a.y + b.y);
}

function sub(a, b) {
  return point(a.x - b.x, a.y - b.y);
}

function mul(a, scalar) {
  return point(a.x * scalar, a.y * scalar);
}

function length(a) {
  return Math.hypot(a.x, a.y);
}

function distance(a, b) {
  return length(sub(a, b));
}

function normalize(a) {
  const d = length(a) || 1;
  return point(a.x / d, a.y / d);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpPoint(a, b, t) {
  return point(lerp(a.x, b.x, t), lerp(a.y, b.y, t));
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function fmt(value) {
  return Number(value.toFixed(1));
}

function angleOf(vector) {
  return Math.atan2(vector.y, vector.x);
}

function angleDelta(from, to) {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function hexParts(hex) {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16));
}

function darken(hex, amount = 0.15) {
  const parts = hexParts(hex);
  return `#${parts.map((part) => Math.round(part * (1 - amount)).toString(16).padStart(2, "0")).join("")}`;
}

function mixHex(from, to, amount) {
  const a = hexParts(from);
  const b = hexParts(to);
  return `#${a.map((part, index) => Math.round(part + (b[index] - part) * amount).toString(16).padStart(2, "0")).join("")}`;
}

function smoothstep(value) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeId(value) {
  return String(value).replace(/[^a-zA-Z0-9_-]/g, "-");
}

export function solveIK(mcp, target, L1, L2, bend) {
  const delta = sub(target, mcp);
  const rawDistance = length(delta);
  const d = clamp(rawDistance, Math.abs(L1 - L2) + 1, L1 + L2 - 1);
  const theta = Math.atan2(delta.y, delta.x);
  const cosA1 = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const a1 = Math.acos(cosA1);
  // SVG's positive Y axis points downward, so the documented mathematical
  // bend sign must be mirrored when it is applied to screen coordinates.
  const jointAngle = theta - bend * a1;
  const pip = point(mcp.x + L1 * Math.cos(jointAngle), mcp.y + L1 * Math.sin(jointAngle));
  const tip = point(target.x, target.y);
  return [point(mcp.x, mcp.y), pip, tip];
}

export function poseOf(note, fingerId) {
  const closed = new Set(note.closed || []);
  const half = new Set(note.half || []);
  if (fingerId === "L2") return closed.has("LS") ? "SLID" : closed.has("L2") ? "DOWN" : "UP";
  if (fingerId === "R5") return closed.has("RS") ? "SLID" : closed.has("R5") ? "DOWN" : "UP";
  if (fingerId === "LT") return half.has("LT") ? "HALF" : closed.has("LT") ? "DOWN" : "UP";
  return closed.has(fingerId) ? "DOWN" : "UP";
}

export function targetForPose(fingerDef, pose) {
  const hole = fingerDef.hole;
  const towardMcp = normalize(sub(fingerDef.mcp, hole));
  const padR = fingerDef.wTip / 2;
  if (pose === "UP") {
    // Center separation = hole radius + finger-pad radius + visible gap.
    // This preserves the requested 6px clearance without over-curling PIP.
    const offset = POSE_RULES.upHoleFactor * hole.r + padR + POSE_RULES.upClearance;
    const baseAngle = angleOf(towardMcp);
    const fanSign = fingerDef.side === "R" ? -1 : 1;
    const fanDegrees = POSE_RULES.upFanDegreesByFinger[fingerDef.id] || 0;
    const angle = baseAngle + fanSign * (fanDegrees * Math.PI / 180);
    return add(hole, point(Math.cos(angle) * offset, Math.sin(angle) * offset));
  }
  if (pose === "SLID") {
    const requested = add(hole, mul(towardMcp, -POSE_RULES.slidAdvance));
    const delta = sub(requested, fingerDef.mcp);
    const maximum = (fingerDef.L1 + fingerDef.L2) * POSE_RULES.maxReachRatio;
    return length(delta) > maximum
      ? add(fingerDef.mcp, mul(normalize(delta), maximum))
      : requested;
  }
  if (pose === "HALF") return add(hole, mul(towardMcp, padR));
  return point(hole.x, hole.y);
}

function buildChain(fingerDef, pose, effectiveBend) {
  const target = targetForPose(fingerDef, pose);
  const points = solveIK(fingerDef.mcp, target, fingerDef.L1, fingerDef.L2, effectiveBend);
  return { id: fingerDef.id, finger: fingerDef, pose, points, target, bend: effectiveBend };
}

export function chainForPose(fingerDef, pose, bend) {
  const effectiveBend = POSE_RULES.outwardBendIds.includes(fingerDef.id) ? -bend : bend;
  return buildChain(fingerDef, pose, effectiveBend);
}

export function applyNote(note) {
  const chains = {};
  for (const { value, bend } of allFingerEntries()) {
    const pose = poseOf(note, value.id);
    chains[value.id] = chainForPose(value, pose, bend);
  }
  return { noteId: note.id, note, chains };
}

function chainPointAt(chain, t) {
  const [mcp, pip, tip] = chain;
  const l1 = distance(mcp, pip);
  const l2 = distance(pip, tip);
  const split = l1 / (l1 + l2);
  if (t <= split) return lerpPoint(mcp, pip, t / split);
  return lerpPoint(pip, tip, (t - split) / (1 - split));
}

function chainDirectionAt(chain, t) {
  const [mcp, pip, tip] = chain;
  const split = distance(mcp, pip) / (distance(mcp, pip) + distance(pip, tip));
  const d1 = normalize(sub(pip, mcp));
  const d2 = normalize(sub(tip, pip));
  const blendWidth = 0.12;
  if (t < split - blendWidth) return d1;
  if (t > split + blendWidth) return d2;
  const mix = clamp((t - (split - blendWidth)) / (blendWidth * 2), 0, 1);
  return normalize(lerpPoint(d1, d2, mix));
}

function smoothClosedPath(points) {
  if (points.length < 3) return "";
  let d = `M ${fmt(points[0].x)} ${fmt(points[0].y)}`;
  for (let i = 0; i < points.length; i += 1) {
    const p0 = points[(i - 1 + points.length) % points.length];
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    const p3 = points[(i + 2) % points.length];
    const c1 = point(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6);
    const c2 = point(p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6);
    d += ` C ${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(p2.x)} ${fmt(p2.y)}`;
  }
  return `${d} Z`;
}

function segmentCrossing(a, b, c, d) {
  const r = sub(b, a);
  const s = sub(d, c);
  const denominator = r.x * s.y - r.y * s.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / denominator;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / denominator;
  return t > 0 && t < 1 && u > 0 && u < 1 ? add(a, mul(r, t)) : null;
}

// Replaces every self-crossing loop of an offset polyline by its crossing point.
function removeLoops(points) {
  let list = points;
  let changed = true;
  while (changed) {
    changed = false;
    search: for (let i = 0; i < list.length - 1; i += 1) {
      for (let j = i + 2; j < list.length - 1; j += 1) {
        const hit = segmentCrossing(list[i], list[i + 1], list[j], list[j + 1]);
        if (hit) {
          list = [...list.slice(0, i + 1), hit, ...list.slice(j + 1)];
          changed = true;
          break search;
        }
      }
    }
  }
  return list;
}

export function skinFinger(chain, wBase, wTip, options = {}) {
  const samples = [];
  const split = distance(chain[0], chain[1]) / (distance(chain[0], chain[1]) + distance(chain[1], chain[2]));
  const v1 = normalize(sub(chain[1], chain[0]));
  const v2 = normalize(sub(chain[2], chain[1]));
  const turn = v1.x * v2.y - v1.y * v2.x;
  const bendAngle = Math.acos(clamp(v1.x * v2.x + v1.y * v2.y, -1, 1));
  const localShrink = clamp((bendAngle - Math.PI / 4) / (Math.PI / 2), 0, 1) * 0.2;
  for (let index = 0; index <= POSE_RULES.sampleCount; index += 1) {
    const t = index / POSE_RULES.sampleCount;
    const center = chainPointAt(chain, t);
    const direction = chainDirectionAt(chain, t);
    const normal = point(-direction.y, direction.x);
    const jointBell = Math.exp(-Math.pow((t - split) / 0.09, 2));
    const halfWidth = (lerp(wBase, wTip, t) / 2) * (1 + 0.08 * jointBell);
    const insideScale = 1 - localShrink * jointBell;
    const leftWidth = turn > 0 ? halfWidth * insideScale : halfWidth;
    const rightWidth = turn < 0 ? halfWidth * insideScale : halfWidth;
    samples.push({
      left: add(center, mul(normal, leftWidth)),
      right: add(center, mul(normal, -rightWidth)),
    });
  }

  const tip = chain[2];
  const tipDirection = normalize(sub(chain[2], chain[1]));
  const tipAngle = angleOf(tipDirection);
  const padR = wTip / 2;
  const cap = [];
  for (let index = 1; index <= 6; index += 1) {
    const angle = tipAngle + Math.PI / 2 - (Math.PI * index) / 7;
    cap.push(point(tip.x + Math.cos(angle) * padR, tip.y + Math.sin(angle) * padR));
  }

  let leftSide = samples.map((sample) => sample.left);
  let rightSide = samples.map((sample) => sample.right);
  if (options.cleanInner) {
    // A hairline outline exposes the small loop the inner offset forms at a tight bend.
    if (turn > 0) leftSide = removeLoops(leftSide);
    else if (turn < 0) rightSide = removeLoops(rightSide);
  }
  const outline = [
    ...leftSide,
    ...cap,
    ...rightSide.reverse(),
  ];
  return smoothClosedPath(outline);
}

export function skinPalm(hand) {
  if (Array.isArray(hand.fingers)) {
    const mcps = [...hand.fingers].sort((a, b) => a.mcp.x - b.mcp.x).map((item) => item.mcp);
    const first = mcps[0];
    const last = mcps[mcps.length - 1];
    const wristWidth = hand === HANDS.front.left ? 108 : 112;
    const leftWrist = point(hand.wrist.x - wristWidth, hand.wrist.y);
    const rightWrist = point(hand.wrist.x + wristWidth, hand.wrist.y);
    const middleA = mcps[1];
    const middleB = mcps[2];
    return [
      `M ${fmt(first.x - 16)} ${fmt(first.y + (hand.wrist.y < first.y ? 12 : -12))}`,
      `C ${fmt(first.x + 30)} ${fmt(first.y - 16)} ${fmt(middleA.x - 24)} ${fmt(middleA.y - 8)} ${fmt(middleA.x)} ${fmt(middleA.y)}`,
      `C ${fmt(middleA.x + 30)} ${fmt(middleA.y - 10)} ${fmt(middleB.x - 22)} ${fmt(middleB.y - 10)} ${fmt(middleB.x)} ${fmt(middleB.y)}`,
      `C ${fmt(middleB.x + 35)} ${fmt(middleB.y - 8)} ${fmt(last.x - 12)} ${fmt(last.y - 8)} ${fmt(last.x + 18)} ${fmt(last.y + (hand.wrist.y < last.y ? 12 : -12))}`,
      `C ${fmt(last.x + 52)} ${fmt((last.y + hand.wrist.y) / 2)} ${fmt(rightWrist.x)} ${fmt(hand.wrist.y + (hand.wrist.y < last.y ? 38 : -38))} ${fmt(rightWrist.x)} ${fmt(rightWrist.y)}`,
      `L ${fmt(leftWrist.x)} ${fmt(leftWrist.y)}`,
      `C ${fmt(leftWrist.x)} ${fmt(hand.wrist.y + (hand.wrist.y < first.y ? 38 : -38))} ${fmt(first.x - 54)} ${fmt((first.y + hand.wrist.y) / 2)} ${fmt(first.x - 16)} ${fmt(first.y + (hand.wrist.y < first.y ? 12 : -12))}`,
      "Z",
    ].join(" ");
  }

  const direction = normalize(sub(hand.wrist, hand.mcp));
  const normal = point(-direction.y, direction.x);
  const baseHalf = (hand.wBase * 1.5) / 2;
  const far = add(hand.mcp, mul(direction, 155));
  const a = add(hand.mcp, mul(normal, baseHalf));
  const b = add(hand.mcp, mul(normal, -baseHalf));
  const c = add(far, mul(normal, -baseHalf * 1.22));
  const d = add(far, mul(normal, baseHalf * 1.22));
  return `M ${fmt(a.x)} ${fmt(a.y)} C ${fmt(a.x + direction.x * 52)} ${fmt(a.y + direction.y * 52)} ${fmt(d.x)} ${fmt(d.y)} ${fmt(d.x)} ${fmt(d.y)} L ${fmt(c.x)} ${fmt(c.y)} C ${fmt(c.x)} ${fmt(c.y)} ${fmt(b.x + direction.x * 52)} ${fmt(b.y + direction.y * 52)} ${fmt(b.x)} ${fmt(b.y)} Q ${fmt(hand.mcp.x)} ${fmt(hand.mcp.y - baseHalf * 0.5)} ${fmt(a.x)} ${fmt(a.y)} Z`;
}

function skinPalette(skin = "basic") {
  const tone = SKIN_TONES[skin] || SKIN_TONES.basic;
  return {
    ...tone,
    stroke: darken(tone.end, 0.16),
    shadow: darken(tone.end, 0.24),
    crease: darken(tone.end, 0.18),
  };
}

function linePalette(skin = "basic", style = {}) {
  const fill = LINE_LOOK.handFills[skin] || LINE_LOOK.handFills.basic;
  return {
    look: "line",
    ink: LINE_LOOK.ink,
    fill,
    nailFill: mixHex(fill, "#FFFFFF", 0.45),
    strokeWidth: LINE_LOOK.strokeWidth * (style.strokeScale || 1),
  };
}

/**
 * Normalises drawing options. The library default is the line look; "color" keeps the
 * previous painted skin byte-for-byte (verified against the committed charts).
 */
function resolveStyle(opts = {}) {
  const look = opts.look === "color" ? "color" : "line";
  const holes = opts.holes === "real" || opts.holes === "ring" ? opts.holes : look === "line" ? "real" : "ring";
  return {
    look,
    holes,
    mirror: Boolean(opts.mirror),
    numbers: Boolean(opts.numbers),
    labels: Boolean(opts.labels),
    changed: Array.isArray(opts.changed) ? opts.changed : [],
    focus: typeof opts.focus === "string" ? opts.focus : null,
    strokeScale: opts.strokeScale > 0 ? opts.strokeScale : 1,
  };
}

function fingerDefOf(id) {
  const entry = allFingerEntries().find(({ value }) => value.id === id);
  return entry ? entry.value : null;
}

// Hand-name text sits on the hand colour; the pink is darkened so white digits and
// small labels keep at least 4.5:1 contrast.
const LEFT_TEXT = darken(COLORS.left, 0.14);
const LABEL_INK = "#5F594F";

function sideTextColor(side) {
  return side === "L" ? LEFT_TEXT : COLORS.right;
}

// Text drawn inside a horizontally mirrored scene is flipped back around its anchor.
function flipAttr(x, style) {
  return style.mirror ? ` transform="translate(${fmt(2 * x)} 0) scale(-1 1)"` : "";
}

function rotatedEllipse(center, rx, ry, angle, attrs = "") {
  return `<ellipse cx="${fmt(center.x)}" cy="${fmt(center.y)}" rx="${fmt(rx)}" ry="${fmt(ry)}" transform="rotate(${fmt((angle * 180) / Math.PI)} ${fmt(center.x)} ${fmt(center.y)})" ${attrs}/>`;
}

function lineAcross(center, normal, halfLength, attrs) {
  const a = add(center, mul(normal, halfLength));
  const b = add(center, mul(normal, -halfLength));
  return `<path d="M ${fmt(a.x)} ${fmt(a.y)} Q ${fmt(center.x + 1.5)} ${fmt(center.y + 1.5)} ${fmt(b.x)} ${fmt(b.y)}" ${attrs}/>`;
}

function renderBridge(chain, palette) {
  // In-flight chains carry a 0..1 `bridge` amount; static poses are all-or-nothing.
  const amount = chain.bridge ?? (chain.pose === "SLID" ? 1 : 0);
  if (amount <= 0.01) return "";
  const auxiliary = chain.id === "L2" ? HOLES.LS : HOLES.RS;
  const main = HOLES[chain.id];
  const center = point((main.x + auxiliary.x) / 2, (main.y + auxiliary.y) / 2);
  const axis = sub(auxiliary, main);
  const largestHole = Math.max(main.r, auxiliary.r);
  const rx = length(axis) / 2 + largestHole + 14;
  const ry = Math.max(0.42 * ((chain.finger.wBase + chain.finger.wTip) / 2), largestHole + 8);
  const angle = angleOf(axis);
  const opacity = amount >= 0.99 ? "1" : String(fmt(amount));
  if (palette.look === "line") {
    return rotatedEllipse(center, rx, ry, angle, `fill="${palette.fill}" stroke="${palette.ink}" stroke-width="${fmt(palette.strokeWidth * 0.7)}" opacity="${opacity}" data-bridge="${chain.id}"`);
  }
  return rotatedEllipse(center, rx, ry, angle, `fill="${palette.end}" stroke="${palette.stroke}" stroke-width="2" opacity="${opacity}" data-bridge="${chain.id}"`);
}

function renderContact(chain, palette) {
  const { finger, points, pose } = chain;
  const tip = points[2];
  const angle = angleOf(sub(points[2], points[1]));
  const padR = finger.wTip / 2;
  // In-flight chains carry a 0..1 `contact` amount so the pressed-flesh pad fades in
  // while the fingertip lands and out while it lifts; static poses are all-or-nothing.
  const amount = chain.contact ?? (pose === "UP" ? 0 : 1);
  if (palette.look === "line") {
    if (amount <= 0.01) return "";
    const rx = Math.max(padR, finger.hole.r + 3);
    const ry = Math.max(padR * 0.85, finger.hole.r + 2);
    const opacity = amount >= 0.99 ? "" : ` opacity="${fmt(amount)}"`;
    return rotatedEllipse(tip, rx, ry, angle, `fill="${palette.fill}" stroke="${palette.ink}" stroke-width="${fmt(palette.strokeWidth * 0.6)}"${opacity}`);
  }
  if (amount <= 0.01) {
    const lift = add(tip, mul(normalize(sub(finger.hole, finger.mcp)), 6));
    return rotatedEllipse(lift, padR + 6, padR * 0.7, angle, `fill="${palette.shadow}" opacity="0.05"`);
  }
  const rx = Math.max(padR, finger.hole.r + 3);
  // Preserve the pressed-flesh aspect ratio while guaranteeing that the
  // complete ceramic hole (plus a 2px print margin) remains covered.
  const ry = Math.max(padR * 0.85, finger.hole.r + 2);
  const sideColor = finger.side === "L" ? COLORS.left : COLORS.right;
  const pad = [
    rotatedEllipse(tip, rx + 9, ry + 7, angle, `fill="#6B4B33" opacity="0.06"`),
    rotatedEllipse(tip, rx + 4, ry + 3, angle, `fill="#6B4B33" opacity="0.12"`),
    rotatedEllipse(tip, rx, ry, angle, `fill="${palette.end}" stroke="${palette.stroke}" stroke-width="1.2"`),
    `<circle cx="${fmt(tip.x)}" cy="${fmt(tip.y)}" r="${fmt(finger.hole.r * 0.55)}" fill="${sideColor}" fill-opacity="0.9" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="1.2"/>`,
  ].join("");
  return amount >= 0.99 ? pad : `<g opacity="${fmt(amount)}">${pad}</g>`;
}

function nailRect(center, width, height, angle, attrs) {
  return `<rect x="${fmt(center.x - width / 2)}" y="${fmt(center.y - height / 2)}" width="${fmt(width)}" height="${fmt(height)}" rx="${fmt(height * 0.42)}" transform="rotate(${fmt((angle * 180) / Math.PI)} ${fmt(center.x)} ${fmt(center.y)})" ${attrs}/>`;
}

function renderFingerLine(chain, palette) {
  const { finger, points, pose } = chain;
  const sw = palette.strokeWidth;
  const path = skinFinger(points, finger.wBase, finger.wTip, { cleanInner: true });
  const [mcp, pip, tip] = points;
  const distal = normalize(sub(tip, pip));
  const axis = normalize(sub(tip, mcp));
  const axisNormal = point(-axis.y, axis.x);
  const angle = angleOf(distal);
  const nailLength = finger.wTip * 0.55;
  const nailWidth = finger.wTip * 0.62;
  const nailCenter = add(tip, mul(distal, -nailLength * 0.5));
  const sideColor = finger.side === "L" ? COLORS.left : COLORS.right;
  const press = chain.contact ?? (pose === "UP" ? 0 : 1);
  const crease = (center, half, scale) => lineAcross(center, axisNormal, half, `fill="none" stroke="${palette.ink}" stroke-width="${fmt(sw * scale)}" stroke-linecap="round"`);
  return [
    `<g class="finger finger-${finger.id}" data-finger="${finger.id}" data-pose="${pose}">`,
    `<path d="${path}" fill="${palette.fill}" stroke="${palette.ink}" stroke-width="${fmt(sw)}" stroke-linejoin="round"/>`,
    crease(add(pip, mul(axis, -3)), finger.wBase * 0.19, LINE_LOOK.creaseScale),
    crease(add(pip, mul(axis, 5)), finger.wBase * 0.14, LINE_LOOK.creaseScale * 0.9),
    nailRect(nailCenter, nailLength, nailWidth, angle, `fill="${palette.nailFill}" stroke="${palette.ink}" stroke-width="${fmt(sw * LINE_LOOK.nailScale)}"`),
    nailRect(nailCenter, nailLength * 0.72, nailWidth * 0.72, angle, `fill="none" stroke="${palette.ink}" stroke-width="${fmt(sw * 0.35)}"`),
    // The coloured fingertip dot is the app's hand code (pink = left, charcoal = right);
    // it appears only while the hole is covered, so a bare fingertip means "open".
    press > 0.01
      ? `<circle cx="${fmt(tip.x)}" cy="${fmt(tip.y)}" r="${fmt(Math.max(5, finger.hole.r * 0.5))}" fill="${sideColor}" fill-opacity="${fmt(press)}" stroke="${palette.fill}" stroke-width="1.6" stroke-opacity="${fmt(press)}"/>`
      : "",
    `</g>`,
  ].join("");
}

function renderFinger(chain, gradientId, palette) {
  if (palette.look === "line") return renderFingerLine(chain, palette);
  const { finger, points, pose } = chain;
  const path = skinFinger(points, finger.wBase, finger.wTip);
  const [mcp, pip, tip] = points;
  const distal = normalize(sub(tip, pip));
  const normal = point(-distal.y, distal.x);
  const angle = angleOf(distal);
  const nailLength = finger.wTip * 0.55;
  const nailWidth = finger.wTip * 0.62;
  const nailCenter = add(tip, mul(distal, -nailLength * 0.5));
  const pipNormal = point(-normalize(sub(tip, mcp)).y, normalize(sub(tip, mcp)).x);
  const wrinkleA = add(pip, mul(normalize(sub(tip, mcp)), -4));
  const wrinkleB = add(pip, mul(normalize(sub(tip, mcp)), 4));
  const sideColor = finger.side === "L" ? COLORS.left : COLORS.right;
  const indicatorOpacity = pose === "UP" ? 0.25 : 0.9;
  const highlightStart = add(pip, mul(normal, -finger.wTip * 0.18));
  const highlightEnd = add(tip, mul(normal, -finger.wTip * 0.18));

  return [
    `<g class="finger finger-${finger.id}" data-finger="${finger.id}" data-pose="${pose}">`,
    `<path d="${path}" fill="${palette.shadow}" opacity="0.18" transform="translate(3 3)"/>`,
    `<path d="${path}" fill="url(#${gradientId})" stroke="${palette.stroke}" stroke-width="2.5" stroke-linejoin="round"/>`,
    `<path d="M ${fmt(highlightStart.x)} ${fmt(highlightStart.y)} Q ${fmt((highlightStart.x + highlightEnd.x) / 2 + normal.x * 3)} ${fmt((highlightStart.y + highlightEnd.y) / 2 + normal.y * 3)} ${fmt(highlightEnd.x)} ${fmt(highlightEnd.y)}" fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="3" stroke-linecap="round"/>`,
    lineAcross(wrinkleA, pipNormal, finger.wBase * 0.2, `fill="none" stroke="${palette.crease}" stroke-opacity="0.52" stroke-width="1.6" stroke-linecap="round"`),
    lineAcross(wrinkleB, pipNormal, finger.wBase * 0.16, `fill="none" stroke="${palette.crease}" stroke-opacity="0.4" stroke-width="1.3" stroke-linecap="round"`),
    `<rect x="${fmt(nailCenter.x - nailLength / 2)}" y="${fmt(nailCenter.y - nailWidth / 2)}" width="${fmt(nailLength)}" height="${fmt(nailWidth)}" rx="${fmt(nailWidth * 0.42)}" transform="rotate(${fmt((angle * 180) / Math.PI)} ${fmt(nailCenter.x)} ${fmt(nailCenter.y)})" fill="#FBEDE2" fill-opacity="0.82" stroke="${palette.stroke}" stroke-opacity="0.45" stroke-width="1.3"/>`,
    `<circle cx="${fmt(tip.x)}" cy="${fmt(tip.y)}" r="${fmt(Math.max(3.5, finger.hole.r * 0.34))}" fill="${sideColor}" fill-opacity="${indicatorOpacity}" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="1"/>`,
    `</g>`,
  ].join("");
}

function renderBadges(chainList, style) {
  const rule = LABEL_RULES.badge;
  return `<g class="finger-badges">${chainList.map((chain) => {
    const { finger } = chain;
    const thumb = finger.id.endsWith("T");
    const scale = thumb ? rule.thumbScale : 1;
    const away = normalize(sub(finger.mcp, finger.hole));
    const center = add(finger.mcp, mul(away, thumb ? rule.offsetThumb : rule.offsetFinger));
    const fill = sideTextColor(finger.side);
    const flip = style.mirror ? ' transform="scale(-1 1)"' : "";
    const fontSize = fmt(rule.fontSize * scale);
    return `<g class="finger-badge" data-badge="${finger.id}" transform="translate(${fmt(center.x)} ${fmt(center.y)})"><circle r="${fmt(rule.radius * scale)}" fill="${fill}" stroke="#FFFFFF" stroke-width="2"/><text class="badge-number" y="${fmt(rule.fontSize * scale * 0.35)}" text-anchor="middle" font-size="${fontSize}" font-weight="800" fill="#FFFFFF"${flip}>${FINGER_INFO[finger.id].number}</text></g>`;
  }).join("")}</g>`;
}

function renderHandLabel(key, style) {
  const rule = LABEL_RULES.handLabel;
  const position = rule.positions[key];
  if (!position) return "";
  const color = key === "left" || key === "LT" ? LEFT_TEXT : COLORS.right;
  return `<text class="hand-label" x="${position.x}" y="${position.y}" text-anchor="middle" font-size="${position.size}" font-weight="800" fill="${color}"${flipAttr(position.x, style)}>${rule.text[key]}</text>`;
}

export function renderHand(view, side, chains, opts = {}) {
  const style = resolveStyle(opts);
  const palette = style.look === "line" ? linePalette(opts.skin, style) : skinPalette(opts.skin);
  const prefix = safeId(opts.prefix || `${view}-${side}`);
  const gradientId = `skin-${prefix}`;
  let hand;
  let chainList;
  if (view === "front") {
    hand = side === "left" ? HANDS.front.left : HANDS.front.right;
    chainList = hand.fingers.map((item) => chains[item.id]);
  } else {
    hand = HANDS.back[side];
    chainList = [chains[side]];
  }
  const ordered = [...chainList].sort((a, b) => {
    const aRank = Number(a.id.replace(/\D/g, "")) || 1;
    const bRank = Number(b.id.replace(/\D/g, "")) || 1;
    return bRank - aRank;
  });
  const palmPath = skinPalm(hand);
  const palmCenter = Array.isArray(hand.fingers)
    ? hand.fingers.reduce((acc, item) => add(acc, item.mcp), point(0, 0))
    : hand.mcp;
  const divisor = Array.isArray(hand.fingers) ? hand.fingers.length : 1;
  const cx = palmCenter.x / divisor;
  const cy = palmCenter.y / divisor;
  const opacity = opts.ghost ? 0.55 : 1;
  const extras = [
    style.numbers ? renderBadges(ordered, style) : "",
    style.labels ? renderHandLabel(side, style) : "",
  ].join("");
  if (style.look === "line") {
    return [
      `<g class="hand hand-${side}" data-hand="${side}" opacity="${opacity}">`,
      `<g class="bridges">${ordered.map((chain) => renderBridge(chain, palette)).join("")}</g>`,
      `<g class="contacts">${ordered.map((chain) => renderContact(chain, palette)).join("")}</g>`,
      `<path d="${palmPath}" fill="${palette.fill}" stroke="${palette.ink}" stroke-width="${fmt(palette.strokeWidth)}" stroke-linejoin="round"/>`,
      ordered.map((chain) => renderFinger(chain, gradientId, palette)).join(""),
      `</g>`,
      extras,
    ].join("");
  }
  return [
    `<defs><linearGradient id="${gradientId}" x1="0" y1="0" x2="0.85" y2="1"><stop offset="0" stop-color="${palette.start}"/><stop offset="1" stop-color="${palette.end}"/></linearGradient></defs>`,
    `<g class="hand hand-${side}" data-hand="${side}" opacity="${opacity}">`,
    `<g class="bridges">${ordered.map((chain) => renderBridge(chain, palette)).join("")}</g>`,
    `<g class="contacts">${ordered.map((chain) => renderContact(chain, palette)).join("")}</g>`,
    `<path d="${palmPath}" fill="${palette.shadow}" opacity="0.18" transform="translate(3 3)"/>`,
    `<path d="${palmPath}" fill="url(#${gradientId})" stroke="${palette.stroke}" stroke-width="2.5"/>`,
    `<ellipse cx="${fmt(cx)}" cy="${fmt(cy + (view === "front" && side === "right" ? 28 : -18))}" rx="${view === "front" ? 72 : 28}" ry="${view === "front" ? 18 : 12}" fill="#FFFFFF" opacity="0.10"/>`,
    view === "front"
      ? `<path d="M ${fmt(cx - 58)} ${fmt(cy + (side === "left" ? -18 : 32))} Q ${fmt(cx)} ${fmt(cy + (side === "left" ? 10 : 2))} ${fmt(cx + 58)} ${fmt(cy + (side === "left" ? -16 : 30))}" fill="none" stroke="${palette.crease}" stroke-opacity="0.5" stroke-width="2" stroke-linecap="round"/>`
      : "",
    ordered.map((chain) => renderFinger(chain, gradientId, palette)).join(""),
    `</g>`,
    extras,
  ].join("");
}

/**
 * "real" holes follow the illustrations' convention: a hole that is open shows as a dark
 * disc, a covered hole is hidden under its fingertip (only the rim remains) and a half
 * hole is dark on the exposed side only.
 */
function realHoleMarkup(hole, status, style) {
  const ink = LINE_LOOK.ink;
  const data = `data-hole="${hole.id}" data-state="${status}"`;
  if (status === "open") {
    return `<circle cx="${hole.x}" cy="${hole.y}" r="${hole.r}" fill="${ink}" stroke="${COLORS.open}" stroke-width="${fmt(Math.max(1.6, hole.r * 0.14))}" ${data}/>`;
  }
  const rim = `<circle cx="${hole.x}" cy="${hole.y}" r="${hole.r}" fill="${COLORS.open}" stroke="${ink}" stroke-width="${fmt(LINE_LOOK.strokeWidth * style.strokeScale * 0.55)}" ${data}/>`;
  if (status !== "half") return rim;
  const finger = fingerDefOf(hole.id);
  const exposed = finger ? normalize(sub(hole, finger.mcp)) : point(0, -1);
  const across = point(-exposed.y, exposed.x);
  const a = add(hole, mul(across, hole.r));
  const b = add(hole, mul(across, -hole.r));
  return `${rim}<path d="M ${fmt(a.x)} ${fmt(a.y)} A ${hole.r} ${hole.r} 0 0 0 ${fmt(b.x)} ${fmt(b.y)} Z" fill="${ink}"/>`;
}

function holeMarkup(hole, status = "open", style = null) {
  if (style && style.holes === "real") return realHoleMarkup(hole, status, style);
  return `<circle cx="${hole.x}" cy="${hole.y}" r="${hole.r}" fill="${COLORS.open}" stroke="${COLORS.openStroke}" stroke-width="2.5" data-hole="${hole.id}"/>`;
}

function frontBody(prefix, style = null) {
  if (style && style.look === "line") {
    const sw = LINE_LOOK.strokeWidth * style.strokeScale;
    return [
      `<path d="${BODY_PATHS.front}" fill="${LINE_LOOK.bodyFill}" stroke="${LINE_LOOK.ink}" stroke-width="${fmt(sw)}" stroke-linejoin="round"/>`,
      // strap loop
      `<circle cx="118" cy="300" r="9" fill="none" stroke="${LINE_LOOK.ink}" stroke-width="${fmt(sw * 0.7)}"/>`,
      `<circle cx="118" cy="300" r="3" fill="none" stroke="${LINE_LOOK.ink}" stroke-width="${fmt(sw * 0.5)}"/>`,
    ].join("");
  }
  const gradient = `clay-${safeId(prefix)}`;
  return [
    `<defs><linearGradient id="${gradient}" x1="0" y1="0" x2="0.15" y2="1"><stop offset="0" stop-color="${COLORS.clayTop}"/><stop offset="1" stop-color="${COLORS.clayBottom}"/></linearGradient></defs>`,
    `<path d="${BODY_PATHS.front}" fill="url(#${gradient})" stroke="${COLORS.clayStroke}" stroke-width="3.5" stroke-linejoin="round"/>`,
    `<ellipse cx="330" cy="120" rx="180" ry="34" fill="#FFFFFF" opacity="0.14"/>`,
    `<path d="M 196 305 Q 245 322 302 310" fill="none" stroke="#7B4225" stroke-opacity="0.22" stroke-width="5" stroke-linecap="round"/>`,
  ].join("");
}

function backBody(prefix, style = null) {
  if (style && style.look === "line") {
    const sw = LINE_LOOK.strokeWidth * style.strokeScale;
    return [
      `<path d="${BODY_PATHS.back}" fill="${LINE_LOOK.bodyFill}" stroke="${LINE_LOOK.ink}" stroke-width="${fmt(sw)}" stroke-linejoin="round"/>`,
      `<ellipse cx="660" cy="268" rx="26" ry="12" fill="${COLORS.open}" stroke="${LINE_LOOK.ink}" stroke-width="${fmt(sw * 0.6)}"/>`,
      `<path d="M 642 264 l 6 8 M 654 260 l 7 13 M 668 260 l 7 12" fill="none" stroke="${LINE_LOOK.ink}" stroke-width="${fmt(sw * 0.45)}" stroke-linecap="round" opacity="0.6"/>`,
    ].join("");
  }
  const gradient = `clay-${safeId(prefix)}`;
  return [
    `<defs><linearGradient id="${gradient}" x1="1" y1="0" x2="0.2" y2="1"><stop offset="0" stop-color="${COLORS.clayTop}"/><stop offset="1" stop-color="${COLORS.clayBottom}"/></linearGradient></defs>`,
    `<path d="${BODY_PATHS.back}" fill="url(#${gradient})" stroke="${COLORS.clayStroke}" stroke-width="3.5" stroke-linejoin="round"/>`,
    `<ellipse cx="560" cy="120" rx="180" ry="34" fill="#FFFFFF" opacity="0.14"/>`,
    `<ellipse cx="660" cy="268" rx="26" ry="12" fill="#E9E7E0" stroke="#6B7A66" stroke-width="2.5"/>`,
    `<path d="M 642 264 l 6 8 M 654 260 l 7 13 M 668 260 l 7 12" stroke="#6B7A66" stroke-width="2" opacity="0.55"/>`,
  ].join("");
}

function statusOf(note, holeId) {
  if ((note.half || []).includes(holeId)) return "half";
  if ((note.closed || []).includes(holeId)) return "closed";
  return "open";
}

// While a fingertip is still on its way down, its hole keeps showing as open; it is only drawn
// covered once the pad has (half) landed. Static scenes carry no `contact`/`bridge`, so they
// always show the note's own state.
function drawnHoleStatus(note, holeId, scene) {
  const status = statusOf(note, holeId);
  if (status === "open") return status;
  const hole = HOLES[holeId];
  const chain = scene && scene.chains ? scene.chains[hole.owner || hole.id] : null;
  if (!chain) return status;
  const amount = hole.owner ? chain.bridge : chain.contact;
  return amount !== undefined && amount < 0.5 ? "open" : status;
}

function overlaySymbol(hole, status) {
  const color = hole.side === "L" ? COLORS.left : COLORS.right;
  if (status === "closed") {
    return `<circle cx="${hole.x}" cy="${hole.y}" r="${Math.max(7, hole.r * 0.62)}" fill="${color}" stroke="#FFFFFF" stroke-width="2"/>`;
  }
  if (status === "half") {
    const r = Math.max(8, hole.r * 0.66);
    return [
      `<circle cx="${hole.x}" cy="${hole.y}" r="${r}" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="4"/>`,
      `<path d="M ${hole.x - r} ${hole.y} A ${r} ${r} 0 0 0 ${hole.x + r} ${hole.y} L ${hole.x - r} ${hole.y} Z" fill="${color}"/>`,
      `<circle cx="${hole.x}" cy="${hole.y}" r="${r}" fill="none" stroke="#5E5B56" stroke-width="1.6"/>`,
    ].join("");
  }
  return `<circle cx="${hole.x}" cy="${hole.y}" r="${Math.max(7, hole.r * 0.62)}" fill="#FFFFFF" stroke="#77716A" stroke-width="2"/>`;
}

// Rings drawn on top of the scene: dashed = hole changed since the previous note,
// solid = hole the learner tapped. pointer-events are off so they never steal a tap.
function emphasisMarkup(view, style) {
  const rings = [];
  for (const id of style.changed) {
    const hole = HOLES[id];
    if (!hole || hole.view !== view) continue;
    rings.push(`<circle class="change-ring" cx="${hole.x}" cy="${hole.y}" r="${hole.r + LABEL_RULES.ring.change}" fill="none" stroke="${COLORS.cobalt}" stroke-width="3.2" stroke-dasharray="7 6" stroke-linecap="round"/>`);
  }
  const focus = style.focus ? HOLES[style.focus] : null;
  if (focus && focus.view === view) {
    rings.push(`<circle class="focus-ring" cx="${focus.x}" cy="${focus.y}" r="${focus.r + LABEL_RULES.ring.focus}" fill="${COLORS.cobalt}" fill-opacity="0.12" stroke="${COLORS.cobalt}" stroke-width="4"/>`);
  }
  return rings.length ? `<g class="emphasis" pointer-events="none">${rings.join("")}</g>` : "";
}

function edgeLabel(style) {
  const rule = LABEL_RULES.edge;
  const [from, to] = rule.leader;
  return `<g class="edge-label"><path d="M ${from[0]} ${from[1]} L ${to[0]} ${to[1]}" fill="none" stroke="${LABEL_INK}" stroke-width="2" stroke-linecap="round"/><text class="edge-title" x="${rule.x}" y="${rule.title.y}" text-anchor="middle" font-size="${rule.title.size}" font-weight="800" fill="${LABEL_INK}"${flipAttr(rule.x, style)}>${rule.title.text}</text><text class="edge-subtitle" x="${rule.x}" y="${rule.subtitle.y}" text-anchor="middle" font-size="${rule.subtitle.size}" font-weight="600" fill="${LABEL_INK}"${flipAttr(rule.x, style)}>${rule.subtitle.text}</text></g>`;
}

// Mirror view flips the whole scene around the viewBox centre; text flips back itself.
function mirrorWrap(content, style) {
  return style.mirror ? `<g class="mirrored" transform="translate(900 0) scale(-1 1)">${content}</g>` : content;
}

function frontSceneInner(note, opts, scene, prefix) {
  const style = resolveStyle(opts);
  const overlays = opts.ghost
    ? FRONT_HOLE_ORDER.map((id) => overlaySymbol(HOLES[id], statusOf(note, id))).join("")
    : "";
  return mirrorWrap([
    frontBody(`${prefix}-body`, style),
    FRONT_HOLE_ORDER.map((id) => holeMarkup(HOLES[id], drawnHoleStatus(note, id, scene), style)).join(""),
    renderHand("front", "left", scene.chains, { ...opts, prefix: `${prefix}-left` }),
    renderHand("front", "right", scene.chains, { ...opts, prefix: `${prefix}-right` }),
    emphasisMarkup("front", style),
    `<g class="ghost-overlay">${overlays}</g>`,
  ].join(""), style);
}

function backSceneInner(note, opts, scene, prefix) {
  const style = resolveStyle(opts);
  const overlays = opts.ghost
    ? ["RT", "LT"].map((id) => overlaySymbol(HOLES[id], statusOf(note, id))).join("")
    : "";
  const halfLabel = poseOf(note, "LT") === "HALF"
    ? `<g aria-label="반홀"><circle cx="652" cy="155" r="18" fill="${COLORS.cobalt}"/><text x="652" y="162" text-anchor="middle" font-size="18" font-weight="800" fill="#FFFFFF" font-family="${FONT}"${flipAttr(652, style)}>½</text></g>`
    : "";
  return mirrorWrap([
    backBody(`${prefix}-body`, style),
    holeMarkup(HOLES.RT, drawnHoleStatus(note, "RT", scene), style),
    holeMarkup(HOLES.LT, drawnHoleStatus(note, "LT", scene), style),
    renderHand("back", "RT", scene.chains, { ...opts, prefix: `${prefix}-rt` }),
    renderHand("back", "LT", scene.chains, { ...opts, prefix: `${prefix}-lt` }),
    halfLabel,
    style.labels ? edgeLabel(style) : "",
    emphasisMarkup("back", style),
    `<g class="ghost-overlay">${overlays}</g>`,
  ].join(""), style);
}

export function renderFrontSVG(note, opts = {}, providedScene = null) {
  const scene = providedScene || applyNote(note);
  const prefix = safeId(opts.prefix || `${note.id}-front`);
  const style = resolveStyle(opts);
  const viewBox = style.numbers ? LABEL_RULES.viewBox.front.labelled : LABEL_RULES.viewBox.front.plain;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${escapeXml(note.name)} 앞면 운지" preserveAspectRatio="xMidYMid meet" font-family="${FONT}"><title>${escapeXml(note.name)} 앞면 운지</title>${frontSceneInner(note, opts, scene, prefix)}</svg>`;
}

export function renderBackSVG(note, opts = {}, providedScene = null) {
  const scene = providedScene || applyNote(note);
  const prefix = safeId(opts.prefix || `${note.id}-back`);
  const style = resolveStyle(opts);
  const viewBox = style.numbers ? LABEL_RULES.viewBox.back.labelled : LABEL_RULES.viewBox.back.plain;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${escapeXml(note.name)} 뒷면 엄지 운지" preserveAspectRatio="xMidYMid meet" font-family="${FONT}"><title>${escapeXml(note.name)} 뒷면 엄지 운지</title>${backSceneInner(note, opts, scene, prefix)}</svg>`;
}

function symbolFor(note, id) {
  const status = statusOf(note, id);
  return status === "closed" ? "●" : status === "half" ? "◐" : "○";
}

export function miniStripData(note) {
  return STRIP_ORDER.map((id) => ({
    id,
    status: statusOf(note, id),
    symbol: symbolFor(note, id),
    color: HOLES[id].side === "L" ? COLORS.left : COLORS.right,
  }));
}

export function renderMiniStrip(note, options = {}) {
  const x = options.x ?? 0;
  const y = options.y ?? 0;
  const gap = options.gap ?? 28;
  const radius = options.radius ?? 7;
  return `<g transform="translate(${x} ${y})" class="mini-strip" aria-label="12개 구멍 상태">${miniStripData(note).map((item, index) => {
    const cx = index * gap;
    const fill = item.status === "open" ? "#FFFFFF" : item.color;
    const stroke = item.status === "open" ? COLORS.openStroke : item.color;
    const half = item.status === "half"
      ? `<path d="M ${cx - radius} 0 A ${radius} ${radius} 0 0 0 ${cx + radius} 0 L ${cx - radius} 0 Z" fill="${item.color}"/>`
      : "";
    return `<g><text x="${cx}" y="-10" text-anchor="middle" font-size="7" font-weight="800" fill="${COLORS.muted}" font-family="${FONT}">${item.id}</text><circle cx="${cx}" cy="0" r="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>${half}</g>`;
  }).join("")}</g>`;
}

function breathGauge(note) {
  return Array.from({ length: 5 }, (_, index) => `<rect x="${index * 18}" y="0" width="13" height="13" rx="3" fill="${index < note.breath ? COLORS.cobalt : "#E7E0D4"}" stroke="${index < note.breath ? COLORS.cobalt : COLORS.openStroke}" stroke-width="1"/>`).join("");
}

export function renderNoteCard(note, opts = {}) {
  const scene = applyNote(note);
  const prefix = safeId(`card-${note.id}-${opts.ghost ? "ghost" : "solid"}`);
  const badge = note.badge
    ? `<rect x="315" y="16" width="88" height="24" rx="12" fill="${note.badge === "고급" ? "#B23A48" : "#E8A53C"}"/><text x="359" y="33" text-anchor="middle" font-size="13" font-weight="800" fill="${note.badge === "고급" ? "#FFFFFF" : "#3A2A10"}" font-family="${FONT}">${escapeXml(note.badge)}</text>`
    : "";
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 400" width="460" height="400" role="img" aria-label="${escapeXml(note.name)} 운지 카드" font-family="${FONT}">`,
    `<title>${escapeXml(note.name)} · ${escapeXml(note.pitch)} · MIDI ${note.midi}</title>`,
    `<rect x="1" y="1" width="458" height="398" rx="18" fill="#FFFFFF" stroke="${COLORS.border}" stroke-width="2"/>`,
    `<text x="22" y="45" font-size="34" font-weight="800" fill="${COLORS.ink}" font-family="${FONT}">${escapeXml(note.name)}</text>`,
    `<text x="24" y="69" font-size="15" fill="${COLORS.muted}" font-family="${FONT}">${escapeXml(note.pitch)} · MIDI ${note.midi}</text>`,
    badge,
    `<text x="426" y="52" text-anchor="end" font-size="11" fill="${COLORS.muted}" font-family="${FONT}">입김</text>`,
    `<g transform="translate(337 59)">${breathGauge(note)}</g>`,
    `<text x="24" y="95" font-size="13" font-weight="800" fill="${COLORS.cobalt}" font-family="${FONT}">앞면</text>`,
    `<g transform="translate(10 115) scale(.36)">${frontSceneInner(note, opts, scene, `${prefix}-front`)}</g>`,
    `<text x="330" y="224" font-size="12" font-weight="800" fill="${COLORS.cobalt}" font-family="${FONT}">뒷면</text>`,
    `<g transform="translate(304 229) scale(.16)">${backSceneInner(note, opts, scene, `${prefix}-back`)}</g>`,
    `<rect x="18" y="320" width="424" height="46" rx="11" fill="#FAF6EF"/>`,
    renderMiniStrip(note, { x: 56, y: 350, gap: 31.4, radius: 7.2 }),
    `<text x="22" y="389" font-size="12.5" fill="${COLORS.ink}" font-family="${FONT}">${escapeXml(note.tip)}</text>`,
    `</svg>`,
  ].join("");
}

function anglesFromChain(chain) {
  const a1 = angleOf(sub(chain.points[1], chain.points[0]));
  const a2 = angleOf(sub(chain.points[2], chain.points[1]));
  return [a1, a2];
}

function chainFromAngles(template, a1, a2, pose, extra = {}) {
  const fingerDef = template.finger;
  const mcp = point(fingerDef.mcp.x, fingerDef.mcp.y);
  const pip = point(mcp.x + Math.cos(a1) * fingerDef.L1, mcp.y + Math.sin(a1) * fingerDef.L1);
  const tip = point(pip.x + Math.cos(a2) * fingerDef.L2, pip.y + Math.sin(a2) * fingerDef.L2);
  return { ...template, pose, points: [mcp, pip, tip], target: tip, ...extra };
}

function mixAngles(from, to, amount) {
  return [
    from[0] + angleDelta(from[0], to[0]) * amount,
    from[1] + angleDelta(from[1], to[1]) * amount,
  ];
}

function easeOutBack(t) {
  const c1 = 1.35;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

// Share of an UP → SLID landing spent placing the fingertip on the main hole before the
// finger slides over its auxiliary hole (the "slide" is the whole point of those notes).
const SLID_LAND_SHARE = 0.6;

export function interpolateScene(fromScene, toScene, elapsed, slow = false) {
  const chains = {};
  let done = true;
  for (const id of Object.keys(toScene.chains)) {
    const from = fromScene.chains[id];
    const to = toScene.chains[id];
    if (!from || from.pose === to.pose) {
      chains[id] = to;
      continue;
    }
    const pressing = to.pose !== "UP";
    const duration = (pressing ? POSE_RULES.pressDuration : POSE_RULES.releaseDuration) * (slow ? 3 : 1);
    const raw = clamp(elapsed / duration, 0, 1);
    if (raw < 1) done = false;
    const fromAngles = anglesFromChain(from);
    const toAngles = anglesFromChain(to);
    const staged = to.pose === "SLID" && from.pose === "UP";
    let angles;
    if (staged) {
      const land = anglesFromChain(buildChain(to.finger, "DOWN", to.bend));
      angles = raw < SLID_LAND_SHARE
        ? mixAngles(fromAngles, land, easeOutBack(raw / SLID_LAND_SHARE))
        : mixAngles(land, toAngles, easeOutCubic((raw - SLID_LAND_SHARE) / (1 - SLID_LAND_SHARE)));
    } else {
      angles = mixAngles(fromAngles, toAngles, pressing ? easeOutBack(raw) : easeOutCubic(raw));
    }
    // contact = pressed-flesh pad visibility, bridge = auxiliary-hole bridge visibility.
    const fromContact = from.pose === "UP" ? 0 : 1;
    const toContact = to.pose === "UP" ? 0 : 1;
    const contact = toContact > fromContact
      ? smoothstep((raw - 0.5) / 0.5)
      : toContact < fromContact ? 1 - smoothstep(raw / 0.45) : toContact;
    const fromBridge = from.pose === "SLID" ? 1 : 0;
    const toBridge = to.pose === "SLID" ? 1 : 0;
    const bridge = toBridge > fromBridge
      ? smoothstep(staged ? (raw - SLID_LAND_SHARE) / (1 - SLID_LAND_SHARE) : (raw - 0.4) / 0.6)
      : toBridge < fromBridge ? 1 - smoothstep(raw / 0.5) : toBridge;
    chains[id] = chainFromAngles(to, angles[0], angles[1], raw === 1 ? to.pose : from.pose, { contact, bridge });
  }
  return done ? { scene: toScene, done: true } : { scene: { ...toScene, chains }, done: false };
}

export function changedFingerIds(fromScene, toScene) {
  return Object.keys(toScene.chains).filter((id) => fromScene.chains[id]?.pose !== toScene.chains[id].pose);
}

/** State of one hole for a note: "open", "closed" or "half". */
export function holeStatus(note, holeId) {
  return statusOf(note, holeId);
}

/** Holes whose state (open / closed / half) differs between two notes, in strip order. */
export function changedHoleIds(fromNote, toNote) {
  if (!fromNote || !toNote) return [];
  return STRIP_ORDER.filter((id) => statusOf(fromNote, id) !== statusOf(toNote, id));
}

/** Plain-language description of a hole for captions and tooltips. */
export function describeHole(holeId) {
  const hole = HOLES[holeId];
  if (!hole) return null;
  const fingerId = hole.owner || hole.id;
  const info = FINGER_INFO[fingerId];
  const auxiliary = Boolean(hole.owner);
  return {
    id: hole.id,
    fingerId,
    view: hole.view,
    hand: info.hand,
    number: info.number,
    finger: info.name,
    auxiliary,
    label: `${info.hand} ${info.name}(${info.number}번)${auxiliary ? " 보조구멍" : ""}`,
  };
}

export function selfCheckReport() {
  return allFingerEntries().map(({ value }) => ({
    id: value.id,
    distance: distance(value.mcp, value.hole),
    reach: value.L1 + value.L2,
    ratio: distance(value.mcp, value.hole) / (value.L1 + value.L2),
  }));
}

assertSkeleton();

if (typeof process !== "undefined" && process?.argv?.[1]?.endsWith("hand.js")) {
  console.table(selfCheckReport().map((row) => ({
    finger: row.id,
    distance: row.distance.toFixed(2),
    reach: row.reach,
    ratio: row.ratio.toFixed(3),
  })));
}
