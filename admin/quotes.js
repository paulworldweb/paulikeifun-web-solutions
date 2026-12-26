/* PIWS Step 8B | Quotes & Proposals
   Existing Supabase Auth; database-enforced admin permissions and totals.
   No emails, payments, contracts or external client actions are sent by this page. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const gate = $("auth-gate");
  const app = $("quotes-app");
  const createDialog = $("create-dialog");
  const detailDialog = $("detail-dialog");
  const IDLE_TIMEOUT = 30 * 60 * 1000;
  const statuses = {
    draft: "Draft", approved: "Approved", sent: "Sent", accepted: "Accepted",
    declined: "Declined", expired: "Expired", cancelled: "Cancelled"
  };
  const transitions = {
    draft: [["approved", "Approve Quote"], ["cancelled", "Cancel Quote"]],
    approved: [["draft", "Return to Draft"], ["sent", "Record as Sent"], ["cancelled", "Cancel Quote"]],
    sent: [["accepted", "Record Client Acceptance"], ["declined", "Record Client Decline"],
           ["expired", "Mark Expired"], ["cancelled", "Cancel Quote"]],
    accepted: [], declined: [], expired: [], cancelled: []
  };
  const formMap = {
    "quote-title": "title", "quote-scope": "scope_summary",
    "quote-deliverables": "deliverables", "quote-timeline": "project_timeline",
    "quote-valid-until": "valid_until", "quote-payment": "payment_terms",
    "quote-discount": "discount_amount", "quote-tax": "tax_amount",
    "quote-tax-note": "tax_note", "quote-private-notes": "private_notes"
  };
  const labelEvents = {
    quote_created: "Quote created", quote_updated: "Quote details updated",
    status_changed: "Quote status changed", item_added: "Item added",
    item_updated: "Item updated", item_removed: "Item removed"
  };
  const currency = new Intl.NumberFormat("en-NG", {
    style: "currency", currency: "NGN", minimumFractionDigits: 2, maximumFractionDigits: 2
  });
  const nigeriaDateTime = new Intl.DateTimeFormat("en-NG", {
    timeZone: "Africa/Lagos", year: "numeric", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true
  });
  let client, currentUser, administratorName;
  let quotes = [], totalByQuote = new Map(), qualified = [];
  let active = null, activeItems = [], editItemId = null, formBaseline = "";
  let revisionOf = null, idleTimer = null, lastActivity = 0;
  let listBusy = false, createBusy = false, detailBusy = false, openBusy = false, authorized = false;

  const el = (tag, txt, className) => {
    const node = document.createElement(tag);
    if (txt !== undefined && txt !== null) node.textContent = String(txt);
    if (className) node.className = className;
    return node;
  };
  const present = v => v === null || v === undefined || String(v).trim() === "" ? "—" : String(v);
  const asMoney = v => v === null || v === undefined || !Number.isFinite(Number(v)) ? "—" : currency.format(Number(v));
  const formatDate = value => {
    if (!value) return "—";
    // A date-only expiry is a calendar date, not a browser-local timestamp.
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return new Intl.DateTimeFormat("en-NG", {dateStyle:"medium",timeZone:"UTC"})
        .format(new Date(value + "T00:00:00Z"));
    }
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "—" : nigeriaDateTime.format(d) + " WAT";
  };
  const words = value => statuses[value] || present(value);
  const message = (id, text, type = "info") => {
    const target = $(id);
    target.textContent = text || "";
    target.className = text ? "admin-message show " + type : "admin-message";
  };
  function issue(error) { return error?.message || String(error || "An unexpected error occurred."); }
  function dataOrThrow(result) {
    if (result.error) throw result.error;
    return result.data;
  }
  function button(text, className, handler) {
    const b = el("button", text, className);
    b.type = "button";
    b.addEventListener("click", handler);
    return b;
  }
  function statusBadge(status) {
    const badge = el("span", words(status), "quote-status");
    badge.dataset.status = status || "";
    return badge;
  }
  async function allRows(factory) {
    const result = [];
    const step = 200;
    for (let page = 0; page < 100; page++) {
      const rows = dataOrThrow(await factory().range(page * step, (page + 1) * step - 1)) || [];
      result.push(...rows);
      if (rows.length < step) return result;
    }
    throw new Error("Too many records to display safely. Add server-side pagination.");
  }

  function hidePrivate() {
    authorized = false;
    app.hidden = true;
    if (createDialog.open) createDialog.close();
    if (detailDialog.open) detailDialog.close();
    gate.hidden = false;
    clearTimeout(idleTimer);
  }
  function goLogin(reason = "") {
    hidePrivate();
    location.replace("./" + (reason ? "?reason=" + encodeURIComponent(reason) : ""));
  }
  async function signOut(reason = "", scope = "local") {
    window.PIWSAdminAccess.seal("Signing out…");
    hidePrivate();
    try { if (client) await client.auth.signOut({scope}); }
    catch (error) { console.error("PIWS sign-out:", error); }
    finally { goLogin(reason); }
  }
  function resetIdle() {
    if (!authorized || Date.now() - lastActivity < 1000) return;
    lastActivity = Date.now();
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => signOut("idle"), IDLE_TIMEOUT);
  }
  async function initialize() {
    try {
      if (!window.supabase?.createClient || !window.PIWS_SUPABASE_URL || !window.PIWS_SUPABASE_PUBLISHABLE_KEY) {
        throw new Error("PIWS website configuration could not be loaded.");
      }
      client = window.supabase.createClient(window.PIWS_SUPABASE_URL, window.PIWS_SUPABASE_PUBLISHABLE_KEY,
        {auth:{persistSession:true, autoRefreshToken:true}});
      const {data, error} = await client.auth.refreshSession();
      if (error || !data?.session?.user) { goLogin(); return; }
      currentUser = data.session.user;
      const access = await window.PIWSAdminAccess.check(client, currentUser.id, { unlock: true });
      const admin = access.data;
      if (!admin) { await window.PIWSAdminAccess.denyPage(client, access.reason, currentUser.id); return; }
      administratorName = admin.display_name || "PIWS Administrator";
      $("admin-email").textContent = currentUser.email || "";
      authorized = true;
      gate.hidden = true;
      app.hidden = false;
      client.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT" && authorized) goLogin();
      });
      ["mousemove","mousedown","keydown","touchstart","scroll"].forEach(name =>
        window.addEventListener(name, resetIdle, {passive:true}));
      resetIdle();
      await loadQuotes();
    } catch (error) {
      hidePrivate();
      gate.querySelector("strong").textContent = "Unable to verify administrator access.";
      $("auth-return").hidden = false;
      console.error("PIWS quotes initialization:", error);
    }
  }

  async function loadQuotes() {
    if (!authorized || listBusy) return;
    listBusy = true;
    $("refresh-quotes").disabled = true;
    try {
      const [list, totals] = await Promise.all([
        allRows(() => client.from("client_quotes")
          .select("id,quote_number,lead_id,title,client_contact_name,client_business_name,status,valid_until,created_at,client_leads(lead_number)")
          .order("created_at",{ascending:false}).order("id")),
        allRows(() => client.from("piws_quote_totals").select("quote_id,subtotal,discount_amount,tax_amount,total").order("quote_id"))
      ]);
      quotes = list;
      totalByQuote = new Map(totals.map(t => [t.quote_id,t]));
      renderQuotes();
      message("dashboard-message","");
    } catch (error) {
      quotes = [];
      totalByQuote.clear();
      renderQuotes();
      message("dashboard-message", "Quotes could not be loaded: " + issue(error), "error");
    } finally {
      listBusy = false;
      $("refresh-quotes").disabled = false;
    }
  }
  function renderQuotes() {
    $("count-all").textContent = quotes.length;
    ["draft","approved","sent","accepted"].forEach(key => {
      $("count-" + key).textContent = quotes.filter(q => q.status === key).length;
    });
    const term = $("quote-search").value.trim().toLowerCase();
    const filter = $("status-filter").value;
    const rows = quotes.filter(q => (!filter || q.status === filter) && (!term ||
      [q.quote_number, q.client_contact_name, q.client_business_name, q.title,
       q.client_leads?.lead_number].some(v => String(v ?? "").toLowerCase().includes(term))));
    const body = $("quote-rows");
    body.replaceChildren();
    if (!rows.length) {
      const row = el("tr"); const cell = el("td", quotes.length ? "No matching quotations." : "No quotations yet. Create a quote from a qualified lead.", "admin-empty-cell");
      cell.colSpan=7; row.append(cell); body.append(row); return;
    }
    for (const q of rows) {
      const row = el("tr");
      const ref = el("td");
      ref.append(el("div",q.title,"quote-title"),el("span",q.quote_number,"quote-number"));
      const person = el("td");
      person.append(el("div",present(q.client_business_name || q.client_contact_name),"quote-title"));
      if (q.client_business_name) person.append(el("span",present(q.client_contact_name),"quote-muted"));
      const linked = el("td",present(q.client_leads?.lead_number));
      const total = el("td",asMoney(totalByQuote.get(q.id)?.total));
      const expiry = el("td",formatDate(q.valid_until));
      const state = el("td"); state.append(statusBadge(q.status));
      const view = el("td"); view.append(button("View","admin-secondary-button", () => openQuote(q.id)));
      row.append(ref,person,linked,total,expiry,state,view); body.append(row);
    }
  }

  async function showCreate(revision = null) {
    if (!authorized || createBusy) return;
    if (createDialog.open) return;
    revisionOf = revision;
    $("create-form").reset();
    $("qualified-lead").disabled = false;
    $("revision-source").hidden = !revision;
    if (revision) $("revision-source").textContent =
      "New linked draft for " + revision.quote_number +
      ". Review the current lead and enter the revised prices and scope; previous items are not copied.";
    $("qualified-lead").replaceChildren(new Option("Loading qualified leads…",""));
    $("create-submit").disabled = true;
    message("create-message","");
    createDialog.showModal();
    try {
      qualified = await allRows(() => client.from("client_leads")
        .select("id,lead_number,contact_name,business_name,service_interest,project_summary")
        .eq("status","qualified").order("lead_number").order("id"));
      const eligible = revision ? qualified.filter(l => l.id === revision.lead_id) : qualified;
      const opts = $("qualified-lead");
      opts.replaceChildren(new Option("Select a qualified lead",""));
      for (const l of eligible) opts.add(new Option(
        [l.lead_number, l.business_name || l.contact_name, l.service_interest?.replaceAll("_"," ")].filter(Boolean).join(" • "),l.id));
      if (revision && eligible.length) {opts.value = eligible[0].id; opts.disabled = true;}
      if (!eligible.length) message("create-message","No eligible qualified lead is available. Qualify a lead before creating a quote.","error");
      $("create-submit").disabled = !eligible.length;
      updateLeadPreview();
    } catch (error) {
      message("create-message", "Unable to load qualified leads: " + issue(error), "error");
    }
  }
  function updateLeadPreview() {
    const l = qualified.find(row => row.id === $("qualified-lead").value);
    $("lead-preview").textContent = l
      ? "The client details will be copied from this lead by the database. Review the proposal scope in the new draft."
      : "Only qualified leads can be quoted.";
  }
  async function createQuote(event) {
    event.preventDefault();
    if (!authorized || createBusy) return;
    const lead = qualified.find(l => l.id === $("qualified-lead").value);
    if (!lead || (revisionOf && revisionOf.lead_id !== lead.id)) {
      message("create-message","Select an eligible qualified lead.","error"); return;
    }
    const payload = {lead_id: lead.id, status:"draft"};
    const title = $("new-title").value.trim();
    if (title) payload.title = title;
    if (revisionOf) payload.supersedes_quote_id = revisionOf.id;
    createBusy = true;
    $("create-submit").disabled = true;
    try {
      const quote = dataOrThrow(await client.from("client_quotes").insert(payload)
        .select("id,quote_number").single());
      createDialog.close();
      await loadQuotes();
      message("dashboard-message", quote.quote_number + " created successfully.", "success");
      await openQuote(quote.id);
    } catch (error) {
      message("create-message", "Quote could not be created: " + issue(error), "error");
    } finally {
      createBusy = false;
      $("create-submit").disabled = false;
    }
  }

  async function fetchDetail(id) {
    const [q, items, tot, activity] = await Promise.all([
      client.from("client_quotes").select("*,client_leads(lead_number)").eq("id",id).single(),
      allRows(() => client.from("quote_items").select("*").eq("quote_id",id).order("sort_order").order("id")),
      client.from("piws_quote_totals").select("*").eq("quote_id",id).single(),
      allRows(() => client.from("quote_activity_history").select("*").eq("quote_id",id).order("created_at",{ascending:false}).order("id"))
    ]);
    const fresh = dataOrThrow(q);
    const totals = dataOrThrow(tot);
    return {q:fresh,items,totals,activity};
  }
  async function openQuote(id) {
    if (!authorized || openBusy || detailBusy) return;
    openBusy = true;
    try {
      const info = await fetchDetail(id);
      active = info.q;
      activeItems = info.items;
      renderDetails(info);
      if (!detailDialog.open) detailDialog.showModal();
      detailDialog.scrollTop = 0;
      message("detail-message","");
    } catch (error) {
      message("dashboard-message","Unable to open quote: " + issue(error),"error");
    } finally { openBusy = false; }
  }
  function renderDetails(info) {
    active = info.q;
    activeItems = info.items;
    const isDraft = active.status === "draft";
    $("detail-ref").textContent = active.quote_number;
    $("detail-heading").textContent = active.title;
    const badge = $("detail-status");
    badge.textContent = words(active.status);
    badge.dataset.status = active.status;
    const summary = $("client-summary");
    summary.replaceChildren();
    const facts = [
      ["Linked lead", active.client_leads?.lead_number], ["Client / organization", active.client_business_name],
      ["Contact name",active.client_contact_name], ["Email",active.client_email],
      ["Phone / WhatsApp",[active.client_phone,active.client_whatsapp].filter(Boolean).join(" / ")],
      ["Location",[active.client_city,active.client_state,active.client_country].filter(Boolean).join(", ")],
      ["Created",formatDate(active.created_at)],["Quote number",active.quote_number]
    ];
    for (const [label,val] of facts) {
      const cell = el("div"); cell.append(el("dt",label),el("dd",present(val))); summary.append(cell);
    }
    $("details-help").textContent = isDraft
      ? "Save the scope, deliverables, timeline and validity before approval."
      : "The commercial details are locked. Use workflow actions to change status or prepare a new revision.";
    for (const [id,key] of Object.entries(formMap)) {
      const input = $(id);
      input.value = active[key] ?? "";
      input.readOnly = !isDraft;
    }
    $("save-details").hidden = !isDraft;
    formBaseline = formFingerprint();
    $("item-form").hidden = !isDraft;
    resetItemForm();
    renderItems(info.items,isDraft);
    renderTotals(info.totals);
    renderActivity(info.activity);
    renderWorkflow();
  }
  function formFingerprint() {
    return JSON.stringify(Object.keys(formMap).map(id => $(id).value));
  }
  function detailsDirty() { return active?.status === "draft" && formFingerprint() !== formBaseline; }
  function itemDirty() { return active?.status === "draft" && (editItemId || $("item-description").value.trim() || $("item-price").value.trim()); }
  async function reloadDetail(note) {
    const oldId = active.id;
    const info = await fetchDetail(oldId);
    renderDetails(info);
    await loadQuotes();
    message("detail-message",note,"success");
  }
  function setDetailBusy(value) {
    detailBusy = value;
    detailDialog.setAttribute("aria-busy",String(value));
    for (const b of detailDialog.querySelectorAll("button")) b.disabled = value;
  }
  async function detailAction(action,onSuccess) {
    if (!authorized || !active || detailBusy) return;
    setDetailBusy(true);
    message("detail-message","");
    try {
      await action();
      try { await reloadDetail(onSuccess); }
      catch (error) {
        message("detail-message","The database operation succeeded, but reloading failed: "+issue(error)+
          ". Close and reopen this quote before making more changes.","error");
        // Avoid acting on stale data if a refresh fails.
        active = null;
      }
    } catch (error) {
      message("detail-message",issue(error),"error");
    } finally { setDetailBusy(false); }
  }
  function requireCleanDetails() {
    if (detailsDirty()) {
      message("detail-message","Please save the changed quote details first.","error"); return false;
    }
    return true;
  }
  async function saveDetails(e) {
    e.preventDefault();
    if (!active || active.status !== "draft" || detailBusy) return;
    if (itemDirty()) { message("detail-message","Add or cancel the unsaved line item before saving details.","error"); return; }
    const payload = {};
    for (const [id,key] of Object.entries(formMap)) {
      let v = $(id).value.trim();
      if (["discount_amount","tax_amount"].includes(key)) {
        v = v === "" ? 0 : Number(v);
        if (!Number.isFinite(v) || v < 0) {message("detail-message","Enter valid nonnegative amounts.","error");return;}
      } else if (["valid_until","tax_note","private_notes"].includes(key)) v = v || null;
      payload[key] = v;
    }
    if (!payload.title) {message("detail-message","Enter a project title.","error");return;}
    const id = active.id, updated = active.updated_at;
    await detailAction(async () => {
      const result = dataOrThrow(await client.from("client_quotes").update(payload)
        .eq("id",id).eq("status","draft").eq("updated_at",updated).select("id").maybeSingle());
      if (!result) throw new Error("This quote may have changed. Close and reopen it before saving again.");
    },"Quote details saved.");
  }

  function resetItemForm() {
    editItemId = null;
    $("item-description").value="";
    $("item-qty").value="1";
    $("item-price").value="";
    $("save-item").textContent="+ Add Item";
    $("cancel-item-edit").hidden=true;
    updatePreview();
  }
  function updatePreview() {
    const qty = Number($("item-qty").value || 0), price = Number($("item-price").value || 0);
    $("item-preview").textContent = asMoney(qty * price);
  }
  function renderItems(items,editable) {
    const list = $("items-list");
    list.replaceChildren();
    if (!items.length) {list.append(el("p","No quotation items yet.","quote-empty"));return;}
    for (const item of items) {
      const card = el("article",null,"quote-line-item");
      const left = el("div");
      left.append(el("h4",item.description),el("span",present(item.quantity)+" × "+asMoney(item.unit_price),"quote-muted"));
      if(editable) {
        const actions = el("div",null,"quotes-actions");
        actions.append(button("Edit","admin-secondary-button",()=>startEdit(item)),
          button("Remove","admin-danger-button",()=>removeItem(item)));
        left.append(actions);
      }
      card.append(left,el("strong",asMoney(item.line_total),"quote-line-price"));list.append(card);
    }
  }
  function startEdit(item) {
    if (!active || active.status !== "draft" || detailBusy || !requireCleanDetails()) return;
    if (itemDirty() && !confirm("Discard the unsaved line item changes?")) return;
    editItemId = item.id;
    $("item-description").value = item.description;
    $("item-qty").value = item.quantity;
    $("item-price").value = item.unit_price;
    $("save-item").textContent = "Save Item Changes";
    $("cancel-item-edit").hidden = false;
    updatePreview();
    $("item-description").focus();
  }
  async function saveItem(e) {
    e.preventDefault();
    if (!active || active.status !== "draft" || detailBusy || !requireCleanDetails()) return;
    const description = $("item-description").value.trim();
    const quantity = Number($("item-qty").value), unitPrice = Number($("item-price").value);
    if (!description || !Number.isFinite(quantity) || quantity <= 0 ||
      $("item-price").value.trim() === "" || !Number.isFinite(unitPrice) || unitPrice < 0) {
      message("detail-message","Enter a service, positive quantity and nonnegative unit price.","error"); return;
    }
    const id = active.id, itemId = editItemId;
    const maxOrder = activeItems.reduce((n,i)=>Math.max(n,Number(i.sort_order)||0),0);
    await detailAction(async () => {
      const payload = {description,quantity,unit_price:unitPrice};
      const result = itemId
        ? await client.from("quote_items").update(payload).eq("id",itemId).eq("quote_id",id).select("id").maybeSingle()
        : await client.from("quote_items").insert({...payload,quote_id:id,sort_order:maxOrder+1}).select("id").single();
      if (!dataOrThrow(result)) throw new Error("The item could not be saved. Reload the quotation.");
    },itemId ? "Item updated." : "Item added.");
  }
  async function removeItem(item) {
    if (!active || active.status !== "draft" || detailBusy || !requireCleanDetails()) return;
    if (itemDirty()) {message("detail-message","Save or cancel the item being edited first.","error");return;}
    if (!confirm("Remove this line item from the draft quote?")) return;
    const quoteId=active.id;
    await detailAction(async ()=>{
      const result = dataOrThrow(await client.from("quote_items").delete().eq("id",item.id)
        .eq("quote_id",quoteId).select("id").maybeSingle());
      if(!result) throw new Error("The item was not removed. Reload the quotation.");
    },"Draft item removed.");
  }
  function renderTotals(totals) {
    const container = $("quote-totals");
    container.replaceChildren();
    for(const [label,value] of [["Subtotal",totals.subtotal],["Discount",totals.discount_amount],["Tax amount",totals.tax_amount],["Quote total",totals.total]]) {
      const holder=el("div",null,label==="Quote total"?"quote-grand-total":"");
      holder.append(el("dt",label),el("dd",asMoney(value)));container.append(holder);
    }
  }
  function renderActivity(activity) {
    const cont=$("activity-list");cont.replaceChildren();
    if(!activity.length){cont.append(el("p","No recorded activity.","quote-empty"));return;}
    for(const a of activity) {
      const entry=el("article",null,"quote-activity");
      entry.append(el("h4",labelEvents[a.event_type]||present(a.event_type)));
      const actor = a.created_by===currentUser.id ? administratorName : "PIWS Administrator ("+String(a.created_by||"").slice(0,8)+")";
      entry.append(el("span",formatDate(a.created_at)+" • "+actor,"quote-muted"));
      if(a.old_status && a.new_status) entry.append(el("p",words(a.old_status)+" → "+words(a.new_status)));
      if(a.event_note) entry.append(el("p",a.event_note));
      cont.append(entry);
    }
  }
  function renderWorkflow() {
    const actions=$("workflow-actions");actions.replaceChildren();
    if (["approved","sent","accepted"].includes(active.status)) {
      const preview = el("a", "Preview / Save PDF", "admin-secondary-button");
      preview.href = "quote-document.html?id=" + encodeURIComponent(active.id);
      preview.target = "_blank";
      preview.rel = "noopener noreferrer";
      preview.addEventListener("click", event => { if (detailBusy || !authorized) event.preventDefault(); });
      actions.append(preview);
    }
    $("workflow-help").textContent = active.status === "draft" ?
      "Save complete details, a validity date and positive itemized totals before approving." :
      active.status === "approved" ? "The quotation is approved internally. Record Sent only after actual delivery." :
      active.status === "sent" ? "Record the client's actual response when received." : "This quotation is closed.";
    for(const [next,label] of transitions[active.status]||[]) {
      const style = ["cancelled","declined","expired"].includes(next) ? "admin-danger-button" :
        next==="draft" ? "admin-secondary-button" : "admin-primary-button admin-inline-button";
      actions.append(button(label,style,()=>changeStatus(next)));
    }
    if(active.status!=="draft") actions.append(button("New Linked Revision","admin-secondary-button",()=>{
      if(detailBusy)return; const revision=active; detailDialog.close(); showCreate(revision);
    }));
  }
  async function changeStatus(next) {
    if(!active || detailBusy || !requireCleanDetails())return;
    if(itemDirty()){message("detail-message","Save or cancel the unsaved item before changing status.","error");return;}
    if(!(transitions[active.status]||[]).some(x=>x[0]===next))return;
    const prompts={
      approved:"Approve this quotation internally? Confirm the proposed scope and prices are correct.",
      sent:"Record this as Sent? This does NOT send a document or email.",
      accepted:"Record that the client accepted this quote? This is not a contract or payment.",
      declined:"Record that the client declined the quotation?",
      expired:"Mark this quotation as expired?",
      cancelled:"Cancel this quotation? Its history is retained.",
      draft:"Return the unsent approved quote to Draft for editing?"
    };
    if(!confirm(prompts[next]||"Update quotation status?"))return;
    const id=active.id, old=active.status, version=active.updated_at;
    await detailAction(async ()=>{
      const row=dataOrThrow(await client.from("client_quotes").update({status:next}).eq("id",id)
        .eq("status",old).eq("updated_at",version).select("id").maybeSingle());
      if(!row)throw new Error("The status did not change. Reload the quotation before retrying.");
    },"Quotation status updated to "+words(next)+".");
  }
  function closeDetail() {
    if(detailBusy)return;
    if((detailsDirty()||itemDirty())&&!confirm("Discard unsaved changes?"))return;
    detailDialog.close();
  }
  function closeCreate(){if(!createBusy)createDialog.close();}

  $("new-quote").addEventListener("click",()=>showCreate());
  $("refresh-quotes").addEventListener("click",loadQuotes);
  $("quote-search").addEventListener("input",renderQuotes);
  $("status-filter").addEventListener("change",renderQuotes);
  $("qualified-lead").addEventListener("change",updateLeadPreview);
  $("create-form").addEventListener("submit",createQuote);
  $("close-create").addEventListener("click",closeCreate);
  $("cancel-create").addEventListener("click",closeCreate);
  createDialog.addEventListener("cancel",e=>{e.preventDefault();closeCreate();});
  $("details-form").addEventListener("submit",saveDetails);
  $("item-form").addEventListener("submit",saveItem);
  $("item-qty").addEventListener("input",updatePreview);
  $("item-price").addEventListener("input",updatePreview);
  $("cancel-item-edit").addEventListener("click",resetItemForm);
  $("close-detail").addEventListener("click",closeDetail);
  detailDialog.addEventListener("cancel",e=>{e.preventDefault();closeDetail();});
  $("logout-button").addEventListener("click",()=>signOut("","global"));
  window.addEventListener("pagehide",()=>{app.hidden=true;});
  window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
  initialize();
})();
