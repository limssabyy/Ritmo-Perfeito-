// Mude VERSION sempre que alterar arquivos da interface.
const VERSION = 'v6';
// O escopo distingue caches de cópias em outras pastas deste domínio.
const PREFIX = 'pwa-minima:' + self.registration.scope + ':';
const CACHE_NAME = PREFIX + VERSION;
// Inclua aqui novos arquivos usados pela interface offline.
const ASSETS = [
  './',
  './index.html',
  './app.css',
  './app.js',
  './musicas.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];
const ALLOWED_URLS = new Set(ASSETS.map(path => new URL(path, self.location.href).href));

self.addEventListener('install', (evento) => {
  evento.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)));
  self.skipWaiting();   // a versão nova assume sem esperar fechar todas as abas
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes.filter(nome => nome.startsWith(PREFIX) && nome !== CACHE_NAME)
      .map(nome => caches.delete(nome)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (evento) => {
  const url = new URL(evento.request.url);
  // Parâmetros da URL não alteram a página estática deste exemplo.
  url.search = '';
  url.hash = '';
  if (evento.request.method !== 'GET' || !ALLOWED_URLS.has(url.href)) return;
  evento.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const salvo = await cache.match(url.href);
    return salvo ?? fetch(evento.request);
  })());
});
