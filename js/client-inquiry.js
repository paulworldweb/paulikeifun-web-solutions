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


    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    if (value("company-website-confirmation")) return;

    const contactName =
      value("inquiry-name");

    const email =
      value("inquiry-email");

    const phone =
      value("inquiry-phone");

    const whatsapp =
      value("inquiry-whatsapp");

    const serviceInterest =
      value("inquiry-service");

    const projectSummary =
      value("inquiry-message");

    const consent =
      document.getElementById(
        "inquiry-consent"
      )?.checked === true;


    if (!contactName) {
      showMessage(
        "Please enter your full name.",
        "error"
      );
      return;
    }


    if (!email) {
      showMessage(
        "Please enter your email address.",
        "error"
      );
      return;
    }


    if (!phone && !whatsapp) {
      showMessage(
        "Please provide at least one phone or WhatsApp number.",
        "error"
      );
      return;
    }


    if (!serviceInterest) {
      showMessage(
        "Please select the service you are interested in.",
        "error"
      );
      return;
    }


    if (!projectSummary) {
      showMessage(
        "Please tell us about your project.",
        "error"
      );
      return;
    }


    if (!consent) {
      showMessage(
        "Please confirm that PIWS may use the information to respond to your inquiry.",
        "error"
      );
      return;
    }


    submitButton.disabled = true;
    submitButton.textContent =
      "Sending Inquiry…";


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
