/* 圆盘注塑机齿轮比计算 · 离线缓存
   策略：页面导航一律优先返回缓存，保证断网或访问凭据过期时仍能秒开；
        联网时后台静默刷新缓存副本（只接受 200 + 同源 HTML，绝不把 403 错误页写进缓存）。
        其余静态资源缓存优先、未命中回源并回填。 */
const VERSION = 'gear-ratio-v5';
const SCOPE = self.registration.scope;
const CORE = [
  SCOPE,
  SCOPE + 'index.html',
  SCOPE + 'manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      /* 页面本体必须装成功，否则整次安装作废、旧版本继续服役（宁可旧不可无） */
      .then((cache) => cache.add(SCOPE + 'index.html')
        .then(() => Promise.all(
          CORE.filter((u) => u !== SCOPE + 'index.html')
              .map((url) => cache.add(url).catch(() => null))
        ))
      )
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    /* 只有新缓存确实装好了才清理旧版本，避免升级瞬间断网把唯一副本删掉 */
    caches.open(VERSION)
      .then((c) => c.keys())
      .then((keys) => {
        if (keys.length < 2) return null;   // 新缓存不完整：保留旧缓存兜底
        return caches.keys().then((all) => Promise.all(
          all.filter((k) => k !== VERSION).map((k) => caches.delete(k))
        ));
      })
      .then(() => self.clients.claim())
  );
});

/* 只有真正的页面本体才允许写回缓存：状态 200、同源 basic、内容确实是 HTML */
function isCacheablePage(res) {
  if (!res || res.status !== 200 || res.type !== 'basic') return false;
  const ct = res.headers.get('content-type') || '';
  return ct.indexOf('text/html') !== -1;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match(SCOPE + 'index.html').then((hit) => {
        /* 有缓存先给缓存，保证秒开；同时后台尝试更新，失败（断网 / 凭据过期）静默忽略 */
        const refresh = fetch(req).then((res) => {
          if (isCacheablePage(res)) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(SCOPE + 'index.html', copy)).catch(() => {});
          }
          return res;
        }).catch(() => null);

        if (hit) { event.waitUntil(refresh); return hit; }
        return refresh.then((res) => res || caches.match(SCOPE));
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => hit);
    })
  );
});
