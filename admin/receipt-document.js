/* PIWS Step 10E: read-only individual verified payment receipt.
   No writes, real payment verification, collection, refunds or document delivery. */
(() => {
  "use strict";
  const $=id=>document.getElementById(id),app=$("document-app"),gate=$("gate"),printButton=$("print-button");
  const paymentId=new URLSearchParams(location.search).get("id")||"";
  // Explicit document projections. Do not retrieve internal notes, actor IDs,
  // correction reasons, client contacts, storage paths or bank information.
  const paymentFields="id,payment_number,receipt_number,invoice_id,currency,is_test,amount,payment_method,payment_reference,payment_date,status,created_at,verified_at,closed_at";
  const invoiceFields="id,invoice_number,contract_id,source_contract_number,contract_total,currency,is_test,description,amount,status,issued_at";
  const totalFields="invoice_id,invoice_number,contract_id,currency,is_test,invoice_status,invoice_amount,verified_amount,balance_due,payment_status";
  const contractFields="id,contract_number,status,is_test,currency,title,total,provider_legal_name,provider_address,client_legal_name,client_address";
  const printableIds=["receipt-number","payment-number","invoice-number","contract-number","provider-name","provider-address","client-name","client-address","project-title","invoice-description","payment-reference","payment-method","payment-date","verified-date","receipt-amount","checked-at","invoice-amount","verified-amount","balance-due"];
  const methods={bank_transfer:"Bank transfer",cash:"Cash",other:"Other"};
  const moneyFormat=new Intl.NumberFormat("en-NG",{maximumFractionDigits:0});
  const calendarFormat=new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"UTC"});
  const dateTimeFormat=new Intl.DateTimeFormat("en-NG",{year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",hour12:true,timeZone:"Africa/Lagos"});
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let client,userId=null,authorized=false,busy=false,idleTimer,lastActivity=0,printTimer,snapshot=null;
  const text=(id,value)=>{$(id).textContent=String(value??"");};
  const hasText=v=>typeof v==="string"&&v.trim()!=="";
  const dataOrThrow=r=>{if(r.error)throw Error("Unable to read an authorized receipt. Return to Client Invoices.");return r.data;};
  function cents(v){
    const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(v??"").trim());
    if(!m)throw Error("A saved receipt amount is invalid.");
    return BigInt(m[1])*100n+BigInt((m[2]||"").padEnd(2,"0"));
  }
  function money(n){return "₦"+moneyFormat.format(n/100n)+"."+String(n%100n).padStart(2,"0");}
  function calendar(v){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(v||""))throw Error("Invalid payment date.");
    const d=new Date(v+"T00:00:00Z");
    if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==v)throw Error("Invalid payment date.");
    return calendarFormat.format(d);
  }
  function timestamp(v){
    if(!hasText(v)||Number.isNaN(new Date(v).getTime()))throw Error("A required saved timestamp is unavailable.");
    return new Date(v);
  }
  function shownTime(v){return dateTimeFormat.format(timestamp(v))+" WAT";}
  function resetPrint(){document.body.removeAttribute("data-print-ready");clearTimeout(printTimer);}
  function hide(message){
    authorized=false;app.hidden=true;gate.hidden=false;printButton.disabled=true;snapshot=null;
    resetPrint();clearTimeout(idleTimer);
    for(const id of printableIds)text(id,"");
    text("print-notice","");document.title="PIWS | Payment Receipt";
    text("gate-message",message||"Receipt preview closed.");
  }
  function goLogin(){
    window.PIWSAdminAccess.seal("Administrator sign-in required.");hide("Administrator sign-in required.");location.replace("./");}
  function resetIdle(){
    if(!authorized||Date.now()-lastActivity<1000)return;
    lastActivity=Date.now();clearTimeout(idleTimer);
    idleTimer=setTimeout(async()=>{
      window.PIWSAdminAccess.seal("Session expired.");
      hide("Session expired.");
      try{await client.auth.signOut({scope:"local"});}catch(e){console.error("PIWS receipt sign-out",e);}
      finally{goLogin();}
    },30*60*1000);
  }
  async function verify(){
    const {data,error}=await client.auth.refreshSession();
    const sessionUser=data?.session?.user?.id;
    if(error||!sessionUser||(userId&&userId!==sessionUser)){goLogin();return false;}
    const admin = await window.PIWSAdminAccess.check(client, sessionUser, { unlock: true });
    if(!admin.data){hide("Administrator access required.");await window.PIWSAdminAccess.denyPage(client,admin.reason,sessionUser);return false;}
    userId=sessionUser;return true;
  }
  function validatePayment(p){
    if(!p||p.id!==paymentId||p.is_test!==false||p.currency!=="NGN"||p.status!=="verified"||p.closed_at!==null)
      throw Error("An active verified production payment is required. Pending, voided and reversed payments cannot produce an active receipt.");
    if(!uuid.test(p.invoice_id||"")||!/^PIWS-PAYMENT-\d{4,}$/.test(p.payment_number||"")||
      p.receipt_number!==p.payment_number.replace("PAYMENT","RECEIPT")||
      !Object.hasOwn(methods,p.payment_method)||! /^[A-Z0-9][A-Z0-9._/-]*$/.test(p.payment_reference||"")||/^TEST-/.test(p.payment_reference||"")||
      p.payment_reference.length>120)
      throw Error("The saved payment details are incomplete or invalid.");
    calendar(p.payment_date);
    if(timestamp(p.verified_at)<timestamp(p.created_at))throw Error("The saved verification timestamp is invalid.");
    if(cents(p.amount)<=0n)throw Error("The saved payment amount is invalid.");
  }
  function validate(p,i,t,c){
    validatePayment(p);
    if(!i||i.id!==p.invoice_id||i.status!=="issued"||i.is_test!==false||i.currency!==p.currency)
      throw Error("The payment is not linked to an issued invoice.");
    for(const field of ["invoice_number","contract_id","source_contract_number","description"])
      if(!hasText(i[field]))throw Error("The saved invoice details are incomplete.");
    timestamp(i.issued_at);
    if(!t||t.invoice_id!==i.id||t.invoice_number!==i.invoice_number||t.contract_id!==i.contract_id||
      t.currency!==i.currency||t.is_test!==false||t.invoice_status!=="issued")
      throw Error("The invoice totals do not match the payment linkage.");
    if(!c||c.id!==i.contract_id||c.contract_number!==i.source_contract_number||c.is_test!==false||
      c.status!=="signed"||c.currency!==p.currency)
      throw Error("A signed contract is required for a receipt.");
    for(const field of ["title","provider_legal_name","provider_address","client_legal_name","client_address"])
      if(!hasText(c[field]))throw Error("The saved billing parties are incomplete.");
    const amount=cents(p.amount),invoiceAmount=cents(i.amount),verified=cents(t.verified_amount),balance=cents(t.balance_due);
    if(invoiceAmount<=0n||cents(i.contract_total)<invoiceAmount||cents(i.contract_total)!==cents(c.total)||
      invoiceAmount!==cents(t.invoice_amount)||amount>verified||verified>invoiceAmount||balance!==invoiceAmount-verified)
      throw Error("The saved payment and invoice totals do not reconcile. Reopen the preview.");
    const expected=balance===0n?"paid":"partially_paid";
    if(t.payment_status!==expected)throw Error("The saved invoice payment status does not reconcile.");
    return {payment:p,invoice:i,totals:t,contract:c,amount,invoiceAmount,verified,balance,checked:new Date()};
  }
  function projection(fields,row){return fields.split(",").map(k=>row[k]??null);}
  function fingerprint(r){
    return JSON.stringify([[paymentFields,r.payment],[invoiceFields,r.invoice],[totalFields,r.totals],[contractFields,r.contract]].map(([fields,row])=>projection(fields,row)));
  }
  async function readPayment(){
    return dataOrThrow(await client.from("invoice_payments").select(paymentFields).eq("id",paymentId).eq("is_test",false).maybeSingle());
  }
  async function readReceipt(){
    const p=await readPayment();validatePayment(p);
    const [ir,tr]=await Promise.all([
      client.from("client_invoices").select(invoiceFields).eq("id",p.invoice_id).eq("is_test",false).maybeSingle(),
      client.from("piws_invoice_totals").select(totalFields).eq("invoice_id",p.invoice_id).eq("is_test",false).maybeSingle()
    ]);
    const i=dataOrThrow(ir),t=dataOrThrow(tr);
    if(!i||i.id!==p.invoice_id||i.status!=="issued"||i.is_test!==false)throw Error("The linked issued invoice is unavailable.");
    const c=dataOrThrow(await client.from("client_contracts").select(contractFields).eq("id",i.contract_id).eq("is_test",false).maybeSingle());
    // Re-read the selected payment to catch a reversal during these separate reads.
    const latest=await readPayment();validatePayment(latest);
    if(JSON.stringify(projection(paymentFields,p))!==JSON.stringify(projection(paymentFields,latest)))
      throw Error("The payment changed while being checked. Reopen the receipt.");
    return validate(latest,i,t,c);
  }
  function render(r){
    const p=r.payment,i=r.invoice,c=r.contract;
    text("receipt-number",p.receipt_number);text("payment-number",p.payment_number);
    text("invoice-number",i.invoice_number);text("contract-number",i.source_contract_number);
    text("provider-name",c.provider_legal_name);text("provider-address",c.provider_address);
    text("client-name",c.client_legal_name);text("client-address",c.client_address);
    text("project-title",c.title);text("invoice-description",i.description);
    text("payment-reference",p.payment_reference);text("payment-method",methods[p.payment_method]);
    text("payment-date",calendar(p.payment_date));text("verified-date",shownTime(p.verified_at));
    text("receipt-amount",money(r.amount));text("invoice-amount",money(r.invoiceAmount));
    text("verified-amount",money(r.verified));text("balance-due",money(r.balance));
    text("checked-at",dateTimeFormat.format(r.checked)+" WAT");
    document.title=p.receipt_number+" | PIWS Receipt";
  }
  async function initialize(){
    try{

      if(!window.supabase?.createClient||!window.PIWS_SUPABASE_URL||!window.PIWS_SUPABASE_PUBLISHABLE_KEY)
        throw Error("PIWS configuration could not be loaded.");
      client=window.supabase.createClient(window.PIWS_SUPABASE_URL,window.PIWS_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
      if(!await verify())return;
      if(!uuid.test(paymentId))throw Error("Open a verified payment from Client Invoices.");
      authorized=true;
      client.auth.onAuthStateChange((event,session)=>{
        if(authorized&&(event==="SIGNED_OUT"||(session?.user?.id&&session.user.id!==userId)))goLogin();
      });
      ["mousemove","mousedown","keydown","touchstart","scroll"].forEach(n=>window.addEventListener(n,resetIdle,{passive:true}));
      resetIdle();
      const r=await readReceipt();if(!authorized)return;
      render(r);snapshot=fingerprint(r);gate.hidden=true;app.hidden=false;printButton.disabled=false;
    }catch(e){hide(e?.message||"Could not load the receipt.");}
  }
  printButton.addEventListener("click",async()=>{
    if(!authorized||busy)return;
    busy=true;printButton.disabled=true;resetPrint();text("print-notice","Rechecking the verified payment and invoice totals…");
    try{
      if(!await verify()||!authorized)return;
      const logo=$("brand-logo");
      if(typeof logo.decode==="function"){
        try{await logo.decode();}catch(_){throw Error("PIWS logo could not load. Reopen before printing.");}
      }
      const r=await readReceipt();if(!authorized)return;
      const next=fingerprint(r);render(r);
      if(next!==snapshot){
        snapshot=next;text("print-notice","The receipt or current invoice totals changed. Review the refreshed preview, then click Print / Save PDF again.");
        return;
      }
      text("print-notice","Choose Save as PDF in the browser print dialog. Receipt reflects payment verified by PIWS administration; it is not an independent bank confirmation.");
      document.body.setAttribute("data-print-ready","true");window.print();
      if(document.body.getAttribute("data-print-ready")==="true")printTimer=setTimeout(resetPrint,60000);
    }catch(e){hide("Unable to print safely: "+(e?.message||"Reopen this receipt."));}
    finally{busy=false;printButton.disabled=!authorized;}
  });
  window.addEventListener("afterprint",resetPrint);
  window.addEventListener("pagehide",()=>hide("Receipt preview closed."));
  initialize();
})();
