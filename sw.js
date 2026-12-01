'use strict';
const CACHE='sbm-spouses-v2';
const SHELL=['/','/index.html','/manifest.json','/healthy.css','/healthy.js','/legacy-meals.js','/spouses.css','/spouses.js','/sync.js','/spouses-config.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL))));
// Never cache household records. They are fetched from a different, authenticated origin.
self.addEventListener('fetch',e=>{
  if(e.request.method==='GET'&&new URL(e.request.url).origin===location.origin)
    e.respondWith(fetch(e.request).catch(()=>caches.open(CACHE).then(cache=>cache.match(e.request))));
});
