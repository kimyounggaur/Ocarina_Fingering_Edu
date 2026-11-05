import { BODY_PATHS, HANDS, HOLES, LABEL_RULES, POSE_RULES, STRIP_ORDER, skinPalm } from "./src/hand.js";

const frontHands = Object.fromEntries(Object.entries(HANDS.front).map(([side, hand]) => [
  side,
  {
    wrist: hand.wrist,
    bend: hand.bend,
    fingers: hand.fingers,
  },
]));

const auxiliaryByFinger = Object.fromEntries(
  Object.values(HOLES).filter((hole) => hole.owner).map((hole) => [hole.owner, hole.id]),
);

const payload = {
  version: 3,
  hands: {
    front: frontHands,
    back: HANDS.back,
  },
  holes: HOLES,
  stripOrder: STRIP_ORDER,
  auxiliaryByFinger,
  poseRules: POSE_RULES,
  contact: {
    padExtra: 3,
    padYScale: 0.85,
    minimumHoleMargin: 2,
    bridgeExtra: 14,
    bridgeYScale: 0.42,
    bridgeHoleMargin: 8,
  },
  songHole: { x: 660, y: 268, rx: 26, ry: 12 },
  // Optional labels (C9/C10) and the outlines they must stay clear of.
  labelRules: LABEL_RULES,
  bodyPaths: BODY_PATHS,
  palmPaths: {
    left: skinPalm(HANDS.front.left),
    right: skinPalm(HANDS.front.right),
    LT: skinPalm(HANDS.back.LT),
    RT: skinPalm(HANDS.back.RT),
  },
};

process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
