const root = document.querySelector('#app');
const toastNode = document.querySelector('#toast');
const dialog = document.querySelector('#confirm-dialog');
const styles = ['晨光胶片', '柔光油画', '轻轻超现实', '自由创作'];
const pages = ['create', 'generation', 'results', 'edit', 'works', 'credits', 'account', 'login'];
const providerKinds = ['openai', 'azure-openai', 'stability', 'replicate', 'custom'];
const statusLabels = { queued: '等待处理', running: '正在生成', succeeded: '已完成', failed: '生成失败', blocked: '等待接入' };
const errorLabels = {
  PROVIDER_NOT_CONFIGURED: ['还没有连接生图服务', '项目、提示词和任务已保存。添加并启用一个云端 API 配置后，才能继续真实生成。'],
  ADAPTER_NOT_IMPLEMENTED: ['服务商已选择，适配器尚未接入', '配置已经安全保存，当前版本不会假装调用成功。请选择已预配置的 cphone 或火山方舟模型。'],
  PROVIDER_KEY_MISSING: ['云端配置还缺少密钥', '网关和模型已经保存。请让管理员提供对应的环境变量密钥并重启应用，然后重新提交任务。'],
  PROVIDER_REQUEST_FAILED: ['云端服务暂时没有完成请求', '任务与提示词已保留。请稍后重新提交，或切换另一个已就绪的服务商。'],
  INVALID_PROVIDER_RESPONSE: ['云端返回了无法识别的结果', '没有把无效响应当作图片保存。请重新提交，或换一个模型配置。'],
  IMAGE_DOWNLOAD_FAILED: ['图片已经生成，但保存结果时失败', '本次不会显示虚假成功。请重新提交任务；云端是否计费以服务商账单为准。'],
  GENERATION_ABORTED: ['生成任务已停止', '应用关闭或连接中断。草稿与任务记录仍保留，可以重新提交。'],
  INSUFFICIENT_CREDITS: ['积分不足', '积分规则尚未配置，请查看积分记录。']
};

const state = {
  user: null,
  projects: [],
  tasks: [],
  providers: [],
  credits: { balance: 0, entries: [], meteringEnabled: false },
  currentProjectId: null,
  projectDetail: null,
  expandedTaskId: null,
  workFilter: 'all',
  authMode: 'login',
  authSent: false,
  providerEditing: null,
  bootError: null,
  ready: false,
  draft: readDraft()
};

function clearWorkspace() {
  state.projects = [];
  state.tasks = [];
  state.providers = [];
  state.credits = { balance: 0, entries: [], meteringEnabled: false };
  state.currentProjectId = null;
  state.projectDetail = null;
  state.expandedTaskId = null;
  state.providerEditing = null;
}

function readDraft() {
  try {
    const saved = JSON.parse(localStorage.getItem('muse.creation.draft') || '{}');
    return {
      prompt: typeof saved.prompt === 'string' ? saved.prompt : '',
      style: styles.includes(saved.style) ? saved.style : '晨光胶片',
      idempotencyKey: typeof saved.idempotencyKey === 'string' ? saved.idempotencyKey : createIdempotencyKey(),
      projectId: typeof saved.projectId === 'string' ? saved.projectId : null,
      projectOwner: typeof saved.projectOwner === 'string' ? saved.projectOwner : null
    };
  } catch {
    return { prompt: '', style: '晨光胶片', idempotencyKey: createIdempotencyKey(), projectId: null, projectOwner: null };
  }
}
function createIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  if (globalThis.crypto?.getRandomValues) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `muse-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
function saveDraft() {
  try {
    localStorage.setItem('muse.creation.draft', JSON.stringify(state.draft));
    return true;
  } catch {
    return false;
  }
}
function h(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
}
function safeImageUrl(value) {
  try {
    const url = new URL(value, location.origin);
    if (url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === location.origin)) return url.href;
  } catch { /* an invalid asset is not rendered */ }
  return '';
}
function currentPage() {
  const page = location.hash.replace(/^#/, '').split('?')[0] || 'create';
  return pages.includes(page) ? page : 'create';
}
function currentProject() {
  return state.projects.find(project => project.id === state.currentProjectId) || state.projects[0] || null;
}
function projectById(id) {
  return state.projects.find(project => project.id === id);
}
function providerById(id) {
  return state.providers.find(provider => provider.id === id);
}
function activeProvider() {
  return state.providers.find(provider => provider.isActive) || null;
}
function providerReady(provider) {
  return Boolean(provider?.adapter && provider?.keyReady);
}
function chatProvider() {
  return state.providers.find(provider => provider.adapter === 'cphone' && provider.keyReady && provider.isActive)
    || state.providers.find(provider => provider.adapter === 'cphone' && provider.keyReady)
    || null;
}
function toast(message, error = false) {
  clearTimeout(toast.timer);
  toastNode.textContent = message;
  toastNode.classList.toggle('error', error);
  toastNode.hidden = false;
  toast.timer = setTimeout(() => { toastNode.hidden = true; }, 4300);
}
async function confirmAction(title, message) {
  document.querySelector('#confirm-title').textContent = title;
  document.querySelector('#confirm-message').textContent = message;
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
  });
}
async function api(path, options = {}) {
  const method = options.method || 'GET';
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  if (method !== 'GET' && method !== 'HEAD') headers['X-MUSE-Request'] = '1';
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  let data = {};
  try { data = await response.json(); } catch { /* handled by generic error below */ }
  if (!response.ok) {
    const error = new Error(data.error?.message || `请求失败（${response.status}）`);
    error.code = data.error?.code || 'REQUEST_FAILED';
    error.status = response.status;
    if (response.status === 401 && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register')) {
      state.user = null;
      clearWorkspace();
    }
    throw error;
  }
  return data;
}
function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}
function setBusy(form, busy) {
  form?.querySelectorAll('button, input, textarea, select').forEach(control => { control.disabled = busy; });
}
function handleError(error) {
  if (error.status === 401 && state.ready) {
    state.authMode = 'login';
    location.hash = 'login';
    render();
  }
  const localized = {
    EMAIL_EXISTS: '这个邮箱已经注册，可以直接登录或找回密码。',
    INVALID_CREDENTIALS: '邮箱或密码不正确，请再试一次。',
    INVALID_CURRENT_PASSWORD: '当前密码不正确，密码没有修改。',
    INVALID_RESET_TOKEN: '重置链接无效或已过期，请重新申请。',
    ACCOUNT_CONFIRMATION_FAILED: '邮箱或密码不匹配，账号没有删除。',
    AUTH_REQUIRED: '登录状态已失效，请重新登录。',
    CSRF_REJECTED: '请求安全校验未通过，请刷新页面后重试。',
    ORIGIN_REJECTED: '请求来源未通过安全校验。',
    JSON_BODY_TOO_LARGE: '提交内容过大，请精简后重试。'
  };
  toast(localized[error.code] || error.message || '操作没有完成，请稍后重试。', true);
}

function topbar(page) {
  const initial = (state.user?.name || state.user?.email || 'M').trim().charAt(0).toUpperCase();
  return `<header class="topbar">
    <a class="brand" href="#create" aria-label="MUSE 创作首页"><span>✦</span><strong>MUSE</strong><small>DAYDREAM ATELIER</small></a>
    <nav class="topbar-nav" aria-label="产品导航">
      <a href="#create" class="${page === 'create' ? 'active' : ''}">做个白日梦</a>
      <a href="#works" class="${page === 'works' ? 'active' : ''}">我的作品</a>
      <a href="#generation" class="${page === 'generation' ? 'active' : ''}">创作任务</a>
    </nav>
    <div class="account-links">
      <a class="credit-pill" href="#credits" title="查看积分流水"><i>✦</i>${h(state.credits.balance)} 积分</a>
      <div class="user-menu"><span class="user-email">${h(state.user?.email)}</span><a class="avatar" href="#account" aria-label="账号与云端 API 设置">${h(initial)}</a></div>
    </div>
  </header>`;
}
function rail(page) {
  const link = (route, icon, label) => `<a class="rail-link ${page === route ? 'active' : ''}" href="#${route}"><span class="rail-icon">${icon}</span><span>${label}</span></a>`;
  return `<aside class="dream-rail" aria-label="创作工作区导航">
    <a class="rail-new" href="#create"><span class="rail-icon">＋</span><span>新建</span></a>
    ${link('generation', '✦', '任务')}
    ${link('works', '▦', '作品')}
    <div class="rail-divider"></div>
    ${link('credits', '◇', '积分')}
    ${link('account', '⚙', '设置')}
  </aside>`;
}
function shell(content, page, className = '') {
  if (page === 'create') return `${topbar(page)}<main class="create-page ${className}" id="main-content">${content}</main>`;
  return `${topbar(page)}<div class="app-layout">${rail(page)}<main class="workspace ${className}" id="main-content">${content}</main></div>`;
}
function pageHeading(kicker, title, description, action = '') {
  return `<div class="page-heading"><div><span class="product-kicker">${h(kicker)}</span><h1>${h(title)}</h1><p>${h(description)}</p></div>${action}</div>`;
}
function emptyState(icon, title, description, action = '') {
  return `<div class="empty-state"><span class="empty-icon">${icon}</span><h2>${h(title)}</h2><p>${h(description)}</p>${action}</div>`;
}

function providerConnectionCopy(provider) {
  if (!provider) return '尚未连接生图服务。你可以先保存创作项目；需要出图时，请先到 <a href="#account">云端 API 设置</a> 添加并启用配置。';
  const selected = `当前选择：<strong>${h(provider.name)}</strong> · ${h(provider.model)}。`;
  if (providerReady(provider)) return `${selected}适配器与密钥已就绪，将真实生成 1 张图片；云端费用按密钥所属账户计算。`;
  if (provider.adapter && !provider.keyReady) return `${selected}网关已适配，正在等待 <strong>${h(provider.envKeyName || 'API Key')}</strong>。现在提交只会保存任务，不会请求云端。`;
  return `${selected}这个配置尚未有可用适配器。请选择预配置的 cphone 或火山方舟模型。`;
}
function renderCreate() {
  const provider = activeProvider();
  const content = `<section class="create-layout">
    <div class="create-copy">
      <span class="eyebrow">A LITTLE DREAM IN DAYLIGHT</span>
      <h1>白日，<br>也适合<em>做梦。</em></h1>
      <p class="create-lead">不必学习复杂参数。把一个念头、一种颜色，<br>或一个模糊的画面告诉我。</p>
      <form class="composer" id="composer-form">
        <label for="creation-prompt">今天，想做一个怎样的梦？</label>
        <textarea class="prompt-input" id="creation-prompt" name="prompt" required maxlength="4000" placeholder="比如：一间藏在森林里的玻璃小屋，清晨薄雾，阳光穿过树叶……">${h(state.draft.prompt)}</textarea>
        <div class="style-chips" role="group" aria-label="画面风格">${styles.map(style => `<button type="button" class="style-chip ${state.draft.style === style ? 'selected' : ''}" data-style="${h(style)}" aria-pressed="${state.draft.style === style}">${h(style)}</button>`).join('')}</div>
        <div class="composer-footer">
          <span class="draft-state" id="draft-state">✓ 草稿保存在此浏览器，登录前后都会保留</span>
          <button class="button" type="submit">${providerReady(provider) ? '生成 1 张图片' : '保存项目并创建任务'}<span aria-hidden="true">→</span></button>
        </div>
      </form>
      <div class="connection-note"><span>☁</span><div>${providerConnectionCopy(provider)}</div></div>
    </div>
    <div class="dream-art" aria-label="日光梦境装饰插画">
      <span class="art-orbit"></span>
      <div class="art-arch"><div class="art-landscape"></div><div class="art-caption"><small>DREAM NO. 001 · YOUR NEXT IDEA</small><strong>雾起时，灵感有了回声</strong></div></div>
      <div class="art-polaroid"><div class="art-abstract"></div><span>另一个晴朗的梦</span></div>
      <div class="art-note"><small>YOUR DAYDREAM ARCHIVE</small><strong>把一瞬的心动，<br>留在日光里。</strong></div>
      <span class="art-sticker">day<br>dream</span>
    </div>
  </section><nav class="mobile-home-nav" aria-label="创作快捷导航"><a href="#works">▦ 我的作品</a><a href="#generation">✦ 创作任务</a><a href="#credits">◇ 积分记录</a><a href="#account">⚙ 设置</a></nav>`;
  return shell(content, 'create');
}

function renderWorks() {
  const query = state.workQuery || '';
  let projects = state.projects;
  if (state.workFilter === 'favorite') projects = projects.filter(project => project.favorite);
  const action = '<a class="button" href="#create">＋ 新建白日梦</a>';
  const cards = projects.map((project, index) => `<article class="work-card card" data-work-card data-search="${h(`${project.title} ${project.prompt}`.toLowerCase())}">
    <button class="work-cover" type="button" data-project="${h(project.id)}" data-target="edit" aria-label="打开项目 ${h(project.title)}"><span class="work-cover-art"></span><span class="work-index">DREAM ${String(index + 1).padStart(3, '0')}</span></button>
    <div class="work-body"><div class="work-title-row"><h2>${h(project.title)}</h2><button class="icon-button" type="button" data-favorite="${h(project.id)}" aria-label="${project.favorite ? '取消收藏' : '收藏'} ${h(project.title)}" aria-pressed="${Boolean(project.favorite)}">${project.favorite ? '♥' : '♡'}</button></div>
    <p class="work-prompt">${h(project.prompt)}</p><footer class="work-meta"><span>${formatDate(project.updatedAt)} · ${Number(project.taskCount || 0)} 个任务</span><span>${h(project.style || '自由创作')}</span></footer></div>
  </article>`).join('');
  const content = `${pageHeading('YOUR DAYDREAM ARCHIVE', '把喜欢的梦，留在日光里。', '每一个项目都保存着最初的想法，和后来每一次尝试。', action)}
    <div class="works-toolbar"><div class="segmented" role="group" aria-label="作品筛选"><button class="${state.workFilter === 'all' ? 'active' : ''}" data-work-filter="all">全部 ${state.projects.length}</button><button class="${state.workFilter === 'favorite' ? 'active' : ''}" data-work-filter="favorite">我的珍藏 ${state.projects.filter(p => p.favorite).length}</button></div><label class="search-box"><input class="input" id="works-search" type="search" value="${h(query)}" placeholder="找一个梦……" aria-label="搜索作品"></label></div>
    ${projects.length ? `<div class="works-grid" id="works-grid">${cards}</div><div id="works-search-empty" hidden>${emptyState('☁', '没有找到这个梦', '换一个关键词试试。')}</div>` : emptyState('✦', state.workFilter === 'favorite' ? '还没有收藏作品' : '第一场白日梦，从这里开始', state.workFilter === 'favorite' ? '在作品卡片上点击爱心，就能把它放进珍藏。' : '用一句自然语言保存项目，连接云端服务后再生成真正的图片。', '<a class="button" href="#create">描述一个想法 →</a>')}`;
  return shell(content, 'works', 'works-page');
}

function taskError(task) {
  const copy = errorLabels[task.errorCode] || ['任务暂未生成图片', task.errorMessage || '请查看任务信息，或稍后重试。'];
  const settingsLink = ['PROVIDER_NOT_CONFIGURED', 'PROVIDER_KEY_MISSING'].includes(task.errorCode) ? '<a href="#account">查看云端配置 →</a>' : '';
  return `<div class="notice"><span>☁</span><div><strong>${h(copy[0])}</strong><p>${h(copy[1])}</p>${task.errorMessage ? `<small class="form-note">${h(task.errorMessage)}</small>` : ''}${settingsLink}</div></div>`;
}
function generationNotice() {
  const provider = activeProvider();
  if (providerReady(provider)) return `<strong>真实云端生图已接入</strong><p>当前使用 ${h(provider.name)} · ${h(provider.model)}。任务会自动刷新，图片保存成功后可在结果页查看。</p>`;
  if (provider?.adapter) return `<strong>模型已选择，正在等待密钥</strong><p>对应环境变量：${h(provider.envKeyName || 'API Key')}。任务会真实记录，但缺少密钥时不会请求云端。</p>`;
  return '<strong>只呈现真实状态，不显示虚假百分比</strong><p>尚未选择可运行的云端模型。可以先保存任务，再到设置中选择已适配的 cphone 或火山方舟配置。</p>';
}
function renderGeneration() {
  const action = '<div class="settings-actions"><button class="button secondary" data-refresh-tasks>刷新状态</button><a class="button" href="#create">＋ 新建任务</a></div>';
  const list = state.tasks.map(task => {
    const project = projectById(task.projectId);
    const expanded = state.expandedTaskId === task.id;
    const provider = providerById(task.providerId);
    return `<article class="task-card card"><div class="task-summary" data-task-toggle="${h(task.id)}" role="button" tabindex="0" aria-expanded="${expanded}"><span class="status-badge ${h(task.status)}">${h(statusLabels[task.status] || task.status)}</span><div><h2>${h(project?.title || task.projectTitle || '创作任务')}</h2><p>${h(task.prompt)}</p></div><span class="text-button">${expanded ? '收起 ↑' : '详情 ↓'}</span></div>
      ${expanded ? `<div class="task-detail">${task.status === 'blocked' || task.status === 'failed' ? taskError(task) : ''}<div class="task-detail-grid"><p class="task-prompt">${h(task.prompt)}</p><dl class="task-meta"><dt>任务编号</dt><dd>${h(task.id)}</dd><dt>所属项目</dt><dd>${h(project?.title || '—')}</dd><dt>画面风格</dt><dd>${h(task.style || project?.style || '自由创作')}</dd><dt>云端配置</dt><dd>${h(provider?.name || '未选择')}</dd><dt>创建时间</dt><dd>${formatDate(task.createdAt)}</dd><dt>图片结果</dt><dd>${task.status === 'succeeded' ? '已保存，点击查看' : '尚未产生'}</dd></dl></div><div class="task-actions">${project ? `<button class="button secondary" data-project="${h(project.id)}" data-target="results">查看项目结果</button>` : ''}${task.status === 'blocked' || task.status === 'failed' ? `<button class="button secondary" data-retry="${h(task.id)}">重新提交</button>` : ''}</div></div>` : ''}
    </article>`;
  }).join('');
  const content = `${pageHeading('EVERY DREAM, ACCOUNTED FOR', '每一场梦，都有迹可循。', '任务来自服务端。离开或刷新页面，都不会重复提交。', action)}
    <div class="notice"><span>✦</span><div>${generationNotice()}</div></div>
    ${state.tasks.length ? `<div class="task-list">${list}</div>` : emptyState('✧', '还没有创作任务', '从一句自然语言开始，创建你的第一个项目与任务。', '<a class="button" href="#create">开始创作 →</a>')}`;
  return shell(content, 'generation');
}

function projectPicker(project) {
  return `<label class="field project-picker"><span>选择项目</span><select class="select" id="project-picker">${state.projects.map(item => `<option value="${h(item.id)}" ${item.id === project?.id ? 'selected' : ''}>${h(item.title)}</option>`).join('')}</select></label>`;
}
function renderResults() {
  const project = currentProject();
  if (!project) return shell(`${pageHeading('A DREAM, FOUR POSSIBILITIES', '选一个，继续做梦。', '这里只展示云端真正返回并保存的图片。')}${emptyState('▦', '还没有可展示的结果', '先创建一个项目。完成真实生成后，结果会自动出现在这里。', '<a class="button" href="#create">开始创作 →</a>')}`, 'results');
  const assets = state.projectDetail?.project?.id === project.id ? (state.projectDetail.assets || []) : [];
  const content = `${pageHeading('A DREAM, FOUR POSSIBILITIES', '选一个，继续做梦。', '这里只展示云端真正返回并保存的图片。')}${projectPicker(project)}
    ${assets.length ? `<div class="results-grid">${assets.map((asset, index) => `<figure class="card"><img class="result-image" src="${h(safeImageUrl(asset.url))}" alt="生成结果 ${index + 1}"><figcaption class="work-body">${h(asset.id)}</figcaption></figure>`).join('')}</div>` : emptyState('☁', '这场梦还没有图片', `项目“${project.title}”和 ${Number(project.taskCount || 0)} 个任务已经保存，但云端尚未返回图片。示例素材不会被当作用户作品。`, '<a class="button" href="#generation">查看任务状态</a>')}`;
  return shell(content, 'results');
}
function renderEdit() {
  const project = currentProject();
  if (!project) return shell(`${pageHeading('REFINE THE FEELING', '让这场梦，更接近你。', '选择项目，再用自然语言提出下一次修改。')}${emptyState('✦', '先保存一个想法', '创建项目后，就能在这里继续描述修改。', '<a class="button" href="#create">新建项目 →</a>')}`, 'edit');
  const tasks = state.tasks.filter(task => task.projectId === project.id);
  const content = `${pageHeading('REFINE THE FEELING', '让这场梦，更接近你。', '每次修改都作为新任务保留，不覆盖最初的提示词。')}${projectPicker(project)}
    <div class="edit-grid"><section class="settings-card card"><div class="card-heading"><div><h2>${h(project.title)}</h2><p>最初的想法 · ${formatDate(project.createdAt)}</p></div><button class="icon-button" data-favorite="${h(project.id)}" aria-label="${project.favorite ? '取消收藏项目' : '收藏项目'}" aria-pressed="${Boolean(project.favorite)}">${project.favorite ? '♥' : '♡'}</button></div><p class="task-prompt">${h(project.prompt)}</p><div class="settings-actions"><button class="button secondary" data-project="${h(project.id)}" data-target="results">查看项目结果</button><a class="button ghost" href="#generation">全部任务</a></div><hr class="section-divider"><h3>创作记录</h3><div class="history-list">${tasks.length ? tasks.map(task => `<article class="history-item"><span class="status-badge ${h(task.status)}">${h(statusLabels[task.status] || task.status)}</span><p>${h(task.prompt)}</p><small>${formatDate(task.createdAt)} · ${h(task.style || project.style || '自由创作')}</small></article>`).join('') : '<p class="form-note">还没有后续任务。</p>'}</div></section>
    <aside class="settings-card card"><span class="product-kicker">DREAM CONVERSATION</span><h2>继续说说你的想法</h2><p>不需要专业词语，像描述一个感觉。</p><form id="edit-task-form"><input type="hidden" name="projectId" value="${h(project.id)}"><label class="field"><span>还想调整什么？</span><textarea class="textarea" name="prompt" required maxlength="4000" placeholder="比如：让阳光更暖一些，雾气再薄一点。"></textarea></label><div class="style-chips">${['再明亮一点', '画面更干净', '试试黄昏'].map(text => `<button type="button" class="style-chip" data-edit-suggestion="${h(text)}">${h(text)}</button>`).join('')}</div><button class="button wide" type="submit">保存为新任务 →</button><p class="form-note">${providerReady(activeProvider()) ? '将提交新的文生图任务；基于原图参考的图像编辑尚未接入。' : '当前只保存修改任务；云端适配器与密钥就绪后才会生成图片。'}</p></form></aside></div>`;
  return shell(content, 'edit');
}

function renderCredits() {
  const entries = state.credits.entries || [];
  const content = `${pageHeading('EVERY CREDIT, CLEARLY EXPLAINED', '积分，来去都清楚。', '通用流水能力已经就绪，费率与赠送规则暂未配置。')}
    <div class="credit-overview"><section class="balance-card card"><span>当前可用积分</span><strong>${h(state.credits.balance)} <small>积分</small></strong><p>积分计量当前${state.credits.meteringEnabled ? '已启用' : '未启用'}，不会阻止本地功能联调。</p><i>✦</i></section><section class="balance-card card"><span>规则状态</span><h2>暂不定价，不猜测。</h2><p>注册赠送、单张成本、冻结和退款规则都留待后续配置；充值与支付入口保持隐藏。</p></section></div>
    <section class="ledger-card card"><div class="card-heading"><div><h2>积分流水</h2><p>获得、消费与退回将在这里形成可核对的记录。</p></div></div>${entries.length ? entries.map(entry => `<article class="ledger-row"><div><strong>${h(entry.description || entry.reason || '积分变动')}</strong><p>${h(entry.taskId || entry.projectId || '账户流水')}</p><small>${formatDate(entry.createdAt)}</small></div><b class="ledger-amount ${Number(entry.amount) > 0 ? 'positive' : ''}">${Number(entry.amount) > 0 ? '+' : ''}${h(entry.amount)}</b></article>`).join('') : emptyState('◇', '暂时没有积分流水', '规则确定后，这里会展示真实账务记录；现在不会伪造注册赠送或消费数据。')}</section>`;
  return shell(content, 'credits');
}

function providerForm() {
  const provider = state.providerEditing === 'new' ? null : providerById(state.providerEditing);
  if (state.providerEditing === null) return '<button class="button secondary wide" type="button" data-provider-new>＋ 添加云端 API 配置</button>';
  const defaults = { name: '', kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: '' };
  const value = { ...defaults, ...(provider || {}) };
  return `<form id="provider-form" class="api-form"><input type="hidden" name="id" value="${h(provider?.id || '')}"><div class="card-heading"><div><h3>${provider ? '编辑服务商' : '添加服务商'}</h3><p>可以保存多个配置，再选择一个作为当前默认。</p></div><button type="button" class="button ghost small" data-provider-cancel>取消</button></div>
    <div class="form-row"><label class="field"><span>配置名称</span><input class="input" name="name" required maxlength="60" value="${h(value.name)}" placeholder="例如：我的 OpenAI"></label><label class="field"><span>服务商类型</span><select class="select" name="kind">${providerKinds.map(kind => `<option value="${kind}" ${value.kind === kind ? 'selected' : ''}>${kind}</option>`).join('')}</select></label></div>
    <label class="field"><span>Base URL</span><input class="input" name="baseUrl" type="url" required value="${h(value.baseUrl)}" placeholder="https://api.example.com/v1"><small>默认只允许 HTTPS；不要在浏览器源码中保存密钥。</small></label>
    <label class="field"><span>模型标识</span><input class="input" name="model" required maxlength="120" value="${h(value.model)}" placeholder="由你之后选择的服务商模型"></label>
    <label class="field"><span>API Key ${provider ? '（留空表示不修改）' : '（可选）'}</span><input class="input" name="apiKey" type="password" autocomplete="new-password" maxlength="1000" placeholder="${provider?.hasApiKey ? '已保存，输入新值可替换' : '只写入，不会在列表或接口中回显'}"></label>
    <label class="checkbox"><input type="checkbox" name="isActive" value="true" ${value.isActive || !state.providers.length ? 'checked' : ''}><span>设为当前默认服务商</span></label>
    <button class="button wide" type="submit">${provider ? '保存配置' : '添加配置'}</button>
    <p class="key-note">手动密钥使用 AES-256-GCM 加密存储；cphone 与火山方舟也支持服务端环境变量。保存配置本身不会发起测试请求或生成图片。</p>
  </form>`;
}
function providerKeyCopy(provider) {
  if (provider.keySource === 'encrypted' || provider.hasApiKey) return '🔒 已保存加密密钥';
  if (provider.keySource === 'environment' && provider.keyReady) return `✓ 已读取 ${provider.envKeyName}`;
  if (provider.envKeyName) return `等待 ${provider.envKeyName}`;
  return '未保存密钥';
}
function renderAccount() {
  const preferences = state.user.preferences || {};
  const active = activeProvider();
  const providers = state.providers.map(provider => `<article class="provider-card ${provider.isActive ? 'active' : ''}"><div class="provider-top"><div class="provider-symbol">${h(provider.name.charAt(0).toUpperCase())}</div><div><h3>${h(provider.name)}</h3><p>${h(provider.baseUrl)}</p></div>${provider.isActive ? '<span class="active-label">● 当前默认</span>' : ''}</div><div class="provider-meta"><span>${h(provider.kind)}</span><span>${h(provider.model)}</span><span>${provider.adapter ? `已适配 ${h(provider.adapter)}` : '未适配'}</span><span>${h(providerKeyCopy(provider))}</span></div><div class="provider-actions">${provider.isActive ? '' : `<button class="button small secondary" data-provider-activate="${h(provider.id)}">设为默认</button>`}<button class="button small secondary" data-provider-edit="${h(provider.id)}">编辑</button><button class="button small ghost" data-provider-delete="${h(provider.id)}">删除</button></div></article>`).join('');
  const content = `${pageHeading('YOUR SPACE, YOUR RULES', '把创作空间，调成喜欢的样子。', '账号偏好与云端连接都真实保存；API Key 永远不会回显。')}
    <div class="settings-layout"><div><section class="settings-card card"><div class="card-heading"><div><h2>账号与偏好</h2><p>${h(state.user.email)}</p></div></div><form id="preferences-form"><label class="field"><span>默认画面风格</span><select class="select" name="defaultStyle">${styles.map(style => `<option ${preferences.defaultStyle === style ? 'selected' : ''}>${h(style)}</option>`).join('')}</select></label><label class="checkbox"><input type="checkbox" name="notify" value="true" ${preferences.notify !== false ? 'checked' : ''}><span>任务完成后接收通知（邮件发送接入后生效）</span></label><label class="checkbox"><input type="checkbox" name="reducedMotion" value="true" ${preferences.reducedMotion ? 'checked' : ''}><span>减少界面动态效果</span></label><button class="button" type="submit">保存偏好</button></form><div class="settings-actions"><button class="button secondary" data-logout>退出当前账号</button><a class="button ghost" href="#credits">查看积分流水</a></div></section>
    <section class="settings-card card"><h2>修改密码</h2><p>成功后，其他设备的登录会话会失效。</p><form id="password-form"><label class="field"><span>当前密码</span><input class="input" type="password" name="currentPassword" required autocomplete="current-password"></label><label class="field"><span>新密码</span><input class="input" type="password" name="newPassword" minlength="10" maxlength="200" required autocomplete="new-password"><small>至少 10 位，建议混合单词与数字。</small></label><button class="button secondary" type="submit">更新密码</button></form></section></div>
    <section class="settings-card card" id="providers"><div class="card-heading"><div><span class="product-kicker">CLOUD CONNECTIONS</span><h2>云端 API 服务商</h2><p>不被某一家服务绑定，按需要添加、切换和管理。</p></div><span class="status-badge ${providerReady(active) ? 'succeeded' : 'blocked'}">${providerReady(active) ? '可生成' : active ? '等待密钥或适配' : '未配置'}</span></div><div class="provider-list">${providers || '<p class="form-note">还没有服务商配置。你可以先添加一个，也可以同时保存多个备用。</p>'}</div>${providerForm()}</section></div>
    <details class="settings-card card danger-zone"><summary>危险操作 · 删除账号</summary><p>删除后，项目、任务、服务商配置和积分流水都会永久删除。</p><form id="delete-account-form"><div class="form-row"><label class="field"><span>输入邮箱确认</span><input class="input" name="email" type="email" required autocomplete="off"></label><label class="field"><span>输入密码确认</span><input class="input" name="password" type="password" required autocomplete="current-password"></label></div><button class="button danger" type="submit">永久删除账号</button></form></details>`;
  return shell(content, 'account');
}

function renderLogin() {
  const mode = state.authMode;
  const copy = {
    login: ['欢迎回来。', '继续把那些一闪而过的念头，变成看得见的画面。'],
    register: ['给灵感，留一个位置。', '使用邮箱创建账号，项目和任务会保存到你的私人空间。'],
    forgot: ['找回进入梦境的钥匙。', '输入邮箱即可。无论账号是否存在，都会显示相同的安全提示。'],
    reset: ['设置一把新钥匙。', '重置成功后，旧登录会话会全部失效。']
  }[mode];
  const params = new URLSearchParams(location.search);
  const resetToken = params.get('reset') || '';
  let form = '';
  if (mode === 'forgot' && state.authSent) {
    form = `<div class="auth-success"><strong>如果该邮箱已注册，重置说明会被发送。</strong><p>请按邮件中的链接继续。出于安全考虑，这里不会确认账号是否存在。</p></div><p class="dev-mail-note">本地开发邮件保存在 <code>app/data/outbox/</code>；SMTP 尚未接入，因此不会真正发送到互联网。</p><button class="button secondary wide" data-auth-mode="login">返回邮箱登录</button>`;
  } else if (mode === 'forgot') {
    form = `<form id="auth-form"><label class="field"><span>邮箱</span><input class="input" type="email" name="email" required autocomplete="email" placeholder="you@example.com"></label><button class="button wide" type="submit">请求重置密码</button></form><p class="auth-switch"><button data-auth-mode="login">← 返回登录</button></p>`;
  } else if (mode === 'reset') {
    form = `<form id="auth-form"><label class="field"><span>重置令牌</span><input class="input" name="token" required value="${h(resetToken)}" autocomplete="off"><small>从开发邮件的链接中带入，或手动粘贴。</small></label><label class="field"><span>新密码</span><input class="input" type="password" name="password" minlength="10" maxlength="200" required autocomplete="new-password"></label><label class="field"><span>确认新密码</span><input class="input" type="password" name="confirmPassword" minlength="10" required autocomplete="new-password"></label><button class="button wide" type="submit">重置密码</button></form><p class="auth-switch"><button data-auth-mode="login">← 返回登录</button></p>`;
  } else {
    form = `<div class="segmented auth-tabs" role="group" aria-label="登录或注册"><button class="${mode === 'login' ? 'active' : ''}" data-auth-mode="login" aria-pressed="${mode === 'login'}">登录</button><button class="${mode === 'register' ? 'active' : ''}" data-auth-mode="register" aria-pressed="${mode === 'register'}">注册</button></div><form id="auth-form">
      ${mode === 'register' ? '<label class="field"><span>怎么称呼你（可选）</span><input class="input" name="name" maxlength="60" autocomplete="nickname" placeholder="你的名字"></label>' : ''}
      <label class="field"><span>邮箱</span><input class="input" type="email" name="email" required autocomplete="email" placeholder="you@example.com"></label>
      <label class="field"><span>密码</span><input class="input" type="password" name="password" ${mode === 'register' ? 'minlength="10"' : ''} maxlength="200" required autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" placeholder="${mode === 'register' ? '至少 10 位' : '输入你的密码'}"></label>
      ${mode === 'register' ? '<label class="field"><span>确认密码</span><input class="input" type="password" name="confirmPassword" minlength="10" required autocomplete="new-password"></label>' : ''}
      <label class="checkbox"><input type="checkbox" name="remember" value="true"><span>记住我 30 天</span></label>
      <button class="button wide" type="submit">${mode === 'register' ? '创建我的白日梦境' : '进入白日梦境'} →</button>
    </form>${mode === 'login' ? '<p class="auth-switch"><button data-auth-mode="forgot">忘记密码？</button></p>' : ''}`;
  }
  return `<main class="auth-page" id="main-content"><section class="auth-scene"><a class="brand" href="#login"><span>✦</span><strong>MUSE</strong><small>DAYDREAM ATELIER</small></a><h1>把一瞬的心动，<br>留在<em>日光里。</em></h1><p>不必成为专业生图玩家。<br>你只需要，从一句真心话开始。</p><div class="auth-privacy">🔒 所有项目默认仅自己可见 · 没有公开展示或支付入口</div></section><section class="auth-panel"><div class="auth-card"><span class="product-kicker">YOUR PRIVATE DAYDREAM ARCHIVE</span><h2>${h(copy[0])}</h2><p>${h(copy[1])}</p>${form}<p class="dev-mail-note">真实邮箱账号与 SQLite 持久化已启用。SMTP 邮件服务尚未接入。</p></div></section></main>`;
}

function render() {
  const page = currentPage();
  document.body.dataset.appReady = 'true';
  document.body.dataset.currentPage = page;
  document.body.classList.toggle('reduced-motion', Boolean(state.user?.preferences?.reducedMotion));
  if (state.bootError) {
    root.innerHTML = `<main class="boot-screen" id="main-content"><span class="brand-mark">☁</span><h1>暂时无法连接白日梦境</h1><p>账号状态没有被修改。请确认应用服务已启动，然后再试一次。</p><button class="button" data-retry-boot>重新连接</button></main>`;
    return;
  }
  if (!state.user || page === 'login') {
    root.innerHTML = renderLogin();
    document.title = 'MUSE · 邮箱登录与注册';
    return;
  }
  const renderers = { create: renderCreate, generation: renderGeneration, results: renderResults, edit: renderEdit, works: renderWorks, credits: renderCredits, account: renderAccount };
  root.innerHTML = (renderers[page] || renderCreate)();
  document.title = `MUSE · ${{ create: '白日梦境', generation: '创作任务', results: '生成结果', edit: '连续修改', works: '我的作品', credits: '积分记录', account: '账号设置' }[page] || '白日梦境'}`;
}

async function loadWorkspace() {
  const requests = [api('/api/projects'), api('/api/tasks'), api('/api/providers'), api('/api/credits')];
  const [projects, tasks, providers, credits] = await Promise.allSettled(requests);
  const results = { projects, tasks, providers, credits };
  const authFailure = Object.values(results).find(result => result.status === 'rejected' && result.reason.status === 401);
  if (authFailure) throw authFailure.reason;
  if (projects.status === 'fulfilled') state.projects = projects.value.projects || [];
  if (tasks.status === 'fulfilled') state.tasks = tasks.value.tasks || [];
  if (providers.status === 'fulfilled') state.providers = providers.value.providers || [];
  if (credits.status === 'fulfilled') state.credits = credits.value;
  const failed = Object.entries(results).filter(([, result]) => result.status === 'rejected').map(([name]) => name);
  if (failed.length) toast(`部分数据暂时未更新（${failed.join('、')}），已登录账号和已有数据保持不变。`, true);
  if (!state.currentProjectId || !projectById(state.currentProjectId)) state.currentProjectId = state.projects[0]?.id || null;
  return failed;
}
let projectRequestVersion = 0;
async function loadProject(id) {
  const request = ++projectRequestVersion;
  if (!id) { state.projectDetail = null; return; }
  try {
    const detail = await api(`/api/projects/${encodeURIComponent(id)}`);
    if (request === projectRequestVersion && id === state.currentProjectId) state.projectDetail = detail;
  } catch (error) {
    if (error.status === 404 && request === projectRequestVersion) state.projectDetail = null;
    else if (error.status !== 404) throw error;
  }
}
async function refreshAndRender() {
  await loadWorkspace();
  render();
}
async function init() {
  const resetToken = new URLSearchParams(location.search).get('reset');
  if (resetToken) state.authMode = 'reset';
  try {
    const { user } = await api('/api/auth/me');
    state.user = user;
  } catch (error) {
    if (error.status !== 401) state.bootError = error;
    state.user = null;
  }
  if (state.user) {
    try {
      await loadWorkspace();
      if (resetToken) history.replaceState(null, '', `${location.pathname}${location.search}#login`);
      else if (currentPage() === 'login') history.replaceState(null, '', `${location.pathname}#create`);
      if (['results', 'edit'].includes(currentPage())) await loadProject(currentProject()?.id);
    } catch (error) {
      if (error.status === 401) state.user = null;
      else state.bootError = error;
    }
  } else if (resetToken) {
    history.replaceState(null, '', `${location.pathname}${location.search}#login`);
  }
  state.ready = true;
  render();
}

// All navigation remains real hash links. These listeners only supply live data actions.
document.addEventListener('click', async event => {
  const button = event.target.closest('button, [role="button"]');
  if (!button) return;
  try {
    if (button.hasAttribute('data-retry-boot')) { location.reload(); return; }
    if (button.dataset.authMode) {
      state.authMode = button.dataset.authMode;
      state.authSent = false;
      if (location.search) history.replaceState(null, '', `${location.pathname}#login`);
      render();
    }
    if (button.dataset.style) {
      state.draft.style = button.dataset.style;
      saveDraft();
      document.querySelectorAll('[data-style]').forEach(item => {
        const selected = item.dataset.style === state.draft.style;
        item.classList.toggle('selected', selected);
        item.setAttribute('aria-pressed', String(selected));
      });
    }
    if (button.dataset.project) {
      state.currentProjectId = button.dataset.project;
      const target = button.dataset.target || 'edit';
      if (currentPage() === target) {
        await loadProject(state.currentProjectId);
        render();
      } else location.hash = target;
    }
    if (button.dataset.favorite) {
      const project = projectById(button.dataset.favorite);
      const data = await api(`/api/projects/${encodeURIComponent(project.id)}`, { method: 'PATCH', body: { favorite: !project.favorite } });
      Object.assign(project, data.project);
      await loadWorkspace();
      render();
      toast(project.favorite ? '已加入珍藏' : '已取消收藏');
    }
    if (button.dataset.workFilter) {
      state.workFilter = button.dataset.workFilter;
      render();
    }
    if (button.dataset.taskToggle) {
      state.expandedTaskId = state.expandedTaskId === button.dataset.taskToggle ? null : button.dataset.taskToggle;
      render();
    }
    if (button.hasAttribute('data-refresh-tasks')) {
      button.disabled = true;
      await refreshAndRender();
      toast('任务状态已从服务端刷新。');
    }
    if (button.dataset.retry) {
      button.disabled = true;
      try {
        const data = await api(`/api/tasks/${encodeURIComponent(button.dataset.retry)}/retry`, { method: 'POST', body: { idempotencyKey: createIdempotencyKey() } });
        state.expandedTaskId = data.task.id;
        await refreshAndRender();
        toast('已创建新的任务记录，没有覆盖原任务。');
      } catch (error) {
        button.disabled = false;
        throw error;
      }
    }
    if (button.dataset.editSuggestion) {
      const input = document.querySelector('#edit-task-form [name="prompt"]');
      const suggestions = { '再明亮一点': '再明亮一点，但保留画面原本的安静。', '画面更干净': '去掉画面里多余的元素，让构图更干净。', '试试黄昏': '换成黄昏时分，让暖色夕照进入画面。' };
      input.value = suggestions[button.dataset.editSuggestion] || button.dataset.editSuggestion;
      input.focus();
    }
    if (button.hasAttribute('data-provider-new')) {
      state.providerEditing = 'new';
      render();
      document.querySelector('#provider-form [name="name"]')?.focus();
    }
    if (button.dataset.providerEdit) {
      state.providerEditing = button.dataset.providerEdit;
      render();
      document.querySelector('#provider-form [name="name"]')?.focus();
    }
    if (button.hasAttribute('data-provider-cancel')) {
      state.providerEditing = null;
      render();
    }
    if (button.dataset.providerActivate) {
      await api(`/api/providers/${encodeURIComponent(button.dataset.providerActivate)}/activate`, { method: 'POST', body: {} });
      await refreshAndRender();
      toast('默认云端服务商已切换。');
    }
    if (button.dataset.providerDelete) {
      const provider = providerById(button.dataset.providerDelete);
      if (await confirmAction('删除这个云端配置？', `将删除“${provider.name}”及已保存的密钥。项目和任务不会被删除。`)) {
        await api(`/api/providers/${encodeURIComponent(provider.id)}`, { method: 'DELETE' });
        state.providerEditing = null;
        await refreshAndRender();
        toast('云端配置已删除。');
      }
    }
    if (button.hasAttribute('data-logout')) {
      await api('/api/auth/logout', { method: 'POST', body: {} });
      state.user = null;
      clearWorkspace();
      state.authMode = 'login';
      location.hash = 'login';
      render();
    }
  } catch (error) { handleError(error); }
});

document.addEventListener('input', event => {
  if (event.target.id === 'creation-prompt') {
    state.draft.prompt = event.target.value;
    const stored = saveDraft();
    const saved = document.querySelector('#draft-state');
    if (saved) saved.textContent = stored ? '✓ 草稿已保存在此浏览器' : '浏览器存储不可用；仍可提交，但刷新可能丢失草稿';
  }
  if (event.target.id === 'works-search') {
    state.workQuery = event.target.value;
    const query = state.workQuery.trim().toLowerCase();
    let visible = 0;
    document.querySelectorAll('[data-work-card]').forEach(card => {
      card.hidden = Boolean(query) && !card.dataset.search.includes(query);
      if (!card.hidden) visible += 1;
    });
    const empty = document.querySelector('#works-search-empty');
    if (empty) empty.hidden = visible > 0;
  }
});
document.addEventListener('change', async event => {
  if (event.target.id === 'project-picker') {
    state.currentProjectId = event.target.value;
    try { await loadProject(state.currentProjectId); render(); } catch (error) { handleError(error); }
  }
});
document.addEventListener('keydown', event => {
  const toggle = event.target.closest('[data-task-toggle]');
  if (toggle && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    toggle.click();
  }
});

document.addEventListener('submit', async event => {
  if (event.target.method === 'dialog') return;
  event.preventDefault();
  const form = event.target;
  const formId = form.getAttribute('id');
  const data = formData(form);
  setBusy(form, true);
  try {
    if (formId === 'auth-form') {
      if (state.authMode === 'login' || state.authMode === 'register') {
        if (state.authMode === 'register' && data.password !== data.confirmPassword) throw new Error('两次输入的密码不一致。');
        const path = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
        const body = { email: data.email, password: data.password, remember: data.remember === 'true' };
        if (state.authMode === 'register') body.name = data.name;
        const result = await api(path, { method: 'POST', body });
        state.user = result.user;
        state.draft.style = result.user.preferences?.defaultStyle || state.draft.style;
        await loadWorkspace();
        location.hash = 'create';
        render();
        toast(state.authMode === 'register' ? '账号已创建，欢迎来到白日梦境。' : '欢迎回来。');
      } else if (state.authMode === 'forgot') {
        await api('/api/auth/forgot', { method: 'POST', body: { email: data.email } });
        state.authSent = true;
        render();
      } else if (state.authMode === 'reset') {
        if (data.password !== data.confirmPassword) throw new Error('两次输入的密码不一致。');
        await api('/api/auth/reset', { method: 'POST', body: { token: data.token, password: data.password } });
        state.authMode = 'login';
        state.user = null;
        clearWorkspace();
        history.replaceState(null, '', `${location.pathname}#login`);
        render();
        toast('密码已重置，请使用新密码登录。');
      }
    } else if (formId === 'composer-form') {
      state.draft.prompt = data.prompt.trim();
      if (!state.draft.prompt) throw new Error('先描述一点想法吧。');
      saveDraft();
      const result = await api('/api/creations', { method: 'POST', body: { prompt: state.draft.prompt, style: state.draft.style, idempotencyKey: state.draft.idempotencyKey } });
      state.currentProjectId = result.project.id;
      state.expandedTaskId = result.task.id;
      state.draft.idempotencyKey = createIdempotencyKey();
      saveDraft();
      const failed = await loadWorkspace();
      location.hash = 'generation';
      render();
      if (!failed.length) toast('项目与首个任务已在同一事务中保存。');
    } else if (formId === 'edit-task-form') {
      const project = projectById(data.projectId);
      const result = await api('/api/tasks', { method: 'POST', body: { projectId: data.projectId, prompt: data.prompt.trim(), style: project.style, idempotencyKey: createIdempotencyKey() } });
      state.expandedTaskId = result.task.id;
      await refreshAndRender();
      toast('修改内容已保存为新任务，原始提示词没有改变。');
    } else if (formId === 'provider-form') {
      const body = { name: data.name.trim(), kind: data.kind, baseUrl: data.baseUrl.trim(), model: data.model.trim(), isActive: data.isActive === 'true' };
      if (data.apiKey) body.apiKey = data.apiKey;
      else if (data.id) body.apiKey = undefined;
      const path = data.id ? `/api/providers/${encodeURIComponent(data.id)}` : '/api/providers';
      await api(path, { method: data.id ? 'PATCH' : 'POST', body });
      state.providerEditing = null;
      await refreshAndRender();
      toast('云端服务商配置已安全保存。');
    } else if (formId === 'preferences-form') {
      const result = await api('/api/account/preferences', { method: 'PATCH', body: { defaultStyle: data.defaultStyle, notify: data.notify === 'true', reducedMotion: data.reducedMotion === 'true' } });
      state.user = result.user;
      state.draft.style = result.user.preferences?.defaultStyle || state.draft.style;
      saveDraft();
      render();
      toast('创作偏好已保存。');
    } else if (formId === 'password-form') {
      await api('/api/account/password', { method: 'POST', body: { currentPassword: data.currentPassword, newPassword: data.newPassword } });
      form.reset();
      toast('密码已更新，其他会话已退出。');
    } else if (formId === 'delete-account-form') {
      if (await confirmAction('永久删除账号？', '此操作无法撤销。所有项目、任务、云端密钥和积分流水都会删除。')) {
        await api('/api/account', { method: 'DELETE', body: { email: data.email, password: data.password } });
        state.user = null;
        clearWorkspace();
        location.hash = 'login';
        render();
        toast('账号与关联数据已删除。');
      }
    }
  } catch (error) { handleError(error); }
  finally { setBusy(form, false); }
});

let routeVersion = 0;
window.addEventListener('hashchange', async () => {
  const route = ++routeVersion;
  if (!state.user && currentPage() !== 'login') {
    location.hash = 'login';
    return;
  }
  try {
    if (state.user && currentPage() !== 'login') await loadWorkspace();
    if (route !== routeVersion) return;
    if (state.user && ['results', 'edit'].includes(currentPage())) await loadProject(currentProject()?.id);
    if (route !== routeVersion) return;
    render();
    window.scrollTo({ top: 0, behavior: state.user?.preferences?.reducedMotion ? 'auto' : 'smooth' });
  } catch (error) { handleError(error); }
});

let taskPollBusy = false;
setInterval(async () => {
  if (taskPollBusy || document.hidden || !state.user || currentPage() !== 'generation') return;
  if (!state.tasks.some(task => ['queued', 'running'].includes(task.status))) return;
  taskPollBusy = true;
  try {
    const before = state.tasks.map(task => `${task.id}:${task.status}`).join('|');
    const result = await api('/api/tasks?limit=50');
    state.tasks = result.tasks || [];
    const after = state.tasks.map(task => `${task.id}:${task.status}`).join('|');
    if (before !== after) {
      render();
      if (state.tasks.some(task => task.status === 'succeeded')) toast('图片已生成并保存，可以打开项目结果查看。');
    }
  } catch (error) {
    if (error.status === 401) handleError(error);
  } finally { taskPollBusy = false; }
}, 3000);

init();
