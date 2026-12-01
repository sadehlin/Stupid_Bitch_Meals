'use strict';
const fs=require('node:fs');
const files=['index.html','manifest.json','sw.js','healthy.css','healthy.js','legacy-meals.js','spouses.css','spouses.js','sync.js'];
const rawUrl=process.env.HOUSEHOLD_SYNC_URL||'';
const key=process.env.HOUSEHOLD_SYNC_PUBLISHABLE_KEY||'';
let config=null;
if(rawUrl||key) {
  let url;
  try {url=new URL(rawUrl);} catch {throw Error('HOUSEHOLD_SYNC_URL must be a valid hosted Supabase origin.');}
  if(url.protocol!=='https:'||!/^[-a-z0-9]+\.supabase\.co$/.test(url.hostname)||url.username||url.password||url.pathname!=='/'||url.search||url.hash||url.port){
    throw Error('HOUSEHOLD_SYNC_URL must be a hosted Supabase HTTPS origin.');
  }
  if(!/^sb_publishable_[\w-]{20,}$/.test(key))throw Error('Use a Supabase publishable key, not a secret or service-role key.');
  config={url:url.origin,key};
}
fs.rmSync('public',{recursive:true,force:true});
fs.mkdirSync('public',{recursive:true});
for(const f of files)fs.copyFileSync(f,'public/'+f);
fs.writeFileSync('public/spouses-config.js','globalThis.STUPID_SPOUSES_SYNC = '+JSON.stringify(config)+';\n');
if(config){
  fs.mkdirSync('public/vendor');
  fs.copyFileSync('node_modules/@supabase/supabase-js/dist/umd/supabase.js','public/vendor/supabase.js');
  const p='public/index.html';
  fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('<script src="/sync.js" defer>', '<script src="/vendor/supabase.js" defer></script>\n<script src="/sync.js" defer>'));
}
