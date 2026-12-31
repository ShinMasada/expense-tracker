import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  esbuild: { jsx: 'automatic' },
  plugins: [{
    name: 'outlay-service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const assets = Object.keys(bundle).filter((name) => /\.(?:js|css|woff2)$/.test(name));
      const revision = createHash('sha256').update(assets.join(',')).digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `
          const cacheName = 'outlay-' + ${JSON.stringify(revision)};
          const assets = ${JSON.stringify(['./index.html', './manifest.webmanifest', './icons/outlay.svg', './icons/outlay-192.png', './icons/outlay-512.png', ...assets.map((name) => './' + name)])};
          self.addEventListener('install', (event) => {
            event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(assets)));
          });
          self.addEventListener('activate', (event) => {
            event.waitUntil(caches.keys().then((keys) => Promise.all(
              keys.filter((key) => key.startsWith('outlay-') && key !== cacheName).map((key) => caches.delete(key))
            )));
          });
          self.addEventListener('fetch', (event) => {
            if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
            if (event.request.mode === 'navigate') {
              event.respondWith(fetch(event.request).catch(() =>
                caches.open(cacheName).then((cache) => cache.match('./index.html'))
              ));
            } else {
              event.respondWith(caches.open(cacheName).then((cache) =>
                cache.match(event.request).then((cached) => cached || fetch(event.request))
              ));
            }
          });
        `,
      });
    },
  }],
});
