(() => {
  "use strict";

  /* =========================================================
     PIWS EMPLOYEE MANAGEMENT

     This page handles employees AFTER:

     Recruitment
        ↓
     Hired
        ↓
     Onboarding
        ↓
     Onboarding Completed
        ↓
     Active Employee

     Features:
     - Verify PIWS administrator
     - Load employees from Supabase
     - Employee statistics
     - Search employees
     - Filter by status
     - Filter by job title
     - View employee information
     - Update employment status
     - Update work email
     - Update job title
     - Update start date
     - Update supervisor
     - Update private employee notes
     - Secure logout
     - Automatic inactivity logout
  ========================================================= */


  /* =========================================================
     SESSION SECURITY

     Automatically log the administrator out after
     30 minutes of inactivity.
  ========================================================= */

  const IDLE_LIMIT_MS =
    30 * 60 * 1000;


  /* =========================================================
     PAGE ELEMENTS
  ========================================================= */

  const adminEmail =
    document.getElementById(
      "admin-email"
    );


  const logoutButton =
    document.getElementById(
      "logout-button"
    );


  const refreshEmployeesButton =
    document.getElementById(
      "refresh-employees-button"
    );


  /* =========================================================
     STATISTIC ELEMENTS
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
     SEARCH / FILTER ELEMENTS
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
     EMPLOYEE DETAILS DIALOG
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
     APPLICATION STATE
  ========================================================= */

  let client = null;

  let currentUser = null;

  let employees = [];

  let selectedEmployee = null;

  let idleTimer = null;

  let lastActivityReset =
    0;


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


    element.textContent =
      "";


    element.className =
      "admin-message";

  }


  /* =========================================================
     HTML SECURITY

     Employee names, emails and notes are database values.

     Escape them before placing them inside HTML.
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
     BASIC TEXT HELPERS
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
     DATE FORMATTER
  ========================================================= */

  function formatDate(
    value
  ) {

    if (!value) {

      return "—";

    }


    /*
      Start dates come from PostgreSQL DATE fields.

      Add a neutral time so browser timezone differences
      do not accidentally display the previous day.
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
    ).format(
      date
    );

  }


  /* =========================================================
     INITIALIZE EMPLOYEE MANAGEMENT PAGE
  ========================================================= */

  async function initialize() {

    /*
      If Supabase configuration is missing,
      return to the admin login page.
    */
    if (
      !configured()
    ) {

      location.replace(
        "./"
      );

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
       VERIFY LOGGED-IN USER
    ----------------------------------------------------- */

    /* =========================================================
        VERIFY THE SESSION WITH SUPABASE

        If another browser performed a GLOBAL logout,
        its refresh token has been revoked.

        Refreshing this page will therefore force
        Supabase to verify whether this browser is
        still allowed to remain signed in.
        ========================================================= */

        const {
            data: refreshedSessionData,
            error: refreshError
            } =
            await client.auth.refreshSession();


            const session =
            refreshedSessionData?.session;


            if (
            refreshError ||
            !session?.user
            ) {

            // Clear any old local session information
            // remaining in this browser.
            await client.auth.signOut({
                scope: "local"
            });


            location.replace("./");

            return;
        }


    currentUser =
      session.user;


    adminEmail.textContent =
      currentUser.email ||
      "";


    /* -----------------------------------------------------
       VERIFY THIS USER IS ACTUALLY A PIWS ADMIN

       Being logged into Supabase alone is NOT enough.
    ----------------------------------------------------- */

    const {
      data: adminRecord,
      error: adminError
    } =
      await client

        .from(
          "piws_admins"
        )

        .select(
          "user_id"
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


    /* -----------------------------------------------------
       START THE PAGE
    ----------------------------------------------------- */

    wireEvents();

    startIdleProtection();

    await loadEmployees();

  }


  /* =========================================================
     LOAD EMPLOYEES FROM SUPABASE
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

          .select(
            "*"
          )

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

        "Employees could not be loaded. Confirm that your account is authorized and the piws_employees RLS policies are active.",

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

    /* Total employee records */
    employeeTotalCount.textContent =
      employees.length;


    /* Active employees */
    employeeActiveCount.textContent =
      employees.filter(
        (employee) =>
          employee.employment_status ===
          "active"
      ).length;


    /* Employees currently on leave */
    employeeLeaveCount.textContent =
      employees.filter(
        (employee) =>
          employee.employment_status ===
          "on_leave"
      ).length;


    /*
      Inactive card combines:

      - inactive
      - terminated

      because both are no longer active workers.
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


    /*
      Get unique job titles.
    */
    const roles = [

      ...new Set(

        employees

          .map(
            (employee) =>
              employee.job_title
          )

          .filter(
            Boolean
          )

      )

    ].sort(
      (a, b) =>
        a.localeCompare(
          b
        )
    );


    employeeRoleFilter.innerHTML =

      '<option value="">All positions</option>' +

      roles

        .map(
          (role) =>

            `<option value="${esc(role)}">${esc(role)}</option>`

        )

        .join("");


    /*
      Preserve the user's current selection
      when refreshing employees.
    */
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

          .filter(
            Boolean
          )

          .join(
            " "
          )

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


              <!-- =========================================
                   EMPLOYEE
              ========================================== -->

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



              <!-- =========================================
                   POSITION
              ========================================== -->

              <td>

                ${esc(
                  employee.job_title
                )}

              </td>



              <!-- =========================================
                   START DATE
              ========================================== -->

              <td>

                ${esc(
                  formatDate(
                    employee.start_date
                  )
                )}

              </td>



              <!-- =========================================
                   SUPERVISOR
              ========================================== -->

              <td>

                ${esc(
                  textOrDash(
                    employee.supervisor_name
                  )
                )}

              </td>



              <!-- =========================================
                   STATUS
              ========================================== -->

              <td>

                <span
                  class="admin-status-badge"
                  data-status="${esc(
                    employee.employment_status
                  )}"
                >

                  ${esc(
                    formatStatus(
                      employee.employment_status
                    )
                  )}

                </span>

              </td>



              <!-- =========================================
                   DETAILS
              ========================================== -->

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
     EMPLOYEE DETAIL ITEM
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
            textOrDash(
              value
            )
          )}

        </span>

      </div>

    `;

  }


  /* =========================================================
     OPEN EMPLOYEE DETAILS
  ========================================================= */

  function openEmployeeDetails(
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


    /* -----------------------------------------------------
       EMPLOYEE NAME
    ----------------------------------------------------- */

    employeeDetailName.textContent =
      selectedEmployee.full_name;


    /* -----------------------------------------------------
       SUMMARY INFORMATION
    ----------------------------------------------------- */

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
          ? "Yes"
          : "—"
      )

    ].join("");


    /* -----------------------------------------------------
       FORM VALUES
    ----------------------------------------------------- */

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


    /* -----------------------------------------------------
       OPEN DIALOG
    ----------------------------------------------------- */

    employeeDialog.showModal();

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


    /* -----------------------------------------------------
       BASIC VALIDATION
    ----------------------------------------------------- */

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


    /* -----------------------------------------------------
       VALIDATE OPTIONAL WORK EMAIL
    ----------------------------------------------------- */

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

          .select(
            "*"
          )

          .single();


      if (
        error
      ) {

        throw error;

      }


      /*
        Replace the selected employee with
        the fresh database version.
      */
      selectedEmployee =
        data;


      /*
        Update employee inside the local employee array.
      */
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


      /*
        Refresh the visible employee summary.
      */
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
            ? "Yes"
            : "—"
        )

      ].join("");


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
     LOGOUT
  ========================================================= */

    async function logout() {
        stopIdleProtection();

        try {
            // Global logout:
            // revoke this PIWS admin session across browsers/devices.
            await client.auth.signOut({
            scope: "global"
            });
        } finally {
            location.replace("./");
        }
    }


  /* =========================================================
     AUTOMATIC INACTIVITY LOGOUT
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


    /*
      Avoid resetting timers many times per second
      while scrolling or moving around the page.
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
        logout,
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


    /* -----------------------------------------------------
       REFRESH EMPLOYEES
    ----------------------------------------------------- */

    refreshEmployeesButton.addEventListener(

      "click",

      loadEmployees

    );


    /* -----------------------------------------------------
       SEARCH
    ----------------------------------------------------- */

    employeeSearch.addEventListener(

      "input",

      renderEmployees

    );


    /* -----------------------------------------------------
       STATUS FILTER
    ----------------------------------------------------- */

    employeeStatusFilter.addEventListener(

      "change",

      renderEmployees

    );


    /* -----------------------------------------------------
       POSITION FILTER
    ----------------------------------------------------- */

    employeeRoleFilter.addEventListener(

      "change",

      renderEmployees

    );


    /* -----------------------------------------------------
       EMPLOYEE TABLE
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


    /* -----------------------------------------------------
       CLOSE EMPLOYEE DIALOG
    ----------------------------------------------------- */

    closeEmployeeDialog.addEventListener(

      "click",

      () => {

        employeeDialog.close();

      }

    );


    /* -----------------------------------------------------
       SAVE EMPLOYEE
    ----------------------------------------------------- */

    saveEmployeeButton.addEventListener(

      "click",

      saveEmployee

    );


    /* -----------------------------------------------------
       LOGOUT
    ----------------------------------------------------- */

    logoutButton.addEventListener(

      "click",

      logout

    );


    /* -----------------------------------------------------
       WATCH SUPABASE AUTHENTICATION

       If the session disappears, immediately return
       to the login page.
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

          location.replace(
            "./"
          );

        }

      }

    );

  }


  /* =========================================================
     START EMPLOYEE MANAGEMENT
  ========================================================= */

  initialize();

})();