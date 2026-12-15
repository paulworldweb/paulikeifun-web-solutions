(() => {
  "use strict";

  // =========================================================
  // PIWS RECRUITMENT FORM
  // Handles validation, private CV upload, and application save.
  // =========================================================

  const form = document.getElementById("piws-application-form");
  const submitButton = document.getElementById("submit-application");
  const messageBox = document.getElementById("form-message");
  const cvInput = document.getElementById("cv_file");

  if (!form) return;


  // ---------------------------------------------------------
  // File rules
  // ---------------------------------------------------------

  const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

  const ALLOWED_MIME_TYPES = new Set([
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ]);

  const ALLOWED_EXTENSIONS = new Set(["pdf", "docx"]);


  // ---------------------------------------------------------
  // UI helpers
  // ---------------------------------------------------------

  function showMessage(text, type = "info") {
    messageBox.textContent = text;
    messageBox.className = `form-message show ${type}`;
    messageBox.scrollIntoView({
      behavior: "smooth",
      block: "center"
    });
  }


  function clearMessage() {
    messageBox.textContent = "";
    messageBox.className = "form-message";
  }


  function setSubmitting(isSubmitting) {
    submitButton.disabled = isSubmitting;
    submitButton.textContent = isSubmitting
      ? "Submitting…"
      : "Submit Application";
  }


  // ---------------------------------------------------------
  // Supabase configuration check
  // ---------------------------------------------------------

  function configured() {
    const url = window.PIWS_SUPABASE_URL;
    const key = window.PIWS_SUPABASE_PUBLISHABLE_KEY;

    return Boolean(
      url &&
      key &&
      !url.includes("YOUR_") &&
      !key.includes("YOUR_")
    );
  }


  // ---------------------------------------------------------
  // File validation helpers
  // ---------------------------------------------------------

  function getFileExtension(filename) {
    const parts = filename.toLowerCase().split(".");
    return parts.length > 1 ? parts.pop() : "";
  }


  function safeFileName(name) {
    return name
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/_+/g, "_")
      .slice(-120);
  }


  function validateFile(file) {
    if (!file) {
      return "Please upload your CV.";
    }

    if (file.size > MAX_FILE_SIZE) {
      return "Your CV must be 5 MB or smaller.";
    }

    const extension = getFileExtension(file.name);
    const extensionAllowed = ALLOWED_EXTENSIONS.has(extension);

    // Some browsers may provide an empty MIME type for local files,
    // so we validate both MIME type and extension.
    const mimeAllowed =
      !file.type || ALLOWED_MIME_TYPES.has(file.type);

    if (!extensionAllowed || !mimeAllowed) {
      return "Please upload your CV as a PDF or DOCX file.";
    }

    return null;
  }


  cvInput?.addEventListener("change", () => {
    const file = cvInput.files?.[0];
    const error = validateFile(file);

    if (error) {
      showMessage(error, "error");
      cvInput.value = "";
      return;
    }

    clearMessage();
  });


  // ---------------------------------------------------------
  // Form submission
  // ---------------------------------------------------------

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    // Honeypot anti-bot field.
    // Normal applicants never see or complete this field.
    if (form.website.value) {
      return;
    }

    // Let the browser show missing required fields.
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    const file = cvInput.files?.[0];
    const fileError = validateFile(file);

    if (fileError) {
      showMessage(fileError, "error");
      return;
    }

    if (!configured()) {
      showMessage(
        "The application page is ready, but the secure PIWS recruitment database has not been connected yet. PIWS management must add the Supabase project URL and Publishable key before applications can be submitted.",
        "info"
      );
      return;
    }

    setSubmitting(true);
    showMessage(
      "Uploading your CV and submitting your application…",
      "info"
    );


    let client;
    let uploadedPath = null;

    try {
      // Create the Supabase browser client using the public/publishable key.
      client = window.supabase.createClient(
        window.PIWS_SUPABASE_URL,
        window.PIWS_SUPABASE_PUBLISHABLE_KEY
      );


      // Generate a unique application ID before uploading the CV.
      const applicationId = crypto.randomUUID();

      const cleanName = safeFileName(file.name);

      const storagePath =
        `applications/${applicationId}/${cleanName}`;


      // -----------------------------------------------------
      // 1. Upload CV to the private applicant-cvs bucket
      // -----------------------------------------------------

      const uploadResult = await client.storage
        .from("applicant-cvs")
        .upload(storagePath, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type || undefined
        });

      if (uploadResult.error) {
        throw uploadResult.error;
      }

      uploadedPath = storagePath;


      // -----------------------------------------------------
      // 2. Build applicant database record
      // -----------------------------------------------------

      const graduationValue =
        form.graduation_year.value.trim();

      const payload = {
        id: applicationId,

        role_slug:
          "business-development-client-acquisition-executive",

        full_name:
          form.full_name.value.trim(),

        email:
          form.email.value.trim().toLowerCase(),

        phone_whatsapp:
          form.phone_whatsapp.value.trim(),

        city:
          form.city.value.trim(),

        state:
          form.state.value,

        highest_qualification:
          form.highest_qualification.value,

        institution:
          form.institution.value.trim() || null,

        course_of_study:
          form.course_of_study.value.trim() || null,

        graduation_year:
          graduationValue
            ? Number(graduationValue)
            : null,

        experience_summary:
          form.experience_summary.value.trim() || null,

        previous_employer:
          form.previous_employer.value.trim() || null,

        why_piws:
          form.why_piws.value.trim(),

        approach_answer:
          form.approach_answer.value.trim(),

        based_in_benin_city:
          form.based_in_benin_city.value === "yes",

        represent_current_state:
          form.represent_current_state.value === "yes",

        local_client_meetings:
          form.local_client_meetings.value === "yes",

        availability:
          form.availability.value.trim(),

        cv_path:
          storagePath,

        cv_original_name:
          file.name,

        privacy_consent:
          true
      };


      // -----------------------------------------------------
      // 3. Save applicant record
      // -----------------------------------------------------

      const insertResult = await client
        .from("recruitment_applications")
        .insert(payload);

      if (insertResult.error) {
        throw insertResult.error;
      }


      // -----------------------------------------------------
      // Success
      // -----------------------------------------------------

      form.reset();

      showMessage(
        "Application submitted successfully. Thank you for your interest in PIWS. Shortlisted candidates will be contacted using the email or phone number provided.",
        "success"
      );

    } catch (error) {
      console.error(
        "PIWS application submission error:",
        error
      );


      // If the CV uploaded successfully but the database record failed,
      // try to remove the orphaned file so storage stays clean.
      if (client && uploadedPath) {
        try {
          await client.storage
            .from("applicant-cvs")
            .remove([uploadedPath]);
        } catch (cleanupError) {
          console.error(
            "PIWS CV cleanup error:",
            cleanupError
          );
        }
      }


      showMessage(
        "We could not submit your application. Please check your connection and try again. If the problem continues, email careers@paulikeifun.com.",
        "error"
      );

    } finally {
      setSubmitting(false);
    }
  });
})();
