// Local demonstration only. No requests, storage, analytics, or transmission.
(() => {
  "use strict";
  const form = document.getElementById("demo-inquiry");
  const result = document.getElementById("form-result");
  const fill = document.getElementById("fill-example");
  const service = document.getElementById("service");
  if (!form || !result || !fill || !service) return;
  const inputs = Object.fromEntries(["name","company","email","message"].map(id => [id,document.getElementById(id)]));
  if (Object.values(inputs).some(el => !el)) return;
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    form.reset();
    result.hidden = false;
    result.focus();
  });
  fill.addEventListener("click", () => {
    inputs.name.value = "Ada Example";
    inputs.company.value = "Sample Ventures";
    inputs.email.value = "ada@example.com";
    service.value = "strategy";
    inputs.message.value = "Our fictional company is exploring a new market and would like to understand the steps involved in developing a growth plan.";
    result.hidden = true;
  });
  form.addEventListener("input", () => { result.hidden = true; });
  const preset = new URLSearchParams(location.search).get("service");
  if (["strategy","capital","governance","public-sector"].includes(preset)) service.value = preset;
  form.hidden = false;
})();
