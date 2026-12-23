(() => {
  "use strict";

  /* =========================================================
     CONSTANTS / LABELS
  ========================================================= */

  const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

  const SERVICE_LABELS = {
    landing_page: "Landing Page",
    business_website: "Business Website",
    corporate_website: "Corporate Website",
    restaurant_hospitality: "Restaurant / Hospitality",
    church_ministry: "Church / Ministry",
    real_estate: "Real Estate",
    fashion_product_showcase: "Fashion / Product Showcase",
    ecommerce: "E-Commerce",
    website_redesign: "Website Redesign",
    custom_web_system: "Custom Web System",
    portfolio_personal_brand: "Portfolio / Personal Brand",
    other: "Other"
  };

  const SOURCE_LABELS = {
    website: "Website",
    referral: "Referral",
    whatsapp: "WhatsApp",
    phone_call: "Phone Call",
    direct_outreach: "Direct Outreach",
    social_media: "Social Media",
    event_networking: "Event / Networking",
    returning_contact: "Returning Contact",
    other: "Other"
  };

  const ACTIVITY_LABELS = {
    lead_created: "Lead Created",
    call: "Call",
    whatsapp: "WhatsApp",
    email: "Email",
    meeting: "Meeting",
    follow_up_note: "Follow-Up Note",
    qualification_note: "Qualification Note",
    status_change: "Status Change",
    assignment_change: "Assignment Change",
    general_note: "General Note"
  };


  /* =========================================================
     DOM
  ========================================================= */

  const adminEmail =
    document.getElementById("admin-email");

  const logoutButton =
    document.getElementById("logout-button");

  const refreshLeadsButton =
    document.getElementById("refresh-leads-button");

  const addLeadButton =
    document.getElementById("add-lead-button");

  const leadTotalCount =
    document.getElementById("lead-total-count");

  const leadNewCount =
    document.getElementById("lead-new-count");

  const leadFollowupCount =
    document.getElementById("lead-followup-count");

  const leadQualifiedCount =
    document.getElementById("lead-qualified-count");

  const leadLostCount =
    document.getElementById("lead-lost-count");

  const leadSearch =
    document.getElementById("lead-search");

  const leadStatusFilter =
    document.getElementById("lead-status-filter");

  const leadServiceFilter =
    document.getElementById("lead-service-filter");

  const leadSourceFilter =
    document.getElementById("lead-source-filter");

  const leadAssignedFilter =
    document.getElementById("lead-assigned-filter");

  const leadDashboardMessage =
    document.getElementById("lead-dashboard-message");

  const leadsBody =
    document.getElementById("leads-body");


  /* Add lead dialog */

  const addLeadDialog =
    document.getElementById("add-lead-dialog");

  const closeAddLeadDialog =
    document.getElementById("close-add-lead-dialog");

  const cancelAddLeadButton =
    document.getElementById("cancel-add-lead-button");

  const addLeadForm =
    document.getElementById("add-lead-form");

  const newContactName =
    document.getElementById("new-contact-name");

  const newBusinessName =
    document.getElementById("new-business-name");

  const newEmail =
    document.getElementById("new-email");

  const newPhone =
    document.getElementById("new-phone");

  const newWhatsapp =
    document.getElementById("new-whatsapp");

  const newPreferredContact =
    document.getElementById("new-preferred-contact");

  const newCity =
    document.getElementById("new-city");

  const newState =
    document.getElementById("new-state");

  const newServiceInterest =
    document.getElementById("new-service-interest");

  const newBudgetRange =
    document.getElementById("new-budget-range");

  const newLeadSource =
    document.getElementById("new-lead-source");

  const newAssignedEmployee =
    document.getElementById("new-assigned-employee");

  const newProjectSummary =
    document.getElementById("new-project-summary");

  const newPrivateNotes =
    document.getElementById("new-private-notes");

  const addLeadMessage =
    document.getElementById("add-lead-message");

  const saveNewLeadButton =
    document.getElementById("save-new-lead-button");


  /* Lead detail dialog */

  const leadDialog =
    document.getElementById("lead-dialog");

  const closeLeadDialog =
    document.getElementById("close-lead-dialog");

  const leadDetailTitle =
    document.getElementById("lead-detail-title");

  const leadSummary =
    document.getElementById("lead-summary");

  const leadStatus =
    document.getElementById("lead-status");

  const leadPriority =
    document.getElementById("lead-priority");

  const leadAssignedEmployee =
    document.getElementById("lead-assigned-employee");

  const leadNextFollowUp =
    document.getElementById("lead-next-follow-up");

  const leadServiceInterest =
    document.getElementById("lead-service-interest");

  const leadBudgetRange =
    document.getElementById("lead-budget-range");

  const leadProjectSummary =
    document.getElementById("lead-project-summary");

  const leadPrivateNotes =
    document.getElementById("lead-private-notes");

  const leadLostReason =
    document.getElementById("lead-lost-reason");

  const leadDetailMessage =
    document.getElementById("lead-detail-message");

  const saveLeadButton =
    document.getElementById("save-lead-button");


  /* Lead activity */

  const leadActivityType =
    document.getElementById("lead-activity-type");

  const leadActivityTitle =
    document.getElementById("lead-activity-title");

  const leadActivityNotes =
    document.getElementById("lead-activity-notes");

  const leadActivityMessage =
    document.getElementById("lead-activity-message");

  const addLeadActivityButton =
    document.getElementById("add-lead-activity-button");

  const leadActivityList =
    document.getElementById("lead-activity-list");


  /* =========================================================
     STATE
  ========================================================= */

  let client = null;
  let currentUser = null;
  let currentAdminDisplayName = "PIWS Administrator";

  let leads = [];
  let employees = [];
  let selectedLead = null;
  let selectedLeadActivities = [];
  // Resolve historical actors with the existing administrator-only RPC.
  let employeeActivityActors = new Map();
  let activityRequest = 0;

  let idleTimer = null;
  let lastActivityReset = 0;


  /* =========================================================
     HELPERS
  ========================================================= */

  function configured() {
    return Boolean(
      window.PIWS_SUPABASE_URL &&
      window.PIWS_SUPABASE_PUBLISHABLE_KEY &&
      !window.PIWS_SUPABASE_URL.includes("YOUR_") &&
      !window.PIWS_SUPABASE_PUBLISHABLE_KEY.includes("YOUR_")
    );
  }


  function esc(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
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


  function formatStatus(value) {
    if (!value) return "Unknown";

    return String(value)
      .replaceAll("_", " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }


  function formatService(value) {
    return SERVICE_LABELS[value] || formatStatus(value);
  }


  function formatSource(value) {
    return SOURCE_LABELS[value] || formatStatus(value);
  }


  function formatActivity(value) {
    return ACTIVITY_LABELS[value] || formatStatus(value);
  }


  function formatDate(value) {
    if (!value) return "—";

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


  function formatDateTime(value) {
    if (!value) return "—";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "—";
    }

    return new Intl.DateTimeFormat(
      "en-US",
      {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
      }
    ).format(date);
  }


  function toDateTimeLocal(value) {
    if (!value) return "";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "";
    }

    const pad = (number) =>
      String(number).padStart(2, "0");

    return [
      date.getFullYear(),
      "-",
      pad(date.getMonth() + 1),
      "-",
      pad(date.getDate()),
      "T",
      pad(date.getHours()),
      ":",
      pad(date.getMinutes())
    ].join("");
  }


  function toIsoOrNull(value) {
    if (!value) return null;

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return null;
    }

    return date.toISOString();
  }


  function showMessage(
    element,
    message,
    type = "info"
  ) {
    if (!element) return;

    element.textContent = message;
    element.className =
      `admin-message show ${type}`;
  }


  function clearMessage(element) {
    if (!element) return;

    element.textContent = "";
    element.className = "admin-message";
  }


  function employeeById(employeeId) {
    if (!employeeId) return null;

    return employees.find(
      (employee) => employee.id === employeeId
    ) || null;
  }


  function employeeName(employeeId) {
    const employee = employeeById(employeeId);

    if (!employee) {
      return "Unassigned";
    }

    return (
      employee.full_name ||
      employee.employee_number ||
      "PIWS Employee"
    );
  }


  function isFollowUpDue(lead) {
    if (!lead?.next_follow_up_at) return false;

    if (
      lead.status === "qualified" ||
      lead.status === "lost" ||
      lead.status === "spam_invalid"
    ) {
      return false;
    }

    const date =
      new Date(lead.next_follow_up_at);

    if (Number.isNaN(date.getTime())) {
      return false;
    }

    return date.getTime() <= Date.now();
  }


  function followUpClass(lead) {
    if (!lead?.next_follow_up_at) {
      return "";
    }

    const date =
      new Date(lead.next_follow_up_at);

    if (Number.isNaN(date.getTime())) {
      return "";
    }

    const now = new Date();

    if (date.getTime() < now.getTime()) {
      return "piws-followup-overdue";
    }

    if (
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate()
    ) {
      return "piws-followup-today";
    }

    return "";
  }


  /* =========================================================
     OPTIONS
  ========================================================= */

  function populateServiceSelects() {
    const options = Object.entries(SERVICE_LABELS)
      .map(
        ([value, label]) =>
          `<option value="${esc(value)}">${esc(label)}</option>`
      )
      .join("");

    newServiceInterest.innerHTML =
      '<option value="">Choose service</option>' +
      options;

    leadServiceInterest.innerHTML =
      options;

    leadServiceFilter.innerHTML =
      '<option value="">All services</option>' +
      options;
  }


  function populateSourceFilter() {
    const options = Object.entries(SOURCE_LABELS)
      .map(
        ([value, label]) =>
          `<option value="${esc(value)}">${esc(label)}</option>`
      )
      .join("");

    leadSourceFilter.innerHTML =
      '<option value="">All sources</option>' +
      options;
  }


  function populateEmployeeSelects() {
    const activeEmployees =
      employees
        .filter(
          (employee) =>
            employee.employment_status === "active"
        )
        .sort(
          (a, b) =>
            String(a.full_name || "")
              .localeCompare(
                String(b.full_name || "")
              )
        );

    const options =
      activeEmployees
        .map((employee) => {
          const label = [
            employee.full_name,
            employee.employee_number
          ]
            .filter(Boolean)
            .join(" • ");

          return `
            <option value="${esc(employee.id)}">
              ${esc(label)}
            </option>
          `;
        })
        .join("");

    newAssignedEmployee.innerHTML =
      '<option value="">Unassigned</option>' +
      options;

    leadAssignedEmployee.innerHTML =
      '<option value="">Unassigned</option>' +
      options;

    leadAssignedFilter.innerHTML =
      '<option value="">All staff / unassigned</option>' +
      activeEmployees
        .map(
          (employee) => `
            <option value="${esc(employee.id)}">
              ${esc(employee.full_name || employee.employee_number)}
            </option>
          `
        )
        .join("");
  }


  /* =========================================================
     INITIALIZE / AUTHORIZATION
  ========================================================= */

  async function initialize() {
    if (!configured()) {
      location.replace("./");
      return;
    }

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
      await client.auth.signOut({
        scope: "local"
      });

      location.replace("./");
      return;
    }

    currentUser = session.user;

    adminEmail.textContent =
      currentUser.email || "";

    const {
      data: adminRecord,
      error: adminError
    } =
      await client
        .from("piws_admins")
        .select("user_id, display_name")
        .eq("user_id", currentUser.id)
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

    populateServiceSelects();
    populateSourceFilter();

    wireEvents();
    startIdleProtection();

    await loadEmployees();
    await loadLeads();
  }


  /* =========================================================
     EMPLOYEES
  ========================================================= */

  async function loadEmployees() {
    try {
      const {
        data,
        error
      } =
        await client
          .from("piws_employees")
          .select(`
            id,
            employee_number,
            full_name,
            job_title,
            employment_status
          `)
          .order(
            "full_name",
            {
              ascending: true
            }
          );

      if (error) throw error;

      employees = data || [];

      populateEmployeeSelects();
    } catch (error) {
      console.error(
        "Unable to load employees:",
        error
      );

      employees = [];

      populateEmployeeSelects();

      showMessage(
        leadDashboardMessage,
        "Leads can load, but employee assignments are unavailable.",
        "error"
      );
    }
  }


  /* =========================================================
     LOAD / RENDER LEADS
  ========================================================= */

  async function loadLeads() {
    clearMessage(
      leadDashboardMessage
    );

    refreshLeadsButton.disabled = true;
    refreshLeadsButton.textContent =
      "Refreshing…";

    leadsBody.innerHTML = `
      <tr>
        <td
          colspan="8"
          class="admin-empty-cell"
        >
          Loading leads…
        </td>
      </tr>
    `;

    try {
      const {
        data,
        error
      } =
        await client
          .from("client_leads")
          .select("*")
          .order(
            "created_at",
            {
              ascending: false
            }
          );

      if (error) throw error;

      leads = data || [];

      updateStats();
      renderLeads();

    } catch (error) {
      console.error(
        "Unable to load leads:",
        error
      );

      leads = [];

      updateStats();

      leadsBody.innerHTML = `
        <tr>
          <td
            colspan="8"
            class="admin-empty-cell"
          >
            Leads could not be loaded.
          </td>
        </tr>
      `;

      showMessage(
        leadDashboardMessage,
        "Leads could not be loaded. Confirm the Step 7A database setup and admin authorization.",
        "error"
      );
    } finally {
      refreshLeadsButton.disabled = false;
      refreshLeadsButton.textContent =
        "Refresh Leads";
    }
  }


  function updateStats() {
    leadTotalCount.textContent =
      leads.length;

    leadNewCount.textContent =
      leads.filter(
        (lead) => lead.status === "new"
      ).length;

    leadFollowupCount.textContent =
      leads.filter(isFollowUpDue).length;

    leadQualifiedCount.textContent =
      leads.filter(
        (lead) =>
          lead.status === "qualified"
      ).length;

    leadLostCount.textContent =
      leads.filter(
        (lead) =>
          lead.status === "lost"
      ).length;
  }


  function filteredLeads() {
    const searchText =
      leadSearch.value
        .trim()
        .toLowerCase();

    const status =
      leadStatusFilter.value;

    const service =
      leadServiceFilter.value;

    const source =
      leadSourceFilter.value;

    const assigned =
      leadAssignedFilter.value;

    return leads.filter((lead) => {
      if (
        status &&
        lead.status !== status
      ) {
        return false;
      }

      if (
        service &&
        lead.service_interest !== service
      ) {
        return false;
      }

      if (
        source &&
        lead.lead_source !== source
      ) {
        return false;
      }

      if (
        assigned &&
        lead.assigned_employee_id !== assigned
      ) {
        return false;
      }

      if (!searchText) {
        return true;
      }

      const haystack = [
        lead.lead_number,
        lead.contact_name,
        lead.business_name,
        lead.email,
        lead.phone,
        lead.whatsapp,
        lead.city,
        lead.state,
        formatService(
          lead.service_interest
        ),
        employeeName(
          lead.assigned_employee_id
        )
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(
        searchText
      );
    });
  }


  function renderLeads() {
    const records =
      filteredLeads();

    if (!records.length) {
      leadsBody.innerHTML = `
        <tr>
          <td
            colspan="8"
            class="admin-empty-cell"
          >
            No leads match the current filters.
          </td>
        </tr>
      `;

      return;
    }

    leadsBody.innerHTML =
      records
        .map((lead) => {

          const leadName =
            lead.business_name ||
            lead.contact_name ||
            "Unnamed lead";

          const secondaryName =
            lead.business_name
              ? lead.contact_name
              : lead.email ||
                lead.phone ||
                lead.whatsapp ||
                "";

          return `
            <tr>

              <td>
                <span class="piws-lead-primary">
                  ${esc(leadName)}
                </span>

                ${
                  secondaryName
                    ? `
                      <span class="piws-lead-secondary">
                        ${esc(secondaryName)}
                      </span>
                    `
                    : ""
                }

                <span class="piws-lead-number">
                  ${esc(
                    lead.lead_number ||
                    "Pending lead number"
                  )}
                </span>
              </td>


              <td>
                ${esc(
                  formatService(
                    lead.service_interest
                  )
                )}
              </td>


              <td>
                ${esc(
                  formatSource(
                    lead.lead_source
                  )
                )}
              </td>


              <td>
                ${esc(
                  employeeName(
                    lead.assigned_employee_id
                  )
                )}
              </td>


              <td
                class="${esc(
                  followUpClass(lead)
                )}"
              >
                ${
                  lead.next_follow_up_at
                    ? esc(
                        formatDateTime(
                          lead.next_follow_up_at
                        )
                      )
                    : "—"
                }
              </td>


              <td>
                <span
                  class="piws-lead-status"
                  data-status="${esc(
                    lead.status
                  )}"
                >
                  ${esc(
                    formatStatus(
                      lead.status
                    )
                  )}
                </span>

                <br>

                <span
                  class="piws-lead-priority"
                  data-priority="${esc(
                    lead.priority
                  )}"
                  style="margin-top:6px;"
                >
                  ${esc(
                    formatStatus(
                      lead.priority
                    )
                  )}
                </span>
              </td>


              <td>
                ${esc(
                  formatDate(
                    lead.created_at
                  )
                )}
              </td>


              <td>
                <button
                  type="button"
                  class="admin-secondary-button piws-view-lead-button"
                  data-lead-id="${esc(
                    lead.id
                  )}"
                >
                  View
                </button>
              </td>

            </tr>
          `;
        })
        .join("");

    document
      .querySelectorAll(
        ".piws-view-lead-button"
      )
      .forEach((button) => {
        button.addEventListener(
          "click",
          () => {
            openLead(
              button.dataset.leadId
            );
          }
        );
      });
  }


  /* =========================================================
     MANUAL ADD LEAD
  ========================================================= */

  function resetAddLeadForm() {
    addLeadForm.reset();

    newLeadSource.value =
      "referral";

    clearMessage(
      addLeadMessage
    );
  }


  async function createLead(event) {
    event.preventDefault();

    clearMessage(
      addLeadMessage
    );

    const contactName =
      newContactName.value.trim();

    const serviceInterest =
      newServiceInterest.value;

    const projectSummary =
      newProjectSummary.value.trim();

    const email =
      newEmail.value.trim();

    const phone =
      newPhone.value.trim();

    const whatsapp =
      newWhatsapp.value.trim();

    if (!contactName) {
      showMessage(
        addLeadMessage,
        "Contact name is required.",
        "error"
      );

      return;
    }

    if (!serviceInterest) {
      showMessage(
        addLeadMessage,
        "Choose the service the prospect is interested in.",
        "error"
      );

      return;
    }

    if (!projectSummary) {
      showMessage(
        addLeadMessage,
        "Enter a short summary of what the prospect needs.",
        "error"
      );

      return;
    }

    if (
      !email &&
      !phone &&
      !whatsapp
    ) {
      showMessage(
        addLeadMessage,
        "Enter at least one contact method: email, phone, or WhatsApp.",
        "error"
      );

      return;
    }

    saveNewLeadButton.disabled = true;
    saveNewLeadButton.textContent =
      "Creating…";

    try {
      const assignedEmployeeId =
        newAssignedEmployee.value ||
        null;

      const {
        data,
        error
      } =
        await client
          .from("client_leads")
          .insert({
            contact_name:
              contactName,

            business_name:
              newBusinessName.value.trim() ||
              null,

            email:
              email || null,

            phone:
              phone || null,

            whatsapp:
              whatsapp || null,

            preferred_contact_method:
              newPreferredContact.value ||
              null,

            city:
              newCity.value.trim() ||
              null,

            state:
              newState.value.trim() ||
              null,

            country:
              "Nigeria",

            service_interest:
              serviceInterest,

            project_summary:
              projectSummary,

            budget_range:
              newBudgetRange.value.trim() ||
              null,

            lead_source:
              newLeadSource.value,

            status:
              assignedEmployeeId
                ? "assigned"
                : "new",

            priority:
              "normal",

            assigned_employee_id:
              assignedEmployeeId,

            private_notes:
              newPrivateNotes.value.trim() ||
              null,

            created_by:
              currentUser.id,

            updated_by:
              currentUser.id
          })
          .select("*")
          .single();

      if (error) throw error;


      /*
        The database automatically logs "Lead created".
        If the record is created already assigned, add the
        initial assignment to the activity journal too.
      */
      if (assignedEmployeeId) {
        const {
          error: activityError
        } =
          await client
            .from(
              "lead_activity_history"
            )
            .insert({
              lead_id:
                data.id,

              activity_type:
                "assignment_change",

              activity_title:
                "Lead assigned",

              activity_notes:
                `Lead assigned to ${employeeName(
                  assignedEmployeeId
                )} when the record was created.`,

              old_assigned_employee_id:
                null,

              new_assigned_employee_id:
                assignedEmployeeId,

              created_by:
                currentUser.id
            });

        if (activityError) {
          console.warn(
            "Lead created, but initial assignment activity could not be recorded:",
            activityError
          );
        }
      }

      resetAddLeadForm();
      addLeadDialog.close();

      showMessage(
        leadDashboardMessage,
        `${data.lead_number} created successfully.`,
        "success"
      );

      await loadLeads();

    } catch (error) {
      console.error(
        "Unable to create lead:",
        error
      );

      showMessage(
        addLeadMessage,
        error?.message ||
          "The lead could not be created.",
        "error"
      );
    } finally {
      saveNewLeadButton.disabled = false;
      saveNewLeadButton.textContent =
        "Create Lead";
    }
  }


  /* =========================================================
     OPEN / RENDER LEAD
  ========================================================= */

  async function openLead(leadId) {
    clearMessage(
      leadDetailMessage
    );

    clearMessage(
      leadActivityMessage
    );

    selectedLead =
      leads.find(
        (lead) => lead.id === leadId
      ) || null;

    if (!selectedLead) {
      return;
    }

    leadDetailTitle.textContent =
      selectedLead.business_name ||
      selectedLead.contact_name ||
      "Lead Details";

    renderLeadSummary();

    leadStatus.value =
      selectedLead.status ||
      "new";

    leadPriority.value =
      selectedLead.priority ||
      "normal";

    leadAssignedEmployee.value =
      selectedLead.assigned_employee_id ||
      "";

    leadNextFollowUp.value =
      toDateTimeLocal(
        selectedLead.next_follow_up_at
      );

    leadServiceInterest.value =
      selectedLead.service_interest ||
      "other";

    leadBudgetRange.value =
      selectedLead.budget_range ||
      "";

    leadProjectSummary.value =
      selectedLead.project_summary ||
      "";

    leadPrivateNotes.value =
      selectedLead.private_notes ||
      "";

    leadLostReason.value =
      selectedLead.lost_reason ||
      "";

    resetActivityForm();

    leadDialog.showModal();

    await loadLeadActivities(
      selectedLead.id
    );
  }


  function renderLeadSummary() {
    if (!selectedLead) {
      leadSummary.innerHTML = "";
      return;
    }

    const phoneValue =
      selectedLead.phone ||
      selectedLead.whatsapp ||
      "";

    leadSummary.innerHTML = `
      ${summaryCard(
        "Lead ID",
        selectedLead.lead_number
      )}

      ${summaryCard(
        "Contact",
        selectedLead.contact_name
      )}

      ${summaryCard(
        "Business",
        selectedLead.business_name
      )}

      ${summaryCard(
        "Email",
        selectedLead.email,
        selectedLead.email
          ? `mailto:${selectedLead.email}`
          : null
      )}

      ${summaryCard(
        "Phone / WhatsApp",
        phoneValue,
        phoneValue
          ? `tel:${phoneValue}`
          : null
      )}

      ${summaryCard(
        "Location",
        [
          selectedLead.city,
          selectedLead.state,
          selectedLead.country
        ]
          .filter(Boolean)
          .join(", ")
      )}

      ${summaryCard(
        "Source",
        formatSource(
          selectedLead.lead_source
        )
      )}

      ${summaryCard(
        "Preferred Contact",
        formatStatus(
          selectedLead.preferred_contact_method
        )
      )}

      ${summaryCard(
        "Created",
        formatDateTime(
          selectedLead.created_at
        )
      )}
    `;
  }


  function summaryCard(
    label,
    value,
    href = null
  ) {
    const display =
      textOrDash(value);

    return `
      <article class="piws-lead-summary-card">

        <strong>
          ${esc(label)}
        </strong>

        ${
          href
            ? `
              <a href="${esc(href)}">
                ${esc(display)}
              </a>
            `
            : `
              <span>
                ${esc(display)}
              </span>
            `
        }

      </article>
    `;
  }


  /* =========================================================
     SAVE LEAD
  ========================================================= */

  async function saveLead() {
    if (!selectedLead) {
      return;
    }

    clearMessage(
      leadDetailMessage
    );

    saveLeadButton.disabled = true;
    saveLeadButton.textContent =
      "Saving…";

    try {
      const updates = {
        status:
          leadStatus.value,

        priority:
          leadPriority.value,

        assigned_employee_id:
          leadAssignedEmployee.value ||
          null,

        next_follow_up_at:
          toIsoOrNull(
            leadNextFollowUp.value
          ),

        service_interest:
          leadServiceInterest.value,

        budget_range:
          leadBudgetRange.value.trim() ||
          null,

        project_summary:
          leadProjectSummary.value.trim(),

        private_notes:
          leadPrivateNotes.value.trim() ||
          null,

        lost_reason:
          leadLostReason.value.trim() ||
          null,

        updated_by:
          currentUser.id
      };

      if (!updates.project_summary) {
        throw new Error(
          "Project / inquiry summary cannot be empty."
        );
      }

      const {
        data,
        error
      } =
        await client
          .from("client_leads")
          .update(updates)
          .eq("id", selectedLead.id)
          .select("*")
          .single();

      if (error) throw error;

      selectedLead = data;

      const index =
        leads.findIndex(
          (lead) =>
            lead.id === data.id
        );

      if (index >= 0) {
        leads[index] = data;
      }

      updateStats();
      renderLeads();
      renderLeadSummary();

      showMessage(
        leadDetailMessage,
        "Lead saved successfully.",
        "success"
      );

      await loadLeadActivities(
        data.id
      );

    } catch (error) {
      console.error(
        "Unable to save lead:",
        error
      );

      showMessage(
        leadDetailMessage,
        error?.message ||
          "The lead could not be saved.",
        "error"
      );
    } finally {
      saveLeadButton.disabled = false;
      saveLeadButton.textContent =
        "Save Lead";
    }
  }


  /* =========================================================
     ACTIVITY JOURNAL
  ========================================================= */

  function resetActivityForm() {
    leadActivityType.value = "";
    leadActivityTitle.value = "";
    leadActivityNotes.value = "";

    clearMessage(
      leadActivityMessage
    );
  }


  async function loadEmployeeActivityActors() {
    const labels = new Map();
    try {
      const {data, error} = await client.rpc("piws_staff_admin_list_accounts");
      if (!error && Array.isArray(data)) {
        for (const account of data) {
          if (typeof account.auth_user_id === "string" &&
              typeof account.full_name === "string" &&
              typeof account.employee_number === "string") {
            labels.set(account.auth_user_id,
              account.full_name + " · Employee (" + account.employee_number + ")");
          }
        }
      }
    } catch (_) {
      // Lack of a directory response must never mislabel a staff actor as admin.
    }
    return labels;
  }

  function labelActivityActor(actorId) {
    if (!actorId) return "System / actor unavailable";
    if (actorId === currentUser?.id) return currentAdminDisplayName;
    return employeeActivityActors.get(actorId) || "PIWS user (identity unavailable)";
  }

  async function loadLeadActivities(
    leadId
  ) {
    const request = ++activityRequest;
    employeeActivityActors = new Map();
    leadActivityList.innerHTML = `
      <p class="admin-status-history-empty">
        Loading lead activity…
      </p>
    `;

    try {
      const {
        data,
        error
      } =
        await client
          .from(
            "lead_activity_history"
          )
          .select("*")
          .eq(
            "lead_id",
            leadId
          )
          .order(
            "created_at",
            {
              ascending: false
            }
          );

      if (error) throw error;

      const labels = await loadEmployeeActivityActors();
      if (request !== activityRequest || selectedLead?.id !== leadId) return;
      employeeActivityActors = labels;
      selectedLeadActivities =
        data || [];

      renderLeadActivities();

    } catch (error) {
      if (request !== activityRequest || selectedLead?.id !== leadId) return;
      console.error(
        "Unable to load lead activity:",
        error
      );

      selectedLeadActivities = [];

      leadActivityList.innerHTML = `
        <p class="admin-status-history-empty">
          Lead activity could not be loaded.
        </p>
      `;
    }
  }


  function renderLeadActivities() {
    if (!selectedLeadActivities.length) {
      leadActivityList.innerHTML = `
        <p class="admin-status-history-empty">
          No lead activity has been recorded yet.
        </p>
      `;

      return;
    }

    leadActivityList.innerHTML =
      selectedLeadActivities
        .map((activity) => {

          const author = labelActivityActor(activity.created_by);

          return `
            <article class="piws-lead-activity-item">

              <h4>
                ${esc(
                  activity.activity_title
                )}
              </h4>

              <p class="piws-lead-activity-meta">
                ${esc(
                  formatActivity(
                    activity.activity_type
                  )
                )}
                •
                ${esc(
                  formatDateTime(
                    activity.created_at
                  )
                )}
                •
                ${esc(author)}
              </p>

              ${
                activity.activity_notes
                  ? `
                    <p class="piws-lead-activity-notes">
                      ${esc(
                        activity.activity_notes
                      )}
                    </p>
                  `
                  : ""
              }

            </article>
          `;
        })
        .join("");
  }


  async function addLeadActivity() {
    if (!selectedLead) {
      return;
    }

    clearMessage(
      leadActivityMessage
    );

    const type =
      leadActivityType.value;

    const title =
      leadActivityTitle.value.trim();

    const notes =
      leadActivityNotes.value.trim();

    if (!type) {
      showMessage(
        leadActivityMessage,
        "Choose an activity type.",
        "error"
      );

      return;
    }

    if (!title) {
      showMessage(
        leadActivityMessage,
        "Enter an activity title.",
        "error"
      );

      return;
    }

    addLeadActivityButton.disabled = true;
    addLeadActivityButton.textContent =
      "Adding…";

    try {
      const {
        data,
        error
      } =
        await client
          .from(
            "lead_activity_history"
          )
          .insert({
            lead_id:
              selectedLead.id,

            activity_type:
              type,

            activity_title:
              title,

            activity_notes:
              notes || null,

            created_by:
              currentUser.id
          })
          .select("*")
          .single();

      if (error) throw error;

      selectedLeadActivities.unshift(
        data
      );

      renderLeadActivities();
      resetActivityForm();

      showMessage(
        leadActivityMessage,
        "Lead activity added successfully.",
        "success"
      );

    } catch (error) {
      console.error(
        "Unable to add lead activity:",
        error
      );

      showMessage(
        leadActivityMessage,
        error?.message ||
          "The lead activity could not be added.",
        "error"
      );
    } finally {
      addLeadActivityButton.disabled = false;
      addLeadActivityButton.textContent =
        "Add Activity";
    }
  }


  /* =========================================================
     LOGOUT / IDLE SESSION
  ========================================================= */

  async function logOut() {
    if (!client) return;

    logoutButton.disabled = true;

    try {
      await client.auth.signOut({
        scope: "global"
      });
    } catch (error) {
      console.error(
        "Logout error:",
        error
      );
    } finally {
      location.replace("./");
    }
  }


  function startIdleProtection() {
    resetIdleTimer();

    [
      "mousemove",
      "mousedown",
      "keydown",
      "touchstart",
      "scroll"
    ].forEach((eventName) => {
      window.addEventListener(
        eventName,
        resetIdleTimer,
        {
          passive: true
        }
      );
    });
  }


  function resetIdleTimer() {
    const now = Date.now();

    /*
      Avoid resetting the timer hundreds of times per second
      during mouse movement.
    */
    if (
      now - lastActivityReset <
      1000
    ) {
      return;
    }

    lastActivityReset = now;

    window.clearTimeout(
      idleTimer
    );

    idleTimer =
      window.setTimeout(
        idleLogout,
        IDLE_TIMEOUT_MS
      );
  }


  async function idleLogout() {
    if (client) {
      try {
        await client.auth.signOut({
          scope: "local"
        });
      } catch (error) {
        console.error(
          "Idle logout error:",
          error
        );
      }
    }

    location.replace(
      "./?reason=idle"
    );
  }


  /* =========================================================
     EVENTS
  ========================================================= */

  function wireEvents() {
    refreshLeadsButton.addEventListener(
      "click",
      loadLeads
    );

    addLeadButton.addEventListener(
      "click",
      () => {
        resetAddLeadForm();
        addLeadDialog.showModal();
      }
    );

    closeAddLeadDialog.addEventListener(
      "click",
      () => {
        addLeadDialog.close();
      }
    );

    cancelAddLeadButton.addEventListener(
      "click",
      () => {
        addLeadDialog.close();
      }
    );

    addLeadForm.addEventListener(
      "submit",
      createLead
    );

    closeLeadDialog.addEventListener(
      "click",
      () => {
        leadDialog.close();
      }
    );

    saveLeadButton.addEventListener(
      "click",
      saveLead
    );

    addLeadActivityButton.addEventListener(
      "click",
      addLeadActivity
    );

    [
      leadSearch,
      leadStatusFilter,
      leadServiceFilter,
      leadSourceFilter,
      leadAssignedFilter
    ].forEach((element) => {
      element.addEventListener(
        element.tagName === "INPUT"
          ? "input"
          : "change",
        renderLeads
      );
    });

    logoutButton.addEventListener(
      "click",
      logOut
    );


    /*
      Clicking the dark backdrop closes the dialog,
      but clicking inside the dialog does not.
    */
    [
      addLeadDialog,
      leadDialog
    ].forEach((dialog) => {
      dialog.addEventListener(
        "click",
        (event) => {
          if (
            event.target === dialog
          ) {
            dialog.close();
          }
        }
      );
    });
  }


  /* =========================================================
     START
  ========================================================= */

  initialize();

})();
