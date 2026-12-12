import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const DEBUG_URL = 'http://127.0.0.1:9225';
const GAME_URL = 'http://127.0.0.1:4174';
const artifacts = new URL('../artifacts/', import.meta.url);
await mkdir(artifacts, { recursive: true });

class CdpClient {
  constructor(page, name) {
    this.page = page;
    this.name = name;
    this.nextId = 0;
    this.pending = new Map();
    this.waiters = new Map();
    this.exceptions = [];
  }
  async connect() {
    this.socket = new WebSocket(this.page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
    });
    this.socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        const request = this.pending.get(message.id);
        if (!request) return;
        this.pending.delete(message.id);
        if (message.error) request.reject(new Error(JSON.stringify(message.error)));
        else request.resolve(message.result);
        return;
      }
      if (message.method === 'Runtime.exceptionThrown') this.exceptions.push(message.params.exceptionDetails);
      const waiter = this.waiters.get(message.method);
      if (waiter) {
        this.waiters.delete(message.method);
        waiter(message.params);
      }
    });
    await this.send('Page.enable');
    await this.send('Runtime.enable');
  }
  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  waitForEvent(method) {
    return new Promise((resolve) => this.waiters.set(method, resolve));
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(`${this.name}: ${JSON.stringify(result.exceptionDetails)}`);
    return result.result.value;
  }
  async wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  async waitFor(expression, timeout = 15000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await this.evaluate(expression)) return;
      await this.wait(80);
    }
    console.error(`${this.name} 浏览器异常：`, JSON.stringify(this.exceptions, null, 2));
    if (this.name === 'guest') console.error('host 浏览器异常：', JSON.stringify(host.exceptions, null, 2));
    throw new Error(`${this.name} 等待条件超时：${expression}`);
  }
  async screenshot(name) {
    const result = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(new URL(name, artifacts), Buffer.from(result.data, 'base64'));
  }
  async navigate(url) {
    const loaded = this.waitForEvent('Page.loadEventFired');
    await this.send('Page.navigate', { url });
    await loaded;
    await this.wait(500);
  }
  async reload() {
    const loaded = this.waitForEvent('Page.loadEventFired');
    await this.send('Page.reload', { ignoreCache: true });
    await loaded;
    await this.wait(300);
  }
  close() {
    this.socket.close();
  }
}

const pages = await (await fetch(`${DEBUG_URL}/json/list`)).json();
const hostPage = pages.find((entry) => entry.type === 'page');
assert.ok(hostPage, '找不到主机 Chrome 页面');
const host = new CdpClient(hostPage, 'host');
await host.connect();
await host.evaluate('sessionStorage.clear()');
await host.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await host.navigate(GAME_URL);
await host.evaluate("document.querySelector('[data-network-host=\"1\"]').click()");
await host.evaluate("document.querySelector('[data-setup-step=\"3\"]').click()");
await host.evaluate("document.querySelector('#startGameButton').click()");
await host.waitFor("document.querySelector('.network-room-code strong')?.textContent.length === 6");
const roomCode = await host.evaluate("document.querySelector('.network-room-code strong').textContent");
const joinUrl = await host.evaluate("document.querySelector('#networkJoinUrl').value");
assert.match(roomCode, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
assert.ok(joinUrl.includes(`room=${roomCode}`));
assert.ok(await host.evaluate("document.querySelector('.network-qr').src.startsWith('data:image/png;base64,')"));
await host.screenshot('network-host-lobby.png');
await host.reload();
await host.waitFor(`document.querySelector('.network-room-code strong')?.textContent === '${roomCode}'`, 15000);
assert.ok(await host.evaluate(`document.querySelector('#networkJoinUrl').value.includes('${roomCode}')`), 'Lobby 无快照时也必须恢复加入地址');
assert.equal(await host.evaluate("document.querySelector('#networkStartButton').disabled"), true, '远程未加入前仍不能开始');

const guestPage = await (await fetch(`${DEBUG_URL}/json/new?${encodeURIComponent(joinUrl)}`, { method: 'PUT' })).json();
const guest = new CdpClient(guestPage, 'guest');
await guest.connect();
await guest.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
await guest.waitFor("document.querySelector('#sceneTitle')?.textContent === '加入联机矿区'");
await guest.waitFor("document.querySelector('.network-status.online') !== null");
await guest.screenshot('network-guest-lobby-mobile.png');
await host.waitFor("document.querySelector('#networkStartButton').disabled === false");
await guest.evaluate("document.querySelector('[data-guest-character=max]').click()");
await host.waitFor("document.querySelector('#dynamiteCount2').textContent === '3'", 5000);
await host.evaluate("document.querySelector('#networkStartButton').click()");
await guest.waitFor("document.querySelector('#playShell').hidden === false");
await guest.waitFor("document.querySelector('#dropButton2').disabled === false");
assert.equal(await guest.evaluate("document.querySelector('#player1Controls').hidden"), true);
assert.equal(await guest.evaluate("document.querySelector('#player2Controls').hidden"), false);
assert.equal(await guest.evaluate("document.querySelector('#dynamiteCount2').textContent"), '3', '远程角色选择应同步到主机并生效');
assert.equal(await guest.evaluate("document.querySelector('#canvasWrap').parentElement.id"), 'playShell');
assert.equal(await guest.evaluate("document.querySelector('#gameCanvas').getContext('2d').getImageData(300,300,1,1).data[3]"), 255);
await host.screenshot('network-host-playing.png');
await guest.screenshot('network-guest-playing-mobile.png');

const economyBeforeInterpolation = await host.evaluate("JSON.stringify({ score: document.querySelector('#score').textContent, p1Dynamites: document.querySelector('#dynamiteCount').textContent, p2Dynamites: document.querySelector('#dynamiteCount2').textContent })");
await guest.waitFor("document.querySelector('#gameCanvas').dataset.networkInterpolation !== undefined && document.querySelector('#gameCanvas').dataset.p2HookAngle !== ''");
const interpolationSamples = await guest.evaluate(`new Promise((resolve) => {
  const samples = [];
  let startedAt = 0;
  function sample(timestamp) {
    if (!startedAt) startedAt = timestamp;
    const canvas = document.querySelector('#gameCanvas');
    samples.push({
      progress: Number(canvas.dataset.networkInterpolation),
      angle: Number(canvas.dataset.p2HookAngle),
      length: Number(canvas.dataset.p2HookLength),
    });
    if (timestamp - startedAt < 450) requestAnimationFrame(sample);
    else resolve(samples);
  }
  requestAnimationFrame(sample);
})`);
const intermediateFrames = interpolationSamples.filter((sample) => sample.progress > 0 && sample.progress < 1);
const smoothSteps = interpolationSamples.slice(1).filter((sample, index) => {
  const previous = interpolationSamples[index];
  return sample.progress > previous.progress && sample.angle !== previous.angle;
});
assert.ok(intermediateFrames.length >= 4, '远程端应在两次快照之间产生真实中间帧');
assert.ok(smoothSteps.length >= 5, '摆钩角度应在显示帧之间连续变化，而非只在 15Hz 快照到达时变化');
assert.equal(await host.evaluate("JSON.stringify({ score: document.querySelector('#score').textContent, p1Dynamites: document.querySelector('#dynamiteCount').textContent, p2Dynamites: document.querySelector('#dynamiteCount2').textContent })"), economyBeforeInterpolation, '视觉插值不得改变主机分数或库存');
assert.equal(await guest.evaluate("document.querySelector('#score').textContent"), await host.evaluate("document.querySelector('#score').textContent"), '远程端经济显示仍应来自主机快照');

await guest.evaluate("document.querySelector('#dropButton2').click()");
await host.waitFor("document.querySelector('#dropButton2').disabled === true");
await guest.waitFor("document.querySelector('#dropButton2').disabled === true");
await host.waitFor("document.querySelector('#dropButton').disabled === false && document.querySelector('#dropButton2').disabled === false", 10000);
await guest.evaluate("document.querySelector('#pauseButton').click()");
await host.waitFor("document.querySelector('#sceneTitle').textContent === '营灯休息区'");
await guest.waitFor("document.querySelector('#sceneTitle').textContent === '营灯休息区'");
await host.evaluate("document.querySelector('#resumeGameButton').click()");
await guest.waitFor("document.querySelector('#playShell').hidden === false");
await Promise.all([
  host.evaluate("document.querySelector('#pauseButton').click()"),
  guest.evaluate("document.querySelector('#pauseButton').click()"),
]);
await host.waitFor("document.querySelector('#sceneTitle').textContent === '营灯休息区'");
await guest.waitFor("document.querySelector('#sceneTitle').textContent === '营灯休息区'");
assert.equal(await host.evaluate("document.querySelector('#pauseText').textContent"), '继续游戏', '双方同时暂停必须幂等，不能互相抵消');
await host.evaluate("document.querySelector('#resumeGameButton').click()");
await guest.waitFor("document.querySelector('#playShell').hidden === false");
await host.evaluate("document.querySelector('#helpButton').click()");
await guest.evaluate("document.querySelector('#pauseButton').click()");
await host.wait(350);
assert.equal(await host.evaluate("document.querySelector('#helpDialog').open"), true, '帮助页打开时远程继续不得偷偷恢复计时');
assert.equal(await host.evaluate("document.querySelector('#sceneTitle').textContent"), '营灯休息区');
await host.evaluate("document.querySelector('#gotItButton').click()");
if (await host.evaluate("document.querySelector('#pauseText').textContent === '继续游戏'")) await host.evaluate("document.querySelector('#pauseButton').click()");
await guest.waitFor("document.querySelector('#playShell').hidden === false");

for (let attempt = 0; attempt < 12; attempt += 1) {
  const shopReady = await host.evaluate("document.querySelector('#nextLevelButton') !== null");
  if (shopReady) break;
  await host.waitFor("document.querySelector('#dropButton').disabled === false && document.querySelector('#dropButton2').disabled === false", 10000);
  await guest.waitFor("document.querySelector('#dropButton2').disabled === false", 10000);
  await host.evaluate("document.querySelector('#dropButton').click()");
  await guest.evaluate("document.querySelector('#dropButton2').click()");
  await host.wait(150);
}
await host.waitFor("document.querySelector('#nextLevelButton') !== null", 70000);
await guest.waitFor("document.querySelector('#sceneTitle').textContent === '矿营补给车'");
assert.ok(await guest.evaluate("document.querySelector('.shop-header h2').textContent.includes('P2')"));
assert.equal(await guest.evaluate("document.querySelectorAll('.shop-offer').length"), 3);
assert.equal(await guest.evaluate("document.querySelector('#networkReadyButton') !== null"), true, '远程端应显示补给完成按钮');
assert.equal(await host.evaluate("document.querySelector('#nextLevelButton').disabled"), true, 'P2 未准备前主机不能直接进入下一关');
await guest.evaluate(`(() => { const button = [...document.querySelectorAll('.shop-buy')].find((entry) => !entry.disabled); if (button) button.click(); })()`);
await guest.waitFor("document.querySelectorAll('.shop-offer.sold').length === 1");
await guest.wait(300);
await guest.screenshot('network-guest-shop-mobile.png');
assert.equal(await host.evaluate("document.querySelectorAll('.shop-offer.sold').length"), 0, '远程 P2 购买不得改动 P1 货架');
await guest.reload();
await guest.waitFor("document.querySelector('#sceneTitle').textContent === '矿营补给车'", 15000);
assert.equal(await host.evaluate("document.querySelector('#nextLevelButton').disabled"), true, 'P2 断线或刷新不得绕过补给准备门槛');
await guest.evaluate("document.querySelector('#networkReadyButton').click()");
await host.waitFor("document.querySelector('#nextLevelButton').disabled === false");
await host.evaluate("document.querySelector('#nextLevelButton').click()");
await guest.waitFor("document.querySelector('#level').textContent === '2' && document.querySelector('#playShell').hidden === false");

const sequenceBeforeReload = await guest.evaluate("sessionStorage.getItem('gold-miner:lan:sequence:" + roomCode + "')");
assert.ok(Number(sequenceBeforeReload) >= 3, '输入序号应已持久化');
await guest.reload();
await guest.waitFor("document.querySelector('#playShell').hidden === false", 12000);
await guest.waitFor("document.querySelector('#level').textContent === '2'");
assert.equal(await guest.evaluate("document.querySelector('#player2Controls').hidden"), false);
await guest.evaluate("document.querySelector('#dropButton2').click()");
await host.waitFor("document.querySelector('#dropButton2').disabled === true", 10000);

await host.waitFor("document.querySelector('#dropButton2').disabled === false", 10000);
await guest.navigate('about:blank');
const timeBeforeOffline = Number(await host.evaluate("document.querySelector('#time').textContent"));
await host.wait(1200);
const revisionBeforeHostReload = Number(await host.evaluate("document.querySelector('#gameCanvas').dataset.hostRevision"));
await host.reload();
await host.waitFor("document.querySelector('#playShell').hidden === false && document.querySelector('#level').textContent === '2'", 15000);
const timeAfterOfflineRecovery = Number(await host.evaluate("document.querySelector('#time').textContent"));
assert.ok(timeAfterOfflineRecovery <= timeBeforeOffline, `guest 离线期间的主机进度不得回滚：${timeBeforeOffline} → ${timeAfterOfflineRecovery}`);
await guest.navigate(joinUrl);
await guest.waitFor("document.querySelector('#playShell').hidden === false && document.querySelector('#level').textContent === '2'", 15000);
await host.waitFor("document.querySelector('#dropButton2').disabled === false", 10000);
await guest.waitFor("document.querySelector('#dropButton2').disabled === false", 10000);
await guest.evaluate("document.querySelector('#dropButton2').click()");
await host.waitFor("document.querySelector('#dropButton2').disabled === true", 10000);
assert.ok(Number(await host.evaluate("document.querySelector('#gameCanvas').dataset.hostRevision")) >= revisionBeforeHostReload, '主机恢复后必须延续快照版本');
await host.reload();
await host.waitFor("document.querySelector('#playShell').hidden === false && document.querySelector('#level').textContent === '2'", 15000);
await guest.waitFor("document.querySelector('#playShell').hidden === false && document.querySelector('#level').textContent === '2'", 15000);
assert.equal(await host.evaluate(`sessionStorage.getItem('gold-rush-lan-active-host')`), roomCode, '连续刷新也必须保留活动房间码');
await host.waitFor("document.querySelector('#dropButton2').disabled === false", 10000);
await guest.evaluate("document.querySelector('#dropButton2').click()");
await host.waitFor("document.querySelector('#dropButton2').disabled === true", 10000);
await host.evaluate("document.querySelector('#restartButton').click()");
await guest.waitFor("document.querySelector('#sceneTitle').textContent === '加入联机矿区' && document.querySelector('#guestLeaveButton') !== null", 10000);
assert.ok(await guest.evaluate("document.querySelector('.network-status').textContent.includes('关闭')"));
assert.equal(await guest.evaluate("document.querySelector('.network-status').textContent.includes('正在重连')"), false, '房间关闭后不得虚假提示正在重连');
await guest.evaluate("document.querySelector('#guestLeaveButton').click()");
await guest.waitFor("document.querySelector('#setupScreen').hidden === false");
assert.deepEqual(host.exceptions, [], '主机浏览器不应出现 JavaScript 异常');
assert.deepEqual(guest.exceptions, [], '远程浏览器不应出现 JavaScript 异常');

const report = {
  roomAndQrJoin: 'passed',
  lobbyRecoveryWithoutSnapshot: 'passed',
  hostAuthoritativeRemoteDrop: 'passed',
  networkVisualInterpolation: 'passed',
  interpolationPreservesAuthority: 'passed',
  remoteCharacterPassive: 'passed',
  remotePauseAndHostResume: 'passed',
  idempotentPauseAndHelpGuard: 'passed',
  independentRemoteShop: 'passed',
  readyGateAndNextLevel: 'passed',
  readyGateDuringDisconnect: 'passed',
  guestRefreshStateAndSequenceRestore: 'passed',
  hostRefreshAuthoritativeRecovery: 'passed',
  offlineProgressNoRollback: 'passed',
  hostRepeatedRecovery: 'passed',
  roomClosedExit: 'passed',
  hostJavascriptExceptions: host.exceptions.length,
  guestJavascriptExceptions: guest.exceptions.length,
};
await writeFile(new URL('network-browser-report.json', artifacts), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
host.close();
guest.close();
await fetch(`${DEBUG_URL}/json/close/${guestPage.id}`);
