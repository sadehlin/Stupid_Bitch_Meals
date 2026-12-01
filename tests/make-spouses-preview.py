"""Make a self-contained preview. Never uses the existing database or requests calendar access."""
import re
import sys
from pathlib import Path

root=Path(__file__).resolve().parents[1]
page=(root/'index.html').read_text()
page=page.replace('<link rel="manifest" href="/manifest.json">','')
for asset in ('healthy.css','spouses.css'):
    page=page.replace('<link rel="stylesheet" href="/'+asset+'">','<style>'+(root/asset).read_text()+'</style>')
scripts=[]
for asset in ('legacy-meals.js','healthy.js','spouses-config.js','sync.js','spouses.js'):
    page=page.replace('<script src="/'+asset+'" defer></script>','')
    if asset=='spouses-config.js':
        scripts.append('globalThis.STUPID_SPOUSES_SYNC = null;');continue
    source=(root/asset).read_text()
    if asset=='legacy-meals.js':
        fixtures="""let recipes=[],meals=[],groceries=[];
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const demoDay=new Date().toLocaleDateString('en-US',{weekday:'long'});
const sample={
 sbg_recipes:[{id:1,name:'Sample: lemon chicken and rice',minutes:30,servings:3,rating:4,ingredients:['Chicken','Rice','Lemon'],steps:['Season with lemon and cook the chicken to 165°F.','Serve with rice.']}],
 sbg_meal_plan:[{day_name:demoDay,recipe_id:1,meal_name:'Sample: lemon chicken and rice'}],
 sbg_groceries:[{id:1,item:'Sample: oats',category:'Pantry',storage:'Cabinet',checked:false}]};
async function get(path){return structuredClone(sample[path.split('?')[0]]||[])}
async function rpc(){ /* synthetic preview mutations remain in this page only */ }
"""
        source,n=re.subn(r"const SB=.*?(?=function toast\()", lambda _: fixtures, source,count=1,flags=re.S)
        if n!=1:raise SystemExit('Preview backend scaffold not recognized.')
        source=re.sub(r"if\('serviceWorker'in navigator\)navigator.serviceWorker.register\('/sw.js'\);", '',source,count=1)
        if re.search(r'supabase\.co|sb_publishable_|\bfetch\(|serviceWorker\.register',source):
            raise SystemExit('Preview would connect to the original app backend.')
    if asset=='sync.js':
        source=source.replace('stupid-spouses-household-v1','stupid-spouses-preview-only-v1')
    scripts.append(source)
page=page.replace('<span>HOUSEHOLD HQ</span>','<span>PRIVATE DEMO</span>',1)
page=page.replace("One place for dinner, groceries, and who's doing what.",'Sample meal data only. New entries stay on this device and don’t sync.')
page=page.replace('</body>','\n'.join('<script>'+s+'</script>' for s in scripts)+'</body>')
output=Path(sys.argv[1]);output.parent.mkdir(parents=True,exist_ok=True)
output.write_text(page)
print(output)
