// Progressive enhancement: every item is visible if JavaScript is disabled.
(() => {
  'use strict';
  const bar = document.getElementById('collection-filters');
  const count = document.getElementById('filter-count');
  if (!bar || !count) return;
  const buttons = [...bar.querySelectorAll('button[data-filter]')];
  const cards = [...document.querySelectorAll('.product[data-category]')];
  if (!buttons.length || !cards.length) return;
  function applyFilter(button) {
    const selected = button.dataset.filter;
    let visible = 0;
    for (const card of cards) {
      card.hidden = selected !== 'all' && card.dataset.category !== selected;
      if (!card.hidden) visible++;
    }
    for (const b of buttons) b.setAttribute('aria-pressed', String(b === button));
    count.textContent = `${visible} ${visible === 1 ? 'piece' : 'pieces'}`;
  }
  for (const button of buttons) button.addEventListener('click', () => applyFilter(button));
  applyFilter(buttons.find(b => b.dataset.filter === 'all') || buttons[0]);
  bar.hidden = false;
})();
