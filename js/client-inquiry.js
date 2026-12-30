(() => {
  "use strict";

  const form =
    document.getElementById(
      "piws-client-inquiry-form"
    );

  if (!form) return;


  const submitButton =
    document.getElementById(
      "piws-inquiry-submit"
    );

  const message =
    document.getElementById(
      "piws-inquiry-message"
    );


  function configured() {
    return Boolean(
      typeof window.supabase?.createClient === "function" &&
      window.PIWS_SUPABASE_URL &&
      window.PIWS_SUPABASE_PUBLISHABLE_KEY &&
      !window.PIWS_SUPABASE_URL.includes("YOUR_") &&
      !window.PIWS_SUPABASE_PUBLISHABLE_KEY.includes("YOUR_")
    );
  }


  function showMessage(
    text,
    type = "info"
  ) {
    message.textContent = text;
    message.className =
      `piws-inquiry-message show ${type}`;
    if (type === "error") {
      message.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }


  function clearMessage() {
    message.textContent = "";
    message.className =
      "piws-inquiry-message";
  }


  function value(id) {
    return (
      document
        .getElementById(id)
        ?.value
        ?.trim() || ""
    );
  }


  // Display persistent, accessible feedback instead of native validation
  // bubbles that may move the visitor away from the submit button.
  const fields = {
    name: document.getElementById("inquiry-name"),
    email: document.getElementById("inquiry-email"),
    phone: document.getElementById("inquiry-phone"),
    whatsapp: document.getElementById("inquiry-whatsapp"),
    service: document.getElementById("inquiry-service"),
    project: document.getElementById("inquiry-message"),
    consent: document.getElementById("inquiry-consent")
  };

  function validationIssues() {
    const issues = [];
    const add = (label, ...controls) => issues.push({ label, controls });
    if (!value("inquiry-name")) add("Full name", fields.name);
    if (!value("inquiry-email")) {
      add("Email address", fields.email);
    } else if (!fields.email.validity.valid) {
      add("A valid email address", fields.email);
    }
    if (!value("inquiry-phone") && !value("inquiry-whatsapp")) {
      add("At least one phone or WhatsApp number", fields.phone, fields.whatsapp);
    }
    if (!value("inquiry-service")) add("Service selection", fields.service);
    if (!value("inquiry-message")) add("Project description", fields.project);
    if (!fields.consent.checked) add("Consent checkbox", fields.consent);

    // Respect other HTML validation constraints as well.
    for (const field of Array.from(form.elements)) {
      if (!field.willValidate || field.validity.valid ||
          issues.some(issue => issue.controls.includes(field))) continue;
      const label = field.labels?.[0]?.textContent?.trim().replace(/\s*\*\s*$/, "") || "Highlighted field";
      add(label, field);
    }
    return issues;
  }

  function markIssues(issues) {
    const invalid = new Set(issues.flatMap(issue => issue.controls));
    for (const field of Array.from(form.elements)) {
      if (invalid.has(field)) field.setAttribute("aria-invalid", "true");
      else if (field.hasAttribute("aria-invalid")) field.removeAttribute("aria-invalid");
    }
  }

  let validationShown = false;
  function displayIssues(issues, scroll = true) {
    validationShown = issues.length > 0;
    markIssues(issues);
    if (!issues.length) {
      clearMessage();
      return;
    }
    const text = "Please complete or correct the following before sending your inquiry: " +
      issues.map(issue => issue.label).join("; ") + ".";
    if (scroll) showMessage(text, "error");
    else {
      message.textContent = text;
      message.className = "piws-inquiry-message show error";
    }
  }

  for (const eventName of ["input", "change"]) {
    form.addEventListener(eventName, () => {
      if (validationShown) displayIssues(validationIssues(), false);
    });
  }

  async function submitInquiry(event) {
    event.preventDefault();

    if (submitButton.disabled) return;
    clearMessage();

    if (!configured()) {
      showMessage(
        "The PIWS inquiry system is temporarily unavailable. Please email sales@paulikeifun.com.",
        "error"
      );
      return;
    }


    const issues = validationIssues();
    if (issues.length) {
      displayIssues(issues);
      return;
    }
    validationShown = false;
    markIssues([]);

    // Keep the anti-spam check. A hidden field that is accidentally filled
    // by browser autofill must not cause a silent failure.
    if (value("company-website-confirmation")) {
      showMessage(
        "We could not validate your inquiry. Please refresh the page, enter the details without browser autofill, and try once more.",
        "error"
      );
      return;
    }

    const contactName = value("inquiry-name");
    const email = value("inquiry-email");
    const phone = value("inquiry-phone");
    const whatsapp = value("inquiry-whatsapp");
    const serviceInterest = value("inquiry-service");
    const projectSummary = value("inquiry-message");

    submitButton.disabled = true;
    submitButton.textContent =
      "Sending Inquiry…";
    showMessage("Sending your inquiry securely. Please wait…", "info");


    try {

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


      const {
        data,
        error
      } =
        await client.rpc(
          "submit_piws_client_inquiry",
          {
            p_contact_name:
              contactName,

            p_email:
              email,

            p_phone:
              phone || null,

            p_whatsapp:
              whatsapp || null,

            p_business_name:
              value("inquiry-business") ||
              null,

            p_city:
              value("inquiry-city") ||
              null,

            p_state:
              value("inquiry-state") ||
              null,

            p_service_interest:
              serviceInterest,

            p_budget_range:
              value("inquiry-budget") ||
              null,

            p_preferred_contact_method:
              value(
                "inquiry-preferred-contact"
              ) || null,

            p_project_summary:
              projectSummary,

            p_consent:
              true,

            p_honey:
              value(
                "company-website-confirmation"
              ) || null
          }
        );


      if (error) {
        throw error;
      }


      const result =
        Array.isArray(data)
          ? data[0]
          : data;


      if (
        !result?.success ||
        !result?.lead_number
      ) {
        throw new Error(
          "PIWS did not receive a valid lead confirmation."
        );
      }


      /*
        The INSERT into public.client_leads now triggers:
        1. Lead Management dashboard record
        2. Automatic Lead Created activity
        3. new-client-lead webhook
        4. lead-notification Edge Function
        5. Email notification to sales@paulikeifun.com
      */

      form.reset();


      showMessage(
        `Thank you. Your inquiry has been received successfully. Your PIWS reference is ${result.lead_number}. Our team will review your request and contact you.`,
        "success"
      );


      message.scrollIntoView({
        behavior: "smooth",
        block: "nearest"
      });


    } catch (error) {

      // Do not log applicant/client details or raw server responses.
      console.warn("PIWS inquiry submission did not complete.");


      const safeMessage =
        String(
          error?.message || ""
        );


      if (
        safeMessage.includes(
          "Consent is required"
        )
      ) {
        showMessage(
          "Please confirm the consent checkbox before submitting.",
          "error"
        );
      } else if (
        safeMessage.includes(
          "valid email"
        )
      ) {
        showMessage(
          "Please enter a valid email address.",
          "error"
        );
      } else {
        showMessage(
          "Your inquiry could not be sent right now. Please try again, or email sales@paulikeifun.com.",
          "error"
        );
      }

    } finally {

      submitButton.disabled = false;
      submitButton.textContent =
        "Send Inquiry";

    }
  }


  form.addEventListener("submit", submitInquiry);
  if (configured()) {
    clearMessage();
    submitButton.disabled = false;
  } else {
    submitButton.disabled = true;
    showMessage("Secure inquiry submission is currently unavailable. Please reload this page or contact sales@paulikeifun.com for assistance. Do not send sensitive information by email.", "error");
  }

})();
