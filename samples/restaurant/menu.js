(function(){
'use strict';
const api=globalThis.EkoMenu,$=id=>document.getElementById(id);
if(!api||!$('menu-grid'))return;
const buttons=[...document.querySelectorAll('[data-category]')], cards=new Map([...document.querySelectorAll('[data-menu-id]')].map(c=>[c.dataset.menuId,c]));
const query=new URLSearchParams(location.search);
let category=Object.prototype.hasOwnProperty.call(api.categories,query.get('category'))?query.get('category'):'all', search='',sort='featured',opener=null;
function render(){
 const items=api.filter({category,query:search,sort}), ids=new Set(items.map(p=>p.id));
 cards.forEach((el,id)=>el.hidden=!ids.has(id));
 items.forEach(p=>$('menu-grid').append(cards.get(p.id)));
 buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.category===category)));
 $('menu-count').textContent=items.length+' '+(items.length===1?'dish':'dishes');
 $('menu-grid').hidden=items.length===0;$('menu-empty').hidden=items.length!==0;
}
function reset(){category='all';search='';sort='featured';$('menu-search').value='';$('menu-sort').value='featured';render();}
buttons.forEach(b=>b.addEventListener('click',()=>{category=b.dataset.category;render();}));
$('menu-search').addEventListener('input',e=>{search=e.target.value;render();});
$('menu-sort').addEventListener('change',e=>{sort=e.target.value;render();});
$('reset-menu').addEventListener('click',reset);
$('clear-menu').addEventListener('click',()=>{reset();$('menu-search').focus();});
const dialog=$('dish-dialog');
if(dialog&&typeof dialog.showModal==='function'){
 document.querySelectorAll('[data-dish]').forEach(b=>{
  b.addEventListener('click',()=>{
   const p=api.get(b.dataset.dish);if(!p)return;
   opener=b;
   $('dish-image').src='assets/'+p.photo;$('dish-image').alt=p.alt;
   $('dish-category').textContent=api.categories[p.category];$('dish-name').textContent=p.name;
   $('dish-price').textContent=api.formatMoney(p.price);$('dish-detail').textContent=p.detail;
   $('dish-heat').textContent='Illustrative spice level: '+p.heat;
   dialog.showModal();$('close-dish').focus();
  });
  b.hidden=false;
 });
 $('close-dish').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>{if(opener)opener.focus();opener=null;});
}
render();$('menu-controls').hidden=false;$('menu-result').hidden=false;
})();
