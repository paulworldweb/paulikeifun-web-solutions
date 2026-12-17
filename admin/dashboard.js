(() => {
  "use strict";


  /* =========================================================
     PIWS ADMIN RECRUITMENT DASHBOARD

     Handles:
     - Administrator authentication
     - PIWS administrator authorization
     - Applicant loading
     - Applicant search and filters
     - Recruitment statistics
     - Applicant details
     - Private CV access
     - Recruitment status updates
     - Private management notes
     - Interview scheduling
     - Status history / audit trail
     - Password changes
     - Manual logout
     - Automatic inactivity logout
  ========================================================= */



  /* =========================================================
     SESSION TIMEOUT SETTINGS
  ========================================================= */

  const IDLE_LIMIT_MS = 30 * 60 * 1000;
  const WARNING_AT_MS = 28 * 60 * 1000;
  const WARNING_SECONDS = 120;



  /* =========================================================
     PAGE ELEMENTS
  ========================================================= */


  /* -------------------------
     Header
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
     Search and filters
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
     Applicant details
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



  /* =========================================================
     INTERVIEW SCHEDULING ELEMENTS
  ========================================================= */

  const interviewSchedulingSection =
    document.getElementById(
      "interview-scheduling-section"
    );

  const interviewDate =
    document.getElementById(
      "interview-date"
    );

  const interviewTime =
    document.getElementById(
      "interview-time"
    );

  const interviewMethod =
    document.getElementById(
      "interview-method"
    );

  const interviewLocationLink =
    document.getElementById(
      "interview-location-link"
    );

  const interviewInstructions =
    document.getElementById(
      "interview-instructions"
    );



  /* =========================================================
     STATUS HISTORY ELEMENT
  ========================================================= */

  const statusHistoryList =
    document.getElementById(
      "status-history-list"
    );



  /* =========================================================
     PASSWORD DIALOG
  ========================================================= */

  const passwordDialog =
    document.getElementById(
      "password-dialog"
    );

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



  /* =========================================================
     INACTIVITY WARNING
  ========================================================= */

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

  let currentAdminDisplayName = "";

  let applications = [];

  let selectedApplication = null;


  /* Session timers */
  let warningTimer = null;
  let logoutTimer = null;
  let countdownTimer = null;
  let lastActivityReset = 0;



  /* =========================================================
     CONFIGURATION CHECK
  ========================================================= */

  function configured() {

    return Boolean(
      window.PIWS_SUPABASE_URL &&
      window.PIWS_SUPABASE_PUBLISHABLE_KEY &&
      !window.PIWS_SUPABASE_URL.includes("YOUR_") &&
      !window.PIWS_SUPABASE_PUBLISHABLE_KEY.includes("YOUR_")
    );

  }



  /* =========================================================
     MESSAGE HELPERS
  ========================================================= */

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


  function clearMessage(element) {

    if (!element) {
      return;
    }

    element.textContent = "";

    element.className =
      "admin-message";

  }



  /* =========================================================
     DATE / TIME HELPERS
  ========================================================= */


  /* -------------------------
     Normal date display

     Example:
     Dec 16, 2026
  ------------------------- */

  function formatDate(value) {

    if (!value) {
      return "—";
    }

    const date =
      new Date(value);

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



  /* -------------------------
     Audit-history date/time

     Displayed in administrator's
     local browser timezone.
  ------------------------- */

  function formatDateTime(value) {

    if (!value) {
      return "Unknown date";
    }

    const date =
      new Date(value);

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
     NIGERIA INTERVIEW TIME HELPERS
  ========================================================= */


  /*
    PIWS recruitment interviews are currently
    scheduled in Nigeria time.

    Nigeria uses:
    Africa/Lagos
    West Africa Time (WAT)
    UTC +1
  */


  /* ---------------------------------------------------------
     Convert a stored Supabase timestamp into the date/time
     values required by the HTML form.

     Example database value:
     2027-01-08T13:00:00Z

     Nigeria display:
     Date: 2027-01-08
     Time: 14:00
  --------------------------------------------------------- */

  function getNigeriaDateTimeParts(value) {

    if (!value) {

      return {
        date: "",
        time: ""
      };

    }


    const date =
      new Date(value);


    if (Number.isNaN(date.getTime())) {

      return {
        date: "",
        time: ""
      };

    }


    const formatter =
      new Intl.DateTimeFormat(
        "en-CA",
        {
          timeZone: "Africa/Lagos",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23"
        }
      );


    const parts =
      Object.fromEntries(
        formatter
          .formatToParts(date)
          .filter(
            (part) =>
              part.type !== "literal"
          )
          .map(
            (part) => [
              part.type,
              part.value
            ]
          )
      );


    return {

      date:
        `${parts.year}-${parts.month}-${parts.day}`,

      time:
        `${parts.hour}:${parts.minute}`

    };

  }



  /* ---------------------------------------------------------
     Convert date/time entered as Nigeria WAT
     into a proper UTC ISO timestamp for Supabase.

     Example:

     Admin enters:
     Jan 8, 2027 at 2:00 PM WAT

     Stored as:
     2027-01-08T13:00:00.000Z
  --------------------------------------------------------- */

  function buildNigeriaInterviewISOString(
    dateValue,
    timeValue
  ) {

    if (
      !dateValue ||
      !timeValue
    ) {
      return null;
    }


    /*
      Nigeria currently uses UTC+01:00
      throughout the year.
    */
    const nigeriaDateTime =
      `${dateValue}T${timeValue}:00+01:00`;


    const date =
      new Date(nigeriaDateTime);


    if (
      Number.isNaN(
        date.getTime()
      )
    ) {
      return null;
    }


    return date.toISOString();

  }



  /* =========================================================
     GENERAL TEXT HELPERS
  ========================================================= */

  function booleanText(value) {

    return value
      ? "Yes"
      : "No";

  }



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



  /* Escape applicant content before placing it into HTML */
  function esc(value) {

    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");

  }



  /* Convert database status to readable text */
  function formatStatus(status) {

    if (!status) {
      return "Unknown";
    }

    return String(status)
      .replaceAll("_", " ")
      .replace(
        /\b\w/g,
        (letter) =>
          letter.toUpperCase()
      );

  }



  /* =========================================================
     INTERVIEW FORM VISIBILITY
  ========================================================= */

  function toggleInterviewScheduling() {

    if (!interviewSchedulingSection) {
      return;
    }


    const shouldShow =
      detailStatus.value ===
      "interview";


    interviewSchedulingSection.hidden =
      !shouldShow;

  }



  /* =========================================================
     LOAD EXISTING INTERVIEW INFORMATION
  ========================================================= */

  function populateInterviewFields(
    application
  ) {

    const parts =
      getNigeriaDateTimeParts(
        application.interview_at
      );


    interviewDate.value =
      parts.date;


    interviewTime.value =
      parts.time;


    interviewMethod.value =
      application.interview_method || "";


    interviewLocationLink.value =
      application.interview_location_or_link || "";


    interviewInstructions.value =
      application.interview_instructions || "";


    toggleInterviewScheduling();

  }



  /* =========================================================
     INTERVIEW VALIDATION
  ========================================================= */

  function validateInterviewSchedule() {

    /*
      Validation is only required when
      applicant status is Interview.
    */
    if (
      detailStatus.value !==
      "interview"
    ) {

      return null;

    }


    if (!interviewDate.value) {

      return "Choose an interview date.";

    }


    if (!interviewTime.value) {

      return "Choose an interview time.";

    }


    if (!interviewMethod.value) {

      return "Choose an interview method.";

    }


    /*
      Meeting links / locations are required
      when PIWS needs to tell the candidate
      where to go or what online room to use.
    */
    const locationRequiredMethods = [

      "google_meet",
      "zoom",
      "in_person",
      "other"

    ];


    if (
      locationRequiredMethods.includes(
        interviewMethod.value
      ) &&
      !interviewLocationLink
        .value
        .trim()
    ) {

      return "Enter the meeting link or interview location.";

    }


    const interviewAt =
      buildNigeriaInterviewISOString(
        interviewDate.value,
        interviewTime.value
      );


    if (!interviewAt) {

      return "The interview date or time is invalid.";

    }


    /*
      Prevent accidentally scheduling a
      new interview in the past.
    */
    if (
      new Date(interviewAt).getTime() <=
      Date.now()
    ) {

      return "Choose an interview date and time in the future.";

    }


    return null;

  }



  /* =========================================================
     INITIALIZE DASHBOARD
  ========================================================= */

  async function initialize() {

    if (!configured()) {

      location.replace("./");

      return;

    }


    /* Create Supabase client */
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


    /* Confirm active Supabase session */
    const {
      data: {
        session
      }
    } =
      await client.auth.getSession();


    if (!session?.user) {

      location.replace("./");

      return;

    }


    currentUser =
      session.user;


    adminEmail.textContent =
      currentUser.email || "";


    /* Verify that this authenticated user is a PIWS admin */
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


    currentAdminDisplayName =
      adminRecord.display_name ||
      currentUser.email ||
      "PIWS Administrator";


    wireEvents();

    startIdleSessionProtection();

    await loadApplications();

  }



  /* =========================================================
     LOAD APPLICATIONS
  ========================================================= */

  async function loadApplications() {

    refreshButton.disabled =
      true;


    refreshButton.textContent =
      "Refreshing…";


    clearMessage(
      dashboardMessage
    );


    try {

      /*
        select("*") now also retrieves:

        interview_at
        interview_method
        interview_location_or_link
        interview_instructions
        interview_timezone
        interview_scheduled_by
        interview_scheduled_at
      */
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
     STATISTICS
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

    const currentState =
      stateFilter.value;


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
     APPLICANT SEARCH / FILTERING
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


    detailName.textContent =
      application.full_name;


    detailStatus.value =
      application.status;


    detailNotes.value =
      application.admin_notes || "";


    /* Load any existing interview schedule */
    populateInterviewFields(
      application
    );


    /* Applicant information */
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


    clearMessage(
      detailMessage
    );


    /* Show history loading message */
    if (statusHistoryList) {

      statusHistoryList.innerHTML = `

        <p class="admin-status-history-empty">
          Loading status history…
        </p>

      `;

    }


    applicantDialog.showModal();


    /* Load applicant audit trail */
    await loadStatusHistory(
      application.id
    );

  }



  /* =========================================================
     LOAD STATUS HISTORY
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


      if (!history.length) {

        statusHistoryList.innerHTML = `

          <p class="admin-status-history-empty">
            No status changes have been recorded yet.
          </p>

        `;

        return;

      }


      statusHistoryList.innerHTML =
        history
          .map(
            (entry) => {

              let statusChange;


              if (
                entry.old_status
              ) {

                statusChange =
                  `${formatStatus(entry.old_status)} → ${formatStatus(entry.new_status)}`;

              } else {

                statusChange =
                  `Application created → ${formatStatus(entry.new_status)}`;

              }


              let changedBy =
                "System";


              if (
                entry.changed_by
              ) {

                if (
                  currentUser &&
                  entry.changed_by ===
                    currentUser.id
                ) {

                  changedBy =
                    currentAdminDisplayName;

                } else {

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


    clearMessage(
      detailMessage
    );


    /* Validate interview information first */
    const interviewValidationError =
      validateInterviewSchedule();


    if (
      interviewValidationError
    ) {

      showMessage(
        detailMessage,
        interviewValidationError,
        "error"
      );

      return;

    }


    saveApplicationButton.disabled =
      true;


    saveApplicationButton.textContent =
      "Saving…";


    try {

      const newStatus =
        detailStatus.value;


      const notes =
        detailNotes
          .value
          .trim();


      /* Basic update fields */
      const updateData = {

        status:
          newStatus,

        admin_notes:
          notes || null

      };


      /* =====================================================
         INTERVIEW INFORMATION

         Only update these fields when status
         is currently Interview.
      ===================================================== */

      if (
        newStatus ===
        "interview"
      ) {

        const interviewAt =
          buildNigeriaInterviewISOString(
            interviewDate.value,
            interviewTime.value
          );


        const locationOrLink =
          interviewLocationLink
            .value
            .trim();


        const instructions =
          interviewInstructions
            .value
            .trim();


        /*
          Determine whether the schedule itself
          changed.

          If so, update who scheduled it and when.
        */
        const oldInterviewAt =
          selectedApplication.interview_at
            ? new Date(
                selectedApplication.interview_at
              ).toISOString()
            : null;


        const scheduleChanged =

          oldInterviewAt !==
            interviewAt ||

          (
            selectedApplication.interview_method ||
            ""
          ) !==
            interviewMethod.value ||

          (
            selectedApplication.interview_location_or_link ||
            ""
          ) !==
            locationOrLink ||

          (
            selectedApplication.interview_instructions ||
            ""
          ) !==
            instructions;


        updateData.interview_at =
          interviewAt;


        updateData.interview_method =
          interviewMethod.value;


        updateData.interview_location_or_link =
          locationOrLink || null;


        updateData.interview_instructions =
          instructions || null;


        updateData.interview_timezone =
          "Africa/Lagos";


        /*
          Store the administrator who created
          or changed the interview schedule.
        */
        if (
          selectedApplication.status !==
            "interview" ||
          scheduleChanged
        ) {

          updateData.interview_scheduled_by =
            currentUser.id;


          updateData.interview_scheduled_at =
            new Date().toISOString();

        }

      }



      /* =====================================================
         SAVE TO SUPABASE
      ===================================================== */

      const {
        data: updatedApplication,
        error
      } =
        await client
          .from(
            "recruitment_applications"
          )
          .update(
            updateData
          )
          .eq(
            "id",
            selectedApplication.id
          )
          .select("*")
          .single();


      if (error) {
        throw error;
      }


      /*
        Replace our local record with the
        latest database version.
      */
      Object.assign(
        selectedApplication,
        updatedApplication
      );


      /*
        Also update the application in the
        main applications array.
      */
      const applicationIndex =
        applications.findIndex(
          (application) =>
            application.id ===
            selectedApplication.id
        );


      if (
        applicationIndex !== -1
      ) {

        applications[
          applicationIndex
        ] =
          selectedApplication;

      }


      /* Refresh dashboard */
      updateStats();

      renderApplications();


      /*
        Reload audit history.

        The database trigger automatically
        records any status transition.
      */
      await loadStatusHistory(
        selectedApplication.id
      );


      showMessage(
        detailMessage,

        newStatus === "interview"
          ? "Applicant and interview schedule updated successfully."
          : "Applicant record updated successfully.",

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

    if (
      !application?.cv_path
    ) {

      showMessage(
        dashboardMessage,
        "This applicant does not have a CV path.",
        "error"
      );

      return;

    }


    try {

      /*
        CVs are private.

        Generate a temporary URL that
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

    stopIdleTimers();


    try {

      await client.auth.signOut({
        scope: "local"
      });


    } finally {

      location.replace("./");

    }

  }



  /* =========================================================
     SESSION INACTIVITY PROTECTION
  ========================================================= */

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



  function handleActivity() {

    const now =
      Date.now();


    if (
      now -
      lastActivityReset <
      5000
    ) {
      return;
    }


    lastActivityReset =
      now;


    if (
      idleWarningDialog.open
    ) {
      return;
    }


    resetIdleTimers();

  }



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



  function staySignedIn() {

    if (
      idleWarningDialog.open
    ) {

      idleWarningDialog.close();

    }


    resetIdleTimers();

  }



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


    /* Refresh applicant database */
    refreshButton.addEventListener(
      "click",
      loadApplications
    );


    /* Search */
    applicantSearch.addEventListener(
      "input",
      renderApplications
    );


    /* Dashboard status filter */
    statusFilter.addEventListener(
      "change",
      renderApplications
    );


    /* State filter */
    stateFilter.addEventListener(
      "change",
      renderApplications
    );


    /* ---------------------------------------------------------
       IMPORTANT:
       Show/hide interview scheduling fields whenever
       administrator changes applicant status.
    --------------------------------------------------------- */

    detailStatus.addEventListener(
      "change",
      toggleInterviewScheduling
    );


    /* Applicant table actions */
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


        if (
          button.dataset.action ===
          "details"
        ) {

          openDetails(
            application.id
          );

        }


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


    /* Applicant details CV */
    detailCvButton.addEventListener(
      "click",
      () =>
        openCv(
          selectedApplication
        )
    );


    /* Save applicant */
    saveApplicationButton.addEventListener(
      "click",
      saveChanges
    );


    /* Manual logout */
    logoutButton.addEventListener(
      "click",
      logout
    );


    /* Open Change Password */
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


    /* Close password dialog */
    closePasswordDialog.addEventListener(
      "click",
      () =>
        passwordDialog.close()
    );


    /* Submit password change */
    changePasswordForm.addEventListener(
      "submit",
      changePassword
    );


    /* Stay logged in */
    idleStaySignedIn.addEventListener(
      "click",
      staySignedIn
    );


    /* Logout immediately */
    idleLogoutNow.addEventListener(
      "click",
      logout
    );


    /* Authentication/session monitoring */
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