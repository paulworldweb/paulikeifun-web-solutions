/* Interactive local-only demo. The only optional persisted data is cart item IDs,
   sizes and quantities. No form data, order history, reservation or payment. */
(() => {
  'use strict';
  const core=globalThis.IvieCore;
  const $=id=>document.getElementById(id);
  const required=['browse-controls','shopping-fallback','results-line','catalog-grid','empty-results','result-count','clear-filters','show-all','search','sort','bag-trigger','bag-count','product-dialog','close-product','detail-image','detail-category','detail-name','detail-price','detail-description','detail-swatch','detail-color','detail-size','detail-quantity','product-form','product-status','bag-dialog','bag-dialog-heading','close-bag','bag-body','bag-review','bag-empty','bag-filled','cart-lines','bag-subtotal','go-checkout','continue-shopping','browse-from-empty','checkout-view','back-to-bag','checkout-form','checkout-name','checkout-email','fill-checkout','delivery-method','checkout-summary-lines','checkout-subtotal','checkout-delivery','checkout-total','checkout-status','success-view','order-reference','order-total','finish-order','store-announcement'];
  if(!core||required.some(id=>!$(id))||typeof $('product-dialog').showModal!=='function'||typeof $('bag-dialog').showModal!=='function')return;
  const KEY='piws-ivie-demo-bag-v1';
  let cart=[];
  try{cart=core.normalizeCart(JSON.parse(localStorage.getItem(KEY)||'[]'));}catch(_){cart=[];}
  const money=core.formatMoney;
  let category='all',activeProduct=null;
  let view='bag';
  const productDialog=$('product-dialog'),bagDialog=$('bag-dialog');
  const categoryButtons=[...document.querySelectorAll('[data-category-filter]')];
  const productCards=[...document.querySelectorAll('.product-card[data-id]')];
  const cardMap=new Map(productCards.map(el=>[el.dataset.id,el]));
  const productButtons=[...document.querySelectorAll('.product-open[data-product]')];
  if(core.products.some(p=>!cardMap.has(p.id)))return;
  function persist(){try{localStorage.setItem(KEY,JSON.stringify(cart));}catch(_){/* cart still works in memory */}}
  function announce(text){$('store-announcement').textContent=text;}
  function setBagCount(){const {count}=core.totals(cart);$('bag-count').textContent=String(count);$('bag-trigger').setAttribute('aria-label',`Open shopping bag, ${count} ${count===1?'item':'items'}`);}
  function setCart(next){cart=core.normalizeCart(next);persist();setBagCount();}
  function renderCatalog(){
    const list=core.searchProducts(category,$('search').value,$('sort').value);
    const match=new Set(list.map(p=>p.id));
    for(const card of productCards)card.hidden=!match.has(card.dataset.id);
    for(const p of list)$('catalog-grid').append(cardMap.get(p.id));
    for(const b of categoryButtons)b.setAttribute('aria-pressed',String(b.dataset.categoryFilter===category));
    $('result-count').textContent=`${list.length} ${list.length===1?'piece':'pieces'}`;
    $('empty-results').hidden=list.length!==0;
  }
  function clearFilters(){category='all';$('search').value='';$('sort').value='featured';renderCatalog();}
  for(const b of categoryButtons)b.addEventListener('click',()=>{category=b.dataset.categoryFilter;renderCatalog();});
  $('search').addEventListener('input',renderCatalog);$('sort').addEventListener('change',renderCatalog);$('clear-filters').addEventListener('click',clearFilters);$('show-all').addEventListener('click',()=>{clearFilters();categoryButtons[0]?.focus();});
  for(const a of document.querySelectorAll('[data-jump-filter]'))a.addEventListener('click',()=>{category=a.dataset.jumpFilter;$('search').value='';$('sort').value='featured';renderCatalog();});
  function openProduct(id){
    const p=core.byId.get(id);if(!p)return;activeProduct=p;
    $('detail-image').src=p.image;$('detail-image').alt=p.alt;$('detail-category').textContent=p.categoryLabel;
    $('detail-name').textContent=p.name;$('detail-price').textContent=money(p.price);$('detail-description').textContent=p.description;
    $('detail-color').textContent=`Colour: ${p.color}`;$('detail-swatch').style.backgroundColor=p.swatch;
    const size=$('detail-size');size.replaceChildren();
    if(p.sizes.length>1){const option=document.createElement('option');option.value='';option.textContent='Select your size';option.disabled=true;option.selected=true;size.append(option);}
    for(const s of p.sizes){const option=document.createElement('option');option.value=s;option.textContent=s;size.append(option);}
    if(p.sizes.length===1)size.value=p.sizes[0];
    $('detail-quantity').value='1';$('product-status').textContent='';
    productDialog.showModal();$('close-product').focus();
  }
  for(const b of productButtons)b.addEventListener('click',()=>openProduct(b.dataset.product));
  $('close-product').addEventListener('click',()=>productDialog.close());
  $('product-form').addEventListener('submit',event=>{
    event.preventDefault();if(!activeProduct||!$('product-form').reportValidity())return;
    const size=$('detail-size').value,quantity=Number($('detail-quantity').value);
    const added=core.addItem(cart,activeProduct.id,size,quantity);
    if(!added.ok){$('product-status').textContent=added.error;return;}
    setCart(added.cart);announce(`${quantity} ${activeProduct.name} added to your shopping bag.`);productDialog.close();openBag();
  });
  $('product-form').addEventListener('input',()=>{$('product-status').textContent='';});
  function node(tag,className,text){const el=document.createElement(tag);if(className)el.className=className;if(text!==undefined)el.textContent=text;return el;}
  function actionButton(text,className,action,line,label){const b=node('button',className,text);b.type='button';b.dataset.action=action;b.dataset.id=line.id;b.dataset.size=line.size;if(label)b.setAttribute('aria-label',label);return b;}
  function renderBag(focusTarget=null){
    const {count,subtotal}=core.totals(cart);$('bag-empty').hidden=count!==0;$('bag-filled').hidden=count===0;$('bag-subtotal').textContent=money(subtotal);
    const lines=$('cart-lines');lines.replaceChildren();
    for(const line of cart){
      const p=core.byId.get(line.id),article=node('article','cart-line');
      const image=node('img');image.src=p.image;image.alt=p.alt;image.width=78;image.height=117;
      const info=node('div'),top=node('div','cart-line-top'),title=node('h3','',p.name),price=node('strong','',money(p.price*line.quantity));
      top.append(title,price);info.append(top,node('p','',`${p.color} · Size: ${line.size}`),node('p','',`${money(p.price)} each`));
      const row=node('div','qty-line'),step=node('div','stepper');step.setAttribute('role','group');step.setAttribute('aria-label',`Quantity for ${p.name}, ${line.size}`);
      const minus=actionButton('−','', 'decrease',line,`Decrease ${p.name}, size ${line.size}, quantity`),plus=actionButton('+','', 'increase',line,`Increase ${p.name}, size ${line.size}, quantity`);plus.disabled=line.quantity>=core.MAX_QUANTITY;
      const qty=node('span','',String(line.quantity));step.append(minus,qty,plus);
      const remove=actionButton('Remove','remove-btn','remove',line,`Remove ${p.name}, size ${line.size}`);row.append(step,remove);info.append(row);article.append(image,info);lines.append(article);
    }
    if(focusTarget){const buttons=[...lines.querySelectorAll('button[data-action]')],matching=buttons.find(b=>b.dataset.id===focusTarget.id&&b.dataset.size===focusTarget.size&&b.dataset.action===focusTarget.action&&!b.disabled);(matching||buttons.find(b=>b.dataset.id===focusTarget.id&&b.dataset.size===focusTarget.size&&!b.disabled)||buttons[0]||$('browse-from-empty')).focus();}
  }
  function renderCheckout(){
    const t=core.totals(cart,$('delivery-method').value);$('checkout-subtotal').textContent=money(t.subtotal);$('checkout-delivery').textContent=t.delivery?money(t.delivery):'Free';$('checkout-total').textContent=money(t.total);
    const list=$('checkout-summary-lines');list.replaceChildren();for(const line of cart){const p=core.byId.get(line.id),li=node('li');li.append(node('span','',`${p.name} × ${line.quantity} (${line.size})`),node('strong','',money(p.price*line.quantity)));list.append(li);}
  }
  function setView(next){
    view=next;$('bag-review').hidden=next!=='bag';$('checkout-view').hidden=next!=='checkout';$('success-view').hidden=next!=='success';$('bag-dialog-heading').textContent=next==='bag'?'Your shopping bag':next==='checkout'?'Demo checkout':'Test order complete';$('bag-body').scrollTop=0;
    if(next==='bag')renderBag();if(next==='checkout')renderCheckout();
  }
  function openBag(){setView('bag');if(!bagDialog.open)bagDialog.showModal();$('close-bag').focus();}
  $('bag-trigger').addEventListener('click',openBag);$('close-bag').addEventListener('click',()=>bagDialog.close());
  $('cart-lines').addEventListener('click',event=>{
    const b=event.target.closest('button[data-action]');if(!b)return;
    const {id,size,action}=b.dataset;if(!core.validVariant(id,size))return;
    if(action==='remove')setCart(core.removeItem(cart,id,size));else if(action==='decrease'||action==='increase')setCart(core.changeQuantity(cart,id,size,action==='increase'?1:-1));else return;
    renderBag({id,size,action});announce(`Shopping bag updated. ${core.totals(cart).count} items.`);
  });
  function closeAndBrowse(){bagDialog.close();$('shop').scrollIntoView({block:'start'});$('bag-trigger').focus({preventScroll:true});}
  for(const id of ['browse-from-empty','continue-shopping','finish-order'])$(id).addEventListener('click',closeAndBrowse);
  $('go-checkout').addEventListener('click',()=>{if(!cart.length)return;$('checkout-status').textContent='';setView('checkout');$('checkout-name').focus();});
  $('back-to-bag').addEventListener('click',()=>{setView('bag');$('go-checkout')?.focus();});
  $('delivery-method').addEventListener('change',renderCheckout);
  $('fill-checkout').addEventListener('click',()=>{$('checkout-name').value='Ada Example';$('checkout-email').value='ada@example.com';$('checkout-status').textContent='';});
  $('checkout-form').addEventListener('submit',event=>{
    event.preventDefault();if(view!=='checkout'||!$('checkout-form').reportValidity())return;
    if(!cart.length){$('checkout-status').textContent='Your shopping bag is empty.';return;}
    const method=$('delivery-method').value;if(!Object.hasOwn(core.deliveryRates,method)){$('checkout-status').textContent='Choose a valid example delivery option.';return;}
    const t=core.totals(cart,method);
    // The generated reference is illustrative only; no order is transmitted or stored.
    const reference='IVIE-DEMO-'+Date.now().toString(36).toUpperCase();
    $('order-reference').textContent=reference;$('order-total').textContent=`Illustrative order total: ${money(t.total)} · ${t.count} ${t.count===1?'item':'items'}`;
    $('checkout-form').reset();$('checkout-status').textContent='';setCart([]);setView('success');$('finish-order').focus();announce('Test order complete. No payment was processed.');
  });
  bagDialog.addEventListener('close',()=>{$('checkout-form').reset();$('checkout-status').textContent='';$('order-reference').textContent='';$('order-total').textContent='';setView('bag');});
  // Defer all payment-like and input controls until listeners have been installed.
  renderCatalog();setBagCount();$('shopping-fallback').hidden=true;$('browse-controls').hidden=false;$('results-line').hidden=false;$('bag-trigger').hidden=false;
  for(const b of productButtons)b.hidden=false;$('product-form').hidden=false;$('checkout-form').hidden=false;
})();
