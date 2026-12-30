// Guarda a tela do caixa para ela abrir mesmo sem internet. A API nunca passa por aqui:
// vendas sem conexão ficam na fila do próprio caixa, que sabe reenviar sem duplicar.
const CACHE = 'balcao-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  // Primeiro a rede, para pegar sempre a versão nova; sem ela, o que estiver guardado.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(event.request, copy)));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        // Endereço do caixa ainda não visitado: abre a página inicial guardada.
        return (await caches.match('/')) ?? Response.error();
      }),
  );
});
