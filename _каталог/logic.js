(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CatalogLogic = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';
  const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
  const DEFAULT_STATE = Object.freeze({ view: 'images', q: '', book: '', folder: '', theme: '', series: '', sort: 'number', item: '' });
  function normalize(value) { return String(value == null ? '' : value).normalize('NFC').toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' '); }
  const stopWords = new Set(['найди','найдите','покажи','покажите','картину','картины','картинки','картинка','про','где','мне','пожалуйста','на','в','и','о','об','из','как','во','со','к','ко','с','за','по','библии']);
  function words(query) {
    return normalize(query).split(' ').filter(w => w && !stopWords.has(w));
  }
  function stem(word) {
    if (!/^[а-я]+$/.test(word) || word.length < 5) return word;
    return word.replace(/(иями|ями|ами|ого|ему|ому|ыми|ими|ией|иям|иях|ов|ев|ей|ая|яя|ое|ее|ые|ие|ый|ий|ой|ым|им|ых|их|ую|юю|ом|ем|ах|ях|ам|ям|ы|и|а|я|у|ю|е|о)$/u, '') || word;
  }
  const equivalents = { красн: ['чермн'], чермн: ['красн'], египет: ['египт'] };
  function wordMatches(word, text) {
    if (text.includes(word)) return true;
    const root = stem(word);
    if (root.length >= 3 && text.includes(root)) return true;
    return (equivalents[root] || []).some(alias => text.includes(alias));
  }
  function relevance(item, query) {
    const terms = words(query);
    if (!terms.length) return 0;
    const title = normalize(item.title);
    const context = normalize([item.book, item.folder, item.description].join(' '));
    return terms.reduce((n, w) => n + (wordMatches(w, title) ? 5 : wordMatches(w, context) ? 2 : 0), 0);
  }
  function prepareCatalog(data, fullText = true) {
    const promptMap = new Map((data.prompts || []).map(p => [p.key, p]));
    const images = (data.images || []).map(item => {
      const linked = (item.prompt_keys || []).map(k => promptMap.get(k)).filter(Boolean);
      return { ...item, tags: item.tags || [], _metaSearch: normalize([item.download_name, item.title, item.book, item.folder, item.reference, item.description].join(' ')), _search: fullText ? normalize([item.download_name, item.title, item.book, item.folder, item.reference, item.series, item.description, ...(item.tags || []), ...(fullText ? linked.map(p => p.text) : [])].join(' ')) : '' };
    });
    const prompts = (data.prompts || []).map(item => ({ ...item, tags: item.tags || [], _metaSearch: normalize([item.download_name, item.title, item.book, item.folder, item.reference].join(' ')), _search: fullText ? normalize([item.download_name, item.title, item.book, item.folder, item.reference, item.series, item.text, ...(item.tags || [])].join(' ')) : '' }));
    return { ...data, images, prompts, promptMap: new Map(prompts.map(p => [p.key, p])), imageMap: new Map(images.map(p => [p.key, p])) };
  }
  function matches(item, state, options) {
    const opts = options || {};
    if (!opts.ignoreBook && state.book && item.book !== state.book) return false;
    if (!opts.ignoreBook && state.folder && !(item.folder || '').split('/').reduce((a, part, i) => a || (item.folder.split('/').slice(0, i + 1).join('/') === state.folder), false)) return false;
    if (state.series && item.series !== state.series) return false;
    if (state.theme && !(item.tags || []).includes(state.theme)) return false;
    const terms = opts.terms || words(state.q);
    if (!terms.length) return true;
    const haystack = (opts.metadataOnly ? item._metaSearch : item._search) || normalize([item.download_name, item.title, item.book, item.folder, item.reference, item.series, item.description, item.text, ...(item.tags || [])].join(' '));
    return terms.every(word => wordMatches(word, haystack));
  }
  function filterItems(items, state, options) {
    const opts = { ...options, terms: words(state.q) };
    if (opts.terms.length) {
      const focused = items.filter(item => matches(item, state, { ...opts, metadataOnly: true }));
      if (focused.length) return focused;
    }
    return items.filter(item => matches(item, state, opts));
  }
  function numericId(item) { const m = String(item.id || '').match(/\d+/); return m ? Number(m[0]) : Number.MAX_SAFE_INTEGER; }
  function sortItems(items, order, bookOrder) {
    const books = bookOrder || [];
    const rank = b => { const i = books.indexOf(b); return i < 0 ? books.length : i; };
    return items.slice().sort((a, b) => {
      let result = 0;
      if (order === 'title') result = collator.compare(a.title || '', b.title || '');
      else if (order === 'book') result = rank(a.book) - rank(b.book) || collator.compare(a.book || '', b.book || '') || numericId(a) - numericId(b);
      else result = numericId(a) - numericId(b) || collator.compare(a.id || '', b.id || '');
      return result || collator.compare(a.series || '', b.series || '') || collator.compare(a.title || '', b.title || '') || collator.compare(a.key || '', b.key || '');
    });
  }
  function bookCounts(items, state) {
    const counts = {};
    for (const item of filterItems(items, state, { ignoreBook: true })) counts[item.book || 'Без книги'] = (counts[item.book || 'Без книги'] || 0) + 1;
    return counts;
  }
  function parseHash(hash) {
    const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    const state = { ...DEFAULT_STATE };
    for (const key of ['q', 'book', 'folder', 'theme', 'series', 'item']) state[key] = params.get(key) || '';
    if (params.get('view') === 'prompts') state.view = 'prompts';
    if (['number', 'title', 'book'].includes(params.get('sort'))) state.sort = params.get('sort');
    return state;
  }
  function serializeState(state) {
    const params = new URLSearchParams();
    for (const key of Object.keys(DEFAULT_STATE)) if (state[key] && state[key] !== DEFAULT_STATE[key]) params.set(key, state[key]);
    return params.toString();
  }
  function formatBytes(bytes) {
    if (!Number.isFinite(Number(bytes))) return '';
    const value = Number(bytes);
    return value >= 1048576 ? (value / 1048576).toLocaleString('ru', { maximumFractionDigits: 1 }) + ' МБ' : Math.max(1, Math.round(value / 1024)).toLocaleString('ru') + ' КБ';
  }
  return { DEFAULT_STATE, normalize, words, relevance, prepareCatalog, matches, filterItems, sortItems, bookCounts, parseHash, serializeState, formatBytes };
});
