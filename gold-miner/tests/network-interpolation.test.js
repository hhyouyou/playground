import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SNAPSHOT_INTERVAL_MS,
  applyInterpolatedVisualFrame,
  captureVisualFrame,
  clamp01,
  getInterpolationDuration,
  interpolateVisualFrame,
  lerp,
} from '../network-interpolation.js';

function visualFixture() {
  const items = [
    { id: 'gold', x: 100, y: 220, rotation: 0.1, value: 100, state: 'idle' },
    { id: 'pig', x: 600, y: 400, rotation: -0.2, value: 700, state: 'idle', vx: 40 },
  ];
  const players = [
    { origin: { x: 300, y: 150 }, score: 250, coins: 180, hook: { mode: 'swing', angle: -0.4, length: 42, caught: null } },
    { origin: { x: 700, y: 150 }, score: 600, coins: 300, hook: { mode: 'retract', angle: 0.5, length: 260, caught: null } },
  ];
  return { items, players };
}

test('interpolation helpers clamp progress and interpolate without overshoot', () => {
  assert.equal(SNAPSHOT_INTERVAL_MS, 1000 / 15);
  assert.equal(clamp01(-1), 0);
  assert.equal(clamp01(0.25), 0.25);
  assert.equal(clamp01(2), 1);
  assert.equal(clamp01(Number.NaN), 0);
  assert.equal(lerp(10, 20, 0.5), 15);
  assert.equal(lerp(10, 20, -1), 10);
  assert.equal(lerp(10, 20, 2), 20);
});

test('interpolation duration follows snapshot cadence with jitter bounds', () => {
  assert.equal(getInterpolationDuration(0, 100), SNAPSHOT_INTERVAL_MS);
  assert.equal(getInterpolationDuration(Number.NaN, 100, 80), 80);
  assert.equal(getInterpolationDuration(100, 110), 45);
  assert.equal(getInterpolationDuration(100, 190), 90);
  assert.equal(getInterpolationDuration(100, 500), 180);
});

test('captured visual frames are independent snapshots of positions and hooks', () => {
  const { items, players } = visualFixture();
  const frame = captureVisualFrame(items, players, 57.5);
  items[0].x = 999;
  players[1].hook.angle = 1.2;
  assert.deepEqual(frame, {
    timeLeft: 57.5,
    items: {
      gold: { x: 100, y: 220, rotation: 0.1 },
      pig: { x: 600, y: 400, rotation: -0.2 },
    },
    hooks: [
      { angle: -0.4, length: 42 },
      { angle: 0.5, length: 260 },
    ],
  });
});

test('midpoint interpolation smooths items, hooks and timer without mutating targets', () => {
  const previous = {
    timeLeft: 58,
    items: { gold: { x: 100, y: 200, rotation: 0 } },
    hooks: [{ angle: -0.5, length: 40 }, { angle: 0, length: 240 }],
  };
  const current = {
    timeLeft: 57,
    items: {
      gold: { x: 140, y: 240, rotation: 0.4 },
      pig: { x: 500, y: 360, rotation: 0.1 },
    },
    hooks: [{ angle: -0.3, length: 80 }, { angle: 0.6, length: 200 }],
  };
  const original = structuredClone(current);
  const frame = interpolateVisualFrame(previous, current, 0.5);
  assert.deepEqual(frame, {
    timeLeft: 57.5,
    items: {
      gold: { x: 120, y: 220, rotation: 0.2 },
      pig: { x: 500, y: 360, rotation: 0.1 },
    },
    hooks: [{ angle: -0.4, length: 60 }, { angle: 0.3, length: 220 }],
  });
  assert.deepEqual(current, original, 'target frames must remain immutable');
  assert.equal(interpolateVisualFrame(null, current, 0.5), current);
});

test('applying visuals preserves gameplay state and attaches caught items to the smooth hook tip', () => {
  const { items, players } = visualFixture();
  players[1].hook.caught = items[1];
  items[1].state = 'caught';
  const frame = {
    timeLeft: 56.75,
    items: {
      gold: { x: 120, y: 230, rotation: 0.3 },
      pig: { x: 999, y: 999, rotation: 0 },
    },
    hooks: [{ angle: -0.25, length: 55 }, { angle: 0.4, length: 180 }],
  };
  const timeLeft = applyInterpolatedVisualFrame(frame, items, players);
  assert.equal(timeLeft, 56.75);
  assert.equal(items[0].x, 120);
  assert.equal(items[0].y, 230);
  assert.equal(items[0].rotation, 0.3);
  assert.equal(items[0].value, 100);
  assert.equal(items[0].state, 'idle');
  assert.equal(players[0].score, 250);
  assert.equal(players[1].coins, 300);
  assert.equal(players[1].hook.mode, 'retract');
  assert.equal(players[1].hook.caught, items[1]);
  assert.ok(Math.abs(items[1].x - (700 + Math.sin(0.4) * 180)) < 1e-9);
  assert.ok(Math.abs(items[1].y - (150 + Math.cos(0.4) * 180)) < 1e-9);
  assert.equal(items[1].value, 700);
  assert.equal(items[1].state, 'caught');
  assert.equal(items[1].vx, 40);
});

test('the first frame and completed interpolation settle exactly on authoritative visuals', () => {
  const { items, players } = visualFixture();
  const target = captureVisualFrame(items, players, 55);
  assert.deepEqual(interpolateVisualFrame(target, target, 0), target);
  assert.deepEqual(interpolateVisualFrame(null, target, 1), target);
  const previous = captureVisualFrame(items, players, 56);
  items[0].x += 30;
  players[0].hook.angle += 0.2;
  const next = captureVisualFrame(items, players, 55);
  assert.deepEqual(interpolateVisualFrame(previous, next, 1), next);
});
