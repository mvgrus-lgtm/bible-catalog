(function () {
  'use strict';
  const L = window.CatalogLogic;
  const raw = window.CATALOG_DATA;
  if (!L || !raw) {
    const target = document.getElementById('grid');
    const message = document.createElement('p');
    message.textContent = 'Данные каталога не найдены. Открывайте HTML вместе с папкой «_каталог» и папками картин.';
    message.setAttribute('role', 'alert');
    target.append(message);
    return;
  }
  let data = L.prepareCatalog(raw, false);
  const chunks = window.catalogPromptChunks = Object.create(null);
  const chunkRequests = new Map();
  const chunkVersion = 'fast-1';
  let fullSearch;

  function loadChunk(id) {
    if (!chunkRequests.has(id)) {
      const request = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '_каталог/prompt-texts/' + id + '.js?v=' + chunkVersion;
        script.onload = () => {
          script.remove();
          if (chunks[id]) resolve(chunks[id]);
          else reject(new Error('Prompt chunk missing: ' + id));
        };
        script.onerror = () => { script.remove(); reject(new Error('Prompt chunk failed: ' + id)); };
        document.head.append(script);
      }).catch(error => {
        chunkRequests.delete(id);
        throw error;
      });
      chunkRequests.set(id, request);
    }
    return chunkRequests.get(id);
  }

  function loadFullSearch() {
    if (!fullSearch) {
      const ids = [...new Set(raw.prompts.map(prompt => prompt.text_chunk))];
      fullSearch = (async () => {
        for (let offset = 0; offset < ids.length; offset += 8) {
          await Promise.all(ids.slice(offset, offset + 8).map(loadChunk));
        }
        const prompts = raw.prompts.map(prompt => ({
          ...prompt, text: chunks[prompt.text_chunk]?.[prompt.key] || ''
        }));
        data = L.prepareCatalog({ ...raw, prompts });
      })().catch(error => { fullSearch = null; throw error; });
    }
    return fullSearch;
  }
  const downloadIds = new Map([...data.images, ...data.prompts].map(item => [item.file, item.id]));
  const downloadWorkerReady = !window.YANDEX_PUBLIC_CATALOG && 'serviceWorker' in navigator
    ? navigator.serviceWorker.register('./download-worker.js', {scope:'./'}).then(() => navigator.serviceWorker.ready).then(registration => {
        // Make the worker control this page before the user clicks a download.
        // Otherwise the async first-click fallback loses the browser's user gesture.
        if (!navigator.serviceWorker.controller) {
          try {
            const key = 'bible-catalog-download-worker-controlled';
            if (sessionStorage.getItem(key) !== '1') {
              sessionStorage.setItem(key, '1');
              location.reload();
            }
          } catch (_) {}
        }
        return registration;
      }).catch(error => {
        console.error('Download worker registration failed:', error);
        return null;
      })
    : Promise.resolve(null);
  async function remoteDiskUrl(encodedPath) {
    const rel = decodeURIComponent(encodedPath);
    const path = '/' + rel;
    const endpoint = 'https://cloud-api.yandex.net/v1/disk/public/resources/download?' + new URLSearchParams({public_key:'https://disk.yandex.ru/d/a_HSmVrwqDeBdg',path});
    const response = await fetch(endpoint);
    if (!response.ok) throw new Error('Yandex API ' + response.status);
    const result = await response.json();
    if (!result.href) throw new Error('Yandex did not return a download link');
    return result.href;
  }
  async function remoteDiskBlob(encodedPath) {
    const prepared = preparedDownload;
    const href = prepared?.path === encodedPath && Date.now() - prepared.started < 30000
      ? await prepared.promise.catch(() => remoteDiskUrl(encodedPath))
      : await remoteDiskUrl(encodedPath);
    const response = await fetch(href);
    if (!response.ok) throw new Error('Yandex download ' + response.status);
    return response.blob();
  }
  const $ = id => document.getElementById(id);
  const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const format = n => Number(n || 0).toLocaleString('ru');
  const BOOKS = (data.books || []).length ? data.books : [...new Set([...data.images, ...data.prompts].map(r => r.book))].filter(Boolean).map(name => ({ name, testament: 'Книги' }));
  const bookMap = new Map(BOOKS.map(b => [b.name, b]));
  const columnControl = $('columns');
  const mobileCatalog = document.body.classList.contains('mobile-catalog');
  const backToTop = $('back-to-top');
  const galleryScroll = mobileCatalog ? window : $('results');
  if (backToTop) {
    function updateBackToTop() {
      const top = mobileCatalog ? window.scrollY : galleryScroll.scrollTop;
      backToTop.hidden = top <= 1;
    }
    galleryScroll.addEventListener('scroll', updateBackToTop, { passive: true });
    backToTop.addEventListener('click', () => {
      const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      galleryScroll.scrollTo({ top: 0, behavior: reduceMotion ? 'instant' : 'smooth' });
    });
    updateBackToTop();
  }

  const columnStorageKey = mobileCatalog ? 'bible-catalog-mobile-columns' : 'bible-catalog-columns';
  let columns = mobileCatalog ? '2' : '3';
  try { const saved = localStorage.getItem(columnStorageKey); if (/^[1-6]$/.test(saved || '')) columns = saved; } catch (_) {}
  function applyColumns(value) {
    document.documentElement.dataset.columns = value;
    document.documentElement.style.setProperty('--gallery-columns', value);
    columnControl.value = value;
  }
  applyColumns(columns);
  columnControl.addEventListener('change', () => {
    applyColumns(columnControl.value);
    try { localStorage.setItem(columnStorageKey, columnControl.value); } catch (_) {}
  });
  const pageSize = mobileCatalog ? 24 : 48;
  let state = L.parseHash(location.hash);
  let limit = pageSize;
  let filtered = [];
  let detailItem = null;
  let detailImage = null;
  let detailObjectUrl = null;
  let selectedPrompt = null;
  let opener = null;
  let toastTimer;
  let searchTimer;
  let ignoreClose = false;

  let preparedDownload;
  let downloadIntentTimer;

  function prepareDownload(path) {
    const now = Date.now();
    if (preparedDownload?.path === path && now - preparedDownload.started < 30000) return;
    const pending = { path, started: now, href: null };
    preparedDownload = pending;
    pending.promise = remoteDiskUrl(path).then(href => {
      if (new URL(href).protocol !== 'https:') throw new Error('Invalid download link');
      pending.href = href;
      return href;
    });
    pending.promise.catch(() => {
      if (preparedDownload === pending) preparedDownload = null;
    });
  }

  function setLink(node, path, filename) {
    node.hidden = !path;
    node.onclick = null;
    node.onpointerenter = null;
    node.onpointerleave = null;
    node.onpointerdown = null;
    node.onfocus = null;
    if (!path) { node.removeAttribute('href'); return; }
    if (window.YANDEX_PUBLIC_CATALOG) {
      if (node.hasAttribute('download')) {
        if (node.id === 'download-image') node.textContent = 'Скачать оригинал ↓';
        if (node.id === 'download-prompt') node.textContent = 'Скачать промпт .txt ↓';
        node.download = filename || 'Файл';
        const downloadUrl = new URL('https://bible-catalog-download.8262hpnmzs.workers.dev/');
        downloadUrl.searchParams.set('path', '/' + decodeURIComponent(path));
        downloadUrl.searchParams.set('filename', filename || 'Файл');
        node.href = downloadUrl.href;
        node.onpointerenter = event => {
          if (event.pointerType !== 'mouse') return;
          clearTimeout(downloadIntentTimer);
          downloadIntentTimer = setTimeout(() => prepareDownload(path), 180);
        };
        node.onpointerleave = () => clearTimeout(downloadIntentTimer);
        node.onpointerdown = () => prepareDownload(path);
        node.onfocus = () => prepareDownload(path);
        node.onclick = () => {
          const ready = preparedDownload;
          if (detailImage?.file === path && detailObjectUrl) {
            node.href = detailObjectUrl;
          } else if (ready?.path === path && ready.href && Date.now() - ready.started < 30000) {
            node.href = ready.href;
          } else {
            node.href = downloadUrl.href;
          }
          toast('Запрос на скачивание отправлен');
        };
        return;
      }
      const viewer = new URL('original.html', document.baseURI);
      viewer.searchParams.set('path', '/' + decodeURIComponent(path));
      viewer.searchParams.set('title', filename || 'Оригинал картины');
      node.href = viewer.href;
      node.onclick = null;
      return;
    }
    node.href = path;
    if (node.hasAttribute('download')) {
      node.download = filename || decodeURIComponent(String(path).split('/').pop());
      node.removeAttribute('target');
      const id = downloadIds.get(path);
      const ext = String(path).endsWith('.txt') ? 'txt' : 'png';
      if (id && (location.protocol === 'file:' ||
          (location.protocol === 'http:' && ['localhost','127.0.0.1'].includes(location.hostname)))) {
        const endpoint = location.protocol === 'file:' ? 'http://127.0.0.1:18765/download' : '/download';
        node.href = endpoint + '?' + new URLSearchParams({id, ext, name: node.download});
        return;
      }
      node.onclick = async event => {
        const url = new URL(path, document.baseURI);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') { event.preventDefault(); toast('Откройте каталог через веб-сервер.'); return; }
        if (url.origin !== location.origin) return;
        event.preventDefault();
        try {
          const response = await fetch(url.href);
          if (!response.ok) throw new Error('Download failed');
          const blobUrl = URL.createObjectURL(await response.blob());
          const link = document.createElement('a');
          link.href = blobUrl; link.download = node.download;
          document.body.append(link); link.click(); link.remove();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        } catch (_) { toast('Не удалось скачать файл. Попробуйте ещё раз.'); }
      };
    }
  }
  function downloadName(item, extension) {
    return (item.download_name || item.title || 'Картина').replace(/[\\/:*?"<>|]/g, '_') + extension;
  }
  function saveHash() {
    const hash = L.serializeState(state);
    try { history.replaceState(null, '', location.pathname + location.search + (hash ? '#' + hash : '')); }
    catch (_) { if (location.hash.slice(1) !== hash) location.hash = hash; }
  }
  function allItems() { return state.view === 'prompts' ? data.prompts : data.images; }
  function patch(values) {
    state = { ...state, ...values, item: '' };
    limit = pageSize;
    saveHash();
    render();
    (mobileCatalog ? window : $('results')).scrollTo({ top: 0, behavior: 'instant' });
  }
  function stat(value, title) { const div = el('div', 'stat'); div.append(el('strong', '', format(value)), el('span', '', title)); return div; }
  $('collection-stats').append(stat(data.images.length, 'картин'), stat(data.prompts.length, 'промптов'), stat(BOOKS.filter(b => data.images.some(i => i.book === b.name)).length, 'книг и разделов'));
  $('images-tab-count').textContent = format(data.images.length);
  $('prompts-tab-count').textContent = format(data.prompts.length);
  $('footer-stats').textContent = format(data.images.length) + ' оригиналов · ' + format(data.prompts.length) + ' промптов';
  if (data.meta && data.meta.built_at) {
    const date = new Date(data.meta.built_at);
    if (!isNaN(date)) $('updated').textContent = 'Обновлено ' + date.toLocaleString('ru', { day: 'numeric', month: 'long', year: 'numeric', hour:'2-digit', minute:'2-digit' });
  }
  const themes = (data.meta && data.meta.themes ? data.meta.themes : [...new Set([...data.images, ...data.prompts].flatMap(r => r.tags || []))]).slice().sort((a, b) => a.localeCompare(b, 'ru'));
  const series = [...new Set([...data.images, ...data.prompts].map(r => r.series).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }));
  for (const [id, values] of [['theme', themes], ['series', series]]) for (const value of values) { const option = el('option', '', value); option.value = value; $(id).append(option); }

  function bookButton(name, count, active, all) {
    const button = el('button', 'book-button' + (active ? ' active' : ''));
    button.type = 'button'; button.setAttribute('aria-pressed', String(active));
    button.append(el('span', '', all ? 'Все книги' : name), el('span', 'count', format(count)));
    button.addEventListener('click', () => patch({ book: all ? '' : name, folder: '' }));
    return button;
  }
  function selectFolder(book, folder) {
    patch({ book, folder, q: '', theme: '', series: '', view: 'images' });
  }
  const expandedGroups = new Set();
  if (state.book) {
    expandedGroups.add('book:' + state.book);
    expandedGroups.add(state.book.startsWith('Старый Завет/') ? 'Библия/Старый Завет' : 'Библия/Новый Завет');
    if (state.book.includes('/')) expandedGroups.add('Библия');
    if (state.folder) {
      const parts = state.folder.split('/');
      for (let i = 1; i <= parts.length; i++) expandedGroups.add('book:' + state.book + '/' + parts.slice(0, i).join('/'));
    }
  }
  const folderTrees = new Map();
  for (const item of data.images) {
    if (!item.folder) continue;
    if (!folderTrees.has(item.book)) folderTrees.set(item.book, new Map());
    const tree = folderTrees.get(item.book);
    const parts = item.folder.split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) {
      const path = parts.slice(0, i).join('/');
      tree.set(path, (tree.get(path) || 0) + 1);
    }
  }
  function renderBooks() {
    const search = L.normalize($('book-search').value);
    const list = $('book-list');
    const menuKey = JSON.stringify([state.view, state.q, state.theme, state.series, search]);
    if (list.dataset.renderKey === menuKey) {
      updateBookSelection(list);
      return;
    }
    const counts = L.bookCounts(allItems(), { ...state, folder: '' });
    const scrollTop = list.scrollTop;
    list.replaceChildren();
    function makeBranch(label, key, parent, selected, onSelect) {
      const details = el('details', 'catalog-branch');
      details.dataset.branchKey = key;
      const summary = el('summary', '', label);
      if (selected) summary.classList.add('selected-branch');
      details.append(summary);
      const children = el('div', 'branch-children');
      details.open = Boolean(search || expandedGroups.has(key));
      summary.addEventListener('click', event => {
        event.preventDefault();
        const wasOpen = details.open;
        if (wasOpen) expandedGroups.delete(key); else expandedGroups.add(key);
        details.open = !wasOpen;
        if (onSelect) onSelect();
      });
      details.append(children); parent.append(details);
      return children;
    }
    function addBook(book, parent) {
      const name = book.name.split('/').pop();
      const tree = folderTrees.get(book.name) || new Map();
      const key = 'book:' + book.name;
      if (!tree.size) {
        const button = bookButton(book.name, counts[book.name] || 0, state.book === book.name && !state.folder);
        button.dataset.bookKey = book.name;
        button.firstChild.textContent = name; parent.append(button); return;
      }
      const children = makeBranch(name, key, parent, state.book === book.name, () => {
        selectFolder(book.name, '');
      });
      const nodes = new Map([['', children]]);
      for (const [path, count] of tree) {
        const parts = path.split('/'), label = parts.pop(), above = parts.join('/');
        const dest = nodes.get(above); if (!dest) continue;
        const hasChildren = [...tree.keys()].some(other => other.startsWith(path + '/'));
        if (hasChildren) {
          const child = makeBranch(label, key + '/' + path, dest,
            state.book === book.name && state.folder === path,
            () => selectFolder(book.name, path));
          nodes.set(path, child);
        } else {
          const button = el('button', 'book-button' + (state.book === book.name && state.folder === path ? ' active' : ''), label);
          button.type = 'button';
          button.dataset.bookKey = book.name;
          button.dataset.folderKey = path;
          button.addEventListener('click', () => selectFolder(book.name, path));
          dest.append(button);
        }
      }
    }
    const defs = [
      ['Пророчества Библии', b => b.testament === 'Пророчества Библии'],
      ['Библия', b => b.testament.startsWith('Библия')],
      ['Великая борьба', b => b.testament === 'Великая борьба']
    ];
    for (const [label, predicate] of defs) {
      const entries = BOOKS.filter(b => predicate(b) && (counts[b.name] || state.book === b.name) &&
        (!search || L.normalize(b.name + ' ' + label + ' ' + b.testament).includes(search)));
      if (!entries.length) continue;
      const children = makeBranch(label, label, list, false, null);
      if (label === 'Библия') {
        for (const testament of ['Старый Завет', 'Новый Завет']) {
          const subset = entries.filter(b => b.testament === 'Библия · ' + testament);
          if (!subset.length) continue;
          const sub = makeBranch(testament, label + '/' + testament, children, false, null);
          subset.forEach(book => addBook(book, sub));
        }
      } else entries.forEach(book => addBook(book, children));
    }
    list.dataset.renderKey = menuKey;
    updateBookSelection(list);
    list.scrollTop = scrollTop;
  }
  function updateBookSelection(list) {
    const bookKey = state.book ? 'book:' + state.book : '';
    const folderKey = bookKey && state.folder ? bookKey + '/' + state.folder : '';
    for (const details of list.querySelectorAll('details[data-branch-key]')) {
      const key = details.dataset.branchKey;
      details.open = Boolean($('book-search').value.trim() || expandedGroups.has(key));
      details.firstElementChild.classList.toggle('selected-branch', key === bookKey || key === folderKey);
    }
    for (const button of list.querySelectorAll('button[data-book-key]')) {
      const active = button.dataset.bookKey === state.book && (button.dataset.folderKey || '') === state.folder;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    $('reset-sidebar').hidden = !state.book;
  }
  function renderChips() {
    const container = $('active-filters'); container.replaceChildren();
    for (const [key, label] of [['book', state.book], ['folder', state.folder], ['theme', state.theme], ['series', state.series]]) if (label) {
      const button = el('button', 'filter-chip'); button.type = 'button'; button.setAttribute('aria-label', 'Убрать фильтр: ' + label); button.append(el('span', '', label), el('span', '', '×')); button.addEventListener('click', () => patch(key === 'book' ? { book: '', folder: '' } : { [key]: '' })); container.append(button);
    }
  }
  function makeCard(item) {
    const promptMode = state.view === 'prompts';
    const image = promptMode ? (item.image_keys || []).map(k => data.imageMap.get(k)).find(Boolean) : item;
    const card = el('article', 'card' + (promptMode ? ' prompt-card' : ''));
    const open = el('button', 'card-open'); open.type = 'button'; open.setAttribute('aria-label', 'Открыть: ' + item.title);
    if (image && (image.thumb || image.file)) {
      const img = el('img'); img.src = image.thumb ? image.thumb + '?v=20261222-14' : image.file; img.alt = item.title || ''; img.loading = 'lazy'; img.decoding = 'async';
      img.addEventListener('error', () => { if (image.thumb && img.getAttribute('src') !== image.file) img.src = image.file; });
      open.append(img, el('span', 'card-image-overlay', promptMode ? 'Посмотреть промпт' : 'Рассмотреть картину'));
    } else { const placeholder = el('div', 'prompt-placeholder'); placeholder.append(el('strong', '', 'П'), el('span', '', 'Текст промпта')); open.append(placeholder); }
    open.addEventListener('click', () => showDetail(item.key, open));
    const body = el('div', 'card-body'); const kicker = el('p', 'card-kicker'); kicker.append(el('span', '', item.book || 'Без книги')); body.append(kicker);
    const title = el('h2', 'card-title'); const titleButton = el('button', '', item.title || 'Без названия'); titleButton.type = 'button'; titleButton.addEventListener('click', () => showDetail(item.key, titleButton)); title.append(titleButton); body.append(title);
    if (promptMode) {
      body.append(el('p', 'card-reference', item.reference || ''));
      body.append(el('span', 'status-pill' + (image ? '' : ' pending'), image ? 'Есть картина' : 'Без изображения'));
      body.append(el('p', 'prompt-preview', item.excerpt || item.text || 'Текст отсутствует'));
    }
    const footer = el('div', 'card-footer');
    const promptButton = el('button', 'prompt-button'); promptButton.type = 'button'; promptButton.textContent = 'Промпт'; promptButton.setAttribute('aria-label', 'Показать промпт: ' + (item.title || 'картина')); promptButton.addEventListener('click', () => showDetail(item.key, promptButton)); footer.append(promptButton);
    const link = el('a', 'download-button'); link.setAttribute('download', ''); setLink(link, item.file, downloadName(item, promptMode ? '.txt' : '.png')); link.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11m0 0 4-4m-4 4-4-4M5 16v4h14v-4"/></svg><span>Скачать</span>'; footer.append(link);
    footer.append(el('span', 'card-size', promptMode ? ((item.image_keys || []).length ? format(item.image_keys.length) + ' изобр.' : 'Текст') : L.formatBytes(item.bytes)));
    body.append(footer); card.append(open, body); return card;
  }
  function renderGrid(append = false) {
    const grid = $('grid');
    const start = append ? grid.childElementCount : 0;
    if (!append) grid.replaceChildren();
    const fragment = document.createDocumentFragment();
    for (const item of filtered.slice(start, limit)) fragment.append(makeCard(item));
    grid.append(fragment); grid.removeAttribute('aria-busy'); $('empty-state').hidden = filtered.length > 0;
    $('load-more').hidden = limit >= filtered.length;
    $('load-more').textContent = 'Показать ещё ' + Math.min(pageSize, Math.max(0, filtered.length - limit));
    $('shown-count').textContent = filtered.length ? 'Показано ' + format(Math.min(limit, filtered.length)) + ' из ' + format(filtered.length) : '';
  }
  let renderVersion = 0;
  function render() {
    const version = ++renderVersion;
    document.body.classList.toggle('has-selection', Boolean(state.book || state.folder));
    $('search').value = state.q; $('clear-search').hidden = !state.q;
    $('theme').value = state.theme; $('series').value = state.series; $('sort').value = state.sort;
    for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === state.view));
    filtered = L.sortItems(L.filterItems(allItems(), state), state.sort, BOOKS.map(b => b.name));
    if (state.q.trim()) filtered.sort((a, b) => L.relevance(b, state.q) - L.relevance(a, state.q));
    $('result-count').textContent = (state.view === 'prompts' ? 'Промптов найдено: ' : 'Картин найдено: ') + format(filtered.length);
    if (!mobileCatalog || $('book-list').childElementCount) renderBooks();
    renderChips(); renderGrid();
    if (state.q.trim() && !filtered.length && !fullSearch) {
      $('result-count').textContent = 'Ищем в текстах промптов…';
      loadFullSearch().then(() => {
        if (state.q.trim()) {
          delete $('book-list').dataset.renderKey;
          render();
        }
      }).catch(() => {
        if (version === renderVersion) {
          $('result-count').textContent = 'Не удалось загрузить поиск по промптам';
        }
      });
    }
  }
  function toast(message) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2300); }
  async function copyText(text) {
    if (!text) return false;
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch (_) { /* Offline file pages can deny Clipboard API. */ }
    const area = el('textarea'); area.value = text; area.style.position = 'fixed'; area.style.left = '-10000px'; $('detail-dialog').append(area); area.select();
    let success = false; try { success = document.execCommand('copy'); } catch (_) { success = false; } area.remove(); return success;
  }
  function fact(label, value) { if (!value) return; $('detail-facts').append(el('dt', '', label), el('dd', '', value)); }
  function setPrompt(prompt) {
    selectedPrompt = prompt || null;
    $('prompt-panel').hidden = !prompt;
    $('prompt-missing').hidden = Boolean(prompt);
    if (!prompt) return;
    $('prompt-text').textContent = prompt.text || 'Загрузка текста…';
    if (typeof prompt.text !== 'string') {
      loadChunk(prompt.text_chunk).then(texts => {
        prompt.text = texts[prompt.key] || '';
        if (selectedPrompt !== prompt) return;
        $('prompt-text').textContent = prompt.text;
        $('copy-prompt').disabled = !prompt.text;
      }).catch(() => {
        if (selectedPrompt === prompt) $('prompt-text').textContent = 'Не удалось загрузить текст. Откройте карточку ещё раз.';
      });
    }
    const sceneOnly = detailImage && detailImage.prompt_status === 'scene_only';
    $('prompt-note').textContent = [sceneOnly ? 'Промпт сюжета; точный текст правки для этой версии не сохранён.' : '', prompt.source_note || ''].filter(Boolean).join(' ');
    $('prompt-state').textContent = sceneOnly ? 'Промпт сюжета' : prompt.confidence === 'unknown' ? 'Связь требует уточнения' : '';
    setLink($('download-prompt'), prompt.file, downloadName(prompt, '.txt'));
    $('copy-prompt').disabled = !prompt.text;
  }
  function showDetail(key, sourceElement, noHash) {
    detailItem = allItems().find(i => i.key === key) || data.imageMap.get(key) || data.promptMap.get(key);
    if (!detailItem) return;
    const isPrompt = state.view === 'prompts' && data.promptMap.has(detailItem.key);
    detailImage = isPrompt ? (detailItem.image_keys || []).map(k => data.imageMap.get(k)).find(Boolean) : detailItem;
    if (sourceElement) opener = sourceElement;
    $('detail-title').textContent = detailItem.title || 'Без названия';
    $('detail-kicker').textContent = [detailItem.book, detailItem.folder].filter(Boolean).join(' · ');
    $('detail-reference').textContent = detailItem.reference || '';
    $('detail-description').textContent = detailItem.description || '';
    $('detail-tags').replaceChildren();
    for (const tag of detailItem.tags || []) { const button = el('button', '', tag); button.type = 'button'; button.addEventListener('click', () => { closeDetail(); patch({ theme: tag }); }); $('detail-tags').append(button); }
    const visual = Boolean(detailImage && detailImage.file);
    $('detail-image').hidden = !visual; $('detail-no-image').hidden = visual;
    if (detailObjectUrl) { URL.revokeObjectURL(detailObjectUrl); detailObjectUrl = null; }
    if (visual) {
      const imageNode = $('detail-image');
      imageNode.onerror = () => {
        if (detailImage && detailImage.thumb && imageNode.dataset.thumbFallback !== 'true') {
          imageNode.dataset.thumbFallback = 'true';
          imageNode.src = new URL(detailImage.thumb + '?v=20261222-19', location.href).href;
        }
      };
      imageNode.dataset.thumbFallback = 'false';
      imageNode.src = window.YANDEX_PUBLIC_CATALOG ? detailImage.thumb || '' : detailImage.file;
      imageNode.alt = detailImage.title || detailItem.title;
      if (window.YANDEX_PUBLIC_CATALOG) {
        const requestedFile = detailImage.file;
        prepareDownload(requestedFile);
        remoteDiskBlob(requestedFile).then(blob => {
          if (detailImage && detailImage.file === requestedFile && $('detail-dialog').open) {
            if (!blob.type || !blob.type.startsWith('image/')) throw new Error('Yandex returned a non-image file');
            detailObjectUrl = URL.createObjectURL(blob);
            imageNode.src = detailObjectUrl;
          }
        }).catch(() => {
          if (detailImage && detailImage.file === requestedFile && detailImage.thumb) imageNode.src = detailImage.thumb + '?v=20261222-18';
          else toast('Не удалось открыть оригинал с Яндекс.Диска.');
        });
      }
    } else $('detail-image').removeAttribute('src');
    $('detail-facts').replaceChildren(); fact('Серия', detailItem.series);
    if (visual) { fact('Размер', detailImage.width && detailImage.height ? detailImage.width + ' × ' + detailImage.height + ' пикселей' : ''); fact('Файл', [String(detailImage.file).split('.').pop().toUpperCase(), L.formatBytes(detailImage.bytes)].filter(Boolean).join(' · ')); }
    setLink($('download-image'), visual ? detailImage.file : '', visual ? downloadName(detailImage, '.png') : '');
    setLink($('open-image'), visual ? detailImage.file : '', visual ? detailImage.title : '');

    $('copy-path').hidden = !visual;
    const prompts = isPrompt ? [detailItem] : (detailItem.prompt_keys || []).map(k => data.promptMap.get(k)).filter(Boolean);
    const choice = $('prompt-choice'); choice.replaceChildren(); choice.hidden = prompts.length <= 1;
    for (const prompt of prompts) { const option = el('option', '', [prompt.series, prompt.title].filter(Boolean).join(' · ')); option.value = prompt.key; choice.append(option); }
    $('prompt-panel').querySelector('h3').textContent = isPrompt ? 'Полный текст промпта' : (detailImage && detailImage.prompt_status === 'scene_only' ? 'Промпт сюжета' : prompts.length > 1 ? 'Связанные промпты' : 'Промпт этой картины');
    setPrompt(prompts[0]);
    const index = filtered.findIndex(i => i.key === detailItem.key);
    $('detail-position').textContent = index >= 0 ? (index + 1) + ' из ' + format(filtered.length) : 'Просмотр карточки';
    $('detail-prev').disabled = index <= 0; $('detail-next').disabled = index < 0 || index >= filtered.length - 1;
    const dialog = $('detail-dialog'); if (!dialog.open) { dialog.showModal(); document.body.classList.add('modal-open'); $('detail-close').focus(); }
    document.querySelector('.detail-info').scrollTop = 0;
    if (!noHash) { state.item = detailItem.key; saveHash(); }
  }
  function closeDetail() { if ($('detail-dialog').open) $('detail-dialog').close(); }
  function moveDetail(direction) { const index = filtered.findIndex(i => detailItem && i.key === detailItem.key); const next = filtered[index + direction]; if (next) showDetail(next.key); }
  $('detail-close').addEventListener('click', closeDetail);
  $('detail-prev').addEventListener('click', () => moveDetail(-1)); $('detail-next').addEventListener('click', () => moveDetail(1));
  $('detail-dialog').addEventListener('close', () => { document.body.classList.remove('modal-open'); if (detailObjectUrl) { URL.revokeObjectURL(detailObjectUrl); detailObjectUrl = null; } if (!ignoreClose) { state.item = ''; saveHash(); } if (opener && document.contains(opener)) opener.focus(); });
  $('detail-dialog').addEventListener('click', event => { if (event.target !== $('detail-dialog')) return; const r = event.target.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeDetail(); });
  $('prompt-choice').addEventListener('change', event => setPrompt(data.promptMap.get(event.target.value)));
  $('copy-prompt').addEventListener('click', async () => toast(await copyText(selectedPrompt && selectedPrompt.text) ? 'Промпт скопирован' : 'Выделите и скопируйте текст промпта вручную'));
  $('copy-path').addEventListener('click', async () => { if (!detailImage) return; const url = new URL(detailImage.file, location.href); const text = url.protocol === 'file:' ? decodeURIComponent(url.pathname) : url.href; toast(await copyText(text) ? 'Путь к изображению скопирован' : 'Не удалось скопировать путь'); });
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voiceButton = $('voice-search'), voiceStatus = $('voice-status');
  let recognition = null, listening = false;
  function voiceMessage(message) {
    voiceStatus.textContent = message;
    toast(message);
  }
  if (!SpeechRecognition) {
    voiceButton.title = 'Голосовой поиск не поддерживается этим браузером';
    voiceButton.addEventListener('click', () => voiceMessage('Голосовой поиск не поддерживается этим браузером. Попробуйте Chrome или Edge.'));
  } else {
    recognition = new SpeechRecognition();
    recognition.lang = 'ru-RU';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onstart = () => {
      listening = true; voiceButton.classList.add('listening');
      voiceButton.setAttribute('aria-pressed','true');
      voiceMessage('Слушаю… Назовите сюжет или тему.');
    };
    recognition.onresult = event => {
      const transcript = event.results[event.resultIndex][0].transcript.trim();
      if (!transcript) return;
      clearTimeout(searchTimer);
      patch({ q: transcript, book: '', folder: '', theme: '', series: '', view: 'images' });
      voiceMessage('Поиск: ' + transcript);
    };
    recognition.onerror = event => {
      if (event.error !== 'aborted') voiceMessage(event.error === 'not-allowed' ? 'Разрешите доступ к микрофону в настройках браузера.' : 'Не удалось распознать речь. Попробуйте ещё раз.');
    };
    recognition.onend = () => {
      listening = false; voiceButton.classList.remove('listening');
      voiceButton.setAttribute('aria-pressed','false');
    };
    voiceButton.setAttribute('aria-pressed','false');
    voiceButton.addEventListener('click', () => {
      if (listening) { recognition.stop(); return; }
      try { recognition.start(); } catch (_) { voiceMessage('Не удалось запустить микрофон.'); }
    });
  }
  $('search-form').addEventListener('submit', event => { event.preventDefault(); clearTimeout(searchTimer); patch({ q: $('search').value }); });
  $('search').addEventListener('input', event => { clearTimeout(searchTimer); const value = event.target.value; searchTimer = setTimeout(() => patch(value.trim() ? { q: value, book: '', folder: '', theme: '', series: '' } : { q: value }), 130); });
  $('clear-search').addEventListener('click', () => { patch({ q: '' }); $('search').focus(); });
  $('book-search').addEventListener('input', renderBooks);
  $('mobile-menu')?.addEventListener('click', renderBooks);
  $('theme').addEventListener('change', event => patch({ theme: event.target.value })); $('series').addEventListener('change', event => patch({ series: event.target.value })); $('sort').addEventListener('change', event => patch({ sort: event.target.value }));
  for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => patch({ view: button.dataset.view }));
  const sectionMenu = $('section-menu');
  const sectionButtons = [...document.querySelectorAll('[data-menu-section]')];
  const sectionLabels = { prophecies: 'Пророчества Библии', bible: 'Библия', conflict: 'Великая борьба' };
  const sectionHeading = $('section-heading');
  const testamentShortcuts = $('testament-shortcuts');
  function closeSectionMenu() {
    sectionMenu.hidden = true;
    sectionButtons.forEach(button => button.setAttribute('aria-expanded', 'false'));
  }
  function fillSectionMenu(section, testament = '') {
    sectionMenu.replaceChildren();
    if (sectionHeading) sectionHeading.textContent = testament ? 'Библия · ' + testament : sectionLabels[section];
    if (testamentShortcuts) {
      testamentShortcuts.hidden = section !== 'bible';
      testamentShortcuts.querySelectorAll('[data-testament-shortcut]').forEach(button => {
        const active = button.dataset.testamentShortcut === testament;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    }
    const heading = el('div', 'section-menu-heading', testament ? 'Библия · ' + testament : sectionLabels[section]);
    sectionMenu.append(heading);
    if (section === 'bible' && !testament) {
      for (const label of ['Старый Завет', 'Новый Завет']) {
        const button = el('button', 'section-subsection', label);
        button.type = 'button'; button.addEventListener('click', () => fillSectionMenu('bible', label));
        sectionMenu.append(button);
      }
      return;
    }
    if (testament) {
      const back = el('button', 'section-menu-back', '← Все разделы Библии'); back.type = 'button';
      back.addEventListener('click', () => fillSectionMenu('bible'));
      sectionMenu.append(back);
    }
    const books = BOOKS.filter(book => section === 'prophecies'
      ? book.testament === 'Пророчества Библии'
      : section === 'conflict'
        ? book.testament === 'Великая борьба'
        : book.testament === 'Библия · ' + testament);
    const list = el('div', 'section-book-list');
    const counts = L.bookCounts(data.images, { ...state, book: '', folder: '' });
    for (const book of books) {
      const button = el('button', 'section-book', book.name);
      button.type = 'button';
      if (counts[book.name] != null) button.append(el('span', 'count', format(counts[book.name])));
      button.addEventListener('click', () => {
        closeSectionMenu();
        patch({ book: book.name, folder: '', q: '', theme: '', series: '', view: 'images' });
      });
      list.append(button);
    }
    sectionMenu.append(list);
  }
  for (const button of sectionButtons) button.addEventListener('click', () => {
    const section = button.dataset.menuSection;
    const sameOpen = !sectionMenu.hidden && sectionMenu.dataset.section === section;
    if (sameOpen) { closeSectionMenu(); return; }
    sectionMenu.dataset.section = section;
    sectionButtons.forEach(item => item.setAttribute('aria-expanded', String(item === button)));
    fillSectionMenu(section);
    sectionMenu.hidden = false;
  });
  if (testamentShortcuts) testamentShortcuts.addEventListener('click', event => {
    const button = event.target.closest('[data-testament-shortcut]');
    if (!button) return;
    fillSectionMenu('bible', button.dataset.testamentShortcut);
    sectionMenu.dataset.section = 'bible';
    sectionMenu.hidden = false;
    sectionButtons.forEach(item => item.setAttribute('aria-expanded', String(item.dataset.menuSection === 'bible')));
  });
  document.addEventListener('pointerdown', event => {
    const target = event.target instanceof Element ? event.target : null;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const insideMenu = !!target && sectionMenu.contains(target) || path.includes(sectionMenu);
    const insideNavigation = !!target && !!target.closest('.section-nav') || path.some(node => node instanceof Element && node.matches('.section-nav'));
    const insideTestamentShortcuts = !!testamentShortcuts && (!!target && testamentShortcuts.contains(target) || path.includes(testamentShortcuts));
    if (!sectionMenu.hidden && !insideNavigation && !insideMenu && !insideTestamentShortcuts) closeSectionMenu();
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeSectionMenu(); });

  for (const button of document.querySelectorAll('[data-section]')) {
    button.addEventListener('click', () => {
      const key = button.dataset.section;
      const parts = key.split('/');
      for (let i = 1; i <= parts.length; i++) expandedGroups.add(parts.slice(0, i).join('/'));
      renderBooks();
      const list = $('book-list');
      const target = [...list.querySelectorAll('[data-branch-key]')].find(n => n.dataset.branchKey === key);
      if (!target) {
        patch({ q: '', book: '', folder: '', theme: '', series: '' });
        const fresh = [...list.querySelectorAll('[data-branch-key]')].find(n => n.dataset.branchKey === key);
        if (fresh) { fresh.open = true; list.scrollTop += fresh.getBoundingClientRect().top - list.getBoundingClientRect().top; }
        return;
      }
      target.open = true;
      list.scrollTop += target.getBoundingClientRect().top - list.getBoundingClientRect().top;
    });
  }
  $('reset-sidebar').addEventListener('click', () => patch({ book: '', folder: '' }));
  const allCatalogButton = $('sidebar-all-catalog');
  if (allCatalogButton) allCatalogButton.addEventListener('click', () => {
    $('book-search').value = '';
    if (sectionHeading) sectionHeading.textContent = 'Каталог картин';
    if (testamentShortcuts) testamentShortcuts.hidden = true;
    closeSectionMenu();
    patch({ q: '', book: '', folder: '', theme: '', series: '', view: 'images' });
  });
  for (const homeLink of document.querySelectorAll('.sidebar-brand,.mobile-home-link')) homeLink.addEventListener('click', event => {
    event.preventDefault();
    expandedGroups.clear();
    $('book-search').value = '';
    if (sectionHeading) sectionHeading.textContent = 'Каталог картин';
    if (testamentShortcuts) testamentShortcuts.hidden = true;
    closeSectionMenu();
    patch({ q: '', book: '', folder: '', theme: '', series: '', view: 'images' });
  });
  $('reset-all').addEventListener('click', () => { $('book-search').value = ''; patch({ ...L.DEFAULT_STATE, view: state.view }); });
  $('load-more').addEventListener('click', () => { limit += pageSize; renderGrid(true); });

  document.addEventListener('keydown', event => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if ($('detail-dialog').open) { if (!typing && event.key === 'ArrowLeft') { event.preventDefault(); moveDetail(-1); } if (!typing && event.key === 'ArrowRight') { event.preventDefault(); moveDetail(1); } return; }
    if (!typing && event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) { event.preventDefault(); $('search').focus(); }
  });
  window.addEventListener('hashchange', () => { state = L.parseHash(location.hash); limit = pageSize; render(); if (state.item) showDetail(state.item, null, true); else if ($('detail-dialog').open) { ignoreClose = true; closeDetail(); ignoreClose = false; } });
  render();
  if (state.item) showDetail(state.item, null, true);
})();
