(() => {
  "use strict";

  /* =========================================================
     PIWS EMPLOYEE MANAGEMENT

     Handles:
     - Admin authentication
     - Admin authorization
     - Employee loading
     - Employee statistics
     - Search and filters
     - Employee details
     - Employee record updates
     - Employment Status History
     - Global manual logout
     - Local inactivity logout
  ========================================================= */


  /* =========================================================
     SESSION SECURITY
  ========================================================= */

  const IDLE_LIMIT_MS =
    30 * 60 * 1000;


  /* =========================================================
     PAGE ELEMENTS
  ========================================================= */

  const adminEmail =
    document.getElementById("admin-email");

  const logoutButton =
    document.getElementById("logout-button");

  const refreshEmployeesButton =
    document.getElementById(
      "refresh-employees-button"
    );


  /* =========================================================
     STATISTICS
  ========================================================= */

  const employeeTotalCount =
    document.getElementById(
      "employee-total-count"
    );

  const employeeActiveCount =
    document.getElementById(
      "employee-active-count"
    );

  const employeeLeaveCount =
    document.getElementById(
      "employee-leave-count"
    );

  const employeeInactiveCount =
    document.getElementById(
      "employee-inactive-count"
    );


  /* =========================================================
     SEARCH / FILTERS
  ========================================================= */

  const employeeSearch =
    document.getElementById(
      "employee-search"
    );

  const employeeStatusFilter =
    document.getElementById(
      "employee-status-filter"
    );

  const employeeRoleFilter =
    document.getElementById(
      "employee-role-filter"
    );


  /* =========================================================
     EMPLOYEE TABLE
  ========================================================= */

  const employeesBody =
    document.getElementById(
      "employees-body"
    );

  const employeeDashboardMessage =
    document.getElementById(
      "employee-dashboard-message"
    );


  /* =========================================================
     EMPLOYEE DETAILS
  ========================================================= */

  const employeeDialog =
    document.getElementById(
      "employee-dialog"
    );

  const closeEmployeeDialog =
    document.getElementById(
      "close-employee-dialog"
    );

  const employeeDetailName =
    document.getElementById(
      "employee-detail-name"
    );

  const employeeDetailContent =
    document.getElementById(
      "employee-detail-content"
    );

  const employeeStatus =
    document.getElementById(
      "employee-status"
    );

  const employeeWorkEmail =
    document.getElementById(
      "employee-work-email"
    );

  const employeeJobTitle =
    document.getElementById(
      "employee-job-title"
    );

  const employeeStartDate =
    document.getElementById(
      "employee-start-date"
    );

  const employeeSupervisor =
    document.getElementById(
      "employee-supervisor"
    );

  const employeeNotes =
    document.getElementById(
      "employee-notes"
    );

  const employeeDetailMessage =
    document.getElementById(
      "employee-detail-message"
    );

  const saveEmployeeButton =
    document.getElementById(
      "save-employee-button"
    );


  /* =========================================================
     EMPLOYMENT STATUS HISTORY
  ========================================================= */

  const employeeStatusHistoryList =
    document.getElementById(
      "employee-status-history-list"
    );


  /* =========================================================
     APPLICATION STATE
  ========================================================= */

  let client = null;

  let currentUser = null;

  let currentAdminDisplayName =
    "PIWS Administrator";

  let employees = [];

  let selectedEmployee = null;

  let idleTimer = null;

  let lastActivityReset = 0;


  /* =========================================================
     SUPABASE CONFIGURATION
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

  function showMessage(
    element,
    text,
    type = "info"
  ) {
    if (!element) {
      return;
    }

    element.textContent =
      text;

    element.className =
      `admin-message show ${type}`;
  }


  function clearMessage(
    element
  ) {
    if (!element) {
      return;
    }

    element.textContent = "";

    element.className =
      "admin-message";
  }


  /* =========================================================
     HTML SECURITY
  ========================================================= */

  function esc(
    value
  ) {
    return String(
      value ?? ""
    )
      .replaceAll(
        "&",
        "&amp;"
      )
      .replaceAll(
        "<",
        "&lt;"
      )
      .replaceAll(
        ">",
        "&gt;"
      )
      .replaceAll(
        '"',
        "&quot;"
      )
      .replaceAll(
        "'",
        "&#039;"
      );
  }


  /* =========================================================
     TEXT HELPERS
  ========================================================= */

  function textOrDash(
    value
  ) {
    if (
      value === null ||
      value === undefined ||
      String(value).trim() === ""
    ) {
      return "—";
    }

    return String(value);
  }


  function formatStatus(
    value
  ) {
    if (!value) {
      return "Unknown";
    }

    return String(value)
      .replaceAll(
        "_",
        " "
      )
      .replace(
        /\b\w/g,
        (letter) =>
          letter.toUpperCase()
      );
  }


  /* =========================================================
     DATE HELPERS
  ========================================================= */

  function formatDate(
    value
  ) {
    if (!value) {
      return "—";
    }

    /*
      PostgreSQL DATE values do not contain a time.

      Noon is added to prevent timezone conversion
      from accidentally displaying the previous day.
    */
    const date =
      new Date(
        `${value}T12:00:00`
      );


    if (
      Number.isNaN(
        date.getTime()
      )
    ) {
      return value;
    }


    return new Intl.DateTimeFormat(
      "en-US",
      {
        year:
          "numeric",

        month:
          "short",

        day:
          "numeric"
      }
    ).format(date);
  }


  function formatDateTime(
    value
  ) {
    if (!value) {
      return "Unknown date";
    }


    const date =
      new Date(value);


    if (
      Number.isNaN(
        date.getTime()
      )
    ) {
      return "Unknown date";
    }


    return new Intl.DateTimeFormat(
      "en-US",
      {
        year:
          "numeric",

        month:
          "short",

        day:
          "numeric",

        hour:
          "numeric",

        minute:
          "2-digit",

        timeZoneName:
          "short"
      }
    ).format(date);
  }


  /* =========================================================
     INITIALIZE EMPLOYEE MANAGEMENT
  ========================================================= */

  async function initialize() {

    if (
      !configured()
    ) {
      location.replace("./");
      return;
    }


    /* -----------------------------------------------------
       CREATE SUPABASE CLIENT
    ----------------------------------------------------- */

    client =
      window.supabase.createClient(
        window.PIWS_SUPABASE_URL,
        window.PIWS_SUPABASE_PUBLISHABLE_KEY,
        {
          auth: {
            persistSession:
              true,

            autoRefreshToken:
              true
          }
        }
      );


    /* -----------------------------------------------------
       VERIFY SESSION WITH SUPABASE

       This forces the browser to verify its refresh token.

       If another browser performed a GLOBAL logout,
       this browser's revoked session will fail here.
    ----------------------------------------------------- */

    const {
      data:
        refreshedSessionData,

      error:
        refreshError
    } =
      await client.auth.refreshSession();


    const session =
      refreshedSessionData?.session;


    if (
      refreshError ||
      !session?.user
    ) {

      /*
        Clear any stale local session information.
      */
      await client.auth.signOut({
        scope:
          "local"
      });


      location.replace("./");

      return;
    }


    currentUser =
      session.user;


    adminEmail.textContent =
      currentUser.email || "";


    /* -----------------------------------------------------
       VERIFY PIWS ADMIN AUTHORIZATION
    ----------------------------------------------------- */

    const {
      data:
        adminRecord,

      error:
        adminError
    } =
      await client
        .from(
          "piws_admins"
        )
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
        scope:
          "local"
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

    startIdleProtection();

    await loadEmployees();
  }


  /* =========================================================
     LOAD EMPLOYEES
  ========================================================= */

  async function loadEmployees() {

    clearMessage(
      employeeDashboardMessage
    );


    refreshEmployeesButton.disabled =
      true;


    refreshEmployeesButton.textContent =
      "Refreshing…";


    employeesBody.innerHTML = `
      <tr>

        <td
          colspan="6"
          class="admin-empty-cell"
        >
          Loading employees…
        </td>

      </tr>
    `;


    try {

      const {
        data,
        error
      } =
        await client
          .from(
            "piws_employees"
          )
          .select("*")
          .order(
            "created_at",
            {
              ascending:
                false
            }
          );


      if (error) {
        throw error;
      }


      employees =
        data || [];


      updateEmployeeStats();

      populateRoleFilter();

      renderEmployees();


    } catch (error) {

      console.error(
        "Unable to load PIWS employees:",
        error
      );


      employeesBody.innerHTML = `
        <tr>

          <td
            colspan="6"
            class="admin-empty-cell"
          >
            Employees could not be loaded.
          </td>

        </tr>
      `;


      showMessage(
        employeeDashboardMessage,
        "Employees could not be loaded.",
        "error"
      );


    } finally {

      refreshEmployeesButton.disabled =
        false;


      refreshEmployeesButton.textContent =
        "Refresh Employees";
    }
  }


  /* =========================================================
     EMPLOYEE STATISTICS
  ========================================================= */

  function updateEmployeeStats() {

    employeeTotalCount.textContent =
      employees.length;


    employeeActiveCount.textContent =
      employees.filter(
        (employee) =>
          employee.employment_status ===
          "active"
      ).length;


    employeeLeaveCount.textContent =
      employees.filter(
        (employee) =>
          employee.employment_status ===
          "on_leave"
      ).length;


    /*
      Inactive card includes both inactive and terminated.
    */
    employeeInactiveCount.textContent =
      employees.filter(
        (employee) =>
          employee.employment_status ===
            "inactive" ||

          employee.employment_status ===
            "terminated"
      ).length;
  }


  /* =========================================================
     POSITION FILTER
  ========================================================= */

  function populateRoleFilter() {

    const currentValue =
      employeeRoleFilter.value;


    const roles = [
      ...new Set(
        employees
          .map(
            (employee) =>
              employee.job_title
          )
          .filter(Boolean)
      )
    ].sort(
      (a, b) =>
        a.localeCompare(b)
    );


    employeeRoleFilter.innerHTML =
      '<option value="">All positions</option>' +

      roles
        .map(
          (role) =>
            `<option value="${esc(role)}">${esc(role)}</option>`
        )
        .join("");


    if (
      roles.includes(
        currentValue
      )
    ) {
      employeeRoleFilter.value =
        currentValue;
    }
  }


  /* =========================================================
     FILTER EMPLOYEES
  ========================================================= */

  function filteredEmployees() {

    const searchText =
      employeeSearch
        .value
        .trim()
        .toLowerCase();


    const selectedStatus =
      employeeStatusFilter.value;


    const selectedRole =
      employeeRoleFilter.value;


    return employees.filter(
      (employee) => {

        const searchableText = [
          employee.full_name,
          employee.personal_email,
          employee.work_email,
          employee.phone_whatsapp,
          employee.job_title,
          employee.supervisor_name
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
          employee.employment_status ===
            selectedStatus;


        const matchesRole =
          !selectedRole ||
          employee.job_title ===
            selectedRole;


        return (
          matchesSearch &&
          matchesStatus &&
          matchesRole
        );
      }
    );
  }


  /* =========================================================
     RENDER EMPLOYEE TABLE
  ========================================================= */

  function renderEmployees() {

    const rows =
      filteredEmployees();


    if (
      !rows.length
    ) {

      employeesBody.innerHTML = `
        <tr>

          <td
            colspan="6"
            class="admin-empty-cell"
          >
            No employees match the current filters.
          </td>

        </tr>
      `;

      return;
    }


    employeesBody.innerHTML =
      rows
        .map(
          (employee) => `
            <tr>

              <td>

                <span class="admin-applicant-name">
                  ${esc(
                    employee.full_name
                  )}
                </span>

                <span class="admin-applicant-email">
                  ${esc(
                    employee.work_email ||
                    employee.personal_email ||
                    "No email"
                  )}
                </span>

              </td>


              <td>
                ${esc(
                  employee.job_title
                )}
              </td>


              <td>
                ${esc(
                  formatDate(
                    employee.start_date
                  )
                )}
              </td>


              <td>
                ${esc(
                  textOrDash(
                    employee.supervisor_name
                  )
                )}
              </td>


              <td>

                <span class="admin-status-badge">
                  ${esc(
                    formatStatus(
                      employee.employment_status
                    )
                  )}
                </span>

              </td>


              <td>

                <button
                  type="button"
                  class="admin-table-button"
                  data-action="employee-details"
                  data-id="${esc(
                    employee.id
                  )}"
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
     DETAIL ITEM
  ========================================================= */

  function detailItem(
    label,
    value,
    wide = false
  ) {

    return `
      <div
        class="admin-detail-item ${wide ? "wide" : ""}"
      >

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
     OPEN EMPLOYEE DETAILS
  ========================================================= */

  async function openEmployeeDetails(
    employeeId
  ) {

    selectedEmployee =
      employees.find(
        (employee) =>
          employee.id ===
          employeeId
      );


    if (
      !selectedEmployee
    ) {
      return;
    }


    clearMessage(
      employeeDetailMessage
    );


    employeeDetailName.textContent =
      selectedEmployee.full_name;


    refreshEmployeeSummary();


    employeeStatus.value =
      selectedEmployee.employment_status ||
      "active";


    employeeWorkEmail.value =
      selectedEmployee.work_email ||
      "";


    employeeJobTitle.value =
      selectedEmployee.job_title ||
      "";


    employeeStartDate.value =
      selectedEmployee.start_date ||
      "";


    employeeSupervisor.value =
      selectedEmployee.supervisor_name ||
      "";


    employeeNotes.value =
      selectedEmployee.employee_notes ||
      "";


    /*
      Show loading message before opening.
    */
    if (
      employeeStatusHistoryList
    ) {

      employeeStatusHistoryList.innerHTML = `
        <p class="admin-status-history-empty">
          Loading employment status history…
        </p>
      `;
    }


    employeeDialog.showModal();


    /*
      Load status history after dialog opens.
    */
    await loadEmployeeStatusHistory(
      selectedEmployee.id
    );
  }


  /* =========================================================
     REFRESH EMPLOYEE SUMMARY
  ========================================================= */

  function refreshEmployeeSummary() {

    if (
      !selectedEmployee
    ) {
      return;
    }


    employeeDetailContent.innerHTML = [

      detailItem(
        "Personal Email",
        selectedEmployee.personal_email
      ),

      detailItem(
        "Phone / WhatsApp",
        selectedEmployee.phone_whatsapp
      ),

      detailItem(
        "Current Position",
        selectedEmployee.job_title
      ),

      detailItem(
        "Employment Status",
        formatStatus(
          selectedEmployee.employment_status
        )
      ),

      detailItem(
        "Start Date",
        formatDate(
          selectedEmployee.start_date
        )
      ),

      detailItem(
        "Supervisor",
        selectedEmployee.supervisor_name
      ),

      detailItem(
        "PIWS Work Email",
        selectedEmployee.work_email
      ),

      detailItem(
        "Onboarding Completed",
        selectedEmployee.onboarding_completed_at
          ? formatDateTime(
              selectedEmployee.onboarding_completed_at
            )
          : "—"
      )

    ].join("");
  }


  /* =========================================================
     LOAD EMPLOYEE STATUS HISTORY
  ========================================================= */

  async function loadEmployeeStatusHistory(
    employeeId
  ) {

    if (
      !employeeStatusHistoryList ||
      !employeeId
    ) {
      return;
    }


    employeeStatusHistoryList.innerHTML = `
      <p class="admin-status-history-empty">
        Loading employment status history…
      </p>
    `;


    try {

      const {
        data,
        error
      } =
        await client
          .from(
            "employee_status_history"
          )
          .select(`
            id,
            employee_id,
            old_status,
            new_status,
            changed_by,
            changed_at
          `)
          .eq(
            "employee_id",
            employeeId
          )
          .order(
            "changed_at",
            {
              ascending:
                false
            }
          );


      if (error) {
        throw error;
      }


      const history =
        data || [];


      if (
        !history.length
      ) {

        employeeStatusHistoryList.innerHTML = `
          <p class="admin-status-history-empty">
            No employment status history has been recorded yet.
          </p>
        `;

        return;
      }


      employeeStatusHistoryList.innerHTML =
        history
          .map(
            (entry) => {

              let statusChange;


              /*
                old_status = null means this is the
                employee's starting status.
              */
              if (
                entry.old_status
              ) {

                statusChange =
                  `${formatStatus(entry.old_status)} → ${formatStatus(entry.new_status)}`;

              } else {

                statusChange =
                  `Employee created → ${formatStatus(entry.new_status)}`;

              }


              /*
                Determine who changed the status.
              */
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
                <article
                  class="admin-status-history-item"
                >

                  <p
                    class="admin-status-history-change"
                  >
                    ${esc(statusChange)}
                  </p>


                  <p
                    class="admin-status-history-meta"
                  >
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
        "Unable to load employee status history:",
        error
      );


      employeeStatusHistoryList.innerHTML = `
        <p class="admin-status-history-empty">
          Employment status history could not be loaded.
        </p>
      `;
    }
  }


  /* =========================================================
     SAVE EMPLOYEE
  ========================================================= */

  async function saveEmployee() {

    if (
      !selectedEmployee
    ) {
      return;
    }


    clearMessage(
      employeeDetailMessage
    );


    const jobTitle =
      employeeJobTitle
        .value
        .trim();


    if (
      !jobTitle
    ) {

      showMessage(
        employeeDetailMessage,
        "Job title is required.",
        "error"
      );

      return;
    }


    const workEmail =
      employeeWorkEmail
        .value
        .trim();


    if (
      workEmail &&
      !employeeWorkEmail.checkValidity()
    ) {

      showMessage(
        employeeDetailMessage,
        "Enter a valid PIWS work email address.",
        "error"
      );

      return;
    }


    saveEmployeeButton.disabled =
      true;


    saveEmployeeButton.textContent =
      "Saving…";


    try {

      const updateData = {

        employment_status:
          employeeStatus.value,

        work_email:
          workEmail ||
          null,

        job_title:
          jobTitle,

        start_date:
          employeeStartDate.value ||
          null,

        supervisor_name:
          employeeSupervisor
            .value
            .trim() ||
          null,

        employee_notes:
          employeeNotes
            .value
            .trim() ||
          null

      };


      const {
        data,
        error
      } =
        await client
          .from(
            "piws_employees"
          )
          .update(
            updateData
          )
          .eq(
            "id",
            selectedEmployee.id
          )
          .select("*")
          .single();


      if (
        error
      ) {
        throw error;
      }


      selectedEmployee =
        data;


      const employeeIndex =
        employees.findIndex(
          (employee) =>
            employee.id ===
            selectedEmployee.id
        );


      if (
        employeeIndex !== -1
      ) {

        employees[
          employeeIndex
        ] =
          selectedEmployee;
      }


      updateEmployeeStats();

      populateRoleFilter();

      renderEmployees();

      refreshEmployeeSummary();


      /*
        Reload audit history.

        If employment status changed,
        the database trigger has already created
        the new history row.
      */
      await loadEmployeeStatusHistory(
        selectedEmployee.id
      );


      showMessage(
        employeeDetailMessage,
        "Employee record updated successfully.",
        "success"
      );


    } catch (error) {

      console.error(
        "Unable to save employee:",
        error
      );


      showMessage(
        employeeDetailMessage,
        "The employee record could not be updated.",
        "error"
      );


    } finally {

      saveEmployeeButton.disabled =
        false;


      saveEmployeeButton.textContent =
        "Save Employee";
    }
  }


  /* =========================================================
     MANUAL LOGOUT

     Clicking the Log Out button intentionally
     revokes sessions across browsers/devices.
  ========================================================= */

  async function manualLogout() {

    stopIdleProtection();


    try {

      await client.auth.signOut({
        scope:
          "global"
      });


    } finally {

      location.replace("./");
    }
  }


  /* =========================================================
     INACTIVITY LOGOUT

     An inactive browser should log out only itself.

     It should NOT log out an administrator who is actively
     working in another browser.
  ========================================================= */

  async function idleLogout() {

    stopIdleProtection();


    try {

      await client.auth.signOut({
        scope:
          "local"
      });


    } finally {

      location.replace("./");
    }
  }


  /* =========================================================
     INACTIVITY PROTECTION
  ========================================================= */

  function startIdleProtection() {

    resetIdleTimer();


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
            passive:
              true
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


    resetIdleTimer();
  }


  function resetIdleTimer() {

    if (
      idleTimer
    ) {

      clearTimeout(
        idleTimer
      );
    }


    idleTimer =
      setTimeout(
        idleLogout,
        IDLE_LIMIT_MS
      );
  }


  function stopIdleProtection() {

    if (
      idleTimer
    ) {

      clearTimeout(
        idleTimer
      );


      idleTimer =
        null;
    }
  }


  /* =========================================================
     EVENT LISTENERS
  ========================================================= */

  function wireEvents() {

    /* Refresh employees */
    refreshEmployeesButton.addEventListener(
      "click",
      loadEmployees
    );


    /* Employee search */
    employeeSearch.addEventListener(
      "input",
      renderEmployees
    );


    /* Status filter */
    employeeStatusFilter.addEventListener(
      "change",
      renderEmployees
    );


    /* Position filter */
    employeeRoleFilter.addEventListener(
      "change",
      renderEmployees
    );


    /* -----------------------------------------------------
       EMPLOYEE TABLE VIEW BUTTON
    ----------------------------------------------------- */

    employeesBody.addEventListener(
      "click",
      (event) => {

        const button =
          event.target.closest(
            'button[data-action="employee-details"]'
          );


        if (
          !button
        ) {
          return;
        }


        openEmployeeDetails(
          button.dataset.id
        );
      }
    );


    /* Close employee dialog */
    closeEmployeeDialog.addEventListener(
      "click",
      () => {
        employeeDialog.close();
      }
    );


    /* Save employee */
    saveEmployeeButton.addEventListener(
      "click",
      saveEmployee
    );


    /* Manual global logout */
    logoutButton.addEventListener(
      "click",
      manualLogout
    );


    /* -----------------------------------------------------
       WATCH SUPABASE AUTHENTICATION
    ----------------------------------------------------- */

    client.auth.onAuthStateChange(
      (
        event,
        session
      ) => {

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
     START EMPLOYEE MANAGEMENT
  ========================================================= */

  initialize();

})();