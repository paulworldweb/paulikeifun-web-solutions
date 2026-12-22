/* Pure storefront logic, shared by the browser and the local tests. No network. */
(function(root){
  'use strict';
  const products = typeof module==='object' && module.exports ? require('./catalog.js') : root.IvieCatalog;
  const byId = new Map(products.map(p=>[p.id,p]));
  const MAX_QUANTITY=10;
  const deliveryRates=Object.freeze({lagos:3500,nationwide:6500,pickup:0});
  const formatMoney=amount=>'₦'+new Intl.NumberFormat('en-NG',{maximumFractionDigits:0}).format(amount);
  function validVariant(id,size){return byId.has(id)&&byId.get(id).sizes.includes(size)}
  function normalizeCart(raw){
    const out=[];
    if(!Array.isArray(raw))return out;
    for(const item of raw.slice(0,200)){
      if(!item||!validVariant(item.id,item.size)||!Number.isSafeInteger(item.quantity)||item.quantity<1)continue;
      const line=out.find(l=>l.id===item.id&&l.size===item.size);
      if(line)line.quantity=Math.min(MAX_QUANTITY,line.quantity+Math.min(MAX_QUANTITY,item.quantity));
      else out.push({id:item.id,size:item.size,quantity:Math.min(MAX_QUANTITY,item.quantity)});
    }
    return out;
  }
  function addItem(raw,id,size,quantity){
    const cart=normalizeCart(raw);
    if(!validVariant(id,size))return {ok:false,cart,error:'Choose an available example size.'};
    if(!Number.isSafeInteger(quantity)||quantity<1||quantity>MAX_QUANTITY)return {ok:false,cart,error:'Select a quantity from 1 to 10.'};
    const line=cart.find(l=>l.id===id&&l.size===size);
    const current=line?line.quantity:0;
    if(current+quantity>MAX_QUANTITY)return {ok:false,cart,error:current===MAX_QUANTITY?'This variant has reached the demo limit of 10.':`Only ${MAX_QUANTITY-current} more can be added for this size.`};
    if(line)line.quantity+=quantity;else cart.push({id,size,quantity});
    return {ok:true,cart};
  }
  function changeQuantity(raw,id,size,delta){
    const cart=normalizeCart(raw);if(![1,-1].includes(delta))return cart;
    const line=cart.find(l=>l.id===id&&l.size===size);if(!line)return cart;
    line.quantity=Math.min(MAX_QUANTITY,line.quantity+delta);
    return cart.filter(l=>l.quantity>0);
  }
  function removeItem(raw,id,size){return normalizeCart(raw).filter(l=>l.id!==id||l.size!==size)}
  function totals(raw,method=null){
    const cart=normalizeCart(raw);
    const subtotal=cart.reduce((sum,l)=>sum+byId.get(l.id).price*l.quantity,0);
    const count=cart.reduce((sum,l)=>sum+l.quantity,0);
    const delivery=count>0 && Object.hasOwn(deliveryRates,method)?deliveryRates[method]:0;
    return {count,subtotal,delivery,total:subtotal+delivery};
  }
  function searchProducts(category='all',query='',sort='featured'){
    const q=String(query).trim().toLocaleLowerCase('en-NG');
    const result=products.filter(p=>(category==='all'||p.category===category)&&(!q||[p.name,p.color,p.categoryLabel,p.description].join(' ').toLocaleLowerCase('en-NG').includes(q)));
    if(sort==='price-asc')result.sort((a,b)=>a.price-b.price);
    if(sort==='price-desc')result.sort((a,b)=>b.price-a.price);
    if(sort==='name')result.sort((a,b)=>a.name.localeCompare(b.name,'en-NG'));
    return result;
  }
  const api=Object.freeze({products,byId,MAX_QUANTITY,deliveryRates,formatMoney,validVariant,normalizeCart,addItem,changeQuantity,removeItem,totals,searchProducts});
  if(typeof module==='object'&&module.exports)module.exports=api;else root.IvieCore=api;
})(globalThis);
