/* PIWS Step 12E.4.4C — authorize administrator membership before navigation. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const loginView = $("login-view"), forgotView = $("forgot-view"), passwordView = $("password-view"), configErrorView = $("config-error-view");
  const loginForm = $("login-form"), forgotForm = $("forgot-form"), passwordForm = $("password-form");
  const loginMessage = $("login-message"), forgotMessage = $("forgot-message"), passwordMessage = $("password-message");
  const loginButton = $("login-button"), forgotButton = $("forgot-button"), passwordButton = $("password-button");
  let client, passwordUserId = null;
  const messages = {
    unauthorized: "Access denied. This portal is reserved for authorized PIWS administrators.",
    unavailable: "Administrator access could not be verified. Please try again.",
    session: "Your administrator session ended. Please sign in again.",
    idle: "Your session expired due to inactivity. Please sign in again."
  };
  const configured = () => Boolean(window.supabase?.createClient && window.PIWSAdminAccess &&
    window.PIWS_SUPABASE_URL && window.PIWS_SUPABASE_PUBLISHABLE_KEY &&
    !window.PIWS_SUPABASE_URL.includes("YOUR_") && !window.PIWS_SUPABASE_PUBLISHABLE_KEY.includes("YOUR_"));
  function showView(view) { [loginView,forgotView,passwordView,configErrorView].forEach(item => { item.hidden = item !== view; }); }
  function showMessage(el, message, type = "info") { el.textContent = message; el.className = "admin-message show " + type; }
  function clearMessage(el) { el.textContent = ""; el.className = "admin-message"; }
  function busy(button, active, pending, normal) { button.disabled = active; button.textContent = active ? pending : normal; }
  function cleanUrl() { history.replaceState({}, document.title, location.pathname); }
  function showLoginReason(reason) {
    showView(loginView);
    if (Object.hasOwn(messages,reason)) showMessage(loginMessage,messages[reason],"error");
  }
  async function rejectAccess(check, expectedUserId) {
    passwordUserId = null; loginForm.password.value = ""; passwordForm.reset(); cleanUrl();
    showLoginReason(check.reason || "unavailable");
    await window.PIWSAdminAccess.clearRejectedSession(client,expectedUserId);
  }
  async function openDashboard(expectedUserId) {
    const check = await window.PIWSAdminAccess.check(client,expectedUserId);
    if (!check.data) { await rejectAccess(check,expectedUserId); return false; }
    location.replace("dashboard.html"); return true;
  }
  function configurePasswordView(type) {
    if (type === "recovery") {
      $("password-view-label").textContent = "Password Recovery";
      $("password-view-title").textContent = "Create a new password";
      $("password-view-help").textContent = "Choose a new strong password for your PIWS administrator account.";
    } else {
      $("password-view-label").textContent = "First-Time Account Setup";
      $("password-view-title").textContent = "Create your admin password";
      $("password-view-help").textContent = "Your invitation was accepted. Choose a strong password to finish setting up your PIWS administrator account.";
    }
  }
  function wireEvents() {
    loginForm.addEventListener("submit", async event => {
      event.preventDefault(); if (loginButton.disabled) return;
      clearMessage(loginMessage); busy(loginButton,true,"Signing In…","Sign In");
      try {
        const {data,error} = await client.auth.signInWithPassword({
          email:loginForm.email.value.trim().toLowerCase(),password:loginForm.password.value
        });
        loginForm.password.value = "";
        if (error || !data?.user?.id || data.session?.user?.id !== data.user.id) {
          showMessage(loginMessage,"Sign in failed. Check your email and password. If this is your first time, complete the Supabase invitation first.","error");
          return;
        }
        showMessage(loginMessage,"Verifying administrator access…");
        await openDashboard(data.user.id);
      } catch (_) {
        loginForm.password.value = ""; showMessage(loginMessage,messages.unavailable,"error");
      } finally { busy(loginButton,false,"Signing In…","Sign In"); }
    });
    $("show-forgot-password").addEventListener("click",()=>{ clearMessage(forgotMessage); showView(forgotView); });
    $("back-to-login").addEventListener("click",()=>{ clearMessage(loginMessage); showView(loginView); });
    forgotForm.addEventListener("submit",async event=>{
      event.preventDefault(); if (forgotButton.disabled) return;
      clearMessage(forgotMessage); busy(forgotButton,true,"Sending…","Send Reset Link");
      try {
        const {error} = await client.auth.resetPasswordForEmail(forgotForm.email.value.trim().toLowerCase(),{redirectTo:location.origin+"/admin/"});
        if (error) throw error;
        showMessage(forgotMessage,"Password reset email sent. Check your PIWS inbox and follow the secure link.","success");
      } catch (_) { showMessage(forgotMessage,"We could not send the reset email. Please try again.","error"); }
      finally { busy(forgotButton,false,"Sending…","Send Reset Link"); }
    });
    passwordForm.addEventListener("submit",async event=>{
      event.preventDefault(); if (passwordButton.disabled || !passwordUserId) return;
      clearMessage(passwordMessage);
      const password = $("new-password").value, confirm = $("confirm-password").value;
      if (password.length<10) { showMessage(passwordMessage,"Use a password with at least 10 characters.","error"); return; }
      if (password!==confirm) { showMessage(passwordMessage,"The two passwords do not match.","error"); return; }
      busy(passwordButton,true,"Saving…","Save Password");
      try {
        const expectedUserId = passwordUserId;
        const check = await window.PIWSAdminAccess.check(client,expectedUserId);
        if (!check.data) { await rejectAccess(check,expectedUserId); return; }
        const {error} = await client.auth.updateUser({password});
        if (error) throw error;
        passwordForm.reset(); cleanUrl();
        showMessage(passwordMessage,"Password saved. Verifying administrator access…","success");
        await openDashboard(expectedUserId);
      } catch (_) {
        showMessage(passwordMessage,"The password operation could not be confirmed. Please sign in again or request a new link.","error");
      } finally { busy(passwordButton,false,"Saving…","Save Password"); }
    });
  }
  async function initialize() {
    if (!configured()) { showView(configErrorView); return; }
    // Capture incoming callback type before SDK URL cleanup.
    const hash = new URLSearchParams(location.hash.replace(/^#/,"")), query = new URLSearchParams(location.search);
    const type = hash.get("type") || query.get("type") || "";
    const callback = type==="invite" || type==="recovery" || hash.has("access_token") || query.has("code");
    client=window.supabase.createClient(window.PIWS_SUPABASE_URL,window.PIWS_SUPABASE_PUBLISHABLE_KEY,{auth:{detectSessionInUrl:true,persistSession:true,autoRefreshToken:true}});
    wireEvents();
    // SDK handles callback detection/exchange. Session existence alone isn't authorization.
    try {
      const {data,error}=await client.auth.getSession(), userId=data?.session?.user?.id;
      if (error || !userId) {
        cleanUrl();
        if (callback) showMessage(loginMessage,"This invitation or recovery link could not be verified. Request a new link.","error");
        else if (query.has("reason")) showLoginReason(query.get("reason"));
        else if (error) showLoginReason("unavailable");
        else showView(loginView);
      } else if (callback) {
        const check=await window.PIWSAdminAccess.check(client,userId);
        if(!check.data) await rejectAccess(check,userId);
        else { passwordUserId=userId; configurePasswordView(type==="recovery"?"recovery":"invite"); cleanUrl(); showView(passwordView); }
      } else {
        showMessage(loginMessage,"Verifying administrator access…");
        await openDashboard(userId);
      }
    } catch (_) { cleanUrl(); showLoginReason("unavailable"); }
    finally { loginButton.disabled=false; forgotButton.disabled=false; passwordButton.disabled=!passwordUserId; }
  }
  initialize().catch(()=>{showView(loginView);showMessage(loginMessage,messages.unavailable,"error");});
})();
