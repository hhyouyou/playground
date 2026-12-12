import test from 'node:test';
import assert from 'node:assert/strict';
import { SHOP_SCENE_SLOTS, getPurchaseMotion, getShopOfferAtPoint, getVisibleShopPurchases, isCampSceneVisible } from '../camp-core.js';

test('商店、结算与真实暂停使用场景页，玩法说明暂停不迁移矿区', () => {
  assert.equal(isCampSceneVisible('ready'), false);
  assert.equal(isCampSceneVisible('playing'), false);
  assert.equal(isCampSceneVisible('paused'), true);
  assert.equal(isCampSceneVisible('paused', 'playing'), false);
  assert.equal(isCampSceneVisible('shop'), true);
  assert.equal(isCampSceneVisible('gameOver'), true);
});

test('货架点击区域与三件商品一一对应，超出区域不触发购买', () => {
  const offers = [{ id: 'dynamite' }, { id: 'hourglass' }, { id: 'strength' }];
  offers.forEach((offer, index) => {
    const slot = SHOP_SCENE_SLOTS[index];
    assert.equal(getShopOfferAtPoint(slot.x, slot.y, offers), offer.id);
    assert.equal(getShopOfferAtPoint(slot.x + 60, slot.y + 80, offers), offer.id);
  });
  assert.equal(getShopOfferAtPoint(40, 40, offers), null);
  assert.equal(getShopOfferAtPoint(650, 580, offers), null);
  assert.equal(getShopOfferAtPoint(500, 300, []), null);
  assert.equal(getShopOfferAtPoint(500, 300, null), null);
});

test('购买动画依次经过拿起、包装和入包，并限制进度边界', () => {
  assert.equal(getPurchaseMotion(0).stage, 'lift');
  assert.equal(getPurchaseMotion(0.2).stage, 'lift');
  assert.equal(getPurchaseMotion(0.5).stage, 'pack');
  assert.equal(getPurchaseMotion(0.8).stage, 'store');
  assert.equal(getPurchaseMotion(1).stage, 'done');
  assert.equal(getPurchaseMotion(99).stage, 'done');
  assert.deepEqual(getPurchaseMotion(-1), getPurchaseMotion(0));
  assert.deepEqual(getPurchaseMotion(NaN), getPurchaseMotion(0));
});

test('入包终点去往对应玩家，且不会穿回货架', () => {
  const p1 = getPurchaseMotion(1, 0, 0);
  const p2 = getPurchaseMotion(1, 0, 1);
  assert.equal(p1.x, 190);
  assert.equal(p2.x, 335);
  assert.equal(p1.alpha, 0);
  assert.equal(p2.alpha, 0);
  assert.ok(getPurchaseMotion(0.82, 0, 0).x < 675);
});

test('切换货架后只绘制当前玩家的在途商品，避免来源槽位串场', () => {
  const purchases = [
    { offerId: 'dynamite', playerIndex: 0 },
    { offerId: 'clover', playerIndex: 1 },
  ];
  assert.deepEqual(getVisibleShopPurchases(purchases, 0), [purchases[0]]);
  assert.deepEqual(getVisibleShopPurchases(purchases, 1), [purchases[1]]);
  assert.deepEqual(getVisibleShopPurchases(null, 0), []);
});

test('货架槽位具有固定顺序，避免动画与库存重排后错认商品', () => {
  assert.equal(SHOP_SCENE_SLOTS.length, 3);
  assert.deepEqual(SHOP_SCENE_SLOTS.map((slot) => slot.x), [565, 735, 890]);
  assert.throws(() => { SHOP_SCENE_SLOTS[0].x = 0; }, TypeError);
});
