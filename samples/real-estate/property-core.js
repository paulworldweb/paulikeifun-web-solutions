(function(root) {
  'use strict';
  const catalog = typeof module === 'object' && module.exports ? require('./catalog.js') : root.TerraCatalog;
  const byId = new Map(catalog.map(p => [p.id, p]));
  const budgets = {sale:[200000000,300000000,500000000,900000000],rent:[20000000,30000000,40000000]};
  const defaults = () => ({purpose:'all',area:'all',type:'all',beds:'all',budget:'all',query:'',sort:'featured',savedOnly:false});
  const allowed = (value, list, fallback='all') => list.includes(value) ? value : fallback;
  function normalizeSaved(value) { return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string' && byId.has(id)))] : []; }
  function toggleSaved(saved, id) { const next=normalizeSaved(saved); return !byId.has(id) ? next : next.includes(id) ? next.filter(v => v!==id) : [...next,id]; }
  function fromQuery(search) {
    const params = new URLSearchParams(search);
    return {...defaults(),purpose:allowed(params.get('purpose'),['sale','rent']),type:allowed(params.get('type'),['terrace','apartment','land']),area:allowed(params.get('area'),['lekki','ikoyi','ajah']),savedOnly:params.get('saved')==='1'};
  }
  function formatMoney(value) {return '₦'+value.toLocaleString('en-NG');}
  function filterListings(filters={},saved=[]) {
    const f={...defaults(),...filters};
    const selectedPurpose=allowed(f.purpose,['sale','rent']);
    const max=Number(f.budget);
    const validBudget=budgets[selectedPurpose]?.includes(max);
    const q=String(f.query||'').trim().toLowerCase();
    const favourites=new Set(normalizeSaved(saved));
    const result=catalog.filter(p =>
      (selectedPurpose==='all'||p.purpose===selectedPurpose)&&
      (f.area==='all'||p.area===f.area)&&
      (f.type==='all'||p.type===f.type)&&
      (f.beds==='all'||(p.beds!==null&&p.beds>=Number(f.beds)))&&
      (!validBudget||p.price<=max)&&
      (!f.savedOnly||favourites.has(p.id))&&
      (!q||[p.name,p.areaLabel,p.typeLabel,p.description].join(' ').toLowerCase().includes(q)));
    if(selectedPurpose!=='all'&&f.sort==='price-asc') result.sort((a,b)=>a.price-b.price);
    if(selectedPurpose!=='all'&&f.sort==='price-desc') result.sort((a,b)=>b.price-a.price);
    return result;
  }
  const api={catalog,get:id=>byId.get(id),budgets,defaults,normalizeSaved,toggleSaved,fromQuery,formatMoney,filterListings};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.TerraCore=api;
})(globalThis);
