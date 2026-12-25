(() => {
  "use strict";
  const key = "piws-employee-last-activity-v1";
  const idleMs = 30 * 60 * 1000;
  const warnMs = 2 * 60 * 1000;
  function create({storage,onExpire}) {
    const dialog = document.getElementById("idle-warning");
    const stay = document.getElementById("idle-stay");
    const leave = document.getElementById("idle-signout");
    const count = document.getElementById("idle-countdown");
    if (!dialog || !stay || !leave || !count) throw Error("Idle controls unavailable");
    let running=false, last=0, persisted=0, interval=null, warned=false;
    function hide() {
      warned=false;
      if(dialog.open) dialog.close();
    }
    function stop(clear=false) {
      running=false;
      if(interval !== null) { window.clearInterval(interval); interval=null; }
      hide();
      if(clear) {
        try { storage.removeItem(key); } catch (_) { return false; }
      }
      return true;
    }
    function expire(reason="idle") {
      if(!running) return;
      stop(false);
      onExpire(reason);
    }
    function check() {
      if(!running) return true;
      const now=Date.now(), remaining=idleMs-(now-last);
      if(now<last || remaining<=0) { expire();return false; }
      if(remaining<=warnMs) {
        const seconds=Math.ceil(remaining/1000);
        count.textContent=Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
        if(!warned) {
          warned=true;
          try { dialog.showModal(); stay.focus(); } catch (_) { expire("unavailable");return false; }
        }
      }
      return true;
    }
    function persist(force=false) {
      if(!running) return false;
      if(!force && last-persisted<1000) return true;
      try { storage.setItem(key,String(last));persisted=last;return true; }
      catch (_) { expire("unavailable");return false; }
    }
    function start(fresh=false) {
      if(running && !fresh) return check();
      if(running) stop(false);
      let raw;
      running=true;
      try { raw=storage.getItem(key); } catch (_) { expire("unavailable");return false; }
      last=fresh || raw===null ? Date.now() : Number(raw);
      persisted=0;
      if(!Number.isSafeInteger(last) || last<=0) { expire("unavailable");return false; }
      if(!check() || !persist(true)) return false;
      interval=window.setInterval(check,1000);
      return true;
    }
    function activity(event) {
      if(!running || event.isTrusted!==true || document.visibilityState!=="visible") return;
      if(!check() || warned) return; // Only Stay signed in dismisses an active warning.
      last=Date.now();persist();
    }
    stay.addEventListener("click",event=>{
      if(event.isTrusted!==true || !running || !check()) return;
      last=Date.now();
      if(persist(true)) hide();
    });
    leave.addEventListener("click",()=>expire("manual"));
    dialog.addEventListener("cancel",event=>event.preventDefault());
    // Only real input counts. Network polling, focus changes, theme auto-updates,
    // window visibility and programmatic events never extend a session.
    ["pointerdown","pointermove","keydown","wheel","touchstart","touchmove"].forEach(type=>
      document.addEventListener(type,activity,{capture:true,passive:true}));
    document.addEventListener("visibilitychange",()=>{if(running)check();});
    window.addEventListener("focus",()=>{if(running)check();});
    window.addEventListener("pagehide",()=>{if(running)persist(true);});
    window.addEventListener("pageshow",()=>{if(running)check();});
    return Object.freeze({start,check,stop});
  }
  // Limit sign-out waiting; all callers immediately hide private data.
  async function signOut(client,storage,storageKey) {
    let clean=true, timeout;
    // Stop background token refresh best-effort without blocking sign-out.
    try { Promise.resolve(client.auth.stopAutoRefresh?.()).catch(()=>{}); } catch (_) {}
    try {
      const result=await Promise.race([client.auth.signOut({scope:"local"}),
        new Promise((_,reject)=>{timeout=window.setTimeout(()=>reject(Error("Sign-out timeout")),8000);})]);
      if(result?.error) clean=false;
    } catch (_) { clean=false; }
    finally { window.clearTimeout(timeout); }
    try { storage.removeItem(storageKey); } catch (_) { clean=false; }
    try { storage.removeItem(key); } catch (_) { clean=false; }
    return clean;
  }
  window.PIWSIdleSession=Object.freeze({create,signOut});
})();
