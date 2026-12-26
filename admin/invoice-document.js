/* PIWS Step 10C: read-only print preview of issued TEST invoices.
   Does not write to Supabase, send an invoice, collect funds or generate receipts. */
(() => {
  "use strict";
  const $=id=>document.getElementById(id),app=$("document-app"),gate=$("gate"),printButton=$("print-button");
  const invoiceId=new URLSearchParams(location.search).get("id")||"";
  // Explicit document projections: no private notes, contact details, signed
  // document paths, payment references, actor IDs or activity history.
  const invoiceFields="id,invoice_number,contract_id,source_contract_number,contract_total,currency,is_test,description,amount,due_date,status,issued_at";
  const totalFields="invoice_id,invoice_number,contract_id,currency,is_test,invoice_status,due_date,invoice_amount,verified_amount,balance_due,payment_status,is_overdue";
  const contractFields="id,contract_number,status,is_test,currency,title,total,provider_legal_name,provider_address,client_legal_name,client_address,payment_terms";
  const printableIds=["invoice-description","payment-status","invoice-number","contract-number","issue-date","due-date","provider-name","provider-address","client-name","client-address","project-title","line-description","line-amount","invoice-amount","verified-amount","balance-due","checked-at","contract-total","payment-terms"];
  const moneyFormat=new Intl.NumberFormat("en-NG",{maximumFractionDigits:0});
  const calendarFormat=new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"UTC"});
  const dateFormat=new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"Africa/Lagos"});
  const checkedFormat=new Intl.DateTimeFormat("en-NG",{year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",hour12:true,timeZone:"Africa/Lagos"});
  const statusText={unpaid:"UNPAID",partially_paid:"PARTIALLY PAID",paid:"PAID"};
  let client,userId=null,authorized=false,busy=false,idleTimer,lastActivity=0,printTimer,snapshot=null;
  const text=(id,value)=>{$(id).textContent=String(value??"");};
  const hasText=v=>typeof v==="string"&&v.trim()!=="";
  function dataOrThrow(r){if(r.error)throw r.error;return r.data;}
  // Parse decimal values as integer kobo before comparison/display.
  function cents(v){
    const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(v??"").trim());
    if(!m)throw Error("A saved invoice amount is invalid.");
    return BigInt(m[1])*100n+BigInt((m[2]||"").padEnd(2,"0"));
  }
  function money(n){return "₦"+moneyFormat.format(n/100n)+"."+String(n%100n).padStart(2,"0");}
  function calendar(value){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value||""))throw Error("Invoice due date is unavailable.");
    const d=new Date(value+"T00:00:00Z");
    if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==value)throw Error("Invoice due date is invalid.");
    return calendarFormat.format(d);
  }
  function issueDate(value){
    if(!hasText(value)||Number.isNaN(new Date(value).getTime()))throw Error("Invoice issued date is unavailable.");
    return dateFormat.format(new Date(value));
  }
  function resetPrint(){document.body.removeAttribute("data-print-ready");clearTimeout(printTimer);}
  function hide(message){
    authorized=false;app.hidden=true;gate.hidden=false;printButton.disabled=true;
    snapshot=null;resetPrint();clearTimeout(idleTimer);
    for(const id of printableIds)text(id,"");
    text("print-notice","");document.title="PIWS | Invoice — Test Copy";
    text("gate-message",message||"Invoice preview closed.");
  }
  function goLogin(){
    window.PIWSAdminAccess.seal("Administrator sign-in required.");hide("Administrator sign-in required.");location.replace("./");}
  function resetIdle(){
    if(!authorized||Date.now()-lastActivity<1000)return;
    lastActivity=Date.now();clearTimeout(idleTimer);
    idleTimer=setTimeout(async()=>{
      window.PIWSAdminAccess.seal("Session expired.");
      hide("Session expired.");
      try{await client.auth.signOut({scope:"local"});}catch(e){console.error("PIWS invoice sign-out",e);}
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
  function validate(i,t,c){
    if(!i||i.id!==invoiceId||i.status!=="issued"||i.is_test!==true||i.currency!=="NGN")
      throw Error("Only issued NGN TEST invoices can be previewed. Return to Client Invoices.");
    for(const field of ["invoice_number","contract_id","source_contract_number","description"])
      if(!hasText(i[field]))throw Error("The saved invoice is incomplete.");
    issueDate(i.issued_at);calendar(i.due_date);
    if(!t||t.invoice_id!==i.id||t.invoice_number!==i.invoice_number||t.contract_id!==i.contract_id||
      t.currency!==i.currency||t.is_test!==true||t.invoice_status!=="issued"||t.due_date!==i.due_date)
      throw Error("The invoice and balance records could not be reconciled. Reopen the preview.");
    if(!c||c.id!==i.contract_id||c.contract_number!==i.source_contract_number||c.is_test!==true||
      c.status!=="signed"||c.currency!=="NGN")
      throw Error("A signed TEST contract is required for this invoice.");
    for(const field of ["title","provider_legal_name","provider_address","client_legal_name","client_address","payment_terms"])
      if(!hasText(c[field]))throw Error("The saved test contract billing details are incomplete.");
    const amount=cents(i.amount),contractTotal=cents(i.contract_total),verified=cents(t.verified_amount),balance=cents(t.balance_due);
    if(amount<=0n||contractTotal<amount||contractTotal!==cents(c.total)||amount!==cents(t.invoice_amount)||verified>amount||balance!==amount-verified)
      throw Error("The saved invoice totals do not reconcile. Reopen the preview.");
    const expected=balance===0n?"paid":verified>0n?"partially_paid":"unpaid";
    if(t.payment_status!==expected||typeof t.is_overdue!=="boolean"||(balance===0n&&t.is_overdue))
      throw Error("The saved invoice payment status could not be reconciled.");
    return {invoice:i,totals:t,contract:c,amount,verified,balance,contractTotal,checked:new Date()};
  }
  async function readInvoice(){
    const [ir,tr]=await Promise.all([
      client.from("client_invoices").select(invoiceFields).eq("id",invoiceId).eq("is_test",true).maybeSingle(),
      client.from("piws_invoice_totals").select(totalFields).eq("invoice_id",invoiceId).eq("is_test",true).maybeSingle()
    ]);
    const i=dataOrThrow(ir),t=dataOrThrow(tr);
    if(!i||i.status!=="issued"||i.is_test!==true)throw Error("Only issued TEST invoices can be previewed. Return to Client Invoices.");
    const c=dataOrThrow(await client.from("client_contracts").select(contractFields).eq("id",i.contract_id).eq("is_test",true).maybeSingle());
    return validate(i,t,c);
  }
  function render(r){
    const i=r.invoice,t=r.totals,c=r.contract;
    text("invoice-description",i.description);text("line-description",i.description);
    text("payment-status","ISSUED (TEST) · "+statusText[t.payment_status]+(t.is_overdue?" · OVERDUE":""));
    text("invoice-number",i.invoice_number);text("contract-number",i.source_contract_number);
    text("issue-date",issueDate(i.issued_at));text("due-date",calendar(i.due_date));
    text("provider-name",c.provider_legal_name);text("provider-address",c.provider_address);
    text("client-name",c.client_legal_name);text("client-address",c.client_address);
    text("project-title",c.title);text("line-amount",money(r.amount));text("invoice-amount",money(r.amount));
    text("verified-amount",money(r.verified));text("balance-due",money(r.balance));
    text("contract-total",money(r.contractTotal));text("payment-terms",c.payment_terms);
    text("checked-at",checkedFormat.format(r.checked)+" WAT");
    document.title=i.invoice_number+" — TEST COPY | PIWS Invoice";
  }
  // Snapshot only the projected rows. Do not include the local time of checking.
  // If verified payments or other printed values change, require a second click.
  function fingerprint(r){
    return JSON.stringify([[invoiceFields,r.invoice],[totalFields,r.totals],[contractFields,r.contract]]
      .map(([fields,row])=>fields.split(",").map(k=>row[k]??null)));
  }
  async function initialize(){
    try{

      if(!window.supabase?.createClient||!window.PIWS_SUPABASE_URL||!window.PIWS_SUPABASE_PUBLISHABLE_KEY)
        throw Error("PIWS configuration could not be loaded.");
      client=window.supabase.createClient(window.PIWS_SUPABASE_URL,window.PIWS_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
      if(!await verify())return;
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invoiceId))
        throw Error("Open an issued test invoice from Client Invoices.");
      authorized=true;
      client.auth.onAuthStateChange((event,session)=>{
        if(authorized&&(event==="SIGNED_OUT"||(session?.user?.id&&session.user.id!==userId)))goLogin();
      });
      ["mousemove","mousedown","keydown","touchstart","scroll"].forEach(n=>window.addEventListener(n,resetIdle,{passive:true}));
      resetIdle();
      const r=await readInvoice();if(!authorized)return;
      render(r);snapshot=fingerprint(r);gate.hidden=true;app.hidden=false;printButton.disabled=false;
    }catch(e){hide(e?.message||"Could not load the test invoice.");}
  }
  printButton.addEventListener("click",async()=>{
    if(!authorized||busy)return;
    busy=true;printButton.disabled=true;resetPrint();text("print-notice","Rechecking the saved invoice and verified payments…");
    try{
      if(!await verify()||!authorized)return;
      const r=await readInvoice();if(!authorized)return;
      const next=fingerprint(r);render(r);
      if(next!==snapshot){
        snapshot=next;text("print-notice","The invoice or balance changed. Review the refreshed preview, then click Print / Save PDF again.");
        return;
      }
      const logo=$("brand-logo");
      if(typeof logo.decode==="function"){
        try{await logo.decode();}catch(_){throw Error("The PIWS logo could not load. Reopen the preview before printing.");}
      }
      if(!authorized)return;
      text("print-notice","Choose Save as PDF in the browser print dialog. This is a test copy; nothing will be sent or collected.");
      document.body.setAttribute("data-print-ready","true");window.print();
      if(document.body.getAttribute("data-print-ready")==="true")printTimer=setTimeout(resetPrint,60000);
    }catch(e){hide("Unable to print safely: "+(e?.message||"Reopen this test invoice."));}
    finally{busy=false;printButton.disabled=!authorized;}
  });
  window.addEventListener("afterprint",resetPrint);
  window.addEventListener("pagehide",()=>hide("Invoice preview closed."));
  initialize();
})();
