(() => {
  "use strict";

  const loginView=document.getElementById("login-view"),forgotView=document.getElementById("forgot-view"),passwordView=document.getElementById("password-view"),configErrorView=document.getElementById("config-error-view");
  const loginForm=document.getElementById("login-form"),forgotForm=document.getElementById("forgot-form"),passwordForm=document.getElementById("password-form");
  const loginMessage=document.getElementById("login-message"),forgotMessage=document.getElementById("forgot-message"),passwordMessage=document.getElementById("password-message");
  const loginButton=document.getElementById("login-button"),forgotButton=document.getElementById("forgot-button"),passwordButton=document.getElementById("password-button");
  const showForgotButton=document.getElementById("show-forgot-password"),backToLoginButton=document.getElementById("back-to-login");
  const passwordViewLabel=document.getElementById("password-view-label"),passwordViewTitle=document.getElementById("password-view-title"),passwordViewHelp=document.getElementById("password-view-help");

  function configured(){return Boolean(window.PIWS_SUPABASE_URL&&window.PIWS_SUPABASE_PUBLISHABLE_KEY&&!window.PIWS_SUPABASE_URL.includes("YOUR_")&&!window.PIWS_SUPABASE_PUBLISHABLE_KEY.includes("YOUR_"));}
  function showView(view){[loginView,forgotView,passwordView,configErrorView].forEach(item=>{item.hidden=item!==view;});}
  function showMessage(el,text,type="info"){el.textContent=text;el.className=`admin-message show ${type}`;}
  function clearMessage(el){el.textContent="";el.className="admin-message";}
  function busy(btn,on,busyText,normalText){btn.disabled=on;btn.textContent=on?busyText:normalText;}
  function callbackType(){const h=new URLSearchParams(location.hash.replace(/^#/,""));const s=new URLSearchParams(location.search);return h.get("type")||s.get("type")||"";}
  function configurePasswordView(type){if(type==="recovery"){passwordViewLabel.textContent="Password Recovery";passwordViewTitle.textContent="Create a new password";passwordViewHelp.textContent="Choose a new strong password for your PIWS administrator account.";}else{passwordViewLabel.textContent="First-Time Account Setup";passwordViewTitle.textContent="Create your admin password";passwordViewHelp.textContent="Your invitation was accepted. Choose a strong password to finish setting up your PIWS administrator account.";}}

  async function initialize(){
    if(!configured()){showView(configErrorView);return;}
    const client=window.supabase.createClient(window.PIWS_SUPABASE_URL,window.PIWS_SUPABASE_PUBLISHABLE_KEY,{auth:{detectSessionInUrl:true,persistSession:true,autoRefreshToken:true}});
    const type=callbackType();
    const search=new URLSearchParams(location.search);const code=search.get("code");
    if(code){try{await client.auth.exchangeCodeForSession(code);}catch(e){console.error("PIWS auth code exchange error:",e);}}
    await new Promise(r=>setTimeout(r,120));
    const {data:{session}}=await client.auth.getSession();
    if(type==="invite"||type==="recovery"){configurePasswordView(type);showView(passwordView);}
    else if(session&&(location.hash.includes("access_token=")||code)){configurePasswordView("invite");showView(passwordView);}
    else if(session){location.replace("dashboard.html");return;}
    else showView(loginView);

    loginForm.addEventListener("submit",async e=>{e.preventDefault();clearMessage(loginMessage);busy(loginButton,true,"Signing In…","Sign In");try{const {error}=await client.auth.signInWithPassword({email:loginForm.email.value.trim().toLowerCase(),password:loginForm.password.value});if(error)throw error;location.replace("dashboard.html");}catch(err){console.error(err);showMessage(loginMessage,"Sign in failed. Check your email and password. If this is your first time, complete the Supabase invitation first.","error");}finally{busy(loginButton,false,"Signing In…","Sign In");}});
    showForgotButton.addEventListener("click",()=>{clearMessage(forgotMessage);showView(forgotView);});
    backToLoginButton.addEventListener("click",()=>{clearMessage(loginMessage);showView(loginView);});
    forgotForm.addEventListener("submit",async e=>{e.preventDefault();clearMessage(forgotMessage);busy(forgotButton,true,"Sending…","Send Reset Link");try{const redirectTo=`${location.origin}/admin/`;const {error}=await client.auth.resetPasswordForEmail(forgotForm.email.value.trim().toLowerCase(),{redirectTo});if(error)throw error;showMessage(forgotMessage,"Password reset email sent. Check your PIWS inbox and follow the secure link.","success");}catch(err){console.error(err);showMessage(forgotMessage,"We could not send the reset email. Please try again.","error");}finally{busy(forgotButton,false,"Sending…","Send Reset Link");}});
    passwordForm.addEventListener("submit",async e=>{e.preventDefault();clearMessage(passwordMessage);const p=document.getElementById("new-password").value,c=document.getElementById("confirm-password").value;if(p.length<10){showMessage(passwordMessage,"Use a password with at least 10 characters.","error");return;}if(p!==c){showMessage(passwordMessage,"The two passwords do not match.","error");return;}busy(passwordButton,true,"Saving…","Save Password");try{const {error}=await client.auth.updateUser({password:p});if(error)throw error;showMessage(passwordMessage,"Password saved successfully. Opening your PIWS dashboard…","success");history.replaceState({},document.title,`${location.origin}/admin/`);setTimeout(()=>location.replace("dashboard.html"),700);}catch(err){console.error(err);showMessage(passwordMessage,"We could not save the new password. The invitation or recovery link may have expired. Request a new link and try again.","error");}finally{busy(passwordButton,false,"Saving…","Save Password");}});
  }
  initialize();
})();
