(() => {
  const pages = ['create', 'generation', 'results', 'edit', 'works', 'credits', 'account', 'login'];
  const titles = {
    create: '创作首页',
    generation: '生成任务状态',
    results: '生成结果',
    edit: '连续修改',
    works: '我的作品',
    credits: '积分记录',
    account: '账号设置',
    login: '邮箱登录与注册'
  };

  const params = new URLSearchParams(window.location.search);
  if (params.get('clean') === '1') document.body.classList.add('clean');

  const surfaceNames = { warm: '暖白', neutral: '云雾白', blue: '晨雾蓝', sage: '鼠尾草' };
  function applySurface(surface) {
    const selected = surfaceNames[surface] ? surface : 'sage';
    document.body.dataset.surface = selected;
    document.querySelector('#surface-name').textContent = surfaceNames[selected];
    document.querySelectorAll('[data-surface-choice]').forEach((button) => {
      const active = button.dataset.surfaceChoice === selected;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }
  document.querySelectorAll('[data-surface-choice]').forEach((button) => {
    button.addEventListener('click', () => applySurface(button.dataset.surfaceChoice));
  });
  applySurface(params.get('surface') || 'sage');

  function currentPage() {
    const hash = window.location.hash.replace('#', '');
    return pages.includes(hash) ? hash : 'create';
  }

  function showPage(page) {
    document.querySelectorAll('[data-product-screen]').forEach((screen) => {
      screen.classList.toggle('active', screen.dataset.productScreen === page);
    });
    document.querySelectorAll('[data-page]').forEach((button) => {
      const active = button.dataset.page === page;
      button.classList.toggle('active', active);
      button.setAttribute('aria-current', active ? 'page' : 'false');
    });
    document.title = `MUSE 白日梦境 · ${titles[page]}`;
    window.scrollTo(0, 0);
  }

  function openPage(page) {
    if (!pages.includes(page)) return;
    if (currentPage() === page) showPage(page);
    else window.location.hash = page;
  }

  document.querySelectorAll('[data-page]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      openPage(button.dataset.page);
    });
  });
  document.querySelectorAll('[data-open-page]').forEach((control) => {
    control.addEventListener('click', (event) => {
      event.preventDefault();
      openPage(control.dataset.openPage);
    });
  });
  window.addEventListener('hashchange', () => {
    closeArchives(true);
    showPage(currentPage());
  });
  showPage(currentPage());

  document.querySelectorAll('[data-prompt]').forEach((button) => {
    button.addEventListener('click', () => {
      const textarea = document.querySelector('#create .prompt-textarea');
      textarea.value = button.dataset.prompt;
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    });
  });
  document.querySelectorAll('.daydream-styles').forEach((group) => {
    group.querySelectorAll('button').forEach((button) => {
      button.addEventListener('click', () => {
        group.querySelectorAll('button').forEach((item) => item.classList.remove('selected'));
        button.classList.add('selected');
      });
    });
  });

  // Generation state previews are explicit demo states, never fake live progress.
  const generationStates = ['generating', 'failed', 'insufficient', 'recovery'];
  const generationBalances = { generating: '96', failed: '100', insufficient: '2', recovery: '96' };
  function setGenerationState(state) {
    const selected = generationStates.includes(state) ? state : 'generating';
    document.querySelector('#generation').dataset.state = selected;
    document.querySelector('#generation-credit-balance').textContent = generationBalances[selected];
    document.querySelectorAll('[data-generation-panel]').forEach((panel) => {
      const active = panel.dataset.generationPanel === selected;
      panel.hidden = !active;
      panel.classList.toggle('active', active);
    });
    document.querySelectorAll('[data-generation-state]').forEach((button) => {
      const active = button.dataset.generationState === selected;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }
  document.querySelectorAll('[data-generation-state]').forEach((button) => {
    button.addEventListener('click', () => setGenerationState(button.dataset.generationState));
  });
  document.querySelectorAll('[data-generation-retry]').forEach((button) => {
    button.addEventListener('click', () => setGenerationState('generating'));
  });
  document.querySelectorAll('[data-generation-target]').forEach((button) => {
    button.addEventListener('click', () => setGenerationState(button.dataset.generationTarget));
  });
  document.querySelector('.daydream-generate').addEventListener('click', () => setGenerationState('generating'));
  setGenerationState(params.get('state') || 'generating');

  // Floating archive drawer: local demo filtering, keyboard dismissal and pinning.
  let lastArchiveTrigger = null;
  function filterArchive(sidebar) {
    const activeTab = sidebar.querySelector('[data-archive-tab].active')?.dataset.archiveTab || 'recent';
    const query = sidebar.querySelector('.archive-search input').value.trim().toLowerCase();
    let visible = 0;
    sidebar.querySelectorAll('.archive-list > a').forEach((card) => {
      const tabMatch = card.dataset[activeTab] === 'true';
      const searchMatch = !query || card.dataset.title.toLowerCase().includes(query);
      card.hidden = !(tabMatch && searchMatch);
      if (!card.hidden) visible += 1;
    });
    sidebar.querySelector('.archive-empty').hidden = visible > 0;
  }
  function setArchiveTab(sidebar, tab) {
    sidebar.querySelectorAll('[data-archive-tab]').forEach((button) => {
      button.classList.toggle('active', button.dataset.archiveTab === tab);
    });
    sidebar.querySelector('.archive-search input').value = '';
    filterArchive(sidebar);
  }
  function closeArchive(sidebar) {
    sidebar.classList.remove('archive-open', 'archive-pinned');
    sidebar.querySelector('.sidebar-recents').setAttribute('aria-hidden', 'true');
    sidebar.querySelectorAll('[data-archive-trigger]').forEach((trigger) => trigger.setAttribute('aria-expanded', 'false'));
    const pin = sidebar.querySelector('.archive-pin');
    pin.setAttribute('aria-pressed', 'false');
  }
  function closeArchives(force = true) {
    document.querySelectorAll('.product-sidebar.archive-open').forEach((sidebar) => {
      if (force || !sidebar.classList.contains('archive-pinned')) closeArchive(sidebar);
    });
  }
  document.querySelectorAll('[data-archive-trigger]').forEach((trigger) => {
    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      const sidebar = trigger.closest('.product-sidebar');
      const wasOpen = sidebar.classList.contains('archive-open');
      closeArchives(true);
      if (wasOpen) return;
      lastArchiveTrigger = trigger;
      sidebar.classList.add('archive-open');
      sidebar.querySelector('.sidebar-recents').setAttribute('aria-hidden', 'false');
      trigger.setAttribute('aria-expanded', 'true');
      setArchiveTab(sidebar, trigger.dataset.archiveTabTarget || 'recent');
    });
  });
  document.querySelectorAll('[data-archive-tab]').forEach((button) => {
    button.addEventListener('click', () => setArchiveTab(button.closest('.product-sidebar'), button.dataset.archiveTab));
  });
  document.querySelectorAll('.archive-search input').forEach((input) => {
    input.addEventListener('input', () => filterArchive(input.closest('.product-sidebar')));
  });
  document.querySelectorAll('.archive-pin').forEach((button) => {
    button.addEventListener('click', () => {
      const sidebar = button.closest('.product-sidebar');
      const pinned = sidebar.classList.toggle('archive-pinned');
      button.setAttribute('aria-pressed', String(pinned));
    });
  });
  document.querySelectorAll('.archive-close').forEach((button) => {
    button.addEventListener('click', () => {
      closeArchive(button.closest('.product-sidebar'));
      lastArchiveTrigger?.focus();
    });
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.product-sidebar')) closeArchives(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openSidebar = document.querySelector('.product-sidebar.archive-open');
    if (!openSidebar) return;
    const returnTarget = openSidebar.contains(lastArchiveTrigger)
      ? lastArchiveTrigger
      : openSidebar.querySelector('[data-archive-trigger]');
    closeArchives(true);
    returnTarget?.focus();
  });

  // Result selection stays synchronized between the focus stage, filmstrip and grid.
  const resultsScreen = document.querySelector('#results');
  const resultOptions = [...document.querySelectorAll('[data-result-option]')];
  function selectResult(option) {
    const number = option.dataset.result;
    resultOptions.forEach((item) => {
      const selected = item.dataset.result === number;
      item.classList.toggle('selected', selected);
      item.setAttribute('aria-pressed', String(selected));
      const label = item.querySelector('.result-selected');
      if (label) label.innerHTML = `<svg><use href="#i-check"/></svg>${selected ? '当前心动' : '选这张'}`;
    });
    const gridOption = document.querySelector(`.result-card[data-result="${number}"]`);
    const style = gridOption.querySelector('.result-card-caption small').textContent;
    document.querySelector('#focus-image').src = option.dataset.image;
    document.querySelector('#focus-image').alt = `当前选中，${option.dataset.title}`;
    document.querySelector('#focus-number').textContent = number;
    document.querySelector('#focus-title').textContent = option.dataset.title;
    document.querySelector('#focus-style').textContent = style;
    document.querySelector('#selected-result-thumb').src = option.dataset.image;
    document.querySelector('#selected-result-number').textContent = number;
    document.querySelector('#selected-result-title').textContent = option.dataset.title;
  }
  resultOptions.forEach((option) => option.addEventListener('click', () => selectResult(option)));
  document.querySelectorAll('[data-results-layout]').forEach((button) => {
    button.addEventListener('click', () => {
      const grid = button.dataset.resultsLayout === 'grid';
      resultsScreen.classList.toggle('results-layout-grid', grid);
      document.querySelectorAll('[data-results-layout]').forEach((item) => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', String(active));
      });
    });
  });
  document.querySelector('.focus-filmstrip').addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const current = Number(document.querySelector('#focus-number').textContent);
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const next = ((current - 1 + delta + 4) % 4) + 1;
    const option = document.querySelector(`.focus-filmstrip [data-result="0${next}"]`);
    selectResult(option);
    option.focus();
  });

  const compareRange = document.querySelector('#compare-range');
  compareRange.addEventListener('input', () => {
    compareRange.closest('.compare-frame').style.setProperty('--compare', `${compareRange.value}%`);
  });
  const versionButtons = [...document.querySelectorAll('[data-version]')];
  function selectVersion(button) {
    const version = button.dataset.version;
    const latest = version === '03';
    versionButtons.forEach((item) => {
      const selected = item === button;
      item.classList.toggle('active', selected);
      item.setAttribute('aria-pressed', String(selected));
      const itemVersion = item.dataset.version;
      const suffix = itemVersion === '03' ? ' · 当前' : selected ? ' · 预览' : '';
      item.querySelector('small').textContent = `版本 ${itemVersion}${suffix}`;
    });
    document.querySelector('#edit-version-label').textContent = `版本 ${version}`;
    document.querySelector('#compare-current-label').textContent = latest ? '当前版本' : `版本 ${version}`;
    document.querySelector('#version-description').textContent = `“${button.dataset.description}”`;
    document.querySelector('.compare-after img').style.filter = button.dataset.filter;
    document.querySelector('#generate-version-label').textContent = latest ? '生成新版本' : `基于版本 ${version} 继续`;
    document.querySelector('#version-note').textContent = latest
      ? '将保存为版本 04，当前版本不会被覆盖'
      : `将从版本 ${version} 创建新版本，最新版本 03 仍保留`;
    document.querySelector('#restore-version').hidden = latest;
  }
  versionButtons.forEach((button) => button.addEventListener('click', () => selectVersion(button)));
  document.querySelectorAll('[data-edit-prompt]').forEach((button) => {
    button.addEventListener('click', () => {
      const textarea = document.querySelector('#edit-prompt');
      textarea.value = button.dataset.editPrompt;
      textarea.focus();
    });
  });

  // Works filtering and search operate only on the six local demo cards.
  let activeFilter = 'all';
  const search = document.querySelector('#works-search');
  function filterWorks() {
    const query = search.value.trim().toLowerCase();
    let visible = 0;
    document.querySelectorAll('.work-card').forEach((card) => {
      const filterMatch = activeFilter === 'all' || card.dataset[activeFilter] === 'true';
      const searchMatch = !query || card.dataset.title.toLowerCase().includes(query);
      card.hidden = !(filterMatch && searchMatch);
      if (!card.hidden) visible += 1;
    });
    document.querySelector('.works-empty').hidden = visible > 0;
  }
  document.querySelectorAll('[data-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      activeFilter = button.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach((item) => item.classList.toggle('active', item === button));
      filterWorks();
    });
  });
  search.addEventListener('input', filterWorks);
  document.querySelectorAll('.work-heart').forEach((button) => {
    button.addEventListener('click', () => {
      const active = button.classList.toggle('active');
      button.closest('.work-card').dataset.favorite = String(active);
      button.setAttribute('aria-label', active ? '已收藏' : '收藏');
    });
  });

  // Credit ledger filters and account preference toggles are local demo interactions.
  document.querySelectorAll('[data-credit-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      const filter = button.dataset.creditFilter;
      let visible = 0;
      document.querySelectorAll('[data-credit-filter]').forEach((item) => item.classList.toggle('active', item === button));
      document.querySelectorAll('[data-credit-entry]').forEach((entry) => {
        entry.hidden = filter !== 'all' && entry.dataset.creditType !== filter;
        if (!entry.hidden) visible += 1;
      });
      document.querySelector('.ledger-empty').hidden = visible > 0;
    });
  });
  document.querySelectorAll('[data-setting-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const enabled = button.classList.toggle('on');
      button.setAttribute('aria-checked', String(enabled));
    });
  });

  const deleteDialog = document.querySelector('#delete-account-dialog');
  const deleteTrigger = document.querySelector('#delete-account-trigger');
  const deleteCheckbox = document.querySelector('#delete-confirm-checkbox');
  const deleteConfirm = document.querySelector('#delete-account-confirm');
  function closeDeleteDialog(returnFocus = true) {
    deleteDialog.hidden = true;
    document.body.style.overflow = '';
    deleteCheckbox.checked = false;
    deleteConfirm.disabled = true;
    if (returnFocus) deleteTrigger.focus();
  }
  deleteTrigger.addEventListener('click', () => {
    deleteDialog.hidden = false;
    document.body.style.overflow = 'hidden';
    document.querySelector('#delete-account-cancel').focus();
  });
  document.querySelector('#delete-account-cancel').addEventListener('click', () => closeDeleteDialog());
  deleteCheckbox.addEventListener('change', () => { deleteConfirm.disabled = !deleteCheckbox.checked; });
  deleteConfirm.addEventListener('click', () => closeDeleteDialog(false));
  deleteDialog.addEventListener('click', (event) => {
    if (event.target === deleteDialog) closeDeleteDialog();
  });
  document.addEventListener('keydown', (event) => {
    if (deleteDialog.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); closeDeleteDialog(); return; }
    if (event.key !== 'Tab') return;
    const focusable = [...deleteDialog.querySelectorAll('button:not(:disabled), input')];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });

  // Switch between login, registration, recovery and reset layouts without validating credentials.
  const confirmPasswordField = document.querySelector('#confirm-password-field');
  const confirmPassword = confirmPasswordField.querySelector('input');
  const authTerms = document.querySelector('#auth-terms');
  const authOptions = document.querySelector('.auth-options');
  const emailField = document.querySelector('#email-field');
  const passwordField = document.querySelector('#password-field');
  const emailInput = document.querySelector('[name="email"]');
  const passwordInput = document.querySelector('[name="password"]');
  const authCopy = {
    login: ['继续做未完成的梦', '使用邮箱登录，回到你的灵感画廊。', '登录，继续做梦'],
    register: ['收藏你的第一场梦', '只需邮箱和密码，注册即赠 100 枚梦境碎片。', '注册，开始第一场白日梦'],
    forgot: ['找回你的白日梦', '输入注册邮箱。如果账号存在，我们会发送重置链接，不会透露账号是否存在。', '发送重置邮件'],
    reset: ['设置一个新密码', '使用至少 8 位字符。保存后，其他登录会话将失效。', '保存新密码']
  };
  function setAuthMode(mode) {
    const selected = authCopy[mode] ? mode : 'login';
    const login = selected === 'login';
    const register = selected === 'register';
    const forgot = selected === 'forgot';
    const reset = selected === 'reset';
    document.querySelector('.auth-tabs').hidden = forgot || reset;
    document.querySelectorAll('.auth-tabs [data-auth-mode]').forEach((item) => {
      const active = item.dataset.authMode === selected;
      item.classList.toggle('active', active);
      item.setAttribute('aria-selected', String(active));
    });
    emailField.hidden = reset;
    passwordField.hidden = forgot;
    confirmPasswordField.hidden = !(register || reset);
    authOptions.hidden = !login;
    authTerms.hidden = !register;
    document.querySelector('#auth-bonus').hidden = forgot || reset;
    document.querySelector('.auth-reset-demo').hidden = !forgot;
    document.querySelector('.auth-back-login').hidden = !(forgot || reset);
    emailInput.required = !reset;
    passwordInput.required = !forgot;
    confirmPassword.required = register || reset;
    authTerms.querySelector('input').required = register;
    passwordInput.autocomplete = login ? 'current-password' : 'new-password';
    passwordInput.placeholder = reset ? '设置至少 8 位新密码' : '至少 8 位字符';
    const [title, subtitle, submit] = authCopy[selected];
    document.querySelector('#auth-title').textContent = title;
    document.querySelector('#auth-subtitle').textContent = subtitle;
    document.querySelector('#auth-submit-text').textContent = submit;
  }
  document.querySelectorAll('[data-auth-mode]').forEach((button) => {
    button.addEventListener('click', () => setAuthMode(button.dataset.authMode));
  });
  setAuthMode(params.get('auth') || 'login');
  document.querySelector('.password-toggle').addEventListener('click', (event) => {
    const input = document.querySelector('[name="password"]');
    const visible = input.type === 'text';
    input.type = visible ? 'password' : 'text';
    event.currentTarget.setAttribute('aria-label', visible ? '显示密码' : '隐藏密码');
  });

  const toast = document.querySelector('.product-toast');
  let toastTimer;
  function showToast() {
    clearTimeout(toastTimer);
    toast.classList.add('show');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3400);
  }
  document.querySelectorAll('.prototype-action').forEach((button) => button.addEventListener('click', showToast));
  document.querySelector('#auth-form').addEventListener('submit', (event) => {
    event.preventDefault();
    showToast();
  });
  document.querySelector('.product-toast > button').addEventListener('click', () => {
    clearTimeout(toastTimer);
    toast.classList.remove('show');
  });
  document.body.dataset.prototypeReady = 'true';
})();
