import base64
import json
import os
import subprocess
import threading
from datetime import datetime,timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
local_env={**os.environ}
for key in ('HOUSEHOLD_SYNC_URL','HOUSEHOLD_SYNC_PUBLISHABLE_KEY'): local_env.pop(key,None)
def build(shared=False):
    env={**local_env}
    if shared:
        env.update(HOUSEHOLD_SYNC_URL='https://ss-fixture.supabase.co',HOUSEHOLD_SYNC_PUBLISHABLE_KEY='sb_publishable_fake_not_a_real_key_01234')
    subprocess.run(['npm','run','build'],cwd=ROOT,env=env,check=True)

build()
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=ROOT/'public'))
threading.Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}'
with sync_playwright() as p:
    chromium=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'],headless=True)
    rows=[]
    people={'a@example.test':'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','b@example.test':'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','out@example.test':'cccccccc-cccc-4ccc-8ccc-cccccccccccc'}
    fixture_calls=[]
    errors=[]
    now=datetime(2026,11,30,17,0,tzinfo=timezone.utc)
    def jwt(obj):
        b64=lambda v:base64.urlsafe_b64encode(json.dumps(v,separators=(',',':')).encode()).decode().rstrip('=')
        return b64({'alg':'HS256','typ':'JWT'})+'.'+b64(obj)+'.dGVzdA'
    def setup(view):
        tab=view.new_page()
        tab.clock.set_fixed_time(now)
        tab.on('pageerror',lambda error:errors.append(str(error)))
        def fixture(route):
            method=route.request.method
            url=urlparse(route.request.url)
            query=parse_qs(url.query)
            path=url.path
            if url.hostname!='ss-fixture.supabase.co':
                # Preserve app's production REST code in build; every test request is intercepted and uses synthetic data.
                assert path.startswith('/rest/v1/sbg_')
                route.fulfill(json=[]);return
            fixture_calls.append((method,path))
            if method=='OPTIONS':
                route.fulfill(status=204,headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS'});return
            uid=None
            auth=route.request.headers.get('authorization','').removeprefix('Bearer ')
            if auth.count('.')==2:
                part=auth.split('.')[1]
                uid=json.loads(base64.urlsafe_b64decode(part+'='*(-len(part)%4)))['sub']
            if path=='/auth/v1/token' and method=='POST':
                form=route.request.post_data_json
                email=form['email'];uid=people[email];exp=int(now.timestamp())+3600
                route.fulfill(json={'access_token':jwt({'sub':uid,'exp':exp,'iat':exp-3600,'role':'authenticated','aud':'authenticated'}),'refresh_token':'fixture-refresh','token_type':'bearer','expires_in':3600,'user':{'id':uid,'aud':'authenticated','role':'authenticated','email':email,'created_at':'2026-11-30T12:00:00Z','app_metadata':{},'user_metadata':{}}});return
            if path=='/auth/v1/logout':
                route.fulfill(status=204);return
            paired=uid in list(people.values())[:2]
            hid='ffffffff-ffff-4fff-8fff-ffffffffffff'
            if path=='/rest/v1/ss_household_members':
                route.fulfill(json=[{'household_id':hid}] if paired else []);return
            if path!='/rest/v1/ss_household_items':raise AssertionError(path)
            if not paired:
                route.fulfill(status=403,json={'message':'Denied'});return
            if method=='POST':
                obj=route.request.post_data_json
                rows.append({**obj,'revision':1,'created_at':'2026-11-30T12:00:00Z'})
                route.fulfill(status=201,json=[{'id':obj['id']}]);return
            if method in ('PATCH','DELETE'):
                pk=query.get('id',['eq.none'])[0].removeprefix('eq.')
                rev=int(query['revision'][0].removeprefix('eq.'))
                obj=next((x for x in rows if x['id']==pk and x['revision']==rev),None)
                if obj and method=='PATCH':
                    obj.update(route.request.post_data_json);obj['revision']+=1
                if obj and method=='DELETE':rows.remove(obj)
                route.fulfill(json=[{'id':pk}] if obj else []);return
            route.fulfill(json=rows)
        tab.route('https://*.supabase.co/**',fixture)
        return tab
    def view(width=390):
        return chromium.new_context(viewport={'width':width,'height':844},is_mobile=(width<600),has_touch=(width<600),service_workers='block',permissions=['clipboard-read','clipboard-write'],accept_downloads=True)
    def nav(tab,title): tab.get_by_role('button',name=title,exact=True).click()
    def add_shop(tab,item):
        nav(tab,'Shopping')
        tab.locator('#item-title').fill(item)
        tab.get_by_role('button',name='Add item',exact=True).click()
        expect(tab.get_by_text(item,exact=True)).to_be_visible()
    def calendar(tab,title='Movie, popcorn; then dinner'):
        nav(tab,'Calendar')
        f=tab.locator('#calendar-form')
        f.locator('[name=title]').fill(title)
        f.locator('[name=event_date]').fill('2026-12-15')
        f.locator('[name=start_time]').fill('18:00')
        f.locator('[name=end_time]').fill('19:00')
        f.locator('[name=note]').fill('Meet at 6\nBring plates')
        f.get_by_role('button',name='Add event',exact=True).click()
        expect(tab.locator('#calendar-items').get_by_text(title,exact=True)).to_be_visible()
        return f
    def sign_in(tab,email):
        nav(tab,'Sign in to sync')
        tab.locator('#auth-form [name=email]').fill(email)
        tab.locator('#auth-form [name=password]').fill('fixture-password-only')
        tab.locator('#auth-form').get_by_role('button',name='Sign in',exact=True).click()
    v=view()
    tab=setup(v)
    tab.goto(origin,wait_until='networkidle')
    expect(tab.get_by_role('heading',name='Stupid Spouses')).to_be_visible()
    expect(tab.get_by_text('DEVICE ONLY',exact=True)).to_be_visible()
    add_shop(tab,'Paper towels')
    tab.locator('#shopping-items').get_by_role('checkbox',name='Paper towels').check()
    add_shop(tab,'Bananas')
    nav(tab,'Copy unchecked items')
    assert tab.evaluate('navigator.clipboard.readText()')=='Bananas'
    tab.reload(wait_until='networkidle')
    expect(tab.locator('#shopping-items').get_by_role('checkbox',name='Paper towels')).to_be_checked()
    f=calendar(tab)
    nav(tab,'Edit Movie, popcorn; then dinner')
    f.locator('[name=title]').fill('Dinner together')
    f.get_by_role('button',name='Save changes',exact=True).click()
    expect(tab.locator('#calendar-items').get_by_text('Dinner together')).to_be_visible()
    assert tab.evaluate('document.documentElement.scrollWidth===window.innerWidth')
    if os.environ.get('QA_SCREENSHOT'):
        tab.screenshot(path=os.environ['QA_SCREENSHOT'],full_page=True)
    with tab.expect_download() as d:nav(tab,'Export .ics')
    ics=Path(d.value.path()).read_text()
    assert 'TZID:America/New_York' in ics and 'SUMMARY:Dinner together' in ics and 'DESCRIPTION:Meet at 6\\nBring plates' in ics,ics
    nav(tab,'Previous month');expect(tab.locator('#month-title')).to_have_text('November 2026')
    nav(tab,'Next month');expect(tab.locator('#month-title')).to_have_text('December 2026')
    nav(tab,'December 15, 2026, 1 event');expect(tab.locator('#calendar-items').get_by_text('Dinner together')).to_be_visible()
    tab.once('dialog',lambda dialog:dialog.accept());nav(tab,'Remove Dinner together')
    expect(tab.locator('#calendar-items').get_by_text('Nothing planned for this day.')).to_be_visible()
    # Simulate items stored by the previous release (no project-only fields).
    tab.evaluate("""() => {
      const key='stupid-spouses-household-v1';
      const rows=JSON.parse(localStorage.getItem(key));
      const legacy={kind:'task',assigned_to:'two',event_date:'2026-12-17',note:null,start_time:null,end_time:null,created_at:'2026-11-27T12:00:00Z',revision:1};
      rows.push({...legacy,id:'00000000-0000-4000-8000-000000000001',title:'Legacy open item',done:false});
      rows.push({...legacy,id:'00000000-0000-4000-8000-000000000002',title:'Legacy completed item',done:true});
      localStorage.setItem(key,JSON.stringify(rows));
    }""")
    nav(tab,'Honey-Do List')
    tab.reload(wait_until='networkidle')
    projects=tab.locator('#task-items')
    legacy=projects.get_by_role('listitem').filter(has_text='Legacy open item')
    expect(legacy).to_contain_text('Owner: Spouse 2')
    expect(legacy).to_contain_text('Target: Dec 17, 2026')
    expect(projects.get_by_text('Legacy completed item',exact=True)).not_to_be_visible()
    projects.get_by_text('Completed (1)',exact=True).click()
    expect(projects.get_by_text('Legacy completed item',exact=True)).to_be_visible()
    nav(tab,'Edit Legacy open item')
    form=tab.locator('#tasks-form')
    expect(form.locator('[name=event_date]')).to_have_value('2026-12-17')
    expect(form.locator('[name=note]')).to_have_value('')
    form.locator('[name=note]').fill('Find the room dimensions')
    nav(tab,'Save project')
    expect(legacy).to_contain_text('Find the room dimensions')
    form.locator('[name=title]').fill('Paint the stairwell')
    form.locator('[name=assigned_to]').select_option('one')
    form.locator('[name=event_date]').fill('2026-12-09')
    form.locator('[name=note]').fill('Measure walls and choose paint')
    nav(tab,'Add project')
    task=projects.get_by_role('listitem').filter(has_text='Paint the stairwell')
    expect(task).to_contain_text('Measure walls and choose paint')
    expect(task).to_contain_text('Owner: Spouse 1')
    expect(task).to_contain_text('Target: Dec 9, 2026')
    assert projects.locator('ul').first.get_by_role('listitem').first.inner_text().startswith('Paint the stairwell')
    nav(tab,'Edit Paint the stairwell')
    form.locator('[name=note]').fill('Check ladder options')
    nav(tab,'Cancel editing')
    expect(task).to_contain_text('Measure walls and choose paint')
    nav(tab,'Edit Paint the stairwell')
    form.locator('[name=note]').fill('Get two paint quotes')
    form.locator('[name=assigned_to]').select_option('both')
    form.locator('[name=event_date]').fill('2026-12-10')
    nav(tab,'Save project')
    assert tab.evaluate('document.documentElement.scrollWidth===window.innerWidth')
    if os.environ.get('QA_PROJECT_SCREENSHOT'):
        tab.reload(wait_until='networkidle')
        tab.evaluate('window.scrollTo(0, 0)')
        tab.screenshot(path=os.environ['QA_PROJECT_SCREENSHOT'],full_page=True)
    nav(tab,'Mark done: Paint the stairwell')
    tab.reload(wait_until='networkidle')
    expect(projects.get_by_text('Completed (2)',exact=True)).to_be_visible()
    expect(task).not_to_be_visible()
    projects.get_by_text('Completed (2)',exact=True).click()
    expect(task).to_contain_text('Get two paint quotes')
    expect(task).to_contain_text('Owner: Both')
    expect(task).to_contain_text('Target: Dec 10, 2026')
    nav(tab,'Reopen Paint the stairwell')
    expect(projects.locator('ul').first).to_contain_text('Paint the stairwell')
    nav(tab,'Edit Paint the stairwell')
    tab.once('dialog',lambda dialog:dialog.accept())
    nav(tab,'Remove Paint the stairwell')
    expect(task).to_have_count(0)
    expect(tab.get_by_role('heading',name='Add a project')).to_be_visible()
    expect(legacy).to_contain_text('Find the room dimensions')
    nav(tab,'Shopping')
    expect(tab.locator('#shopping-items').get_by_role('checkbox',name='Paper towels')).to_be_checked()
    assert not fixture_calls,fixture_calls
    v.close()

    build(True)
    guest1,guest2,outsider=view(1280),view(),view()
    a,b,c=setup(guest1),setup(guest2),setup(outsider)
    for tabx in (a,b,c):tabx.goto(origin,wait_until='networkidle')
    add_shop(a,'Local-only toothpaste')
    sign_in(a,'a@example.test')
    expect(a.get_by_text('PRIVATE SYNC',exact=True)).to_be_visible()
    expect(a.locator('#shopping-items')).not_to_contain_text('Local-only toothpaste')
    add_shop(a,'Shared bananas')
    assert a.evaluate('document.documentElement.scrollWidth===window.innerWidth')
    sign_in(b,'b@example.test')
    expect(b.get_by_text('PRIVATE SYNC',exact=True)).to_be_visible()
    nav(b,'Shopping')
    expect(b.locator('#shopping-items')).to_contain_text('Shared bananas')
    b.locator('#shopping-items input[type=checkbox]').check()
    nav(a,'Refresh')
    expect(a.locator('#shopping-items input[type=checkbox]')).to_be_checked()
    calendar(b,'Shared calendar dinner')
    nav(a,'Refresh')
    nav(a,'Calendar')
    nav(a,'Next month')
    nav(a,'December 15, 2026, 1 event')
    expect(a.locator('#calendar-items')).to_contain_text('Shared calendar dinner')
    nav(b,'Honey-Do List')
    project=b.locator('#tasks-form')
    project.locator('[name=title]').fill('Replace patio door')
    project.locator('[name=note]').fill('Get two quotes')
    nav(b,'Add project')
    nav(a,'Honey-Do List')
    nav(a,'Refresh')
    expect(a.locator('#task-items')).to_contain_text('Get two quotes')
    nav(a,'Edit Replace patio door')
    a.locator('#tasks-form [name=note]').fill('Approve the quote')
    nav(a,'Save project')
    nav(b,'Refresh')
    expect(b.locator('#task-items')).to_contain_text('Approve the quote')

    sign_in(c,'out@example.test')
    expect(c.get_by_text('This account is not paired to a household.')).to_be_visible()
    nav(c,'Shopping')
    expect(c.locator('#shopping-items')).not_to_contain_text('Shared bananas')
    nav(a,'Sign out')
    expect(a.get_by_text('DEVICE ONLY',exact=True)).to_be_visible()
    nav(a,'Shopping')
    expect(a.locator('#shopping-items')).to_contain_text('Local-only toothpaste')
    expect(a.locator('#shopping-items')).not_to_contain_text('Shared bananas')
    assert not errors, errors
    chromium.close()
server.shutdown()
build()
print('PASS: mobile and desktop UI, device-only persistence, lists and project history (legacy + new), calendar create/edit/delete/export, real Supabase SDK against synthetic transport, two separate browsers synced, outsider excluded, sign-out clears private data.')
