/* PIWS Step 9B | Test-only contract management.
   Existing Supabase Auth and database-enforced RLS/quote snapshots.
   No document delivery, legal signing, payments, or storage writes. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const gate = $("auth-gate"), app = $("contracts-app");
  const createDialog = $("create-dialog"), detailDialog = $("detail-dialog");
  const PAGE_SIZE = 25, HISTORY_PAGE = 20, IDLE_TIMEOUT = 30 * 60 * 1000;
  const statuses = {draft:"Draft",approved:"Approved",sent:"Sent",signed:"Signed",cancelled:"Cancelled"};
  const transitions = {
    draft:[["approved","Approve Test Contract"],["cancelled","Cancel Contract"]],
    approved:[["draft","Return to Draft"],["sent","Simulate Sent"],["cancelled","Cancel Contract"]],
    sent:[["cancelled","Cancel Contract"]], signed:[], cancelled:[]
  };
  const legalFields = {
    "provider-name":"provider_legal_name", "provider-address":"provider_address",
    "client-name":"client_legal_name", "client-address":"client_address",
    "agreement-terms":"agreement_terms", "template-version":"template_version"
  };
  const formFields = {...legalFields,"private-notes":"private_notes"};
  const eventLabels = {contract_created:"Contract created",contract_updated:"Contract details updated",status_changed:"Contract status changed"};
  const listColumns = "id,contract_number,quote_id,source_quote_number,title,client_contact_name,client_business_name,client_legal_name,status,is_test,total,created_at,client_leads(lead_number)";
  const money = new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",minimumFractionDigits:2,maximumFractionDigits:2});
  const nigeriaDateTime = new Intl.DateTimeFormat("en-NG",{timeZone:"Africa/Lagos",year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",hour12:true});
  let client, currentUser, administratorName, authorized = false;
  let idleTimer, lastActivity = 0, listBusy = false, listFailed = false;
  let contracts = [], page = 0, eligible = [], eligibleTotals = new Map();
  let createBusy = false, createLoading = false, createToken = 0;
  let active = null, baseline = "", openBusy = false, detailBusy = false;
  let historyRows = [], historyMore = false, historyBusy = false, detailToken = 0;

  function el(tag,text,cls) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (cls) node.className = cls;
    return node;
  }
  const present = v => v === null || v === undefined || String(v).trim() === "" ? "—" : String(v);
  const words = s => statuses[s] || present(s);
  const asMoney = v => v === null || v === undefined || !Number.isFinite(Number(v)) ? "—" : money.format(Number(v));
  function date(value) {
    if (!value) return "—";
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(value+"T00:00:00Z"));
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "—" : nigeriaDateTime.format(d)+" WAT";
  }
  function message(id,text,type="info") {
    const target=$(id); target.textContent=text||"";
    target.className=text?"admin-message show "+type:"admin-message";
    if (text && id==="detail-message" && detailDialog.open) detailDialog.scrollTop=0;
  }
  function issue(e) {return e?.message || "An unexpected error occurred.";}
  function dataOrThrow(result) {if(result.error)throw result.error;return result.data;}
  function button(label,cls,handler) {
    const b=el("button",label,cls);b.type="button";b.addEventListener("click",handler);return b;
  }
  function badge(status) {
    const b=el("span",words(status),"quote-status");b.dataset.status=status;return b;
  }
  function facts(target,pairs) {
    target.replaceChildren();
    for(const [label,value] of pairs) {
      const cell=el("div");cell.append(el("dt",label),el("dd",present(value)));target.append(cell);
    }
  }
  function cell(label,content) {
    const td=el("td");td.dataset.label=label;
    td.append(typeof content==="string"?el("span",content):content);return td;
  }
  async function allRows(factory) {
    const result=[];
    for(let page=0;page<100;page++){
      const rows=dataOrThrow(await factory().range(page*200,page*200+199))||[];
      result.push(...rows);if(rows.length<200)return result;
    }
    throw new Error("Too many records to display safely. Server-side pagination is needed.");
  }
  function hidePrivate() {
    authorized=false;app.hidden=true;gate.hidden=false;
    createToken++;detailToken++;active=null;eligible=[];contracts=[];historyRows=[];
    if(createDialog.open)createDialog.close();
    if(detailDialog.open)detailDialog.close();
    $("detail-content").hidden=true;
    $("contract-rows").replaceChildren();
    $("accepted-quote").replaceChildren();
    for(const id of ["selected-quote-summary","contract-summary","scope-summary","contract-items","contract-totals","activity-list","workflow-actions"])$(id).replaceChildren();
    for(const id of Object.keys(formFields))$(id).value="";
    clearTimeout(idleTimer);
  }
  function goLogin(reason="") {
    hidePrivate();location.replace("./"+(reason?"?reason="+encodeURIComponent(reason):""));
  }
  async function signOut(reason="",scope="local") {
    hidePrivate();
    try{if(client)await client.auth.signOut({scope});}
    catch(e){console.error("PIWS sign-out:",e);}
    finally{goLogin(reason);}
  }
  function resetIdle() {
    if(!authorized||Date.now()-lastActivity<1000)return;
    lastActivity=Date.now();clearTimeout(idleTimer);
    idleTimer=setTimeout(()=>signOut("idle"),IDLE_TIMEOUT);
  }
  async function initialize(){
    try{
      if(!window.supabase?.createClient||!window.PIWS_SUPABASE_URL||!window.PIWS_SUPABASE_PUBLISHABLE_KEY)
        throw new Error("PIWS website configuration could not be loaded.");
      client=window.supabase.createClient(window.PIWS_SUPABASE_URL,window.PIWS_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
      const {data,error}=await client.auth.refreshSession();
      if(error||!data?.session?.user){goLogin();return;}
      currentUser=data.session.user;
      const {data:admin,error:adminError}=await client.from("piws_admins").select("user_id,display_name").eq("user_id",currentUser.id).maybeSingle();
      if(adminError||!admin){await signOut("unauthorized");return;}
      administratorName=admin.display_name||"PIWS Administrator";
      $("admin-email").textContent=currentUser.email||"";
      authorized=true;gate.hidden=true;app.hidden=false;
      client.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"&&authorized)goLogin();});
      ["mousemove","mousedown","keydown","touchstart","scroll"].forEach(name=>window.addEventListener(name,resetIdle,{passive:true}));
      resetIdle();await loadContracts();
    }catch(e){
      hidePrivate();gate.querySelector("strong").textContent="Unable to verify administrator access.";
      $("auth-return").hidden=false;console.error("PIWS contract initialization:",e);
    }
  }

  async function loadContracts(){
    if(!authorized||listBusy)return;
    listBusy=true;$("refresh-contracts").disabled=true;
    try{
      const rows=await allRows(()=>client.from("client_contracts").select(listColumns).order("created_at",{ascending:false}).order("id"));
      if(!authorized)return;
      contracts=rows;listFailed=false;renderList();message("dashboard-message","");
    }catch(e){
      if(!authorized)return;
      contracts=[];listFailed=true;renderList();message("dashboard-message","Contracts could not be loaded: "+issue(e),"error");
    }finally{listBusy=false;$("refresh-contracts").disabled=false;}
  }
  function renderList(){
    if(!authorized)return;
    $("count-all").textContent=listFailed?"—":contracts.length;
    for(const status of Object.keys(statuses))$("count-"+status).textContent=listFailed?"—":contracts.filter(c=>c.status===status).length;
    const term=$("contract-search").value.trim().toLowerCase(), filter=$("status-filter").value;
    const matching=contracts.filter(c=>(!filter||c.status===filter)&&(!term||
      [c.contract_number,c.source_quote_number,c.title,c.client_contact_name,c.client_business_name,c.client_legal_name,c.client_leads?.lead_number].some(v=>String(v??"").toLowerCase().includes(term))));
    const last=Math.max(0,Math.ceil(matching.length/PAGE_SIZE)-1);
    page=Math.min(Math.max(0,page),last);
    const body=$("contract-rows");body.replaceChildren();
    const current=matching.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
    $("page-label").textContent=matching.length?("Showing "+(page*PAGE_SIZE+1)+"–"+Math.min((page+1)*PAGE_SIZE,matching.length)+" of "+matching.length):"No contracts to display";
    $("previous-page").disabled=page===0;
    $("next-page").disabled=page===last;
    if(!current.length){
      const tr=el("tr"),td=el("td",listFailed?"Unable to load contract records.":contracts.length?"No matching contracts.":"No contracts yet. Create a test contract from an accepted quotation.","admin-empty-cell");
      td.colSpan=6;tr.append(td);body.append(tr);return;
    }
    for(const c of current){
      const tr=el("tr"),ref=el("div"),person=el("div"),source=el("div");
      ref.append(el("div",c.title,"quote-title"),el("span",c.contract_number,"quote-number"));
      if(c.is_test)ref.append(el("span","TEST ONLY","quote-muted"));
      person.append(el("div",present(c.client_legal_name||c.client_business_name||c.client_contact_name),"quote-title"));
      person.append(el("span",present(c.client_contact_name),"quote-muted"));
      source.append(el("span",c.source_quote_number,"quote-title"),el("span",present(c.client_leads?.lead_number),"quote-muted"));
      tr.append(cell("Contract",ref),cell("Client",person),cell("Source quote",source),cell("Total",asMoney(c.total)),cell("Status",badge(c.status)),
        cell("Details",button("View","admin-secondary-button",()=>openContract(c.id))));
      body.append(tr);
    }
  }
  async function showCreate(){
    if(!authorized||createBusy||createDialog.open||openBusy)return;
    const token=++createToken;
    eligible=[];eligibleTotals.clear();createLoading=true;
    $("create-form").reset();$("accepted-quote").replaceChildren(new Option("Loading accepted quotations…",""));
    $("accepted-quote").disabled=true;$("create-submit").disabled=true;
    $("selected-quote-summary").hidden=true;message("create-message","");
    createDialog.showModal();createDialog.scrollTop=0;
    try{
      const [quotes,totals,existing]=await Promise.all([
        allRows(()=>client.from("client_quotes").select("id,quote_number,title,client_contact_name,client_business_name,accepted_at,client_leads(lead_number)").eq("status","accepted").order("quote_number").order("id")),
        allRows(()=>client.from("piws_quote_totals").select("quote_id,subtotal,discount_amount,total").order("quote_id")),
        allRows(()=>client.from("client_contracts").select("id,quote_id").neq("status","cancelled").order("id"))
      ]);
      if(!authorized||token!==createToken||!createDialog.open)return;
      const used=new Set(existing.map(c=>c.quote_id));eligibleTotals=new Map(totals.map(t=>[t.quote_id,t]));
      eligible=quotes.filter(q=>{
        const t=eligibleTotals.get(q.id);
        return q.accepted_at&&!used.has(q.id)&&t&&Number(t.subtotal)>0&&Number(t.total)>0&&Number(t.discount_amount)<=Number(t.subtotal);
      });
      const select=$("accepted-quote");
      select.replaceChildren(new Option("Select an accepted quotation",""));
      for(const q of eligible)select.add(new Option([q.quote_number,q.client_business_name||q.client_contact_name,asMoney(eligibleTotals.get(q.id)?.total)].join(" • "),q.id));
      select.disabled=!eligible.length;
      if(!eligible.length)message("create-message","No eligible accepted quotations. Accept a test quote first, or check whether a contract already exists.","info");
    }catch(e){
      if(authorized&&token===createToken)message("create-message","Could not load accepted quotations: "+issue(e),"error");
    }finally{if(token===createToken){createLoading=false;updateSelectedQuote();}}
  }
  function updateSelectedQuote(){
    const q=eligible.find(x=>x.id===$("accepted-quote").value);
    $("selected-quote-summary").hidden=!q;
    if(q)facts($("selected-quote-summary"),[["Quotation",q.quote_number],["Client",q.client_business_name||q.client_contact_name],["Project",q.title],["Accepted",date(q.accepted_at)],["Linked lead",q.client_leads?.lead_number],["Total",asMoney(eligibleTotals.get(q.id)?.total)]]);
    $("create-submit").disabled=!q||createBusy||createLoading;
  }
  async function createContract(e){
    e.preventDefault();
    if(!authorized||createBusy||createLoading||!createDialog.open)return;
    const q=eligible.find(x=>x.id===$("accepted-quote").value);
    if(!q){message("create-message","Select an eligible accepted quotation.","error");return;}
    createBusy=true;$("create-submit").disabled=true;$("accepted-quote").disabled=true;
    try{
      // The database enforces eligibility and snapshots every commercial field.
      const row=dataOrThrow(await client.from("client_contracts").insert({quote_id:q.id,status:"draft",is_test:true}).select("id,contract_number").single());
      if(!authorized)return;
      createDialog.close();
      page=0;await loadContracts();
      if(!authorized)return;
      message("dashboard-message",row.contract_number+" created successfully.","success");
      await openContract(row.id);
    }catch(e){
      if(authorized)message("create-message","Contract could not be created: "+issue(e)+". Refresh the eligible quotations before retrying if another contract was created.","error");
    }finally{
      createBusy=false;
      $("accepted-quote").disabled=!eligible.length;
      updateSelectedQuote();
    }
  }
  function closeCreate(){
    if(createBusy)return;
    createToken++;createLoading=false;eligible=[];eligibleTotals.clear();createDialog.close();
  }
  async function fetchHistory(id,offset=0){
    return dataOrThrow(await client.from("contract_activity_history").select("id,event_type,event_note,old_status,new_status,created_by,created_at").eq("contract_id",id).order("created_at",{ascending:false}).order("id").range(offset,offset+HISTORY_PAGE))||[];
  }
  async function fetchDetail(id){
    const [response,activity]=await Promise.all([
      client.from("client_contracts").select("*,client_leads(lead_number)").eq("id",id).single(),
      fetchHistory(id)
    ]);
    return {contract:dataOrThrow(response),activity};
  }
  function openContract(id){
    if(!authorized||openBusy||detailBusy||createDialog.open)return;
    return openContractInner(id);
  }
  async function openContractInner(id){
    openBusy=true;const token=++detailToken;
    try{
      const info=await fetchDetail(id);
      if(!authorized||token!==detailToken)return;
      if(!info.contract)throw new Error("Contract not found or unavailable.");
      renderDetail(info);message("detail-message","");
      if(!detailDialog.open)detailDialog.showModal();
      detailDialog.scrollTop=0;
    }catch(e){if(authorized)message("dashboard-message","Unable to open contract: "+issue(e),"error");}
    finally{openBusy=false;}
  }
  function fingerprint(){return JSON.stringify(Object.keys(formFields).map(id=>$(id).value));}
  function canEditNotes(){return active&&["draft","approved","sent"].includes(active.status)&&active.is_test===true;}
  function dirty(){return canEditNotes()&&fingerprint()!==baseline;}
  function renderDetail(info){
    active=info.contract;
    const draft=active.status==="draft"&&active.is_test===true;
    $("detail-ref").textContent=active.contract_number;$("detail-heading").textContent=active.title;
    $("detail-status").textContent=words(active.status);$("detail-status").dataset.status=active.status;
    facts($("contract-summary"),[["Source quotation",active.source_quote_number],["Linked lead",active.client_leads?.lead_number],["Contact name",active.client_contact_name],["Client / organization",active.client_business_name],["Email",active.client_email],["Phone",active.client_phone],["Quote accepted",date(active.source_quote_accepted_at)],["Created",date(active.created_at)],["Approved",date(active.approved_at)],["Sent (test)",date(active.sent_at)],["Signed",date(active.signed_at)],["Closed",date(active.closed_at)]]);
    facts($("scope-summary"),[["Scope of work",active.scope_summary],["Deliverables",active.deliverables],["Estimated timeline",active.project_timeline],["Payment terms",active.payment_terms]]);
    const items=$("contract-items");items.replaceChildren();
    for(const item of Array.isArray(active.quote_items_snapshot)?active.quote_items_snapshot:[]){
      const card=el("article",null,"quote-line-item"),left=el("div");
      left.append(el("h4",item.description),el("span",present(item.quantity)+" × "+asMoney(item.unit_price),"quote-muted"));
      card.append(left,el("strong",asMoney(item.line_total),"quote-line-price"));items.append(card);
    }
    const totals=$("contract-totals");totals.replaceChildren();
    for(const [label,amount] of [["Subtotal",active.subtotal],["Discount",active.discount_amount],["Tax amount",active.tax_amount],["Contract total",active.total]]){
      const holder=el("div",null,label==="Contract total"?"quote-grand-total":"");
      holder.append(el("dt",label),el("dd",asMoney(amount)));totals.append(holder);
    }
    $("tax-note").hidden=!active.tax_note;$("tax-note").textContent=active.tax_note?"Tax note: "+active.tax_note:"";
    for(const [id,key] of Object.entries(formFields)){
      $(id).value=active[key]??"";
      $(id).readOnly=id==="private-notes"?!canEditNotes():!draft;
    }
    $("agreement-help").textContent=draft?"Enter fictional party details and test terms. All six agreement fields must be completed before test approval.":canEditNotes()?"Agreement details are locked. You may update private notes; return an unsent approved contract to Draft to edit the agreement.":"This contract is closed; details are read-only.";
    $("fill-test").hidden=!draft;$("save-agreement").hidden=!canEditNotes();
    $("save-agreement").textContent=draft?"Save Contract Details":"Save Private Notes";
    baseline=fingerprint();
    historyRows=info.activity.slice(0,HISTORY_PAGE);historyMore=info.activity.length>HISTORY_PAGE;
    renderHistory();renderWorkflow();$("detail-content").hidden=false;
  }
  function renderHistory(){
    const list=$("activity-list");list.replaceChildren();
    if(!historyRows.length)list.append(el("p","No recorded activity.","quote-empty"));
    for(const a of historyRows){
      const entry=el("article",null,"quote-activity");
      entry.append(el("h4",eventLabels[a.event_type]||present(a.event_type)));
      const actor=a.created_by===currentUser.id?administratorName:"PIWS Administrator ("+String(a.created_by||"").slice(0,8)+")";
      entry.append(el("span",date(a.created_at)+" • "+actor,"quote-muted"));
      if(a.old_status&&a.new_status)entry.append(el("p",words(a.old_status)+" → "+words(a.new_status)));
      if(a.event_note)entry.append(el("p",a.event_note));
      list.append(entry);
    }
    $("more-activity").hidden=!historyMore;
  }
  async function loadMoreHistory(){
    if(!authorized||!active||historyBusy||detailBusy||!historyMore)return;
    historyBusy=true;$("more-activity").disabled=true;
    const id=active.id,token=detailToken;
    try{
      const more=await fetchHistory(id,historyRows.length);
      if(!authorized||!detailDialog.open||active?.id!==id||token!==detailToken)return;
      // The audit log grows at the top; discard duplicate IDs if another tab added an event.
      // Reopen the contract for a fresh latest-first history.
      const seen=new Set(historyRows.map(a=>a.id));
      const newRows=more.slice(0,HISTORY_PAGE).filter(a=>!seen.has(a.id));
      historyRows.push(...newRows);historyMore=more.length>HISTORY_PAGE&&newRows.length>0;renderHistory();
    }catch(e){if(authorized&&token===detailToken)message("detail-message","Could not load more activity: "+issue(e),"error");}
    finally{historyBusy=false;$("more-activity").disabled=false;}
  }
  function renderWorkflow(){
    const actions=$("workflow-actions");actions.replaceChildren();
    $("workflow-help").textContent=active.status==="draft"?"Save complete test agreement details before approving.":active.status==="approved"?"Internally approved for testing. You may return to Draft or simulate Sent.":active.status==="sent"?"Test delivery recorded. Signature recording will be added in a later stage.":"This contract is closed.";
    if(active.is_test!==true){$("workflow-help").textContent="Only test contracts can be managed by this version.";return;}
    if(["approved","sent"].includes(active.status)){
      const preview=el("a","Preview / Save PDF","admin-secondary-button");
      preview.href="contract-document.html?id="+encodeURIComponent(active.id);
      preview.target="_blank";preview.rel="noopener noreferrer";
      preview.addEventListener("click",event=>{if(!authorized||detailBusy||!active)event.preventDefault();});
      actions.append(preview);
    }
    for(const [next,label] of transitions[active.status]||[]){
      const cls=next==="cancelled"?"admin-danger-button":next==="draft"?"admin-secondary-button":"admin-primary-button admin-inline-button";
      actions.append(button(label,cls,()=>changeStatus(next)));
    }
  }
  function fillTest(){
    if(!authorized||active?.status!=="draft"||!active.is_test||detailBusy)return;
    if(!confirm("Replace the editable agreement fields with clearly fictional test details? The quote snapshot and private notes will not change."))return;
    const values={
      "provider-name":"PIWS TEST PROVIDER (fictional)",
      "provider-address":"Fictional provider address — test record, not a real address",
      "client-name":"TEST CLIENT (fictional)",
      "client-address":"Fictional client address — test record, not a real address",
      "agreement-terms":"TEST ONLY — These placeholder terms are for validating the PIWS dashboard. Do not send, sign or treat this document as a real service agreement.",
      "template-version":"TEST-v1"
    };
    for(const [id,value] of Object.entries(values))$(id).value=value;
    message("detail-message","Fictional test details populated. Click Save Contract Details before approving.","info");
  }
  function setDetailBusy(value){
    detailBusy=value;detailDialog.setAttribute("aria-busy",String(value));
    for(const node of detailDialog.querySelectorAll("button,input,textarea"))node.disabled=value;
    if(!value)$("more-activity").disabled=historyBusy;
  }
  async function updateContract(payload,note){
    if(!authorized||!active||detailBusy||historyBusy)return;
    const id=active.id,old=active.status,version=active.updated_at,token=++detailToken;
    setDetailBusy(true);message("detail-message","");
    try{
      const row=dataOrThrow(await client.from("client_contracts").update(payload).eq("id",id).eq("status",old).eq("updated_at",version).select("id").maybeSingle());
      if(!row)throw new Error("The record may have changed in another session. Close and reopen it before retrying.");
      if(!authorized||token!==detailToken)return;
      try{
        const info=await fetchDetail(id);
        if(!authorized||token!==detailToken)return;
        renderDetail(info);await loadContracts();
        if(authorized&&token===detailToken)message("detail-message",note,"success");
      }catch(e){
        if(authorized){active=null;$("detail-content").hidden=true;message("detail-message","Saved in the database, but the refresh failed. Close and reopen the contract: "+issue(e),"error");}
      }
    }catch(e){if(authorized&&token===detailToken)message("detail-message",issue(e),"error");}
    finally{setDetailBusy(false);}
  }
  async function saveAgreement(e){
    e.preventDefault();
    if(!authorized||!canEditNotes()||detailBusy||historyBusy)return;
    const payload={private_notes:$("private-notes").value.trim()||null};
    if(active.status==="draft")for(const [id,key] of Object.entries(legalFields))payload[key]=$(id).value.trim();
    await updateContract(payload,"Contract details saved.");
  }
  async function changeStatus(next){
    if(!authorized||!active||detailBusy||historyBusy||active.is_test!==true)return;
    if(!(transitions[active.status]||[]).some(x=>x[0]===next))return;
    if(dirty()){message("detail-message","Save or discard your unsaved changes before changing status.","error");return;}
    if(next==="approved"){
      const required=[...Object.values(legalFields),"scope_summary","deliverables","project_timeline","payment_terms"];
      if(required.some(key=>!String(active[key]??"").trim())){
        message("detail-message","Complete and save the six agreement fields and verify that the source quotation has complete proposal details before approval.","error");return;
      }
    }
    const prompts={
      approved:"Approve this test contract internally? It has no legal effect.",
      draft:"Return this unsent test contract to Draft for editing?",
      sent:"Simulate recording this test contract as Sent? No email or document will be sent.",
      cancelled:"Cancel this test contract? Its history is retained, and a replacement can be created from the same accepted quote."
    };
    if(!confirm(prompts[next]))return;
    await updateContract({status:next},"Contract status updated to "+words(next)+".");
  }
  function closeDetail(){
    if(detailBusy)return;
    if(dirty()&&!confirm("Discard unsaved contract changes?"))return;
    detailToken++;active=null;detailDialog.close();$("detail-content").hidden=true;
  }
  $("new-contract").addEventListener("click",showCreate);
  $("refresh-contracts").addEventListener("click",loadContracts);
  $("contract-search").addEventListener("input",()=>{page=0;renderList();});
  $("status-filter").addEventListener("change",()=>{page=0;renderList();});
  $("previous-page").addEventListener("click",()=>{page--;renderList();});
  $("next-page").addEventListener("click",()=>{page++;renderList();});
  $("accepted-quote").addEventListener("change",updateSelectedQuote);
  $("create-form").addEventListener("submit",createContract);
  $("close-create").addEventListener("click",closeCreate);
  $("cancel-create").addEventListener("click",closeCreate);
  createDialog.addEventListener("cancel",e=>{e.preventDefault();closeCreate();});
  $("fill-test").addEventListener("click",fillTest);
  $("agreement-form").addEventListener("submit",saveAgreement);
  $("more-activity").addEventListener("click",loadMoreHistory);
  $("close-detail").addEventListener("click",closeDetail);
  detailDialog.addEventListener("cancel",e=>{e.preventDefault();closeDetail();});
  $("logout-button").addEventListener("click",()=>signOut("","global"));
  window.addEventListener("pagehide",()=>{app.hidden=true;});
  window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
  initialize();
})();
