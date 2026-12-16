const CACHE = 'shiji-v10';
const EXPORT_CACHE = 'shiji-export';
const SHELL = ['./', './manifest.webmanifest', './icon.svg', './icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key !== CACHE && key !== EXPORT_CACHE)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 备份下载：页面先把 ZIP 放进 Cache，这里用 attachment 头响应当前同源 URL。
  // 下载器经常会先发 HEAD 或 Range 请求，统一在这里处理。
  if (url.pathname.includes('/__export__/')) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return;
    event.respondWith(
      caches.open(EXPORT_CACHE).then(async (cache) => {
        const cached = await cache.match(request.url);
        if (!cached) {
          return new Response('备份文件已过期，请重新导出。', {
            status: 404,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }

        const headers = new Headers(cached.headers);
        headers.set('Accept-Ranges', 'bytes');
        if (request.method === 'HEAD') {
          return new Response(null, { status: 200, headers });
        }

        const range = request.headers.get('range');
        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (match) {
            const buffer = await cached.clone().arrayBuffer();
            const total = buffer.byteLength;
            let start = match[1] ? Number(match[1]) : 0;
            let end = match[2] ? Number(match[2]) : total - 1;
            if (Number.isNaN(start) || Number.isNaN(end) || start > end) {
              return new Response(null, { status: 416, headers });
            }
            start = Math.max(0, start);
            end = Math.min(total - 1, end);
            if (start >= total) {
              headers.set('Content-Range', `bytes */${total}`);
              return new Response(null, { status: 416, headers });
            }
            const slice = buffer.slice(start, end + 1);
            headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
            headers.set('Content-Length', String(slice.byteLength));
            return new Response(slice, { status: 206, headers });
          }
        }

        return new Response(cached.body, { status: 200, headers });
      }),
    );
    return;
  }

  if (request.method !== 'GET') return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('./', copy));
          return response;
        })
        .catch(() => caches.match('./')),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
