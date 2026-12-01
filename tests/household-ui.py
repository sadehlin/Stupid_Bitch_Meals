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
    nav(tab,'Honey-Do List')
    form=tab.locator('#tasks-form')
    form.locator('[name=title]').fill('Replace filter')
    form.locator('[name=assigned_to]').select_option('two')
    form.locator('[name=event_date]').fill('2026-12-17')
    nav(tab,'Add task')
    expect(tab.locator('#task-items')).to_contain_text('Spouse 2')
    tab.locator('#task-items input[type=checkbox]').check()
    tab.reload(wait_until='networkidle')
    expect(tab.locator('#task-items input[type=checkbox]')).to_be_checked()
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
print('PASS: mobile and desktop UI, device-only persistence, lists and tasks, calendar create/edit/delete/export, real Supabase SDK against synthetic transport, two separate browsers synced, outsider excluded, sign-out clears private data.')
