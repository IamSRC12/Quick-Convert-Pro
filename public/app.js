const drop = document.getElementById('drop');
const fileInput = document.getElementById('file');
const queueBar = document.getElementById('queue-bar');
const queueCount = document.getElementById('queue-count');
const convertAllBtn = document.getElementById('convert-all');
const clearListBtn = document.getElementById('clear-list');
const list = document.getElementById('list');
const historyEl = document.getElementById('history');

const queue = [];
let batchRunning = false;

// ─── DOM helpers (no innerHTML for dynamic data) ──────────────────────────────
function el(tag, props, ...children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null) continue;
      if (k === 'className') node.className = v;
      else if (k === 'textContent') node.textContent = v;
      else node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child === undefined || child === null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

// ─── Theme ────────────────────────────────────────────────────────────────────
const themeBtn = document.getElementById('theme-toggle');
themeBtn.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('qcp-theme', next); } catch (e) {}
});

// ─── Queue toolbar ────────────────────────────────────────────────────────────
function updateQueueBar() {
  queueBar.hidden = queue.length === 0;
  const ready = queue.filter((item) => item.state === 'idle' || item.state === 'failed');
  const running = queue.filter((item) => item.state === 'running');
  queueCount.textContent = queue.length === 1
    ? '1 file queued'
    : `${queue.length} files queued`;
  convertAllBtn.disabled = batchRunning || ready.length === 0;
  clearListBtn.disabled = running.length === queue.length && queue.length > 0;
}

convertAllBtn.addEventListener('click', async () => {
  if (batchRunning) return;
  batchRunning = true;
  updateQueueBar();
  try {
    const pending = queue.filter((item) => item.state === 'idle' || item.state === 'failed');
    for (const item of pending) {
      if (item.state !== 'running') await convertOne(item);
    }
  } finally {
    batchRunning = false;
    updateQueueBar();
  }
});

clearListBtn.addEventListener('click', () => {
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].state === 'running') continue;
    queue[i].li.remove();
    queue.splice(i, 1);
  }
  updateQueueBar();
});

// ─── Drop zone ────────────────────────────────────────────────────────────────
drop.addEventListener('click', () => fileInput.click());
drop.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' || ev.key === ' ') {
    ev.preventDefault();
    fileInput.click();
  }
});
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => {
  ev.preventDefault();
  drop.classList.add('drag');
}));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, (ev) => {
  ev.preventDefault();
  drop.classList.remove('drag');
}));
drop.addEventListener('drop', (ev) => addFiles([...ev.dataTransfer.files]));
fileInput.addEventListener('change', () => {
  const selected = [...fileInput.files];
  fileInput.value = '';
  addFiles(selected);
});

const extOf = (name) => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');

async function addFiles(files) {
  for (const file of files) {
    const ext = extOf(file.name);
    let targets = [];
    try {
      const res = await fetch(`/api/formats?ext=${encodeURIComponent(ext)}`);
      if (res.ok) targets = (await res.json()).targets || [];
    } catch (e) {}

    if (!targets.length) {
      const li = el(
        'li',
        null,
        el('span', { className: 'name' }, file.name, el('small', { textContent: `Unsupported type (.${ext || 'none'})` })),
      );
      list.appendChild(li);
      queue.push({ file, li, state: 'unsupported' });
      updateQueueBar();
      continue;
    }

    const select = el(
      'select',
      { 'aria-label': `Target format for ${file.name}` },
      ...targets.map((t) => el('option', { value: t, textContent: t.toUpperCase() })),
    );
    const button = el('button', { className: 'primary', type: 'button', textContent: 'Convert' });
    const status = el('span', { className: 'status' });
    const fill = el('div', { className: 'progress-fill' });
    const progress = el('div', { className: 'progress' }, fill);
    const li = el(
      'li',
      null,
      el('span', { className: 'name' }, file.name, el('small', { textContent: `${(file.size / 1048576).toFixed(1)} MB` })),
      select,
      button,
      status,
      progress,
    );

    const item = { file, li, select, button, status, progress, fill, state: 'idle' };
    button.addEventListener('click', () => {
      if (item.state !== 'running') convertOne(item);
    });
    queue.push(item);
    list.appendChild(li);
    updateQueueBar();
  }
}

function safeDownloadHref(url) {
  return typeof url === 'string' && url.startsWith('/download/') ? url : null;
}

function convertOne(item) {
  const { file, select, button, status, progress, fill } = item;
  item.state = 'running';
  button.disabled = true;
  select.disabled = true;
  status.className = 'status';
  status.textContent = 'Uploading…';
  progress.classList.add('active');
  progress.classList.remove('indeterminate', 'done', 'failed');
  fill.style.width = '0%';
  updateQueueBar();

  const setFill = (pct) => { fill.style.width = `${pct}%`; };

  return new Promise((resolve) => {
    let done = false;

    const finish = (msg) => {
      if (done) return;
      done = true;
      const href = msg && msg.ok ? safeDownloadHref(msg.url) : null;
      if (msg && msg.ok && href) {
        item.state = 'done';
        progress.classList.remove('indeterminate');
        progress.classList.add('done');
        setFill(100);
        status.className = 'status ok';
        status.replaceChildren(el('a', { className: 'dl', href, textContent: 'Download' }));
        loadHistory();
      } else {
        item.state = 'failed';
        progress.classList.remove('indeterminate');
        progress.classList.add('failed');
        status.className = 'status fail';
        status.textContent = (msg && msg.error) || 'Failed';
      }
      button.disabled = false;
      select.disabled = false;
      updateQueueBar();
      resolve();
    };

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/convert');
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name));
    xhr.setRequestHeader('X-Target', select.value);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const pct = Math.round((e.loaded / e.total) * 100);
      setFill(pct * 0.25);
      status.textContent = `Uploading ${pct}%`;
    };
    xhr.upload.onload = () => {
      status.textContent = 'Converting…';
      progress.classList.add('indeterminate');
      setFill(25);
    };

    let cursor = 0;
    let tail = '';

    const consume = () => {
      if (xhr.readyState < 3 || done) return;
      const text = xhr.responseText || '';
      if (text.length <= cursor) return;
      tail += text.slice(cursor);
      cursor = text.length;
      let idx;
      while ((idx = tail.indexOf('\n')) >= 0) {
        const line = tail.slice(0, idx).trim();
        tail = tail.slice(idx + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch (e) { continue; }
        if (msg.type === 'progress') {
          if (msg.percent == null) {
            progress.classList.add('indeterminate');
            status.textContent = 'Converting…';
          } else {
            progress.classList.remove('indeterminate');
            setFill(25 + msg.percent * 0.75);
            status.textContent = `Converting ${msg.percent}%`;
          }
        } else if (msg.type === 'done') {
          finish(msg);
          return;
        }
      }
    };

    xhr.onprogress = consume;
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let error = `Failed (HTTP ${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed && parsed.error) error = parsed.error;
        } catch (e) {}
        finish({ ok: false, error });
        return;
      }
      consume();
      if (!done) finish({ ok: false, error: 'Connection closed before completion' });
    };
    xhr.onerror = () => finish({ ok: false, error: 'Network error' });
    xhr.onabort = () => finish({ ok: false, error: 'Upload cancelled' });
    xhr.send(file);
  });
}

async function loadHistory() {
  try {
    const res = await fetch('/api/history');
    if (!res.ok) return;
    const { items } = await res.json();
    const nodes = (items || []).map((i) => {
      const targetExt = i.target || extOf(i.to || '');
      const displayName = i.from
        ? `${i.from} -> .${targetExt}`
        : (i.to || 'file');
      const link = el('a', {
        href: `/download/${encodeURIComponent(i.to)}`,
        className: 'hist-name',
        title: displayName,
        textContent: displayName,
      });
      const size = el('span', { className: 'hist-size', textContent: `${(i.size / 1024).toFixed(0)} KB` });
      return el('li', null, link, size);
    });
    historyEl.replaceChildren(...nodes);
  } catch (e) {}
}

loadHistory();
