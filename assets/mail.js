'use strict';
const el = selector => document.querySelector(selector);
const intro = el('#intro'), list = el('#list'), lock = el('#lock');
const message = el('#message'), filter = el('#filter');
const format = new Intl.DateTimeFormat('en-IN', {
  day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit', timeZone:'Asia/Kolkata'
});
const keyField = el('#key'), choose = el('#choose'), filePicker = el('#owner-file');
const duration = 10 * 60 * 1000;
let records = [], results = [], page = 0, timer, session, pending;
const size = 25;
function render() {
  const pages = Math.max(1, Math.ceil(results.length / size));
  el('#total').textContent = results.length;
  el('nav').hidden = pages <= 1;
  el('#prev').disabled = page === 0;
  el('#next').disabled = page + 1 >= pages;
  el('#current').textContent = (page + 1) + ' / ' + pages;
  el('#empty').hidden = results.length > 0;
  el('#empty').textContent = records.length ? 'No matching addresses.' : 'No signups yet.';
  el('#export').disabled = results.length === 0;
  el('tbody').replaceChildren(...results.slice(page * size, (page + 1) * size).map(record => {
    const row = document.createElement('tr');
    row.insertCell().textContent = record.email;
    row.insertCell().textContent = format.format(new Date(record.createdAt));
    return row;
  }));
}
function search() {
  const query = filter.value.trim().toLowerCase();
  results = records.filter(item => item.email.includes(query));
  page = 0;
  render();
}
function reset() {
  pending?.abort();
  pending = null;
  clearTimeout(timer);
  session = null;
  records = []; results = [];
  filter.value = '';
  el('#access').reset();
  el('#total').textContent = '';
  el('tbody').replaceChildren();
  intro.hidden = false;
  lock.hidden = list.hidden = true;
  message.className = '';
  message.textContent = '';
}
function closeList(text = '') {
  try { sessionStorage.removeItem('mailAccess'); } catch {}
  reset();
  message.textContent = text;
}
lock.onclick = () => closeList();
window.addEventListener('pagehide', reset);
document.addEventListener('visibilitychange', () => {
  if (session && Date.now() >= session.expires) closeList('The list has locked. Sign in again.');
});
filter.oninput = search;
el('#prev').onclick = () => { page--; render(); };
el('#next').onclick = () => { page++; render(); };
function showError(text) {
  closeList(text);
  message.className = 'error';
}
function openList(value) {
  let key = value.trim();
  if (key.includes('#')) {
    const [address, fragment] = key.split(/#(.*)/s);
    const allowed = [location.origin + '/mail'];
    if (['www.studiohisab.in','studiohisab.in'].includes(location.hostname)) {
      allowed.push('https://www.studiohisab.in/mail','https://studiohisab.in/mail');
    }
    key = allowed.includes(address) ? fragment : '';
  }
  if (!/^[a-f0-9]{64}$/.test(key)) {
    showError('Use a StudioHisab private link, access key or owner file.');
    return;
  }
  loadSignups({key, expires: Date.now() + duration});
}
el('#access').onsubmit = event => {
  event.preventDefault();
  openList(keyField.value);
};
choose.onclick = () => filePicker.click();
filePicker.onchange = async () => {
  const file = filePicker.files[0];
  if (!file) return;
  if (file.size > 512) return showError('Choose your StudioHisab owner text file.');
  try { openList(await file.text()); }
  catch { showError('Could not read that file. Paste the private link instead.'); }
};
el('#refresh').onclick = () => { if (session) loadSignups(session); };
async function loadSignups(access) {
  reset();
  const remaining = access.expires - Date.now();
  if (!Number.isFinite(remaining) || remaining <= 0 || remaining > duration ||
      !/^[a-f0-9]{64}$/.test(access.key)) return closeList('The list has locked. Sign in again.');
  session = access;
  const request = new AbortController();
  pending = request;
  timer = setTimeout(() => closeList('The list has locked. Sign in again.'), remaining);
  intro.hidden = true;
  lock.hidden = false;
  const auth = 'Bearer ' + access.key;
  message.textContent = 'Loading signups…';
  const rows = [];
  try {
    let cursor = '';
    do {
      const url = '/api/mail' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '');
      const response = await fetch(url, {headers:{Authorization:auth}, cache:'no-store', redirect:'error',
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(22000)])});
      if (response.status === 403) throw Error('Access denied. Check your StudioHisab owner file or private link.');
      if (response.status === 429) throw Error('Please wait a minute before trying again.');
      if (!response.ok) throw Error('Signup storage is unavailable. Check the private store and reload.');
      const data = await response.json();
      if (request.signal.aborted) return;
      if (Date.now() >= access.expires) return closeList('The list has locked. Sign in again.');
      rows.push(...data.rows);
      cursor = data.cursor;
      message.textContent = 'Loaded ' + rows.length + ' signups…';
    } while (cursor);
    records = rows.sort((a,b) => b.createdAt.localeCompare(a.createdAt));
    search();
    try { sessionStorage.setItem('mailAccess', JSON.stringify(access)); } catch {}
    lock.hidden = list.hidden = false;
    message.textContent = 'Times shown in India time. CSV dates are in UTC. This list locks after 10 minutes.';
  } catch (error) {
    if (!request.signal.aborted) showError(error.name === 'Error' ? error.message : 'Could not load the list. Try again.');
  }
}
function restore() {
  const fragment = location.hash.slice(1);
  if (fragment) {
    history.replaceState(null, '', location.pathname);
    return openList(fragment);
  }
  let saved;
  try {
    sessionStorage.removeItem('mailLink');
    saved = JSON.parse(sessionStorage.getItem('mailAccess'));
  } catch {}
  if (saved) loadSignups(saved);
  else reset();
}
window.addEventListener('pageshow', restore);
window.addEventListener('hashchange', restore);
el('#export').onclick = () => {
  function cell(value) {
    const safe = /^[=+@'-]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"','""') + '"';
  }
  const lines = results.map(row => [cell(row.email), cell(row.createdAt)].join(','));
  const file = new Blob([['Email,Signed up (UTC)',...lines].join('\r\n')], {type:'text/csv;charset=utf-8'});
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'StudioHisab-signups.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
};
