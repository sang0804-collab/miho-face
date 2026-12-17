'use strict';

// Scope the cache to this directory, even when several apps share one origin.
const ROOT = self.registration.scope;
const PREFIX = 'miho:' + encodeURIComponent(ROOT) + ':';
const CACHE = PREFIX + 'v15';
const local = name => new URL(name, ROOT).href;
const HOME = local('index.html');
const ASSETS = new Set(['manifest.webmanifest','icon.svg','a23-video.js'].map(local));

async function download(url) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 6000);
  try {
    const res = await fetch(url, {cache:'no-store', signal:abort.signal});
    const type = res.headers.get('Content-Type') || '';
    const finalUrl = new URL(res.url);
    if (res.status !== 200 || ![ROOT, url].includes(finalUrl.href)) {
      throw new Error('Unexpected response for ' + url);
    }
    // Do not replace the working copy with a login page or an HTTP 200 error page.
    if (url === HOME) {
      const html = await res.clone().text();
      if (!type.includes('text/html') || !html.includes('id="portrait"') || !html.includes('</html>')) {
        throw new Error('Invalid Miho page');
      }
    } else if (url.endsWith('.webmanifest')) {
      if (!(await res.clone().json()).start_url) throw new Error('Invalid manifest');
    } else if (url.endsWith('/a23-video.js')) {
      const js = await res.clone().text();
      if (!/(javascript|ecmascript)/i.test(type) || !js.includes('A23_VIDEO_V1')) {
        throw new Error('Invalid video script');
      }
    } else if (!type.startsWith('image/')) {
      throw new Error('Invalid icon');
    }
    // A static host may redirect /index.html to the directory's canonical URL.
    return res.redirected ? new Response(res.body, {headers:res.headers}) : res;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const previous = (await caches.keys()).filter(k => k.startsWith(PREFIX) && k !== CACHE);
    const cache = await caches.open(CACHE);
    // If connectivity drops mid-update, preserve the last working icons and
    // manifest. Do not replace a working installation with a partial one.
    await Promise.all([HOME, ...ASSETS].map(async url => {
      let response;
      try {
        response = await download(url);
      } catch (error) {
        if (url === HOME) throw error;
        response = await cache.match(url);
        for (const cacheName of previous) {
          if (response) break;
          response = await caches.match(url, {cacheName});
        }
        if (!response) {
          if (previous.length) throw error;
          // On first use the self-contained HTML also works without icons.
          return;
        }
      }
      await cache.put(url, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)));
  })());
});

// Always check the server on launch. HTML-only releases need no version bump.
async function networkFirst(url) {
  const cache = await caches.open(CACHE);
  try {
    const response = await download(url);
    try { await cache.put(url, response.clone()); }
    catch (error) { console.warn('미호 캐시 저장 실패', error); }
    return response;
  } catch (error) {
    const saved = await cache.match(url);
    if (saved) return saved;
    throw error;
  }
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  if (event.request.mode === 'navigate' && (url.href === ROOT || url.href === HOME)) {
    event.respondWith(networkFirst(HOME));
  } else if (ASSETS.has(url.href)) {
    event.respondWith(networkFirst(url.href));
  }
});

// A home-screen launch can resume an existing window without navigating.
self.addEventListener('message', event => {
  if (event.data !== 'miho:check' || !event.source) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const old = await cache.match(HOME);
    const latest = await networkFirst(HOME);
    if (old && (await old.text()) !== (await latest.text())) {
      event.source.postMessage('miho:updated');
    }
  })());
});
