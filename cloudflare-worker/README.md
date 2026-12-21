# Cloudflare download worker

This Worker resolves a file inside the public Yandex Disk folder and streams it back as an attachment. It does not store or copy the catalog files.

## Publish from Cloudflare Dashboard

1. Sign in to Cloudflare and open **Workers & Pages**.
2. Create a Worker named `bible-catalog-download`.
3. Replace the starter code with `src/index.js`.
4. In Worker settings, add the text variable `PUBLIC_KEY` with value `https://disk.yandex.ru/d/a_HSmVrwqDeBdg`.
5. Deploy, then copy the `*.workers.dev` URL.
6. Add that URL to the catalog setting `window.CATALOG_DOWNLOAD_WORKER_URL` in `index.html` and `mobile.html`.

The endpoint accepts `GET ?path=/path/inside/public/folder&filename=name.png`. It resolves a fresh Yandex download link per click and streams the response; no Yandex OAuth token is used.

The free Workers plan currently documents a limit of 100,000 requests per day and no separate egress charge. Cloudflare may change plan limits.
