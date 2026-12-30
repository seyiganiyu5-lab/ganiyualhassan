/**
 * How the portrait behaves: where it looks, when it blinks, how it breathes.
 * Plain numbers only (no DOM, no WebGL), so it can be tested on its own.
 */

export type PortraitTuning = {
  /** How strongly the eyes and head follow the cursor. */
  tracking: number;
  /** How far the depth layers drift apart. */
  parallax: number;
  /** 1 is a natural rate; 2 blinks twice as often. 0 turns blinking off. */
  blink: number;
  /** Breathing, sway and small eye movements while nothing happens. */
  idle: number;
};

/** What the portrait is reacting to right now. */
export type Attention = {
  /** Direction to look, -1..1 on each axis. null means nothing to look at. */
  look: { x: number; y: number } | null;
  /** 0 = cursor far away, 1 = on the face. */
  proximity: number;
  /** Looking at something specific, such as a button. */
  focused: boolean;
  /** Page scroll, 0..1 over the first screen. */
  scroll: number;
};

export type Pose = {
  gazeX: number;
  gazeY: number;
  headX: number;
  headY: number;
  /** 0 open .. 1 closed */
  lid: number;
  brow: number;
  smile: number;
  /** Eyes turning inward to focus on something close. */
  verge: number;
  /** -1..1 breathing cycle */
  breath: number;
  /** Radians */
  tilt: number;
  scroll: number;
  attention: number;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Frame-rate independent easing: the same feel at 30, 60 or 144 fps. */
export const damp = (from: number, to: number, speed: number, dt: number) =>
  to + (from - to) * Math.exp(-speed * dt);

/** Turns a pixel distance into -1..1, sensitive close up and levelling off far away. */
export const toLook = (distance: number, reach: number) =>
  Math.sign(distance) * (1 - Math.exp(-Math.abs(distance) / Math.max(reach, 1)));

const CLOSE_S = 0.075;
const OPEN_S = 0.15;

export function createPortraitMotion(random: () => number = Math.random) {
  const pose: Pose = {
    gazeX: 0, gazeY: 0, headX: 0, headY: 0, lid: 0, brow: 0, smile: 0, verge: 0,
    breath: 0, tilt: 0, scroll: 0, attention: 0,
  };
  let time = 0;
  let blinkAt = 1.6 + random();
  let blinkHold = 0.04;
  let glanceAt = 0;
  let glance = { x: 0, y: 0 };
  let eyes = { x: 0, y: 0 };
  let shiftAt = 0;

  const nextBlink = (rate: number) => {
    // Mostly 2.5–6 s apart, now and then a quick double blink or a longer one.
    const gap = random() < 0.14 ? 0.32 : 2.4 + 3.8 * random() ** 1.4;
    blinkAt = time + gap / rate;
    blinkHold = random() < 0.16 ? 0.16 : 0.03 + 0.03 * random();
  };

  const lidAmount = (rate: number) => {
    if (rate <= 0) return 0;
    const t = time - blinkAt;
    if (t < 0) return 0;
    if (t < CLOSE_S) return t / CLOSE_S;
    if (t < CLOSE_S + blinkHold) return 1;
    const open = (t - CLOSE_S - blinkHold) / OPEN_S;
    if (open < 1) return 1 - open * open * (3 - 2 * open);
    nextBlink(rate);
    return 0;
  };

  return function step(dtSeconds: number, input: Attention, tuning: PortraitTuning): Pose {
    const dt = clamp(dtSeconds, 0, 0.1); // a tab waking up must not make the head jump
    time += dt;

    // Small, irregular eye movements; wider when there is nothing to look at.
    if (time > glanceAt) {
      const size = input.look ? 0.035 : 0.24;
      glance = { x: (random() * 2 - 1) * size, y: (random() * 2 - 1) * size * 0.5 };
      glanceAt = time + (input.look ? 0.7 + 1.8 * random() : 1.4 + 2.8 * random());
    }

    const attention = input.look ? (input.focused ? 1 : 0.62 + 0.38 * input.proximity) : 0;
    pose.attention = damp(pose.attention, attention, 3.5, dt);

    const strength = tuning.tracking * (input.look ? 0.8 + 0.2 * attention : 0);
    const targetX = clamp((input.look?.x ?? 0) * strength + glance.x * tuning.idle, -1, 1);
    const targetY = clamp((input.look?.y ?? 0) * strength + glance.y * tuning.idle, -1, 1);

    // People often blink as they look somewhere new.
    if (time > shiftAt && Math.abs(targetX - pose.gazeX) > 0.75) {
      shiftAt = time + 2;
      if (random() < 0.45 && blinkAt - time > 0.5) blinkAt = time + 0.04;
    }

    // Two easings in a row: the eyes gather speed and settle instead of snapping.
    const eyeSpeed = input.look ? 17 : 5;
    eyes = { x: damp(eyes.x, targetX, eyeSpeed, dt), y: damp(eyes.y, targetY, eyeSpeed, dt) };
    pose.gazeX = damp(pose.gazeX, eyes.x, 22, dt);
    pose.gazeY = damp(pose.gazeY, eyes.y, 22, dt);

    // The head follows the eyes, later and less.
    const sway = Math.sin(time * 0.43) * 0.05 * tuning.idle;
    pose.headX = damp(pose.headX, clamp((input.look?.x ?? 0) * strength, -1, 1) * (0.7 + 0.3 * attention) + sway, 2.6, dt);
    pose.headY = damp(pose.headY, clamp((input.look?.y ?? 0) * strength, -1, 1) * (0.7 + 0.3 * attention), 2.6, dt);

    pose.breath = Math.sin(time * 1.45) * tuning.idle;
    pose.tilt = pose.headX * 0.028 + Math.sin(time * 0.31 + 1) * 0.0045 * tuning.idle;
    pose.scroll = damp(pose.scroll, clamp(input.scroll, 0, 1), 6, dt);
    // A brief, friendly lift at the moment it first notices the visitor.
    const greeting = Math.max(0, 1 - Math.abs(time - 1.9) / 0.8);
    pose.brow = damp(pose.brow, clamp(-pose.gazeY, 0, 1) * 0.45 + 0.7 * greeting + (input.focused ? 0.45 : 0.25 * input.proximity), 5, dt);
    pose.smile = damp(pose.smile, Math.max(0.8 * greeting, input.focused ? 0.8 : 0.35 * attention * input.proximity), 3, dt);

    pose.verge = damp(pose.verge, 0.14 * input.proximity ** 2, 4, dt);

    // Upper lids drop a little when looking down, as real ones do.
    pose.lid = clamp(Math.max(lidAmount(tuning.blink), clamp(pose.gazeY, 0, 1) * 0.2 + pose.smile * 0.07), 0, 1);
    return pose;
  };
}
