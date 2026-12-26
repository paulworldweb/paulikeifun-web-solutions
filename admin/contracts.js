/* PIWS Step 9D.3 | Test-only contract management and private PDF evidence.
   Existing Supabase Auth, RLS and database-enforced snapshots/evidence.
   No document delivery, real legal signing or payments. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const gate = $("auth-gate"), app = $("contracts-app");
  const createDialog = $("create-dialog"), detailDialog = $("detail-dialog");
  const PAGE_SIZE = 25, HISTORY_PAGE = 20, IDLE_TIMEOUT = 30 * 60 * 1000;
  const EVIDENCE_BUCKET = "piws-signed-agreements", MAX_PDF_BYTES = 5242880;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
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
  let evidenceFiles = [];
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
    $("detail-content").hidden=true; resetEvidence();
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
    window.PIWSAdminAccess.seal("Signing out…");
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
      const access = await window.PIWSAdminAccess.check(client, currentUser.id, { unlock: true });
      const admin = access.data;
      if (!admin) { await window.PIWSAdminAccess.denyPage(client, access.reason, currentUser.id); return; }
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
      if (isSentTest()) await refreshEvidence();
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
    renderHistory();renderWorkflow();renderEvidence();$("detail-content").hidden=false;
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
    historyBusy=true;$("more-activity").disabled=true;updateEvidenceControls();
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
    finally{historyBusy=false;$("more-activity").disabled=false;updateEvidenceControls();}
  }
  function renderWorkflow(){
    const actions=$("workflow-actions");actions.replaceChildren();
    $("workflow-help").textContent=active.status==="draft"?"Save complete test agreement details before approving.":active.status==="approved"?"Internally approved for testing. You may return to Draft or simulate Sent.":active.status==="sent"?"Test delivery recorded. Upload and review a fictional PDF below before recording Signed.":active.status==="signed"?"Test signature recorded. This contract is closed and read-only.":"This contract is closed.";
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
  function isSentTest(){return active?.is_test===true&&active.status==="sent";}
  function isSignedTest(){return active?.is_test===true&&active.status==="signed";}
  function validEvidencePath(path,id){
    if(typeof path!=="string"||typeof id!=="string"||!UUID.test(id))return false;
    const parts=path.split("/");
    return parts.length===2&&parts[0]===id&&parts[1].endsWith(".pdf")&&UUID.test(parts[1].slice(0,-4));
  }
  function sizeLabel(size){return Number.isFinite(Number(size))&&Number(size)>0?Number(size).toLocaleString("en-NG")+" bytes":"—";}
  function selectedEvidence(){
    return evidenceFiles.find(f=>f.path===$("evidence-select").value&&validEvidencePath(f.path,active?.id));
  }
  function updateEvidenceControls(){
    const busy=!authorized||detailBusy||historyBusy;
    const selected=selectedEvidence();
    $("evidence-file").disabled=busy||!isSentTest();
    $("evidence-upload-confirm").disabled=busy||!isSentTest();
    $("upload-evidence").disabled=busy||!isSentTest()||!$("evidence-file").files?.length||!$("evidence-upload-confirm").checked;
    $("evidence-select").disabled=busy||!isSentTest()||!evidenceFiles.length;
    $("refresh-evidence").disabled=busy||!isSentTest();
    $("download-candidate").disabled=busy||!isSentTest()||!selected;
    $("evidence-record-confirm").disabled=busy||!isSentTest()||!selected;
    $("record-signed").disabled=busy||!isSentTest()||!selected||!$("evidence-record-confirm").checked;
    $("download-evidence").disabled=busy||!isSignedTest()||!validEvidencePath(active?.signed_document_path,active?.id);
  }
  function resetEvidence(){
    evidenceFiles=[];
    $("evidence-file").value="";
    $("evidence-upload-confirm").checked=false;
    $("evidence-record-confirm").checked=false;
    $("evidence-select").replaceChildren(new Option("No eligible PDF selected",""));
    $("evidence-select").value="";
    $("evidence-summary").replaceChildren();
    $("evidence-help").textContent="";
    $("evidence-section").hidden=true;
    $("evidence-upload-panel").hidden=true;
    $("evidence-linked-panel").hidden=true;
    message("evidence-message","");
    updateEvidenceControls();
  }
  function renderEvidence(){
    resetEvidence();
    if(!active?.is_test||!["sent","signed","cancelled"].includes(active.status))return;
    $("evidence-section").hidden=false;
    $("evidence-upload-panel").hidden=!isSentTest();
    $("evidence-linked-panel").hidden=!isSignedTest();
    if(isSentTest()){
      $("evidence-help").textContent="Upload only a marked fictional test PDF. Storage is private and the status stays Sent until you explicitly record a test signature.";
    }else if(isSignedTest()){
      $("evidence-help").textContent="The linked test PDF and contract are read-only. This record is not proof of a real signature.";
      facts($("evidence-summary"),[
        ["Evidence reference",active.signed_document_path?.split("/").pop()],
        ["File size",sizeLabel(active.signed_document_size)],
        ["Uploaded",date(active.signed_document_uploaded_at)],
        ["Test signed recorded",date(active.signed_at)],
        ["Recorded by",active.signed_recorded_by===currentUser.id?administratorName:active.signed_recorded_by?"PIWS Administrator ("+String(active.signed_recorded_by).slice(0,8)+")":"—"]
      ]);
      if(!validEvidencePath(active.signed_document_path,active.id))message("evidence-message","Linked evidence is missing or invalid. Do not use this record; contact the administrator.","error");
    }else{
      $("evidence-help").textContent="Cancelled test contract. Any unlinked PDF uploads are retained for controlled administrator maintenance.";
    }
    updateEvidenceControls();
  }
  async function verifyEvidenceSession(){
    if(!authorized)return false;
    const {data,error}=await client.auth.refreshSession();
    if(!authorized)return false;
    if(error||data?.session?.user?.id!==currentUser.id){goLogin();return false;}
    const admin=dataOrThrow(await client.from("piws_admins").select("user_id").eq("user_id",currentUser.id).maybeSingle());
    if(!authorized)return false;
    if(!admin){await signOut("unauthorized");return false;}
    return true;
  }
  function sameDetail(id,token){return authorized&&detailDialog.open&&active?.id===id&&detailToken===token;}
  async function listEvidence(id,token,preferred=""){
    const files=[];
    for(let page=0;page<10;page++){
      const rows=dataOrThrow(await client.storage.from(EVIDENCE_BUCKET).list(id,{limit:100,offset:page*100,sortBy:{column:"created_at",order:"desc"}}))||[];
      if(!sameDetail(id,token))return;
      for(const row of rows){
        const path=id+"/"+row.name, size=Number(row.metadata?.size), created=Date.parse(row.created_at), sent=Date.parse(active.sent_at);
        if(validEvidencePath(path,id)&&row.metadata?.mimetype==="application/pdf"&&Number.isInteger(size)&&size>0&&size<=MAX_PDF_BYTES&&Number.isFinite(created)&&Number.isFinite(sent)&&created>=sent){
          if(!files.some(f=>f.path===path))files.push({path,size,created:row.created_at});
        }
      }
      if(rows.length<100)break;
      if(page===9)throw new Error("Too many uploaded files. Administrator maintenance is needed.");
    }
    if(!sameDetail(id,token))return;
    evidenceFiles=files;
    const select=$("evidence-select");
    select.replaceChildren(new Option(files.length?"Choose a test PDF":"No eligible uploaded PDFs",""));
    for(const f of files)select.add(new Option(date(f.created)+" • "+sizeLabel(f.size)+" • "+f.path.split("/")[1],f.path));
    select.value=files.some(f=>f.path===preferred)?preferred:files.length===1?files[0].path:"";
    $("evidence-record-confirm").checked=false;
    updateEvidenceControls();
  }
  async function refreshEvidence(){
    if(!authorized||!isSentTest()||detailBusy||historyBusy)return;
    const id=active.id,token=detailToken,preferred=$("evidence-select").value;
    setDetailBusy(true);
    message("evidence-message","Checking uploaded test PDFs…");
    try{
      if(!await verifyEvidenceSession()||!sameDetail(id,token))return;
      await listEvidence(id,token,preferred);
      if(sameDetail(id,token))message("evidence-message",evidenceFiles.length?evidenceFiles.length+" eligible test PDF(s) found.":"No eligible test PDFs uploaded yet.");
    }catch(e){
      if(sameDetail(id,token)){
        evidenceFiles=[];$("evidence-select").replaceChildren(new Option("Refresh required",""));$("evidence-select").value="";$("evidence-record-confirm").checked=false;
        message("evidence-message","Could not refresh uploaded PDFs: "+issue(e)+". Refresh before retrying an upload.","error");
      }
    }finally{setDetailBusy(false);}
  }
  async function uploadEvidence(){
    if(!authorized||!isSentTest()||detailBusy||historyBusy||!$("evidence-upload-confirm").checked)return;
    const file=$("evidence-file").files?.[0];
    if(!file||!/\.pdf$/i.test(file.name)||!["","application/pdf","application/octet-stream"].includes(file.type)||file.size<5||file.size>MAX_PDF_BYTES){
      message("evidence-message","Choose a nonempty PDF file no larger than 5 MB.","error");return;
    }
    const id=active.id,token=detailToken;
    setDetailBusy(true);message("evidence-message","Validating and uploading test PDF…");
    let uploaded=false,attempted=false;
    try{
      const prefix=String.fromCharCode(...new Uint8Array(await file.slice(0,5).arrayBuffer()));
      if(prefix!=="%PDF-")throw new Error("The file does not have a valid PDF header.");
      if(!await verifyEvidenceSession()||!sameDetail(id,token))return;
      const path=id+"/"+window.crypto.randomUUID()+".pdf";
      if(!validEvidencePath(path,id))throw new Error("Could not generate a secure evidence reference.");
      attempted=true;
      dataOrThrow(await client.storage.from(EVIDENCE_BUCKET).upload(path,file,{contentType:"application/pdf",upsert:false,cacheControl:"0"}));
      uploaded=true;
      if(!sameDetail(id,token))return;
      $("evidence-file").value="";$("evidence-upload-confirm").checked=false;
      await listEvidence(id,token,path);
      if(sameDetail(id,token))message("evidence-message",selectedEvidence()?.path===path?"Test PDF uploaded privately. Download and review it before recording Signed.":"Test PDF uploaded. Refresh Uploaded PDFs to locate it before recording Signed.","success");
    }catch(e){
      if(sameDetail(id,token))message("evidence-message",(uploaded?"PDF uploaded, but the list could not refresh. ":attempted?"Upload could not be confirmed. ":"")+issue(e)+(attempted?" Refresh Uploaded PDFs before retrying.":""),"error");
    }finally{setDetailBusy(false);}
  }
  async function downloadEvidence(linked=false){
    if(!authorized||detailBusy||historyBusy||!(linked?isSignedTest():isSentTest()))return;
    const path=linked?active.signed_document_path:selectedEvidence()?.path;
    if(!validEvidencePath(path,active.id))return;
    const id=active.id,token=detailToken;
    const name=String(active.contract_number).replace(/[^A-Za-z0-9-]/g,"-")+(linked?"-SIGNED-TEST.pdf":"-CANDIDATE-TEST.pdf");
    setDetailBusy(true);message("evidence-message","Downloading privately…");
    try{
      if(!await verifyEvidenceSession()||!sameDetail(id,token))return;
      const blob=dataOrThrow(await client.storage.from(EVIDENCE_BUCKET).download(path));
      if(!sameDetail(id,token))return;
      if(!blob||!blob.size||blob.size>MAX_PDF_BYTES)throw new Error("Unexpected download size.");
      const url=URL.createObjectURL(blob);
      try{
        const link=el("a");link.href=url;link.download=name;document.body.append(link);link.click();link.remove();
      }finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
      message("evidence-message","Test PDF download requested. Review the saved file.");
    }catch(e){if(sameDetail(id,token))message("evidence-message","Download failed: "+issue(e),"error");}
    finally{setDetailBusy(false);}
  }
  async function recordSigned(){
    if(!authorized||!isSentTest()||detailBusy||historyBusy||!$("evidence-record-confirm").checked)return;
    const selected=selectedEvidence();
    if(!selected)return;
    if(dirty()){message("evidence-message","Save or discard unsaved private notes before recording Signed.","error");return;}
    if(!confirm("Record the selected fictional PDF as test evidence? This permanently closes the test contract. It does not sign a real agreement."))return;
    // The database checks the object, status, bucket, timestamp, identity and metadata.
    // Only the path and new status are submitted; timestamps and actor are server-owned.
    await updateContract({status:"signed",signed_document_path:selected.path},"Test Signed recorded. The contract is now closed and its evidence is read-only.");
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
    for(const node of detailDialog.querySelectorAll("button,input,textarea,select"))node.disabled=value;
    if(!value)$("more-activity").disabled=historyBusy;
    updateEvidenceControls();
  }
  async function updateContract(payload,note){
    if(!authorized||!active||detailBusy||historyBusy)return;
    const id=active.id,old=active.status,version=active.updated_at,token=++detailToken;
    setDetailBusy(true);message("detail-message","");
    try{
      if(payload.status==="signed"&&(!await verifyEvidenceSession()||!sameDetail(id,token)))return;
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
    if(authorized&&token===detailToken&&isSentTest()&&detailDialog.open)await refreshEvidence();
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
    detailToken++;active=null;resetEvidence();detailDialog.close();$("detail-content").hidden=true;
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
  $("evidence-file").addEventListener("change",()=>{$("evidence-upload-confirm").checked=false;updateEvidenceControls();});
  $("evidence-upload-confirm").addEventListener("change",updateEvidenceControls);
  $("evidence-select").addEventListener("change",()=>{$("evidence-record-confirm").checked=false;updateEvidenceControls();});
  $("evidence-record-confirm").addEventListener("change",updateEvidenceControls);
  $("refresh-evidence").addEventListener("click",refreshEvidence);
  $("upload-evidence").addEventListener("click",uploadEvidence);
  $("download-candidate").addEventListener("click",()=>downloadEvidence(false));
  $("download-evidence").addEventListener("click",()=>downloadEvidence(true));
  $("record-signed").addEventListener("click",recordSigned);
  $("fill-test").addEventListener("click",fillTest);
  $("agreement-form").addEventListener("submit",saveAgreement);
  $("more-activity").addEventListener("click",loadMoreHistory);
  $("close-detail").addEventListener("click",closeDetail);
  detailDialog.addEventListener("cancel",e=>{e.preventDefault();closeDetail();});
  $("logout-button").addEventListener("click",()=>signOut("","global"));
  window.addEventListener("pagehide",()=>{hidePrivate();});
  window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
  initialize();
})();
