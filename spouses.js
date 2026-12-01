(() => {
  'use strict';
  const byId=id=>document.getElementById(id);
  const store=globalThis.spouseStore;
  const add=(node,kind,value,cls)=>{const child=document.createElement(kind);if(value!=null)child.textContent=value;if(cls)child.className=cls;node.append(child);return child;};
  const owners={both:'Both',one:'Spouse 1',two:'Spouse 2'};
  const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
  const today=()=>{const parts=Object.fromEntries(dateFormat.formatToParts(new Date()).map(x=>[x.type,x.value]));return parts.year+'-'+parts.month+'-'+parts.day;};
  const dateAt=(s)=>new Date(s+'T12:00:00Z');
  const dateLabel=(s,style='long')=>dateAt(s).toLocaleDateString('en-US',{dateStyle:style,timeZone:'UTC'});
  const timeLabel=(s)=>{const [h,m]=s.split(':').map(Number);return (h%12||12)+':'+String(m).padStart(2,'0')+(h<12?' a.m.':' p.m.');};
  function nextDate(s,days){const d=dateAt(s);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
  let items=[];
  let mode='local';
  let focusedDate=today();
  let displayedMonth=focusedDate.slice(0,7);
  let editing=null;
  let editingProject=null;
  let busy=false;
  let previousSnapshot='';
  const activeRows=k=>items.filter(v=>v.kind===k);
  const status=byId('house-status');
  const tell=(value)=>{status.textContent=value;};
  const navigate=(key,setHash=true)=>{
    if(!['eat','shopping','calendar','tasks'].includes(key))key='eat';
    for (const nav of document.querySelectorAll('[data-board]')) {
      const active=nav.dataset.board===key;
      if(active)nav.setAttribute('aria-current','page');else nav.removeAttribute('aria-current');
      byId(nav.dataset.board).hidden=!active;
    }
    if(setHash && location.hash.slice(1)!==key) {try {history.replaceState(null,'','#'+key);} catch {location.hash=key;}}
  };
  for(const b of document.querySelectorAll('[data-board]')) b.addEventListener('click',()=>navigate(b.dataset.board));
  window.addEventListener('hashchange',()=>navigate(location.hash.slice(1),false));
  for(const b of document.querySelectorAll('.meal-tabs button[data-meal]')) b.addEventListener('click',()=>{
    for(const other of document.querySelectorAll('.meal-tabs button[data-meal]')){
      const active=b===other;
      byId(other.dataset.meal).hidden=!active;
      byId(other.dataset.meal).classList.toggle('active',active);
      other.classList.toggle('active',active);
      other.setAttribute('aria-pressed',String(active));
    }
  });
  function button(parent,label,handler,accessibleName) {
    const b=add(parent,'button',label,'btn row-button');b.type='button';
    if(accessibleName)b.setAttribute('aria-label',accessibleName);
    b.disabled=busy;
    b.addEventListener('click',handler);
    return b;
  }
  async function execute(task,success='') {
    if(busy)return false;
    busy=true;
    try { await task(); if(success)tell(success); return true; }
    catch(error) {tell(error?.message||'Couldn’t complete the change. Try again.');return false;}
    finally {busy=false;render();}
  }
  async function handleDelete(row) {
    if(!confirm('Remove “'+row.title+'”?'))return;
    const ok=await execute(()=>store.mutate('delete',row),'Removed from the '+({shop:'shopping list',event:'calendar',task:'Honey-Do List'}[row.kind])+'.');
    if(ok&&editingProject?.id===row.id)resetProjectEditor();
  }
  function renderShopping(){
    const root=byId('shopping-items');
    root.replaceChildren();
    const rows=activeRows('shop').sort((a,b)=>Number(a.done)-Number(b.done)||String(a.created_at).localeCompare(b.created_at));
    if(!rows.length){add(root,'p','Nothing extra on the list yet.','empty-house');return;}
    const list=add(root,'ul',null,'house-items');
    for(const row of rows){
      const li=add(list,'li',null,'house-row'+(row.done?' is-done':''));
      const label=add(li,'label');
      const check=add(label,'input');
      check.type='checkbox';check.checked=row.done;check.disabled=busy;
      check.addEventListener('change',()=>void execute(()=>store.mutate('update',row,{done:check.checked}),check.checked?'Marked done.':'Marked not done.'));
      const info=add(label,'span',null,'row-info');add(info,'span',row.title,'row-title');
      button(li,'Remove',()=>handleDelete(row),'Remove '+row.title);
    }
  }
  function renderProjects(){
    const root=byId('task-items');
    root.replaceChildren();
    const rows=activeRows('task').sort((a,b)=>(a.event_date||'9999').localeCompare(b.event_date||'9999')||String(a.created_at).localeCompare(b.created_at));
    const open=rows.filter(row=>!row.done);
    const completed=rows.filter(row=>row.done);
    function section(parent,projects){
      const list=add(parent,'ul',null,'house-items');
      for(const row of projects){
        const li=add(list,'li',null,'house-row project-row'+(row.done?' is-done':''));
        const info=add(li,'div',null,'row-info');
        add(info,'h4',row.title,'row-title');
        const details=['Owner: '+(owners[row.assigned_to]||owners.both)];
        if(row.event_date)details.push('Target: '+dateLabel(row.event_date,'medium'));
        add(info,'span',details.join(' · '),'line-meta');
        if(row.note){
          const note=add(info,'p',null);
          add(note,'strong','Next: ');
          note.append(document.createTextNode(row.note));
        }
        const actions=add(li,'div',null,'row-actions');
        button(actions,row.done?'Reopen':'Mark done',()=>void execute(()=>store.mutate('update',row,{done:!row.done}),row.done?'Project reopened.':'Project completed.'),(row.done?'Reopen ':'Mark done: ')+row.title);
        button(actions,'Edit',()=>openProjectEditor(row),'Edit '+row.title).dataset.editProject=row.id;
        button(actions,'Remove',()=>void handleDelete(row),'Remove '+row.title);
      }
    }
    add(root,'h3',open.length?'Open projects ('+open.length+')':'Open projects');
    if(open.length)section(root,open);else add(root,'p','No open projects. Add one below when you’re ready.','empty-house');
    if(completed.length){
      const completedList=add(root,'details',null,'completed-projects');
      completedList.open=showCompleted;
      add(completedList,'summary','Completed ('+completed.length+')');
      completedList.addEventListener('toggle',e=>{if(e.currentTarget.isConnected)showCompleted=e.currentTarget.open;});
      section(completedList,completed);
    }
  }
  let showCompleted=false;
  function resetProjectEditor(){
    editingProject=null;
    byId('tasks-form').reset();
    byId('project-form-title').textContent='Add a project';
    byId('save-project').textContent='Add project';
    byId('cancel-project').hidden=true;
  }
  function openProjectEditor(row){
    editingProject=row;
    const form=byId('tasks-form');
    for(const field of ['title','assigned_to','event_date','note'])form.elements[field].value=row[field]??'';
    byId('project-form-title').textContent='Edit project';
    byId('save-project').textContent='Save project';
    byId('cancel-project').hidden=false;
    form.elements.title.focus();
  }
  function adjustMonth(offset){
    const d=dateAt(displayedMonth+'-01');d.setUTCMonth(d.getUTCMonth()+offset);
    displayedMonth=d.toISOString().slice(0,7);
    focusedDate=displayedMonth+'-01';
    if(!editing) byId('calendar-form').elements.event_date.value=focusedDate;
    renderCalendar();
  }
  function selectDay(s,restoreFocus=false){
    focusedDate=s;displayedMonth=s.slice(0,7);
    if(!editing)byId('calendar-form').elements.event_date.value=s;
    renderCalendar();
    if(restoreFocus)byId('month-days').querySelector('[data-date="'+s+'"]')?.focus();
  }
  function renderCalendar(){
    const monthDay=dateAt(displayedMonth+'-01');
    byId('month-title').textContent=monthDay.toLocaleDateString('en-US',{year:'numeric',month:'long',timeZone:'UTC'});
    const currentDate=today();
    const first=monthDay.getUTCDay(), year=monthDay.getUTCFullYear(), m=monthDay.getUTCMonth();
    const days=new Date(Date.UTC(year,m+1,0)).getUTCDate();
    byId('month-back').disabled=displayedMonth<='2000-01';byId('month-next').disabled=displayedMonth>='2099-12';
    const all=activeRows('event');
    const current=byId('month-days');current.replaceChildren();
    for(let i=0;i<first;i++)add(current,'span');
    for(let i=1;i<=days;i++){
      const s=displayedMonth+'-'+String(i).padStart(2,'0');
      const count=all.filter(row=>row.event_date===s).length;
      const b=add(current,'button',null,'day-button'+(count?' has-events':''));
      b.type='button';b.dataset.date=s;b.setAttribute('aria-pressed',String(s===focusedDate));
      if(s===currentDate)b.setAttribute('aria-current','date');
      b.setAttribute('aria-label',dateLabel(s)+(count?', '+count+(count===1?' event':' events'):''));
      add(b,'span',i);add(b,'span',null,'event-dot').setAttribute('aria-hidden','true');
      b.addEventListener('click',()=>selectDay(s,true));
      b.addEventListener('keydown',e=>{
        const steps={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
        if(!steps[e.key])return;
        e.preventDefault();
        const shifted=nextDate(s,steps[e.key]);
        if(shifted>='2000-01-01' && shifted<='2099-12-31')selectDay(shifted,true);
      });
    }
    byId('agenda-title').textContent=dateLabel(focusedDate);
    const agenda=byId('calendar-items');agenda.replaceChildren();
    const rows=all.filter(row=>row.event_date===focusedDate).sort((a,b)=>(a.start_time||'').localeCompare(b.start_time||''));
    if(!rows.length){add(agenda,'p','Nothing planned for this day.','empty-house');return;}
    const list=add(agenda,'ul',null,'house-items');
    for(const row of rows){
      const li=add(list,'li',null,'house-row');
      const info=add(li,'div',null,'row-info');
      add(info,'h4',row.title);
      const timing=row.start_time?timeLabel(row.start_time)+(row.end_time?' to '+timeLabel(row.end_time):''):'All day';
      add(info,'span',timing+' ET · '+(owners[row.assigned_to]||owners.both),'line-meta');
      if(row.note)add(info,'p',row.note);
      const actions=add(li,'div',null,'row-actions');
      button(actions,'Edit',()=>openEditor(row),'Edit '+row.title);
      button(actions,'Remove',()=>handleDelete(row),'Remove '+row.title);
    }
  }
  function resetEditor(){
    editing=null;
    const f=byId('calendar-form');f.reset();
    f.elements.event_date.value=focusedDate;
    byId('event-form-title').textContent='Add an event';
    byId('save-event').textContent='Add event';
    byId('cancel-event').hidden=true;
  }
  function openEditor(row){
    const f=byId('calendar-form');
    editing=row;
    for(const name of ['title','event_date','assigned_to','start_time','end_time','note']){
      const value=row[name]??'';
      f.elements[name].value=(name==='start_time'||name==='end_time')?value.slice(0,5):value;
    }
    byId('event-form-title').textContent='Edit event';
    byId('save-event').textContent='Save changes';
    byId('cancel-event').hidden=false;
    f.elements.title.focus();
  }
  function setSyncIndicator(state){
    const badge=byId('sync-chip');
    const title=byId('sync-mode');
    const desc=byId('sync-description');
    title.textContent=state.status;
    badge.textContent=mode==='shared'?'PRIVATE SYNC':mode==='local'?'DEVICE ONLY':'SYNC UNAVAILABLE';
    desc.textContent=state.storageError?'Browser storage could not be read. Nothing was overwritten.':
      mode==='shared'?'Confirmed members only. Refreshes every 15 seconds while open.':
      mode==='local'?'Manual lists and plans stay in this browser. They aren’t shared yet.':
      'Private data is hidden until household access can be verified.';
    byId('sync-open').hidden=!state.syncReady||mode==='shared'||mode==='connecting';
    byId('sync-refresh').hidden=mode!=='shared';
    byId('sync-sign-out').hidden=!state.syncReady||!['shared','unavailable'].includes(mode);
    if(mode==='shared')byId('auth-panel').hidden=true;
  }
  function render(){
    renderShopping();
    renderProjects();
    renderCalendar();
    setSyncIndicator(store.snapshot());
  }
  function receive(rows,state){
    const snapshot=JSON.stringify([rows,state]);
    if(snapshot===previousSnapshot)return;
    previousSnapshot=snapshot;
    const modeChanged=mode!==state.mode;
    items=Array.isArray(rows)?rows:[];
    mode=state.mode;
    if(modeChanged){resetEditor();resetProjectEditor();showCompleted=false;tell('');}
    render();
  }
  function uuid() {
    if(crypto.randomUUID)return crypto.randomUUID();
    return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(Number(c)^crypto.getRandomValues(new Uint8Array(1))[0]&15>>Number(c)/4).toString(16));
  }
  function fields(form, kind) {
    const raw=Object.fromEntries(new FormData(form));
    const title=String(raw.title||'').trim();
    const row={id:uuid(),kind,title,done:false,note:null,event_date:null,start_time:null,end_time:null,assigned_to:null};
    if(!title||title.length>180)throw Error('Enter a name up to 180 characters.');
    if(kind!=='shop'){
      if(raw.event_date){
        if(!/^20\d{2}-\d{2}-\d{2}$/.test(raw.event_date)||!Number.isFinite(+dateAt(raw.event_date))||dateAt(raw.event_date).toISOString().slice(0,10)!==raw.event_date)throw Error('Choose a valid date from 2000 to 2099.');
        row.event_date=raw.event_date;
      }
      row.assigned_to=Object.hasOwn(owners,raw.assigned_to)?raw.assigned_to:'both';
    }
    if(kind!=='shop'){
      row.note=String(raw.note||'').trim()||null;
      if((row.note?.length||0)>500)throw Error('Keep the notes or next step under 500 characters.');
    }
    if(kind==='event'){
      if(!row.event_date)throw Error('Choose a date for this event.');
      row.start_time=raw.start_time||null;row.end_time=raw.end_time||null;
      if(row.end_time&&(!row.start_time||row.end_time<=row.start_time))throw Error('Enter a start time before the end time. For overnight plans, add a second event.');
    }
    return row;
  }
  const newRow=(id,kind,done)=>byId(id).addEventListener('submit',async e=>{
    e.preventDefault();const f=e.currentTarget;
    let row;
    try{row=fields(f,kind);}catch(error){tell(error.message);return;}
    if(await execute(()=>store.mutate('create',row),done)){f.reset();f.elements.title.focus();}
  });
  newRow('shopping-form','shop','Added to the shopping list.');
  byId('tasks-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const f=e.currentTarget;
    let row;
    try{row=fields(f,'task');}catch(error){tell(error.message);return;}
    const existing=editingProject;
    const {title,note,event_date,assigned_to}=row;
    if(await execute(()=>existing?store.mutate('update',existing,{title,note,event_date,assigned_to}):store.mutate('create',row),existing?'Project updated.':'Project added.')){
      resetProjectEditor();
      if(existing)byId('task-items').querySelector('[data-edit-project="'+CSS.escape(existing.id)+'"]')?.focus();
      else f.elements.title.focus();
    }
  });
  byId('cancel-project').addEventListener('click',()=>{resetProjectEditor();byId('tasks-form').elements.title.focus();});
  byId('calendar-form').addEventListener('submit',async e=>{
    e.preventDefault();
    let row;
    try{row=fields(e.currentTarget,'event');}catch(error){tell(error.message);return;}
    const existing=editing;
    const {id,kind,done,...changes}=row;
    const ok=await execute(()=>existing?store.mutate('update',existing,changes):store.mutate('create',row),existing?'Event updated.':'Event added.');
    if(ok){resetEditor();selectDay(row.event_date);}
  });
  byId('cancel-event').addEventListener('click',resetEditor);
  byId('month-back').addEventListener('click',()=>adjustMonth(-1));
  byId('month-next').addEventListener('click',()=>adjustMonth(1));
  byId('go-today').addEventListener('click',()=>selectDay(today()));
  byId('copy-shopping').addEventListener('click',async()=>{
    const output=activeRows('shop').filter(row=>!row.done).map(row=>row.title).join('\n');
    if(!output){tell('No unchecked extra items to copy.');return;}
    try{await navigator.clipboard.writeText(output);tell('Unchecked extra items copied.');}
    catch{
      tell('Copy this list:');
      const input=add(status,'textarea',null,'copy-fallback');input.readOnly=true;input.value=output;
      input.setAttribute('aria-label','Unchecked shopping items');input.select();
    }
  });
  const escapeIcs=s=>s.replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/[,;]/g,m=>'\\'+m);
  const icsDate=s=>s.replaceAll('-','');
  const icsTime=s=>s.slice(0,5).replace(':','')+'00';
  // Fold by UTF-8 octets, not character count. Continuation lines include a leading space.
  const foldIcs=(line)=>{
    const bytes=new TextEncoder();let size=0,result='';
    for(const c of line){ const n=bytes.encode(c).length; if(size+n>75){result+='\r\n ';size=1;}result+=c;size+=n; }
    return result;
  };
  function exportCalendar(){
    const events=activeRows('event');
    if(!events.length){tell('No calendar events to export.');return;}
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Stupid Spouses//Household Calendar//EN','CALSCALE:GREGORIAN',
      'BEGIN:VTIMEZONE','TZID:America/New_York',
      'BEGIN:DAYLIGHT','DTSTART:20070311T020000','RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU','TZOFFSETFROM:-0500','TZOFFSETTO:-0400','TZNAME:EDT','END:DAYLIGHT',
      'BEGIN:STANDARD','DTSTART:20071104T020000','RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU','TZOFFSETFROM:-0400','TZOFFSETTO:-0500','TZNAME:EST','END:STANDARD','END:VTIMEZONE'];
    const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
    for(const row of events){
      const date=icsDate(row.event_date);
      lines.push('BEGIN:VEVENT','UID:'+row.id+'@stupid-spouses','DTSTAMP:'+stamp,'SUMMARY:'+escapeIcs(row.title));
      if(row.start_time){
        lines.push('DTSTART;TZID=America/New_York:'+date+'T'+icsTime(row.start_time));
        if(row.end_time)lines.push('DTEND;TZID=America/New_York:'+date+'T'+icsTime(row.end_time));
      }else lines.push('DTSTART;VALUE=DATE:'+date,'DTEND;VALUE=DATE:'+icsDate(nextDate(row.event_date,1)));
      if(row.note)lines.push('DESCRIPTION:'+escapeIcs(row.note));
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    const blob=new Blob([lines.map(foldIcs).join('\r\n')+'\r\n'],{type:'text/calendar;charset=utf-8'});
    const url=URL.createObjectURL(blob);const link=add(document.body,'a');
    link.href=url;link.download='stupid-spouses-calendar.ics';link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
    tell('Calendar file created. Import it yourself if you want a separate copy.');
  }
  byId('export-calendar').addEventListener('click',exportCalendar);
  byId('sync-open').addEventListener('click',()=>{const p=byId('auth-panel');p.hidden=false;p.open=true;byId('auth-form').elements.email.focus();});
  byId('sync-refresh').addEventListener('click',()=>void execute(()=>store.load(),'Household refreshed.'));
  byId('sync-sign-out').addEventListener('click',()=>void execute(()=>store.signOut()));
  byId('auth-form').addEventListener('submit',async e=>{
    e.preventDefault();const f=e.currentTarget;
    const email=f.elements.email.value.trim(),password=f.elements.password.value;
    f.elements.password.value='';
    await execute(()=>store.signIn(email,password));
  });
  navigate(location.hash.slice(1),false);
  resetEditor();
  void store.init(receive).catch(()=>tell('Couldn’t initialize household data. Reload to try again.'));
})();
