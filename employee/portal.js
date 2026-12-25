(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const views = ["checking", "login", "verified", "unavailable"];
  const storageKey = "piws-employee-auth-v1";
  const loginForm = $("login-form");
  const password = $("password");
  const email = $("email");
  let client, storage, idle, expiring=false, sessionLocked=false, busy = false, signedIn = false, epoch = 0;

  function show(id) {
    views.forEach(v => { $(v).hidden = v !== id; });
  }
  function clearProfile() {
    ["greeting","employee-number","work-email","job-title"].forEach(id => { $(id).textContent = ""; });
  }
  function message(text = "") {
    $("login-message").textContent = text;
    $("login-message").hidden = !text;
  }
  function clearPassword() {
    password.value = "";
    password.type = "password";
    $("toggle-password").textContent = "Show";
    $("toggle-password").setAttribute("aria-pressed", "false");
  }
  function showLogin(text = "") {
    signedIn = false;
    clearProfile();
    clearPassword();
    message(text);
    show("login");
  }
  function setBusy(on) {
    busy = on;
    $("login-submit").disabled = on;
    $("refresh").disabled = on;
    $("signout").disabled = on;
    email.disabled = on;
    password.disabled = on;
    $("toggle-password").disabled = on;
  }
  function configuration() {
    const url = new URL(window.PIWS_SUPABASE_URL);
    const key = String(window.PIWS_SUPABASE_PUBLISHABLE_KEY || "");
    // Match the existing PIWS browser config and reject secret/service-role keys.
    if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co") ||
        url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
        !key.startsWith("sb_publishable_") || key.length < 20) {
      throw new Error("Invalid browser configuration");
    }
    return { url: url.origin, key };
  }
  async function signOutLocal() {
    ++epoch;
    signedIn = false;
    clearProfile();
    clearPassword();
    idle?.stop(false);
    return window.PIWSIdleSession.signOut(client,storage,storageKey);
  }
  async function expireSession(reason) {
    if(expiring) return;
    expiring=true;setBusy(true);show("checking");
    const clean=await signOutLocal();
    email.value="";
    if(clean) {
      showLogin(reason==="idle" ? "You were signed out after 30 minutes of inactivity. Please sign in again." : "Please sign in again.");
    } else {
      sessionLocked=true;
      $("unavailable-heading").textContent="Sign-out not confirmed";
      $("unavailable-message").textContent="Employee access is locked. Server sign-out could not be confirmed. Close this tab before leaving the device unattended.";
      $("retry").hidden=true;
      show("unavailable");
    }
    expiring=false;setBusy(false);
  }
  function validateProfile(p, user) {
    return !!p && typeof p === "object" && !Array.isArray(p) &&
      ["employee_id","employee_number","full_name","job_title","work_email","role_slug"]
        .every(k => typeof p[k] === "string" && p[k].trim().length > 0) &&
      p.employment_status === "active" &&
      p.role_slug === "business-development-client-acquisition-executive" &&
      typeof user.email === "string" &&
      p.work_email.trim().toLowerCase() === user.email.trim().toLowerCase();
  }
  async function verifyEmployee() {
    const stamp = epoch;
    // No protected profile is shown until Supabase validates the session
    // and the server-side staff RPC independently accepts the employee.
    clearProfile();
    show("checking");
    const { data: verified, error: userError } = await client.auth.getUser();
    if (stamp !== epoch) return false;
    if (userError || !verified?.user) throw new Error("Session not verified");
    const { data: profile, error: profileError } = await client.rpc("piws_staff_my_profile");
    if (stamp !== epoch || !idle.check()) return false;
    if (profileError || !validateProfile(profile, verified.user)) throw new Error("Staff access denied");
    $("greeting").textContent = "Welcome, " + profile.full_name + ".";
    $("employee-number").textContent = profile.employee_number;
    $("work-email").textContent = profile.work_email;
    $("job-title").textContent = profile.job_title;
    signedIn = true;
    show("verified");
    return true;
  }
  async function recheck() {
    if (busy || !signedIn || !idle.check()) return;
    setBusy(true);
    try { await verifyEmployee(); }
    catch (_) {
      await signOutLocal();
      showLogin("Employee access could not be verified. Sign in again or contact PIWS management.");
    } finally { setBusy(false); }
  }
  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || expiring || sessionLocked || !client) return;
    const credential = email.value.trim().toLowerCase();
    const entered = password.value;
    clearPassword();
    message("");
    if (!credential || !entered) { message("Enter your company email and password."); return; }
    setBusy(true);
    try {
      const { data, error } = await client.auth.signInWithPassword({ email: credential, password: entered });
      if (error || !data?.session) throw new Error("Credentials not verified");
      if(idle.start(true))await verifyEmployee();
    } catch (_) {
      await signOutLocal();
      showLogin("Unable to sign in with these credentials or employee access is not authorized. Please check your details or contact PIWS management.");
    } finally { setBusy(false); }
  });
  $("toggle-password").addEventListener("click", () => {
    const showing = password.type !== "password";
    password.type = showing ? "password" : "text";
    $("toggle-password").textContent = showing ? "Show" : "Hide";
    $("toggle-password").setAttribute("aria-pressed", String(!showing));
  });
  $("signout").addEventListener("click", async () => {
    if (busy || expiring || sessionLocked || !client) return;
    setBusy(true);
    show("checking");
    const complete = await signOutLocal();
    email.value = "";
    showLogin(complete ? "" : "Local session cleared. Server sign-out could not be confirmed. Close this tab.");
    setBusy(false);
  });
  $("refresh").addEventListener("click", recheck);
  $("retry").addEventListener("click", () => location.reload());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") recheck();
  });
  // Recheck BFCache restores; don't restore a previously displayed profile.
  window.addEventListener("pagehide", () => {
    clearPassword();
    if (signedIn) { clearProfile(); show("checking"); }
  });
  window.addEventListener("pageshow", event => { if (event.persisted) recheck(); });
  window.setInterval(() => { if (document.visibilityState === "visible") recheck(); }, 60000);

  async function init() {
    setBusy(true);
    try {
      const config = configuration();
      if (!window.supabase?.createClient) throw new Error("Client missing");
      storage = window.sessionStorage;
      // Fail closed if sessionStorage is unavailable. Never use the admin storage key.
      const probeKey = storageKey + "-probe";
      storage.setItem(probeKey,"1");
      storage.removeItem(probeKey);
      client = window.supabase.createClient(config.url, config.key, { auth: {
        storage, storageKey, persistSession: true, autoRefreshToken: true,
        detectSessionInUrl: false
      }});
      idle=window.PIWSIdleSession.create({storage,onExpire:expireSession});
      client.auth.onAuthStateChange(event => {
        // Avoid async SDK calls inside the auth-state callback.
        if (event === "SIGNED_OUT") {
          ++epoch;idle.stop(true);
          if(!expiring&&!sessionLocked)showLogin();
        }
      });
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (data?.session) {
        try { if(idle.start())await verifyEmployee(); }
        catch (_) { await signOutLocal(); showLogin("Employee access could not be verified. Please sign in again."); }
      } else { idle.stop(true);showLogin(new URLSearchParams(location.search).get("reason")==="idle"?"You were signed out after 30 minutes of inactivity. Please sign in again.":""); }
    } catch (_) {
      clearProfile();
      show("unavailable");
    } finally { setBusy(false); }
  }
  init();
})();
