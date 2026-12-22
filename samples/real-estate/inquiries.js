(function(){
  'use strict';
  const catalog=globalThis.TerraCatalog, $=id=>document.getElementById(id), form=$('inquiry-form');
  if(!Array.isArray(catalog)||!form)return;
  const find=id=>catalog.find(p=>p.id===id);
  const property=$('property'), request=$('request-type'), result=$('form-result');
  const selected=find(new URLSearchParams(location.search).get('property'));
  function setContext(){
    const p=find(property.value);
    $('selected-context').textContent=p?'Selected property: '+p.name+' — '+p.areaLabel:'';
  }
  function hideResult(){result.hidden=true;}
  form.addEventListener('submit',event=>{
    event.preventDefault();
    if(!form.checkValidity()){form.reportValidity();return;}
    const p=find(property.value);
    $('form-result-message').textContent=(p?'Your example enquiry for '+p.name+' was previewed only. ':'Your example enquiry was previewed only. ')+'No viewing has been booked and no personal information has been sent or stored.';
    form.reset();setContext();result.hidden=false;result.focus();
  });
  form.addEventListener('input',hideResult);
  form.addEventListener('change',()=>{hideResult();setContext();});
  $('fill-example').addEventListener('click',()=>{
    $('name').value='Ada Example';$('email').value='ada@example.com';
    request.value='viewing';property.value=find(property.value)?property.value:(selected?.id||'garden-court');
    $('date').value='';$('message').value='Fictional training enquiry: I would like to explore the property and view its example details.';
    setContext();hideResult();
  });
  if(selected){property.value=selected.id;request.value='viewing';}
  setContext();form.hidden=false;
})();
