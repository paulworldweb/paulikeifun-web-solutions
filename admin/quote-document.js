/* PIWS Step 8C: read-only client-facing quotation / proposal. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const app = $("document-app"), gate = $("gate"), print = $("print-button");
  const quoteId = new URLSearchParams(location.search).get("id") || "";
  const allowed = new Set(["approved","sent","accepted"]);
  const fields = "id,quote_number,status,currency,client_contact_name,client_business_name,title,scope_summary,deliverables,project_timeline,payment_terms,valid_until,approved_at,tax_note";
  const moneyFormatter = new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",minimumFractionDigits:2,maximumFractionDigits:2});
  const dayFormatter = new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"UTC"});
  const approvalFormatter = new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"Africa/Lagos"});
  const text = (id,value) => { $(id).textContent = value ?? ""; };
  let client, authorized = false, busy = false, idleTimer, lastActivity = 0;
  const data = result => { if(result.error) throw result.error; return result.data; };
  const money = value => {
    if(value === null || value === undefined || !Number.isFinite(Number(value))) throw new Error("Unavailable amount");
    return moneyFormatter.format(Number(value));
  };
  function dateOnly(value) {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) throw new Error("Invalid validity date");
    return dayFormatter.format(new Date(value+"T00:00:00Z"));
  }
  function hide(message) {
    authorized = false; app.hidden = true; gate.hidden = false;
    text("gate-message",message); clearTimeout(idleTimer);
  }
  function goLogin() {
    window.PIWSAdminAccess.seal("Administrator sign-in required.");
    hide("Administrator sign-in required.");
    location.replace("./");
  }
  function resetIdle() {
    if(!authorized || Date.now()-lastActivity < 1000) return;
    lastActivity = Date.now(); clearTimeout(idleTimer);
    idleTimer = setTimeout(async () => {
      window.PIWSAdminAccess.seal("Session expired.");
      hide("Session expired.");
      try { await client.auth.signOut({scope:"local"}); } finally { goLogin(); }
    }, 30*60*1000);
  }
  async function verify() {
    const {data:auth,error} = await client.auth.refreshSession();
    if(error || !auth?.session?.user) { goLogin(); return false; }
    const result = await window.PIWSAdminAccess.check(client, auth.session.user.id, { unlock: true });
    if (!result.data) { hide("Administrator access required."); await window.PIWSAdminAccess.denyPage(client,result.reason,auth.session.user.id); return false; }
    return true;
  }
  async function readQuote() {
    const quote = data(await client.from("client_quotes").select(fields).eq("id",quoteId).maybeSingle());
    if(!quote || !allowed.has(quote.status) || quote.currency !== "NGN") throw new Error("Only approved, sent or accepted NGN quotations can be previewed.");
    const items = [];
    for(let offset=0;;offset+=200) {
      if(offset>=20000) throw new Error("Too many items to render safely.");
      const page = data(await client.from("quote_items").select("description,quantity,unit_price,line_total").eq("quote_id",quoteId).order("sort_order").order("id").range(offset,offset+199)) || [];
      items.push(...page);
      if(page.length<200) break;
    }
    const totals = data(await client.from("piws_quote_totals").select("subtotal,discount_amount,tax_amount,total").eq("quote_id",quoteId).maybeSingle());
    if(!items.length || !totals || !(Number(totals.total)>0)) throw new Error("A complete quotation with a positive total is required.");
    // Confirm the header was not removed or returned to draft while loading.
    const check = data(await client.from("client_quotes").select(fields).eq("id",quoteId).maybeSingle());
    if(!check || JSON.stringify(check)!==JSON.stringify(quote)) throw new Error("The quotation changed while loading. Reopen the preview.");
    return {quote,items,totals};
  }
  function render({quote,items,totals}) {
    text("client-name",quote.client_business_name || quote.client_contact_name || "Client");
    text("contact-name",quote.client_business_name ? quote.client_contact_name : "");
    text("quote-number",quote.quote_number);
    text("approved-date",approvalFormatter.format(new Date(quote.approved_at)));
    text("valid-until",dateOnly(quote.valid_until));
    text("project-title",quote.title);
    text("scope",quote.scope_summary);
    text("deliverables",quote.deliverables);
    text("timeline",quote.project_timeline);
    text("payment-terms",quote.payment_terms);
    const tbody = $("items"); tbody.replaceChildren();
    for(const item of items) {
      const row = document.createElement("tr");
      for(const [value,style] of [[item.description,""],[item.quantity,"qty"],[money(item.unit_price),"amount"],[money(item.line_total),"amount"]]) {
        const cell=document.createElement("td"); cell.textContent=String(value??""); cell.className=style; row.append(cell);
      }
      tbody.append(row);
    }
    for(const [id,value] of [["subtotal",totals.subtotal],["discount",totals.discount_amount],["tax",totals.tax_amount],["total",totals.total]]) text(id,money(value));
    text("tax-note",quote.tax_note || ""); $("tax-note").hidden=!quote.tax_note;
    document.title=quote.quote_number+" | PIWS Quotation";
    $("test-banner").hidden=!$("test-copy").checked;
  }
  async function init() {
    try {

      if(!window.supabase?.createClient || !window.PIWS_SUPABASE_URL || !window.PIWS_SUPABASE_PUBLISHABLE_KEY) throw new Error("PIWS configuration could not be loaded.");
      client=window.supabase.createClient(window.PIWS_SUPABASE_URL,window.PIWS_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
      if(!await verify()) return;
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(quoteId)) throw new Error("Open a quotation from Quotes & Proposals.");
      authorized=true;
      client.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT" && authorized)goLogin();});
      ["mousemove","mousedown","keydown","touchstart","scroll"].forEach(name=>window.addEventListener(name,resetIdle,{passive:true}));
      resetIdle();
      const record=await readQuote();
      if(!authorized)return;
      render(record); gate.hidden=true; app.hidden=false;
    } catch(error) { hide(error.message || "Could not load the quotation."); }
  }
  $("test-copy").addEventListener("change",()=>{$("test-banner").hidden=!$("test-copy").checked;});
  print.addEventListener("click",async()=>{
    if(!authorized || busy)return;
    busy=true; print.disabled=true;
    text("print-notice","Rechecking the saved quotation before printing…");
    try {
      if(!await verify())return;
      const record=await readQuote();
      if(!authorized)return;
      render(record);
      text("print-notice","Choose Save as PDF in the browser print dialog, if available. No email is sent.");
      window.print();
    } catch(error){hide("Unable to print safely: "+(error.message||"Reopen the quote."));}
    finally{busy=false;print.disabled=false;}
  });
  init();
})();
