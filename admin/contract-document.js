/* PIWS Step 9C | Read-only, branded TEST agreement preview.
   No real issue/signature, storage, transmission, or database writes. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const app=$("document-app"), gate=$("gate"), printButton=$("print-button");
  const contractId=new URLSearchParams(location.search).get("id")||"";
  const allowed=new Set(["approved","sent"]);
  // Explicit allowlist: no private notes, activity history, user IDs,
  // contact email/phone, or live lead data is fetched by the document.
  const fields=[
    "id","contract_number","status","is_test","source_quote_number","source_quote_accepted_at",
    "title","scope_summary","deliverables","project_timeline","payment_terms",
    "quote_items_snapshot","currency","subtotal","discount_amount","tax_amount","tax_note","total",
    "provider_legal_name","provider_address","client_legal_name","client_address",
    "agreement_terms","template_version","approved_at"
  ].join(",");
  const moneyFormat=new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",minimumFractionDigits:2,maximumFractionDigits:2});
  const dateFormat=new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"Africa/Lagos"});
  const printableIds=[
    "project-title","internal-status","contract-number","quote-number","accepted-date","approved-date","template-version",
    "provider-name","provider-address","client-name","client-address","scope","deliverables","timeline",
    "subtotal","discount","tax","total","tax-note","payment-terms","agreement-terms"
  ];
  let client,authorized=false,busy=false,idleTimer,lastActivity=0,printTimer,snapshot=null;
  const text=(id,value)=>{$(id).textContent=String(value??"");};
  function dataOrThrow(response){if(response.error)throw response.error;return response.data;}
  function hasText(value){return typeof value==="string"&&value.trim()!=="";}
  function numeric(value){
    return (typeof value==="number"||typeof value==="string"&&value.trim()!=="")&&Number.isFinite(Number(value));
  }
  function asMoney(value){
    if(!numeric(value))throw new Error("A saved contract amount is unavailable.");
    return moneyFormat.format(Number(value));
  }
  function asDate(value){
    if(!hasText(value))throw new Error("A required contract date is unavailable.");
    const d=new Date(value);
    if(!Number.isFinite(d.getTime()))throw new Error("A saved contract date is invalid.");
    return dateFormat.format(d);
  }
  function resetPrint(){
    document.body.removeAttribute("data-print-ready");
    clearTimeout(printTimer);
  }
  function hide(message){
    authorized=false;app.hidden=true;gate.hidden=false;printButton.disabled=true;
    snapshot=null;resetPrint();clearTimeout(idleTimer);
    for(const id of printableIds)text(id,"");
    $("items").replaceChildren();$("tax-note").hidden=true;
    // Messages are rendered as plain text.
    text("gate-message",message||"Contract preview closed.");
  }
  function goLogin(){
    window.PIWSAdminAccess.seal("Administrator sign-in required.");
    hide("Administrator sign-in required.");location.replace("./");
  }
  function resetIdle(){
    if(!authorized||Date.now()-lastActivity<1000)return;
    lastActivity=Date.now();clearTimeout(idleTimer);
    idleTimer=setTimeout(async()=>{
      window.PIWSAdminAccess.seal("Session expired.");
      hide("Session expired.");
      try{await client.auth.signOut({scope:"local"});}catch(e){console.error("PIWS contract sign-out:",e);}
      finally{goLogin();}
    },30*60*1000);
  }
  async function verify(){
    const {data,error}=await client.auth.refreshSession();
    if(error||!data?.session?.user){goLogin();return false;}
    const admin = await window.PIWSAdminAccess.check(client, data.session.user.id, { unlock: true });
    if(!admin.data){hide("Administrator access required.");await window.PIWSAdminAccess.denyPage(client,admin.reason,data.session.user.id);return false;}
    return true;
  }
  function validate(contract){
    if(!contract||contract.id!==contractId||contract.is_test!==true||
      !allowed.has(contract.status)||contract.currency!=="NGN")
      throw new Error("Only approved or sent NGN test contracts can be previewed.");
    for(const field of [
      "contract_number","source_quote_number","title","scope_summary","deliverables","project_timeline",
      "payment_terms","provider_legal_name","provider_address","client_legal_name","client_address",
      "agreement_terms","template_version"
    ])if(!hasText(contract[field]))throw new Error("The saved test contract is incomplete. Return to Contracts and review its details.");
    asDate(contract.source_quote_accepted_at);asDate(contract.approved_at);
    for(const field of ["subtotal","discount_amount","tax_amount","total"]){
      if(!numeric(contract[field])||Number(contract[field])<0)throw new Error("The saved contract contains an invalid amount.");
    }
    if(Number(contract.subtotal)<=0||Number(contract.total)<=0||Number(contract.discount_amount)>Number(contract.subtotal))
      throw new Error("The saved test contract must contain positive quotation totals.");
    if(!Array.isArray(contract.quote_items_snapshot)||contract.quote_items_snapshot.length===0||
      contract.quote_items_snapshot.length>20000)
      throw new Error("The saved test contract does not contain a renderable itemized quotation.");
    for(const item of contract.quote_items_snapshot){
      if(!item||!hasText(item.description)||!numeric(item.quantity)||Number(item.quantity)<=0||
        !numeric(item.unit_price)||Number(item.unit_price)<0||!numeric(item.line_total)||Number(item.line_total)<0)
        throw new Error("An item in the saved contract is incomplete or invalid.");
    }
    return contract;
  }
  async function readContract(){
    return validate(dataOrThrow(await client.from("client_contracts").select(fields).eq("id",contractId).maybeSingle()));
  }
  function render(c){
    text("project-title",c.title);
    text("internal-status",c.status==="approved"?"APPROVED FOR TESTING":"SENT — SIMULATION ONLY");
    text("contract-number",c.contract_number);text("quote-number",c.source_quote_number);
    text("accepted-date",asDate(c.source_quote_accepted_at));text("approved-date",asDate(c.approved_at));
    text("template-version",c.template_version);
    text("provider-name",c.provider_legal_name);text("provider-address",c.provider_address);
    text("client-name",c.client_legal_name);text("client-address",c.client_address);
    text("scope",c.scope_summary);text("deliverables",c.deliverables);text("timeline",c.project_timeline);
    text("payment-terms",c.payment_terms);text("agreement-terms",c.agreement_terms);
    const body=$("items");body.replaceChildren();
    for(const item of c.quote_items_snapshot){
      const row=document.createElement("tr");
      for(const [value,cls] of [[item.description,""],[item.quantity,"qty"],[asMoney(item.unit_price),"amount"],[asMoney(item.line_total),"amount"]]){
        const cell=document.createElement("td");cell.textContent=String(value);cell.className=cls;row.append(cell);
      }
      body.append(row);
    }
    for(const [id,value] of [["subtotal",c.subtotal],["discount",c.discount_amount],["tax",c.tax_amount],["total",c.total]])
      text(id,asMoney(value));
    $("tax-note").hidden=!hasText(c.tax_note);text("tax-note",c.tax_note?"Tax note: "+c.tax_note:"");
    document.title=c.contract_number+" — TEST COPY | PIWS Service Agreement";
  }
  // Stable signature of printed fields. Ignore internal changes to private notes.
  function fingerprint(c){
    return JSON.stringify(fields.split(",").map(key=>c[key]??null));
  }
  async function initialize(){
    try{

      if(!window.supabase?.createClient||!window.PIWS_SUPABASE_URL||!window.PIWS_SUPABASE_PUBLISHABLE_KEY)
        throw new Error("PIWS configuration could not be loaded.");
      client=window.supabase.createClient(window.PIWS_SUPABASE_URL,window.PIWS_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
      if(!await verify())return;
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(contractId))
        throw new Error("Open an approved test contract from Client Contracts.");
      authorized=true;
      client.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"&&authorized)goLogin();});
      ["mousemove","mousedown","keydown","touchstart","scroll"].forEach(name=>window.addEventListener(name,resetIdle,{passive:true}));
      resetIdle();
      const record=await readContract();if(!authorized)return;
      render(record);snapshot=fingerprint(record);gate.hidden=true;app.hidden=false;printButton.disabled=false;
    }catch(e){hide(e?.message||"Could not load the test contract.");}
  }
  printButton.addEventListener("click",async()=>{
    if(!authorized||busy)return;
    busy=true;printButton.disabled=true;resetPrint();text("print-notice","Rechecking the saved test contract before printing…");
    try{
      if(!await verify()||!authorized)return;
      const record=await readContract();if(!authorized)return;
      const next=fingerprint(record);
      render(record);
      if(next!==snapshot){
        snapshot=next;
        text("print-notice","The saved contract changed. Review the refreshed preview, then click Print / Save PDF again.");
        return;
      }
      // Wait for the local brand asset if the browser provides image decoding.
      const logo=$("brand-logo");
      if(typeof logo.decode==="function"){
        try{await logo.decode();}catch(_){throw new Error("The PIWS logo could not load. Reopen the preview before printing.");}
      }
      if(!authorized)return;
      text("print-notice","Choose Save as PDF in the browser print dialog, if available. This is a test document and nothing is sent.");
      document.body.setAttribute("data-print-ready","true");
      window.print();
      // afterprint normally resets this; the timeout is a fallback for browsers
      // that do not dispatch the event. This is a UI precaution, not DRM.
      if(document.body.getAttribute("data-print-ready")==="true")
        printTimer=setTimeout(resetPrint,60000);
    }catch(e){hide("Unable to print safely: "+(e?.message||"Reopen this test contract."));}
    finally{busy=false;printButton.disabled=!authorized;}
  });
  window.addEventListener("afterprint",resetPrint);
  window.addEventListener("pagehide",()=>hide("Contract preview closed."));
  initialize();
})();
