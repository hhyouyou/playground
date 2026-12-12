export const SNAPSHOT_INTERVAL_MS = 1000 / 15;

export function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value) || 0));
}

export function lerp(start, end, progress) {
  return start + (end - start) * clamp01(progress);
}

export function getInterpolationDuration(previousSnapshotAt, now, fallback = SNAPSHOT_INTERVAL_MS) {
  if (!Number.isFinite(previousSnapshotAt) || previousSnapshotAt <= 0) return fallback;
  return Math.max(45, Math.min(180, now - previousSnapshotAt));
}

export function captureVisualFrame(items, players, timeLeft) {
  return {
    timeLeft,
    items: Object.fromEntries((items || []).map((item) => [item.id, {
      x: item.x,
      y: item.y,
      rotation: item.rotation || 0,
    }])),
    hooks: (players || []).map((player) => ({
      angle: player.hook.angle,
      length: player.hook.length,
    })),
  };
}

export function interpolateVisualFrame(previous, current, progress) {
  const t = clamp01(progress);
  if (!previous) return current;
  return {
    timeLeft: lerp(previous.timeLeft, current.timeLeft, t),
    items: Object.fromEntries(Object.entries(current.items).map(([id, target]) => {
      const start = previous.items[id] || target;
      return [id, {
        x: lerp(start.x, target.x, t),
        y: lerp(start.y, target.y, t),
        rotation: lerp(start.rotation, target.rotation, t),
      }];
    })),
    hooks: current.hooks.map((target, index) => {
      const start = previous.hooks[index] || target;
      return {
        angle: lerp(start.angle, target.angle, t),
        length: lerp(start.length, target.length, t),
      };
    }),
  };
}

export function applyInterpolatedVisualFrame(frame, items, players) {
  for (const item of items) {
    const visual = frame.items[item.id];
    if (!visual) continue;
    item.x = visual.x;
    item.y = visual.y;
    item.rotation = visual.rotation;
  }
  players.forEach((player, index) => {
    const visual = frame.hooks[index];
    if (!visual) return;
    player.hook.angle = visual.angle;
    player.hook.length = visual.length;
    if (player.hook.caught) {
      player.hook.caught.x = player.origin.x + Math.sin(visual.angle) * visual.length;
      player.hook.caught.y = player.origin.y + Math.cos(visual.angle) * visual.length;
    }
  });
  return frame.timeLeft;
}
