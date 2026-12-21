// Demo-only, per-tab presentation. It never reloads dashboard or chat state.
(() => {
  let current = null;
  let sequence = 0;
  const storageKey = 'tabby.demoTheme';
  function reportUrl(name, format = 'view') {
    const url = format === 'view'
      ? '/api/report/view?name=' + encodeURIComponent(name)
      : '/api/report/download?format=' + encodeURIComponent(format) + (name ? '&name=' + encodeURIComponent(name) : '');
    return url + (current ? '&theme=' + encodeURIComponent(current) : '');
  }
  function updateReports() {
    for (const node of document.querySelectorAll('iframe[src], a.file[href]')) {
      const attribute = node.tagName === 'IFRAME' ? 'src' : 'href';
      const raw = node.getAttribute(attribute);
      if (!raw) continue;
      const url = new URL(raw, location.href);
      if (url.origin !== location.origin || url.pathname !== '/api/report/view') continue;
      if (url.searchParams.get('theme') === current) continue;
      url.searchParams.set('theme', current);
      node.setAttribute(attribute, url.pathname + url.search);
    }
  }
  function apply(bundle) {
    for (const link of document.querySelectorAll('link[data-tabby-theme-font]')) link.remove();
    for (const url of bundle.fontStylesheets) {
      const link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = url; link.dataset.tabbyThemeFont = '';
      document.head.append(link);
    }
    document.getElementById('tabby-theme').textContent = bundle.css;
    for (const [name, value] of Object.entries(bundle.attributes)) document.documentElement.dataset[name] = value;
    document.querySelector('.brand .by').textContent = bundle.identity.attribution;
    document.querySelector('.brand img')?.remove();
    if (bundle.identity.logoUrl) {
      const img = document.createElement('img');
      img.src = bundle.identity.logoUrl; img.alt = bundle.identity.logoAlt;
      img.addEventListener('error', () => img.remove());
      document.querySelector('.brand').prepend(img);
    }
    current = bundle.id;
    updateReports();
  }
  async function initialize(config) {
    const select = document.getElementById('demo-theme');
    if (!config?.enabled || !select) return;
    const allowed = new Set(config.choices.map(choice => choice.id));
    current = document.documentElement.dataset.theme;
    for (const choice of config.choices) {
      const option = document.createElement('option');
      option.value = choice.id; option.textContent = choice.label;
      select.append(option);
    }
    select.value = current;
    select.closest('.demo-theme-switcher').hidden = false;
    const status = document.getElementById('demo-theme-status');
    async function change(id, remember = true) {
      if (!allowed.has(id)) return;
      const request = ++sequence;
      const previous = current;
      select.disabled = true; status.textContent = '';
      try {
        const query = new URLSearchParams({ id });
        const appearance = new URL(location.href).searchParams.get('appearance');
        if (appearance === 'light' || appearance === 'dark') query.set('appearance', appearance);
        const response = await fetch('/api/demo-theme?' + query);
        if (!response.ok) throw new Error('Theme unavailable');
        const bundle = await response.json();
        if (request !== sequence) return;
        if (bundle.id !== id) throw new Error('Unexpected theme');
        apply(bundle);
        select.value = current;
        const url = new URL(location.href); url.searchParams.set('theme', current);
        history.replaceState(null, '', url);
        if (remember) { try { localStorage.setItem(storageKey, current); } catch {} }
      } catch {
        if (request === sequence) { select.value = previous; status.textContent = 'Couldn’t switch theme. Try again.'; }
      } finally { if (request === sequence) select.disabled = false; }
    }
    select.addEventListener('change', () => change(select.value));
    let saved;
    try { saved = localStorage.getItem(storageKey); } catch {}
    if (!new URL(location.href).searchParams.has('theme') && allowed.has(saved) && saved !== current) await change(saved, false);
    updateReports();
  }
  globalThis.TabbyDemoThemes = { initialize, reportUrl };
})();
