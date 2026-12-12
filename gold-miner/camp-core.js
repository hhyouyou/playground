export const SHOP_SCENE_SLOTS = Object.freeze([
  Object.freeze({ x: 565, y: 300 }),
  Object.freeze({ x: 735, y: 292 }),
  Object.freeze({ x: 890, y: 300 }),
]);

export function isCampSceneVisible(phase, phaseBeforeHelp = null) {
  if (phase === 'shop' || phase === 'gameOver' || phase === 'networkLobby') return true;
  return phase === 'paused' && phaseBeforeHelp !== 'playing';
}

export function getShopOfferAtPoint(x, y, offers) {
  if (!Array.isArray(offers)) return null;
  const index = SHOP_SCENE_SLOTS.findIndex((slot) => Math.abs(x - slot.x) <= 72 && y >= slot.y - 82 && y <= slot.y + 105);
  return index >= 0 ? offers[index]?.id || null : null;
}

export function getVisibleShopPurchases(purchases, shopPlayerIndex) {
  return Array.isArray(purchases) ? purchases.filter((purchase) => purchase.playerIndex === shopPlayerIndex) : [];
}

export function getPurchaseMotion(progress, slotIndex = 0, playerIndex = 0) {
  const clamped = Math.max(0, Math.min(1, Number(progress) || 0));
  const source = SHOP_SCENE_SLOTS[slotIndex] || SHOP_SCENE_SLOTS[0];
  const packing = { x: 675, y: 455 };
  const target = { x: playerIndex === 1 ? 335 : 190, y: 430 };
  const lerp = (a, b, t) => a + (b - a) * t;
  if (clamped < 0.36) {
    const t = clamped / 0.36;
    return {
      stage: 'lift',
      x: lerp(source.x, packing.x, t),
      y: lerp(source.y, packing.y, t) - Math.sin(t * Math.PI) * 75,
      scale: 1 + Math.sin(t * Math.PI) * 0.25,
      rotation: t * 0.25,
      alpha: 1,
    };
  }
  if (clamped < 0.64) {
    const t = (clamped - 0.36) / 0.28;
    return { stage: 'pack', x: packing.x, y: packing.y, scale: 1 + Math.sin(t * Math.PI) * 0.12, rotation: 0, alpha: 1 };
  }
  const t = (clamped - 0.64) / 0.36;
  return {
    stage: clamped >= 1 ? 'done' : 'store',
    x: lerp(packing.x, target.x, t),
    y: lerp(packing.y, target.y, t) - Math.sin(t * Math.PI) * 95,
    scale: Math.max(0.35, 1 - t * 0.65),
    rotation: -t * 0.4,
    alpha: Math.max(0, 1 - Math.max(0, t - 0.82) / 0.18),
  };
}
