(() => {
  "use strict";
  function formatService(value) {
    const labels = {
        landing_page: "Landing Page",
        business_website: "Business Website",
        corporate_website: "Corporate Website",
        restaurant_hospitality: "Restaurant / Hospitality",
        church_ministry: "Church / Ministry",
        real_estate: "Real Estate",
        fashion_product_showcase: "Fashion / Product Showcase",
        ecommerce: "E-Commerce",
        website_redesign: "Website Redesign",
        custom_web_system: "Custom Web System",
        portfolio_personal_brand: "Portfolio / Personal Brand",
        other: "Other"
    };

    return Object.hasOwn(labels, value)
        ? labels[value]
        : titleCase(value);
}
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
  const createServices=["landing_page","business_website","corporate_website","restaurant_hospitality","church_ministry","real_estate","fashion_product_showcase","ecommerce","website_redesign","custom_web_system","portfolio_personal_brand","other"];
  const createSources=["referral","whatsapp","phone_call","direct_outreach","social_media","event_networking","returning_contact","other"];
  const leadStatuses=["new","assigned","contacted","follow_up","qualified","not_ready","lost","spam_invalid"];
  const dateFormatter = new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"short",year:"numeric",timeZone});
  const dateTimeFormatter = new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",hour12:true,timeZone});
  const statuses = {new:"New",assigned:"Assigned",contacted:"Contacted",follow_up:"Follow Up",qualified:"Qualified",not_ready:"Not Ready",lost:"Lost",spam_invalid:"Spam / Invalid",todo:"To Do",in_progress:"In Progress",blocked:"Blocked",completed:"Completed",cancelled:"Cancelled",ready_for_delivery:"Ready for Delivery",in_review:"In Review",on_hold:"On Hold",planning:"Planning",active:"Active",low:"Low",normal:"Normal",high:"High",urgent:"Urgent"};
  let client, storage, busy = false, signingOut = false, epoch = 0, active = false, hasSession = false;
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
    currentRecord=null;
    if(recordDialog.open) recordDialog.close();
    $("record-details").replaceChildren();
    set("record-reference",""); set("record-title","");
  }
  function clearData(resetFilters=false) {
    active=false; profile=null; leads=[]; tasks=[]; limited=false; currentUserId=null;
    closeRecord();creating=false;eraseCreateForm();leadNotice("");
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
    if(!active || signingOut) return;
    const row=(kind==="lead"?leads:tasks).find(r=>r.id===id);
    if(!row) return;
    currentRecord={kind,id};
    renderRecord(kind,row);
    if(!recordDialog.open && typeof recordDialog.showModal==="function") recordDialog.showModal();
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
    const b=elem("button","secondary","View");
    b.type="button";
    b.setAttribute("aria-label","View "+txt(kind==="lead"?row.lead_number:row.task_number));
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
      else if(!same(prior,latest)) renderRecord(kind,latest);
    }
    set("last-refresh","Refreshed "+date(new Date().toISOString(),true));
    if(!previous) selectView(currentView);
    $("gate").hidden=true; $("workspace").hidden=false; $("signout").hidden=false;updateCreateButton();
  }
  async function fetchSnapshot(stamp,previous) {
    const session=await client.auth.getSession(); ensure(stamp);
    if(session.error) throw Error("Session unavailable");
    if(!session.data?.session) {hasSession=false;throw new AuthorizationError();}
    hasSession=true;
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
    if(busy||creating||signingOut||!client) return;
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
  function leadNotice(text,kind="success") {
    const el=$("create-result");set("create-result",text);
    el.dataset.kind=kind;el.hidden=!text;
  }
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
    if(!active||signingOut||creating||createDialog.open) return;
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

  async function signout() {
    if(signingOut||!client) return;
    signingOut=true;busy=false;++epoch;clearData(true);gate("Signing out","Clearing this employee session.",true,false);
    $("signout").disabled=true;
    let clean=true;
    try{const r=await client.auth.signOut({scope:"local"});if(r.error)clean=false;}catch(_){clean=false;}
    try{storage.removeItem(storageKey);}catch(_){clean=false;}
    hasSession=false;busy=false;signingOut=false;$("signout").disabled=false;
    if(clean) location.replace("index.html");
    else gate("Sign-out not confirmed","Sign-out could not be fully confirmed. Close this tab before leaving the device unattended.",false,false);
  }
  async function init() {
    try {
      const c=config();
      if(!window.supabase?.createClient) throw Error("SDK unavailable");
      storage=window.sessionStorage; const probe=storageKey+"-probe";
      storage.setItem(probe,"1");storage.removeItem(probe);
      client=window.supabase.createClient(c.url,c.key,{auth:{storage,storageKey,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
      client.auth.onAuthStateChange(event=>{
        if(event==="SIGNED_OUT") {
          ++epoch;busy=false;hasSession=false;clearData(true);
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
  $("close-record").addEventListener("click",closeRecord);
  recordDialog.addEventListener("close",()=>{if(!recordDialog.open){currentRecord=null;$("record-details").replaceChildren();set("record-reference","");set("record-title","");}});
  $("refresh").addEventListener("click",()=>load(true));
  $("retry").addEventListener("click",()=>load());
  $("signout").addEventListener("click",signout);
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&active)load();});
  window.addEventListener("pagehide",()=>{++epoch;busy=false;clearData(true);$("refresh").disabled=false;set("refresh","Refresh records");gate("Checking employee access","Authorizing your session.",true);});
  window.addEventListener("pageshow",event=>{if(event.persisted&&!signingOut) load();});
  window.setInterval(()=>{if(document.visibilityState==="visible"&&active)load();},verificationInterval);
  init();
})();
