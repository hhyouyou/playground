(() => {
  const views = ['light', 'studio', 'editorial', 'ink', 'dream', 'play', 'daydream'];
  const titles = {
    light: '01 浅色极简',
    studio: '02 深色 Studio',
    editorial: '03 活力杂志',
    ink: '04 东方留白',
    dream: '05 梦境画廊',
    play: '06 灵感游乐场',
    daydream: '07 白日梦境'
  };

  const params = new URLSearchParams(window.location.search);
  if (params.get('clean') === '1') document.body.classList.add('clean');

  function currentView() {
    const hash = window.location.hash.replace('#', '');
    return views.includes(hash) ? hash : 'daydream';
  }

  function showView(view) {
    document.querySelectorAll('[data-concept]').forEach((concept) => {
      concept.classList.toggle('active', concept.dataset.concept === view);
    });
    document.querySelectorAll('[data-view]').forEach((button) => {
      const active = button.dataset.view === view;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    document.title = `MUSE · ${titles[view]}`;
    window.scrollTo(0, 0);
  }

  document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      const view = button.dataset.view;
      if (currentView() === view) showView(view);
      else window.location.hash = view;
    });
  });

  window.addEventListener('hashchange', () => showView(currentView()));
  showView(currentView());

  // Prompt examples only edit local demo text; they never call a generation service.
  document.querySelectorAll('[data-prompt]').forEach((button) => {
    button.addEventListener('click', () => {
      const textarea = document.querySelector('.concept.active .prompt-textarea');
      if (!textarea) return;
      textarea.value = button.dataset.prompt;
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    });
  });

  ['.studio-style-grid', '.ratio-switch', '.editorial-tags', '.ink-styles', '.dream-styles', '.play-styles', '.daydream-styles'].forEach((selector) => {
    document.querySelectorAll(selector).forEach((group) => {
      group.querySelectorAll('button').forEach((button) => {
        button.addEventListener('click', () => {
          group.querySelectorAll('button').forEach((item) => item.classList.remove('selected'));
          button.classList.add('selected');
        });
      });
    });
  });

  document.querySelectorAll('.toggle').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const enabled = toggle.classList.toggle('on');
      toggle.setAttribute('aria-label', `智能优化已${enabled ? '开启' : '关闭'}`);
    });
  });

  const toast = document.querySelector('.demo-toast');
  let toastTimer;
  function showToast() {
    clearTimeout(toastTimer);
    toast.classList.add('show');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
  }
  document.querySelectorAll('.generate-demo').forEach((button) => {
    button.addEventListener('click', showToast);
  });
  document.querySelector('.demo-toast > button').addEventListener('click', () => {
    clearTimeout(toastTimer);
    toast.classList.remove('show');
  });
  document.querySelectorAll('.prompt-textarea').forEach((textarea) => {
    textarea.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        showToast();
      }
    });
  });
})();
