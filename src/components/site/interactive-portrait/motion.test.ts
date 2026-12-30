// Run with: node --test src/components/site/interactive-portrait/motion.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createPortraitMotion, toLook, type Attention } from "./motion.ts";

const tuning = { tracking: 1, parallax: 1, blink: 1, idle: 1 };
const idle: Attention = { look: null, proximity: 0, focused: false, scroll: 0 };
const seeded = (s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

test("eyes ease toward the cursor, stay in range, and settle back", () => {
  const step = createPortraitMotion(seeded(7));
  const right: Attention = { ...idle, look: { x: 1, y: 0 }, proximity: 1 };
  assert.ok(step(1 / 60, right, tuning).gazeX < 0.35, "must not snap");
  for (let i = 0; i < 90; i++) step(1 / 60, right, { ...tuning, tracking: 5 });
  const held = step(1 / 60, right, { ...tuning, tracking: 5 }).gazeX;
  assert.ok(held > 0.8 && held <= 1, `held ${held}`);
  for (let i = 0; i < 240; i++) step(1 / 60, idle, { ...tuning, idle: 0 });
  assert.ok(Math.abs(step(1 / 60, idle, { ...tuning, idle: 0 }).gazeX) < 0.02);
});

test("blinks fully, at irregular intervals, and can be switched off", () => {
  const step = createPortraitMotion(seeded(3));
  const starts: number[] = [];
  let shut = false;
  let deepest = 0;
  for (let i = 0; i < 60 * 90; i++) {
    const { lid } = step(1 / 60, idle, tuning);
    deepest = Math.max(deepest, lid);
    if (lid > 0.5 && !shut) starts.push(i / 60);
    shut = lid > 0.5;
  }
  assert.equal(deepest, 1);
  const gaps = starts.slice(1).map((s, i) => s - starts[i]);
  assert.ok(starts.length > 12 && starts.length < 40, `${starts.length} blinks in 90 s`);
  assert.ok(new Set(gaps.map((g) => g.toFixed(1))).size > gaps.length / 2, "gaps look repetitive");

  const still = createPortraitMotion(seeded(3));
  for (let i = 0; i < 1200; i++) assert.ok(still(1 / 60, idle, { ...tuning, blink: 0 }).lid < 0.1);
});

test("toLook is odd and bounded", () => {
  assert.equal(toLook(0, 300), 0);
  assert.equal(toLook(200, 300), -toLook(-200, 300));
  assert.ok(toLook(1e6, 300) <= 1);
});
