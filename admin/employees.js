(() => {
  "use strict";

  /* =========================================================
     PIWS EMPLOYEE MANAGEMENT

     Handles:
     - Admin authentication and authorization
     - Employee loading/search/filtering
     - Employee details and updates
     - Employment status history
     - Private employee document upload/open/delete
     - Employee activity / management journal
     - Printable PIWS Staff ID Card + employee-ID QR code
     - Global manual logout
     - Local inactivity logout
  ========================================================= */

  const IDLE_LIMIT_MS = 30 * 60 * 1000;

  const EMPLOYEE_DOCUMENT_BUCKET = "employee-documents";
  const MAX_DOCUMENT_SIZE_BYTES = 5 * 1024 * 1024;

  /* =========================================================
     STAFF PHOTO SETTINGS
  ========================================================= */

  const STAFF_PHOTO_BUCKET = "staff-photos";
  const MAX_STAFF_PHOTO_SIZE_BYTES = 2 * 1024 * 1024;

  /*
    Public PIWS employee verification page.

    The Staff ID QR code will point here using the
    employee's random verification_token.
  */
  const PIWS_EMPLOYEE_VERIFY_URL =
    "https://paulikeifun.com/verify-employee/";

  const ALLOWED_STAFF_PHOTO_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp"
  ]);

  const ALLOWED_DOCUMENT_EXTENSIONS = new Set([
    "pdf",
    "doc",
    "docx"
  ]);

  const MIME_BY_EXTENSION = {
    pdf: "application/pdf",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  };

  const DOCUMENT_TYPE_LABELS = {
    employment_agreement: "Employment Agreement",
    policy_acknowledgment: "Policy Acknowledgment",
    training_certificate: "Training Certificate",
    performance_review: "Performance Review",
    leave_document: "Leave Document",
    role_document: "Role / Position Document",
    other: "Other"
  };

  const ACTIVITY_TYPE_LABELS = {
    general_note: "General Note",
    training: "Training",
    performance: "Performance",
    leave: "Leave",
    recognition: "Recognition",
    warning: "Warning",
    other: "Other"
  };

  /* =========================================================
     PAGE ELEMENTS
  ========================================================= */

  const adminEmail = document.getElementById("admin-email");
  const logoutButton = document.getElementById("logout-button");
  const refreshEmployeesButton = document.getElementById("refresh-employees-button");

  const employeeTotalCount = document.getElementById("employee-total-count");
  const employeeActiveCount = document.getElementById("employee-active-count");
  const employeeLeaveCount = document.getElementById("employee-leave-count");
  const employeeInactiveCount = document.getElementById("employee-inactive-count");

  const employeeSearch = document.getElementById("employee-search");
  const employeeStatusFilter = document.getElementById("employee-status-filter");
  const employeeRoleFilter = document.getElementById("employee-role-filter");

  const employeesBody = document.getElementById("employees-body");
  const employeeDashboardMessage = document.getElementById("employee-dashboard-message");

  const employeeDialog = document.getElementById("employee-dialog");
  const closeEmployeeDialog = document.getElementById("close-employee-dialog");
  const employeeDetailName = document.getElementById("employee-detail-name");
  const employeeDetailContent = document.getElementById("employee-detail-content");
  const employeeStatus = document.getElementById("employee-status");
  const employeeWorkEmail = document.getElementById("employee-work-email");
  const employeeJobTitle = document.getElementById("employee-job-title");
  const employeeStartDate = document.getElementById("employee-start-date");
  const employeeSupervisor = document.getElementById("employee-supervisor");
  const employeeNotes = document.getElementById("employee-notes");
  const employeeDetailMessage = document.getElementById("employee-detail-message");
  const saveEmployeeButton = document.getElementById("save-employee-button");

  const employeeDocumentType = document.getElementById("employee-document-type");
  const employeeDocumentTitle = document.getElementById("employee-document-title");
  const employeeDocumentFile = document.getElementById("employee-document-file");
  const employeeDocumentMessage = document.getElementById("employee-document-message");
  const uploadEmployeeDocumentButton = document.getElementById("upload-employee-document-button");
  const employeeDocumentsList = document.getElementById("employee-documents-list");

  const employeeActivityType = document.getElementById("employee-activity-type");
  const employeeActivityTitle = document.getElementById("employee-activity-title");
  const employeeActivityNotes = document.getElementById("employee-activity-notes");
  const employeeActivityMessage = document.getElementById("employee-activity-message");
  const addEmployeeActivityButton = document.getElementById("add-employee-activity-button");
  const employeeActivityList = document.getElementById("employee-activity-list");

  const employeeStatusHistoryList = document.getElementById("employee-status-history-list");

  /* =========================================================
     STAFF PHOTO ELEMENTS
  ========================================================= */

  const employeeStaffPhotoPreview =
    document.getElementById("employee-staff-photo-preview");

  const employeeStaffPhotoPlaceholder =
    document.getElementById("employee-staff-photo-placeholder");

  const employeeStaffPhotoFile =
    document.getElementById("employee-staff-photo-file");

  const employeeStaffPhotoMessage =
    document.getElementById("employee-staff-photo-message");

  const uploadEmployeeStaffPhotoButton =
    document.getElementById("upload-employee-staff-photo-button");

  const removeEmployeeStaffPhotoButton =
    document.getElementById("remove-employee-staff-photo-button");

  /* =========================================================
     STAFF ID CARD ELEMENTS
  ========================================================= */

  const openEmployeeIdCardButton =
    document.getElementById("open-employee-id-card-button");

  const employeeIdCardDialog =
    document.getElementById("employee-id-card-dialog");

  const closeEmployeeIdCard =
    document.getElementById("close-employee-id-card");

  const printEmployeeIdCardButton =
    document.getElementById("print-employee-id-card-button");

  const staffCardName =
    document.getElementById("staff-card-name");

  const staffCardNumber =
    document.getElementById("staff-card-number");

  const staffCardPosition =
    document.getElementById("staff-card-position");

  const staffCardFooterNumber =
    document.getElementById("staff-card-footer-number");

  const staffCardQr =
    document.getElementById("staff-card-qr");

  /* =========================================================
     STATE
  ========================================================= */

  let client = null;
  let currentUser = null;
  let currentAdminDisplayName = "PIWS Administrator";
  let employees = [];
  let selectedEmployee = null;
  let selectedEmployeeDocuments = [];
  let selectedEmployeeActivities = [];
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

  function showMessage(element, text, type = "info") {
    if (!element) return;
    element.textContent = text;
    element.className = `admin-message show ${type}`;
  }

  function clearMessage(element) {
    if (!element) return;
    element.textContent = "";
    element.className = "admin-message";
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
    if (value === null || value === undefined || String(value).trim() === "") {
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

  function formatDocumentType(value) {
    return DOCUMENT_TYPE_LABELS[value] || formatStatus(value);
  }

  function formatActivityType(value) {
    return ACTIVITY_TYPE_LABELS[value] || formatStatus(value);
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(`${value}T12:00:00`);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric"
    }).format(date);
  }

  function formatDateTime(value) {
    if (!value) return "Unknown date";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Unknown date";
    return new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short"
    }).format(date);
  }

  function getFileExtension(fileName) {
    const parts = String(fileName || "").toLowerCase().split(".");
    if (parts.length < 2) return "";
    return parts.pop();
  }

  function getMimeTypeForFile(file) {
    const extension = getFileExtension(file?.name);
    return file?.type || MIME_BY_EXTENSION[extension] || "";
  }

  function sanitizeFileName(fileName) {
    const cleaned = String(fileName || "document")
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/_+/g, "_");
    return cleaned || "document";
  }

  function createDocumentId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function formatFileSize(bytes) {
    const size = Number(bytes);
    if (!Number.isFinite(size) || size < 0) return "Unknown size";
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  function validateDocumentFile(file) {
    if (!file) return "Choose a document to upload.";
    if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
      return "The document is larger than the 5 MB limit.";
    }

    const extension = getFileExtension(file.name);
    if (!ALLOWED_DOCUMENT_EXTENSIONS.has(extension)) {
      return "Only PDF, DOC, and DOCX files are allowed.";
    }

    const expectedMime = MIME_BY_EXTENSION[extension];
    if (file.type && expectedMime && file.type !== expectedMime) {
      return "The selected file type does not match its filename extension.";
    }

    return null;
  }


  /* =========================================================
     STAFF PHOTO HELPERS
  ========================================================= */

  function validateStaffPhotoFile(file) {
    if (!file) {
      return "Choose a staff photo to upload.";
    }

    if (file.size > MAX_STAFF_PHOTO_SIZE_BYTES) {
      return "The staff photo is larger than the 2 MB limit.";
    }

    if (!ALLOWED_STAFF_PHOTO_TYPES.has(file.type)) {
      return "Only JPG, PNG, and WebP staff photos are allowed.";
    }

    return null;
  }


  function getStaffPhotoPublicUrl(filePath) {
    if (!filePath || !client) return "";

    const { data } = client
      .storage
      .from(STAFF_PHOTO_BUCKET)
      .getPublicUrl(filePath);

    return data?.publicUrl || "";
  }


  function updateLocalEmployeeRecord(updatedEmployee) {
    if (!updatedEmployee) return;

    selectedEmployee = updatedEmployee;

    const employeeIndex = employees.findIndex(
      (employee) => employee.id === updatedEmployee.id
    );

    if (employeeIndex !== -1) {
      employees[employeeIndex] = updatedEmployee;
    }
  }


  function renderEmployeeStaffPhoto() {
    if (
      !employeeStaffPhotoPreview ||
      !employeeStaffPhotoPlaceholder ||
      !removeEmployeeStaffPhotoButton
    ) {
      return;
    }

    const publicUrl = getStaffPhotoPublicUrl(
      selectedEmployee?.staff_photo_path
    );

    if (publicUrl) {
      const version =
        selectedEmployee?.staff_photo_updated_at || Date.now();

      employeeStaffPhotoPreview.src =
        `${publicUrl}?v=${encodeURIComponent(version)}`;

      employeeStaffPhotoPreview.alt =
        `${selectedEmployee?.full_name || "Employee"} staff photo`;

      employeeStaffPhotoPreview.hidden = false;
      employeeStaffPhotoPlaceholder.hidden = true;
      removeEmployeeStaffPhotoButton.hidden = false;
    } else {
      employeeStaffPhotoPreview.removeAttribute("src");
      employeeStaffPhotoPreview.hidden = true;
      employeeStaffPhotoPlaceholder.hidden = false;
      removeEmployeeStaffPhotoButton.hidden = true;
    }
  }


  function ensureStaffCardPhotoElements() {
    const nameSection = document.querySelector(
      "#employee-id-card .piws-staff-card-name"
    );

    if (!nameSection) return null;

    let photoWrap =
      document.getElementById("staff-card-photo-wrap");

    let photo =
      document.getElementById("staff-card-photo");

    let placeholder =
      document.getElementById("staff-card-photo-placeholder");

    if (!photoWrap) {
      photoWrap = document.createElement("div");
      photoWrap.id = "staff-card-photo-wrap";
      photoWrap.className = "piws-staff-card-photo-wrap";
      photoWrap.style.marginBottom = "16px";

      photo = document.createElement("img");
      photo.id = "staff-card-photo";
      photo.className = "piws-staff-card-photo";
      photo.alt = "Employee staff photo";
      photo.hidden = true;

      placeholder = document.createElement("div");
      placeholder.id = "staff-card-photo-placeholder";
      placeholder.className = "piws-staff-card-photo-placeholder";
      placeholder.textContent = "No Photo";

      photoWrap.append(photo, placeholder);
      nameSection.prepend(photoWrap);
    }

    return {
      photoWrap,
      photo,
      placeholder
    };
  }


  function renderStaffCardPhoto() {
    const elements =
      ensureStaffCardPhotoElements();

    if (!elements) return;

    const publicUrl =
      getStaffPhotoPublicUrl(
        selectedEmployee?.staff_photo_path
      );

    if (publicUrl) {
      const version =
        selectedEmployee?.staff_photo_updated_at || Date.now();

      elements.photo.src =
        `${publicUrl}?v=${encodeURIComponent(version)}`;

      elements.photo.alt =
        `${selectedEmployee?.full_name || "Employee"} staff photo`;

      elements.photo.hidden = false;
      elements.placeholder.hidden = true;
    } else {
      elements.photo.removeAttribute("src");
      elements.photo.hidden = true;
      elements.placeholder.hidden = false;
    }
  }

  /* =========================================================
     INITIALIZE
  ========================================================= */

  async function initialize() {
    if (!configured()) {
      location.replace("./");
      return;
    }

    client = window.supabase.createClient(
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
    } = await client.auth.refreshSession();

    const session = refreshedSessionData?.session;

    if (refreshError || !session?.user) {
      await client.auth.signOut({ scope: "local" });
      location.replace("./");
      return;
    }

    currentUser = session.user;
    adminEmail.textContent = currentUser.email || "";

    const {
      data: adminRecord,
      error: adminError
    } = await client
      .from("piws_admins")
      .select("user_id, display_name")
      .eq("user_id", currentUser.id)
      .maybeSingle();

    if (adminError || !adminRecord) {
      await client.auth.signOut({ scope: "local" });
      location.replace("./?reason=unauthorized");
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
     EMPLOYEES
  ========================================================= */

  async function loadEmployees() {
    clearMessage(employeeDashboardMessage);

    refreshEmployeesButton.disabled = true;
    refreshEmployeesButton.textContent = "Refreshing…";

    employeesBody.innerHTML = `
      <tr>
        <td colspan="6" class="admin-empty-cell">
          Loading employees…
        </td>
      </tr>
    `;

    try {
      const { data, error } = await client
        .from("piws_employees")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;

      employees = data || [];
      updateEmployeeStats();
      populateRoleFilter();
      renderEmployees();
    } catch (error) {
      console.error("Unable to load PIWS employees:", error);

      employeesBody.innerHTML = `
        <tr>
          <td colspan="6" class="admin-empty-cell">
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
      refreshEmployeesButton.disabled = false;
      refreshEmployeesButton.textContent = "Refresh Employees";
    }
  }

  function updateEmployeeStats() {
    employeeTotalCount.textContent = employees.length;
    employeeActiveCount.textContent = employees.filter(
      (employee) => employee.employment_status === "active"
    ).length;
    employeeLeaveCount.textContent = employees.filter(
      (employee) => employee.employment_status === "on_leave"
    ).length;
    employeeInactiveCount.textContent = employees.filter(
      (employee) =>
        employee.employment_status === "inactive" ||
        employee.employment_status === "terminated"
    ).length;
  }

  function populateRoleFilter() {
    const currentValue = employeeRoleFilter.value;
    const roles = [
      ...new Set(employees.map((employee) => employee.job_title).filter(Boolean))
    ].sort((a, b) => a.localeCompare(b));

    employeeRoleFilter.innerHTML =
      '<option value="">All positions</option>' +
      roles
        .map((role) => `<option value="${esc(role)}">${esc(role)}</option>`)
        .join("");

    if (roles.includes(currentValue)) {
      employeeRoleFilter.value = currentValue;
    }
  }

  function filteredEmployees() {
    const searchText = employeeSearch.value.trim().toLowerCase();
    const selectedStatus = employeeStatusFilter.value;
    const selectedRole = employeeRoleFilter.value;

    return employees.filter((employee) => {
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

      const matchesSearch = !searchText || searchableText.includes(searchText);
      const matchesStatus =
        !selectedStatus || employee.employment_status === selectedStatus;
      const matchesRole = !selectedRole || employee.job_title === selectedRole;

      return matchesSearch && matchesStatus && matchesRole;
    });
  }

  function renderEmployees() {
    const rows = filteredEmployees();

    if (!rows.length) {
      employeesBody.innerHTML = `
        <tr>
          <td colspan="6" class="admin-empty-cell">
            No employees match the current filters.
          </td>
        </tr>
      `;
      return;
    }

    employeesBody.innerHTML = rows
      .map(
        (employee) => `
          <tr>
            <td>
              <span class="admin-applicant-name">
                ${esc(employee.full_name)}
              </span>
              <span class="admin-applicant-email">
                ${esc(employee.work_email || employee.personal_email || "No email")}
              </span>
            </td>
            <td>${esc(employee.job_title)}</td>
            <td>${esc(formatDate(employee.start_date))}</td>
            <td>${esc(textOrDash(employee.supervisor_name))}</td>
            <td>
              <span class="admin-status-badge">
                ${esc(formatStatus(employee.employment_status))}
              </span>
            </td>
            <td>
              <button
                type="button"
                class="admin-table-button"
                data-action="employee-details"
                data-id="${esc(employee.id)}"
              >
                View
              </button>
            </td>
          </tr>
        `
      )
      .join("");
  }

  function detailItem(label, value, wide = false) {
    return `
      <div class="admin-detail-item ${wide ? "wide" : ""}">
        <strong>${esc(label)}</strong>
        <span>${esc(textOrDash(value))}</span>
      </div>
    `;
  }

  async function openEmployeeDetails(employeeId) {
    selectedEmployee = employees.find((employee) => employee.id === employeeId);
    if (!selectedEmployee) return;

    clearMessage(employeeDetailMessage);
    clearMessage(employeeDocumentMessage);
    clearMessage(employeeActivityMessage);
    clearMessage(employeeStaffPhotoMessage);

    employeeDetailName.textContent = selectedEmployee.full_name;
    refreshEmployeeSummary();

    employeeStatus.value = selectedEmployee.employment_status || "active";
    employeeWorkEmail.value = selectedEmployee.work_email || "";
    employeeJobTitle.value = selectedEmployee.job_title || "";
    employeeStartDate.value = selectedEmployee.start_date || "";
    employeeSupervisor.value = selectedEmployee.supervisor_name || "";
    employeeNotes.value = selectedEmployee.employee_notes || "";

    if (employeeStaffPhotoFile) {
      employeeStaffPhotoFile.value = "";
    }

    renderEmployeeStaffPhoto();

    resetEmployeeDocumentUploadForm();
    resetEmployeeActivityForm();

    if (employeeStatusHistoryList) {
      employeeStatusHistoryList.innerHTML = `
        <p class="admin-status-history-empty">
          Loading employment status history…
        </p>
      `;
    }

    if (employeeDocumentsList) {
      employeeDocumentsList.innerHTML = `
        <p class="admin-status-history-empty">
          Loading employee documents…
        </p>
      `;
    }

    if (employeeActivityList) {
      employeeActivityList.innerHTML = `
        <p class="admin-status-history-empty">
          Loading employee activity…
        </p>
      `;
    }

    employeeDialog.showModal();

    await Promise.all([
      loadEmployeeStatusHistory(selectedEmployee.id),
      loadEmployeeDocuments(selectedEmployee.id),
      loadEmployeeActivityHistory(selectedEmployee.id)
    ]);
  }

  function refreshEmployeeSummary() {
    if (!selectedEmployee) return;

    employeeDetailContent.innerHTML = [
      
      detailItem("Employee ID", selectedEmployee.employee_number),
      detailItem("Personal Email", selectedEmployee.personal_email),
      detailItem("Phone / WhatsApp", selectedEmployee.phone_whatsapp),
      detailItem("Current Position", selectedEmployee.job_title),
      detailItem(
        "Employment Status",
        formatStatus(selectedEmployee.employment_status)
      ),
      detailItem("Start Date", formatDate(selectedEmployee.start_date)),
      detailItem("Supervisor", selectedEmployee.supervisor_name),
      detailItem("PIWS Work Email", selectedEmployee.work_email),
      detailItem(
        "Onboarding Completed",
        selectedEmployee.onboarding_completed_at
          ? formatDateTime(selectedEmployee.onboarding_completed_at)
          : "—"
      )
    ].join("");
  }

  /* =========================================================
     STAFF PHOTO MANAGEMENT
  ========================================================= */

  async function uploadEmployeeStaffPhoto() {
    clearMessage(employeeStaffPhotoMessage);

    if (!selectedEmployee) {
      showMessage(
        employeeStaffPhotoMessage,
        "Open an employee before uploading a staff photo.",
        "error"
      );
      return;
    }

    const file =
      employeeStaffPhotoFile?.files?.[0];

    const validationError =
      validateStaffPhotoFile(file);

    if (validationError) {
      showMessage(
        employeeStaffPhotoMessage,
        validationError,
        "error"
      );
      return;
    }

    uploadEmployeeStaffPhotoButton.disabled = true;
    uploadEmployeeStaffPhotoButton.textContent = "Uploading…";

    /*
      Fixed object path:
      employee-uuid/staff-photo

      Replacements overwrite the same object rather than
      leaving old public photos behind.
    */
    const filePath =
      `${selectedEmployee.id}/staff-photo`;

    try {
      const { error: uploadError } =
        await client
          .storage
          .from(STAFF_PHOTO_BUCKET)
          .upload(
            filePath,
            file,
            {
              upsert: true,
              cacheControl: "3600",
              contentType: file.type
            }
          );

      if (uploadError) throw uploadError;

      const now =
        new Date().toISOString();

      const { data, error: databaseError } =
        await client
          .from("piws_employees")
          .update({
            staff_photo_path: filePath,
            staff_photo_updated_at: now
          })
          .eq("id", selectedEmployee.id)
          .select("*")
          .single();

      if (databaseError) {
        await client
          .storage
          .from(STAFF_PHOTO_BUCKET)
          .remove([filePath]);

        throw databaseError;
      }

      updateLocalEmployeeRecord(data);

      if (employeeStaffPhotoFile) {
        employeeStaffPhotoFile.value = "";
      }

      renderEmployeeStaffPhoto();
      renderStaffCardPhoto();
      refreshEmployeeSummary();

      showMessage(
        employeeStaffPhotoMessage,
        "Staff photo uploaded successfully.",
        "success"
      );
    } catch (error) {
      console.error(
        "Unable to upload staff photo:",
        error
      );

      showMessage(
        employeeStaffPhotoMessage,
        "The staff photo could not be uploaded.",
        "error"
      );
    } finally {
      uploadEmployeeStaffPhotoButton.disabled = false;
      uploadEmployeeStaffPhotoButton.textContent =
        "Upload / Replace Photo";
    }
  }


  async function removeEmployeeStaffPhoto() {
    clearMessage(employeeStaffPhotoMessage);

    if (
      !selectedEmployee ||
      !selectedEmployee.staff_photo_path
    ) {
      return;
    }

    const confirmed =
      window.confirm(
        "Remove this employee's public PIWS staff photo?"
      );

    if (!confirmed) return;

    removeEmployeeStaffPhotoButton.disabled = true;
    removeEmployeeStaffPhotoButton.textContent = "Removing…";

    const filePath =
      selectedEmployee.staff_photo_path;

    try {
      const { error: storageError } =
        await client
          .storage
          .from(STAFF_PHOTO_BUCKET)
          .remove([filePath]);

      if (storageError) throw storageError;

      const { data, error: databaseError } =
        await client
          .from("piws_employees")
          .update({
            staff_photo_path: null,
            staff_photo_updated_at: null
          })
          .eq("id", selectedEmployee.id)
          .select("*")
          .single();

      if (databaseError) throw databaseError;

      updateLocalEmployeeRecord(data);

      renderEmployeeStaffPhoto();
      renderStaffCardPhoto();
      refreshEmployeeSummary();

      showMessage(
        employeeStaffPhotoMessage,
        "Staff photo removed successfully.",
        "success"
      );
    } catch (error) {
      console.error(
        "Unable to remove staff photo:",
        error
      );

      showMessage(
        employeeStaffPhotoMessage,
        "The staff photo could not be removed.",
        "error"
      );
    } finally {
      removeEmployeeStaffPhotoButton.disabled = false;
      removeEmployeeStaffPhotoButton.textContent = "Remove Photo";
    }
  }


  /* =========================================================
     EMPLOYEE DOCUMENTS
  ========================================================= */

  function resetEmployeeDocumentUploadForm() {
    if (employeeDocumentType) employeeDocumentType.value = "";
    if (employeeDocumentTitle) employeeDocumentTitle.value = "";
    if (employeeDocumentFile) employeeDocumentFile.value = "";
    clearMessage(employeeDocumentMessage);
  }

  async function loadEmployeeDocuments(employeeId) {
    if (!employeeDocumentsList || !employeeId) return;

    employeeDocumentsList.innerHTML = `
      <p class="admin-status-history-empty">
        Loading employee documents…
      </p>
    `;

    try {
      const { data, error } = await client
        .from("employee_documents")
        .select(`
          id,
          employee_id,
          document_type,
          document_title,
          file_path,
          original_file_name,
          mime_type,
          file_size_bytes,
          uploaded_by,
          uploaded_at
        `)
        .eq("employee_id", employeeId)
        .order("uploaded_at", { ascending: false });

      if (error) throw error;

      selectedEmployeeDocuments = data || [];
      renderEmployeeDocuments();
    } catch (error) {
      console.error("Unable to load employee documents:", error);
      selectedEmployeeDocuments = [];
      employeeDocumentsList.innerHTML = `
        <p class="admin-status-history-empty">
          Employee documents could not be loaded.
        </p>
      `;
    }
  }

  function renderEmployeeDocuments() {
    if (!employeeDocumentsList) return;

    if (!selectedEmployeeDocuments.length) {
      employeeDocumentsList.innerHTML = `
        <p class="admin-status-history-empty">
          No employee documents have been uploaded yet.
        </p>
      `;
      return;
    }

    employeeDocumentsList.innerHTML = selectedEmployeeDocuments
      .map(
        (documentRecord) => `
          <article class="admin-status-history-item">
            <div>
              <p class="admin-status-history-change">
                ${esc(documentRecord.document_title)}
              </p>
              <p class="admin-status-history-meta">
                ${esc(formatDocumentType(documentRecord.document_type))}
                • ${esc(documentRecord.original_file_name)}
                • ${esc(formatFileSize(documentRecord.file_size_bytes))}
                • ${esc(formatDateTime(documentRecord.uploaded_at))}
              </p>
            </div>

            <div class="admin-dialog-actions">
              <button
                type="button"
                class="admin-secondary-button"
                data-document-action="open"
                data-document-id="${esc(documentRecord.id)}"
              >
                Open
              </button>

              <button
                type="button"
                class="admin-danger-button"
                data-document-action="delete"
                data-document-id="${esc(documentRecord.id)}"
              >
                Delete
              </button>
            </div>
          </article>
        `
      )
      .join("");
  }

  async function uploadEmployeeDocument() {
    clearMessage(employeeDocumentMessage);

    if (!selectedEmployee) {
      showMessage(
        employeeDocumentMessage,
        "Open an employee before uploading a document.",
        "error"
      );
      return;
    }

    const documentType = employeeDocumentType.value;
    const documentTitle = employeeDocumentTitle.value.trim();
    const file = employeeDocumentFile.files?.[0];

    if (!documentType) {
      showMessage(employeeDocumentMessage, "Choose a document type.", "error");
      return;
    }

    if (!documentTitle) {
      showMessage(employeeDocumentMessage, "Enter a document title.", "error");
      return;
    }

    const fileValidationError = validateDocumentFile(file);
    if (fileValidationError) {
      showMessage(employeeDocumentMessage, fileValidationError, "error");
      return;
    }

    uploadEmployeeDocumentButton.disabled = true;
    uploadEmployeeDocumentButton.textContent = "Uploading…";

    const documentId = createDocumentId();
    const safeFileName = sanitizeFileName(file.name);
    const filePath = `${selectedEmployee.id}/${documentId}-${safeFileName}`;
    const mimeType = getMimeTypeForFile(file);

    let fileUploaded = false;

    try {
      const { error: uploadError } = await client.storage
        .from(EMPLOYEE_DOCUMENT_BUCKET)
        .upload(filePath, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: mimeType
        });

      if (uploadError) throw uploadError;
      fileUploaded = true;

      const {
        data: documentRecord,
        error: metadataError
      } = await client
        .from("employee_documents")
        .insert({
          id: documentId,
          employee_id: selectedEmployee.id,
          document_type: documentType,
          document_title: documentTitle,
          file_path: filePath,
          original_file_name: file.name,
          mime_type: mimeType,
          file_size_bytes: file.size,
          uploaded_by: currentUser.id
        })
        .select("*")
        .single();

      if (metadataError) {
        await client.storage
          .from(EMPLOYEE_DOCUMENT_BUCKET)
          .remove([filePath]);
        fileUploaded = false;
        throw metadataError;
      }

      selectedEmployeeDocuments.unshift(documentRecord);
      renderEmployeeDocuments();
      resetEmployeeDocumentUploadForm();

      showMessage(
        employeeDocumentMessage,
        "Employee document uploaded successfully.",
        "success"
      );
    } catch (error) {
      console.error("Unable to upload employee document:", error);

      if (fileUploaded) {
        try {
          await client.storage
            .from(EMPLOYEE_DOCUMENT_BUCKET)
            .remove([filePath]);
        } catch (cleanupError) {
          console.error("Unable to clean up uploaded file:", cleanupError);
        }
      }

      showMessage(
        employeeDocumentMessage,
        "The employee document could not be uploaded.",
        "error"
      );
    } finally {
      uploadEmployeeDocumentButton.disabled = false;
      uploadEmployeeDocumentButton.textContent = "Upload Document";
    }
  }

  async function openEmployeeDocument(documentId) {
    const documentRecord = selectedEmployeeDocuments.find(
      (item) => item.id === documentId
    );
    if (!documentRecord) return;

    clearMessage(employeeDocumentMessage);

    const documentWindow = window.open("about:blank", "_blank");

    try {
      const { data, error } = await client.storage
        .from(EMPLOYEE_DOCUMENT_BUCKET)
        .createSignedUrl(documentRecord.file_path, 120);

      if (error) throw error;
      if (!data?.signedUrl) {
        throw new Error("Signed document URL was not returned.");
      }

      if (documentWindow) {
        documentWindow.opener = null;
        documentWindow.location.href = data.signedUrl;
      } else {
        window.location.href = data.signedUrl;
      }
    } catch (error) {
      console.error("Unable to open employee document:", error);
      if (documentWindow) documentWindow.close();
      showMessage(
        employeeDocumentMessage,
        "The employee document could not be opened.",
        "error"
      );
    }
  }

  async function deleteEmployeeDocument(documentId) {
    const documentRecord = selectedEmployeeDocuments.find(
      (item) => item.id === documentId
    );
    if (!documentRecord) return;

    const confirmed = window.confirm(
      `Delete "${documentRecord.document_title}"?\n\nThis permanently removes the private file and its PIWS document record.`
    );

    if (!confirmed) return;

    clearMessage(employeeDocumentMessage);

    try {
      const { error: storageError } = await client.storage
        .from(EMPLOYEE_DOCUMENT_BUCKET)
        .remove([documentRecord.file_path]);

      if (storageError) throw storageError;

      const { error: databaseError } = await client
        .from("employee_documents")
        .delete()
        .eq("id", documentRecord.id);

      if (databaseError) throw databaseError;

      selectedEmployeeDocuments = selectedEmployeeDocuments.filter(
        (item) => item.id !== documentRecord.id
      );

      renderEmployeeDocuments();

      showMessage(
        employeeDocumentMessage,
        "Employee document deleted successfully.",
        "success"
      );
    } catch (error) {
      console.error("Unable to delete employee document:", error);

      if (selectedEmployee) {
        await loadEmployeeDocuments(selectedEmployee.id);
      }

      showMessage(
        employeeDocumentMessage,
        "The employee document could not be fully deleted. The document list has been refreshed.",
        "error"
      );
    }
  }

  /* =========================================================
     EMPLOYEE ACTIVITY / MANAGEMENT JOURNAL

     Activity entries are append-only from the admin website.
     New entries do not replace older entries.
  ========================================================= */

  function resetEmployeeActivityForm() {
    if (employeeActivityType) employeeActivityType.value = "";
    if (employeeActivityTitle) employeeActivityTitle.value = "";
    if (employeeActivityNotes) employeeActivityNotes.value = "";
    clearMessage(employeeActivityMessage);
  }

  async function loadEmployeeActivityHistory(employeeId) {
    if (!employeeActivityList || !employeeId) return;

    employeeActivityList.innerHTML = `
      <p class="admin-status-history-empty">
        Loading employee activity…
      </p>
    `;

    try {
      const { data, error } = await client
        .from("employee_activity_history")
        .select(`
          id,
          employee_id,
          activity_type,
          activity_title,
          activity_notes,
          created_by,
          created_at
        `)
        .eq("employee_id", employeeId)
        .order("created_at", { ascending: false });

      if (error) throw error;

      selectedEmployeeActivities = data || [];
      renderEmployeeActivityHistory();
    } catch (error) {
      console.error("Unable to load employee activity history:", error);
      selectedEmployeeActivities = [];

      employeeActivityList.innerHTML = `
        <p class="admin-status-history-empty">
          Employee activity history could not be loaded.
        </p>
      `;
    }
  }

  function renderEmployeeActivityHistory() {
    if (!employeeActivityList) return;

    if (!selectedEmployeeActivities.length) {
      employeeActivityList.innerHTML = `
        <p class="admin-status-history-empty">
          No employee activity has been recorded yet.
        </p>
      `;
      return;
    }

    employeeActivityList.innerHTML = selectedEmployeeActivities
      .map((entry) => {
        let createdBy = "PIWS Administrator";

        if (!entry.created_by) {
          createdBy = "System";
        } else if (currentUser && entry.created_by === currentUser.id) {
          createdBy = currentAdminDisplayName;
        }

        return `
          <article class="admin-status-history-item">
            <p class="admin-status-history-change">
              ${esc(entry.activity_title)}
            </p>

            <p class="admin-status-history-meta">
              ${esc(formatActivityType(entry.activity_type))}
              • ${esc(formatDateTime(entry.created_at))}
              • Added by ${esc(createdBy)}
            </p>

            <p style="margin:10px 0 0; line-height:1.55; white-space:pre-wrap;">
              ${esc(entry.activity_notes)}
            </p>
          </article>
        `;
      })
      .join("");
  }

  async function addEmployeeActivity() {
    clearMessage(employeeActivityMessage);

    if (!selectedEmployee) {
      showMessage(
        employeeActivityMessage,
        "Open an employee before adding an activity.",
        "error"
      );
      return;
    }

    const activityType = employeeActivityType.value;
    const activityTitle = employeeActivityTitle.value.trim();
    const activityNotes = employeeActivityNotes.value.trim();

    if (!activityType) {
      showMessage(
        employeeActivityMessage,
        "Choose an activity type.",
        "error"
      );
      return;
    }

    if (!activityTitle) {
      showMessage(
        employeeActivityMessage,
        "Enter an activity title.",
        "error"
      );
      return;
    }

    if (!activityNotes) {
      showMessage(
        employeeActivityMessage,
        "Enter activity details.",
        "error"
      );
      return;
    }

    addEmployeeActivityButton.disabled = true;
    addEmployeeActivityButton.textContent = "Adding…";

    try {
      const { data, error } = await client
        .from("employee_activity_history")
        .insert({
          employee_id: selectedEmployee.id,
          activity_type: activityType,
          activity_title: activityTitle,
          activity_notes: activityNotes,
          created_by: currentUser.id
        })
        .select("*")
        .single();

      if (error) throw error;

      selectedEmployeeActivities.unshift(data);
      renderEmployeeActivityHistory();

      resetEmployeeActivityForm();

      showMessage(
        employeeActivityMessage,
        "Employee activity added successfully.",
        "success"
      );
    } catch (error) {
      console.error("Unable to add employee activity:", error);

      showMessage(
        employeeActivityMessage,
        "The employee activity could not be added.",
        "error"
      );
    } finally {
      addEmployeeActivityButton.disabled = false;
      addEmployeeActivityButton.textContent = "Add Activity";
    }
  }

  /* =========================================================
     STAFF ID CARD
  ========================================================= */

  function openEmployeeIdCard() {
    if (!selectedEmployee || !employeeIdCardDialog) return;

    renderStaffCardPhoto();

    const employeeNumber =
      selectedEmployee.employee_number || "Not Assigned";

    if (staffCardName) {
      staffCardName.textContent =
        selectedEmployee.full_name || "Employee";
    }

    if (staffCardNumber) {
      staffCardNumber.textContent =
        employeeNumber;
    }

    if (staffCardPosition) {
      staffCardPosition.textContent =
        selectedEmployee.job_title || "—";
    }

    if (staffCardFooterNumber) {
      staffCardFooterNumber.textContent =
        employeeNumber;
    }

    /*
      PUBLIC EMPLOYEE VERIFICATION QR CODE

      The QR code opens the public PIWS verification page.

      Example:
      https://paulikeifun.com/verify-employee/?token=<random-uuid>

      The public page returns only limited employment
      information through verify_piws_employee().

      The QR does NOT contain:
      - the admin dashboard URL
      - passwords
      - personal email
      - phone number
      - private employee documents
      - private management notes
    */
    if (staffCardQr) {
      staffCardQr.innerHTML = "";

      const verificationToken =
        selectedEmployee.verification_token || "";

      const verificationUrl =
        verificationToken
          ? `${PIWS_EMPLOYEE_VERIFY_URL}?token=${encodeURIComponent(
              verificationToken
            )}`
          : "";

      if (
        typeof window.QRCode !== "undefined" &&
        verificationUrl
      ) {
        new window.QRCode(staffCardQr, {
          text: verificationUrl,
          width: 100,
          height: 100,
          correctLevel: window.QRCode.CorrectLevel.M
        });
      } else {
        staffCardQr.textContent = "QR unavailable";
      }
    }

    employeeIdCardDialog.showModal();
  }


  function printEmployeeIdCard() {
    if (!selectedEmployee || !staffCardQr) return;

    let qrImageSource = "";

    const qrImage =
      staffCardQr.querySelector("img");

    const qrCanvas =
      staffCardQr.querySelector("canvas");

    if (qrImage?.src) {
      qrImageSource =
        qrImage.src;
    } else if (qrCanvas) {
      qrImageSource =
        qrCanvas.toDataURL("image/png");
    }

    const printWindow =
      window.open(
        "",
        "_blank",
        "width=760,height=760"
      );

    if (!printWindow) {
      window.alert(
        "The print window was blocked. Please allow pop-ups for the PIWS admin website and try again."
      );
      return;
    }

    const employeeNumber =
      selectedEmployee.employee_number || "Not Assigned";

    const staffPhotoUrl =
      getStaffPhotoPublicUrl(
        selectedEmployee.staff_photo_path
      );

    /*
      CR80 is the common credit-card / employee-ID size:

      Landscape:
      3.375 inches × 2.125 inches

      PIWS uses portrait orientation:
      2.125 inches × 3.375 inches

      The browser may still print on normal Letter paper.
      The CARD itself remains exactly CR80 size when the
      print scale is kept at 100%.
    */

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="en">

      <head>
        <meta charset="UTF-8">

        <meta
          name="viewport"
          content="width=device-width, initial-scale=1.0"
        >

        <title>
          ${esc(employeeNumber)} | PIWS Staff ID
        </title>

        <style>
          * {
            box-sizing: border-box;
          }

          html,
          body {
            margin: 0;
            min-height: 100%;
          }

          body {
            padding: 0.35in;
            font-family: Arial, Helvetica, sans-serif;
            background: #ffffff;
            color: #17395f;
          }

          /*
            Helpful on-screen reminder.
            This text does NOT print.
          */
          .print-instructions {
            width: 2.125in;
            margin: 0 auto 18px;
            padding: 10px 12px;
            border: 1px solid #d9e0e7;
            border-radius: 8px;
            background: #f7f9fc;
            color: #566575;
            font-size: 11px;
            line-height: 1.45;
          }

          /*
            Exact physical CR80 portrait dimensions.
          */
          .card {
            width: 2.125in;
            height: 3.375in;
            margin: 0 auto;
            overflow: hidden;
            border: 0.012in solid #cfd7df;
            border-radius: 0.10in;
            background: #ffffff;
            box-shadow: 0 0.06in 0.18in rgba(15, 39, 66, 0.10);
          }

          /* -----------------------------------------------
             PIWS BRAND HEADER
          ------------------------------------------------ */

          .brand {
            height: 0.48in;
            display: flex;
            align-items: center;
            gap: 0.075in;
            padding: 0.07in 0.10in;
            background: #17395f;
            color: #ffffff;
          }

          .brand-logo {
            width: 0.28in;
            height: 0.28in;
            flex: 0 0 0.28in;
            object-fit: contain;
          }

          .brand-text {
            min-width: 0;
            flex: 1;
          }

          .company {
            margin: 0;
            font-size: 7.6pt;
            line-height: 1.05;
            font-weight: 800;
            white-space: nowrap;
          }

          .label {
            margin: 0.03in 0 0;
            color: #e0b552;
            font-size: 4.4pt;
            line-height: 1;
            font-weight: 800;
            letter-spacing: 0.06em;
            text-transform: uppercase;
          }

          /* -----------------------------------------------
             PHOTO
          ------------------------------------------------ */

          .photo-wrap {
            width: 0.83in;
            height: 0.98in;
            margin: 0.11in auto 0.07in;
            overflow: hidden;
            border: 0.018in solid #d2a23d;
            border-radius: 0.07in;
            background: #eef2f6;
          }

          .staff-photo {
            width: 100%;
            height: 100%;
            display: block;
            object-fit: cover;
            object-position: center;
          }

          .photo-placeholder {
            width: 100%;
            height: 100%;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 0.05in;
            color: #77818d;
            font-size: 5pt;
            font-weight: 700;
            text-align: center;
          }

          /* -----------------------------------------------
             EMPLOYEE IDENTITY
          ------------------------------------------------ */

          .identity {
            padding: 0 0.11in;
            text-align: center;
          }

          h1 {
            margin: 0;
            color: #17395f;
            font-size: 12.5pt;
            line-height: 1.05;
            font-weight: 800;
          }

          .employee-number {
            margin-top: 0.035in;
            color: #9b7225;
            font-size: 6.3pt;
            line-height: 1.05;
            font-weight: 800;
            letter-spacing: 0.02em;
          }

          .role {
            margin: 0.055in auto 0;
            max-width: 1.85in;
            color: #34475a;
            font-size: 5.7pt;
            line-height: 1.18;
            font-weight: 700;
            text-align: center;
          }

          .staff-pill {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 0.03in;
            margin-top: 0.055in;
            padding: 0.03in 0.07in;
            border: 0.008in solid #b9dbc7;
            border-radius: 999px;
            background: #edf8f1;
            color: #237348;
            font-size: 4.3pt;
            line-height: 1;
            font-weight: 800;
            letter-spacing: 0.08em;
          }

          .staff-pill-dot {
            width: 0.035in;
            height: 0.035in;
            border-radius: 50%;
            background: #2d9b60;
          }

          /* -----------------------------------------------
             QR / EMPLOYEE NUMBER FOOTER
          ------------------------------------------------ */

          .footer {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 0.08in;
            margin: 0.09in 0.10in 0;
            padding-top: 0.08in;
            border-top: 0.008in solid #e2e7ed;
          }

          .id-block {
            min-width: 0;
          }

          .id-label {
            margin: 0 0 0.02in;
            color: #75808d;
            font-size: 4.3pt;
            line-height: 1;
            font-weight: 800;
            letter-spacing: 0.08em;
          }

          .id-number {
            margin: 0;
            color: #17395f;
            font-size: 7.1pt;
            line-height: 1.05;
            font-weight: 800;
          }

          .scan-text {
            margin: 0.025in 0 0;
            color: #7a8592;
            font-size: 3.9pt;
            line-height: 1.1;
          }

          .qr {
            width: 0.68in;
            height: 0.68in;
            flex: 0 0 0.68in;
          }

          .qr img {
            width: 100%;
            height: 100%;
            display: block;
          }

          /* -----------------------------------------------
             SECURITY FOOTER
          ------------------------------------------------ */

          .security {
            margin: 0.055in 0.10in 0;
            padding-top: 0.045in;
            border-top: 0.008in solid #edf0f3;
            color: #7a8592;
            font-size: 3.55pt;
            line-height: 1.2;
            text-align: center;
          }

          /* -----------------------------------------------
             PRINT RULES

             We intentionally do NOT force the printer paper
             to CR80 size. A normal Letter-size printer can
             still print this exact-size card on the sheet.

             IMPORTANT:
             Keep print scale at 100% / Actual Size.
          ------------------------------------------------ */

          @media print {
            @page {
              margin: 0.25in;
            }

            body {
              padding: 0;
            }

            .print-instructions {
              display: none !important;
            }

            .card {
              margin: 0;
              box-shadow: none;
              print-color-adjust: exact;
              -webkit-print-color-adjust: exact;
            }
          }
        </style>
      </head>

      <body>

        <div class="print-instructions">
          <strong>PIWS Staff ID — CR80 portrait size</strong><br>
          In the print dialog use <strong>100% / Actual Size</strong>.
          Do not choose “Fit to page.” Turn on background graphics
          if you want the navy PIWS header to print.
        </div>

        <section class="card">

          <div class="brand">

            <img
              class="brand-logo"
              src="https://paulikeifun.com/images/logo.png"
              alt="PIWS logo"
            >

            <div class="brand-text">

              <p class="company">
                Paul Ikeifun Web Solutions
              </p>

              <p class="label">
                Official Staff Identification
              </p>

            </div>

          </div>


          <div class="photo-wrap">

            ${
              staffPhotoUrl
                ? `
                  <img
                    class="staff-photo"
                    src="${staffPhotoUrl}?v=${encodeURIComponent(
                      selectedEmployee.staff_photo_updated_at || Date.now()
                    )}"
                    alt="${esc(
                      selectedEmployee.full_name || "Employee"
                    )} staff photo"
                  >
                `
                : `
                  <div class="photo-placeholder">
                    No Photo
                  </div>
                `
            }

          </div>


          <div class="identity">

            <h1>
              ${esc(selectedEmployee.full_name || "Employee")}
            </h1>

            <div class="employee-number">
              ${esc(employeeNumber)}
            </div>

            <p class="role">
              ${esc(selectedEmployee.job_title || "—")}
            </p>

            <div class="staff-pill">

              <span class="staff-pill-dot"></span>

              <span>
                PIWS STAFF
              </span>

            </div>

          </div>


          <div class="footer">

            <div class="id-block">

              <p class="id-label">
                EMPLOYEE ID
              </p>

              <p class="id-number">
                ${esc(employeeNumber)}
              </p>

              <p class="scan-text">
                Scan to verify PIWS staff
              </p>

            </div>


            ${
              qrImageSource
                ? `
                  <div class="qr">

                    <img
                      src="${qrImageSource}"
                      alt="Employee verification QR code"
                    >

                  </div>
                `
                : ""
            }

          </div>


          <p class="security">
            Official PIWS staff identification.
            Scan QR code for current verification.
          </p>

        </section>


        <script>
          window.addEventListener(
            "load",
            () => {

              /*
                Give remote images a brief chance to finish
                before the print dialog opens.
              */
              window.setTimeout(
                () => {
                  window.print();
                },
                500
              );

            }
          );
        <\/script>

      </body>
      </html>
    `);

    printWindow.document.close();
  }

  /* =========================================================
     STATUS HISTORY
  ========================================================= */

  async function loadEmployeeStatusHistory(employeeId) {
    if (!employeeStatusHistoryList || !employeeId) return;

    employeeStatusHistoryList.innerHTML = `
      <p class="admin-status-history-empty">
        Loading employment status history…
      </p>
    `;

    try {
      const { data, error } = await client
        .from("employee_status_history")
        .select(`
          id,
          employee_id,
          old_status,
          new_status,
          changed_by,
          changed_at
        `)
        .eq("employee_id", employeeId)
        .order("changed_at", { ascending: false });

      if (error) throw error;

      const history = data || [];

      if (!history.length) {
        employeeStatusHistoryList.innerHTML = `
          <p class="admin-status-history-empty">
            No employment status history has been recorded yet.
          </p>
        `;
        return;
      }

      employeeStatusHistoryList.innerHTML = history
        .map((entry) => {
          const statusChange = entry.old_status
            ? `${formatStatus(entry.old_status)} → ${formatStatus(entry.new_status)}`
            : `Employee created → ${formatStatus(entry.new_status)}`;

          let changedBy = "System";

          if (entry.changed_by) {
            changedBy =
              currentUser && entry.changed_by === currentUser.id
                ? currentAdminDisplayName
                : "PIWS Administrator";
          }

          return `
            <article class="admin-status-history-item">
              <p class="admin-status-history-change">
                ${esc(statusChange)}
              </p>
              <p class="admin-status-history-meta">
                ${esc(formatDateTime(entry.changed_at))}
                • Changed by ${esc(changedBy)}
              </p>
            </article>
          `;
        })
        .join("");
    } catch (error) {
      console.error("Unable to load employee status history:", error);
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
    if (!selectedEmployee) return;

    clearMessage(employeeDetailMessage);

    const jobTitle = employeeJobTitle.value.trim();
    if (!jobTitle) {
      showMessage(employeeDetailMessage, "Job title is required.", "error");
      return;
    }

    const workEmail = employeeWorkEmail.value.trim();
    if (workEmail && !employeeWorkEmail.checkValidity()) {
      showMessage(
        employeeDetailMessage,
        "Enter a valid PIWS work email address.",
        "error"
      );
      return;
    }

    saveEmployeeButton.disabled = true;
    saveEmployeeButton.textContent = "Saving…";

    try {
      const updateData = {
        employment_status: employeeStatus.value,
        work_email: workEmail || null,
        job_title: jobTitle,
        start_date: employeeStartDate.value || null,
        supervisor_name: employeeSupervisor.value.trim() || null,
        employee_notes: employeeNotes.value.trim() || null
      };

      const { data, error } = await client
        .from("piws_employees")
        .update(updateData)
        .eq("id", selectedEmployee.id)
        .select("*")
        .single();

      if (error) throw error;

      selectedEmployee = data;

      const employeeIndex = employees.findIndex(
        (employee) => employee.id === selectedEmployee.id
      );

      if (employeeIndex !== -1) {
        employees[employeeIndex] = selectedEmployee;
      }

      updateEmployeeStats();
      populateRoleFilter();
      renderEmployees();
      refreshEmployeeSummary();

      await loadEmployeeStatusHistory(selectedEmployee.id);

      showMessage(
        employeeDetailMessage,
        "Employee record updated successfully.",
        "success"
      );
    } catch (error) {
      console.error("Unable to save employee:", error);
      showMessage(
        employeeDetailMessage,
        "The employee record could not be updated.",
        "error"
      );
    } finally {
      saveEmployeeButton.disabled = false;
      saveEmployeeButton.textContent = "Save Employee";
    }
  }

  /* =========================================================
     LOGOUT / INACTIVITY
  ========================================================= */

  async function manualLogout() {
    stopIdleProtection();
    try {
      await client.auth.signOut({ scope: "global" });
    } finally {
      location.replace("./");
    }
  }

  async function idleLogout() {
    stopIdleProtection();
    try {
      await client.auth.signOut({ scope: "local" });
    } finally {
      location.replace("./");
    }
  }

  function startIdleProtection() {
    resetIdleTimer();

    ["pointerdown", "keydown", "scroll", "touchstart"].forEach(
      (eventName) => {
        window.addEventListener(eventName, handleActivity, { passive: true });
      }
    );
  }

  function handleActivity() {
    const now = Date.now();
    if (now - lastActivityReset < 5000) return;
    lastActivityReset = now;
    resetIdleTimer();
  }

  function resetIdleTimer() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(idleLogout, IDLE_LIMIT_MS);
  }

  function stopIdleProtection() {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  /* =========================================================
     EVENTS
  ========================================================= */

  function wireEvents() {
    refreshEmployeesButton.addEventListener("click", loadEmployees);
    employeeSearch.addEventListener("input", renderEmployees);
    employeeStatusFilter.addEventListener("change", renderEmployees);
    employeeRoleFilter.addEventListener("change", renderEmployees);

    employeesBody.addEventListener("click", (event) => {
      const button = event.target.closest(
        'button[data-action="employee-details"]'
      );

      if (!button) return;
      openEmployeeDetails(button.dataset.id);
    });

    if (employeeDocumentsList) {
      employeeDocumentsList.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-document-action]");
        if (!button) return;

        const documentId = button.dataset.documentId;

        if (button.dataset.documentAction === "open") {
          openEmployeeDocument(documentId);
        }

        if (button.dataset.documentAction === "delete") {
          deleteEmployeeDocument(documentId);
        }
      });
    }

    if (uploadEmployeeDocumentButton) {
      uploadEmployeeDocumentButton.addEventListener(
        "click",
        uploadEmployeeDocument
      );
    }

    if (addEmployeeActivityButton) {
      addEmployeeActivityButton.addEventListener(
        "click",
        addEmployeeActivity
      );
    }

    /* -----------------------------------------------------
       STAFF PHOTO
    ----------------------------------------------------- */

    if (uploadEmployeeStaffPhotoButton) {
      uploadEmployeeStaffPhotoButton.addEventListener(
        "click",
        uploadEmployeeStaffPhoto
      );
    }

    if (removeEmployeeStaffPhotoButton) {
      removeEmployeeStaffPhotoButton.addEventListener(
        "click",
        removeEmployeeStaffPhoto
      );
    }


    /* -----------------------------------------------------
       STAFF ID CARD
    ----------------------------------------------------- */

    if (openEmployeeIdCardButton) {
      openEmployeeIdCardButton.addEventListener(
        "click",
        openEmployeeIdCard
      );
    }

    if (closeEmployeeIdCard) {
      closeEmployeeIdCard.addEventListener(
        "click",
        () => {
          employeeIdCardDialog?.close();
        }
      );
    }

    if (printEmployeeIdCardButton) {
      printEmployeeIdCardButton.addEventListener(
        "click",
        printEmployeeIdCard
      );
    }

    closeEmployeeDialog.addEventListener("click", () => {
      employeeDialog.close();
    });

    saveEmployeeButton.addEventListener("click", saveEmployee);
    logoutButton.addEventListener("click", manualLogout);

    client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        location.replace("./");
      }
    });
  }

  initialize();
})();
