import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const appUrl = process.argv[2] || 'http://127.0.0.1:4173';
const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));
const profile = join(tmpdir(), `muse-live-${randomUUID()}`);
mkdirSync(profile, { recursive: true });
const candidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const executable = candidates.find(existsSync);
if (!executable) throw new Error('Set CHROME_PATH to a Chrome or Edge executable.');
const browser = spawn(executable, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-component-update', '--disable-sync',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });

let ws;
let nextId = 0;
const pending = new Map();
const exceptions = [];
function call(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolveCall, rejectCall) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      rejectCall(new Error(`Timed out: ${method}`));
    }, 10000);
    pending.set(id, {
      resolve: value => { clearTimeout(timer); resolveCall(value); },
      reject: error => { clearTimeout(timer); rejectCall(error); },
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function waitFor(expression, label = expression) {
  const started = Date.now();
  while (Date.now() - started < 12000) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await delay(100);
  }
  throw new Error(`Browser wait timed out: ${label}`);
}
async function screenshot(name) {
  await delay(180);
  const result = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const directory = fileURLToPath(new URL('../previews/', import.meta.url));
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, `live-${name}.png`), Buffer.from(result.data, 'base64'));
  console.log(`SCREENSHOT live-${name}.png`);
}
async function click(selector) {
  const found = await evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return false; node.click(); return true; })()`);
  assert.equal(found, true, `Missing control: ${selector}`);
}
async function navigate(route) {
  await click(`a[href="#${route}"]`);
  await waitFor(`document.body.dataset.currentPage === '${route}'`, `navigate ${route}`);
}
async function fillForm(selector, values) {
  const ok = await evaluate(`(() => {
    const form = document.querySelector(${JSON.stringify(selector)});
    if (!form) return false;
    const values = ${JSON.stringify(values)};
    for (const [name, value] of Object.entries(values)) {
      const input = form.elements.namedItem(name);
      if (!input) throw new Error('Missing form field: ' + name);
      if (input.type === 'checkbox') input.checked = Boolean(value);
      else input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  })()`);
  assert.equal(ok, true, `Missing form: ${selector}`);
}
async function submit(selector) {
  const detail = await evaluate(`(() => {
    const form = document.querySelector(${JSON.stringify(selector)});
    const invalid = [...form.elements].filter(control => typeof control.checkValidity === 'function' && !control.checkValidity()).map(control => ({ name: control.name, message: control.validationMessage }));
    const result = { id: form.getAttribute('id'), method: form.method, valid: form.checkValidity(), invalid };
    form.requestSubmit();
    return result;
  })()`);
  console.log('SUBMIT', selector, JSON.stringify(detail));
}

try {
  let endpoint;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (existsSync(join(profile, 'DevToolsActivePort'))) {
      const [port] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
      endpoint = `http://127.0.0.1:${port.trim()}`;
      try { if ((await fetch(`${endpoint}/json/version`)).ok) break; } catch { /* retry */ }
    }
    await delay(100);
  }
  if (!endpoint) throw new Error('Chrome debugging endpoint did not open.');
  const health = await fetch(`${appUrl}/api/health`);
  assert.equal(health.status, 200, 'Start the MUSE app before running browser-smoke.mjs.');
  const tabs = await (await fetch(`${endpoint}/json/list`)).json();
  const tab = tabs.find(item => item.type === 'page');
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    ws.addEventListener('open', resolveOpen, { once: true });
    ws.addEventListener('error', rejectOpen, { once: true });
  });
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const handlers = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) handlers.reject(new Error(JSON.stringify(message.error)));
      else handlers.resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params);
  });
  await call('Runtime.enable');
  await call('Page.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url: `${appUrl}/#login` });
  await waitFor(`document.body.dataset.appReady === 'true'`, 'app boot');

  const prompt = `林间玻璃小屋的浏览器测试 ${randomUUID()}`;
  await evaluate(`localStorage.setItem('muse.creation.draft', ${JSON.stringify(JSON.stringify({ prompt, style: '柔光油画', idempotencyKey: randomUUID() }))})`);
  await call('Page.reload', { ignoreCache: true });
  await waitFor(`document.body.dataset.appReady === 'true'`, 'draft reload');
  await click('[data-auth-mode="register"]');
  const email = `browser-${randomUUID()}@example.test`;
  const password = `Muse-${randomUUID()}-Pass`;
  await fillForm('#auth-form', { name: '浏览器测试', email, password, confirmPassword: password, remember: true });
  await submit('#auth-form');
  await waitFor(`document.body.dataset.currentPage === 'create' && document.querySelector('#composer-form')`, 'register');
  assert.equal(await evaluate(`document.querySelector('#creation-prompt').value`), prompt, 'Draft survives registration.');
  assert.equal(await evaluate(`document.querySelector('[data-style].selected').dataset.style`), '柔光油画');
  await screenshot('create');
  console.log('PASS register, session creation and pre-login draft restoration');

  await submit('#composer-form');
  await waitFor(`document.body.dataset.currentPage === 'generation' && document.querySelector('.task-card')`, 'create task');
  assert.match(await evaluate(`document.querySelector('.task-card').innerText`), /等待接入/);
  assert.match(await evaluate(`document.querySelector('.task-detail').innerText`), /还没有连接生图服务/);
  await screenshot('generation');
  const taskCount = await evaluate(`document.querySelectorAll('.task-card').length`);
  await call('Page.reload', { ignoreCache: true });
  await waitFor(`document.querySelector('.task-card')`, 'task persistence');
  assert.equal(await evaluate(`document.querySelectorAll('.task-card').length`), taskCount);
  console.log('PASS real project/task creation, blocked status and refresh persistence');

  await navigate('works');
  await waitFor(`document.querySelector('.work-card')`, 'work card');
  assert.match(await evaluate(`document.querySelector('.work-card').innerText`), /浏览器测试/);
  await screenshot('works');
  await click('[data-favorite]');
  await waitFor(`document.querySelector('[data-favorite]')?.getAttribute('aria-pressed') === 'true'`, 'favorite');
  await evaluate(`(() => { const input = document.querySelector('#works-search'); input.value = '没有这个项目'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.equal(await evaluate(`document.querySelector('[data-work-card]').hidden`), true);
  await evaluate(`(() => { const input = document.querySelector('#works-search'); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.equal(await evaluate(`document.querySelector('[data-work-card]').hidden`), false);
  console.log('PASS works list, favorite persistence and local search');

  await navigate('account');
  const secret = `secret-${randomUUID()}`;
  await click('[data-provider-new]');
  await fillForm('#provider-form', { name: '测试主服务', kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'model-unselected', apiKey: secret, isActive: true });
  await submit('#provider-form');
  await waitFor(`document.querySelectorAll('.provider-card').length === 1`, 'first provider');
  assert.equal(await evaluate(`document.body.innerText.includes(${JSON.stringify(secret)})`), false, 'API key must never render.');
  await click('[data-provider-new]');
  await fillForm('#provider-form', { name: '测试备用服务', kind: 'custom', baseUrl: 'https://example.com/images/v1', model: 'custom-unselected', apiKey: '', isActive: true });
  await submit('#provider-form');
  await waitFor(`document.querySelectorAll('.provider-card').length === 2`, 'second provider');
  assert.match(await evaluate(`document.querySelector('.provider-card.active').innerText`), /测试备用服务/);
  await evaluate(`(() => { const card = [...document.querySelectorAll('.provider-card')].find(node => node.innerText.includes('测试主服务')); card.querySelector('[data-provider-activate]').click(); })()`);
  await waitFor(`document.querySelector('.provider-card.active')?.innerText.includes('测试主服务')`, 'activate first');
  await screenshot('account');
  await call('Page.reload', { ignoreCache: true });
  await waitFor(`document.querySelectorAll('.provider-card').length === 2`, 'provider persistence');
  assert.match(await evaluate(`document.querySelector('.provider-card.active').innerText`), /测试主服务/);
  assert.equal(await evaluate(`document.body.innerText.includes(${JSON.stringify(secret)})`), false);
  console.log('PASS multiple encrypted provider configs, selection, reload and secret non-disclosure');

  await navigate('works');
  await click('[data-project]');
  await waitFor(`document.querySelector('#edit-task-form')`, 'edit project');
  await fillForm('#edit-task-form', { prompt: '让晨光更暖一些，并保存这次修改。' });
  await submit('#edit-task-form');
  await waitFor(`document.querySelectorAll('.history-item').length >= 2`, 'edit task history');
  await click('[data-target="results"]');
  await waitFor(`document.body.dataset.currentPage === 'results'`, 'results route');
  assert.equal(await evaluate(`document.querySelectorAll('.result-image').length`), 0, 'No stock image may masquerade as a result.');
  assert.match(await evaluate(`document.querySelector('.empty-state').innerText`), /还没有图片/);
  console.log('PASS natural-language revision task and honest empty results');

  await navigate('credits');
  assert.match(await evaluate(`document.querySelector('.balance-card').innerText`), /0/);
  assert.match(await evaluate(`document.querySelector('.ledger-card').innerText`), /暂时没有积分流水/);
  console.log('PASS undecided credits stay zero with no purchase UI');

  await navigate('create');
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await delay(150);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth`), true, 'Mobile layout must not overflow horizontally.');
  await screenshot('mobile-create');
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await navigate('account');
  await click('[data-logout]');
  await waitFor(`document.body.dataset.currentPage === 'login' && document.querySelector('#auth-form')`, 'logout');
  await fillForm('#auth-form', { email, password, remember: false });
  await submit('#auth-form');
  await waitFor(`document.body.dataset.currentPage === 'create'`, 'login again');
  console.log('PASS responsive create page, logout and real password login');

  await navigate('account');
  await evaluate(`document.querySelector('#delete-account-form').closest('details').open = true`);
  await fillForm('#delete-account-form', { email, password });
  await submit('#delete-account-form');
  await waitFor(`document.querySelector('#confirm-dialog').open`, 'delete confirmation');
  await click('#confirm-dialog button[value="confirm"]');
  await waitFor(`document.body.dataset.currentPage === 'login'`, 'account deletion');
  assert.equal(exceptions.length, 0, `Browser exceptions: ${JSON.stringify(exceptions)}`);
  console.log('PASS guarded account deletion and zero browser JavaScript exceptions');
  console.log('\nAll live browser smoke tests passed.');
} catch (error) {
  try {
    console.error('BROWSER PAGE AT FAILURE:', await evaluate(`document.body.innerText`));
    console.error('BROWSER EXCEPTIONS:', JSON.stringify(exceptions));
    await screenshot('debug-failure');
  } catch (debugError) { console.error('Could not capture browser failure state:', debugError.message); }
  throw error;
} finally {
  try { if (ws?.readyState === WebSocket.OPEN) await call('Browser.close'); } catch { /* process cleanup below */ }
  if (browser.exitCode === null && browser.signalCode === null) {
    await new Promise(resolveExit => {
      const timer = setTimeout(resolveExit, 1500);
      browser.once('exit', () => { clearTimeout(timer); resolveExit(); });
      try { browser.kill(); } catch { resolveExit(); }
    });
  }
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* a closed browser may release its profile slightly later */ }
}
