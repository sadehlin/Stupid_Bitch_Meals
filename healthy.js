(() => {
  'use strict';
  const panel = document.getElementById('healthyList');
  if (!panel) return;
  const meals = [
    {
      id:'rotisserie', title:'Rotisserie harvest bowls', time:15, protein:'Turkey or chicken breast', tags:['20 minutes or less','Holiday leftovers'],
      instead:'Instead of: a second full Thanksgiving plate',
      why:'Keep the gravy. Use breast meat and put green beans and sweet potato alongside it.',
      ingredients:[[5,'oz','cooked turkey or skinless rotisserie chicken breast'],[1,'cup','green beans'],[.5,'cup','cooked sweet potato'],[1,'tbsp','gravy or cranberry sauce']],
      steps:['Steam the green beans while you warm the sweet potato. If using leftovers, reheat them to 165°F.','Slice the cooked breast, build the bowl, and finish with gravy or cranberry sauce.'],
    },
    {
      id:'turkey-chili', title:'Turkey & white bean chili', time:30, protein:'Lean turkey + white beans', tags:['Batch cooking'],
      instead:'Instead of: a heavy takeout chili bowl',
      why:'Lean turkey adds protein; white beans make it hearty and add fiber.',
      ingredients:[[4,'oz','93% lean ground turkey'],[.5,'cup','canned white beans, drained and rinsed'],[.75,'cup','low-sodium chicken broth'],[2,'tbsp','canned diced green chiles'],[2,'tbsp','plain Greek yogurt'],[.5,'tsp','ground cumin']],
      steps:['Brown the turkey with cumin, breaking it up with a spoon. Cook the ground turkey to 165°F.','Add beans, chiles and broth. Simmer 15 minutes. Serve with a spoonful of Greek yogurt.'],
    },
    {
      id:'pot-pie', title:'Turkey pot pie bowls', time:20, protein:'Turkey + Greek yogurt', tags:['20 minutes or less','Holiday leftovers'],
      instead:'Instead of: making a full pot pie',
      why:'Keep the thyme and creamy filling; use yogurt and serve with optional toast.',
      ingredients:[[4,'oz','cooked turkey breast, chopped'],[1,'cup','frozen peas and carrots'],[.5,'cup','low-sodium chicken broth'],[.25,'cup','plain Greek yogurt'],[.25,'tsp','dried thyme'],[1,'tsp','cornstarch']],
      steps:['Simmer the vegetables in broth with thyme until tender. Stir the cornstarch with a splash of cold water, then whisk into the simmering broth.','Add the turkey and heat it to 165°F. Remove from the heat, temper the yogurt with a spoonful of hot broth, and then stir it in.'],
    },
    {
      id:'salmon', title:'Maple-Dijon salmon tray', time:30, protein:'Salmon', tags:['Batch cooking'],
      instead:'Instead of: another chicken dinner',
      why:'Roast salmon, sprouts and sweet potatoes on one tray; use maple for flavor, not as the whole sauce.',
      ingredients:[[5,'oz','raw salmon fillet'],[1,'cup','Brussels sprouts, halved'],[1,'cup','sweet potato, diced small'],[1,'tsp','olive oil'],[1,'tsp','Dijon mustard'],[1,'tsp','maple syrup'],[1,'tsp','lemon juice']],
      steps:['Toss the vegetables with oil and roast at 425°F for about 15 minutes.','Add the salmon and brush with maple, Dijon and lemon. Roast until the salmon reaches 145°F, typically 10–15 minutes more depending on thickness.'],
    },
    {
      id:'chicken-caesar', title:'Crunchy chicken Caesar wrap', time:15, protein:'Chicken + Greek yogurt', tags:['20 minutes or less'],
      instead:'Instead of: a fried chicken wrap',
      why:'Keep the crunchy lettuce and Parmesan. Use rotisserie breast and Greek yogurt for the dressing.',
      ingredients:[[4,'oz','skinless rotisserie chicken breast'],[1,'cup','chopped romaine'],[1,'','whole-grain tortilla'],[2,'tbsp','plain Greek yogurt'],[1,'tbsp','grated Parmesan'],[1,'tsp','lemon juice'],[.25,'tsp','garlic powder']],
      steps:['Whisk yogurt with Parmesan, lemon and garlic powder.','Toss with the romaine and sliced chicken, then roll in the tortilla. Use cooked chicken that has been safely refrigerated.'],
    },
    {
      id:'pumpkin-yogurt', title:'Pumpkin pie yogurt bowl', time:5, protein:'Greek yogurt', tags:['20 minutes or less'],
      instead:'Instead of: starting from a slice of pie',
      why:'Pumpkin and cinnamon give it the seasonal flavor. Add berries or a small handful of nuts if you want more texture.',
      ingredients:[[200,'g','plain Greek yogurt'],[.25,'cup','unsweetened pumpkin purée'],[.25,'tsp','ground cinnamon'],[1,'tsp','maple syrup'],[1,'tbsp','chopped pecans']],
      steps:['Stir the pumpkin, cinnamon and maple into the yogurt. Top with pecans.'],
    },
  ];
  const filters = ['All ideas','20 minutes or less','Holiday leftovers','Batch cooking'];
  let selected = filters[0], servings = 3;
  const el = (tag, value, classname) => {
    const node=document.createElement(tag);
    if (value !== undefined) node.textContent=value;
    if (classname) node.className=classname;
    return node;
  };
  const fmt = (num) => {
    const whole=Math.floor(num), frac={.25:'¼',.5:'½',.75:'¾'}[num-whole];
    return frac ? (whole ? whole+' ' : '')+frac : String(num);
  };
  const ingredients = (recipe) => recipe.ingredients.map(([n,u,item]) => {
    const units = u==='cup' && n*servings>1 ? 'cups' : u;
    const name = !u && n*servings>1 ? item+'s' : item;
    return [fmt(n*servings),units,name].filter(Boolean).join(' ');
  });
  const filterArea = panel.querySelector('[data-healthy-filters]');
  const resultArea = panel.querySelector('[data-healthy-recipes]');
  const status = panel.querySelector('[data-healthy-status]');
  const servingsControl = panel.querySelector('#healthyServings');
  const copyIngredients = async (meal) => {
    const output = ingredients(meal).join('\n');
    try {
      await navigator.clipboard.writeText(output);
      status.textContent='Copied ingredients for '+meal.title+'.';
    } catch {
      const temp=el('textarea');temp.value=output;
      temp.setAttribute('aria-label','Ingredients for '+meal.title);
      temp.className='health-copy-fallback';status.replaceChildren(el('span','Clipboard unavailable. Select and copy this list:'),temp);
      temp.focus();temp.select();
    }
  };
  const renderFilter = () => {
    if (selected !== filters[0] && !filters.includes(selected)) selected=filters[0];
    for (const b of filterArea.querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.filter===selected));
  };
  const renderRecipes = () => {
    const visible=meals.filter(m=>selected===filters[0]||m.tags.includes(selected));
    const openIds = new Set([...resultArea.querySelectorAll('details[open]')].map(d=>d.dataset.meal));
    const active = document.activeElement?.closest('article[data-recipe]')?.dataset.recipe;
    const activeType = document.activeElement?.tagName;
    const nodes = visible.map((m) => {
      const card=el('article',undefined,'card health-card');
      card.dataset.recipe=m.id;
      card.append(el('div',m.instead,'health-swap'));
      card.append(el('h3',m.title));
      const meta=el('div',undefined,'health-meta');
      meta.append(el('span',m.time+' min','pill'),el('span',m.protein,'pill health-protein'));
      card.append(meta,el('p',m.why));
      const details=el('details');details.dataset.meal=m.id;details.open=openIds.has(m.id);
      const ing=el('ul');for(const line of ingredients(m)) ing.append(el('li',line));
      const directions=el('ol');for(const step of m.steps) directions.append(el('li',step));
      const copy=el('button','Copy these ingredients','btn health-copy');copy.type='button';copy.addEventListener('click',()=>copyIngredients(m));
      details.append(el('summary','Ingredients & steps'),el('h4','Ingredients for '+servings),ing,el('h4','Directions'),directions,copy);
      card.append(details);
      return card;
    });
    resultArea.replaceChildren(...nodes);
    if(active && activeType==='SUMMARY') resultArea.querySelector('article[data-recipe="'+active+'"] summary')?.focus();
  };
  filterArea.replaceChildren(...filters.map(f=>{
    const b=el('button',f,'btn health-filter');b.type='button';b.dataset.filter=f;
    b.addEventListener('click',()=>{selected=f;status.textContent='';renderFilter();renderRecipes()});
    return b;
  }));
  servingsControl.addEventListener('change',()=>{servings=Math.max(1,Math.min(6,Number(servingsControl.value)||3));status.textContent='';renderRecipes()});
  renderFilter();renderRecipes();
})();
