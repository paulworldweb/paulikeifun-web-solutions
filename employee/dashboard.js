(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const storageKey = "piws-employee-auth-v1";
  const timeZone = "Africa/Lagos";
  const limit = 100, cap = 1000, pageSize = 10;
  const verificationInterval = 60000, verificationTimeout = 20000;
  const leadFields = ["id","lead_number","contact_name","business_name","email","phone","whatsapp",
    "preferred_contact_method","city","state","country","service_interest","project_summary","budget_range",
    "lead_source","status","priority","assigned_at","next_follow_up_at","created_at","updated_at"];
  const taskFields = ["id","task_number","title","description","due_date","priority","status",
    "completed_at","updated_at","is_test","project_number","project_title","project_status","milestone_title","milestone_status"];
  const views = ["overview","leads","tasks","profile"];
  const nav = [...document.querySelectorAll("[data-view]")];
  const recordDialog = $("record-dialog"),createDialog=$("create-dialog");
  const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const createLimits={contact_name:160,business_name:200,email:254,phone:40,whatsapp:40,preferred_contact_method:20,city:100,state:100,service_interest:50,project_summary:3000,budget_range:120,lead_source:30,conversation_note:2000};
  const serviceLabels={landing_page:"Landing Page",business_website:"Business Website",corporate_website:"Corporate Website",
    restaurant_hospitality:"Restaurant / Hospitality",church_ministry:"Church / Ministry",real_estate:"Real Estate",
    fashion_product_showcase:"Fashion / Product Showcase",ecommerce:"E-Commerce",website_redesign:"Website Redesign",
    custom_web_system:"Custom Web System",portfolio_personal_brand:"Portfolio / Personal Brand",other:"Other"};
  const createServices=["landing_page","business_website","corporate_website","restaurant_hospitality","church_ministry","real_estate","fashion_product_showcase","ecommerce","website_redesign","custom_web_system","portfolio_personal_brand","other"];
  const createSources=["referral","whatsapp","phone_call","direct_outreach","social_media","event_networking","returning_contact","other"];
  const leadStatuses=["new","assigned","contacted","follow_up","qualified","not_ready","lost","spam_invalid"];
  const dateFormatter = new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"short",year:"numeric",timeZone});
  const dateTimeFormatter = new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",hour12:true,timeZone});
  const statuses = {new:"New",assigned:"Assigned",contacted:"Contacted",follow_up:"Follow Up",qualified:"Qualified",not_ready:"Not Ready",lost:"Lost",spam_invalid:"Spam / Invalid",todo:"To Do",in_progress:"In Progress",blocked:"Blocked",completed:"Completed",cancelled:"Cancelled",ready_for_delivery:"Ready for Delivery",in_review:"In Review",on_hold:"On Hold",planning:"Planning",active:"Active",low:"Low",normal:"Normal",high:"High",urgent:"Urgent"};
  let client, storage, idle, busy = false, signingOut = false, epoch = 0, active = false, hasSession = false;
  let profile = null, leads = [], tasks = [], limited = false;
  let currentView = "overview", currentPage = {lead:0,task:0};
  let currentUserId = null, currentRecord = null;
  let creating=false,draft=null;

  function txt(value) {
    if (value === null || value === undefined || value === "") return "—";
    if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") return String(value);
    return "—";
  }
  function set(id,value) { const el=$(id),next=value === "" ? "" : txt(value); if(el.textContent!==next) el.textContent=next; }
  function titleCase(value) { const s=txt(value); return statuses[s] || s.replace(/_/g," ").replace(/^./,c=>c.toUpperCase()); }
  function formatService(value) {return Object.hasOwn(serviceLabels,value)?serviceLabels[value]:titleCase(value);}
  function date(value,withTime=false) {
    if (!value || typeof value !== "string") return "Not scheduled";
    const exact=/^\d{4}-\d{2}-\d{2}$/.test(value);
    const parsed=new Date(exact ? value+"T12:00:00Z" : value);
    if(!Number.isFinite(parsed.getTime())) return "—";
    return withTime ? dateTimeFormatter.format(parsed)+" WAT" : dateFormatter.format(parsed);
  }
  function elem(tag,cls,text) {
    const e=document.createElement(tag);
    if(cls) e.className=cls;
    if(text!==undefined) e.textContent=txt(text);
    return e;
  }
  function pill(value) {
    const key=typeof value==="string"?value:"";
    const cls=["completed","qualified","active"].includes(key)?" complete":["blocked","lost","spam_invalid","urgent"].includes(key)?" alert":["high","follow_up","in_progress","not_ready"].includes(key)?" attention":"";
    return elem("span","pill"+cls,titleCase(value));
  }
  function closeRecord() {
    currentRecord=null;eraseManagement();
    if(recordDialog.open) recordDialog.close();
    $("record-details").replaceChildren();
    set("record-reference",""); set("record-title","");
  }
  function requestCloseRecord() {
    if(managing||managementFinalizing)return;
    const pending=!!managementDraft?.marker,kind=currentRecord?.kind;
    closeRecord();
    if(pending&&active&&kind){
      overviewList(kind,kind==="lead"?leads:tasks);renderTable(kind);
      recordNotice(kind,"An update remains unconfirmed. Open Resolve update on that "+kind+" to retry the same request, or contact management.","pending");
    }
  }
  function clearData(resetFilters=false) {
    active=false; profile=null; leads=[]; tasks=[]; limited=false; currentUserId=null;
    closeRecord();creating=false;eraseCreateForm();leadNotice("");recordNotice("task","");
    ["welcome","identity","lead-count","due-count","task-count","done-count","task-progress-text","last-refresh","load-note","lead-page-info","task-page-info"].forEach(id=>set(id,""));
    ["lead-overview","task-overview","lead-rows","task-rows","profile-details"].forEach(id=>$(id).replaceChildren());
    $("task-progress").value=0; $("load-note").hidden=true;
    if(resetFilters) {
      ["lead-search","lead-status","task-search","task-status"].forEach(id=>$(id).value="");
      currentPage={lead:0,task:0}; currentView="overview";
    }
    $("workspace").hidden=true;
  }
  function gate(title,text,loading=false,canRetry=false) {
    $("workspace").hidden=true; $("gate").hidden=false;
    set("gate-title",title); set("gate-text",text);
    $("gate-spinner").hidden=!loading;
    $("retry").hidden=!canRetry;
    $("signout").hidden=!hasSession;
  }
  function config() {
    const url=new URL(window.PIWS_SUPABASE_URL),key=String(window.PIWS_SUPABASE_PUBLISHABLE_KEY||"");
    if(url.protocol!=="https:" || !url.hostname.endsWith(".supabase.co") || url.username || url.password ||
       url.pathname!=="/" || url.search || url.hash || !key.startsWith("sb_publishable_") || key.length<20) throw Error("Configuration");
    return {url:url.origin,key};
  }
  function validProfile(p,u) {
    return p && typeof p==="object" && !Array.isArray(p) &&
      ["employee_id","employee_number","full_name","job_title","work_email","role_slug"].every(k=>typeof p[k]==="string"&&p[k].trim()) &&
      p.employment_status==="active" && p.role_slug==="business-development-client-acquisition-executive" &&
      typeof u?.email==="string" && p.work_email.trim().toLowerCase()===u.email.trim().toLowerCase();
  }
  class AuthorizationError extends Error {}
  class Cancelled extends Error {}
  function ensure(stamp) { if(stamp!==epoch) throw new Cancelled(); }
  async function staffProfile(user,stamp) {
    const r=await client.rpc("piws_staff_my_profile");
    ensure(stamp);
    if(r.error) {
      if(String(r.error.code)==="42501"||String(r.error.code)==="PGRST301") throw new AuthorizationError();
      throw Error("Profile unavailable");
    }
    if(!validProfile(r.data,user)) throw new AuthorizationError();
    const p=r.data;
    return {employee_id:p.employee_id,employee_number:p.employee_number,full_name:p.full_name,
      job_title:p.job_title,work_email:p.work_email,role_slug:p.role_slug,employment_status:p.employment_status};
  }
  async function assignedList(name,fields,stamp,task=false) {
    let all=[],seen=new Set();
    for(let offset=0;offset<cap;offset+=limit) {
      ensure(stamp);
      const result=await client.rpc(name,{p_limit:limit,p_offset:offset});
      ensure(stamp);
      if(result.error) {
        if(String(result.error.code)==="42501"||String(result.error.code)==="PGRST301") throw new AuthorizationError();
        throw Error("Records unavailable");
      }
      if(!Array.isArray(result.data)||result.data.length>limit) throw Error("Unexpected data");
      for(const row of result.data) {
        if(!row || typeof row.id!=="string" || !row.id || seen.has(row.id) || (task && row.is_test!==true)) throw Error("Invalid record");
        seen.add(row.id);
        const safe={};
        for(const field of fields) {
          const value=row[field];
          safe[field]=(value===null || typeof value==="string" || typeof value==="number" || typeof value==="boolean") ? value : null;
        }
        all.push(safe);
      }
      if(result.data.length<limit) return {records:all,limited:false};
    }
    return {records:all,limited:true};
  }
  function selectView(name) {
    if(!active || !views.includes(name)) return;
    currentView=name;
    nav.forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.view===name)));
    views.forEach(v=>{$("view-"+v).hidden=v!==name;});
  }
  function detail(parent,label,value,wide=false) {
    const box=elem("div",wide?"wide":"");
    box.append(elem("dt","",label),elem("dd","",value)); parent.append(box);
  }
  function leadName(r) { return r.business_name || r.contact_name || r.lead_number || "Assigned lead"; }
  function taskName(r) { return r.title || r.task_number || "Assigned task"; }
  function openRecord(kind,id) {
    if(!active||signingOut||creating||managing||managementFinalizing) return;
    const row=(kind==="lead"?leads:tasks).find(r=>r.id===id);
    if(!row) return;
    eraseManagement();currentRecord={kind,id};
    renderRecord(kind,row);
    $("record-readonly").hidden=true;
    $("record-shortcuts").hidden=false;
    set("jump-manage","Manage "+kind+" ↓");
    set("manage-heading","Manage "+kind);
    set("history-help",kind==="lead"?"Your own recorded activities on this assigned lead. Management-only notes are not displayed.":"Updates and progress notes submitted by your own employee account on this assigned training task. Management-only notes are not displayed.");
    $("manage-note").maxLength=kind==="task"?1000:2000;
    $("manage-note").placeholder=kind==="task"?"Describe the work completed, progress made, or reason for a blocker.":"Record relevant details about this customer interaction.";
    beginManagement(row);
    if(!recordDialog.open && typeof recordDialog.showModal==="function") recordDialog.showModal();
    loadOwnHistory(0);
  }
  function renderRecord(kind,row) {
    $("record-details").replaceChildren();
    let fields;
    if(kind==="lead") {
      set("record-reference",row.lead_number); set("record-title",leadName(row));
      fields=[["Contact name",row.contact_name],["Business / organization",row.business_name],["Email",row.email],["Phone",row.phone],["WhatsApp",row.whatsapp],["Preferred contact",titleCase(row.preferred_contact_method)],["Location",[row.city,row.state,row.country].filter(Boolean).join(", ")],["Service interest",formatService(row.service_interest)],["Status",titleCase(row.status)],["Priority",titleCase(row.priority)],["Next follow-up",date(row.next_follow_up_at,true)],["Budget range",row.budget_range],["Lead source",titleCase(row.lead_source)],["Assigned at",date(row.assigned_at,true)],["Project summary",row.project_summary,true]];
    } else {
      set("record-reference",row.task_number); set("record-title",taskName(row));
      fields=[["Project",row.project_title,true],["Project reference",row.project_number],["Project status",titleCase(row.project_status)],["Milestone",row.milestone_title],["Milestone status",titleCase(row.milestone_status)],["Task status",titleCase(row.status)],["Priority",titleCase(row.priority)],["Due date (WAT)",date(row.due_date)],["Completed",date(row.completed_at,true)],["Task description",row.description,true]];
    }
    fields.forEach(([label,value,wide])=>detail($("record-details"),label,value,wide));
  }
  function viewButton(kind,row) {
    let label=recordEditable(kind,row)?"Manage":"View";
    try{if(readManageMarker(manageKey(row.id,kind),kind))label="Resolve update";}catch(_){}
    const b=elem("button","secondary",label);
    b.type="button";
    b.setAttribute("aria-label",label+" "+txt(kind==="lead"?row.lead_number:row.task_number));
    b.addEventListener("click",()=>openRecord(kind,row.id));
    return b;
  }
  function names(kind,row){
    const box=elem("div");
    box.append(elem("p","record-name",kind==="lead"?leadName(row):taskName(row)));
    const id=kind==="lead"?row.lead_number:row.task_number;
    const context=kind==="lead"?(row.contact_name===row.business_name?"":row.contact_name):row.project_title;
    box.append(elem("p","record-meta",[id,context].filter(Boolean).join(" · ")));
    return box;
  }
  function overviewList(kind,records) {
    const wrap=$(kind+"-overview");
    wrap.replaceChildren();
    if(!records.length) { wrap.append(elem("p","empty",kind==="lead"?"No assigned leads yet.":"No assigned test tasks yet.")); return; }
    records.slice(0,5).forEach(r=>{
      const preview=elem("div","preview-row"),left=names(kind,r);
      left.append(pill(r.status),elem("p","record-meta",kind==="lead"?"Follow-up: "+date(r.next_follow_up_at,true):"Due: "+date(r.due_date)));
      preview.append(left,viewButton(kind,r)); wrap.append(preview);
    });
  }
  function renderTable(kind) {
    if(!active) return;
    const data=kind==="lead"?leads:tasks;
    const q=$(kind+"-search").value.trim().toLowerCase(),status=$(kind+"-status").value;
    const keys=kind==="lead"?["lead_number","contact_name","business_name","service_interest"]:["task_number","title","project_title","project_number","milestone_title"];
    const filtered=data.filter(r=>(!status||r.status===status)&&(!q||keys.some(k=>String(r[k]||"").toLowerCase().includes(q))));
    const last=Math.max(0,Math.ceil(filtered.length/pageSize)-1);
    currentPage[kind]=Math.min(currentPage[kind],last);
    const start=currentPage[kind]*pageSize, slice=filtered.slice(start,start+pageSize),tbody=$(kind+"-rows");
    tbody.replaceChildren();
    slice.forEach(r=>{
      const tr=elem("tr"),name=elem("td"),state=elem("td"),prio=elem("td"),when=elem("td","",kind==="lead"?date(r.next_follow_up_at,true):date(r.due_date)),end=elem("td");
      name.append(names(kind,r)); state.append(pill(r.status)); prio.append(pill(r.priority)); end.append(viewButton(kind,r));
      tr.append(name,state,prio,when,end); tbody.append(tr);
    });
    $(kind+"-empty").hidden=!!slice.length;
    set(kind+"-page-info",filtered.length?"Showing "+(start+1)+"–"+(start+slice.length)+" of "+filtered.length+" loaded results":"0 results");
    $(kind+"-prev").disabled=currentPage[kind]===0;
    $(kind+"-next").disabled=currentPage[kind]>=last;
  }
  function same(a,b) { return JSON.stringify(a)===JSON.stringify(b); }
  function render(previous=null) {
    // A successful background check leaves the existing DOM alone when records
    // have not changed. This preserves focus, the selected tab, filters and dialog.
    const leadChanged=!previous||!same(previous.leads,leads);
    const taskChanged=!previous||!same(previous.tasks,tasks);
    const profileChanged=!previous||!same(previous.profile,profile);
    active=true;
    set("welcome","Welcome, "+profile.full_name);
    set("identity",profile.employee_number+" · "+profile.job_title);
    set("lead-count",leads.length);
    const due=leads.filter(l=>!["lost","spam_invalid"].includes(l.status)&&l.next_follow_up_at&&Number.isFinite(Date.parse(l.next_follow_up_at))&&Date.parse(l.next_follow_up_at)<=Date.now()).length;
    set("due-count",due);set("task-count",tasks.length);
    const total=tasks.filter(t=>t.status!=="cancelled").length,done=tasks.filter(t=>t.status==="completed").length;
    set("done-count",done);
    const pct=total?Math.round(100*done/total):0;
    set("task-progress-text",done+" of "+total+" non-cancelled assigned tasks");
    $("task-progress").value=pct;
    $("load-note").hidden=!limited;
    if(limited) set("load-note","Showing up to 1,000 assigned records per list. Counts and filters refer to loaded records only.");
    if(leadChanged) { overviewList("lead",leads);renderTable("lead"); }
    if(taskChanged) { overviewList("task",tasks);renderTable("task"); }
    if(profileChanged) {
      $("profile-details").replaceChildren();
      [["Name",profile.full_name],["Employee number",profile.employee_number],["Work email",profile.work_email],["Employment status",titleCase(profile.employment_status)],["Job title",profile.job_title,true]].forEach(([k,v,w])=>detail($("profile-details"),k,v,w));
    }
    // Never leave a previous assignment visible if it has been removed.
    if(currentRecord && recordDialog.open) {
      const {kind,id}=currentRecord;
      const latest=(kind==="lead"?leads:tasks).find(row=>row.id===id);
      const prior=previous&&(kind==="lead"?previous.leads:previous.tasks).find(row=>row.id===id);
      if(!latest) closeRecord();
      else {
        if(!same(prior,latest))renderRecord(kind,latest);
        syncManagement(latest);if(!managing&&!managementFinalizing)loadOwnHistory(historyPage,true);
      }
    }
    set("last-refresh","Refreshed "+date(new Date().toISOString(),true));
    if(!previous) selectView(currentView);
    $("gate").hidden=true; $("workspace").hidden=false; $("signout").hidden=false;updateCreateButton();
  }
  async function fetchSnapshot(stamp,previous) {
    const session=await client.auth.getSession(); ensure(stamp);
    if(session.error) throw Error("Session unavailable");
    if(!session.data?.session) {hasSession=false;idle.stop(true);throw new AuthorizationError();}
    hasSession=true;
    if(!idle.start())throw new Cancelled();
    const user=await client.auth.getUser(); ensure(stamp);
    if(user.error||!user.data?.user||typeof user.data.user.id!=="string"||!user.data.user.id) throw new AuthorizationError();
    const userId=user.data.user.id;
    if(previous && previous.userId!==userId) throw new AuthorizationError();
    const verified=await staffProfile(user.data.user,stamp);
    if(previous && previous.profile.employee_id!==verified.employee_id) throw new AuthorizationError();
    const [leadData,taskData]=await Promise.all([
      assignedList("piws_staff_list_leads",leadFields,stamp),
      assignedList("piws_staff_list_tasks",taskFields,stamp,true)
    ]);
    const reverified=await staffProfile(user.data.user,stamp);ensure(stamp);
    if(reverified.employee_id!==verified.employee_id) throw new AuthorizationError();
    return {userId,profile:reverified,leads:leadData.records,tasks:taskData.records,limited:leadData.limited||taskData.limited};
  }
  async function load(manual=false) {
    if(busy||creating||managing||signingOut||!client||!idle.check()) return;
    busy=true; const stamp=++epoch;
    const previous=active?{userId:currentUserId,profile,leads,tasks}:null;
    // Only first load or a retry after a failure requires a blocking screen.
    if(!previous) {
      clearData(false);
      gate("Checking employee access","Verifying your session and assigned records.",true);
    }
    if(manual===true) {
      $("refresh").disabled=true;
      $("refresh").textContent="Refreshing…";
    }
    let timer;
    try {
      const deadline=new Promise((_,reject)=>{
        timer=window.setTimeout(()=>reject(Error("Verification timed out")),verificationTimeout);
      });
      const snapshot=await Promise.race([fetchSnapshot(stamp,previous),deadline]);
      ensure(stamp);
      if(!idle.check())throw new Cancelled();
      currentUserId=snapshot.userId;profile=snapshot.profile;leads=snapshot.leads;tasks=snapshot.tasks;limited=snapshot.limited;
      render(previous);
    } catch(error) {
      if(stamp===epoch && !(error instanceof Cancelled)) {
        // Cancel late responses before clearing all protected data.
        ++epoch;busy=false;
        clearData(true);
        if(error instanceof AuthorizationError) {
          gate("Employee access not authorized","Sign in using an enabled, linked employee account. If access was suspended, contact PIWS management.",false,false);
        } else {
          gate("Unable to load dashboard","Employee access could not be verified. No assigned records are displayed. Check your connection and retry.",false,true);
        }
        $("refresh").disabled=false;set("refresh","Refresh records");
      }
    } finally {
      window.clearTimeout(timer);
      if(stamp===epoch) {
        busy=false;
        $("refresh").disabled=false;set("refresh","Refresh records");
      }
    }
  }
  // Step 12D.3: server-owned lead creation. No direct business-table writes.
  function createMessage(text,kind="error") {
    const el=$("create-message");set("create-message",text);
    el.dataset.kind=kind;el.hidden=!text;
  }
  function recordNotice(recordKind,text,kind="success") {
    const id=recordKind==="task"?"task-result":"create-result",el=$(id);set(id,text);
    el.dataset.kind=kind;el.hidden=!text;
  }
  function leadNotice(text,kind="success"){recordNotice("lead",text,kind);}
  function pendingKey() {
    if(!active||!currentUserId||!profile?.employee_id) throw Error("Employee identity unavailable");
    return "piws-employee-lead-pending-v1:"+currentUserId+":"+profile.employee_id;
  }
  function savedPending(key) {
    const value=storage.getItem(key);
    if(value!==null&&!uuidPattern.test(value)) throw Error("Invalid pending request");
    return value;
  }
  function updateCreateButton() {
    if(!active) return;
    let text="+ Create Lead";
    try { if(savedPending(pendingKey())) text="Resolve pending lead"; } catch(_) { /* Open form explains storage failure. */ }
    set("create-lead",text);
  }
  function formControls(inFlight=false,locked=false) {
    $("create-fields").disabled=inFlight||locked;
    $("close-create").disabled=inFlight;
    $("cancel-create").disabled=inFlight;
    $("submit-create").disabled=inFlight||!draft;
    set("submit-create",inFlight?"Saving…":draft?.requestId?"Retry same request":"Create Lead");
  }
  function eraseCreateForm(close=true) {
    draft=null;
    $("create-form").reset();
    set("create-assignee","");
    createMessage("");
    formControls();
    if(close&&createDialog.open) createDialog.close();
  }
  function openCreate() {
    if(!active||signingOut||creating||managing||managementFinalizing||createDialog.open) return;
    if(busy){leadNotice("Records are being checked. Please try again in a moment.","pending");return;}
    closeRecord();selectView("leads");leadNotice("");eraseCreateForm(false);
    set("create-assignee",profile.full_name+" · "+profile.employee_number);
    try {
      const key=pendingKey(),requestId=savedPending(key);
      draft={key,requestId,payload:null,hadUnconfirmed:!!requestId};
      if(requestId) createMessage("A previous submission in this tab was not confirmed. Re-enter the same lead details and retry using its saved request ID. If you cannot reproduce the details, check My Leads and ask management before creating another lead.","pending");
    } catch(_) {
      createMessage("Browser storage is unavailable or the saved request is invalid. Lead creation is blocked to avoid duplicate submissions. Contact management.");
    }
    formControls();
    if(typeof createDialog.showModal==="function") createDialog.showModal();
  }
  function closeCreate() {
    if(creating) return;
    const unresolved=!!draft?.requestId;
    eraseCreateForm();
    if(unresolved&&active) leadNotice("A submission is not confirmed. Use Resolve pending lead to retry the same request. Check My Leads or contact management before starting another submission.","pending");
    updateCreateButton();
  }
  function uuid() {
    if(typeof window.crypto?.randomUUID==="function") return window.crypto.randomUUID();
    if(typeof window.crypto?.getRandomValues!=="function") throw Error("Secure request ID unavailable");
    const bytes=window.crypto.getRandomValues(new Uint8Array(16));
    bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
    const hex=[...bytes].map(x=>x.toString(16).padStart(2,"0")).join("");
    return hex.slice(0,8)+"-"+hex.slice(8,12)+"-"+hex.slice(12,16)+"-"+hex.slice(16,20)+"-"+hex.slice(20);
  }
  function readLeadForm() {
    const payload={};
    for(const [field,max] of Object.entries(createLimits)) {
      const value=$("create-"+field).value.trim();
      if([...value].length>max) throw Error("One of the fields is too long. Please shorten it.");
      if(value) payload[field]=value;
    }
    if(!payload.contact_name) throw Error("Enter the contact person's name.");
    if(!payload.project_summary) throw Error("Enter a short project summary.");
    if(!createServices.includes(payload.service_interest)) throw Error("Choose an approved service.");
    if(!payload.email&&!payload.phone&&!payload.whatsapp) throw Error("Enter at least one email, phone or WhatsApp number.");
    if(payload.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) throw Error("Enter a valid email address.");
    for(const field of ["phone","whatsapp"]) {
      const v=payload[field];
      if(v&&(!/^[+0-9() .-]+$/.test(v)||v.replace(/[^0-9]/g,"").length<7||v.replace(/[^0-9]/g,"").length>15))
        throw Error("Enter a valid "+(field==="phone"?"phone":"WhatsApp")+" number.");
    }
    const method=payload.preferred_contact_method;
    if(method&&(!["email","phone","whatsapp","other"].includes(method)||(method!=="other"&&!payload[method])))
      throw Error("Choose a preferred contact method that matches the contact details.");
    payload.lead_source=payload.lead_source||"direct_outreach";
    if(!createSources.includes(payload.lead_source)) throw Error("Choose an employee lead source.");
    return payload;
  }
  class CreateRejected extends Error {
    constructor(code){super("Lead creation rejected");this.code=code;}
  }
  async function createOnServer(stamp,identity,employee,key,requestId,payload,onSent) {
    const session=await client.auth.getSession();ensure(stamp);
    if(session.error) throw Error("Session unavailable");
    if(!session.data?.session) {hasSession=false;throw new AuthorizationError();}
    const u=await client.auth.getUser();ensure(stamp);
    if(u.error||u.data?.user?.id!==identity) throw new AuthorizationError();
    const p=await staffProfile(u.data.user,stamp);ensure(stamp);
    if(p.employee_id!==employee) throw new AuthorizationError();
    // Store only the opaque request UUID, scoped to the verified account.
    // Never store contact details, notes, or lead records in browser storage.
    const existing=savedPending(key);
    if(existing&&existing!==requestId) throw Error("Different unresolved request");
    storage.setItem(key,requestId);
    if(savedPending(key)!==requestId) throw Error("Request storage failed");
    onSent();
    const r=await client.rpc("piws_staff_create_lead",{p_request_id:requestId,p_payload:payload});
    ensure(stamp);
    if(r.error) {
      const code=String(r.error.code||"");
      if(code==="42501"||code==="PGRST301"||code==="PGRST303") throw new AuthorizationError();
      if(code==="22023") throw new CreateRejected(code);
      throw Error("Unconfirmed submission");
    }
    const d=r.data;
    if(!d||typeof d!=="object"||Array.isArray(d)||typeof d.id!=="string"||!uuidPattern.test(d.id)||
      typeof d.lead_number!=="string"||!/^PIWS-LEAD-[0-9]+$/.test(d.lead_number)||
      typeof d.replayed!=="boolean"||!leadStatuses.includes(d.status)||(d.replayed===false&&d.status!=="assigned")) throw Error("Unconfirmed response");
    return {id:d.id,lead_number:d.lead_number,replayed:d.replayed};
  }
  async function submitLead(event) {
    event.preventDefault();
    if(!active||!draft||creating||signingOut||!createDialog.open) return;
    if(busy) {createMessage("An access check is in progress. Please try again in a moment.","pending");return;}
    let payload,requestId;
    try {
      payload=draft.payload||readLeadForm();
      requestId=draft.requestId||uuid();
      if(!uuidPattern.test(requestId)) throw Error("Could not generate a secure request ID.");
    } catch(error) {createMessage(error.message||"Check the lead information.");return;}
    const identity=currentUserId,employee=profile.employee_id,key=draft.key;
    const priorUnconfirmed=draft.hadUnconfirmed||!!draft.requestId;
    const stamp=++epoch;
    let sent=false,timer;
    creating=true;formControls(true);createMessage("Verifying access and saving the lead…","pending");
    try {
      const deadline=new Promise((_,reject)=>{timer=window.setTimeout(()=>reject(Error("Lead submission timed out")),verificationTimeout);});
      const result=await Promise.race([createOnServer(stamp,identity,employee,key,requestId,payload,()=>{
        sent=true;draft.requestId=requestId;draft.payload=payload;draft.hadUnconfirmed=true;
      }),deadline]);
      ensure(stamp);
      creating=false;eraseCreateForm();updateCreateButton();
      selectView("leads");$("lead-search").value=result.lead_number;$("lead-status").value="";currentPage.lead=0;
      renderTable("lead");
      // Immediate silent reload through the existing authorized list functions.
      await load();
      if(active&&currentUserId===identity&&profile?.employee_id===employee) {
        // Retain the request marker if the post-save access check fails.
        let storageCleared=true;
        try {
          if(savedPending(key)===requestId) storage.removeItem(key);
          if(savedPending(key)!==null) storageCleared=false;
        }catch(_){storageCleared=false;}
        updateCreateButton();
        const found=leads.some(l=>l.id===result.id);
        leadNotice((result.replayed?"Previous submission confirmed: ":"Lead created successfully: ")+result.lead_number+
          ". "+(found?"The lead is in your assigned list. Clear the search to view all leads.":"Refresh records if the lead is not shown in the loaded list.")+
          (storageCleared?"":" The saved request marker could not be cleared; do not create the lead again. Contact management."));
      }
    } catch(error) {
      if(stamp!==epoch||error instanceof Cancelled) return;
      ++epoch;creating=false;
      if(error instanceof AuthorizationError) {
        clearData(true);gate("Employee access not authorized","Lead creation or replay was denied by the server. If a previous submission was not confirmed, contact management before trying again.",false,false);
      } else if(error instanceof CreateRejected) {
        if(!priorUnconfirmed) {
          // A first, definitive input rejection cannot have committed this request.
          let cleared=false;
          try {storage.removeItem(key);cleared=savedPending(key)===null;}catch(_){}
          if(cleared){draft.requestId=null;draft.payload=null;draft.hadUnconfirmed=false;}
          else {draft.requestId=requestId;draft.payload=null;draft.hadUnconfirmed=true;}
        } else {
          // A recovered request with differing details may already exist. Keep ID.
          draft.requestId=requestId;draft.payload=null;draft.hadUnconfirmed=true;
        }
        formControls();
        createMessage(draft.requestId?"The request was rejected. Re-enter the original lead details for this same request. Check My Leads or ask management if unsure.":"The database rejected the lead details. Review the required fields and retry.");
      } else if(sent||priorUnconfirmed) {
        draft.requestId=requestId;draft.payload=payload;draft.hadUnconfirmed=true;
        formControls(false,true);
        createMessage("Submission not confirmed. It may already have been saved. Retry this exact request using the button below. Do not create a second lead or change the details. If you close the form, the request ID is retained in this tab.","pending");
      } else {
        formControls();
        createMessage("The lead was not submitted. Access verification or request storage could not be completed. Please check your connection and retry.");
      }
      updateCreateButton();
    } finally {
      window.clearTimeout(timer);
      if(stamp===epoch&&creating) {creating=false;formControls();}
    }
  }

  // Step 12D.4.4 — narrow, verified employee lead management RPCs.
  const transitionMap={assigned:["contacted"],contacted:["follow_up","qualified","not_ready"],
    follow_up:["contacted","qualified","not_ready"],not_ready:["contacted","follow_up"],qualified:[]};
  const activityLabels={call:"Phone call",whatsapp:"WhatsApp conversation",email:"Email conversation",meeting:"Meeting",
    follow_up_note:"Follow-up note",qualification_note:"Qualification note",general_note:"General note",
    lead_created:"Lead created",assignment_change:"Assignment change",status_change:"Status change"};
  const employeeActivityTypes=["call","whatsapp","email","meeting","follow_up_note","qualification_note","general_note"];
  const actionLabels={change_status:"Update status",schedule_follow_up:"Schedule / change follow-up",add_activity:"Add activity note"};
  const operationList=["change_status","schedule_follow_up","add_activity"];
  const taskTransitions={todo:["in_progress"],in_progress:["blocked","completed"],blocked:["in_progress"]};
  const taskStatuses=["todo","in_progress","blocked","completed","cancelled"];
  const taskActions=["change_status","add_progress_note"];
  const historySize=10;
  let managementDraft=null,managing=false,managementFinalizing=false,historyEpoch=0,historyPage=0,historyRows=[],historyHasMore=false;
  function canManage(status){return Object.hasOwn(transitionMap,status);}
  function validVersion(v){return typeof v==="string"&&v.length<=64&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2}|[+-]\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));}
  function currentManagedRecord(){return active&&currentRecord?(currentRecord.kind==="task"?tasks:leads).find(r=>r.id===currentRecord.id):null;}
  function recordEditable(kind,row){
    if(kind==="lead")return canManage(row.status);
    return row.is_test===true&&row.project_status==="in_progress"&&Object.hasOwn(taskTransitions,row.status)&&
      ((row.milestone_status===null&&row.milestone_title===null)||["todo","in_progress","blocked"].includes(row.milestone_status));
  }
  function manageKey(id,kind="lead"){
    if(!active||!currentUserId||!profile?.employee_id||!uuidPattern.test(id)) throw Error("Record identity unavailable");
    return (kind==="task"?"piws-employee-task-pending-v1:":"piws-employee-manage-pending-v1:")+currentUserId+":"+profile.employee_id+":"+id;
  }
  function readManageMarker(key,kind="lead"){
    const raw=storage.getItem(key);
    if(raw===null)return null;
    const m=JSON.parse(raw);
    if(!m||!uuidPattern.test(m.requestId)||!validVersion(m.version)||!(kind==="task"?Object.hasOwn(taskTransitions,m.baseStatus):canManage(m.baseStatus))||
       !(kind==="task"?taskActions:operationList).includes(m.action)||typeof m.digest!=="string"||!(/^[a-f0-9]{64}$/.test(m.digest)))throw Error("Invalid pending request");
    return {requestId:m.requestId,version:m.version,baseStatus:m.baseStatus,action:m.action,digest:m.digest};
  }
  function sameMarker(a,b){return !!a&&!!b&&same(a,b);}
  function removeManageMarker(key,marker,kind="lead"){
    try{
      const saved=readManageMarker(key,kind);
      if(saved&&!sameMarker(saved,marker))return false;
      if(saved)storage.removeItem(key);
      return readManageMarker(key,kind)===null;
    }catch(_){return false;}
  }
  async function payloadDigest(payload){
    if(!window.crypto?.subtle||typeof TextEncoder!=="function")throw Error("Secure retry protection unavailable");
    const hash=await window.crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(payload)));
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
  }
  function manageMessage(message,kind="error"){
    const box=$("manage-message");set("manage-message",message);box.dataset.kind=kind;box.hidden=!message;
  }
  function choices(id,items,value=""){
    const select=$(id);select.replaceChildren();
    items.forEach(([v,t])=>{const opt=elem("option","",t);opt.value=v;select.append(opt);});
    select.value=items.some(([v])=>v===value)?value:items[0]?.[0]||"";
  }
  function updateManageControls(){
    const d=managementDraft;
    const inFlight=managing||managementFinalizing;
    $("manage-fields").disabled=inFlight||!!d?.payload;
    $("manage-action").disabled=!!d?.marker;
    $("manage-reset").disabled=inFlight||!!d?.marker||!d;
    $("manage-save").disabled=inFlight||!d||d.blocked||d.stale&&!d.marker||!$("manage-action").value;
    set("manage-save",inFlight?"Saving…":d?.marker?"Retry same request":"Save update");
    $("close-record").disabled=inFlight;
  }
  function updateManageFields(resetTarget=false,resetFollow=false){
    const d=managementDraft;if(!d||d.blocked)return;
    const action=$("manage-action").value;
    if(d.kind==="task"){
      const statusAction=action==="change_status";
      $("manage-target-wrap").hidden=!statusAction;
      ["manage-follow-wrap","manage-date-wrap","manage-activity-wrap"].forEach(id=>$(id).hidden=true);
      if(statusAction)choices("manage-target",[["","Choose the new status"],...(taskTransitions[d.baseStatus]||[]).map(x=>[x,titleCase(x)])],resetTarget?"":$("manage-target").value);
      set("manage-note-label",statusAction?"Status change reason *":"Progress note *");
      set("manage-note-help",statusAction?"Explain why you are changing the task status. Use a new note (1–1,000 characters).":"Describe your work or blocker (1–1,000 characters). This adds a history entry without changing task status.");
      updateManageControls();return;
    }
    const statusAction=action==="change_status",schedule=action==="schedule_follow_up",activity=action==="add_activity";
    $("manage-target-wrap").hidden=!statusAction;
    $("manage-follow-wrap").hidden=!(statusAction||schedule);
    $("manage-activity-wrap").hidden=!activity;
    if(statusAction){
      const options=(transitionMap[d.baseStatus]||[]).map(x=>[x,titleCase(x)]);
      choices("manage-target",[["","Choose the new status"],...options],resetTarget?"":$("manage-target").value);
    }
    const target=statusAction?$("manage-target").value:d.baseStatus;
    let modes=[];
    if(statusAction)modes.push(["keep","Keep current follow-up"]);
    if(statusAction||schedule)modes.push(["set","Set / reschedule date"]);
    if(target!=="follow_up"&&(statusAction||schedule)&&(d.marker||d.baseFollow))modes.push(["clear","Clear scheduled follow-up"]);
    if(statusAction||schedule){
      let chosen=resetFollow?(statusAction?"keep":"set"):$("manage-follow-mode").value;
      if(statusAction&&target==="follow_up"&&!d.marker&&(!d.baseFollow||Date.parse(d.baseFollow)<=Date.now())&&chosen==="keep")chosen="set";
      choices("manage-follow-mode",modes,chosen);
    }
    $("manage-date-wrap").hidden=!(statusAction||schedule)||$("manage-follow-mode").value!=="set";
    const required=activity||(statusAction&&["qualified","not_ready"].includes(target));
    set("manage-note-label",required?"Activity note *":"Activity note (optional)");
    set("manage-note-help",required?"Explain the customer interaction or decision. 1–2,000 characters.":"Optional note, up to 2,000 characters. Recorded for management review.");
    updateManageControls();
  }
  function clearHistory(){
    ++historyEpoch;historyPage=0;historyRows=[];historyHasMore=false;
    $("history-list").replaceChildren();set("history-message","");set("history-page-info","");
    $("history-paging").hidden=true;$("history-prev").disabled=true;$("history-next").disabled=true;
    $("history-refresh").disabled=false;
  }
  function eraseManagement(){
    managementDraft=null;managing=false;managementFinalizing=false;clearHistory();
    $("record-shortcuts").hidden=true;$("record-management").hidden=true;$("record-history").hidden=true;$("manage-form").hidden=true;
    ["manage-action","manage-target","manage-follow-mode","manage-activity"].forEach(id=>$(id).replaceChildren());
    $("manage-date").value="";$("manage-note").value="";
    set("manage-state","");set("management-status","");manageMessage("");updateManageControls();
  }
  function beginManagement(row){
    const kind=currentRecord.kind,isTask=kind==="task";
    managementDraft=null;manageMessage("");
    $("record-management").hidden=false;$("record-history").hidden=false;
    $("manage-form").hidden=true;
    set("management-status",titleCase(row.status));
    $("manage-date").value="";$("manage-note").value="";
    ["manage-action","manage-target","manage-follow-mode"].forEach(id=>$(id).replaceChildren());
    choices("manage-activity",[["","Choose activity type"],...employeeActivityTypes.map(x=>[x,activityLabels[x]])],"");
    try{
      const key=manageKey(row.id,kind),marker=readManageMarker(key,kind);
      const baseStatus=marker?.baseStatus||row.status,version=marker?.version||row.updated_at;
      const d={id:row.id,kind,key,version,baseStatus,baseFollow:row.next_follow_up_at,editable:recordEditable(kind,row),marker,
        payload:null,dirty:false,stale:false,blocked:false};
      managementDraft=d;
      if(!marker&&!d.editable){
        set("manage-state",isTask?"Read only. Updates require an active task in an In Progress training project and an open milestone (or no milestone). You can still view your own activity history.":"This status is managed by PIWS administration. You can still view your own activity history.");
        updateManageControls();return;
      }
      if(!validVersion(version))throw Error("Record version unavailable");
      const actions=marker?[marker.action]:isTask?taskActions:[...((transitionMap[baseStatus]||[]).length?["change_status"]:[]),"schedule_follow_up","add_activity"];
      choices("manage-action",actions.map(x=>[x,x==="add_progress_note"?"Add progress note":actionLabels[x]]),marker?.action||actions[0]);
      set("manage-state",marker?"Pending request must be resolved before another update.":isTask?"Update the task status or record a progress note. Project and milestone controls remain with management.":"Update your assigned lead or record a customer interaction.");
      $("manage-form").hidden=false;
      updateManageFields(true,true);
      if(marker)manageMessage("An earlier update was not confirmed in this tab. Re-enter the exact original choices and note, then retry the saved request. Check the activity history or ask management if you cannot reproduce it.","pending");
    }catch(_){
      managementDraft={id:row.id,kind,blocked:true};
      set("manage-state",isTask?"Task updates are temporarily unavailable.":"Lead updates are temporarily unavailable.");
      manageMessage("The saved request or record version could not be verified. Contact management before trying another update.");
      updateManageControls();
    }
  }
  function syncManagement(row){
    set("management-status",titleCase(row.status));
    const d=managementDraft;
    if(!d||d.id!==row.id){beginManagement(row);return;}
    if(d.blocked||d.marker||managing||managementFinalizing)return;
    if(row.updated_at!==d.version||row.status!==d.baseStatus||d.editable!==recordEditable(d.kind,row)){
      if(d.dirty){
        d.stale=true;manageMessage("This "+d.kind+" changed while you were editing. Review the current details and select Reset form before submitting a new update.","pending");
        updateManageControls();
      }else beginManagement(row);
    }
  }
  function editManagement(){
    const d=managementDraft;if(!d||d.blocked||managing||managementFinalizing||d.payload)return;
    d.dirty=true;
  }
  function resetManagementForm(){
    const row=currentManagedRecord();if(!row||managing||managementFinalizing||managementDraft?.marker)return;
    if(busy){manageMessage("Records are being checked. Please try again shortly.","pending");return;}
    beginManagement(row);
  }
  function watISO(value,allowPast=false){
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error("Enter a valid Nigeria follow-up date and time.");
    const ms=Date.parse(value+":00+01:00");
    if(!Number.isFinite(ms)||new Date(ms+3600000).toISOString().slice(0,16)!==value)
      throw Error("Enter a valid Nigeria follow-up date and time.");
    if(!allowPast&&ms<=Date.now())throw Error("Choose a future follow-up date and time in Nigeria (WAT).");
    return new Date(ms).toISOString();
  }
  function readManageForm(d){
    const action=$("manage-action").value;
    if(!(d.kind==="task"?taskActions:operationList).includes(action)||(d.marker&&action!==d.marker.action))throw Error("Select an approved action.");
    const payload={action};
    if(d.kind==="task"){
      // Match the database trim rules and require a new note for each status
      // change. The server checks prior status_note (not exposed to staff).
      const note=$("manage-note").value.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g,"");
      if(!note||[...note].length>1000||!note.trim())throw Error("Enter a note of 1–1,000 characters.");
      if(action==="change_status"){
        const target=$("manage-target").value;
        if(!(taskTransitions[d.baseStatus]||[]).includes(target))throw Error("Choose an approved new task status.");
        payload.status=target;
      }
      payload.note=note;return payload;
    }
    const note=$("manage-note").value.trim();
    if([...note].length>2000)throw Error("Activity notes cannot exceed 2,000 characters.");
    let target=d.baseStatus;
    if(action==="change_status"){
      target=$("manage-target").value;
      if(!(transitionMap[d.baseStatus]||[]).includes(target))throw Error("Choose an approved new status.");
      payload.status=target;
      if(["qualified","not_ready"].includes(target)&&!note)throw Error("Explain why the customer is qualified or not ready.");
    }
    if(action==="change_status"||action==="schedule_follow_up"){
      const mode=$("manage-follow-mode").value;
      if(mode==="set")payload.next_follow_up_at=watISO($("manage-date").value,!!d.marker);
      else if(mode==="clear"){
        if(target==="follow_up")throw Error("Follow-Up status requires a scheduled date.");
        payload.next_follow_up_at=null;
      }else if(mode==="keep"&&action==="change_status"){
        if(!d.marker&&target==="follow_up"&&(!d.baseFollow||Date.parse(d.baseFollow)<=Date.now()))
          throw Error("Choose a future follow-up date before setting Follow-Up status.");
      }else throw Error("Choose a follow-up action.");
      if(!d.marker&&action==="schedule_follow_up"){
        const next=payload.next_follow_up_at;
        if(next===null&&!d.baseFollow||next&&d.baseFollow&&Date.parse(next)===Date.parse(d.baseFollow))
          throw Error("Choose a different follow-up date or use Add activity note.");
      }
    }
    if(action==="add_activity"){
      const type=$("manage-activity").value;
      if(!employeeActivityTypes.includes(type))throw Error("Choose an approved activity type.");
      if(!note)throw Error("Enter an activity note.");
      payload.activity_type=type;
    }
    if(note)payload.note=note;
    return payload;
  }
  class ManageRejected extends Error {constructor(code){super("Lead update rejected");this.code=code;}}
  async function manageOnServer(stamp,identity,employee,d,payload,onSent){
    const session=await client.auth.getSession();ensure(stamp);
    if(session.error)throw Error("Session unavailable");
    if(!session.data?.session){hasSession=false;throw new AuthorizationError();}
    const u=await client.auth.getUser();ensure(stamp);
    if(u.error||u.data?.user?.id!==identity)throw new AuthorizationError();
    const p=await staffProfile(u.data.user,stamp);ensure(stamp);
    if(p.employee_id!==employee)throw new AuthorizationError();
    const digest=await payloadDigest(payload);ensure(stamp);if(!idle.check())throw new Cancelled();
    const marker=d.marker||{requestId:uuid(),version:d.version,baseStatus:d.baseStatus,action:payload.action,digest};
    if(marker.digest!==digest)throw new ManageRejected("MISMATCH");
    const saved=readManageMarker(d.key,d.kind);
    if(saved&&!sameMarker(saved,marker)||d.marker&&!saved)throw new ManageRejected("MARKER");
    storage.setItem(d.key,JSON.stringify(marker));
    if(!sameMarker(readManageMarker(d.key,d.kind),marker))throw Error("Request storage unavailable");
    onSent(marker);
    const isTask=d.kind==="task";
    const r=await client.rpc(isTask?"piws_staff_manage_task":"piws_staff_manage_lead",{[isTask?"p_task_id":"p_lead_id"]:d.id,p_request_id:marker.requestId,
      p_expected_updated_at:marker.version,p_payload:payload});
    ensure(stamp);
    if(r.error){
      const code=String(r.error.code||"");
      if(["PGRST301","PGRST303"].includes(code))throw new AuthorizationError();
      if(["42501","22023","40001"].includes(code))throw new ManageRejected(code);
      throw Error("Update not confirmed");
    }
    const data=r.data;
    if(isTask){
      if(!data||typeof data!=="object"||Array.isArray(data)||data.id!==d.id||
        typeof data.task_number!=="string"||!/^PIWS-TASK-[0-9]+$/.test(data.task_number)||
        !taskStatuses.includes(data.status)||data.action!==payload.action||typeof data.replayed!=="boolean"||
        !validVersion(data.updated_at)||(data.completed_at!==null&&!validVersion(data.completed_at))||
        ((data.status==="completed")!==(data.completed_at!==null))||
        (!data.replayed&&payload.action==="change_status"&&data.status!==payload.status)||
        (!data.replayed&&payload.action==="add_progress_note"&&(data.status!==d.baseStatus||data.updated_at!==marker.version)))
        throw Error("Unexpected task update response");
      return {id:data.id,record_number:data.task_number,action:data.action,replayed:data.replayed};
    }
    if(!data||typeof data!=="object"||Array.isArray(data)||data.id!==d.id||
       typeof data.lead_number!=="string"||!/^PIWS-LEAD-[0-9]+$/.test(data.lead_number)||
       !leadStatuses.includes(data.status)||data.action!==payload.action||
       typeof data.replayed!=="boolean"||!validVersion(data.updated_at)||
       (data.next_follow_up_at!==null&&!validVersion(data.next_follow_up_at)))throw Error("Unexpected update response");
    return {id:data.id,record_number:data.lead_number,action:data.action,replayed:data.replayed};
  }
  async function submitManagement(event){
    event.preventDefault();const d=managementDraft,row=currentManagedRecord();
    if(!active||!d||!row||d.id!==row.id||d.kind!==currentRecord.kind||d.blocked||(!d.marker&&(d.stale||!recordEditable(d.kind,row)))||managing||managementFinalizing||creating||signingOut||!idle.check())return;
    if(busy){manageMessage("An access check is in progress. Please try again shortly.","pending");return;}
    let payload;
    try{payload=d.payload||readManageForm(d);}catch(e){manageMessage(e.message||"Review the "+d.kind+" update.");return;}
    const identity=currentUserId,employee=profile.employee_id,prior=!!d.marker,stamp=++epoch;
    let sent=false,timer;
    ++historyEpoch;$("history-refresh").disabled=false;managing=true;updateManageControls();manageMessage("Verifying access and saving the update…","pending");
    try{
      const deadline=new Promise((_,reject)=>{timer=window.setTimeout(()=>reject(Error("Update timed out")),verificationTimeout);});
      const result=await Promise.race([manageOnServer(stamp,identity,employee,d,payload,marker=>{
        sent=true;d.marker=marker;d.payload=payload;
      }),deadline]);ensure(stamp);
      managing=false;managementFinalizing=true;updateManageControls();
      await load();
      if(active&&currentUserId===identity&&profile?.employee_id===employee){
        const cleared=removeManageMarker(d.key,d.marker,d.kind);
        managementFinalizing=false;overviewList(d.kind,d.kind==="task"?tasks:leads);renderTable(d.kind);
        const latest=currentManagedRecord();
        const message=(result.replayed?"Previous update confirmed. ":
          result.action==="add_activity"?"Activity note saved. ":result.action==="add_progress_note"?"Progress note saved. ":d.kind==="task"?"Task update saved. ":"Lead update saved. ")+result.record_number+
          (cleared?"":" — Request marker could not be cleared. Contact management before another update.");
        if(latest?.id===d.id){beginManagement(latest);manageMessage(message,cleared?"success":"pending");await loadOwnHistory(0);}
        else {selectView(d.kind==="task"?"tasks":"leads");recordNotice(d.kind,message,cleared?"success":"pending");}
      }
    }catch(error){
      if(stamp!==epoch||error instanceof Cancelled)return;
      ++epoch;managing=false;managementFinalizing=false;
      if(error instanceof AuthorizationError){
        clearData(true);gate("Employee access not authorized","Your access could not be verified. If an update is pending, ask management before trying again.",false,false);
      }else if(error instanceof ManageRejected){
        if(error.code==="MISMATCH"||error.code==="MARKER"){
          manageMessage(error.code==="MISMATCH"?"The details do not match the original request. Re-enter the exact original choices and note. If unsure, contact management.":"The pending request changed in this tab. Close and reopen the record to verify the request.");
        }else{
          if(!prior&&d.marker&&removeManageMarker(d.key,d.marker,d.kind)){d.marker=null;d.payload=null;}
          if(error.code==="42501"){
            closeRecord();await load();
            if(active)recordNotice(d.kind,"This "+d.kind+" update is no longer permitted. Records refreshed; check the assignment or contact management.","pending");
          }else if(d.marker){
            // A previous attempt may already have succeeded; keep the marker.
            manageMessage("The saved request was rejected or could not be confirmed. Do not create a new update. Check the history or contact management.","pending");
          }else if(error.code==="40001"){
            d.stale=true;manageMessage("This "+d.kind+" has changed. Review the refreshed details and select Reset form before trying again.","pending");await load();
          }else{
            manageMessage(d.kind==="task"?"The database rejected this update. Review the task status and enter a new explanatory note.":"The database rejected the update. Review the status, future follow-up time and required note.");
          }
        }
      }else if(sent||prior){
        if(sent)d.payload=payload;
        manageMessage("Update not confirmed. It may have been saved. Retry this exact request; do not make a new activity. If you close this form, only retry metadata is retained in this tab.","pending");
      }else manageMessage("The update was not submitted. Access verification or secure retry storage could not be completed. Check your connection and try again.");
      updateManageControls();
      if(currentManagedRecord()&&recordDialog.open&&!busy)loadOwnHistory(historyPage,true);
    }finally{
      window.clearTimeout(timer);
      if(stamp===epoch&&managing){managing=false;updateManageControls();}
    }
  }
  function safeActivities(data){
    if(!Array.isArray(data)||data.length>historySize+1)throw Error("Invalid history");
    const ids=new Set();
    return data.map(row=>{
      if(!row||typeof row!=="object"||Array.isArray(row)||!uuidPattern.test(row.id)||ids.has(row.id)||
         !Object.hasOwn(activityLabels,row.activity_type)||typeof row.activity_title!=="string"||!validVersion(row.created_at)||
         (row.activity_notes!==null&&typeof row.activity_notes!=="string")||
         (row.old_status!==null&&!leadStatuses.includes(row.old_status))||
         (row.new_status!==null&&!leadStatuses.includes(row.new_status)))throw Error("Invalid activity");
      ids.add(row.id);
      return {id:row.id,activity_type:row.activity_type,activity_title:row.activity_title,
        activity_notes:row.activity_notes,old_status:row.old_status,new_status:row.new_status,created_at:row.created_at};
    });
  }
  function safeTaskActivities(data){
    if(!Array.isArray(data)||data.length>historySize+1)throw Error("Invalid task history");
    const ids=new Set();
    return data.map(row=>{
      if(!row||typeof row!=="object"||Array.isArray(row)||!uuidPattern.test(row.id)||ids.has(row.id)||
        !taskActions.includes(row.action)||!validVersion(row.created_at)||
        !taskStatuses.includes(row.old_status)||!taskStatuses.includes(row.new_status)||
        typeof row.event_note!=="string"||row.event_note.length>4200)throw Error("Invalid task activity");
      const change=row.action==="change_status",prefix=change?"TEST task status changed: ":"TEST employee task progress note: ";
      if(row.event_type!==(change?"task_status_changed":"task_updated")||!row.event_note.startsWith(prefix)||
        (change?!(taskTransitions[row.old_status]||[]).includes(row.new_status):row.new_status!==row.old_status)||
        !row.event_note.slice(prefix.length).trim())throw Error("Invalid task activity");
      ids.add(row.id);
      return {id:row.id,activity_title:change?"Task status changed":"Progress note",activity_type:change?"task_status":"progress_note",
        activity_notes:row.event_note.slice(prefix.length),old_status:change?row.old_status:null,new_status:change?row.new_status:null,created_at:row.created_at};
    });
  }
  function renderHistory(rows){
    const list=$("history-list");list.replaceChildren();
    rows.forEach(row=>{
      const item=elem("article","history-item");
      item.append(elem("h4","",row.activity_title),elem("p","history-meta",(activityLabels[row.activity_type]||({task_status:"Status change",progress_note:"Progress note"})[row.activity_type])+" · "+date(row.created_at,true)));
      if(row.old_status&&row.new_status)item.append(elem("p","history-transition",titleCase(row.old_status)+" → "+titleCase(row.new_status)));
      if(row.activity_notes)item.append(elem("p","history-note",row.activity_notes));
      list.append(item);
    });
  }
  async function loadOwnHistory(page=0,silent=false){
    const row=currentManagedRecord();
    if(!row||!recordDialog.open||!uuidPattern.test(row.id)||managing||managementFinalizing||signingOut)return;
    page=Math.min(10000,Math.max(0,page));
    const serial=++historyEpoch,stamp=epoch,identity=currentUserId,id=row.id,kind=currentRecord.kind;
    const valid=()=>serial===historyEpoch&&stamp===epoch&&active&&identity===currentUserId&&currentRecord?.kind===kind&&currentManagedRecord()?.id===id&&recordDialog.open;
    $("history-refresh").disabled=true;$("history-prev").disabled=true;$("history-next").disabled=true;
    if(!silent){$("history-list").replaceChildren();set("history-message","Loading activity…");$("history-paging").hidden=true;historyRows=[];}
    let timer;
    try{
      const deadline=new Promise((_,reject)=>{timer=window.setTimeout(()=>reject(Error("History unavailable")),verificationTimeout);});
      const r=await Promise.race([client.rpc(kind==="task"?"piws_staff_list_my_task_activities":"piws_staff_list_my_lead_activities",{[kind==="task"?"p_task_id":"p_lead_id"]:id,p_limit:historySize+1,p_offset:page*historySize}),deadline]);
      if(!valid())return;
      if(r.error){
        if(["42501","PGRST301","PGRST303"].includes(String(r.error.code))){
          closeRecord();await load();if(active)recordNotice(kind,"This "+kind+" or its activities are no longer available.","pending");return;
        }
        throw Error("History unavailable");
      }
      const records=(kind==="task"?safeTaskActivities:safeActivities)(r.data),visible=records.slice(0,historySize);
      if(!silent||!same(historyRows,visible)||historyPage!==page)renderHistory(visible);
      historyRows=visible;historyPage=page;historyHasMore=records.length>historySize;
      set("history-message",visible.length?"":page?"No more activities on this page.":"No activity recorded by your account yet.");
      $("history-paging").hidden=!page&&!historyHasMore;
      set("history-page-info",visible.length?"Showing "+(page*historySize+1)+"–"+(page*historySize+visible.length):"");
      $("history-prev").disabled=page===0;$("history-next").disabled=!historyHasMore;
    }catch(_){
      if(valid()){
        historyRows=[];$("history-list").replaceChildren();set("history-message","Activity history could not be loaded. Use Refresh activity to retry.");
        $("history-paging").hidden=true;
      }
    }finally{
      window.clearTimeout(timer);
      if(valid())$("history-refresh").disabled=false;
    }
  }

  async function signout(reason="manual") {
    if(signingOut||!client) return;
    signingOut=true;busy=false;++epoch;idle?.stop(false);clearData(true);gate("Signing out",reason==="idle"?"Your employee session expired due to inactivity.":"Clearing this employee session.",true,false);
    $("signout").disabled=true;
    const clean=await window.PIWSIdleSession.signOut(client,storage,storageKey);
    hasSession=false;busy=false;signingOut=!clean;$("signout").disabled=false;
    if(clean) location.replace(reason==="idle"?"index.html?reason=idle":"index.html");
    else gate("Sign-out not confirmed","Sign-out could not be fully confirmed. Close this tab before leaving the device unattended.",false,false);
  }
  async function init() {
    try {
      const c=config();
      if(!window.supabase?.createClient) throw Error("SDK unavailable");
      storage=window.sessionStorage; const probe=storageKey+"-probe";
      storage.setItem(probe,"1");storage.removeItem(probe);
      client=window.supabase.createClient(c.url,c.key,{auth:{storage,storageKey,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
      idle=window.PIWSIdleSession.create({storage,onExpire:signout});
      client.auth.onAuthStateChange(event=>{
        if(event==="SIGNED_OUT") {
          ++epoch;busy=false;hasSession=false;idle.stop(true);clearData(true);
          $("refresh").disabled=false;set("refresh","Refresh records");
          if(!signingOut) gate("Signed out","Sign in to your employee account to continue.",false,false);
        }
      });
      await load();
    } catch(_) { clearData(true);gate("Connection unavailable","Check your connection and the PIWS browser configuration, then reload.",false,false); }
  }
  nav.forEach(b=>b.addEventListener("click",()=>selectView(b.dataset.view)));
  document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>selectView(b.dataset.go)));
  for(const kind of ["lead","task"]) {
    $(kind+"-search").addEventListener("input",()=>{currentPage[kind]=0;renderTable(kind);});
    $(kind+"-status").addEventListener("change",()=>{currentPage[kind]=0;renderTable(kind);});
    $(kind+"-prev").addEventListener("click",()=>{currentPage[kind]=Math.max(0,currentPage[kind]-1);renderTable(kind);});
    $(kind+"-next").addEventListener("click",()=>{currentPage[kind]++;renderTable(kind);});
  }
  $("create-lead").addEventListener("click",openCreate);
  $("create-form").addEventListener("submit",submitLead);
  $("close-create").addEventListener("click",closeCreate);
  $("cancel-create").addEventListener("click",closeCreate);
  createDialog.addEventListener("cancel",event=>{event.preventDefault();closeCreate();});
  createDialog.addEventListener("close",()=>{if(!createDialog.open&&draft) {eraseCreateForm(false);updateCreateButton();}});
  $("manage-action").addEventListener("change",()=>{editManagement();updateManageFields(true,true);});
  $("manage-target").addEventListener("change",()=>{editManagement();updateManageFields(false,false);});
  $("manage-follow-mode").addEventListener("change",()=>{editManagement();updateManageFields(false,false);});
  $("manage-activity").addEventListener("change",editManagement);
  $("manage-date").addEventListener("input",editManagement);
  $("manage-note").addEventListener("input",editManagement);
  $("manage-reset").addEventListener("click",resetManagementForm);
  $("manage-form").addEventListener("submit",submitManagement);
  $("jump-manage").addEventListener("click",()=>$("record-management").scrollIntoView({block:"start"}));
  $("jump-history").addEventListener("click",()=>$("record-history").scrollIntoView({block:"start"}));
  $("history-refresh").addEventListener("click",()=>loadOwnHistory(historyPage));
  $("history-prev").addEventListener("click",()=>loadOwnHistory(Math.max(0,historyPage-1)));
  $("history-next").addEventListener("click",()=>{if(historyHasMore)loadOwnHistory(historyPage+1);});
  $("close-record").addEventListener("click",requestCloseRecord);
  recordDialog.addEventListener("cancel",event=>{event.preventDefault();requestCloseRecord();});
  recordDialog.addEventListener("close",()=>{if(!recordDialog.open){currentRecord=null;eraseManagement();$("record-details").replaceChildren();set("record-reference","");set("record-title","");}});
  $("refresh").addEventListener("click",()=>load(true));
  $("retry").addEventListener("click",()=>load());
  $("signout").addEventListener("click",()=>signout());
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&idle?.check()&&active)load();});
  window.addEventListener("pagehide",()=>{++epoch;busy=false;clearData(true);$("refresh").disabled=false;set("refresh","Refresh records");gate("Checking employee access","Authorizing your session.",true);});
  window.addEventListener("pageshow",event=>{if(event.persisted&&!signingOut&&idle?.check()) load();});
  window.setInterval(()=>{if(document.visibilityState==="visible"&&idle?.check()&&active)load();},verificationInterval);
  init();
})();
