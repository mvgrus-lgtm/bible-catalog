(async () => {
  const params = new URLSearchParams(location.search);
  const path = params.get('path');
  const title = params.get('title') || 'Оригинал картины';
  const image = document.getElementById('original');
  const status = document.getElementById('status');
  document.title = title;
  image.alt = title;

  try {
    if (!path?.startsWith('/Картины/')) throw new Error('Invalid artwork path');
    const url = new URL('https://bible-catalog-download.8262hpnmzs.workers.dev/');
    url.searchParams.set('path', path);
    url.searchParams.set('filename', title + '.png');
    const response = await fetch(url);
    if (!response.ok) throw new Error('Original unavailable');
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    image.src = objectUrl;
    try {
      await image.decode();
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
    image.hidden = false;
    status.hidden = true;
    image.tabIndex = 0;
    image.setAttribute('role', 'button');
    image.setAttribute('aria-label', title + '. Изменить масштаб');
    image.setAttribute('aria-pressed', 'false');
    const toggleZoom = () => {
      image.setAttribute('aria-pressed', String(image.getAttribute('aria-pressed') !== 'true'));
    };
    image.addEventListener('click', toggleZoom);
    image.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggleZoom();
      }
    });
  } catch {
    status.textContent = 'Не удалось загрузить оригинал. Попробуйте обновить страницу.';
  }
})();
