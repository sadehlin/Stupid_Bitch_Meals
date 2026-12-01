import json
import os
import re
import subprocess
import threading
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
subprocess.run(['npm', 'run', 'build'], cwd=ROOT, check=True)
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=ROOT / 'public'))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'
with sync_playwright() as p:
    chrome = p.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'), args=['--no-sandbox'])
    viewer = chrome.new_context(viewport={'width':390, 'height':844}, is_mobile=True, has_touch=True, timezone_id='UTC', service_workers='block', permissions=['clipboard-read','clipboard-write'])
    page = viewer.new_page()
    errors=[]
    page.on('pageerror', lambda error: errors.append(str(error)))
    calls=[]
    def demo(route):
        path=route.request.url.split('/rest/v1/')[-1].split('?')[0]
        calls.append((route.request.method,path))
        results={
            'sbg_recipes':[{'id':17,'name':'Existing chicken pasta','ingredients':['Chicken','Pasta'],'steps':['Cook pasta'], 'rating':4, 'minutes':25, 'servings':3}],
            'sbg_meal_plan':[{'id':21, 'day_name':datetime.now(timezone.utc).strftime('%A'), 'meal_name':'Existing planned dinner', 'recipe_id':17}],
            'sbg_groceries':[{'id':7,'item':'Existing oats','category':'Pantry','checked':False,'storage':'pantry'}],
        }
        route.fulfill(status=200, content_type='application/json', body=json.dumps(results[path]))
    page.route('https://*.supabase.co/rest/v1/**', demo)
    page.goto(origin,wait_until='networkidle')
    assert len(calls)==3 and all(c[0]=='GET' for c in calls),calls
    expect(page.locator('#weekList').get_by_text('Existing planned dinner')).to_be_visible()
    expect(page.locator('#weekList').get_by_text('25 min · serves 3')).to_be_visible()
    page.get_by_role('button',name='Recipes',exact=True).click()
    expect(page.locator('#recipeList').get_by_text('Existing chicken pasta')).to_be_visible()
    page.get_by_role('button',name='Shopping',exact=True).click()
    expect(page.locator('#groceryList').get_by_text('Existing oats')).to_be_visible()
    expect(page.get_by_role('button',name='Copy Grocery List')).to_be_visible()
    page.get_by_role('button',name='Eat',exact=True).click()
    page.get_by_role('button',name='Healthy Swaps',exact=True).click()
    expect(page.locator('[data-recipe]')).to_have_count(6)
    page.get_by_role('button',name='Holiday leftovers',exact=True).click()
    expect(page.locator('[data-recipe]')).to_have_count(2)
    expect(page.get_by_role('button',name='Holiday leftovers',exact=True)).to_have_attribute('aria-pressed','true')
    bowl=page.locator('[data-recipe=rotisserie]')
    bowl.locator('summary').click()
    expect(bowl.get_by_text('15 oz cooked turkey or skinless rotisserie chicken breast')).to_be_visible()
    page.get_by_label('Servings').select_option('3')
    expect(bowl.get_by_text('1 ½ cups cooked sweet potato')).to_be_visible()
    bowl.get_by_role('button',name='Copy these ingredients').click()
    copied = page.evaluate('navigator.clipboard.readText()')
    assert copied.splitlines() == bowl.locator('ul li').all_text_contents(), copied
    page.get_by_label('Servings').select_option('2')
    expect(bowl.get_by_text('10 oz cooked turkey or skinless rotisserie chicken breast')).to_be_visible()
    expect(bowl.get_by_text('1 cup cooked sweet potato')).to_be_visible()
    bowl.get_by_role('button',name='Copy these ingredients').click()
    expect(page.get_by_text('Copied ingredients for Rotisserie harvest bowls.')).to_be_visible()
    assert page.evaluate('navigator.clipboard.readText()').startswith('10 oz cooked turkey')
    page.get_by_role('button',name='20 minutes or less',exact=True).click()
    expect(page.locator('[data-recipe]')).to_have_count(4)
    page.get_by_role('button',name='Batch cooking',exact=True).click()
    expect(page.locator('[data-recipe]')).to_have_count(2)
    page.get_by_role('button',name='All ideas',exact=True).click()
    assert page.evaluate('document.documentElement.scrollWidth===window.innerWidth'), 'mobile page overflow'
    if os.environ.get('QA_SCREENSHOT'):
        page.screenshot(path=os.environ['QA_SCREENSHOT'],full_page=True)
    page.get_by_role('button',name='Favorites',exact=True).click()
    expect(page.locator('#favList').get_by_text('Existing chicken pasta')).to_be_visible()
    assert len(calls)==3 and not errors,(calls,errors)
    viewer.close()
    chrome.close()
server.shutdown()
print('PASS: mobile serving scale, filters, clipboard, existing plan/recipes/groceries/favorites, no database writes or page errors.')
