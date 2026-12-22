(function(){
  'use strict';
  const core=globalThis.TerraCore, $=id=>document.getElementById(id);
  if(!core||!$('listing-grid'))return;
  const key='piws-terra-demo-saved-v1';
  let saved=[];
  try{saved=core.normalizeSaved(JSON.parse(localStorage.getItem(key)||'[]'));}catch(_){}
  let state=core.fromQuery(location.search), current=null, photoIndex=0, opener=null;
  const purposeButtons=[...document.querySelectorAll('[data-purpose]')];
  const cards=new Map([...document.querySelectorAll('.listing[data-id]')].map(el=>[el.dataset.id,el]));
  const saveButtons=[...document.querySelectorAll('[data-save]')];
  const viewButtons=[...document.querySelectorAll('[data-property]')];
  const dialog=$('property-dialog'), canOpen=dialog&&typeof dialog.showModal==='function';
  function announce(message){$('property-announcement').textContent=message;}
  function updateSaveButton(button,id,detail=false){
    const p=core.get(id), active=saved.includes(id);
    if(!p)return;
    button.textContent=active?(detail?'♥ Saved property':'♥ Saved'):(detail?'♡ Save property':'♡ Save');
    button.setAttribute('aria-pressed',String(active));
    button.setAttribute('aria-label',(active?'Remove saved property ':'Save property ')+p.name);
  }
  function syncSaved(){
    $('saved-count').textContent='('+saved.length+')';
    $('saved-toggle').setAttribute('aria-pressed',String(state.savedOnly));
    saveButtons.forEach(b=>updateSaveButton(b,b.dataset.save));
    if(current)updateSaveButton($('detail-save'),current.id,true);
  }
  function render(){
    const matches=core.filterListings(state,saved);
    const ids=new Set(matches.map(p=>p.id));
    cards.forEach((el,id)=>el.hidden=!ids.has(id));
    matches.forEach(p=>$('listing-grid').append(cards.get(p.id)));
    $('result-count').textContent=matches.length+' '+(matches.length===1?'property':'properties')+(state.savedOnly?' saved':'');
    $('results-empty').hidden=matches.length!==0;
    $('listing-grid').hidden=matches.length===0;
    syncSaved();
  }
  function syncPurpose(){
    purposeButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.purpose===state.purpose)));
    const limits=core.budgets[state.purpose];
    $('budget').replaceChildren(new Option(limits?'Any price':'Select sale / rent','all'));
    if(limits)limits.forEach(n=>$('budget').add(new Option('Up to '+core.formatMoney(n)+(state.purpose==='rent'?' / year':''),String(n))));
    $('budget').disabled=!limits;
    $('sort').disabled=!limits;
    $('budget-label').textContent=state.purpose==='rent'?'Max. annual rent':state.purpose==='sale'?'Max. asking price':'Max. price';
    $('budget-note').textContent=limits?(state.purpose==='rent'?'All rents below are annual examples.':'All asking prices are illustrative sale prices.'):'Choose sale or rent to filter and sort prices. Rental prices are annual.';
    $('budget').value=state.budget;
    $('sort').value=state.sort;
  }
  function syncState(){
    $('search').value=state.query;
    ['area','type','beds'].forEach(id=>$(id).value=state[id]);
    syncPurpose();render();
  }
  function reset(){state=core.defaults();syncState();}
  function toggle(id,button){
    const p=core.get(id);if(!p)return;
    saved=core.toggleSaved(saved,id);
    try{localStorage.setItem(key,JSON.stringify(saved));}catch(_){}
    render();
    announce(p.name+(saved.includes(id)?' added to':' removed from')+' saved properties.');
    if(button&&state.savedOnly&&!saved.includes(id)&&!dialog.open)$('saved-toggle').focus();
  }
  function showPhoto(){
    const photo=current.photos[photoIndex];
    $('gallery-image').src=photo.src;$('gallery-image').alt=photo.alt;
    $('gallery-caption').textContent='AI-generated illustration · '+photo.alt;
    $('gallery-count').textContent=(photoIndex+1)+' / '+current.photos.length;
    $('gallery-prev').disabled=photoIndex===0;
    $('gallery-next').disabled=photoIndex===current.photos.length-1;
  }
  function openProperty(id,button){
    const p=core.get(id);
    if(!p||!canOpen)return;
    current=p;photoIndex=0;opener=button;
    $('detail-location').textContent=p.areaLabel+' · '+p.typeLabel+' · '+(p.purpose==='sale'?'For sale':'For rent');
    $('detail-name').textContent=p.name;
    $('detail-price').textContent=core.formatMoney(p.price)+(p.purpose==='rent'?' / year':'');
    $('detail-description').textContent=p.details;
    const specs=p.beds===null?[p.areaSqm+' m² plot']:[p.beds+' beds',p.baths+' baths',p.areaSqm+' m²'];
    $('detail-specs').replaceChildren(...specs.map(s=>{const el=document.createElement('span');el.textContent=s;return el;}));
    $('detail-features').replaceChildren(...p.features.map(s=>{const el=document.createElement('li');el.textContent=s;return el;}));
    $('detail-enquire').href='inquiries.html?property='+encodeURIComponent(p.id)+'#viewing';
    updateSaveButton($('detail-save'),id,true);
    showPhoto();dialog.showModal();dialog.scrollTop=0;$('close-property').focus();
  }
  purposeButtons.forEach(b=>b.addEventListener('click',()=>{
    if(state.purpose===b.dataset.purpose)return;
    state.purpose=b.dataset.purpose;state.budget='all';state.sort='featured';syncPurpose();render();
  }));
  $('search').addEventListener('input',e=>{state.query=e.target.value;render();});
  ['area','type','beds','budget','sort'].forEach(id=>$(id).addEventListener('change',e=>{state[id]=e.target.value;render();}));
  $('saved-toggle').addEventListener('click',()=>{state.savedOnly=!state.savedOnly;render();});
  $('reset-filters').addEventListener('click',reset);
  $('clear-empty').addEventListener('click',()=>{reset();$('search').focus();});
  saveButtons.forEach(b=>{b.addEventListener('click',()=>toggle(b.dataset.save,b));b.hidden=false;});
  if(canOpen){
    viewButtons.forEach(b=>{b.addEventListener('click',()=>openProperty(b.dataset.property,b));b.hidden=false;});
    $('close-property').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>{if(opener&&!opener.closest('.listing').hidden)opener.focus();else $('saved-toggle').focus();current=null;opener=null;});
    $('gallery-prev').addEventListener('click',()=>{if(current&&photoIndex>0){photoIndex--;showPhoto();}});
    $('gallery-next').addEventListener('click',()=>{if(current&&photoIndex<current.photos.length-1){photoIndex++;showPhoto();}});
    $('detail-save').addEventListener('click',()=>{if(current)toggle(current.id,$('detail-save'));});
  }
  window.addEventListener('storage',e=>{if(e.key===key||e.key===null){try{saved=core.normalizeSaved(JSON.parse(localStorage.getItem(key)||'[]'));}catch(_){saved=[];}render();}});
  syncState();
  $('filter-panel').hidden=false;$('result-line').hidden=false;$('listings-fallback').hidden=true;
})();
