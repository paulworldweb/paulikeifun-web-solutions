/* PIWS Step 10E | TEST-only invoices and manual fictional payment records.
   Step 10A RLS, triggers and views remain authoritative. No real collection, verification or refund. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const app = $("invoices-app"), gate = $("auth-gate");
  const createDialog = $("create-dialog"), detailDialog = $("detail-dialog");
  const PAGE_SIZE = 25, HISTORY_PAGE = 20, PAYMENT_PAGE = 10, IDLE_TIMEOUT = 30 * 60 * 1000;
  const statuses = {draft:"Draft",issued:"Issued (test)",cancelled:"Cancelled",unpaid:"Unpaid",partially_paid:"Partially Paid",paid:"Paid",overdue:"Overdue",pending:"Pending",verified:"Verified (test)",voided:"Voided",reversed:"Reversed"};
  const eventLabels = {invoice_created:"Invoice created",invoice_updated:"Invoice details updated",invoice_status_changed:"Invoice status changed",payment_recorded:"Payment recorded",payment_status_changed:"Payment status changed"};
  const contractCols = "id,contract_number,title,client_legal_name,client_business_name,client_contact_name,payment_terms,total,currency,is_test,status,signed_at,signed_recorded_by";
  const invoiceCols = "id,invoice_number,contract_id,source_contract_number,contract_total,currency,is_test,description,amount,due_date,status,private_notes,cancellation_reason,created_at,updated_at,issued_at,cancelled_at";
  const totalsCols = "invoice_id,invoice_number,contract_id,currency,is_test,invoice_status,due_date,invoice_amount,verified_amount,pending_amount,balance_due,available_to_record,payment_status,is_overdue";
  const billingCols = "contract_id,contract_number,currency,is_test,contract_total,allocated_amount,issued_amount,verified_amount,pending_amount,issued_balance_due,remaining_to_invoice,remaining_contract_balance";
  const paymentCols = "id,payment_number,receipt_number,invoice_id,currency,is_test,amount,payment_method,payment_reference,payment_date,status,private_notes,correction_reason,created_at,updated_at,verified_at,closed_at";
  const methods = {bank_transfer:"Bank transfer (test)",cash:"Cash (test)",other:"Other (test)"};
  const historyCols = "id,invoice_id,payment_id,event_type,event_note,old_status,new_status,old_amount,new_amount,created_by,created_at";
  const integerFormat = new Intl.NumberFormat("en-NG",{maximumFractionDigits:0});
  const dateFormat = new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"UTC"});
  const dateTimeFormat = new Intl.DateTimeFormat("en-NG",{timeZone:"Africa/Lagos",year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",hour12:true});
  let client, user, administratorName, authorized = false, idleTimer, lastActivity=0;
  let invoices=[], contracts=new Map(), totals=new Map(), page=0, listFailed=false, listPromise=null, loaded=false;
  let eligible=[], createBusy=false, createLoading=false, createToken=0;
  let active=null, baseline="", detailToken=0, openBusy=false, detailBusy=false, historyBusy=false;
  let historyRows=[], historyMore=false, paymentPage=0, correction=null;

  function el(tag, text, cls) {
    const n=document.createElement(tag); if(text!==undefined&&text!==null)n.textContent=String(text);
    if(cls)n.className=cls; return n;
  }
  function present(v){return v==null||String(v).trim()===""?"—":String(v);}
  function words(v){return statuses[v]||present(v);}
  // Convert decimal values to integer kobo for comparisons and display totals.
  // Server-side PostgreSQL remains authoritative; decimal strings are sent to it.
  function cents(v){
    const s=String(v??"").trim(), m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
    if(!m)throw new Error("Enter a valid non-negative amount with up to two decimal places.");
    return BigInt(m[1])*100n+BigInt((m[2]||"").padEnd(2,"0"));
  }
  function decimal(n){return String(n/100n)+"."+String(n%100n).padStart(2,"0");}
  function currencyCents(n){return "₦"+integerFormat.format(n/100n)+"."+String(n%100n).padStart(2,"0");}
  function money(v){try{return currencyCents(cents(v));}catch(_){return "—";}}
  function date(value){
    if(!value)return "—";
    if(/^\d{4}-\d{2}-\d{2}$/.test(value)){const d=new Date(value+"T00:00:00Z");return Number.isNaN(d.getTime())?"—":dateFormat.format(d);}
    const d=new Date(value);return Number.isNaN(d.getTime())?"—":dateTimeFormat.format(d)+" WAT";
  }
  function todayWAT(){
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    return ["year","month","day"].map(k=>parts.find(p=>p.type===k).value).join("-");
  }
  function validDate(s){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
    const d=new Date(s+"T00:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;
  }
  function message(id,t="",kind="info"){
    const n=$(id);n.textContent=t;n.className=t?"admin-message show "+kind:"admin-message";
    if(t&&id==="detail-message"&&detailDialog.open)detailDialog.scrollTop=0;
  }
  const errorText=e=>e?.message||"An unexpected error occurred.";
  function dataOrThrow(r){if(r.error)throw r.error;return r.data;}
  function facts(n,pairs){
    n.replaceChildren(); for(const [k,v] of pairs){const c=el("div");c.append(el("dt",k),el("dd",present(v)));n.append(c);}
  }
  function cell(label,content){
    const td=el("td");td.dataset.label=label;td.append(typeof content==="string"?el("span",content):content);return td;
  }
  function button(label,cls,handler){
    const b=el("button",label,cls);b.type="button";b.addEventListener("click",handler);return b;
  }
  function badge(s){const b=el("span",words(s),"quote-status");b.dataset.status=s;return b;}
  function statusGroup(i,t){
    const node=el("div",null,"invoice-status-group");
    node.append(badge(i.status));
    if(i.status==="issued"){node.append(badge(t.payment_status));if(t.is_overdue)node.append(badge("overdue"));}
    return node;
  }
  function clientName(c){return c?.client_legal_name||c?.client_business_name||c?.client_contact_name||"—";}
  async function allRows(factory){
    const out=[];for(let p=0;p<100;p++){
      const rows=dataOrThrow(await factory().range(p*200,p*200+199))||[];
      out.push(...rows);if(rows.length<200)return out;
    }
    throw new Error("Too many records to load safely. Server-side pagination is needed.");
  }
  function hidePrivate(){
    authorized=false;app.hidden=true;gate.hidden=false;loaded=false;
    createToken++;detailToken++;active=null;eligible=[];invoices=[];contracts.clear();totals.clear();historyRows=[];correction=null;paymentPage=0;
    if(createDialog.open)createDialog.close();if(detailDialog.open)detailDialog.close();
    $("detail-content").hidden=true;$("selected-contract-summary").hidden=true;
    for(const id of ["invoice-rows","signed-contract","selected-contract-summary","invoice-summary","billing-summary","payment-summary","payment-list","activity-list","workflow-actions","detail-status"])$(id).replaceChildren();
    for(const id of ["create-description","create-amount","create-due","create-notes","edit-description","edit-amount","edit-due","edit-notes","cancel-reason","payment-amount","payment-method","payment-reference","payment-date","payment-notes","correction-reason","invoice-search"])$(id).value="";
    for(const id of ["admin-email","detail-heading","detail-ref","allocation-preview","page-label","count-all","sum-draft","sum-issued","sum-verified","sum-outstanding","count-overdue","dashboard-message","create-message","detail-message","payment-help","payment-preview","payment-page-label","correction-heading","correction-help"])$(id).textContent="";
    clearTimeout(idleTimer);
  }
  function goLogin(reason=""){hidePrivate();location.replace("./"+(reason?"?reason="+encodeURIComponent(reason):""));}
  async function signOut(reason=""){
    hidePrivate();
    try{if(client)await client.auth.signOut({scope:"local"});}
    catch(e){console.error("PIWS sign-out",e);}
    finally{goLogin(reason);}
  }
  function resetIdle(){
    if(!authorized||Date.now()-lastActivity<1000)return;
    lastActivity=Date.now();clearTimeout(idleTimer);idleTimer=setTimeout(()=>signOut("idle"),IDLE_TIMEOUT);
  }
  async function initialize(){
    try{
      if(!window.supabase?.createClient||!window.PIWS_SUPABASE_URL||!window.PIWS_SUPABASE_PUBLISHABLE_KEY)
        throw new Error("PIWS configuration could not be loaded.");
      client=window.supabase.createClient(window.PIWS_SUPABASE_URL,window.PIWS_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
      const {data,error}=await client.auth.refreshSession();
      if(error||!data?.session?.user){goLogin();return;}
      user=data.session.user;
      const admin=await client.from("piws_admins").select("user_id,display_name").eq("user_id",user.id).maybeSingle();
      if(admin.error||!admin.data){await signOut("unauthorized");return;}
      administratorName=admin.data.display_name||"PIWS Administrator";
      $("admin-email").textContent=user.email||"";
      authorized=true;gate.hidden=true;app.hidden=false;
      client.auth.onAuthStateChange((event,session)=>{
        if(authorized&&(event==="SIGNED_OUT"||(session?.user?.id&&session.user.id!==user.id)))goLogin();
      });
      ["mousemove","mousedown","keydown","touchstart","scroll"].forEach(n=>window.addEventListener(n,resetIdle,{passive:true}));
      window.addEventListener("pageshow",e=>{if(e.persisted){hidePrivate();location.reload();}});
      resetIdle();await loadDashboard();
    }catch(e){
      hidePrivate();$("auth-message").textContent="Unable to verify administrator access.";
      $("auth-return").hidden=false;console.error("PIWS invoice initialization",e);
    }
  }
  function loadDashboard(){
    if(!authorized)return Promise.resolve(false);
    if(listPromise)return listPromise;
    $("refresh-invoices").disabled=true;$("new-invoice").disabled=true;
    listPromise=(async()=>{
      try{
        const [rows,ts,cs]=await Promise.all([
          allRows(()=>client.from("client_invoices").select(invoiceCols).eq("is_test",true).order("created_at",{ascending:false}).order("id")),
          allRows(()=>client.from("piws_invoice_totals").select(totalsCols).eq("is_test",true).order("invoice_id")),
          allRows(()=>client.from("client_contracts").select(contractCols).eq("is_test",true).order("id"))
        ]);
        if(!authorized)return false;
        const tmap=new Map(ts.map(t=>[t.invoice_id,t])), cmap=new Map(cs.map(c=>[c.id,c]));
        for(const i of rows){
          const t=tmap.get(i.id), c=cmap.get(i.contract_id);
          if(!t||!c||t.invoice_status!==i.status||cents(t.invoice_amount)!==cents(i.amount))
            throw Error("Invoice and total records could not be reconciled. Refresh to try again.");
          for(const k of ["invoice_amount","verified_amount","balance_due","pending_amount"])cents(t[k]);
        }
        invoices=rows;totals=tmap;contracts=cmap;listFailed=false;loaded=true;renderList();message("dashboard-message");return true;
      }catch(e){
        if(!authorized)return false;
        invoices=[];totals.clear();contracts.clear();listFailed=true;loaded=false;renderList();
        message("dashboard-message","Invoices could not be loaded: "+errorText(e),"error");return false;
      }finally{
        listPromise=null;$("refresh-invoices").disabled=!authorized;$("new-invoice").disabled=!authorized||!loaded;
      }
    })();
    return listPromise;
  }
  function renderList(){
    if(!authorized)return;
    const sum=(test,key)=>currencyCents(invoices.filter(test).reduce((s,i)=>s+cents(totals.get(i.id)[key]),0n));
    $("count-all").textContent=listFailed?"—":String(invoices.length);
    $("sum-draft").textContent=listFailed?"—":sum(i=>i.status==="draft","invoice_amount");
    $("sum-issued").textContent=listFailed?"—":sum(i=>i.status==="issued","invoice_amount");
    $("sum-verified").textContent=listFailed?"—":sum(i=>i.status==="issued","verified_amount");
    $("sum-outstanding").textContent=listFailed?"—":sum(i=>i.status==="issued","balance_due");
    $("count-overdue").textContent=listFailed?"—":String(invoices.filter(i=>totals.get(i.id).is_overdue).length);
    const term=$("invoice-search").value.trim().toLowerCase(), filter=$("status-filter").value;
    const matching=invoices.filter(i=>{
      const c=contracts.get(i.contract_id),t=totals.get(i.id);
      const statusMatch=!filter||(filter==="overdue"?t.is_overdue:i.status===filter||t.payment_status===filter);
      return statusMatch&&(!term||[i.invoice_number,i.source_contract_number,i.description,c?.title,clientName(c),c?.client_contact_name].some(v=>String(v??"").toLowerCase().includes(term)));
    });
    const last=Math.max(0,Math.ceil(matching.length/PAGE_SIZE)-1);
    page=Math.min(Math.max(0,page),last);
    const body=$("invoice-rows");body.replaceChildren();
    $("page-label").textContent=matching.length?"Showing "+(page*PAGE_SIZE+1)+"–"+Math.min((page+1)*PAGE_SIZE,matching.length)+" of "+matching.length:"No invoices to display";
    $("previous-page").disabled=page===0;$("next-page").disabled=page===last;
    if(!matching.length){
      const tr=el("tr"),td=el("td",listFailed?"Unable to load invoices.":invoices.length?"No matching invoices.":"No invoices yet. Create a test invoice from a signed contract.","admin-empty-cell");
      td.colSpan=7;tr.append(td);body.append(tr);return;
    }
    for(const i of matching.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)){
      const c=contracts.get(i.contract_id),t=totals.get(i.id),tr=el("tr"),ref=el("div"),src=el("div");
      ref.append(el("div",i.description,"quote-title"),el("span",i.invoice_number,"quote-number"),el("span","TEST ONLY","quote-muted"));
      src.append(el("div",i.source_contract_number,"quote-title"),el("span",clientName(c),"quote-muted"),el("span",present(c?.title),"quote-muted"));
      tr.append(cell("Invoice",ref),cell("Contract / client",src),cell("Amount",money(i.amount)),
        cell("Balance due",i.status==="issued"?money(t.balance_due):"—"),cell("Due date",date(i.due_date)),
        cell("Status",statusGroup(i,t)),cell("Details",button("View","admin-secondary-button",()=>openDetail(i.id))));
      body.append(tr);
    }
  }
  async function showCreate(){
    if(!authorized||!loaded||createDialog.open||detailDialog.open||createBusy)return;
    const token=++createToken;eligible=[];createLoading=true;
    $("create-form").reset();$("create-due").min=todayWAT();
    $("signed-contract").replaceChildren(new Option("Loading signed contracts…",""));$("signed-contract").disabled=true;
    $("selected-contract-summary").hidden=true;$("allocation-preview").textContent="";
    $("create-submit").disabled=true;message("create-message");createDialog.showModal();createDialog.scrollTop=0;
    try{
      const [cs,bs]=await Promise.all([
        allRows(()=>client.from("client_contracts").select(contractCols).eq("is_test",true).eq("status","signed").order("contract_number").order("id")),
        allRows(()=>client.from("piws_contract_billing_totals").select(billingCols).eq("is_test",true).order("contract_id"))
      ]);
      if(!authorized||token!==createToken||!createDialog.open)return;
      const map=new Map(bs.map(b=>[b.contract_id,b]));
      eligible=cs.filter(c=>c.signed_at&&c.signed_recorded_by&&map.has(c.id)&&cents(map.get(c.id).remaining_to_invoice)>0n)
        .map(c=>({contract:c,billing:map.get(c.id)}));
      $("signed-contract").replaceChildren(new Option("Select a signed test contract",""));
      for(const {contract:c,billing:b} of eligible)$("signed-contract").add(new Option([c.contract_number,clientName(c),money(b.remaining_to_invoice)+" available"].join(" • "),c.id));
      if(!eligible.length)message("create-message","No signed test contracts with an available invoice allocation. Check the signed contract and its existing invoices.","info");
    }catch(e){
      if(authorized&&token===createToken)message("create-message","Unable to load eligible contracts: "+errorText(e),"error");
    }finally{
      if(token===createToken){createLoading=false;updateCreate();}
    }
  }
  function selected(){return eligible.find(x=>x.contract.id===$("signed-contract").value);}
  function updateCreate(){
    if(!authorized||!createDialog.open)return;
    const row=selected();$("signed-contract").disabled=createBusy||createLoading||!eligible.length;
    $("selected-contract-summary").hidden=!row;
    if(row){
      const c=row.contract,b=row.billing;
      facts($("selected-contract-summary"),[["Contract",c.contract_number],["Project",c.title],["Client",clientName(c)],["Signed (test)",date(c.signed_at)],["Contract total",money(b.contract_total)],["Existing allocation",money(b.allocated_amount)],["Available to invoice",money(b.remaining_to_invoice)],["Agreed payment terms",c.payment_terms]]);
    }
    let ok=false,preview="";
    if(row){
      try{
        const max=cents(row.billing.remaining_to_invoice),a=cents($("create-amount").value);
        ok=a>0n&&a<=max;
        preview=ok?"Remaining unallocated after this draft: "+currencyCents(max-a):"Amount must be positive and no greater than "+currencyCents(max)+".";
      }catch(_){preview="Enter the installment amount. Available: "+money(row.billing.remaining_to_invoice)+".";}
    }
    $("allocation-preview").textContent=preview;
    $("allocation-preview").hidden=!row;
    $("create-submit").disabled=!row||!ok||!$("create-description").value.trim()||!validDate($("create-due").value)||$("create-due").value<todayWAT()||createBusy||createLoading;
  }
  async function createInvoice(e){
    e.preventDefault();
    if(!authorized||createBusy||createLoading||!createDialog.open)return;
    const row=selected();
    let amount;
    try{
      if(!row)throw Error("Select a signed test contract.");
      const c=cents($("create-amount").value);
      if(c<=0n||c>cents(row.billing.remaining_to_invoice))throw Error("Amount exceeds the available allocation or is invalid.");
      amount=decimal(c);
      if(!$("create-description").value.trim())throw Error("Enter an invoice description.");
      if(!validDate($("create-due").value)||$("create-due").value<todayWAT())throw Error("Choose a valid due date today or later (WAT).");
    }catch(err){message("create-message",errorText(err),"error");return;}
    const payload={contract_id:row.contract.id,description:$("create-description").value.trim(),amount,due_date:$("create-due").value,private_notes:$("create-notes").value.trim()||null};
    createBusy=true;
    for(const id of ["create-description","create-amount","create-due","create-notes","close-create","cancel-create"])$(id).disabled=true;
    updateCreate();
    try{
      // Only input columns granted by Step 10A. DB generates ID/state/actor and validates allocation.
      const result=dataOrThrow(await client.from("client_invoices").insert(payload).select("id,invoice_number").single());
      if(!authorized)return;
      createDialog.close();eligible=[];page=0;await loadDashboard();
      if(!authorized)return;
      message("dashboard-message",result.invoice_number+" created as a test draft.","success");
      await openDetail(result.id);
    }catch(err){
      if(authorized)message("create-message","Unable to create draft: "+errorText(err)+". Close and refresh the invoice list before retrying to check whether the draft was saved.","error");
    }finally{
      createBusy=false;
      for(const id of ["create-description","create-amount","create-due","create-notes","close-create","cancel-create"])$(id).disabled=false;
      updateCreate();
    }
  }
  function closeCreate(){if(createBusy)return;createToken++;createLoading=false;eligible=[];createDialog.close();}
  async function fetchHistory(id,offset=0){
    return dataOrThrow(await client.from("invoice_activity_history").select(historyCols).eq("invoice_id",id).order("created_at",{ascending:false}).order("id").range(offset,offset+HISTORY_PAGE))||[];
  }
  async function fetchDetail(id){
    const [ir,tr,hr,ps]=await Promise.all([
      client.from("client_invoices").select(invoiceCols).eq("id",id).eq("is_test",true).single(),
      client.from("piws_invoice_totals").select(totalsCols).eq("invoice_id",id).eq("is_test",true).single(),
      fetchHistory(id),
      allRows(()=>client.from("invoice_payments").select(paymentCols).eq("invoice_id",id).eq("is_test",true).order("created_at",{ascending:false}).order("id"))
    ]);
    const i=dataOrThrow(ir),t=dataOrThrow(tr);
    if(!i||!t||t.invoice_status!==i.status||cents(t.invoice_amount)!==cents(i.amount))throw Error("Invoice detail and database totals do not match. Reopen to refresh.");
    const sumPayment=status=>ps.filter(p=>p.status===status).reduce((sum,p)=>sum+cents(p.amount),0n);
    if(sumPayment("verified")!==cents(t.verified_amount)||sumPayment("pending")!==cents(t.pending_amount))
      throw Error("Payment records and database totals do not match. Close and reopen to refresh.");
    const [cr,br]=await Promise.all([
      client.from("client_contracts").select(contractCols).eq("id",i.contract_id).eq("is_test",true).single(),
      client.from("piws_contract_billing_totals").select(billingCols).eq("contract_id",i.contract_id).eq("is_test",true).single()
    ]);
    return {invoice:i,total:t,contract:dataOrThrow(cr),billing:dataOrThrow(br),history:hr,payments:ps};
  }
  async function openDetail(id){
    if(!authorized||openBusy||detailBusy||detailDialog.open||createDialog.open)return;
    openBusy=true;const token=++detailToken;
    active=null;$("detail-content").hidden=true;$("detail-ref").textContent="Invoice";$("detail-heading").textContent="Invoice Details";
    message("detail-message","Loading invoice details…");detailDialog.showModal();detailDialog.scrollTop=0;
    try{
      const result=await fetchDetail(id);
      if(!authorized||token!==detailToken||!detailDialog.open)return;
      renderDetail(result);message("detail-message");
    }catch(e){
      if(authorized&&token===detailToken)message("detail-message","Unable to load invoice: "+errorText(e),"error");
    }finally{openBusy=false;}
  }
  function formState(){
    return JSON.stringify([$("edit-description").value,$("edit-amount").value,$("edit-due").value,$("edit-notes").value]);
  }
  function setDetailBusy(value){
    detailBusy=value;
    ["save-invoice","confirm-cancel","keep-invoice","close-detail","more-activity","edit-description","edit-amount","edit-due","edit-notes","cancel-reason"].forEach(id=>$(id).disabled=value);
    for(const el of $("workflow-actions").querySelectorAll("button"))el.disabled=value;
    for(const id of ["payment-amount","payment-method","payment-reference","payment-date","payment-notes","correction-reason","cancel-correction","confirm-correction"])$(id).disabled=value;
    for(const el of $("payment-list").querySelectorAll("button"))el.disabled=value;
    updatePaymentForm();
    syncPaymentPage();
  }
  function renderDetail(result){
    active=result;const {invoice:i,total:t,contract:c,billing:b}=active;
    $("detail-ref").textContent=i.invoice_number;$("detail-heading").textContent=i.description;
    $("detail-status").replaceChildren(el("span","TEST ONLY","invoice-test-tag"),statusGroup(i,t));
    facts($("invoice-summary"),[["Source contract",i.source_contract_number],["Client",clientName(c)],["Project",c.title],["Created",date(i.created_at)],["Issued (test)",date(i.issued_at)],["Due date",date(i.due_date)],...(i.status==="cancelled"?[["Cancelled",date(i.cancelled_at)],["Cancellation reason",i.cancellation_reason]]:[])]);
    facts($("billing-summary"),[["Contract total",money(b.contract_total)],["Allocated (including drafts)",money(b.allocated_amount)],["Unallocated",money(b.remaining_to_invoice)],["Verified payments",money(b.verified_amount)],["Contract balance",money(b.remaining_contract_balance)],["Agreed payment terms",c.payment_terms]]);
    facts($("payment-summary"),[["Invoice amount",money(i.amount)],["Pending verification",money(t.pending_amount)],["Verified payments",money(t.verified_amount)],["Balance due",i.status==="issued"?money(t.balance_due):"Not payable ("+words(i.status)+")"],["Available to record",i.status==="issued"?money(t.available_to_record):"—"],["Payment status",words(t.payment_status)],["Overdue",t.is_overdue?"Yes":"No"]]);
    const draft=i.status==="draft",closed=i.status==="cancelled";
    $("edit-description").value=i.description;$("edit-amount").value=decimal(cents(i.amount));$("edit-due").value=i.due_date;$("edit-notes").value=i.private_notes||"";
    for(const id of ["edit-description","edit-amount","edit-due"])$(id).readOnly=!draft;
    $("edit-notes").readOnly=closed;$("save-invoice").hidden=closed;
    $("edit-help").textContent=draft?"Edit draft details before issuing.":closed?"Cancelled invoices are locked.":"Issued invoice terms are locked; only private notes may be saved.";
    $("cancel-form").hidden=true;$("cancel-reason").value="";
    const action=$("workflow-actions");action.replaceChildren();
    if(i.status==="issued"&&i.is_test===true){
      const preview=el("a","Preview / Save PDF","admin-secondary-button");
      preview.href="invoice-document.html?id="+encodeURIComponent(i.id);
      preview.target="_blank";preview.rel="noopener noreferrer";
      preview.addEventListener("click",event=>{
        if(!authorized||detailBusy||active?.invoice.id!==i.id||active.invoice.status!=="issued")event.preventDefault();
      });
      action.append(preview);
    }
    if(draft)action.append(button("Issue Test Invoice","admin-primary-button admin-inline-button",issueInvoice));
    if(!closed){
      const cancel=button("Cancel Invoice","admin-danger-button",()=>{
        if(detailBusy)return;
        if(formState()!==baseline){message("detail-message","Save or discard your unsaved edits before cancelling.","error");return;}
        $("cancel-form").hidden=false;$("cancel-reason").focus();
      });
      cancel.disabled=cents(t.pending_amount)>0n||cents(t.verified_amount)>0n;action.append(cancel);
      if(cancel.disabled) $("workflow-help").textContent="Resolve pending or verified test payments before cancellation.";
      else $("workflow-help").textContent=draft?"Issue when ready, or cancel to release the draft allocation.":"Issued for testing; cancellation requires a reason.";
    }else $("workflow-help").textContent="Cancelled invoices remain in the audit history; allocation is released.";
    historyRows=result.history.slice(0,HISTORY_PAGE);historyMore=result.history.length>HISTORY_PAGE;renderHistory();
    baseline=formState();resetPaymentForm();paymentPage=0;clearCorrection();renderPayments();$("detail-content").hidden=false;
  }
  function renderHistory(){
    const n=$("activity-list");n.replaceChildren();
    if(!historyRows.length)n.append(el("p","No activity recorded.","quote-empty"));
    for(const h of historyRows){
      const card=el("article",null,"quote-activity");
      const actor=h.created_by===user.id?administratorName:"PIWS Administrator ("+String(h.created_by||"").slice(0,8)+")";
      card.append(el("h4",eventLabels[h.event_type]||present(h.event_type)),el("p",date(h.created_at)+" • "+actor,"quote-muted"));
      if(h.old_status||h.new_status)card.append(el("p",h.old_status?words(h.old_status)+" → "+words(h.new_status):words(h.new_status)));
      if(h.old_amount!==null&&h.old_amount!==undefined&&h.new_amount!==null&&h.new_amount!==undefined&&cents(h.old_amount)!==cents(h.new_amount))card.append(el("p",money(h.old_amount)+" → "+money(h.new_amount)));
      card.append(el("p",h.event_note));n.append(card);
    }
    $("more-activity").hidden=!historyMore;$("more-activity").disabled=detailBusy||historyBusy;
  }
  async function moreHistory(){
    if(!active||historyBusy||detailBusy||!authorized||!historyMore)return;
    const token=detailToken,id=active.invoice.id;historyBusy=true;$("more-activity").disabled=true;
    try{
      const rows=await fetchHistory(id,historyRows.length);
      if(!authorized||token!==detailToken)return;
      const known=new Set(historyRows.map(h=>h.id));
      historyRows.push(...rows.slice(0,HISTORY_PAGE).filter(h=>!known.has(h.id)));
      historyMore=rows.length>HISTORY_PAGE;renderHistory();
    }catch(e){if(authorized&&token===detailToken)message("detail-message","Unable to load more history: "+errorText(e),"error");}
    finally{historyBusy=false;if(token===detailToken)$("more-activity").disabled=detailBusy;}
  }
  async function runMutation(write,success){
    if(!active||!authorized||detailBusy||openBusy||historyBusy)return;
    const i=active.invoice,token=detailToken;
    setDetailBusy(true);message("detail-message");
    let committed=false;
    try{
      const row=dataOrThrow(await write(i));
      if(!row)throw Error("Record changed in another session. Close and reopen before retrying.");
      committed=true;
      if(!authorized||token!==detailToken)return;
      const refreshed=await fetchDetail(i.id);
      if(!authorized||token!==detailToken)return;
      renderDetail(refreshed);
      const listOK=await loadDashboard();
      if(authorized&&token===detailToken)message("detail-message",success+(listOK?"":" Dashboard totals could not refresh. Close and refresh the dashboard."),listOK?"success":"info");
    }catch(e){
      if(authorized&&token===detailToken){
        if(committed){
          active=null;$("detail-content").hidden=true;await loadDashboard();
          if(authorized&&token===detailToken)message("detail-message","Change saved, but refreshed details could not be loaded. Close and reopen the invoice. "+errorText(e),"error");
        }else message("detail-message","Unable to confirm save: "+errorText(e)+". Close and reopen the invoice to check the latest records before retrying.","error");
      }
    }finally{
      if(token===detailToken){
        setDetailBusy(false);
        if(active){
          const t=active.total;
          for(const b of $("workflow-actions").querySelectorAll("button"))
            if(b.textContent==="Cancel Invoice")b.disabled=cents(t.pending_amount)>0n||cents(t.verified_amount)>0n;
        }
        $("more-activity").disabled=historyBusy;
      }
    }
  }
  async function updateInvoice(payload,success){
    if((paymentDraft()||correction)&&!confirm("Discard the unsaved test payment or correction form?"))return;
    await runMutation(i=>client.from("client_invoices").update(payload).eq("id",i.id).eq("updated_at",i.updated_at).eq("status",i.status).select("id").maybeSingle(),success);
  }
  function resetPaymentForm(){
    for(const id of ["payment-amount","payment-method","payment-reference","payment-notes"])$(id).value="";
    $("payment-date").value=todayWAT();$("payment-date").max=todayWAT();
  }
  function paymentDraft(){return !$( "payment-form").hidden&&(["payment-amount","payment-method","payment-reference","payment-notes"].some(id=>$(id).value.trim())||$("payment-date").value!==todayWAT());}
  function clearCorrection(){correction=null;$("correction-form").hidden=true;$("correction-reason").value="";$("correction-heading").textContent="";$("correction-help").textContent="";}
  function paymentInput(){
    if(!active||active.invoice.status!=="issued"||active.invoice.is_test!==true)throw Error("An issued TEST invoice is required.");
    const max=cents(active.total.available_to_record),a=cents($("payment-amount").value);
    if(a<=0n||a>max)throw Error("Enter a positive amount no greater than "+currencyCents(max)+".");
    const method=$("payment-method").value,ref=$("payment-reference").value.trim().toUpperCase(),dt=$("payment-date").value;
    if(!Object.hasOwn(methods,method))throw Error("Select a fictional payment method.");
    if(ref.length>120||!/^TEST-[A-Z0-9][A-Z0-9._-]*$/.test(ref))throw Error("Use a unique fictional reference beginning TEST- (letters, digits, dot, underscore or hyphen).");
    if(!validDate(dt)||dt>todayWAT())throw Error("Choose a valid test date no later than today (WAT).");
    const notes=$("payment-notes").value.trim();
    if(notes.length>5000)throw Error("Test notes are too long.");
    return {invoice_id:active.invoice.id,amount:decimal(a),payment_method:method,payment_reference:ref,payment_date:dt,private_notes:notes||null};
  }
  function updatePaymentForm(){
    const allowed=!!active&&active.invoice.status==="issued"&&active.invoice.is_test===true&&cents(active.total.available_to_record)>0n;
    $("payment-form").hidden=!allowed;
    let valid=false;
    if(allowed){
      const max=cents(active.total.available_to_record);
      try{const payload=paymentInput();valid=true;$("payment-preview").textContent="Available after recording: "+currencyCents(max-cents(payload.amount))+" (invoice balance remains unchanged until verification).";}
      catch(e){$("payment-preview").textContent="Available: "+currencyCents(max)+". "+($("payment-amount").value?errorText(e):"Enter the fictional payment amount and details.");}
    }
    $("record-payment").disabled=!allowed||!valid||detailBusy;
  }
  function syncPaymentPage(){
    const count=active?.payments.length||0,last=Math.max(0,Math.ceil(count/PAYMENT_PAGE)-1);
    $("payment-pagination").hidden=count<=PAYMENT_PAGE;
    $("previous-payment").disabled=detailBusy||paymentPage===0;
    $("next-payment").disabled=detailBusy||paymentPage>=last;
    $("payment-page-label").textContent=count?"Showing "+(paymentPage*PAYMENT_PAGE+1)+"–"+Math.min((paymentPage+1)*PAYMENT_PAGE,count)+" of "+count:"";
  }
  function renderPayments(){
    if(!active)return;
    const {invoice:i,total:t,payments:ps}=active,n=$("payment-list");
    $("payment-help").textContent=i.status!=="issued"?"Payments can only be recorded against issued test invoices.":cents(t.available_to_record)===0n?"No additional payment amount is available. Review existing entries.":"Use fictional values only. Verification is a simulation, not a bank or cash check.";
    paymentPage=Math.min(Math.max(0,paymentPage),Math.max(0,Math.ceil(ps.length/PAYMENT_PAGE)-1));
    n.replaceChildren();
    if(!ps.length)n.append(el("p","No test payments recorded.","quote-empty"));
    for(const p of ps.slice(paymentPage*PAYMENT_PAGE,(paymentPage+1)*PAYMENT_PAGE)){
      const card=el("article",null,"invoice-payment-card"),head=el("div",null,"quotes-section-heading");
      head.append(el("h4",p.payment_number+" • "+money(p.amount)),badge(p.status));
      const d=el("dl",null,"quotes-summary");
      facts(d,[["Test reference",p.payment_reference],["Method",methods[p.payment_method]],["Payment date",date(p.payment_date)],["Recorded",date(p.created_at)],...(p.verified_at?[["Verified (test)",date(p.verified_at)],["Receipt number",p.receipt_number]]:[]),...(p.closed_at?[["Closed",date(p.closed_at)],["Correction reason",p.correction_reason]]:[]),...(p.private_notes?[["Private test notes",p.private_notes]]:[])]);
      card.append(head,d);
      const actions=el("div",null,"quotes-actions");
      if(i.status==="issued"&&p.status==="pending"){
        actions.append(button("Verify Test Payment","admin-primary-button admin-inline-button",()=>verifyPayment(p)),button("Void Pending Entry","admin-danger-button",()=>startCorrection(p)));
      }else if(i.status==="issued"&&p.status==="verified"){
        if(p.is_test===true&&p.currency==="NGN"&&p.receipt_number&&p.verified_at&&!p.closed_at){
          const receipt=el("a","Preview / Save Receipt","admin-secondary-button");
          receipt.href="receipt-document.html?id="+encodeURIComponent(p.id);
          receipt.target="_blank";receipt.rel="noopener noreferrer";
          receipt.addEventListener("click",event=>{
            const current=active?.payments.find(q=>q.id===p.id);
            if(!authorized||detailBusy||openBusy||active?.invoice.id!==i.id||active.invoice.status!=="issued"||
              current?.status!=="verified"||current?.receipt_number!==p.receipt_number||current?.closed_at)event.preventDefault();
          });
          actions.append(receipt);
        }
        actions.append(button("Reverse Test Payment","admin-danger-button",()=>startCorrection(p)));
      }
      if(actions.children.length)card.append(actions);
      if(p.status==="verified")card.append(el("p","Receipt is for this individual fictional payment only. The preview rechecks its current status before printing.","quotes-help"));
      if(p.status==="reversed")card.append(el("p","Reversed — original receipt reference retained; active receipt unavailable. No refund was performed.","quotes-help"));
      n.append(card);
    }
    for(const b of n.querySelectorAll("button"))b.disabled=detailBusy;
    updatePaymentForm();syncPaymentPage();
  }
  function paymentActionAllowed(){
    if(!active||!authorized||detailBusy||openBusy||historyBusy||active.invoice.status!=="issued")return false;
    if(formState()!==baseline){message("detail-message","Save or discard your invoice edits before changing payments.","error");return false;}
    return true;
  }
  async function recordPayment(e){
    e.preventDefault();if(!paymentActionAllowed())return;
    let payload;
    try{payload=paymentInput();}catch(e){message("detail-message",errorText(e),"error");return;}
    if(correction&&!confirm("Discard the unfinished correction?"))return;
    if(!confirm("Record fictional payment of "+money(payload.amount)+" as Pending? No actual money is received or verified."))return;
    await runMutation(()=>client.from("invoice_payments").insert(payload).select("id").single(),"Test payment recorded as Pending. Verified balance is unchanged.");
  }
  async function verifyPayment(p){
    if(!paymentActionAllowed()||p.status!=="pending")return;
    if((paymentDraft()||correction)&&!confirm("Discard the unfinished payment or correction form?"))return;
    if(!confirm("Simulate verification of "+p.payment_number+" ("+money(p.amount)+")? This is a fictional payment, not evidence of funds received."))return;
    await updatePayment(p,{status:"verified"},"Test payment verified. The invoice balance and test receipt reference have been updated.");
  }
  function startCorrection(p){
    if(!paymentActionAllowed()||!["pending","verified"].includes(p.status))return;
    if(correction&&!confirm("Replace the unfinished correction?"))return;
    correction=p;const verify=p.status==="verified";
    $("correction-heading").textContent=(verify?"Reverse ":"Void ")+p.payment_number+" • "+money(p.amount);
    $("correction-help").textContent=verify?"This removes the fictional verified amount from the paid total. It does not perform a refund.":"This releases the reserved pending amount. The original entry remains in history.";
    $("confirm-correction").textContent=verify?"Confirm Test Reversal":"Confirm Test Void";
    $("correction-reason").value="";$("correction-form").hidden=false;$("correction-reason").focus();
  }
  async function correctPayment(e){
    e.preventDefault();if(!correction||!paymentActionAllowed())return;
    const reason=$("correction-reason").value.trim(),p=correction;
    if(!reason||reason.length>1000){message("detail-message","Enter a correction reason (maximum 1000 characters).","error");return;}
    if(paymentDraft()&&!confirm("Discard the unsaved test payment form?"))return;
    const status=p.status==="pending"?"voided":"reversed";
    if(!confirm("Confirm fictional "+status+" entry? This is permanent in the test records and performs no refund."))return;
    await updatePayment(p,{status,correction_reason:reason},"Test payment "+status+". Original record and audit history retained.");
  }
  async function updatePayment(p,payload,success){
    await runMutation(i=>client.from("invoice_payments").update(payload).eq("id",p.id).eq("invoice_id",i.id).eq("status",p.status).eq("updated_at",p.updated_at).select("id").maybeSingle(),success);
  }
  async function saveDetails(e){
    e.preventDefault();
    if(!active||detailBusy||!authorized||active.invoice.status==="cancelled")return;
    const {invoice:i,billing:b}=active;let payload={private_notes:$("edit-notes").value.trim()||null};
    try{
      if(i.status==="draft"){
        const amount=cents($("edit-amount").value),available=cents(b.remaining_to_invoice)+cents(i.amount);
        if(amount<=0n||amount>available)throw Error("Draft amount must be positive and no greater than "+currencyCents(available)+".");
        if(!$("edit-description").value.trim())throw Error("Enter an invoice description.");
        if(!validDate($("edit-due").value))throw Error("Enter a valid due date.");
        payload={...payload,description:$("edit-description").value.trim(),amount:decimal(amount),due_date:$("edit-due").value};
      }
      await updateInvoice(payload,"Invoice details saved.");
    }catch(e){message("detail-message",errorText(e),"error");}
  }
  async function issueInvoice(){
    if(!active||active.invoice.status!=="draft"||detailBusy)return;
    if(formState()!==baseline){message("detail-message","Save your changes before issuing the invoice.","error");return;}
    if(active.invoice.due_date<todayWAT()){message("detail-message","Save a due date today or later (WAT) before issuing.","error");return;}
    if(!confirm("Issue this fictional TEST invoice for "+money(active.invoice.amount)+"? No email is sent and no payment is collected."))return;
    await updateInvoice({status:"issued"},"Test invoice issued. No real invoice was sent.");
  }
  async function cancelInvoice(e){
    e.preventDefault();if(!active||detailBusy||!authorized||active.invoice.status==="cancelled")return;
    const reason=$("cancel-reason").value.trim();
    if(!reason){message("detail-message","Enter a cancellation reason.","error");return;}
    if(formState()!==baseline){message("detail-message","Save or discard unsaved edits before cancellation.","error");return;}
    if(cents(active.total.pending_amount)>0n||cents(active.total.verified_amount)>0n){message("detail-message","Resolve pending or verified payments before cancellation.","error");return;}
    await updateInvoice({status:"cancelled",cancellation_reason:reason},"Test invoice cancelled and its allocation released.");
  }
  function closeDetail(){
    if(detailBusy)return;
    if(active&&(formState()!==baseline||paymentDraft()||correction)&&!confirm("Discard unsaved changes?"))return;
    detailToken++;active=null;historyRows=[];clearCorrection();resetPaymentForm();$("payment-list").replaceChildren();$("detail-content").hidden=true;detailDialog.close();
  }
  $("logout-button").addEventListener("click",()=>signOut());
  $("refresh-invoices").addEventListener("click",()=>loadDashboard());
  $("new-invoice").addEventListener("click",showCreate);
  $("invoice-search").addEventListener("input",()=>{page=0;renderList();});
  $("status-filter").addEventListener("change",()=>{page=0;renderList();});
  $("previous-page").addEventListener("click",()=>{page--;renderList();});
  $("next-page").addEventListener("click",()=>{page++;renderList();});
  $("create-form").addEventListener("submit",createInvoice);
  $("signed-contract").addEventListener("change",updateCreate);
  for(const id of ["create-description","create-amount","create-due"])$(id).addEventListener("input",updateCreate);
  $("create-due").addEventListener("change",updateCreate);
  $("close-create").addEventListener("click",closeCreate);$("cancel-create").addEventListener("click",closeCreate);
  createDialog.addEventListener("cancel",e=>{e.preventDefault();closeCreate();});
  $("edit-form").addEventListener("submit",saveDetails);$("cancel-form").addEventListener("submit",cancelInvoice);
  $("keep-invoice").addEventListener("click",()=>{$("cancel-form").hidden=true;$("cancel-reason").value="";});
  $("close-detail").addEventListener("click",closeDetail);
  detailDialog.addEventListener("cancel",e=>{e.preventDefault();closeDetail();});
  $("more-activity").addEventListener("click",moreHistory);
  $("payment-form").addEventListener("submit",recordPayment);
  for(const id of ["payment-amount","payment-reference","payment-notes","payment-date","payment-method"]){
    $(id).addEventListener("input",updatePaymentForm);$(id).addEventListener("change",updatePaymentForm);
  }
  $("correction-form").addEventListener("submit",correctPayment);
  $("cancel-correction").addEventListener("click",clearCorrection);
  $("previous-payment").addEventListener("click",()=>{if(!detailBusy){paymentPage--;renderPayments();}});
  $("next-payment").addEventListener("click",()=>{if(!detailBusy){paymentPage++;renderPayments();}});
  initialize();
})();
