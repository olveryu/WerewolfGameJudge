'use strict';

const { document: reviewDocument, Option: FilterOption } = globalThis;
const byId = (id) => reviewDocument.getElementById(id);
const entries = Array.from(reviewDocument.querySelectorAll('nav a'), (link) => ({
  link,
  card: byId(link.hash.slice(1)),
}));
let matches = entries;
let current;
const pendingScroll = new WeakMap();
function align(pane, x, y) {
  pane.scrollTo(x, y);
  pendingScroll.set(pane, [pane.scrollLeft, pane.scrollTop]);
}
const filters = Array.from(reviewDocument.querySelectorAll('#filters select'));
function values(card, filter) {
  return card.dataset[filter.id].split(' ');
}
for (const filter of filters) {
  filter.add(new FilterOption('全部', ''));
  const options = new Map();
  for (const { card } of entries) {
    for (const value of values(card, filter)) options.set(value, (options.get(value) ?? 0) + 1);
  }
  for (const [value, total] of options) filter.add(new FilterOption(`${value} (${total})`, value));
  filter.onchange = () => selectEntry();
}
function selectEntry(preferred) {
  matches = entries.filter(({ card }) =>
    filters.every((filter) => !filter.value || values(card, filter).includes(filter.value)),
  );
  current = matches.includes(preferred) ? preferred : matches[0];
  for (const entry of entries) {
    entry.link.hidden = !matches.includes(entry);
    entry.card.hidden = entry !== current;
    if (entry === current) entry.link.setAttribute('aria-current', 'true');
    else entry.link.removeAttribute('aria-current');
  }
  const index = matches.indexOf(current);
  byId('count').textContent = current
    ? `第 ${index + 1} / ${matches.length} 对`
    : '没有匹配项，请调整筛选';
  byId('prev').disabled = index <= 0;
  byId('next').disabled = !current || index === matches.length - 1;
  globalThis.history.replaceState(null, '', current?.link.hash ?? '#top');
  if (current) {
    const nav = current.link.parentElement;
    nav.scrollTop +=
      current.link.getBoundingClientRect().top - nav.getBoundingClientRect().top - 32;
    for (const pane of current.card.querySelectorAll('.pane')) align(pane, 0, 0);
  }
}
function reset(preferred) {
  for (const filter of filters) filter.value = '';
  selectEntry(preferred);
}
byId('reset').onclick = () => reset();
byId('side').onchange = (event) => {
  for (const { card } of entries) {
    const pair = card.querySelector('.pair');
    pair.firstElementChild.hidden = event.target.value === 'after';
    pair.lastElementChild.hidden = event.target.value === 'before';
    pair.style.gridTemplateColumns = event.target.value === 'both' ? '' : 'minmax(0, 1fr)';
  }
};
byId('prev').onclick = () => selectEntry(matches[matches.indexOf(current) - 1]);
byId('next').onclick = () => selectEntry(matches[matches.indexOf(current) + 1]);
byId('zoom').onchange = (event) => {
  reviewDocument.body.dataset.zoom = event.target.value;
};
for (const entry of entries) {
  entry.link.onclick = (event) => {
    event.preventDefault();
    selectEntry(entry);
    entry.card.focus();
  };
  const panes = entry.card.querySelectorAll('.pair .pane');
  if (panes.length !== 2) continue;
  panes.forEach((pane, index) => {
    const other = panes[1 - index];
    pane.onscroll = (event) => {
      // A queued reset or mirrored scroll must not undo a newer move in the opposite pane.
      const pending = pendingScroll.get(pane);
      pendingScroll.delete(pane);
      if (event && pending?.[0] === pane.scrollLeft && pending[1] === pane.scrollTop) return;
      if (
        byId('sync').checked &&
        entry === current &&
        (pane.scrollTop !== other.scrollTop || pane.scrollLeft !== other.scrollLeft)
      )
        align(other, pane.scrollLeft, pane.scrollTop);
    };
  });
}
byId('sync').onchange = () => current?.card.querySelector('.pane').onscroll?.();
byId('filters').hidden = false;
byId('controls').hidden = false;
reset(entries.find(({ link }) => link.hash === globalThis.location.hash));
