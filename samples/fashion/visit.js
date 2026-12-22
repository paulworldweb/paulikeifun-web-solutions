// Local-only fitting demonstration: never transmit, persist or reserve an appointment.
(() => {
  'use strict';
  const form = document.getElementById('fitting-form');
  const result = document.getElementById('form-result');
  const example = document.getElementById('fill-example');
  if (!form || !result || !example) return;
  const fields = Object.fromEntries(['name','email','purpose','piece','date','message'].map(id => [id,document.getElementById(id)]));
  if (Object.values(fields).some(field => !field)) return;
  const validPieces = new Set(['iro','ope','bronze','yardage']);
  const requested = new URLSearchParams(location.search).get('piece');
  const preset = validPieces.has(requested) ? requested : '';
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    form.reset();
    result.hidden = false;
    result.focus();
  });
  example.addEventListener('click', () => {
    fields.name.value = 'Ada Example';
    fields.email.value = 'ada@example.com';
    fields.purpose.value = 'piece';
    fields.piece.value = preset || 'iro';
    fields.date.value = '';
    fields.message.value = 'Fictional example: I would like to explore styling options for a family celebration.';
    result.hidden = true;
  });
  form.addEventListener('input', () => { result.hidden = true; });
  if (preset) {
    fields.purpose.value = 'piece';
    fields.piece.value = preset;
  }
  form.hidden = false;
})();
