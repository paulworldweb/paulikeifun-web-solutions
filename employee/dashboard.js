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
  const recordDialog = $("record-dialog");
  const dateFormatter = new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"short",year:"numeric",timeZone});
  const dateTimeFormatter = new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",hour12:true,timeZone});
  const statuses = {new:"New",assigned:"Assigned",contacted:"Contacted",follow_up:"Follow Up",qualified:"Qualified",not_ready:"Not Ready",lost:"Lost",spam_invalid:"Spam / Invalid",todo:"To Do",in_progress:"In Progress",blocked:"Blocked",completed:"Completed",cancelled:"Cancelled",ready_for_delivery:"Ready for Delivery",in_review:"In Review",on_hold:"On Hold",planning:"Planning",active:"Active",low:"Low",normal:"Normal",high:"High",urgent:"Urgent"};
  let client, storage, busy = false, signingOut = false, epoch = 0, active = false, hasSession = false;
  let profile = null, leads = [], tasks = [], limited = false;
  let currentView = "overview", currentPage = {lead:0,task:0};
  let currentUserId = null, currentRecord = null;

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
    closeRecord();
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
      fields=[["Contact name",row.contact_name],["Business / organization",row.business_name],["Email",row.email],["Phone",row.phone],["WhatsApp",row.whatsapp],["Preferred contact",titleCase(row.preferred_contact_method)],["Location",[row.city,row.state,row.country].filter(Boolean).join(", ")],["Service interest",row.service_interest],["Status",titleCase(row.status)],["Priority",titleCase(row.priority)],["Next follow-up",date(row.next_follow_up_at,true)],["Budget range",row.budget_range],["Lead source",titleCase(row.lead_source)],["Assigned at",date(row.assigned_at,true)],["Project summary",row.project_summary,true]];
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
    $("gate").hidden=true; $("workspace").hidden=false; $("signout").hidden=false;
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
    if(busy||signingOut||!client) return;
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
