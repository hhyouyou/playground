import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const DEBUG_URL = 'http://127.0.0.1:9225';
const GAME_URL = 'http://127.0.0.1:4173';
const artifacts = new URL('../artifacts/', import.meta.url);
await mkdir(artifacts, { recursive: true });
const pages = await (await fetch(`${DEBUG_URL}/json/list`)).json();
const page = pages.find((entry) => entry.type === 'page');
assert.ok(page, '找不到 Chrome 调试页面');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});
let nextId = 0;
const pending = new Map();
const eventWaiters = new Map();
const exceptions = [];
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) {
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(JSON.stringify(message.error)));
    else request.resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails);
  const waiter = eventWaiters.get(message.method);
  if (waiter) {
    eventWaiters.delete(message.method);
    waiter(message.params);
  }
});
function send(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
function waitForEvent(method) {
  return new Promise((resolve) => eventWaiters.set(method, resolve));
}
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function waitFor(expression, timeout = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await wait(100);
  }
  throw new Error(`等待条件超时：${expression}`);
}
async function pressKey(code) {
  const keyCode = code === 'Space' ? 32 : 13;
  const key = code === 'Space' ? ' ' : code;
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  if (code === 'Enter') await send('Input.dispatchKeyEvent', { type: 'char', key, code, text: '\r', windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
}
async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(new URL(name, artifacts), Buffer.from(result.data, 'base64'));
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1120, height: 900, deviceScaleFactor: 1, mobile: false });
const loaded = waitForEvent('Page.loadEventFired');
await send('Page.navigate', { url: GAME_URL });
await loaded;
await wait(600);
await evaluate("document.querySelector('[data-setup-step=\"3\"]').click()");
await evaluate("document.querySelector('[data-difficulty=hard]').click()");
await evaluate("document.querySelector('#startGameButton').click()");
await wait(250);
assert.equal(await evaluate("document.querySelector('#time').textContent"), '51');
await waitFor("document.querySelector('#retryGameButton') !== null", 65000);
assert.equal(await evaluate("document.querySelector('#sceneTitle').textContent"), '日落收工');
assert.equal(await evaluate("document.querySelector('#sceneScreen').hidden"), false);
assert.equal(await evaluate("document.querySelector('#playShell').hidden"), true);
assert.equal(await evaluate("document.querySelector('#canvasWrap').parentElement.id"), 'sceneStage');
assert.equal(await evaluate("document.querySelector('#gameOverlay').classList.contains('visible')"), false);
assert.equal(await evaluate("document.querySelector('.result-hero strong').textContent"), '$0');
assert.ok(await evaluate("document.querySelector('#sceneBadge').textContent.includes('$800')"));
assert.equal(await evaluate("document.querySelector('#retryGameButton') !== null"), true);
assert.equal(await evaluate("document.querySelector('#chooseDifficultyButton') !== null"), true);
assert.equal(await evaluate("document.activeElement.id"), 'retryGameButton', '失败后应提供清晰键盘焦点');
await screenshot('gold-miner-sunset-gameover.png');

await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
await evaluate('window.scrollTo(0, 0)');
await wait(300);
assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true);
assert.equal(await evaluate("document.querySelector('#scenePanel').style.height"), 'auto');
await screenshot('gold-miner-mobile-gameover.png');
await evaluate("document.querySelector('#retryGameButton').scrollIntoView({ block: 'center' }); document.querySelector('#retryGameButton').focus()");
await pressKey('Enter');
await wait(250);
assert.equal(await evaluate("document.querySelector('#sceneScreen').hidden"), true);
assert.equal(await evaluate("document.querySelector('#playShell').hidden"), false);
assert.equal(await evaluate("document.querySelector('#canvasWrap').parentElement.id"), 'playShell');
assert.equal(await evaluate("document.querySelector('#level').textContent"), '1');
assert.equal(await evaluate("document.querySelector('#score').textContent"), '$0');
assert.equal(await evaluate("document.querySelector('#time').textContent"), '51');
assert.deepEqual(exceptions, [], '失败与重试场景不应出现 JavaScript 异常');

const report = {
  realFailureWithoutDebugShortcuts: 'passed',
  sunsetUnloadingScene: 'passed',
  resultKeyboardFocus: 'passed',
  mobileResultFlow: 'passed',
  retrySameConfiguration: 'passed',
  nativeEnterRetry: 'passed',
  javascriptExceptions: exceptions.length,
};
await writeFile(new URL('camp-browser-report.json', artifacts), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
socket.close();
