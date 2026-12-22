(function(){
'use strict';
const api=globalThis.EkoReservations,$=id=>document.getElementById(id),form=$('booking-form');
if(!api||!form)return;
const KEY='piws-eko-demo-reservations-v1';
const dateInput=$('visit-date'),guestsInput=$('party-size'),slotGrid=$('time-slots'),confirm=$('confirm-booking');
let records=[],selected=null,storageOK=true;
function storageWarning(){storageOK=false;$('storage-notice').hidden=false;}
function load(){
 if(!storageOK)return;
 try{const raw=localStorage.getItem(KEY);records=api.normalize(raw?JSON.parse(raw):[]);}
 catch(_){storageWarning();}
}
function save(next){
 records=api.normalize(next);
 if(storageOK){try{localStorage.setItem(KEY,JSON.stringify(records));}catch(_){storageWarning();}}
}
function bounds(){const {min,max}=api.dateBounds();dateInput.min=min;dateInput.max=max;return {min,max};}
function clearError(){$('booking-error').hidden=true;$('booking-error').textContent='';}
function error(message){const node=$('booking-error');node.textContent=message;node.hidden=false;}
function choices(){return api.slots(records,dateInput.value,Number(guestsInput.value));}
function selectionText(){
 const people=Number(guestsInput.value), date=dateInput.value;
 $('selection-text').textContent=selected===null?'Choose a seating time to continue.':api.dateLabel(date)+' · '+api.timeLabel(selected)+' WAT · '+people+' '+(people===1?'guest':'guests')+' · 90 minutes';
 confirm.disabled=selected===null;
}
function renderSlots(focusTime=null){
 bounds();
 const slots=choices(), date=dateInput.value;
 if(!slots.some(s=>s.time===selected&&s.available>0))selected=null;
 let focusTarget=null;
 const nodes=slots.map(s=>{
  const b=document.createElement('button');b.type='button';b.className='slot';b.disabled=s.available===0;
  b.setAttribute('aria-pressed',String(s.time===selected));
  b.setAttribute('aria-label',api.timeLabel(s.time)+' WAT, '+(s.available?s.available+' example '+(s.available===1?'table':'tables')+' available':'unavailable'));
  const time=document.createElement('span');time.textContent=api.timeLabel(s.time);const text=document.createElement('small');text.textContent=s.available?s.available+' '+(s.available===1?'table':'tables'):'Unavailable';
  b.append(time,text);b.addEventListener('click',()=>{selected=s.time;clearError();renderSlots(s.time);});
  if(s.time===focusTime&&!b.disabled)focusTarget=b;
  return b;
 });
 slotGrid.replaceChildren(...nodes);
 const available=slots.filter(s=>s.available>0).length;
 $('availability-note').textContent=available?available+' example '+(available===1?'seating time':'seating times')+' available for your party.':api.validDate(date)?'No available example seating times. Please choose a different date or party size.':'Choose a valid date to see availability.';
 selectionText();if(focusTarget)focusTarget.focus();
}
function renderBookings(){
 const list=$('saved-bookings');
 const sorted=[...records].sort((a,b)=>a.date.localeCompare(b.date)||a.time-b.time);
 list.replaceChildren(...sorted.map(r=>{
  const article=document.createElement('article');article.className='saved-booking';
  const first=document.createElement('div');const code=document.createElement('h3');code.textContent=r.code;
  const details=document.createElement('p');details.textContent=api.dateLabel(r.date)+' · '+api.timeLabel(r.time)+' WAT';first.append(code,details);
  const party=document.createElement('p');party.textContent=r.guests+' '+(r.guests===1?'guest':'guests')+' · Example table '+r.table;
  const cancel=document.createElement('button');cancel.type='button';cancel.className='btn outline';cancel.textContent='Cancel demo booking';cancel.setAttribute('aria-label','Cancel demo reservation '+r.code);
  cancel.addEventListener('click',()=>{
   load();save(api.cancel(records,r.code));renderBookings();renderSlots();
   $('cancel-status').textContent='Example reservation '+r.code+' cancelled. The table is available again.';
   if($('confirmation-code').textContent===r.code){$('booking-result').hidden=true;form.hidden=false;}
   const nextButton=list.querySelector("button");if(nextButton)nextButton.focus();else $('booking-empty').focus(); 
  });
  article.append(first,party,cancel);return article;
 }));
 list.hidden=sorted.length===0;$('booking-empty').hidden=sorted.length!==0;
}
function newCode(){
 for(let i=0;i<20;i++){
  let tail;
  if(globalThis.crypto&&typeof crypto.getRandomValues==='function'){
   tail=Array.from(crypto.getRandomValues(new Uint8Array(4)),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
  }else tail=Math.floor(Math.random()*0x100000000).toString(16).padStart(8,'0').toUpperCase();
  const code='EKO-'+tail;if(!records.some(r=>r.code===code))return code;
 }
 return '';
}
function resetForm(){
 form.reset();const {min}=bounds();dateInput.value=api.addDays(min,1);guestsInput.value='2';selected=null;clearError();renderSlots();
}
dateInput.addEventListener('change',()=>{selected=null;clearError();load();renderSlots();});
guestsInput.addEventListener('change',()=>{selected=null;clearError();load();renderSlots();});
$('fill-example').addEventListener('click',()=>{
 $('guest-name').value='Ada Example';$('guest-email').value='ada@example.com';$('occasion').value='Family gathering';$('notes').value='Fictional demo: a quiet table, if available.';
 if(selected===null){const first=choices().find(s=>s.available>0);if(first)selected=first.time;renderSlots();}
});
form.addEventListener('submit',event=>{
 event.preventDefault();clearError();
 if(!form.checkValidity()){form.reportValidity();return;}
 load();
 if(selected===null){error('Please select an available seating time.');return;}
 const result=api.reserve(records,{date:dateInput.value,time:selected,guests:Number(guestsInput.value),code:newCode()});
 if(!result.ok){error(result.reason);renderSlots();renderBookings();return;}
 save(result.records);
 const r=result.reservation;
 $('confirmation-code').textContent=r.code;
 $('confirmation-details').textContent=api.dateLabel(r.date)+' · '+api.timeLabel(r.time)+' WAT · '+r.guests+' '+(r.guests===1?'guest':'guests')+' · Example table '+r.table;
 resetForm();form.hidden=true;$('booking-result').hidden=false;renderBookings();$('booking-result').focus();
});
$('book-another').addEventListener('click',()=>{$('booking-result').hidden=true;form.hidden=false;resetForm();dateInput.focus();});
window.addEventListener('storage',e=>{if(e.key===KEY||e.key===null){load();renderSlots();renderBookings();}});
load();resetForm();renderBookings();form.hidden=false;
})();
