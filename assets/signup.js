function remaining(launch, now) {
  const seconds = Math.max(0, Math.ceil((launch - now) / 1000));
  return [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24,
    Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0'));
}

function setup(endpoint) {
  const form = document.querySelector('form');
  const field = form.elements.email;
  const button = form.querySelector('button');
  const status = button.querySelector('span');
  const error = document.querySelector('#error');
  const dialog = document.querySelector('dialog');
  const lifecycle = new AbortController();
  const listen = (el, event, cb) => el.addEventListener(event, cb, {signal:lifecycle.signal});
  const date = document.querySelector('.launch time');
  const deadline = Date.parse(date.dateTime);
  const timer = document.querySelector('.countdown');
  const digits = timer.querySelectorAll('b');
  let timeout;
  function updateCountdown() {
    clearTimeout(timeout);
    const now = Date.now();
    if (now >= deadline) {
      timer.hidden = true;
      date.hidden = true;
      document.querySelector('.badge span').textContent = 'Launch update';
      if (!form.hidden) document.querySelector('#invite').textContent = 'Get the StudioHisab launch announcement by email.';
      return;
    }
    const values = remaining(deadline, now);
    digits.forEach((el, i) => {
      if (el.textContent !== values[i]) el.textContent = values[i];
    });
    timeout = setTimeout(updateCountdown, (deadline - now - 1) % 1000 + 1);
  }
  updateCountdown();
  listen(document, 'visibilitychange', updateCountdown);
  listen(window, 'pageshow', updateCountdown);
  listen(document.querySelector('#privacy'), 'click', () => dialog.showModal());
  listen(document.querySelector('#close'), 'click', () => dialog.close());
  listen(dialog,'click', e => {
    if(e.target !== dialog) return;
    const box=dialog.getBoundingClientRect();
    if(e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom) dialog.close();
  });
  const clearError = () => {error.textContent=''; field.removeAttribute('aria-invalid')};
  const invalid = () => {
    error.textContent = 'Enter a valid email address, like name@example.com.';
    field.setAttribute('aria-invalid','true');
    field.focus();
  };
  listen(field,'input',clearError);
  listen(form,'submit',async e=>{
    e.preventDefault();
    if(button.disabled) return;
    clearError();
    const email = field.value.trim();
    if(!field.validity.valid || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) return invalid();
    button.disabled=true;
    field.readOnly=true;
    status.textContent='Signing up…';
    try {
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,website:form.elements.website.value}),signal:AbortSignal.timeout(25000)});
      if(response.status===400) return invalid();
      if(response.status===429) {
        error.textContent='Please wait a minute before trying again.';
        return;
      }
      if(!response.ok || (await response.json()).ok !== true) throw new Error();
      form.reset();
      form.hidden=true;
      document.querySelector('#invite').textContent='Stay tuned.';
      document.querySelector('.success').hidden=false;
    } catch {
      error.textContent='Signup is temporarily unavailable. Please try again later.';
    } finally {
      field.readOnly=false;
      button.disabled=false;
      status.textContent='Notify me';
    }
  });
  return () => {clearTimeout(timeout); lifecycle.abort()};
}
setup("/api/notify");
