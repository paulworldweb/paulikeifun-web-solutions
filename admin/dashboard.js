(() => {
  "use strict";


  /* =========================================================
     PIWS ADMIN DASHBOARD

     This file handles:

     - Administrator authentication
     - Admin authorization
     - Applicant loading
     - Applicant search and filters
     - Applicant statistics
     - Applicant detail dialog
     - CV access
     - Recruitment status updates
     - Private admin notes
     - Status history / audit trail
     - Password changes
     - Manual logout
     - Automatic inactivity logout
  ========================================================= */


  /* =========================================================
     SESSION TIMEOUT SETTINGS

     Admin is logged out after 30 minutes of inactivity.

     Warning appears after 28 minutes.
     Administrator then gets a 2-minute warning.
  ========================================================= */

  const IDLE_LIMIT_MS = 30 * 60 * 1000;
  const WARNING_AT_MS = 28 * 60 * 1000;
  const WARNING_SECONDS = 120;



  /* =========================================================
     PAGE ELEMENTS
  ========================================================= */


  /* -------------------------
     Header controls
  ------------------------- */

  const adminEmail =
    document.getElementById("admin-email");

  const logoutButton =
    document.getElementById("logout-button");

  const refreshButton =
    document.getElementById("refresh-button");



  /* -------------------------
     Dashboard statistics
  ------------------------- */

  const totalCount =
    document.getElementById("total-count");

  const newCount =
    document.getElementById("new-count");

  const shortlistedCount =
    document.getElementById("shortlisted-count");

  const hiredCount =
    document.getElementById("hired-count");



  /* -------------------------
     Applicant search / filters
  ------------------------- */

  const applicantSearch =
    document.getElementById("applicant-search");

  const statusFilter =
    document.getElementById("status-filter");

  const stateFilter =
    document.getElementById("state-filter");

  const applicantsBody =
    document.getElementById("applicants-body");

  const dashboardMessage =
    document.getElementById("dashboard-message");



  /* -------------------------
     Applicant details dialog
  ------------------------- */

  const applicantDialog =
    document.getElementById("applicant-dialog");

  const detailName =
    document.getElementById("detail-name");

  const applicantDetailContent =
    document.getElementById(
      "applicant-detail-content"
    );

  const detailStatus =
    document.getElementById("detail-status");

  const detailNotes =
    document.getElementById("detail-notes");

  const detailMessage =
    document.getElementById("detail-message");

  const detailCvButton =
    document.getElementById("detail-cv-button");

  const saveApplicationButton =
    document.getElementById(
      "save-application-button"
    );


  /* -------------------------
     Applicant status history

     This element was added to dashboard.html.

     It displays records from:

     recruitment_status_history
  ------------------------- */

  const statusHistoryList =
    document.getElementById(
      "status-history-list"
    );



  /* -------------------------
     Password dialog
  ------------------------- */

  const passwordDialog =
    document.getElementById("password-dialog");

  const changePasswordButton =
    document.getElementById(
      "change-password-button"
    );

  const closePasswordDialog =
    document.getElementById(
      "close-password-dialog"
    );

  const changePasswordForm =
    document.getElementById(
      "change-password-form"
    );

  const changePasswordMessage =
    document.getElementById(
      "change-password-message"
    );



  /* -------------------------
     Inactivity warning dialog
  ------------------------- */

  const idleWarningDialog =
    document.getElementById(
      "idle-warning-dialog"
    );

  const idleCountdown =
    document.getElementById(
      "idle-countdown"
    );

  const idleLogoutNow =
    document.getElementById(
      "idle-logout-now"
    );

  const idleStaySignedIn =
    document.getElementById(
      "idle-stay-signed-in"
    );



  /* =========================================================
     APPLICATION STATE
  ========================================================= */

  let client;

  let currentUser;

  /*
    Stores the display name from piws_admins.

    Example:
    Paul Ikeifun

    We use this when showing who changed
    an applicant's status.
  */
  let currentAdminDisplayName = "";


  /*
    All recruitment applications loaded
    from Supabase.
  */
  let applications = [];


  /*
    Applicant currently open in the
    Applicant Details dialog.
  */
  let selectedApplication = null;


  /*
    Session inactivity timers.
  */
  let warningTimer = null;
  let logoutTimer = null;
  let countdownTimer = null;
  let lastActivityReset = 0;



  /* =========================================================
     SUPABASE CONFIGURATION CHECK
  ========================================================= */

  function configured() {

    return Boolean(
      window.PIWS_SUPABASE_URL &&
      window.PIWS_SUPABASE_PUBLISHABLE_KEY &&
      !window.PIWS_SUPABASE_URL.includes(
        "YOUR_"
      ) &&
      !window.PIWS_SUPABASE_PUBLISHABLE_KEY.includes(
        "YOUR_"
      )
    );

  }



  /* =========================================================
     MESSAGE HELPERS
  ========================================================= */


  /*
    Show success, error, or information messages.
  */
  function showMessage(
    element,
    text,
    type = "info"
  ) {

    if (!element) {
      return;
    }

    element.textContent = text;

    element.className =
      `admin-message show ${type}`;

  }



  /*
    Remove an existing message.
  */
  function clearMessage(element) {

    if (!element) {
      return;
    }

    element.textContent = "";

    element.className =
      "admin-message";

  }



  /* =========================================================
     DATE HELPERS
  ========================================================= */


  /*
    Used for simple dates such as:

    Dec 16, 2026
  */
  function formatDate(value) {

    if (!value) {
      return "—";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "—";
    }

    return new Intl.DateTimeFormat(
      "en-US",
      {
        year: "numeric",
        month: "short",
        day: "numeric"
      }
    ).format(date);

  }



  /*
    Used for status history.

    Example:

    Dec 16, 2026 at 1:06 PM PST

    The browser automatically uses the
    administrator's current local timezone.
  */
  function formatDateTime(value) {

    if (!value) {
      return "Unknown date";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Unknown date";
    }

    return new Intl.DateTimeFormat(
      "en-US",
      {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short"
      }
    ).format(date);

  }



  /* =========================================================
     TEXT HELPERS
  ========================================================= */


  /*
    Convert Boolean values to readable text.
  */
  function booleanText(value) {

    return value
      ? "Yes"
      : "No";

  }



  /*
    Replace empty values with a dash.
  */
  function textOrDash(value) {

    if (
      value === null ||
      value === undefined ||
      String(value).trim() === ""
    ) {
      return "—";
    }

    return String(value);

  }



  /*
    Escape HTML before inserting applicant
    information into the page.

    This helps protect the admin interface
    from HTML/script injection.
  */
  function esc(value) {

    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");

  }



  /*
    Convert database status values into
    readable labels.

    Examples:

    shortlisted → Shortlisted
    reviewing   → Reviewing
  */
  function formatStatus(status) {

    if (!status) {
      return "Unknown";
    }

    return String(status)
      .replaceAll("_", " ")
      .replace(/\b\w/g, (letter) =>
        letter.toUpperCase()
      );

  }



  /* =========================================================
     INITIALIZE ADMIN DASHBOARD
  ========================================================= */

  async function initialize() {

    /*
      If Supabase configuration is missing,
      return to Admin Sign In.
    */
    if (!configured()) {

      location.replace("./");

      return;

    }


    /* -------------------------
       Create Supabase client
    ------------------------- */

    client =
      window.supabase.createClient(
        window.PIWS_SUPABASE_URL,
        window.PIWS_SUPABASE_PUBLISHABLE_KEY,
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true
          }
        }
      );


    /* -------------------------
       Confirm active login
    ------------------------- */

    const {
      data: {
        session
      }
    } =
      await client.auth.getSession();


    /*
      If there is no authenticated Supabase
      user, return to the login page.
    */
    if (!session?.user) {

      location.replace("./");

      return;

    }


    currentUser =
      session.user;


    /*
      Display the signed-in administrator's
      email in the dashboard header.
    */
    adminEmail.textContent =
      currentUser.email || "";


    /* -------------------------
       Confirm PIWS authorization
    ------------------------- */

    const {
      data: adminRecord,
      error: adminError
    } =
      await client
        .from("piws_admins")
        .select(
          "user_id, display_name"
        )
        .eq(
          "user_id",
          currentUser.id
        )
        .maybeSingle();


    /*
      Being authenticated with Supabase is
      not enough.

      The user must ALSO exist inside the
      piws_admins authorization table.
    */
    if (
      adminError ||
      !adminRecord
    ) {

      await client.auth.signOut({
        scope: "local"
      });

      location.replace(
        "./?reason=unauthorized"
      );

      return;

    }


    /*
      Save the administrator's display name.

      This is later used inside the
      Status History timeline.
    */
    currentAdminDisplayName =
      adminRecord.display_name ||
      currentUser.email ||
      "PIWS Administrator";


    /* -------------------------
       Start dashboard
    ------------------------- */

    wireEvents();

    startIdleSessionProtection();

    await loadApplications();

  }



  /* =========================================================
     LOAD APPLICATIONS
  ========================================================= */

  async function loadApplications() {

    refreshButton.disabled = true;

    refreshButton.textContent =
      "Refreshing…";


    clearMessage(
      dashboardMessage
    );


    try {

      const {
        data,
        error
      } =
        await client
          .from(
            "recruitment_applications"
          )
          .select("*")
          .order(
            "created_at",
            {
              ascending: false
            }
          );


      if (error) {
        throw error;
      }


      applications =
        data || [];


      /*
        Refresh dashboard information.
      */
      populateStateFilter();

      updateStats();

      renderApplications();


    } catch (error) {

      console.error(
        "Unable to load applications:",
        error
      );


      showMessage(
        dashboardMessage,

        "Applications could not be loaded. Confirm that this account is authorized in piws_admins and try again.",

        "error"
      );


    } finally {

      refreshButton.disabled =
        false;

      refreshButton.textContent =
        "Refresh Applications";

    }

  }



  /* =========================================================
     DASHBOARD STATISTICS
  ========================================================= */

  function updateStats() {

    totalCount.textContent =
      applications.length;


    newCount.textContent =
      applications.filter(
        (application) =>
          application.status === "new"
      ).length;


    shortlistedCount.textContent =
      applications.filter(
        (application) =>
          application.status ===
          "shortlisted"
      ).length;


    hiredCount.textContent =
      applications.filter(
        (application) =>
          application.status === "hired"
      ).length;

  }



  /* =========================================================
     STATE FILTER
  ========================================================= */

  function populateStateFilter() {

    /*
      Remember currently selected state
      before rebuilding the list.
    */
    const currentState =
      stateFilter.value;


    /*
      Extract unique states from
      applicant records.
    */
    const states = [
      ...new Set(
        applications
          .map(
            (application) =>
              application.state
          )
          .filter(Boolean)
      )
    ].sort(
      (a, b) =>
        a.localeCompare(b)
    );


    stateFilter.innerHTML =

      '<option value="">All states</option>' +

      states
        .map(
          (state) =>
            `<option value="${esc(state)}">${esc(state)}</option>`
        )
        .join("");


    /*
      Restore the previous selected state
      if it still exists.
    */
    if (
      states.includes(
        currentState
      )
    ) {

      stateFilter.value =
        currentState;

    }

  }



  /* =========================================================
     SEARCH AND FILTER APPLICATIONS
  ========================================================= */

  function filtered() {

    const searchText =
      applicantSearch
        .value
        .trim()
        .toLowerCase();


    const selectedStatus =
      statusFilter.value;


    const selectedState =
      stateFilter.value;


    return applications.filter(
      (application) => {

        /*
          Combine searchable applicant fields
          into one searchable string.
        */
        const searchableText = [

          application.full_name,

          application.email,

          application.phone_whatsapp,

          application.city,

          application.state

        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();


        const matchesSearch =
          !searchText ||
          searchableText.includes(
            searchText
          );


        const matchesStatus =
          !selectedStatus ||
          application.status ===
            selectedStatus;


        const matchesState =
          !selectedState ||
          application.state ===
            selectedState;


        return (
          matchesSearch &&
          matchesStatus &&
          matchesState
        );

      }
    );

  }



  /* =========================================================
     RENDER APPLICANT TABLE
  ========================================================= */

  function renderApplications() {

    const rows =
      filtered();


    /*
      No matching applicants.
    */
    if (!rows.length) {

      applicantsBody.innerHTML = `
        <tr>
          <td
            colspan="6"
            class="admin-empty-cell"
          >
            No applicants match the current filters.
          </td>
        </tr>
      `;

      return;

    }


    /*
      Build applicant rows.
    */
    applicantsBody.innerHTML =
      rows
        .map(
          (application) => `

            <tr>

              <td>

                <span class="admin-applicant-name">
                  ${esc(application.full_name)}
                </span>

                <span class="admin-applicant-email">
                  ${esc(application.email)}
                </span>

              </td>


              <td>
                ${esc(application.city)},
                ${esc(application.state)}
              </td>


              <td>
                ${esc(
                  formatDate(
                    application.created_at
                  )
                )}
              </td>


              <td>

                <span class="admin-status-badge">
                  ${esc(
                    formatStatus(
                      application.status
                    )
                  )}
                </span>

              </td>


              <td>

                <button
                  type="button"
                  class="admin-table-button"
                  data-action="cv"
                  data-id="${esc(application.id)}"
                >
                  Open CV
                </button>

              </td>


              <td>

                <button
                  type="button"
                  class="admin-table-button"
                  data-action="details"
                  data-id="${esc(application.id)}"
                >
                  View
                </button>

              </td>

            </tr>

          `
        )
        .join("");

  }



  /* =========================================================
     APPLICANT DETAIL ITEM
  ========================================================= */

  function detailItem(
    label,
    value,
    wide = false
  ) {

    return `

      <div class="admin-detail-item ${wide ? "wide" : ""}">

        <strong>
          ${esc(label)}
        </strong>

        <span>
          ${esc(
            textOrDash(value)
          )}
        </span>

      </div>

    `;

  }



  /* =========================================================
     OPEN APPLICANT DETAILS
  ========================================================= */

  async function openDetails(id) {

    selectedApplication =
      applications.find(
        (application) =>
          application.id === id
      );


    if (!selectedApplication) {
      return;
    }


    const application =
      selectedApplication;


    /* -------------------------
       Applicant heading
    ------------------------- */

    detailName.textContent =
      application.full_name;


    /* -------------------------
       Current management values
    ------------------------- */

    detailStatus.value =
      application.status;


    detailNotes.value =
      application.admin_notes || "";


    /* -------------------------
       Applicant information
    ------------------------- */

    applicantDetailContent.innerHTML = [

      detailItem(
        "Email",
        application.email
      ),

      detailItem(
        "Phone / WhatsApp",
        application.phone_whatsapp
      ),

      detailItem(
        "Current Location",
        `${application.city}, ${application.state}`
      ),

      detailItem(
        "Based in Benin City",
        booleanText(
          application.based_in_benin_city
        )
      ),

      detailItem(
        "Willing to represent current state",
        booleanText(
          application.represent_current_state
        )
      ),

      detailItem(
        "Local client meetings",
        booleanText(
          application.local_client_meetings
        )
      ),

      detailItem(
        "Highest Qualification",
        application.highest_qualification
      ),

      detailItem(
        "Institution",
        application.institution
      ),

      detailItem(
        "Course of Study",
        application.course_of_study
      ),

      detailItem(
        "Graduation Year",
        application.graduation_year
      ),

      detailItem(
        "Previous Employer",
        application.previous_employer
      ),

      detailItem(
        "Availability",
        application.availability
      ),

      detailItem(
        "Experience",
        application.experience_summary,
        true
      ),

      detailItem(
        "Why PIWS?",
        application.why_piws,
        true
      ),

      detailItem(
        "Approach to a business owner",
        application.approach_answer,
        true
      ),

      detailItem(
        "Submitted",
        formatDate(
          application.created_at
        )
      )

    ].join("");


    /*
      Remove previous success/error message.
    */
    clearMessage(
      detailMessage
    );


    /*
      Show a temporary message while
      Status History is loading.
    */
    if (statusHistoryList) {

      statusHistoryList.innerHTML = `

        <p class="admin-status-history-empty">
          Loading status history…
        </p>

      `;

    }


    /*
      Open the dialog immediately.

      Status history will load below without
      making the administrator wait for the
      entire dialog to appear.
    */
    applicantDialog.showModal();


    /*
      Load the permanent audit trail.
    */
    await loadStatusHistory(
      application.id
    );

  }



  /* =========================================================
     LOAD APPLICANT STATUS HISTORY

     Reads:

     public.recruitment_status_history

     Example:

     Reviewing → Shortlisted
     Dec 16, 2026 at 1:06 PM
     Changed by Paul Ikeifun
  ========================================================= */

  async function loadStatusHistory(
    applicationId
  ) {

    if (
      !statusHistoryList ||
      !applicationId
    ) {
      return;
    }


    statusHistoryList.innerHTML = `

      <p class="admin-status-history-empty">
        Loading status history…
      </p>

    `;


    try {

      const {
        data,
        error
      } =
        await client
          .from(
            "recruitment_status_history"
          )
          .select(`
            id,
            application_id,
            old_status,
            new_status,
            changed_by,
            changed_at
          `)
          .eq(
            "application_id",
            applicationId
          )
          .order(
            "changed_at",
            {
              ascending: false
            }
          );


      if (error) {
        throw error;
      }


      const history =
        data || [];


      /* -------------------------
         No history exists yet
      ------------------------- */

      if (!history.length) {

        statusHistoryList.innerHTML = `

          <p class="admin-status-history-empty">
            No status changes have been recorded yet.
          </p>

        `;

        return;

      }


      /* -------------------------
         Render history records
      ------------------------- */

      statusHistoryList.innerHTML =
        history
          .map(
            (entry) => {

              /*
                Determine status transition.

                For a normal change:

                Reviewing → Shortlisted

                For an initial application:

                Application created → New
              */
              let statusChange;


              if (entry.old_status) {

                statusChange =
                  `${formatStatus(entry.old_status)} → ${formatStatus(entry.new_status)}`;

              } else {

                statusChange =
                  `Application created → ${formatStatus(entry.new_status)}`;

              }


              /*
                Determine who made the change.

                If the UUID matches the currently
                signed-in administrator, show the
                administrator's display name.

                NULL normally means the change was
                generated by the public application
                submission/system.
              */
              let changedBy =
                "System";


              if (entry.changed_by) {

                if (
                  currentUser &&
                  entry.changed_by ===
                    currentUser.id
                ) {

                  changedBy =
                    currentAdminDisplayName;

                } else {

                  /*
                    We intentionally do not expose
                    another administrator's private
                    account information here.

                    Later, if PIWS adds multiple
                    administrators, we can create a
                    secure admin-name lookup.
                  */
                  changedBy =
                    "PIWS Administrator";

                }

              }


              return `

                <article class="admin-status-history-item">

                  <p class="admin-status-history-change">
                    ${esc(statusChange)}
                  </p>

                  <p class="admin-status-history-meta">
                    ${esc(
                      formatDateTime(
                        entry.changed_at
                      )
                    )}
                    • Changed by
                    ${esc(changedBy)}
                  </p>

                </article>

              `;

            }
          )
          .join("");


    } catch (error) {

      console.error(
        "Unable to load status history:",
        error
      );


      statusHistoryList.innerHTML = `

        <p class="admin-status-history-empty">
          Status history could not be loaded.
        </p>

      `;

    }

  }



  /* =========================================================
     SAVE APPLICANT CHANGES
  ========================================================= */

  async function saveChanges() {

    if (!selectedApplication) {
      return;
    }


    saveApplicationButton.disabled =
      true;


    saveApplicationButton.textContent =
      "Saving…";


    clearMessage(
      detailMessage
    );


    try {

      const newStatus =
        detailStatus.value;


      const notes =
        detailNotes
          .value
          .trim();


      /*
        Update applicant record.

        The database trigger automatically
        writes a status-history entry when
        the status actually changes.
      */
      const {
        error
      } =
        await client
          .from(
            "recruitment_applications"
          )
          .update({
            status: newStatus,
            admin_notes:
              notes || null
          })
          .eq(
            "id",
            selectedApplication.id
          );


      if (error) {
        throw error;
      }


      /*
        Update our local copy so we do not
        need another full database request.
      */
      selectedApplication.status =
        newStatus;


      selectedApplication.admin_notes =
        notes || null;


      /*
        Refresh statistics and applicant list.
      */
      updateStats();

      renderApplications();


      /*
        Reload Status History.

        Because the database trigger has already
        recorded the status change, it should
        immediately appear in the timeline.
      */
      await loadStatusHistory(
        selectedApplication.id
      );


      showMessage(
        detailMessage,
        "Applicant record updated successfully.",
        "success"
      );


    } catch (error) {

      console.error(
        "Unable to save applicant:",
        error
      );


      showMessage(
        detailMessage,
        "The applicant record could not be updated.",
        "error"
      );


    } finally {

      saveApplicationButton.disabled =
        false;


      saveApplicationButton.textContent =
        "Save Changes";

    }

  }



  /* =========================================================
     OPEN APPLICANT CV
  ========================================================= */

  async function openCv(
    application
  ) {

    if (!application?.cv_path) {

      showMessage(
        dashboardMessage,
        "This applicant does not have a CV path.",
        "error"
      );

      return;

    }


    try {

      /*
        CV bucket is private.

        Generate a temporary signed URL that
        expires after 120 seconds.
      */
      const {
        data,
        error
      } =
        await client
          .storage
          .from(
            "applicant-cvs"
          )
          .createSignedUrl(
            application.cv_path,
            120
          );


      if (error) {
        throw error;
      }


      /*
        Open CV in a new browser tab.
      */
      window.open(
        data.signedUrl,
        "_blank",
        "noopener,noreferrer"
      );


    } catch (error) {

      console.error(
        "Unable to open CV:",
        error
      );


      showMessage(
        dashboardMessage,
        "The CV could not be opened. Confirm your admin authorization and try again.",
        "error"
      );

    }

  }



  /* =========================================================
     CHANGE ADMIN PASSWORD
  ========================================================= */

  async function changePassword(
    event
  ) {

    event.preventDefault();


    clearMessage(
      changePasswordMessage
    );


    const newPassword =
      document.getElementById(
        "dashboard-new-password"
      ).value;


    const confirmPassword =
      document.getElementById(
        "dashboard-confirm-password"
      ).value;


    /* -------------------------
       Minimum password length
    ------------------------- */

    if (
      newPassword.length < 10
    ) {

      showMessage(
        changePasswordMessage,
        "Use a password with at least 10 characters.",
        "error"
      );

      return;

    }


    /* -------------------------
       Password confirmation
    ------------------------- */

    if (
      newPassword !==
      confirmPassword
    ) {

      showMessage(
        changePasswordMessage,
        "The two passwords do not match.",
        "error"
      );

      return;

    }


    try {

      const {
        error
      } =
        await client.auth.updateUser({
          password:
            newPassword
        });


      if (error) {
        throw error;
      }


      changePasswordForm.reset();


      showMessage(
        changePasswordMessage,
        "Your PIWS admin password was updated.",
        "success"
      );


    } catch (error) {

      console.error(
        "Unable to change password:",
        error
      );


      showMessage(
        changePasswordMessage,
        "The password could not be changed. Please try again.",
        "error"
      );

    }

  }



  /* =========================================================
     LOG OUT
  ========================================================= */

  async function logout() {

    /*
      Stop inactivity timers first.
    */
    stopIdleTimers();


    try {

      await client.auth.signOut({
        scope: "local"
      });


    } finally {

      /*
        Always return to Admin Sign In.
      */
      location.replace("./");

    }

  }



  /* =========================================================
     INACTIVITY / SESSION PROTECTION
  ========================================================= */


  /*
    Start monitoring administrator activity.
  */
  function startIdleSessionProtection() {

    resetIdleTimers();


    [
      "pointerdown",
      "keydown",
      "scroll",
      "touchstart"
    ].forEach(
      (eventName) => {

        window.addEventListener(
          eventName,
          handleActivity,
          {
            passive: true
          }
        );

      }
    );

  }



  /*
    Reset timer when administrator
    interacts with the page.
  */
  function handleActivity() {

    const now =
      Date.now();


    /*
      Avoid resetting timers constantly while
      scrolling or moving around quickly.
    */
    if (
      now -
      lastActivityReset <
      5000
    ) {
      return;
    }


    lastActivityReset =
      now;


    /*
      Once the timeout warning is already open,
      administrator must explicitly click
      Stay Signed In.
    */
    if (
      idleWarningDialog.open
    ) {
      return;
    }


    resetIdleTimers();

  }



  /*
    Start warning and logout timers.
  */
  function resetIdleTimers() {

    stopIdleTimers();


    warningTimer =
      setTimeout(
        showIdleWarning,
        WARNING_AT_MS
      );


    logoutTimer =
      setTimeout(
        logout,
        IDLE_LIMIT_MS
      );

  }



  /*
    Display the 2-minute warning.
  */
  function showIdleWarning() {

    let secondsRemaining =
      WARNING_SECONDS;


    idleCountdown.textContent =
      formatCountdown(
        secondsRemaining
      );


    if (
      !idleWarningDialog.open
    ) {

      idleWarningDialog.showModal();

    }


    countdownTimer =
      setInterval(
        () => {

          secondsRemaining -= 1;


          idleCountdown.textContent =
            formatCountdown(
              Math.max(
                secondsRemaining,
                0
              )
            );


          if (
            secondsRemaining <= 0
          ) {

            clearInterval(
              countdownTimer
            );

          }

        },
        1000
      );

  }



  /*
    Administrator chooses to remain logged in.
  */
  function staySignedIn() {

    if (
      idleWarningDialog.open
    ) {

      idleWarningDialog.close();

    }


    resetIdleTimers();

  }



  /*
    Stop all session timers.
  */
  function stopIdleTimers() {

    if (warningTimer) {

      clearTimeout(
        warningTimer
      );

      warningTimer = null;

    }


    if (logoutTimer) {

      clearTimeout(
        logoutTimer
      );

      logoutTimer = null;

    }


    if (countdownTimer) {

      clearInterval(
        countdownTimer
      );

      countdownTimer = null;

    }

  }



  /*
    Convert seconds into:

    2:00
    1:59
    1:58
    etc.
  */
  function formatCountdown(
    seconds
  ) {

    return (
      `${Math.floor(seconds / 60)}:` +
      `${String(seconds % 60).padStart(2, "0")}`
    );

  }



  /* =========================================================
     EVENT LISTENERS
  ========================================================= */

  function wireEvents() {


    /* -------------------------
       Refresh applications
    ------------------------- */

    refreshButton.addEventListener(
      "click",
      loadApplications
    );



    /* -------------------------
       Applicant search
    ------------------------- */

    applicantSearch.addEventListener(
      "input",
      renderApplications
    );



    /* -------------------------
       Status filter
    ------------------------- */

    statusFilter.addEventListener(
      "change",
      renderApplications
    );



    /* -------------------------
       State filter
    ------------------------- */

    stateFilter.addEventListener(
      "change",
      renderApplications
    );



    /* -------------------------
       Applicant table buttons

       Handles:
       - Open CV
       - View Details
    ------------------------- */

    applicantsBody.addEventListener(
      "click",
      (event) => {

        const button =
          event.target.closest(
            "button[data-action]"
          );


        if (!button) {
          return;
        }


        const application =
          applications.find(
            (item) =>
              item.id ===
              button.dataset.id
          );


        if (!application) {
          return;
        }


        /*
          Open applicant details.
        */
        if (
          button.dataset.action ===
          "details"
        ) {

          openDetails(
            application.id
          );

        }


        /*
          Open CV.
        */
        if (
          button.dataset.action ===
          "cv"
        ) {

          openCv(
            application
          );

        }

      }
    );



    /* -------------------------
       Applicant Details CV button
    ------------------------- */

    detailCvButton.addEventListener(
      "click",
      () =>
        openCv(
          selectedApplication
        )
    );



    /* -------------------------
       Save applicant changes
    ------------------------- */

    saveApplicationButton.addEventListener(
      "click",
      saveChanges
    );



    /* -------------------------
       Log out
    ------------------------- */

    logoutButton.addEventListener(
      "click",
      logout
    );



    /* -------------------------
       Open Change Password
    ------------------------- */

    changePasswordButton.addEventListener(
      "click",
      () => {

        changePasswordForm.reset();

        clearMessage(
          changePasswordMessage
        );

        passwordDialog.showModal();

      }
    );



    /* -------------------------
       Close Change Password
    ------------------------- */

    closePasswordDialog.addEventListener(
      "click",
      () =>
        passwordDialog.close()
    );



    /* -------------------------
       Submit password change
    ------------------------- */

    changePasswordForm.addEventListener(
      "submit",
      changePassword
    );



    /* -------------------------
       Stay signed in
    ------------------------- */

    idleStaySignedIn.addEventListener(
      "click",
      staySignedIn
    );



    /* -------------------------
       Immediate inactivity logout
    ------------------------- */

    idleLogoutNow.addEventListener(
      "click",
      logout
    );



    /* -------------------------
       Supabase authentication changes

       If the session disappears or the
       administrator logs out elsewhere,
       return to Admin Sign In.
    ------------------------- */

    client.auth.onAuthStateChange(
      (event, session) => {

        if (
          event === "SIGNED_OUT" ||
          !session
        ) {

          location.replace("./");

        }

      }
    );

  }



  /* =========================================================
     START PIWS ADMIN DASHBOARD
  ========================================================= */

  initialize();

})();