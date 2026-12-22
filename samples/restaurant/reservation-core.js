(function(root){
'use strict';
const MAX_DAYS=60, seating=90;
const tables=[{id:'T1',seats:2},{id:'T2',seats:2},{id:'T3',seats:4},{id:'T4',seats:4},{id:'T5',seats:6},{id:'T6',seats:8}];
const WAT=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function localParts(now=new Date()){
 const o=Object.fromEntries(WAT.formatToParts(now).map(({type,value})=>[type,value]));
 return {date:o.year+'-'+o.month+'-'+o.day,minute:Number(o.hour)*60+Number(o.minute)};
}
function validDate(date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
 const d=new Date(date+'T00:00:00Z');
 return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===date;
}
function addDays(date,n){const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
const pad=n=>String(n).padStart(2,'0');
const timeLabel=n=>pad(Math.floor(n/60))+':'+pad(n%60);
function dateBounds(now=new Date()){const {date}=localParts(now);return {min:date,max:addDays(date,MAX_DAYS)};}
function schedule(date){
 if(!validDate(date))return [];
 const day=new Date(date+'T00:00:00Z').getUTCDay();
 const open=day===0?13*60:12*60,close=day===0?21*60:day===5||day===6?23*60:22*60;
 const slots=[];for(let t=open;t+seating<=close;t+=seating)slots.push(t);
 return slots;
}
function normalize(value){
 if(!Array.isArray(value))return [];
 const result=[],ids=new Set(),occupied=new Set();
 for(const r of value){
  if(!r||typeof r!=='object'||typeof r.code!=='string'||!/^EKO-[A-Z0-9]{8}$/.test(r.code)||ids.has(r.code)||!validDate(r.date)||!Number.isInteger(r.time)||!schedule(r.date).includes(r.time)||!Number.isInteger(r.guests)||r.guests<1||r.guests>8)continue;
  const table=tables.find(t=>t.id===r.table&&t.seats>=r.guests);
  const key=r.date+'|'+r.time+'|'+r.table;
  if(!table||occupied.has(key))continue;
  ids.add(r.code);occupied.add(key);result.push({code:r.code,date:r.date,time:r.time,guests:r.guests,table:r.table});
 }
 return result;
}
function availableTables(records,date,time,guests){
 if(!Number.isInteger(guests)||guests<1||guests>8)return [];
 const used=new Set(normalize(records).filter(r=>r.date===date&&r.time===time).map(r=>r.table));
 return tables.filter(t=>t.seats>=guests&&!used.has(t.id));
}
function slots(records,date,guests,now=new Date()){
 const {min,max}=dateBounds(now),local=localParts(now);
 if(!validDate(date)||date<min||date>max||!Number.isInteger(guests)||guests<1||guests>8)return [];
 return schedule(date).filter(t=>date!==local.date||t>local.minute).map(time=>({time,available:availableTables(records,date,time,guests).length}));
}
function reserve(records,{date,time,guests,code},now=new Date()){
 const list=normalize(records);
 const slot=slots(list,date,guests,now).find(s=>s.time===time);
 if(!slot||!slot.available)return {ok:false,reason:'That example seating is unavailable. Please choose another time or date.'};
 if(typeof code!=='string'||!/^EKO-[A-Z0-9]{8}$/.test(code)||list.some(r=>r.code===code))return {ok:false,reason:'Could not create a unique demo reference. Please try again.'};
 const table=availableTables(list,date,time,guests)[0];
 const reservation={code,date,time,guests,table:table.id};
 return {ok:true,reservation,records:[...list,reservation]};
}
function cancel(records,code){return normalize(records).filter(r=>r.code!==code);}
function dateLabel(date){return new Intl.DateTimeFormat('en-GB',{dateStyle:'full',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));}
const api={MAX_DAYS,seating,tables,validDate,addDays,localParts,dateBounds,schedule,normalize,availableTables,slots,reserve,cancel,timeLabel,dateLabel};
if(typeof module==='object'&&module.exports)module.exports=api;else root.EkoReservations=api;
})(globalThis);
