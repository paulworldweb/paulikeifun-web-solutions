(() => {
  "use strict";

  /* =========================================================
     PIWS PUBLIC EMPLOYEE VERIFICATION

     This page NEVER reads the piws_employees table directly.

     It calls only:
     public.verify_piws_employee(p_token)

     The database function returns a limited set of
     public business-identification fields.
  ========================================================= */


  const STAFF_PHOTO_BUCKET = "staff-photos";


  const loading =
    document.getElementById("verification-loading");

  const result =
    document.getElementById("verification-result");

  const errorBox =
    document.getElementById("verification-error");

  const statusBox =
    document.getElementById("verification-status");

  const statusText =
    document.getElementById("verification-status-text");

  const employeePhoto =
    document.getElementById("verified-employee-photo");

  const employeePhotoPlaceholder =
    document.getElementById(
      "verified-employee-photo-placeholder"
    );

  const employeeName =
    document.getElementById("verified-employee-name");

  const employeeNumber =
    document.getElementById("verified-employee-number");

  const employeePosition =
    document.getElementById("verified-employee-position");

  const employeeStatus =
    document.getElementById("verified-employee-status");

  const employeeStartDate =
    document.getElementById("verified-employee-start-date");


  function configured() {
    return Boolean(
      window.PIWS_SUPABASE_URL &&
      window.PIWS_SUPABASE_PUBLISHABLE_KEY &&
      !window.PIWS_SUPABASE_URL.includes("YOUR_") &&
      !window.PIWS_SUPABASE_PUBLISHABLE_KEY.includes("YOUR_")
    );
  }


  function formatStatus(value) {
    if (!value) return "Unknown";

    return String(value)
      .replaceAll("_", " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }


  function formatDate(value) {
    if (!value) return "—";

    const date =
      new Date(`${value}T12:00:00`);

    if (Number.isNaN(date.getTime())) {
      return value;
    }

    return new Intl.DateTimeFormat(
      "en-US",
      {
        year: "numeric",
        month: "long",
        day: "numeric"
      }
    ).format(date);
  }


  function validUuid(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(value);
  }


  function showError() {
    loading.hidden = true;
    result.hidden = true;
    errorBox.hidden = false;
  }


  function setVerificationState(status) {
    statusBox.classList.remove(
      "inactive",
      "ended"
    );

    if (
      status === "active"
    ) {
      statusText.textContent =
        "Verified Current PIWS Staff";

      return;
    }


    if (
      status === "on_leave"
    ) {
      statusText.textContent =
        "Verified PIWS Staff — Currently On Leave";

      return;
    }


    if (
      status === "inactive"
    ) {
      statusBox.classList.add(
        "inactive"
      );

      statusText.textContent =
        "PIWS Staff Record — Currently Inactive";

      return;
    }


    if (
      status === "terminated"
    ) {
      statusBox.classList.add(
        "ended"
      );

      statusText.textContent =
        "PIWS Staff Record — Employment Ended";

      return;
    }


    statusBox.classList.add(
      "inactive"
    );

    statusText.textContent =
      "PIWS Staff Record Found";
  }


  async function verifyEmployee() {

    if (!configured()) {
      showError();
      return;
    }


    const params =
      new URLSearchParams(
        window.location.search
      );


    const token =
      (params.get("token") || "")
        .trim();


    if (
      !token ||
      !validUuid(token)
    ) {
      showError();
      return;
    }


    const client =
      window.supabase.createClient(
        window.PIWS_SUPABASE_URL,
        window.PIWS_SUPABASE_PUBLISHABLE_KEY,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false
          }
        }
      );


    try {

      const {
        data,
        error
      } =
        await client.rpc(
          "verify_piws_employee",
          {
            p_token: token
          }
        );


      if (error) {
        throw error;
      }


      const employee =
        Array.isArray(data)
          ? data[0]
          : data;


      if (!employee) {
        showError();
        return;
      }


      employeeName.textContent =
        employee.full_name || "PIWS Employee";


      employeeNumber.textContent =
        employee.employee_number || "—";


      employeePosition.textContent =
        employee.job_title || "—";


      employeeStatus.textContent =
        formatStatus(
          employee.employment_status
        );


      employeeStartDate.textContent =
        formatDate(
          employee.start_date
        );


      setVerificationState(
        employee.employment_status
      );


      if (
        employee.staff_photo_path
      ) {

        const {
          data: photoData
        } =
          client
            .storage
            .from(STAFF_PHOTO_BUCKET)
            .getPublicUrl(
              employee.staff_photo_path
            );


        if (
          photoData?.publicUrl
        ) {

          employeePhoto.src =
            photoData.publicUrl;

          employeePhoto.alt =
            `${employee.full_name || "PIWS employee"} staff photo`;

          employeePhoto.hidden =
            false;

          employeePhotoPlaceholder.hidden =
            true;

        }

      }


      loading.hidden =
        true;

      errorBox.hidden =
        true;

      result.hidden =
        false;

    } catch (error) {

      console.error(
        "Unable to verify PIWS employee:",
        error
      );

      showError();

    }

  }


  verifyEmployee();

})();
