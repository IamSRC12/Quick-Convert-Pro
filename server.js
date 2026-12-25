const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { extOf, targetsFor, convertFile } = require('./lib/convert');

const ROOT = __dirname;
const PUBLIC = path.resolve(ROOT, 'public');
// Writable location for uploads/output. Overridden by the desktop app so it can
// write to userData instead of the read-only app package.
const DATA_DIR = path.resolve(process.env.QCP_DATA_DIR || ROOT);
const UPLOADS = path.resolve(DATA_DIR, '.uploads');
const OUTPUT = path.resolve(DATA_DIR, 'output');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 5173;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

for (const dir of [UPLOADS, OUTPUT]) fs.mkdirSync(dir, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

function isInsideDir(filePath, dirPath) {
  return path.resolve(filePath).startsWith(dirPath + path.sep);
}

function safeDecode(value) {
  try {
    return { ok: true, value: decodeURIComponent(String(value)) };
  } catch {
    return { ok: false, value: '' };
  }
}

function sanitizeDownloadName(name) {
  const cleaned = path.basename(String(name)).replace(/[\r\n"\\/\x00-\x1f\x7f]+/g, '_');
  return cleaned || 'download';
}

function json(res, code, data) {
  res.writeHead(code, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
  });
  res.end(JSON.stringify(data) + '\n');
}

function text(res, code, message) {
  res.writeHead(code, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
  });
  res.end(message);
}

function streamBodyToFile(req, destPath, maxBytes) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(destPath, { flags: 'wx' });
    let bytes = 0;
    let settled = false;

    const fail = (status, message) => {
      if (settled) return;
      settled = true;
      req.unpipe(out);
      out.destroy();
      try { fs.unlinkSync(destPath); } catch {}
      const err = new Error(message);
      err.status = status;
      reject(err);
    };

    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        fail(413, 'Upload exceeds maximum allowed size (2 GB)');
        req.resume();
      }
    });

    req.on('aborted', () => fail(400, 'Upload interrupted'));
    req.on('error', () => fail(400, 'Upload stream error'));
    out.on('error', () => fail(500, 'Failed to store upload'));
    out.on('finish', () => {
      if (settled) return;
      if (bytes === 0) {
        fail(400, 'Empty upload');
        return;
      }
      settled = true;
      resolve(bytes);
    });

    req.pipe(out);
  });
}

const history = [];

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${HOST}:${PORT}`);
  } catch {
    return text(res, 400, 'Bad request URL');
  }

  if (req.method === 'GET' && url.pathname === '/api/formats') {
    const ext = (url.searchParams.get('ext') || '').toLowerCase();
    return json(res, 200, { input: ext, targets: ext ? targetsFor(ext) : [] });
  }

  if (req.method === 'GET' && url.pathname === '/api/history') {
    return json(res, 200, { items: history.slice(-20).reverse() });
  }

  if (req.method === 'POST' && url.pathname === '/api/convert') {
    const rawName = req.headers['x-filename'];
    const decodedName = rawName === undefined ? { ok: true, value: 'file' } : safeDecode(rawName);
    if (!decodedName.ok) {
      return json(res, 400, { ok: false, error: 'Invalid X-Filename header encoding' });
    }
    const filename = path.basename(decodedName.value.replace(/\\/g, '/')) || 'file';
    const inExt = extOf(filename);
    const target = String(req.headers['x-target'] || '').trim().toLowerCase();

    if (!target) {
      return json(res, 400, { ok: false, error: 'Missing X-Target header' });
    }
    if (!inExt || !targetsFor(inExt).includes(target)) {
      return json(res, 400, { ok: false, error: `Unsupported conversion: .${inExt || '?'} -> .${target}` });
    }

    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES) {
      return json(res, 413, { ok: false, error: 'Upload exceeds maximum allowed size (2 GB)' });
    }

    const id = crypto.randomBytes(8).toString('hex');
    const input = path.join(UPLOADS, `${id}.${inExt}`);
    if (!isInsideDir(input, UPLOADS)) {
      return json(res, 400, { ok: false, error: 'Invalid input extension' });
    }

    try {
      await streamBodyToFile(req, input, MAX_UPLOAD_BYTES);
    } catch (err) {
      return json(res, err.status || 400, { ok: false, error: err.message });
    }

    // Stream newline-delimited JSON: progress lines, then one final "done" line.
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    const send = (obj) => {
      if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(obj) + '\n');
    };

    try {
      send({ type: 'progress', percent: 0 });
      const outPath = await convertFile(input, target, OUTPUT, (percent) => send({ type: 'progress', percent }));
      const outName = path.basename(outPath);

      const entry = {
        from: filename,
        to: outName,
        target,
        size: fs.statSync(outPath).size,
        at: new Date().toISOString(),
      };
      history.push(entry);
      send({ type: 'done', ok: true, url: `/download/${encodeURIComponent(outName)}`, ...entry });
    } catch (err) {
      send({ type: 'done', ok: false, error: err.message });
    } finally {
      try { fs.unlinkSync(input); } catch {}
      if (!res.writableEnded) res.end();
    }
    return;
  }

  if (req.method === 'GET' && url.pathname.startsWith('/download/')) {
    const decoded = safeDecode(url.pathname.slice('/download/'.length));
    if (!decoded.ok || decoded.value.includes('\0')) {
      return text(res, 400, 'Bad download path');
    }
    const name = path.basename(decoded.value.replace(/\\/g, '/'));
    if (!name || name === '.' || name === '..') {
      return text(res, 404, 'Not found');
    }
    const file = path.resolve(OUTPUT, name);
    if (!isInsideDir(file, OUTPUT) || !fs.existsSync(file)) {
      return text(res, 404, 'Not found');
    }
    const safeName = sanitizeDownloadName(name);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    });
    return fs.createReadStream(file).pipe(res);
  }

  const decodedPath = safeDecode(url.pathname);
  if (!decodedPath.ok || decodedPath.value.includes('\0')) {
    return text(res, 400, 'Bad path');
  }
  let urlPath = decodedPath.value;
  if (urlPath === '/') urlPath = '/index.html';
  const file = path.resolve(PUBLIC, '.' + urlPath);
  if (!isInsideDir(file, PUBLIC)) {
    return text(res, 403, 'Forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) return text(res, 404, 'Not found');
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    });
    res.end(data);
  });
});

function start(port = PORT) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => resolve(server.address().port));
  });
}

module.exports = { start, server, HOST };

if (require.main === module) {
  start()
    .then((port) => console.log(`Quick Convert Pro running -> http://${HOST}:${port}`))
    .catch((err) => {
      if (err.code === 'EADDRINUSE') {
        console.log(`Port ${PORT} is already in use - Quick Convert Pro is probably already running.`);
        console.log(`Open http://${HOST}:${PORT}`);
        process.exit(0);
      }
      throw err;
    });
}
