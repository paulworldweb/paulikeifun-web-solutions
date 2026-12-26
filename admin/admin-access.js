/* PIWS Step 12E.4.4C — Administrator identity and presentation gate.
   Database RLS remains the actual access boundary. No privileged keys or writes. */
(() => {
  "use strict";
  const root = document.documentElement;
  const protectedPage = root.hasAttribute("data-piws-admin-protected");
  let invalidated = false, watchedUserId = null, statusTimer = null;
  function setStatus(message) {
    const node = document.getElementById("piws-admin-access-message");
    if (node) node.textContent = message;
  }
  function seal(message = "Administrator access must be verified.") {
    if (!protectedPage) return;
    invalidated = true;
    root.setAttribute("data-piws-admin-locked", "");
    clearTimeout(statusTimer);
    setStatus(message);
  }
  const failure = (reason, error = null) => ({ data: null, user: null, reason, error });

  // Verify the identity with Auth, then the matching RLS-filtered allowlist row.
  // Never rely on an email, cached role, or the mere existence of a session.
  async function check(client, expectedUserId, { unlock = false } = {}) {
    if (!client || !expectedUserId || (unlock && (!protectedPage || invalidated))) return failure("session");
    try {
      const auth = await client.auth.getUser();
      if (auth.error) {
        const reason = [401, 403].includes(auth.error.status) ||
          auth.error.name === "AuthSessionMissingError" ? "session" : "unavailable";
        return failure(reason, auth.error);
      }
      const user = auth.data?.user;
      if (!user || user.id !== expectedUserId) return failure("session");
      const membership = await client.from("piws_admins")
        .select("user_id,display_name").eq("user_id", user.id).maybeSingle();
      if (membership.error) return failure("unavailable", membership.error);
      if (membership.data?.user_id !== user.id) return failure("unauthorized");
      if (unlock) {
        if (invalidated || (watchedUserId && watchedUserId !== user.id)) return failure("session");
        if (!watchedUserId) {
          watchedUserId = user.id;
          // Synchronous callback; do not make Supabase requests during Auth events.
          client.auth.onAuthStateChange((event, session) => {
            if (!invalidated && (event === "SIGNED_OUT" || !session?.user || session.user.id !== watchedUserId)) {
              seal("Your administrator session has ended.");
              location.replace("./?reason=session");
            }
          });
        }
      }
      // Reject account switches during the membership request.
      const latest = await client.auth.getSession();
      if (latest.error) return failure("unavailable", latest.error);
      if (latest.data?.session?.user?.id !== user.id || (unlock && invalidated)) return failure("session");
      if (unlock) {
        clearTimeout(statusTimer);
        root.removeAttribute("data-piws-admin-locked");
      }
      return { data: membership.data, user, reason: null, error: null };
    } catch (_) { return failure("unavailable"); }
  }

  // Do not clear a different account's session after a cross-tab account switch.
  async function clearRejectedSession(client, expectedUserId) {
    if (!client || !expectedUserId) return;
    try {
      const latest = await client.auth.getSession();
      if (latest.data?.session?.user?.id === expectedUserId) {
        await client.auth.signOut({ scope: "local" });
      }
    } catch (_) { /* View remains locked even if sign-out fails. */ }
  }
  async function denyPage(client, reason, expectedUserId) {
    const safeReason = ["unauthorized","unavailable","session"].includes(reason) ? reason : "unavailable";
    seal(safeReason === "unauthorized" ? "Administrator access denied." : "Administrator access could not be verified.");
    try { await clearRejectedSession(client, expectedUserId); }
    finally { location.replace("./?reason=" + safeReason); }
  }

  if (protectedPage) {
    // A back/forward-cache restore must start over, never reveal a stale page.
    addEventListener("pagehide", () => seal());
    addEventListener("pageshow", event => {
      if (event.persisted) { seal(); location.reload(); }
    });
    addEventListener("DOMContentLoaded", () => {
      if (root.hasAttribute("data-piws-admin-locked") && !invalidated) {
        statusTimer = setTimeout(() => {
          if (root.hasAttribute("data-piws-admin-locked") && !invalidated) {
            setStatus("Administrator access is not yet verified. Return to sign in or reload this page.");
          }
        }, 12000);
      }
    }, { once: true });
  }
  window.PIWSAdminAccess = Object.freeze({ check, clearRejectedSession, denyPage, seal });
})();
