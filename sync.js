(() => {
  'use strict';
  const STORE_KEY = 'stupid-spouses-household-v1';
  const AUTH_KEY = 'stupid-spouses-household-auth-v1';
  const FIELDS = 'id,kind,title,note,event_date,start_time,end_time,assigned_to,done,created_at,revision';
  const table = 'ss_household_items';
  let client = null;
  let mode = 'local'; // keep staged device-only/free of remote dependencies
  let householdId = null;
  let currentUser = null;
  let pendingUser = null;
  let epoch = 0;
  let refreshId = 0;
  let onChange = () => {};
  let status = 'Device-only mode';
  let syncReady = false;
  let storageError = false;
  const snapshot = () => ({mode,status,syncReady,storageError});
  function localRead() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const rows = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(rows)) throw new Error('Invalid device-only data');
      storageError = false;
      return rows;
    } catch {
      storageError = true;
      return [];
    }
  }
  function localWrite(rows) {
    if (storageError) throw Error('The existing device-only data could not be read. Nothing was overwritten.');
    try { localStorage.setItem(STORE_KEY, JSON.stringify(rows)); }
    catch { throw Error('This browser could not save the change. Nothing was saved.'); }
  }
  function announce(rows = []) { onChange(rows, snapshot()); }
  function disconnect(nextMode='local', message='Device-only mode') {
    epoch++; refreshId++; householdId = null; currentUser = null; pendingUser = null; mode = nextMode; status = message;
    announce(mode === 'local' ? localRead() : []);
  }
  async function load() {
    if (mode === 'local') { announce(localRead()); return; }
    const stamp = epoch, run = ++refreshId;
    const savedId = householdId;
    if (!savedId) return;
    const rows = [];
    for (let offset=0;;offset+=250){
      const {data,error} = await client.from(table).select(FIELDS).eq('household_id',savedId).order('created_at').order('id').range(offset,offset+249);
      if (stamp!==epoch || run!==refreshId) return;
      if (error) throw new Error('Couldn’t refresh the shared household.');
      rows.push(...data);
      if(data.length<250) break;
    }
    if (stamp===epoch && run===refreshId) announce(rows);
  }
  async function useSession(session) {
    if (!session) { if(mode!=='local') disconnect(); return; }
    if ((session.user.id === currentUser && mode === 'shared') || session.user.id === pendingUser) return;
    // Clear private content immediately on any account change.
    disconnect('connecting', 'Checking your household access…');
    pendingUser=session.user.id;
    const stamp = epoch;
    const {data,error} = await client.from('ss_household_members').select('household_id').eq('user_id',session.user.id).maybeSingle();
    if(stamp!==epoch) return;
    if (error || !data) {
      disconnect('unavailable',error ? 'Couldn’t verify household access.' : 'This account is not paired to a household.');
      return;
    }
    householdId = data.household_id; currentUser = session.user.id; pendingUser=null; mode = 'shared'; status = 'Private household sync';
    try { await load(); } catch { if(stamp===epoch) disconnect('unavailable','Couldn’t load the shared household.'); }
  }
  async function init(callback) {
    onChange = callback;
    window.addEventListener('storage',event=>{if(event.key===STORE_KEY&&mode==='local') void load();});
    const config = globalThis.STUPID_SPOUSES_SYNC;
    syncReady = Boolean(config?.url && /^sb_publishable_[\w-]+$/.test(config?.key ?? '') && globalThis.supabase?.createClient);
    if (!syncReady) { announce(localRead()); return; }
    client = globalThis.supabase.createClient(config.url, config.key, {
      auth:{storageKey:AUTH_KEY,autoRefreshToken:true,persistSession:true,detectSessionInUrl:false}
    });
    disconnect('connecting','Checking for a household session…');
    const {data,error} = await client.auth.getSession();
    if(error){disconnect('unavailable','Couldn’t start household sign-in.');return;}
    if(data.session) await useSession(data.session); else disconnect();
    client.auth.onAuthStateChange((event, session) => {
      // Supabase auth callbacks must not await other SDK operations.
      if (event==='INITIAL_SESSION' || event==='TOKEN_REFRESHED') return;
      setTimeout(() => { if (event==='SIGNED_OUT') disconnect(); else if(session) void useSession(session); },0);
    });
    setInterval(()=>{if(mode==='shared' && !document.hidden) void load().catch(()=>{});},15000);
    window.addEventListener('focus',()=>{if(mode==='shared') void load().catch(()=>{});});
  }
  async function signIn(email,password) {
    const {data,error} = await client.auth.signInWithPassword({email,password});
    if(error || !data.session) throw new Error('Sign-in failed. Check your household email and password.');
    await useSession(data.session);
  }
  async function signOut() {
    disconnect('connecting','Signing out…');
    try {
      const {error} = await client.auth.signOut({scope:'local'});
      if(error) throw error;
      if(mode!=='local') disconnect();
    } catch { disconnect('unavailable','Couldn’t finish signing out. Private items are hidden; try again.'); }
  }
  async function mutate(action, row, changes={}) {
    if (mode === 'local') {
      const rows=localRead();
      if (storageError) throw Error('The stored list could not be read. Nothing was overwritten.');
      const index=rows.findIndex(r=>r.id===row.id);
      if(action==='create'){
        rows.push({...row,revision:1,created_at:new Date().toISOString()});
      }else if(index!==-1 && rows[index].revision===row.revision){
        if(action==='update') rows[index]={...rows[index],...changes,revision:row.revision+1};
        else rows.splice(index,1);
      }else{
        announce(rows);
        throw Error('This item just changed. The list was refreshed; try again.');
      }
      localWrite(rows); announce(rows); return;
    }
    if (mode !== 'shared' || !householdId) throw new Error('Sign in to the paired household before changing private items.');
    const savedId=householdId, stamp=epoch;
    let request;
    if(action==='create') request=client.from(table).insert({...row,household_id:savedId}).select('id');
    if(action==='update') request=client.from(table).update(changes).eq('household_id',savedId).eq('id',row.id).eq('revision',row.revision).select('id');
    if(action==='delete') request=client.from(table).delete().eq('household_id',savedId).eq('id',row.id).eq('revision',row.revision).select('id');
    const {data,error}=await request;
    if(stamp!==epoch) return;
    if(error) throw Error('Couldn’t save the change to your shared household.');
    if(!data?.length){
      await load().catch(()=>{});
      throw Error('This item was updated elsewhere. Refresh and try again.');
    }
    try { await load(); } catch { throw Error('Your change was saved, but the list didn’t refresh. Use Refresh.'); }
  }
  globalThis.spouseStore = {init, snapshot, load, signIn, signOut, mutate};
})();
