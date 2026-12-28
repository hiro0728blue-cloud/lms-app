importScripts('store.js?v=10'); // 更新時は番号を上げる(古い内容が使われるのを防ぐ)

const CACHE = 'shell-v10';
const SHELL = ['./', 'style.css', 'config.js', 'store.js', 'app.js', 'manifest.webmanifest', 'icon-192.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

// 通信できるときは最新、できないときは保存済みの画面を出す
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
      }
      return res;
    } catch (err) {
      const hit = await caches.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let msg;
    try {
      msg = await Store.decode(e.data.arrayBuffer());
    } catch (err) {
      msg = { at: Date.now(), title: '通知を読み取れませんでした', lines: ['LMSを確認してください。', `原因: ${err.name} ${err.message}`] };
    }
    if (msg.v) {
      try {
        await Store.save(msg);
      } catch (err) {
        msg.lines = [...msg.lines, `(アプリに保存できませんでした: ${err.name} ${err.message})`];
      }
    }
    const icons = { icon: 'icon-192.png', badge: 'badge-96.png' };
    if (msg.lines.length) {
      const title = msg.title || 'LMSに更新があります';
      await self.registration.showNotification(title, { ...icons, body: msg.lines.join('\n'), tag: 'news-' + (msg.file?.key || msg.at), data: msg.file && '#item-' + msg.file.key.split(':')[0] });
    } else {
      // Androidの決まりで、受信したら必ず何か表示する必要がある。音は鳴らさない
      await self.registration.showNotification('課題一覧を更新しました', { ...icons, tag: 'sync', silent: true });
    }
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage('updated');
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const view = e.notification.data || (e.notification.tag.startsWith('news-') ? '#news' : '#tasks');
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) {
      open.postMessage(view);
      return open.focus();
    }
    return self.clients.openWindow('./' + view);
  })());
});
