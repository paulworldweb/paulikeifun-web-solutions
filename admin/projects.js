/* PIWS Step 12E.4.2 — TEST-only project management and verified employee actor labels.
   Existing Step 11A database is authoritative; no payment/contract/employee writes. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const app=$("projects-app"),gate=$("auth-gate"),createDialog=$("create-dialog"),detailDialog=$("detail-dialog");
  const PAGE_SIZE=25,HISTORY_PAGE=20,IDLE_TIMEOUT=30*60*1000;
  const statuses={planning:"Planning",in_progress:"In Progress",on_hold:"On Hold",in_review:"In Review",ready_for_delivery:"Ready for Delivery",completed:"Completed",cancelled:"Cancelled",overdue:"Overdue",todo:"To Do",blocked:"Blocked"};
  const priorities={low:"Low",normal:"Normal",high:"High",urgent:"Urgent"};
  const eventLabels={project_created:"Project created",project_updated:"Project details updated",project_status_changed:"Project status changed",milestone_created:"Milestone created",milestone_updated:"Milestone updated",milestone_status_changed:"Milestone status changed",task_created:"Task created",task_updated:"Task updated",task_status_changed:"Task status changed"};
  const projectCols="id,project_number,contract_id,source_contract_number,title,is_test,lead_employee_id,priority,planned_start_date,due_date,private_notes,status,status_note,kickoff_required_amount,kickoff_verified_amount,started_at,delivery_required_amount,delivery_verified_amount,completed_at,cancelled_at,created_at,updated_at";
  const progressCols="project_id,project_number,contract_id,source_contract_number,is_test,status,due_date,task_count,completed_task_count,open_task_count,overdue_task_count,milestone_count,completed_milestone_count,task_progress_percent,is_overdue,contract_total,verified_amount,remaining_contract_balance,kickoff_required_amount,kickoff_verified_amount,delivery_required_amount,delivery_verified_amount,kickoff_payment_condition_met,delivery_payment_condition_met";
  const contractCols="id,contract_number,title,client_legal_name,scope_summary,deliverables,project_timeline,payment_terms,total,currency,is_test,status,signed_at,signed_recorded_by";
  const billingCols="contract_id,contract_number,is_test,currency,contract_total,verified_amount,remaining_contract_balance";
  const employeeCols="id,employee_number,full_name,job_title,employment_status";
  const historyCols="id,project_id,milestone_id,task_id,event_type,event_note,old_status,new_status,old_assignee_id,new_assignee_id,changed_fields,created_by,created_at";
  const integerFormat=new Intl.NumberFormat("en-NG",{maximumFractionDigits:0});
  const dateFormat=new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"UTC"});
  const dateTimeFormat=new Intl.DateTimeFormat("en-NG",{timeZone:"Africa/Lagos",year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",hour12:true});
  const createFields=["signed-contract","create-lead","create-priority","create-start","create-due","create-notes"];
  const editFields=["edit-lead","edit-priority","edit-start","edit-due","edit-notes"];
  let client,user,administratorName,authorized=false,idleTimer,lastActivity=0;
  let projects=[],progress=new Map(),contracts=new Map(),employees=new Map(),billing=new Map(),page=0,loaded=false,listFailed=false,listPromise=null;
  let eligible=[],createToken=0,createBusy=false,createLoading=false,createUncertain=false;
  let active=null,baseline="",detailToken=0,detailBusy=false,detailLoading=false,detailUncertain=false;
  let historyRows=[],historyMore=false,historyBusy=false;

  function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=String(text);if(cls)n.className=cls;return n;}
  function present(v){return v==null||String(v).trim()===""?"—":String(v);}
  function words(v){return statuses[v]||priorities[v]||present(v);}
  function cents(v){const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(v??"").trim());if(!m)throw Error("Invalid billing amount.");return BigInt(m[1])*100n+BigInt((m[2]||"").padEnd(2,"0"));}
  function money(v){try{const n=cents(v);return "₦"+integerFormat.format(n/100n)+"."+String(n%100n).padStart(2,"0");}catch(_){return "—";}}
  function date(v){if(!v)return "—";const d=new Date(/^\d{4}-\d{2}-\d{2}$/.test(v)?v+"T00:00:00Z":v);if(Number.isNaN(d.getTime()))return "—";return /^\d{4}-\d{2}-\d{2}$/.test(v)?dateFormat.format(d):dateTimeFormat.format(d)+" WAT";}
  function todayWAT(){const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());return ["year","month","day"].map(k=>parts.find(p=>p.type===k).value).join("-");}
  function validDate(v){if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith("0000-"))return false;const d=new Date(v+"T00:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;}
  function message(id,t="",kind="info"){const n=$(id);n.textContent=t;n.className=t?"admin-message show "+kind:"admin-message";if(t&&id==="detail-message"&&detailDialog.open)detailDialog.scrollTop=0;}
  const errorText=e=>e?.message||"An unexpected error occurred.";
  function dataOrThrow(r){if(r.error)throw r.error;return r.data;}
  function facts(n,pairs){n.replaceChildren();for(const [k,v] of pairs){const c=el("div");c.append(el("dt",k),el("dd",present(v)));n.append(c);}}
  function cell(label,content){const td=el("td");td.dataset.label=label;td.append(typeof content==="string"?el("span",content):content);return td;}
  function button(label,handler){const b=el("button",label,"admin-secondary-button");b.type="button";b.addEventListener("click",handler);return b;}
  function badge(s,prefix=""){const b=el("span",prefix+words(s),"quote-status");b.dataset.status=s;return b;}
  function statusGroup(p,t){const n=el("div",null,"project-status-group");n.append(badge(p.status),badge(p.priority,"Priority: "));if(t.is_overdue)n.append(badge("overdue"));return n;}
  function clientName(c){return c?.client_legal_name||"TEST CLIENT (fictional)";}
  function employeeName(id,map=employees){if(!id)return "Unassigned";const e=map.get(id);return e?[e.full_name,e.employee_number,e.employment_status==="active"?null:"("+words(e.employment_status)+")"].filter(Boolean).join(" · "):"Existing employee (not visible)";}
  function activeEmployee(id,map=employees){return !id||map.get(id)?.employment_status==="active";}
  function fillEmployees(select,map,current=""){
    select.replaceChildren(new Option("Unassigned",""));
    const rows=[...map.values()].filter(e=>e.employment_status==="active");
    rows.sort((a,b)=>String(a.full_name).localeCompare(String(b.full_name))||String(a.id).localeCompare(String(b.id)));
    for(const e of rows)select.add(new Option([e.full_name,e.employee_number,e.job_title].filter(Boolean).join(" · "),e.id));
    if(current&&!rows.some(e=>e.id===current))select.add(new Option(employeeName(current,map)+" — existing assignment",current));
    select.value=current||"";
  }
  function numericCount(v){const n=Number(v);if(v==null||!Number.isSafeInteger(n)||n<0)throw Error("Invalid project counts.");return n;}
  function progressNode(t){const n=el("div",null,"project-progress"),pct=numericCount(t.task_progress_percent),done=numericCount(t.completed_task_count),count=numericCount(t.task_count);
    const bar=el("progress");bar.max=100;bar.value=pct;bar.setAttribute("aria-label","Completed task percentage");n.append(el("strong",pct+"%"),bar,el("span",done+" of "+count+" tasks complete"));return n;}
  function signed(c){return c?.is_test===true&&c.status==="signed"&&c.currency==="NGN"&&!!c.signed_at&&!!c.signed_recorded_by&&!!c.contract_number;}
  function reconcileBilling(b,c){if(!b||!signed(c)||b.contract_id!==c.id||cents(b.contract_total)!==cents(c.total)||cents(b.verified_amount)+cents(b.remaining_contract_balance)!==cents(b.contract_total))throw Error("Contract billing could not be reconciled. Refresh and try again.");}
  function reconcileProject(p,t,c){
    if(!p||p.is_test!==true||!t||t.is_test!==true||t.project_id!==p.id||t.project_number!==p.project_number||t.contract_id!==p.contract_id||t.status!==p.status||t.source_contract_number!==p.source_contract_number||t.due_date!==p.due_date||!Object.hasOwn(statuses,p.status)||!Object.hasOwn(priorities,p.priority)||c?.contract_number!==p.source_contract_number||c?.title!==p.title)throw Error("Project and progress records could not be reconciled. Refresh and try again.");
    reconcileBilling(t,c);
    const count=numericCount(t.task_count),done=numericCount(t.completed_task_count),open=numericCount(t.open_task_count),overdue=numericCount(t.overdue_task_count),milestones=numericCount(t.milestone_count),finished=numericCount(t.completed_milestone_count),pct=numericCount(t.task_progress_percent);
    if(done+open!==count||overdue>open||finished>milestones||pct!==(count?Math.round(100*done/count):0))throw Error("Project task counts could not be reconciled.");
  }
  async function allRows(factory){const out=[];for(let p=0;p<100;p++){const rows=dataOrThrow(await factory().range(p*200,p*200+199))||[];out.push(...rows);if(rows.length<200)return out;}throw Error("Too many records to load safely. Server-side pagination is needed.");}
  const mapBy=(rows,key)=>new Map(rows.map(x=>[x[key],x]));


  // Step 11C — work item operations. The installed Step 11A triggers and RLS
  // remain the authority; the UI mirrors their transition/association rules.
  const workStatuses=["todo","in_progress","blocked","completed","cancelled"];
  const openWorkStatuses=["todo","in_progress","blocked"];
  const workMoves={todo:["in_progress","cancelled"],in_progress:["blocked","completed","cancelled"],blocked:["in_progress","cancelled"],completed:["in_progress"],cancelled:[]};
  const milestoneCols="id,milestone_number,project_id,is_test,title,description,due_date,status,status_note,private_notes,completed_at,cancelled_at,created_at,updated_at";
  const taskCols=milestoneCols.replace("milestone_number","task_number,milestone_id,assigned_employee_id,priority");
  const workDetailFields=["work-title","work-description","work-due","work-priority","work-milestone","work-assignee","work-notes"];
  const workStatusFields=["work-status","work-status-note"];
  let workEditor=null,workButtons=[];
  const workTable=k=>k==="milestone"?"project_milestones":"project_tasks";
  const workNumber=(k,r)=>r[k+"_number"];
  const workLabel=k=>k==="milestone"?"Milestone":"Task";
  function workList(k){return k==="milestone"?active.milestones:active.tasks;}
  function findMilestone(id){return active?.milestones.find(m=>m.id===id);}
  function canWork(){return authorized&&editable()&&!detailBusy&&!detailLoading&&!historyBusy&&!workflowEditor;}
  function linkedOpen(item){return !item?.milestone_id||openWorkStatuses.includes(findMilestone(item.milestone_id)?.status);}
  function canEditItem(k,item){return openWorkStatuses.includes(item.status)&&(k==="milestone"||linkedOpen(item));}
  function allowedMoves(k,item){
    if(!active||!editable()||!workStatuses.includes(item.status)||(k==="task"&&!linkedOpen(item)))return [];
    return workMoves[item.status].filter(next=>{
      if(active.project.status==="planning"&&next!=="cancelled")return false;
      if(k==="milestone"){
        const tasks=active.tasks.filter(t=>t.milestone_id===item.id);
        if(next==="completed"&&tasks.some(t=>!["completed","cancelled"].includes(t.status)))return false;
        if(next==="cancelled"&&tasks.some(t=>t.status!=="cancelled"))return false;
      }
      return true;
    });
  }
  function reconcileWork(p,t,ms,ts){
    const all=[...ms,...ts],valid=r=>r.id&&r.is_test===true&&r.project_id===p.id&&workStatuses.includes(r.status)&&typeof r.title==="string"&&r.title.trim()&&validDate(r.due_date)&&r.updated_at;
    if(new Set(all.map(r=>r.id)).size!==all.length||all.some(r=>!valid(r))||ms.some(m=>!m.milestone_number)||ts.some(r=>!r.task_number||!Object.hasOwn(priorities,r.priority)||(r.milestone_id&&!ms.some(m=>m.id===r.milestone_id))))throw Error("Work item records could not be reconciled. Reopen the project.");
    const counts=[ts.filter(r=>r.status!=="cancelled").length,ts.filter(r=>r.status==="completed").length,ms.filter(r=>r.status!=="cancelled").length,ms.filter(r=>r.status==="completed").length];
    if(counts.some((n,i)=>n!==numericCount([t.task_count,t.completed_task_count,t.milestone_count,t.completed_milestone_count][i])))throw Error("Work item and progress counts changed during loading. Reopen the project.");
  }
  function resetWorkEditor(){
    workEditor=null;$("work-form").hidden=true;
    for(const id of [...workDetailFields,...workStatusFields])$(id).value="";
    for(const id of ["work-assignee","work-milestone","work-status"])$(id).replaceChildren();
    for(const id of ["work-heading","work-context"])$(id).textContent="";
    $("work-details-fields").hidden=true;$("work-status-fields").hidden=true;
  }
  function clearWork(){
    resetWorkEditor();workButtons=[];
    for(const id of ["milestone-list","task-list","work-help"])$(id).textContent="";
    message("work-message");$("add-milestone").disabled=true;$("add-task").disabled=true;
  }
  function itemName(k,item){return workNumber(k,item)+" · "+item.title;}
  function workAction(label,fn,allowed=true){
    const b=button(label,fn);workButtons.push({b,allowed});return b;
  }
  function workCard(k,item){
    const card=el("article",null,"project-work-card"),head=el("div",null,"project-work-card-head"),ref=el("div",null,"project-work-ref");
    ref.append(el("span",workNumber(k,item),"quote-number"),el("h5",item.title));head.append(ref,badge(item.status));card.append(head);
    if(item.description)card.append(el("p",item.description));
    const details=el("dl",null,"quotes-summary");
    const pairs=[["Due date (WAT)",date(item.due_date)]];
    if(k==="task"){pairs.push(["Milestone",item.milestone_id?itemName("milestone",findMilestone(item.milestone_id)):"No milestone"],["Assigned employee",employeeName(item.assigned_employee_id,active.employees)],["Priority",words(item.priority)]);}
    else{
      const linked=active.tasks.filter(t=>t.milestone_id===item.id&&t.status!=="cancelled");
      pairs.push(["Linked tasks completed",linked.filter(t=>t.status==="completed").length+" of "+linked.length]);
    }
    if(item.private_notes)pairs.push(["Private PIWS notes",item.private_notes]);
    if(item.status_note)pairs.push(["Last status note",item.status_note]);
    if(item.completed_at)pairs.push(["Completed",date(item.completed_at)]);
    if(item.cancelled_at)pairs.push(["Cancelled",date(item.cancelled_at)]);
    facts(details,pairs);card.append(details);
    if(editable()){
      const actions=el("div",null,"quotes-actions");
      if(canEditItem(k,item))actions.append(workAction("Edit",()=>beginWork(k,"edit",item.id)));
      const moves=allowedMoves(k,item);
      if(moves.length)actions.append(workAction("Change Status",()=>beginWork(k,"status",item.id)));
      if(actions.children.length)card.append(actions);
      if(k==="task"&&!linkedOpen(item))card.append(el("p","Tasks under completed or cancelled milestones are locked. Reopen the completed milestone first.","quotes-help"));
      if(k==="milestone"&&item.status!=="cancelled"&&active.tasks.some(t=>t.milestone_id===item.id&&!["completed","cancelled"].includes(t.status)))card.append(el("p","Finish or cancel linked tasks before completing this milestone.","quotes-help"));
    }
    return card;
  }
  function renderWork(){
    workButtons=[];const editableNow=editable();
    $("work-help").textContent=!editableNow?"Read-only in this project state.":active.project.status==="planning"?"Create and edit To Do items. Work progress is locked until the project is started using Project workflow. You may cancel unused planning items.":"Create, edit, assign and record progress for this project.";
    for(const k of ["milestone","task"]){
      const list=$(k+"-list");list.replaceChildren();
      const rows=workList(k);
      if(!rows.length)list.append(el("p",k==="milestone"?"No milestones yet. Add the first major project stage.":"No tasks yet. Add a specific piece of work.","quote-empty"));
      for(const item of rows)list.append(workCard(k,item));
    }
    $("add-milestone").hidden=!editableNow;$("add-task").hidden=!editableNow;
    updateWork();
  }
  function workFormState(){return JSON.stringify([...workDetailFields,...workStatusFields].map(id=>$(id).value));}
  function beginWork(k,mode,id=null){
    if(!canWork()||workEditor)return;
    if(formState()!==baseline){message("work-message","Save or discard your planning details before editing work items.","error");return;}
    const item=id?workList(k).find(r=>r.id===id):null;
    if(mode!=="create"&&!item)return;
    if(mode==="edit"&&!canEditItem(k,item)||mode==="status"&&!allowedMoves(k,item).length)return;
    resetWorkEditor();message("work-message");workEditor={k,mode,item,baseline:""};
    $("work-form").hidden=false;$("work-heading").textContent=(mode==="create"?"Add ":mode==="edit"?"Edit ":"Change status — ")+workLabel(k);
    $("work-context").textContent=item?itemName(k,item)+" · "+words(item.status):active.project.project_number+" · "+active.project.title;
    const status=mode==="status",task=k==="task";
    $("work-details-fields").hidden=status;$("work-status-fields").hidden=!status;
    $("work-task-fields").hidden=status||!task;$("work-task-priority").hidden=status||!task;
    if(status){
      $("work-status").replaceChildren(new Option("Choose new status",""));
      for(const next of allowedMoves(k,item))$("work-status").add(new Option(words(next),next));
      $("work-status").value="";
      $("work-status-note").value="";
    }else{
      $("work-title").value=item?.title||"";$("work-description").value=item?.description||"";$("work-due").value=item?.due_date||active.project.due_date;$("work-notes").value=item?.private_notes||"";
      if(task){
        $("work-priority").value=item?.priority||"normal";
        $("work-milestone").replaceChildren(new Option("No milestone",""));
        for(const m of active.milestones.filter(x=>openWorkStatuses.includes(x.status)))$("work-milestone").add(new Option(itemName("milestone",m),m.id));
        $("work-milestone").value=item?.milestone_id||"";
        fillEmployees($("work-assignee"),active.employees,item?.assigned_employee_id||"");
      }
    }
    $("work-submit").textContent=mode==="create"?"Add "+workLabel(k):mode==="edit"?"Save "+workLabel(k):"Save Status";
    workEditor.baseline=workFormState();updateEdit();
    $("work-form").scrollIntoView?.({block:"nearest"});
    $(status?"work-status":"work-title").focus();
  }
  function workPayload(){
    const {k,mode,item}=workEditor;
    if(mode==="status"){
      const next=$("work-status").value,note=$("work-status-note").value.trim();
      if(!allowedMoves(k,item).includes(next))throw Error("Choose an allowed status.");
      if(!note||note.length>1000||note===item.status_note)throw Error("Enter a new reason or progress note (1–1000 characters).");
      return {status:next,status_note:note};
    }
    const title=$("work-title").value.trim(),description=$("work-description").value.trim(),due=$("work-due").value,notes=$("work-notes").value.trim();
    if(!title||title.length>200)throw Error("Enter a title (1–200 characters).");
    if(!validDate(due))throw Error("Choose a valid due date.");
    if(description.length>5000||notes.length>5000)throw Error("Description and private notes may contain at most 5000 characters each.");
    const out={title,description:description||null,due_date:due,private_notes:notes||null};
    if(k==="task"){
      const milestone=$("work-milestone").value||null,employee=$("work-assignee").value||null,priority=$("work-priority").value;
      if(milestone&&!openWorkStatuses.includes(findMilestone(milestone)?.status))throw Error("Choose an open milestone in this project.");
      if(employee&&employee!==item?.assigned_employee_id&&!activeEmployee(employee,active.employees))throw Error("Choose an active employee or leave unassigned.");
      if(!Object.hasOwn(priorities,priority))throw Error("Choose a task priority.");
      Object.assign(out,{milestone_id:milestone,assigned_employee_id:employee,priority});
    }
    return mode==="create"?{project_id:active.project.id,...out}:Object.fromEntries(Object.entries(out).filter(([key,value])=>(item[key]??null)!==value));
  }
  function updateWork(){
    const can=canWork(),editing=!!workEditor,ready=can&&!editing&&formState()===baseline;
    $("add-milestone").disabled=!ready;$("add-task").disabled=!ready;
    for(const {b,allowed} of workButtons)b.disabled=!ready||!allowed;
    const status=workEditor?.mode==="status",task=workEditor?.k==="task";
    for(const id of workDetailFields)$(id).disabled=!can||!editing||status||(!task&&["work-priority","work-milestone","work-assignee"].includes(id));
    for(const id of workStatusFields)$(id).disabled=!can||!editing||!status;
    $("work-cancel").disabled=detailBusy;
    let valid=false;
    if(can&&editing){try{valid=Object.keys(workPayload()).length>0;}catch(_){}}
    $("work-submit").disabled=!valid;
  }
  function closeWork(){
    if(!workEditor||detailBusy)return;
    if(workFormState()!==workEditor.baseline&&!confirm("Discard unsaved work item changes?"))return;
    resetWorkEditor();message("work-message");updateEdit();
  }
  async function saveWork(e){
    e.preventDefault();if(!canWork()||!workEditor||formState()!==baseline)return;
    const {k,mode,item}=workEditor,p=active.project,token=detailToken;
    let payload;
    try{payload=workPayload();if(!Object.keys(payload).length)return;}catch(err){message("work-message",errorText(err),"error");return;}
    if(mode==="status"&&!confirm("Record "+words(payload.status)+" for "+itemName(k,item)+"? "+(payload.status==="cancelled"?"Cancellation is permanent.":"This is a simulated work status.")))return;
    detailBusy=true;updateEdit();message("work-message","Saving "+k+"…");
    try{
      let query=client.from(workTable(k));
      query=mode==="create"?query.insert(payload):query.update(payload).eq("id",item.id).eq("project_id",p.id).eq("is_test",true).eq("status",item.status).eq("updated_at",item.updated_at);
      const result=dataOrThrow(await query.select("id").maybeSingle());
      if(!result?.id)throw Error("No saved record returned. It may have changed or become unavailable.");
      const fresh=await fetchDetail(p.id);
      if(!authorized||token!==detailToken||!detailDialog.open)return;
      resetWorkEditor();renderDetail(fresh);
      message("work-message",workLabel(k)+(mode==="create"?" added.":mode==="status"?" status updated.":" details saved."),"success");
      $("work-message").scrollIntoView?.({block:"nearest"});
      await loadDashboard();
    }catch(err){
      if(authorized&&token===detailToken){
        detailUncertain=true;message("work-message","Save could not be confirmed: "+errorText(err)+" Close and reopen this project to check the latest records before retrying.","error");
        $("work-message").scrollIntoView?.({block:"nearest"});
      }
    }finally{detailBusy=false;if(authorized&&token===detailToken)updateEdit();}
  }

  // Step 11D: project-state decisions. Database triggers re-check payment
  // totals and child-work completion atomically; this editor never writes
  // payment, contract, work item, or workflow evidence/timestamp columns.
  const projectMoves={planning:["in_progress","cancelled"],in_progress:["on_hold","in_review","cancelled"],on_hold:["in_progress","cancelled"],in_review:["in_progress","ready_for_delivery","cancelled"],ready_for_delivery:["in_progress","completed","cancelled"],completed:[],cancelled:[]};
  let workflowEditor=null,workflowButtons=[];
  function readyWork(r){
    return Number(r.total.task_count)>0&&Number(r.total.completed_task_count)===Number(r.total.task_count)&&r.milestones.every(m=>["completed","cancelled"].includes(m.status));
  }
  function canTransition(r,next){
    return !!r&&!!projectMoves[r.project.status]?.includes(next)&&(!["in_review","ready_for_delivery","completed"].includes(next)||readyWork(r));
  }
  function workflowAllowed(){
    return authorized&&!!active&&!detailUncertain&&!detailBusy&&!detailLoading&&!historyBusy&&!workEditor&&formState()===baseline;
  }
  function moveLabel(old,next){
    if(next==="in_progress")return old==="planning"?"Start Project":old==="on_hold"?"Resume Project":"Return to In Progress";
    return {on_hold:"Place On Hold",in_review:"Submit for Review",ready_for_delivery:"Mark Ready for Delivery",completed:"Record Project Completion",cancelled:"Cancel Project"}[next];
  }
  function workflowAdvice(r,next){
    if(next==="in_progress"&&r.project.status==="planning")return ["Review required verified deposit and signed kickoff prerequisites before recording simulated project start. The recorded date is the current time; planned dates are unchanged.","I reviewed the signed terms and confirmed the required kickoff conditions in this training scenario."];
    if(next==="on_hold")return ["Pauses work-item edits while the project is on hold. Record what needs resolution.","I confirm the project should be paused in this training scenario."];
    if(next==="in_progress")return ["Return to working status. Existing work and recorded kickoff payment evidence remain unchanged.","I have reviewed the reason for returning to work in this training scenario."];
    if(next==="in_review")return ["All active tasks and milestones must be completed before formal management review. A completed task count alone does not prove approval.","I reviewed the completed work records and confirmed readiness for simulated management review."];
    if(next==="ready_for_delivery")return ["Record readiness after reviewing scope, quality and customer approval. This does not deliver anything; the remaining required payment must still be verified before completion.","I reviewed the agreed scope, quality and fictional customer approval; this project is ready for delivery, not delivered."];
    if(next==="completed")return ["Review cumulative payment owed before launch or transfer. Record this only after simulated delivery and verification of the required payment; completion locks the project and work items.","I confirmed the agreed payment requirement and simulated delivery/handover evidence. No actual delivery occurred."];
    return ["Cancellation is permanent. It does not cancel the signed contract, invoices or payments; resolve those separately through the relevant workflow.","I understand this permanently locks the project and does not change billing or the contract."];
  }
  function gateKey(r,next){return r.project.status==="planning"&&next==="in_progress"?"kickoff_required_amount":next==="completed"?"delivery_required_amount":null;}
  function decimalAmount(n){return String(n/100n)+"."+String(n%100n).padStart(2,"0");}
  function workflowAmount(r,next,raw){
    const key=gateKey(r,next);if(!key)return null;
    if(!/^\d+(?:\.\d{1,2})?$/.test(raw.trim())||raw.trim().length>24)throw Error("Enter a nonnegative NGN amount with at most two decimal places (no commas).");
    const n=cents(raw),total=cents(r.total.contract_total),verified=cents(r.total.verified_amount);
    if(n>total)throw Error("Requirement cannot exceed the signed contract total.");
    if(key==="delivery_required_amount"&&(r.project.kickoff_required_amount==null||n<cents(r.project.kickoff_required_amount)))throw Error("Cumulative delivery requirement cannot be below the recorded kickoff requirement.");
    if(verified<n)throw Error("Verified test payments are short by "+money(decimalAmount(n-verified))+". Record and verify the required payment in Invoices first.");
    return {key,value:decimalAmount(n),amount:n,verified};
  }
  function workflowState(){
    return JSON.stringify([$("workflow-amount").value,$("workflow-note").value,!!$("workflow-confirm").checked]);
  }
  function resetWorkflowEditor(){
    workflowEditor=null;$("workflow-form").hidden=true;$("workflow-payment").hidden=true;
    $("workflow-amount").value="";$("workflow-note").value="";$("workflow-confirm").checked=false;
    for(const id of ["workflow-heading","workflow-context","workflow-confirm-text","workflow-amount-feedback","workflow-payment-facts"])$(id).textContent="";
    $("workflow-amount-feedback").dataset.valid="";
    $("workflow-submit").disabled=true;
  }
  function clearWorkflow(){
    resetWorkflowEditor();workflowButtons=[];
    for(const id of ["workflow-actions","workflow-summary","workflow-help"])$(id).textContent="";
    message("workflow-message");
  }
  function renderWorkflow(){
    const r=active,p=r.project,t=r.total;
    workflowButtons=[];$("workflow-actions").replaceChildren();
    const readOnly=["completed","cancelled"].includes(p.status);
    const notes={
      planning:"The signed terms and kickoff prerequisites must be reviewed before recording a start. Work progress remains locked until kickoff.",
      in_progress:readyWork(r)?"All active work is resolved. Review records before submitting for management review.":"Complete at least one task and resolve all open tasks and milestones before submitting for review.",
      on_hold:"Project and work-item edits are paused. Resume when the issue has been addressed.",
      in_review:"Management reviews all completed work and approved deliverables. Return to In Progress if corrections are required.",
      ready_for_delivery:"Ready for delivery is not delivered. Verify the required cumulative payment and record simulated handover before completing.",
      completed:"Completed projects and work items are read-only.",
      cancelled:"Cancelled projects and work items are read-only. Contracts and billing remain separate."
    };
    $("workflow-help").textContent=notes[p.status]+(t.kickoff_payment_condition_met===false?" Warning: current verified payments have fallen below the recorded kickoff requirement; review billing.":"")+(t.delivery_payment_condition_met===false?" Warning: current verified payments have fallen below the recorded delivery requirement; review billing.":"");
    facts($("workflow-summary"),[["Work items complete",t.completed_task_count+" of "+t.task_count+" tasks"],["Milestones complete",t.completed_milestone_count+" of "+t.milestone_count],["Recorded kickoff (WAT)",date(p.started_at)],["Recorded completion (WAT)",date(p.completed_at)],...(p.cancelled_at?[["Recorded cancellation (WAT)",date(p.cancelled_at)]]:[])]);
    if(!readOnly){
      for(const next of projectMoves[p.status]||[]){
        const b=button(moveLabel(p.status,next),()=>beginWorkflow(next));
        b.className=next==="cancelled"?"admin-danger-button":next==="on_hold"||next==="in_progress"&&p.status!=="planning"?"admin-secondary-button":"admin-primary-button admin-inline-button";
        workflowButtons.push({b,next});$("workflow-actions").append(b);
      }
    }
    updateWorkflow();
  }
  function beginWorkflow(next){
    if(!workflowAllowed()||workflowEditor||!canTransition(active,next))return;
    resetWorkflowEditor();message("workflow-message");
    const p=active.project,[context,attestation]=workflowAdvice(active,next);
    workflowEditor={next,baseline:""};$("workflow-form").hidden=false;
    $("workflow-heading").textContent=moveLabel(p.status,next);
    $("workflow-context").textContent=context;
    $("workflow-confirm-text").textContent=attestation;
    const key=gateKey(active,next);
    $("workflow-payment").hidden=!key;
    if(key){
      $("workflow-amount-label").textContent=key==="kickoff_required_amount"?"Cumulative payment required before kickoff (NGN) *":"Cumulative payment required before completion (NGN) *";
      facts($("workflow-payment-facts"),[["Signed payment terms",active.contract.payment_terms],["Contract total",money(active.total.contract_total)],["Verified test payments",money(active.total.verified_amount)],["Remaining contract balance",money(active.total.remaining_contract_balance)],...(key==="delivery_required_amount"?[["Recorded kickoff requirement",money(p.kickoff_required_amount)]]:[])]);
    }
    $("workflow-submit").textContent=moveLabel(p.status,next);
    $("workflow-submit").className=next==="cancelled"?"admin-danger-button":"admin-primary-button admin-inline-button";
    workflowEditor.baseline=workflowState();updateEdit();
    $("workflow-form").scrollIntoView?.({block:"nearest"});$(key?"workflow-amount":"workflow-note").focus();
  }
  function workflowPayload(r){
    const next=workflowEditor.next,note=$("workflow-note").value.trim();
    if(!canTransition(r,next))throw Error("The requested transition is no longer allowed. Check all active tasks and milestones.");
    if(!note||note.length>1000||note===r.project.status_note)throw Error("Enter a new workflow note (1–1000 characters).");
    if(!$("workflow-confirm").checked)throw Error("Confirm the workflow conditions before saving.");
    const amount=workflowAmount(r,next,$("workflow-amount").value);
    return {status:next,status_note:note,...(amount?{[amount.key]:amount.value}:{})};
  }
  function updateWorkflow(){
    const ready=workflowAllowed(),editing=!!workflowEditor,can=ready&&editing;
    for(const {b,next} of workflowButtons)b.disabled=!ready||editing||!canTransition(active,next);
    $("workflow-note").disabled=!can;$("workflow-confirm").disabled=!can;$("workflow-amount").disabled=!can||!gateKey(active,workflowEditor?.next);
    $("workflow-close").disabled=detailBusy;
    let valid=false;
    if(can){
      const feedback=$("workflow-amount-feedback");
      if(gateKey(active,workflowEditor.next)){
        if(!$("workflow-amount").value.trim()){feedback.textContent="Enter the reviewed requirement. No percentage is assumed.";feedback.dataset.valid="";}
        else try{const amount=workflowAmount(active,workflowEditor.next,$("workflow-amount").value);feedback.textContent="Current verified total meets the entered requirement"+(amount.amount===0n?" (zero requires an intentional, documented decision).":".");feedback.dataset.valid="true";}
        catch(err){feedback.textContent=errorText(err);feedback.dataset.valid="false";}
      }
      try{workflowPayload(active);valid=true;}catch(_){}
    }
    $("workflow-submit").disabled=!valid;
  }
  function closeWorkflow(){
    if(!workflowEditor||detailBusy)return;
    if(workflowState()!==workflowEditor.baseline&&!confirm("Discard unsaved project workflow changes?"))return;
    resetWorkflowEditor();message("workflow-message");updateEdit();
  }
  async function saveWorkflow(e){
    e.preventDefault();if(!workflowAllowed()||!workflowEditor)return;
    const r=active,p=r.project,token=detailToken;let payload;
    try{payload=workflowPayload(r);}catch(err){message("workflow-message",errorText(err),"error");return;}
    if(!confirm("Record "+words(p.status)+" → "+words(payload.status)+" for "+p.project_number+"? "+(payload.status==="cancelled"?"Cancellation is permanent.":payload.status==="completed"?"Project completion is permanent.":"This changes only the simulated project status.")))return;
    detailBusy=true;updateEdit();message("workflow-message","Checking current project, work and billing records…");
    try{
      const fresh=await fetchDetail(p.id);
      if(!authorized||token!==detailToken||!detailDialog.open)return;
      if(fresh.project.updated_at!==p.updated_at||fresh.project.status!==p.status||fresh.contract.payment_terms!==r.contract.payment_terms||cents(fresh.total.contract_total)!==cents(r.total.contract_total)||cents(fresh.total.verified_amount)!==cents(r.total.verified_amount))throw Error("Project or payment records changed. Review the latest values before recording a decision.");
      payload=workflowPayload(fresh);
      const saved=dataOrThrow(await client.from("client_projects").update(payload).eq("id",p.id).eq("is_test",true).eq("status",p.status).eq("updated_at",p.updated_at).select("id").maybeSingle());
      if(!saved?.id)throw Error("The project changed or is no longer available.");
      const result=await fetchDetail(p.id);
      if(!authorized||token!==detailToken||!detailDialog.open)return;
      if(result.project.status!==payload.status)throw Error("Project status changed again. Reopen the project.");
      resetWorkflowEditor();renderDetail(result);
      message("workflow-message","Simulated project status updated to "+words(result.project.status)+".","success");
      $("workflow-message").scrollIntoView?.({block:"nearest"});await loadDashboard();
    }catch(err){
      if(authorized&&token===detailToken){detailUncertain=true;message("workflow-message","Workflow change could not be confirmed: "+errorText(err)+" Close and reopen the project before retrying.","error");$("workflow-message").scrollIntoView?.({block:"nearest"});}
    }finally{detailBusy=false;if(authorized&&token===detailToken)updateEdit();}
  }

  function clearDetail(){
    clearWork();clearWorkflow();
    active=null;baseline="";historyRows=[];historyMore=false;
    $("detail-content").hidden=true;$("more-activity").hidden=true;
    for(const id of ["detail-status","project-summary","contract-summary","billing-summary","detail-progress","progress-summary","activity-list","edit-lead"])$(id).replaceChildren();
    for(const id of ["edit-priority","edit-start","edit-due","edit-notes"])$(id).value="";
    for(const id of ["detail-ref","detail-heading","edit-help"])$(id).textContent="";
    message("detail-message");
  }
  function clearCreate(){eligible=[];$("selected-contract-summary").hidden=true;$("selected-contract-summary").replaceChildren();
    for(const id of ["signed-contract","create-lead"])$(id).replaceChildren();
    for(const id of ["create-priority","create-start","create-due","create-notes"])$(id).value="";
    message("create-message");}
  function hidePrivate(){
    authorized=false;app.hidden=true;gate.hidden=false;loaded=false;createToken++;detailToken++;
    projects=[];progress.clear();contracts.clear();employees.clear();billing.clear();clearDetail();clearCreate();
    if(createDialog.open)createDialog.close();if(detailDialog.open)detailDialog.close();
    $("project-rows").replaceChildren();
    for(const id of ["admin-email","page-label","count-all","count-planning","count-progress","count-review","count-completed","count-overdue"])$(id).textContent="";
    for(const id of ["project-search","status-filter","priority-filter"])$(id).value="";
    message("dashboard-message");clearTimeout(idleTimer);
  }
  function goLogin(reason=""){hidePrivate();location.replace("./"+(reason?"?reason="+encodeURIComponent(reason):""));}
  async function signOut(reason=""){hidePrivate();try{if(client)await client.auth.signOut({scope:"local"});}catch(e){console.error("PIWS sign-out",e);}finally{goLogin(reason);}}
  function resetIdle(){if(!authorized||Date.now()-lastActivity<1000)return;lastActivity=Date.now();clearTimeout(idleTimer);idleTimer=setTimeout(()=>signOut("idle"),IDLE_TIMEOUT);}
  async function initialize(){
    try{
      if(!window.supabase?.createClient||!window.PIWS_SUPABASE_URL||!window.PIWS_SUPABASE_PUBLISHABLE_KEY)throw Error("PIWS configuration could not be loaded.");
      client=window.supabase.createClient(window.PIWS_SUPABASE_URL,window.PIWS_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
      const {data,error}=await client.auth.refreshSession();
      if(error||!data?.session?.user){goLogin();return;}
      user=data.session.user;
      const admin=await client.from("piws_admins").select("user_id,display_name").eq("user_id",user.id).maybeSingle();
      if(admin.error||!admin.data){await signOut("unauthorized");return;}
      administratorName=admin.data.display_name||"PIWS Administrator";$("admin-email").textContent=user.email||"";
      authorized=true;app.hidden=false;gate.hidden=true;
      client.auth.onAuthStateChange((event,session)=>{if(authorized&&(event==="SIGNED_OUT"||(session?.user?.id&&session.user.id!==user.id)))goLogin();});
      ["mousemove","mousedown","keydown","touchstart","scroll"].forEach(n=>window.addEventListener(n,resetIdle,{passive:true}));
      window.addEventListener("pagehide",()=>hidePrivate());
      window.addEventListener("pageshow",e=>{if(e.persisted){hidePrivate();location.reload();}});
      resetIdle();await loadDashboard();
    }catch(e){hidePrivate();$("auth-message").textContent="Unable to verify administrator access.";$("auth-return").hidden=false;console.error("PIWS project initialization",e);}
  }
  function loadDashboard(){
    if(!authorized)return Promise.resolve(false);if(listPromise)return listPromise;
    $("refresh-projects").disabled=true;$("new-project").disabled=true;
    listPromise=(async()=>{
      try{
        const [ps,ts,cs,es,bs]=await Promise.all([
          allRows(()=>client.from("client_projects").select(projectCols).eq("is_test",true).order("created_at",{ascending:false}).order("id")),
          allRows(()=>client.from("piws_project_progress").select(progressCols).eq("is_test",true).order("project_id")),
          allRows(()=>client.from("client_contracts").select(contractCols).eq("is_test",true).eq("status","signed").order("id")),
          allRows(()=>client.from("piws_employees").select(employeeCols).order("id")),
          allRows(()=>client.from("piws_contract_billing_totals").select(billingCols).eq("is_test",true).order("contract_id"))
        ]);
        if(!authorized)return false;
        const tmap=mapBy(ts,"project_id"),cmap=mapBy(cs,"id");
        if(tmap.size!==ps.length||new Set(ps.map(x=>x.id)).size!==ps.length)throw Error("Project records changed during refresh. Try again.");
        for(const p of ps)reconcileProject(p,tmap.get(p.id),cmap.get(p.contract_id));
        projects=ps;progress=tmap;contracts=cmap;employees=mapBy(es,"id");billing=mapBy(bs,"contract_id");
        loaded=true;listFailed=false;renderList();message("dashboard-message");return true;
      }catch(e){if(!authorized)return false;projects=[];progress.clear();contracts.clear();employees.clear();billing.clear();loaded=false;listFailed=true;renderList();message("dashboard-message","Projects could not be loaded: "+errorText(e),"error");return false;}
      finally{listPromise=null;$("refresh-projects").disabled=!authorized;$("new-project").disabled=!authorized||!loaded;}
    })();return listPromise;
  }
  function renderList(){
    if(!authorized)return;
    const counts={"count-all":projects.length,"count-planning":projects.filter(p=>p.status==="planning").length,"count-progress":projects.filter(p=>p.status==="in_progress").length,"count-review":projects.filter(p=>["in_review","ready_for_delivery"].includes(p.status)).length,"count-completed":projects.filter(p=>p.status==="completed").length,"count-overdue":projects.filter(p=>progress.get(p.id)?.is_overdue).length};
    for(const [id,count] of Object.entries(counts))$(id).textContent=listFailed?"—":String(count);
    const term=$("project-search").value.trim().toLowerCase(),filter=$("status-filter").value,priority=$("priority-filter").value;
    const matching=projects.filter(p=>{
      const c=contracts.get(p.contract_id),t=progress.get(p.id);
      return (!filter||(filter==="overdue"?t.is_overdue:p.status===filter))&&(!priority||p.priority===priority)&&(!term||[p.project_number,p.title,p.source_contract_number,clientName(c),employeeName(p.lead_employee_id)].some(v=>String(v??"").toLowerCase().includes(term)));
    });
    const last=Math.max(0,Math.ceil(matching.length/PAGE_SIZE)-1);page=Math.min(Math.max(page,0),last);
    const body=$("project-rows");body.replaceChildren();$("page-label").textContent=matching.length?"Showing "+(page*PAGE_SIZE+1)+"–"+Math.min((page+1)*PAGE_SIZE,matching.length)+" of "+matching.length:"No projects to display";
    $("previous-page").disabled=page===0;$("next-page").disabled=page===last;
    if(!matching.length){const tr=el("tr"),td=el("td",listFailed?"Unable to load projects.":projects.length?"No matching projects.":"No projects yet. Create a test project from a signed contract.","admin-empty-cell");td.colSpan=7;tr.append(td);body.append(tr);return;}
    for(const p of matching.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)){
      const c=contracts.get(p.contract_id),t=progress.get(p.id),tr=el("tr"),ref=el("div"),src=el("div");
      ref.append(el("div",p.title,"quote-title"),el("span",p.project_number,"quote-number"),el("span","TEST ONLY","quote-muted"));
      src.append(el("div",p.source_contract_number,"quote-title"),el("span",clientName(c),"quote-muted"));
      tr.append(cell("Project",ref),cell("Contract / client",src),cell("Lead",employeeName(p.lead_employee_id)),cell("Progress",progressNode(t)),cell("Due date",date(p.due_date)),cell("Status / priority",statusGroup(p,t)),cell("Details",button("View",()=>openDetail(p.id))));body.append(tr);
    }
  }

  async function showCreate(){
    if(!authorized||!loaded||createDialog.open||detailDialog.open||createBusy)return;
    const token=++createToken;clearCreate();createLoading=true;createUncertain=false;$("create-form").reset();$("create-priority").value="normal";$("create-start").value=todayWAT();$("create-due").value="";$("create-notes").value="";
    $("signed-contract").replaceChildren(new Option("Loading signed contracts…",""));createDialog.showModal();createDialog.scrollTop=0;updateCreate();
    try{
      const ok=await loadDashboard();if(!authorized||token!==createToken||!createDialog.open)return;
      if(!ok)throw Error("Refresh the Projects dashboard before creating a record.");
      const used=new Set(projects.map(p=>p.contract_id));
      eligible=[...contracts.values()].filter(c=>signed(c)&&!used.has(c.id)).sort((a,b)=>a.contract_number.localeCompare(b.contract_number));
      for(const c of eligible)reconcileBilling(billing.get(c.id),c);
      $("signed-contract").replaceChildren(new Option("Select a signed test contract",""));
      for(const c of eligible)$("signed-contract").add(new Option(c.contract_number+" · "+c.title,c.id));
      fillEmployees($("create-lead"),employees);
      if(!eligible.length)message("create-message","No signed test contracts without an existing project are available.","info");
    }catch(e){if(authorized&&token===createToken){eligible=[];message("create-message","Unable to load eligible contracts: "+errorText(e),"error");}}
    finally{if(token===createToken){createLoading=false;updateCreate();}}
  }
  function selected(){return eligible.find(c=>c.id===$("signed-contract").value);}
  function inputDetails(prefix,map,current=""){
    const lead=$(prefix+"-lead").value||null,priority=$(prefix+"-priority").value,start=$(prefix+"-start").value,due=$(prefix+"-due").value,notes=$(prefix+"-notes").value.trim();
    if(!Object.hasOwn(priorities,priority))throw Error("Choose a project priority.");
    if(!validDate(start)||!validDate(due)||due<start)throw Error("Enter valid dates; due date must be on or after the planned start.");
    if(lead&&lead!==current&&!activeEmployee(lead,map))throw Error("Choose an active employee or leave the project unassigned.");
    if(notes.length>5000)throw Error("Private notes may contain at most 5000 characters.");
    return {lead_employee_id:lead,priority,planned_start_date:start,due_date:due,private_notes:notes||null};
  }
  function updateCreate(){
    if(!authorized||!createDialog.open)return;
    const c=selected(),blocked=createBusy||createLoading||createUncertain;
    for(const id of createFields)$(id).disabled=blocked;
    $("signed-contract").disabled=blocked||!eligible.length;
    $("close-create").disabled=createBusy;$("cancel-create").disabled=createBusy;
    $("selected-contract-summary").hidden=!c;
    if(c){const b=billing.get(c.id);facts($("selected-contract-summary"),[["Contract",c.contract_number],["Project",c.title],["Client",clientName(c)],["Contract total",money(b.contract_total)],["Verified test payments",money(b.verified_amount)],["Remaining contract balance",money(b.remaining_contract_balance)],["Agreed payment terms",c.payment_terms]]);}
    let valid=false;
    try{if(c){inputDetails("create",employees);valid=true;}}catch(_){}
    $("create-submit").disabled=blocked||!valid;
  }
  function closeCreate(){if(createBusy)return;const dirty=$("signed-contract").value||$("create-lead").value||$("create-notes").value||$("create-due").value;if(dirty&&!confirm("Discard this unsaved project plan?"))return;createToken++;createLoading=false;createUncertain=false;clearCreate();createDialog.close();}
  async function createProject(e){
    e.preventDefault();if(!authorized||!createDialog.open||createLoading||createBusy||createUncertain)return;
    const c=selected();let payload;
    try{if(!c)throw Error("Select a signed test contract.");payload={contract_id:c.id,...inputDetails("create",employees)};}catch(err){message("create-message",errorText(err),"error");return;}
    if(!confirm("Create a fictional planning project from "+c.contract_number+"? One project is allowed for this contract. No work or payment is initiated."))return;
    const token=createToken;createBusy=true;updateCreate();message("create-message","Creating test project…");
    try{
      const result=dataOrThrow(await client.from("client_projects").insert(payload).select("id,project_number").single());
      if(!result?.id)throw Error("No created record was returned.");
      if(!authorized||token!==createToken)return;
      createDialog.close();clearCreate();page=0;
      const refreshed=await loadDashboard();if(!authorized)return;
      message("dashboard-message",result.project_number+" created in Planning."+(refreshed?"":" Refresh the dashboard before further edits."),"success");
      if(refreshed)await openDetail(result.id);
    }catch(err){if(authorized&&token===createToken){createUncertain=true;message("create-message","Project creation could not be confirmed: "+errorText(err)+" Close and refresh the dashboard before retrying.","error");}}
    finally{createBusy=false;if(authorized&&token===createToken&&createDialog.open)updateCreate();}
  }

  // Use the existing admin-only directory; never guess the author from the
  // current task assignee. Directory failure does not impede project review.
  async function employeeActivityActors(){
    const labels=new Map();let timer;
    try{
      const {data,error}=await Promise.race([client.rpc("piws_staff_admin_list_accounts"),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Directory unavailable")),5000);})]);
      if(!error&&Array.isArray(data))for(const a of data){
        if(typeof a.auth_user_id==="string"&&a.auth_user_id&&typeof a.full_name==="string"&&a.full_name.trim()&&
          typeof a.employee_number==="string"&&a.employee_number.trim()&&typeof a.employee_id==="string"&&a.employee_id){
          labels.set(a.auth_user_id,{label:a.full_name+" · Employee ("+a.employee_number+")",employeeId:a.employee_id});
        }
      }
    }catch(_){}finally{if(timer!==undefined)clearTimeout(timer);}
    return labels;
  }
  function activityActor(h){
    const id=h.created_by;
    if(!id)return "System / actor unavailable";
    if(id===user.id)return administratorName;
    const linked=active?.actors?.get(id);
    // For the two employee task RPC event types, the historical assignee
    // must agree with the current directory mapping; never infer the author
    // from a task's present assignment or relinked account alone.
    if(linked&&h.task_id&&["task_updated","task_status_changed"].includes(h.event_type)&&
      h.old_assignee_id===linked.employeeId&&h.new_assignee_id===linked.employeeId)return linked.label;
    return "PIWS user (identity unavailable)";
  }
  async function fetchHistory(id,offset=0){return dataOrThrow(await client.from("project_activity_history").select(historyCols).eq("project_id",id).order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+HISTORY_PAGE))||[];}
  async function fetchDetail(id){
    const p=dataOrThrow(await client.from("client_projects").select(projectCols).eq("id",id).eq("is_test",true).maybeSingle());
    if(!p)throw Error("Test project unavailable.");
    const [t,c,es,history,ms,ts,actors]=await Promise.all([
      client.from("piws_project_progress").select(progressCols).eq("project_id",id).eq("is_test",true).maybeSingle().then(dataOrThrow),
      client.from("client_contracts").select(contractCols).eq("id",p.contract_id).eq("is_test",true).maybeSingle().then(dataOrThrow),
      allRows(()=>client.from("piws_employees").select(employeeCols).order("id")),fetchHistory(id),
      allRows(()=>client.from("project_milestones").select(milestoneCols).eq("project_id",id).eq("is_test",true).order("due_date").order("id")),
      allRows(()=>client.from("project_tasks").select(taskCols).eq("project_id",id).eq("is_test",true).order("due_date").order("id")),employeeActivityActors()
    ]);
    reconcileProject(p,t,c);reconcileWork(p,t,ms,ts);return {project:p,total:t,contract:c,employees:mapBy(es,"id"),history,milestones:ms,tasks:ts,actors};
  }
  async function openDetail(id){
    if(!authorized||createDialog.open||detailDialog.open||detailLoading||detailBusy)return;
    const token=++detailToken;clearDetail();detailLoading=true;detailUncertain=false;
    $("detail-ref").textContent="Project";$("detail-heading").textContent="Loading project…";detailDialog.showModal();detailDialog.scrollTop=0;message("detail-message","Loading project details…");
    try{const result=await fetchDetail(id);if(authorized&&token===detailToken&&detailDialog.open){renderDetail(result);message("detail-message");}}
    catch(e){if(authorized&&token===detailToken)message("detail-message","Unable to load project: "+errorText(e),"error");}
    finally{if(token===detailToken){detailLoading=false;updateEdit();}}
  }
  function editable(){return !!active&&["planning","in_progress"].includes(active.project.status)&&!detailUncertain;}
  function formState(){return JSON.stringify(editFields.map(id=>$(id).value));}
  function updateEdit(){
    const can=editable()&&!detailBusy&&!detailLoading&&!workEditor&&!workflowEditor;
    for(const id of editFields)$(id).disabled=!can;
    $("save-project").hidden=!editable();$("close-detail").disabled=detailBusy;
    let valid=false;
    if(can){try{inputDetails("edit",active.employees,active.project.lead_employee_id||"");valid=formState()!==baseline;}catch(_){}}
    $("save-project").disabled=!can||!valid;$("more-activity").disabled=historyBusy||detailBusy||!!workEditor||!!workflowEditor;updateWork();updateWorkflow();
  }
  function renderDetail(result){
    active=result;const p=result.project,t=result.total,c=result.contract;
    $("detail-ref").textContent=p.project_number;$("detail-heading").textContent=p.title;
    $("detail-status").replaceChildren(el("span","TEST ONLY","project-test-tag"),statusGroup(p,t));
    facts($("project-summary"),[["Source contract",p.source_contract_number],["Client / organization",clientName(c)],["Project lead",employeeName(p.lead_employee_id,result.employees)],["Priority",words(p.priority)],["Planned start",date(p.planned_start_date)],["Due date",date(p.due_date)],["Created",date(p.created_at)],["Last updated",date(p.updated_at)],...(p.status_note?[["Last workflow note",p.status_note]]:[])]);
    facts($("contract-summary"),[["Scope of work",c.scope_summary],["Agreed deliverables",c.deliverables],["Agreed timeline",c.project_timeline],["Agreed payment terms",c.payment_terms]]);
    facts($("billing-summary"),[["Contract total",money(t.contract_total)],["Verified test payments",money(t.verified_amount)],["Remaining contract balance",money(t.remaining_contract_balance)],["Currency","NGN"],...(p.kickoff_required_amount!=null?[["Kickoff requirement",money(p.kickoff_required_amount)],["Verified at kickoff",money(p.kickoff_verified_amount)],["Kickoff payment condition now",t.kickoff_payment_condition_met===true?"Met":t.kickoff_payment_condition_met===false?"Not met — review":"Not available"]]:[]),...(p.delivery_required_amount!=null?[["Delivery requirement",money(p.delivery_required_amount)],["Verified at completion",money(p.delivery_verified_amount)],["Delivery payment condition now",t.delivery_payment_condition_met===true?"Met":t.delivery_payment_condition_met===false?"Not met — review":"Not available"]]:[])]);
    $("detail-progress").replaceChildren(progressNode(t));
    facts($("progress-summary"),[["Completed tasks",String(t.completed_task_count)],["Open tasks",String(t.open_task_count)],["Overdue tasks",String(t.overdue_task_count)],["Completed milestones",t.completed_milestone_count+" of "+t.milestone_count],["Project overdue",t.is_overdue?"Yes":"No"]]);
    fillEmployees($("edit-lead"),result.employees,p.lead_employee_id||"");$("edit-priority").value=p.priority;$("edit-start").value=p.planned_start_date;$("edit-due").value=p.due_date;$("edit-notes").value=p.private_notes||"";
    $("edit-help").textContent=editable()?"Save planning details separately. The signed contract and its payments remain unchanged.":"This project's status does not permit planning edits.";
    baseline=formState();renderWork();renderWorkflow();historyRows=result.history.slice(0,HISTORY_PAGE);historyMore=result.history.length>HISTORY_PAGE;renderHistory();$("detail-content").hidden=false;updateEdit();
  }
  function renderHistory(){
    const list=$("activity-list");list.replaceChildren();
    if(!historyRows.length)list.append(el("p","No activity recorded.","quote-empty"));
    for(const h of historyRows){
      const card=el("article",null,"quote-activity"),actor=activityActor(h);
      card.append(el("h4",h.event_type==="task_updated"&&typeof h.event_note==="string"&&h.event_note.startsWith("TEST employee task progress note: ")?"Employee progress note":eventLabels[h.event_type]||present(h.event_type)),el("p",date(h.created_at)+" · "+actor,"quote-muted"));
      const subject=h.task_id?active.tasks.find(t=>t.id===h.task_id):h.milestone_id?active.milestones.find(m=>m.id===h.milestone_id):null;
      if(subject)card.append(el("p",itemName(h.task_id?"task":"milestone",subject),"quote-muted"));
      if(h.old_status||h.new_status)card.append(el("p",h.old_status?words(h.old_status)+" → "+words(h.new_status):words(h.new_status)));
      if(h.old_assignee_id!==h.new_assignee_id)card.append(el("p","Assignment: "+employeeName(h.old_assignee_id,active.employees)+" → "+employeeName(h.new_assignee_id,active.employees)));
      if(h.event_note)card.append(el("p",h.event_note));
      if(Array.isArray(h.changed_fields)&&h.changed_fields.length)card.append(el("p","Changed fields: "+h.changed_fields.map(v=>String(v).replaceAll("_"," ")).join(", "),"quote-muted"));
      list.append(card);
    }
    $("more-activity").hidden=!historyMore;$("more-activity").disabled=historyBusy||detailBusy||!!workEditor||!!workflowEditor;
  }
  async function moreHistory(){
    if(!active||!authorized||detailBusy||historyBusy||!!workEditor||!!workflowEditor||!historyMore)return;const token=detailToken,id=active.project.id;
    historyBusy=true;updateEdit();
    try{const more=await fetchHistory(id,historyRows.length);if(!authorized||token!==detailToken||!active)return;
      const seen=new Set(historyRows.map(h=>h.id));const newRows=more.slice(0,HISTORY_PAGE).filter(h=>!seen.has(h.id));historyRows.push(...newRows);historyMore=more.length>HISTORY_PAGE&&newRows.length>0;renderHistory();
    }catch(e){if(authorized&&token===detailToken)message("detail-message","Could not load more activity: "+errorText(e),"error");}
    finally{if(token===detailToken){historyBusy=false;if(authorized)updateEdit();}}
  }
  async function saveDetails(e){
    e.preventDefault();if(!authorized||!active||!editable()||detailBusy||detailLoading||historyBusy||!!workEditor||!!workflowEditor||formState()===baseline)return;
    let payload;const p=active.project;
    try{payload=inputDetails("edit",active.employees,p.lead_employee_id||"");}catch(err){message("detail-message",errorText(err),"error");return;}
    // Only send changed authorized inputs. Compare last-known database version.
    payload=Object.fromEntries(Object.entries(payload).filter(([k,v])=>(p[k]??null)!==v));
    if(!Object.keys(payload).length){baseline=formState();updateEdit();return;}
    const token=detailToken;detailBusy=true;updateEdit();message("detail-message","Saving planning details…");
    try{
      const result=dataOrThrow(await client.from("client_projects").update(payload).eq("id",p.id).eq("is_test",true).eq("status",p.status).eq("updated_at",p.updated_at).select("id").maybeSingle());
      if(!result?.id)throw Error("The project changed or is no longer available.");
      const fresh=await fetchDetail(p.id);
      if(!authorized||token!==detailToken||!detailDialog.open)return;
      renderDetail(fresh);message("detail-message","Test project planning details saved.","success");
      await loadDashboard();
    }catch(err){if(authorized&&token===detailToken){detailUncertain=true;message("detail-message","Save could not be confirmed: "+errorText(err)+" Close and reopen the project to check its latest state before retrying.","error");}}
    finally{detailBusy=false;if(authorized&&token===detailToken)updateEdit();}
  }
  function closeDetail(){if(detailBusy)return;if(workflowEditor&&workflowState()!==workflowEditor.baseline&&!confirm("Discard unsaved project workflow changes?"))return;if(workEditor&&workFormState()!==workEditor.baseline&&!confirm("Discard unsaved work item changes?"))return;if(active&&formState()!==baseline&&!confirm("Discard unsaved planning edits?"))return;detailToken++;detailLoading=false;historyBusy=false;clearDetail();detailDialog.close();}
  $("logout-button").addEventListener("click",()=>signOut());
  $("refresh-projects").addEventListener("click",()=>loadDashboard());
  $("new-project").addEventListener("click",showCreate);
  $("project-search").addEventListener("input",()=>{page=0;renderList();});
  for(const id of ["status-filter","priority-filter"])$(id).addEventListener("change",()=>{page=0;renderList();});
  $("previous-page").addEventListener("click",()=>{page--;renderList();});
  $("next-page").addEventListener("click",()=>{page++;renderList();});
  $("create-form").addEventListener("submit",createProject);
  for(const id of createFields){$(id).addEventListener("input",updateCreate);$(id).addEventListener("change",updateCreate);}
  $("close-create").addEventListener("click",closeCreate);$("cancel-create").addEventListener("click",closeCreate);createDialog.addEventListener("cancel",e=>{e.preventDefault();closeCreate();});
  $("edit-form").addEventListener("submit",saveDetails);
  for(const id of editFields){$(id).addEventListener("input",updateEdit);$(id).addEventListener("change",updateEdit);}
  $("close-detail").addEventListener("click",closeDetail);detailDialog.addEventListener("cancel",e=>{e.preventDefault();closeDetail();});
  $("more-activity").addEventListener("click",moreHistory);
  $("add-milestone").addEventListener("click",()=>beginWork("milestone","create"));
  $("add-task").addEventListener("click",()=>beginWork("task","create"));
  $("work-form").addEventListener("submit",saveWork);
  $("work-cancel").addEventListener("click",closeWork);
  for(const id of [...workDetailFields,...workStatusFields]){$(id).addEventListener("input",updateWork);$(id).addEventListener("change",updateWork);}
  $("workflow-form").addEventListener("submit",saveWorkflow);
  $("workflow-close").addEventListener("click",closeWorkflow);
  for(const id of ["workflow-amount","workflow-note","workflow-confirm"]){$(id).addEventListener("input",updateWorkflow);$(id).addEventListener("change",updateWorkflow);}
  initialize();
})();
