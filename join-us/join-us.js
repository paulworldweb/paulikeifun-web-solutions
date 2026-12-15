(() => {
  const form = document.getElementById("piws-application-form");
  const submitButton = document.getElementById("submit-application");
  const messageBox = document.getElementById("form-message");
  const cvInput = document.getElementById("cv_file");

  if (!form) return;

  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  const ALLOWED_TYPES = new Set([
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ]);

  function showMessage(text, type = "info") {
    messageBox.textContent = text;
    messageBox.className = `form-message show ${type}`;
    messageBox.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function configured() {
    return window.PIWS_SUPABASE_URL &&
      window.PIWS_SUPABASE_ANON_KEY &&
      !window.PIWS_SUPABASE_URL.includes("YOUR_") &&
      !window.PIWS_SUPABASE_ANON_KEY.includes("YOUR_");
  }

  function safeFileName(name) {
    return name
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/_+/g, "_")
      .slice(-120);
  }

  function validateFile(file) {
    if (!file) return "Please upload your CV.";
    if (file.size > MAX_FILE_SIZE) return "Your CV must be 5 MB or smaller.";
    if (!ALLOWED_TYPES.has(file.type)) return "Please upload your CV as a PDF or DOCX file.";
    return null;
  }

  cvInput?.addEventListener("change", () => {
    const file = cvInput.files?.[0];
    const error = validateFile(file);
    if (error) {
      showMessage(error, "error");
      cvInput.value = "";
    } else {
      messageBox.className = "form-message";
      messageBox.textContent = "";
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    // Basic bot trap.
    if (form.website.value) return;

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
        "The application page is built, but the secure application database is not connected yet. PIWS management must add the Supabase project URL and anon key before public applications can be submitted.",
        "info"
      );
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Submitting…";
    showMessage("Uploading your CV and submitting your application…", "info");

    let uploadedPath = null;

    try {
      const client = window.supabase.createClient(
        window.PIWS_SUPABASE_URL,
        window.PIWS_SUPABASE_ANON_KEY
      );

      const applicationId = crypto.randomUUID();
      const cleanName = safeFileName(file.name);
      const storagePath = `applications/${applicationId}/${cleanName}`;

      const uploadResult = await client.storage
        .from("applicant-cvs")
        .upload(storagePath, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type
        });

      if (uploadResult.error) throw uploadResult.error;
      uploadedPath = storagePath;

      const graduationValue = form.graduation_year.value.trim();
      const payload = {
        id: applicationId,
        role_slug: "business-development-client-acquisition-executive",
        full_name: form.full_name.value.trim(),
        email: form.email.value.trim().toLowerCase(),
        phone_whatsapp: form.phone_whatsapp.value.trim(),
        city: form.city.value.trim(),
        state: form.state.value.trim(),
        highest_qualification: form.highest_qualification.value,
        institution: form.institution.value.trim() || null,
        course_of_study: form.course_of_study.value.trim() || null,
        graduation_year: graduationValue ? Number(graduationValue) : null,
        experience_summary: form.experience_summary.value.trim() || null,
        previous_employer: form.previous_employer.value.trim() || null,
        why_piws: form.why_piws.value.trim(),
        approach_answer: form.approach_answer.value.trim(),
        field_work_comfort: form.field_work_comfort.value === "yes",
        availability: form.availability.value.trim(),
        cv_path: storagePath,
        cv_original_name: file.name,
        privacy_consent: true
      };

      const insertResult = await client
        .from("recruitment_applications")
        .insert(payload);

      if (insertResult.error) throw insertResult.error;

      form.reset();
      showMessage(
        "Application submitted successfully. Thank you for your interest in PIWS. Shortlisted candidates will be contacted using the email or phone number provided.",
        "success"
      );
    } catch (error) {
      console.error("PIWS application submission error:", error);
      showMessage(
        "We could not submit your application. Please check your connection and try again. If the problem continues, contact PIWS recruitment.",
        "error"
      );
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "Submit Application";
    }
  });
})();
