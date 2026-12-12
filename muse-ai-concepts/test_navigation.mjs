import { writeFileSync } from 'node:fs';

const port = process.argv[2] || '9333';
const endpoint = `http://127.0.0.1:${port}`;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForBrowser() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${endpoint}/json/list`);
      if (response.ok) return response.json();
    } catch {}
    await delay(100);
  }
  throw new Error('Chrome DevTools endpoint did not become ready');
}

const tabs = await waitForBrowser();
const tab = tabs.find((item) => item.type === 'page');
if (!tab) throw new Error('No test page found');
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});

let nextId = 0;
const pending = new Map();
const exceptions = [];
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  }
  if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params);
});

function call(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timed out: ${method}`));
    }, 5000);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function clickAndExpect(selector, expected) {
  const expression = `new Promise((resolve) => {
    const control = document.querySelector(${JSON.stringify(selector)});
    if (!control) { resolve({ missing: true }); return; }
    control.click();
    setTimeout(() => resolve({
      hash: location.hash,
      active: document.querySelector('[data-product-screen].active')?.id || null
    }), 180);
  })`;
  const evaluation = await call('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  const value = evaluation.result.value;
  if (!value || value.missing || value.hash !== `#${expected}` || value.active !== expected) {
    throw new Error(`${selector} failed: ${JSON.stringify(value)}`);
  }
  console.log(`PASS ${selector} -> #${expected}`);
}

try {
  await call('Runtime.enable');
  await call('Runtime.evaluate', {
    expression: `new Promise((resolve, reject) => {
      const started = Date.now();
      const check = () => {
        if (document.body.dataset.prototypeReady === 'true') { resolve(true); return; }
        if (Date.now() - started > 4500) { reject(new Error('Prototype initialization timed out')); return; }
        setTimeout(check, 50);
      };
      check();
    })`,
    awaitPromise: true,
    returnByValue: true,
  });
  for (const page of ['generation', 'results', 'edit', 'works', 'credits', 'account', 'login', 'create']) {
    await clickAndExpect(`[data-page="${page}"]`, page);
  }
  await clickAndExpect('.daydream-generate', 'generation');
  await clickAndExpect('.task-demo-link', 'results');
  const focusSelection = await call('Runtime.evaluate', {
    expression: `(() => {
      document.querySelector('.focus-filmstrip [data-result="02"]').click();
      return {
        number: document.querySelector('#focus-number').textContent,
        inspector: document.querySelector('#selected-result-number').textContent,
        image: document.querySelector('#focus-image').src.includes('landscape.jpg')
      };
    })()`,
    returnByValue: true,
  });
  if (focusSelection.result.value.number !== '02' || focusSelection.result.value.inspector !== '02' || !focusSelection.result.value.image) {
    throw new Error(`Focus selection failed: ${JSON.stringify(focusSelection.result.value)}`);
  }
  console.log('PASS filmstrip, focus image and inspector stay synchronized');
  await call('Runtime.evaluate', { expression: `document.querySelector('[data-results-layout="grid"]').click()` });
  const gridCapture = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(new URL('./previews/product-results-grid.png', import.meta.url), Buffer.from(gridCapture.data, 'base64'));
  const layoutCheck = await call('Runtime.evaluate', {
    expression: `(() => {
      document.querySelector('.result-card[data-result="03"]').click();
      document.querySelector('[data-results-layout="focus"]').click();
      return {
        number: document.querySelector('#focus-number').textContent,
        gridHidden: getComputedStyle(document.querySelector('.results-grid')).display === 'none',
        focusVisible: getComputedStyle(document.querySelector('.results-focus')).display !== 'none'
      };
    })()`,
    returnByValue: true,
  });
  if (layoutCheck.result.value.number !== '03' || !layoutCheck.result.value.gridHidden || !layoutCheck.result.value.focusVisible) {
    throw new Error(`Result layout switch failed: ${JSON.stringify(layoutCheck.result.value)}`);
  }
  console.log('PASS grid comparison and focus layout preserve selection');
  await clickAndExpect('.focus-actions [data-open-page="edit"]', 'edit');
  const historyCheck = await call('Runtime.evaluate', {
    expression: `(() => {
      document.querySelector('[data-version="01"]').click();
      return {
        breadcrumb: document.querySelector('#edit-version-label').textContent,
        action: document.querySelector('#generate-version-label').textContent,
        restoreVisible: !document.querySelector('#restore-version').hidden
      };
    })()`,
    returnByValue: true,
  });
  if (!historyCheck.result.value.breadcrumb.includes('01') || !historyCheck.result.value.action.includes('01') || !historyCheck.result.value.restoreVisible) {
    throw new Error(`Version history failed: ${JSON.stringify(historyCheck.result.value)}`);
  }
  const historyCapture = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(new URL('./previews/product-version-history.png', import.meta.url), Buffer.from(historyCapture.data, 'base64'));
  console.log('PASS historical version preview and branch action');
  const drawer = await call('Runtime.evaluate', {
    expression: `(() => {
      const trigger = document.querySelector('#edit [data-archive-tab-target="recent"]');
      trigger.click();
      const sidebar = trigger.closest('.product-sidebar');
      return {
        open: sidebar.classList.contains('archive-open'),
        visible: getComputedStyle(sidebar.querySelector('.sidebar-recents')).display !== 'none',
        expanded: trigger.getAttribute('aria-expanded') === 'true'
      };
    })()`,
    returnByValue: true,
  });
  if (!drawer.result.value.open || !drawer.result.value.visible || !drawer.result.value.expanded) {
    throw new Error(`Archive drawer failed: ${JSON.stringify(drawer.result.value)}`);
  }
  console.log('PASS floating archive drawer opens');
  const archiveCapture = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(new URL('./previews/product-archive.png', import.meta.url), Buffer.from(archiveCapture.data, 'base64'));
  await clickAndExpect('#edit .archive-all', 'works');
  const favorites = await call('Runtime.evaluate', {
    expression: `(() => {
      document.querySelector('#works [data-archive-tab-target="favorite"]').click();
      const sidebar = document.querySelector('#works .product-sidebar');
      const visible = [...sidebar.querySelectorAll('.archive-list > a')].filter((card) => !card.hidden).length;
      const active = sidebar.querySelector('[data-archive-tab].active').dataset.archiveTab;
      sidebar.querySelector('.archive-close').click();
      return { visible, active };
    })()`,
    returnByValue: true,
  });
  if (favorites.result.value.visible !== 2 || favorites.result.value.active !== 'favorite') {
    throw new Error(`Archive favorites failed: ${JSON.stringify(favorites.result.value)}`);
  }
  console.log('PASS archive favorites filter and close');
  await clickAndExpect('#works .sidebar-new', 'create');
  await clickAndExpect('[data-page="generation"]', 'generation');
  const expectedBalances = { failed: '100', insufficient: '2', recovery: '96' };
  for (const state of ['failed', 'insufficient', 'recovery']) {
    const stateCheck = await call('Runtime.evaluate', {
      expression: `(() => {
        document.querySelector('[data-generation-state="${state}"]').click();
        const panel = document.querySelector('[data-generation-panel="${state}"]');
        return { visible: !panel.hidden && getComputedStyle(panel).display !== 'none', balance: document.querySelector('#generation-credit-balance').textContent };
      })()`,
      returnByValue: true,
    });
    if (!stateCheck.result.value.visible || stateCheck.result.value.balance !== expectedBalances[state]) {
      throw new Error(`Generation state failed: ${state} ${JSON.stringify(stateCheck.result.value)}`);
    }
    console.log(`PASS generation state ${state}`);
  }
  const retryCheck = await call('Runtime.evaluate', {
    expression: `(() => {
      document.querySelector('[data-generation-state="failed"]').click();
      document.querySelector('[data-generation-retry]').click();
      return {
        generating: !document.querySelector('[data-generation-panel="generating"]').hidden,
        failedHidden: document.querySelector('[data-generation-panel="failed"]').hidden
      };
    })()`,
    returnByValue: true,
  });
  if (!retryCheck.result.value.generating || !retryCheck.result.value.failedHidden) {
    throw new Error(`Generation retry failed: ${JSON.stringify(retryCheck.result.value)}`);
  }
  console.log('PASS failed task retry returns to generating');
  await clickAndExpect('[data-page="create"]', 'create');
  await clickAndExpect('[data-page="credits"]', 'credits');
  const ledgerCheck = await call('Runtime.evaluate', {
    expression: `(() => {
      const count = () => [...document.querySelectorAll('[data-credit-entry]')].filter((entry) => !entry.hidden).length;
      document.querySelector('[data-credit-filter="earn"]').click(); const earn = count();
      document.querySelector('[data-credit-filter="refund"]').click(); const refund = count();
      document.querySelector('[data-credit-filter="all"]').click(); const all = count();
      return { earn, refund, all };
    })()`,
    returnByValue: true,
  });
  if (ledgerCheck.result.value.earn !== 1 || ledgerCheck.result.value.refund !== 1 || ledgerCheck.result.value.all !== 4) {
    throw new Error(`Ledger filters failed: ${JSON.stringify(ledgerCheck.result.value)}`);
  }
  console.log('PASS credit ledger filters');
  await clickAndExpect('[data-page="account"]', 'account');
  const preferenceCheck = await call('Runtime.evaluate', {
    expression: `(() => {
      const toggle = document.querySelector('[data-setting-toggle]');
      const before = toggle.getAttribute('aria-checked'); toggle.click();
      return { before, after: toggle.getAttribute('aria-checked') };
    })()`,
    returnByValue: true,
  });
  if (preferenceCheck.result.value.before === preferenceCheck.result.value.after) throw new Error('Preference toggle failed');
  await call('Runtime.evaluate', { expression: `document.querySelector('#delete-account-trigger').click(); document.querySelector('#delete-confirm-checkbox').click()` });
  const deleteCapture = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(new URL('./previews/product-account-delete.png', import.meta.url), Buffer.from(deleteCapture.data, 'base64'));
  const deleteCheck = await call('Runtime.evaluate', {
    expression: `(() => {
      const enabled = !document.querySelector('#delete-account-confirm').disabled;
      document.querySelector('#delete-account-cancel').click();
      return { enabled, closed: document.querySelector('#delete-account-dialog').hidden };
    })()`,
    returnByValue: true,
  });
  if (!deleteCheck.result.value.enabled || !deleteCheck.result.value.closed) throw new Error('Delete confirmation failed');
  console.log('PASS account preferences and guarded delete confirmation');
  await clickAndExpect('[data-page="login"]', 'login');
  const authCheck = await call('Runtime.evaluate', {
    expression: `(() => {
      document.querySelector('[data-auth-mode="forgot"]').click();
      const forgot = document.querySelector('#password-field').hidden && !document.querySelector('#email-field').hidden;
      document.querySelector('[data-auth-mode="reset"]').click();
      const reset = document.querySelector('#email-field').hidden && !document.querySelector('#password-field').hidden && !document.querySelector('#confirm-password-field').hidden;
      document.querySelector('.auth-back-login').click();
      const login = !document.querySelector('.auth-tabs').hidden && !document.querySelector('#password-field').hidden;
      return { forgot, reset, login };
    })()`,
    returnByValue: true,
  });
  if (!authCheck.result.value.forgot || !authCheck.result.value.reset || !authCheck.result.value.login) {
    throw new Error(`Auth modes failed: ${JSON.stringify(authCheck.result.value)}`);
  }
  console.log('PASS forgot password, reset password and return to login');
  await clickAndExpect('[data-page="create"]', 'create');
  const readability = await call('Runtime.evaluate', {
    expression: `({
      prompt: parseFloat(getComputedStyle(document.querySelector('#create .prompt-textarea')).fontSize),
      sidebar: parseFloat(getComputedStyle(document.querySelector('.sidebar-nav a')).fontSize),
      resultTitle: parseFloat(getComputedStyle(document.querySelector('.result-card-caption strong')).fontSize),
      emailInput: parseFloat(getComputedStyle(document.querySelector('[name="email"]')).fontSize)
    })`,
    returnByValue: true,
  });
  const sizes = readability.result.value;
  if (sizes.prompt < 14 || sizes.sidebar < 12 || sizes.resultTitle < 14 || sizes.emailInput < 13) {
    throw new Error(`Readability baseline failed: ${JSON.stringify(sizes)}`);
  }
  console.log(`PASS readability baseline ${JSON.stringify(sizes)}`);
  if (exceptions.length) throw new Error(`Browser exceptions: ${JSON.stringify(exceptions)}`);
  console.log('All navigation, generation, results, versions, archive, credits, account and auth checks passed without browser exceptions.');
} finally {
  await call('Browser.close').catch(() => {});
  ws.close();
}
