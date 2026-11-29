/**
 * The graveyard page: one tombstone per piece of dead code, the oldest at the back.
 */
const $ = (id) => document.getElementById(id);
const state = { data: null, kind: '', list: false, open: null };

/** Create an element with a class and text (text is never parsed as HTML). */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const year = (time) => new Date(time).getFullYear();
const longDate = (time) => new Date(time).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const DAY = 86_400_000;

/** "2 years", "5 months", "3 days": how long ago, in words. */
function age(time) {
  const days = Math.max(0, Math.floor((Date.now() - time) / DAY));
  if (days >= 365) return `${Math.floor(days / 365)} year${days >= 730 ? 's' : ''}`;
  if (days >= 30) return `${Math.floor(days / 30)} month${days >= 60 ? 's' : ''}`;
  return `${days} day${days === 1 ? '' : 's'}`;
}

/** A small deterministic number from a string, so each stone keeps the same tilt. */
const hash = (text) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

// ---- Sky ---------------------------------------------------------------------------------------

function makeStars() {
  const stars = [];
  for (let i = 0; i < 140; i++) {
    const star = el('i');
    // CSSOM properties (not style attributes), which the Content Security Policy allows.
    star.style.left = `${(i * 37.7) % 100}%`;
    star.style.top = `${((i * 53.3) % 60).toFixed(1)}%`;
    star.style.opacity = String(0.3 + ((i * 7) % 10) / 14);
    star.style.animationDelay = `${(i % 17) * 0.3}s`;
    if (i % 9 === 0) star.style.width = star.style.height = '3px';
    stars.push(star);
  }
  $('stars').replaceChildren(...stars);
}

// ---- Graves ------------------------------------------------------------------------------------

const visible = () => state.data.graves.filter((g) => !state.kind || g.kind === state.kind);

function ghost() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 40 48');
  svg.setAttribute('class', 'ghost');
  svg.setAttribute('aria-hidden', 'true');
  const body = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  body.setAttribute('d', 'M20 2C10 2 4 10 4 20v26l6-5 5 5 5-5 5 5 5-5 6 5V20C36 10 30 2 20 2z');
  body.setAttribute('fill', 'rgba(240,240,255,0.9)');
  svg.append(body);
  for (const cx of [14, 26]) {
    const eye = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    eye.setAttribute('cx', cx);
    eye.setAttribute('cy', 20);
    eye.setAttribute('r', 3);
    eye.setAttribute('fill', '#1b1f3a');
    svg.append(eye);
  }
  return svg;
}

function graveOf(grave) {
  const button = el('button', `grave ${grave.kind}`);
  button.type = 'button';
  const years = `${year(grave.born)} – ${year(grave.touched > grave.born ? grave.touched : grave.born)}`;
  button.setAttribute('aria-label', `${grave.kind} ${grave.name}, born ${longDate(grave.born)}`);
  if (Date.now() - grave.born > 365 * DAY) button.classList.add('mossy');
  // Old stones lean a little.
  const tilt = ((hash(grave.path + grave.name) % 7) - 3) * Math.min(1, (Date.now() - grave.born) / (730 * DAY));
  button.style.transform = `rotate(${tilt.toFixed(1)}deg)`;
  button.append(ghost(), el('span', 'rip', 'R.I.P.'), el('span', 'name', grave.kind === 'file' ? grave.name.replace(/\.[^.]+$/, '') : grave.name), el('span', 'years', years), el('span', 'kind', grave.kind));
  button.addEventListener('click', () => openEpitaph(grave));
  return button;
}

/** Rows from the back (oldest) to the front (newest); back rows are smaller and darker. */
function renderScene() {
  const graves = visible();
  const fit = Math.max(3, Math.min(8, Math.floor(window.innerWidth / 190)));
  // Spread the graves evenly over the rows: 10 graves on 2 rows is 5 + 5, not 7 + 3.
  const perRow = Math.ceil(graves.length / Math.ceil(graves.length / fit));
  const rows = [];
  for (let i = 0; i < graves.length; i += perRow) rows.push(graves.slice(i, i + perRow));
  $('rows').replaceChildren(...rows.map((row, r) => {
    const depth = rows.length > 1 ? r / (rows.length - 1) : 1; // 0 = far, 1 = near
    const node = el('div', 'row');
    node.style.transform = `scale(${(0.62 + 0.38 * depth).toFixed(3)})`;
    node.style.filter = `brightness(${(0.55 + 0.45 * depth).toFixed(3)})`;
    node.style.zIndex = String(r + 1);
    node.append(...row.map(graveOf));
    return node;
  }));
}

function renderList() {
  $('tableBody').replaceChildren(...visible().map((grave) => {
    const row = el('tr');
    const where = el('td');
    where.append(el('code', '', grave.kind === 'dependency' ? 'package.json' : `${grave.path}${grave.kind === 'export' ? `:${grave.line}` : ''}`));
    row.append(el('td', '', grave.kind), el('td', '', grave.name), where, el('td', '', longDate(grave.born)), el('td', '', grave.author));
    row.tabIndex = 0;
    row.addEventListener('click', () => openEpitaph(grave));
    row.addEventListener('keydown', (event) => event.key === 'Enter' && openEpitaph(grave));
    return row;
  }));
}

function render() {
  const { data } = state;
  const empty = data.graves.length === 0;
  $('empty').hidden = !empty;
  $('emptyName').textContent = data.name;
  $('scene').hidden = state.list;
  document.body.classList.toggle('on-ground', !state.list);
  $('list').hidden = empty || !state.list;
  const { stats } = data;
  const summary = $('summary');
  summary.replaceChildren();
  if (!empty) {
    summary.append(el('b', '', `${stats.graves} grave${stats.graves === 1 ? '' : 's'}`), ` in ${data.name} · ${stats.deadLines.toLocaleString('en-US')} dead line${stats.deadLines === 1 ? '' : 's'} · the oldest is ${age(stats.oldest)} old`);
  }
  if (state.list) renderList();
  else renderScene();
}

// ---- Epitaph -----------------------------------------------------------------------------------

function openEpitaph(grave) {
  state.open = grave;
  const kinds = { file: 'Dead file', export: 'Dead export', dependency: 'Unused dependency' };
  $('epitaphKind').textContent = kinds[grave.kind];
  $('epitaphName').textContent = grave.name;
  $('epitaphDates').textContent = `${longDate(grave.born)} — ${grave.touched > grave.born ? longDate(grave.touched) : 'never touched again'}`;
  const text = $('epitaphText');
  text.replaceChildren();
  let command;
  if (grave.kind === 'file') {
    text.append('Here lies ', el('code', '', grave.path), `, ${grave.size} line${grave.size === 1 ? '' : 's'}, written by ${grave.author} ${age(grave.born)} ago. No file imports it, no script runs it, no page loads it.`);
    command = `git rm "${grave.path}"`;
  } else if (grave.kind === 'export') {
    text.append('Here lies ', el('code', '', grave.name), ', exported from ', el('code', '', `${grave.path}:${grave.line}`), ` by ${grave.author} ${age(grave.born)} ago. No file imports it, and its own file never uses it.`);
    command = `Delete ${grave.name} at ${grave.path}:${grave.line}`;
  } else {
    text.append('Here lies ', el('code', '', grave.name), `, added to package.json by ${grave.author} ${age(grave.born)} ago. `);
    if (grave.buriedWith) text.append('Its only users are dead files: ', el('code', '', grave.buriedWith.join(', ')), '.');
    else text.append('No code imports it and no script uses it.');
    command = `npm uninstall ${grave.name}`;
  }
  $('epitaphCommand').textContent = command;
  $('copy').textContent = 'Copy';
  $('epitaph').hidden = false;
}

$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('epitaphCommand').textContent);
    $('copy').textContent = 'Copied';
  } catch {
    // Clipboard refused: select the text so it can be copied by hand.
    getSelection().selectAllChildren($('epitaphCommand'));
  }
});
$('closeEpitaph').addEventListener('click', () => {
  $('epitaph').hidden = true;
});

// ---- Controls ----------------------------------------------------------------------------------

for (const chip of document.querySelectorAll('[data-kind]')) {
  chip.addEventListener('click', () => {
    state.kind = chip.dataset.kind;
    for (const other of document.querySelectorAll('[data-kind]')) other.setAttribute('aria-pressed', String(other === chip));
    render();
  });
}
$('view').addEventListener('click', () => {
  state.list = !state.list;
  $('view').setAttribute('aria-pressed', String(state.list));
  render();
});
$('dig').addEventListener('click', async () => {
  $('dig').disabled = true;
  $('dig').textContent = 'Digging…';
  try {
    const response = await fetch('/api/dig', { method: 'POST' });
    state.data = await response.json();
    if (!response.ok) throw new Error(state.data.error);
    render();
  } catch (error) {
    $('summary').textContent = error.message;
  } finally {
    $('dig').disabled = false;
    $('dig').textContent = 'Dig again';
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') $('epitaph').hidden = true;
});
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => state.data && !state.list && renderScene(), 150);
});

// ---- Start -------------------------------------------------------------------------------------

makeStars();
try {
  const response = await fetch('/api/graves');
  state.data = await response.json();
  if (!response.ok) throw new Error(state.data.error);
  document.title = `${state.data.name} · codegraveyard`;
  $('message').hidden = true;
  render();
} catch (error) {
  $('message').textContent = error.message;
}
