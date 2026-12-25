'use strict';
const el = selector => document.querySelector(selector);
const form = el('#login'), list = el('#list'), lock = el('#lock'), field = el('#password');
const message = el('#message'), filter = el('#filter');
const format = new Intl.DateTimeFormat('en-IN', {
  day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit', timeZone:'Asia/Kolkata'
});
let records = [], results = [], page = 0, timer;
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
  clearTimeout(timer);
  records = []; results = [];
  filter.value = ''; field.value = '';
  el('tbody').replaceChildren();
  form.hidden = false;
  lock.hidden = list.hidden = true;
  message.textContent = '';
}
lock.onclick = reset;
window.addEventListener('pagehide', reset);
filter.oninput = search;
el('#prev').onclick = () => { page--; render(); };
el('#next').onclick = () => { page++; render(); };
form.onsubmit = async event => {
  event.preventDefault();
  const btn = form.querySelector('button');
  if (btn.disabled) return;
  btn.disabled = true;
  const auth = 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode('owner:' + field.value)));
  field.value = '';
  message.className = '';
  message.textContent = 'Loading signups…';
  const rows = [];
  try {
    let cursor = '';
    do {
      const url = '/api/mail' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '');
      const response = await fetch(url, {headers:{Authorization:auth}, cache:'no-store', redirect:'error'});
      if (response.status === 401) throw Error('Check your admin password and try again.');
      if (response.status === 429) throw Error('Please wait a minute before trying again.');
      if (!response.ok) throw Error('Private storage or owner access is not ready yet.');
      const data = await response.json();
      rows.push(...data.rows);
      cursor = data.cursor;
      message.textContent = 'Loaded ' + rows.length + ' signups…';
    } while (cursor);
    records = rows.sort((a,b) => b.createdAt.localeCompare(a.createdAt));
    search();
    form.hidden = true;
    lock.hidden = list.hidden = false;
    message.textContent = 'This list locks automatically after 10 minutes.';
    timer = setTimeout(reset, 600000);
  } catch (error) {
    reset();
    message.className = 'error';
    message.textContent = error.message;
  } finally { btn.disabled = false; }
};
el('#export').onclick = () => {
  function cell(value) {
    const safe = /^[=+@-]/.test(value) ? "'" + value : value;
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
