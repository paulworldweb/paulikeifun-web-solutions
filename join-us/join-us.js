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
  const readinessInput = document.getElementById("online_readiness_ack");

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
      typeof window.supabase?.createClient === "function" &&
      typeof window.crypto?.randomUUID === "function" &&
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

    if (file.size === 0) {
      return "Please upload a CV file that is not empty.";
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


  // Remove a field's validation highlight when the applicant corrects it.
  for (const eventName of ["input", "change"]) {
    form.addEventListener(eventName, (event) => {
      event.target?.removeAttribute?.("aria-invalid");
    });
  }


  // ---------------------------------------------------------
  // Form submission
  // ---------------------------------------------------------

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitButton.disabled) return;
    clearMessage();

    // The matching HTML must contain the required acknowledgement.
    // Fail closed if files from different deployment revisions are mixed.
    if (!readinessInput || readinessInput.type !== "checkbox" || !readinessInput.required) {
      showMessage(
        "The application form could not load correctly. Please refresh the page and try again. No application was submitted.",
        "error"
      );
      return;
    }

    // Keep the anti-bot check, but provide an understandable recovery message
    // if the browser's autofill or another unexpected input blocks submission.
    if (form.website.value) {
      showMessage(
        "We could not validate your application. Please refresh the page, enter the details again without browser autofill, and try once more.",
        "error"
      );
      return;
    }

    // Give a visible validation summary beside the submit button instead of
    // relying on a transient browser tooltip that may scroll out of view.
    const invalidFields = Array.from(form.elements).filter((field) => {
      if (!field.willValidate) return false;
      const blankText = field.required &&
        ["text", "email", "tel", "textarea"].includes(field.type) &&
        !String(field.value || "").trim();
      return !field.validity.valid || blankText;
    });

    Array.from(form.elements).forEach((field) => {
      if (invalidFields.includes(field)) {
        field.setAttribute("aria-invalid", "true");
      } else {
        field.removeAttribute("aria-invalid");
      }
    });

    if (invalidFields.length || !form.checkValidity()) {
      const fieldNames = invalidFields.map((field) => {
        if (field.id === "online_readiness_ack") return "Internet and online interview readiness checkbox";
        if (field.id === "privacy_consent") return "Applicant declaration checkbox";
        if (field.id === "cv_file") return "CV file (PDF or DOCX, maximum 5 MB)";
        const label = field.labels?.[0]?.textContent?.trim().replace(/\s*\*\s*$/, "");
        return label || field.name || "Required field";
      });
      showMessage(
        fieldNames.length
          ? `Your application has not been submitted. Please complete or correct: ${fieldNames.join("; ")}. Then click Submit Application again.`
          : "Your application has not been submitted. Please check all required fields marked * and try again.",
        "error"
      );
      return;
    }

    if (!readinessInput.checked) {
      readinessInput.setAttribute("aria-invalid", "true");
      showMessage(
        "Your application has not been submitted. Please read and confirm the internet and online interview readiness requirements before continuing.",
        "error"
      );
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
        "Secure application submission is currently unavailable. Please reload this page or contact careers@paulikeifun.com for assistance. Do not email your CV or other sensitive information.",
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

    try {
      // Create the Supabase browser client using the public/publishable key.
      client = window.supabase.createClient(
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
      // Never log private form values or expose raw database errors.
      // The browser must not have broad CV deletion permissions. If a CV was
      // uploaded but the record could not be confirmed, management can review
      // unmatched storage objects privately. Do not delete on an ambiguous
      // network error: the application may actually have been saved.
      console.warn("PIWS application submission did not complete.");

      showMessage(
        "We could not confirm your application. Please check your connection and contact careers@paulikeifun.com if the problem continues. Do not email your CV or other sensitive information.",
        "error"
      );

    } finally {
      setSubmitting(false);
    }
  });

  if (configured()) {
    clearMessage();
    submitButton.disabled = false;
  } else {
    submitButton.disabled = true;
    showMessage("Secure application submission is currently unavailable. Please reload this page or contact careers@paulikeifun.com for assistance. Do not email your CV or other sensitive information.", "error");
  }
})();
