const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '_каталог');
const source = fs.readFileSync(path.join(dir, 'data.js'), 'utf8');
const catalog = JSON.parse(source.slice(source.indexOf('{')).trim().replace(/;$/, ''));
const chunkSize = 64;
const chunkDir = path.join(dir, 'prompt-texts');
fs.mkdirSync(chunkDir, { recursive: true });
for (let offset = 0; offset < catalog.prompts.length; offset += chunkSize) {
  const chunk = offset / chunkSize;
  const entries = catalog.prompts.slice(offset, offset + chunkSize);
  const texts = Object.fromEntries(entries.map(prompt => [prompt.key, prompt.text || '']));
  fs.writeFileSync(path.join(chunkDir, chunk + '.js'),
    'window.catalogPromptChunks[' + chunk + '] = ' + JSON.stringify(texts) + ';\n');
  for (const prompt of entries) {
    prompt.excerpt = (prompt.text || '').slice(0, 180);
    prompt.text_chunk = chunk;
    delete prompt.text;
  }
}
fs.writeFileSync(path.join(dir, 'catalog-index.js'),
  'window.CATALOG_DATA = ' + JSON.stringify(catalog) + ';\n');

const logic = require(path.join(dir, 'logic.js'));
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const firstCards = logic.sortItems(catalog.images, 'number').slice(0, 6);
const starter = firstCards.map((item, index) => [
  '<article class="card">',
  '<div class="card-open"><img ' + (index >= 3 ? 'loading="lazy" ' : '') +
    'src="' + escapeHtml(item.thumb) + '?v=20261222-14" alt=""></div>',
  '<div class="card-body"><p class="card-title">' + escapeHtml(item.title) + '</p></div>',
  '</article>'
].join('')).join('\n        ');

for (const name of ['index.html', 'mobile.html']) {
  const file = path.join(__dirname, name);
  const html = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, html.replace(
    /<div id="grid" class="gallery-grid">[\s\S]*?<\/div>(?=\s*<(?:div|p)[^>]*id="empty-state")/,
    '<div id="grid" class="gallery-grid" aria-busy="true">\n        ' + starter + '\n      </div>'
  ));
}
