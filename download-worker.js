/* Same-origin download bridge for public Yandex Disk files. */
'use strict';

const PUBLIC_KEY = 'https://disk.yandex.ru/d/a_HSmVrwqDeBdg';

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const requestUrl = new URL(event.request.url);
  const route = new URL('__yandex-download', self.registration.scope);
  if (requestUrl.origin !== self.location.origin || requestUrl.pathname !== route.pathname) return;
  event.respondWith(downloadFile(requestUrl));
});

async function downloadFile(url) {
  try {
    const path = url.searchParams.get('path');
    const filename = url.searchParams.get('filename') || 'Файл';
    if (!path || path[0] !== '/') return new Response('Не указан путь к файлу.', {status:400});

    const apiUrl = 'https://cloud-api.yandex.net/v1/disk/public/resources/download?' +
      new URLSearchParams({public_key:PUBLIC_KEY, path});
    const apiResponse = await fetch(apiUrl, {mode:'cors', cache:'no-store'});
    if (!apiResponse.ok) throw new Error('Yandex API ' + apiResponse.status);
    const result = await apiResponse.json();
    if (!result.href) throw new Error('Yandex did not return a download link');

    const fileResponse = await fetch(result.href, {mode:'cors', cache:'no-store'});
    if (!fileResponse.ok) throw new Error('Yandex file ' + fileResponse.status);
    const asciiName = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'download';
    const headers = new Headers({
      'Content-Type': fileResponse.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="' + asciiName + '"; filename*=UTF-8\'\'' + encodeURIComponent(filename),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    return new Response(fileResponse.body, {status:200, headers});
  } catch (error) {
    return new Response('Скачивание с Яндекс.Диска не удалось: ' + (error.message || error), {
      status:502,
      headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}
    });
  }
}
