// Christmas Photobooth – local server.
// Serves the web app on http://localhost:PORT (the camera only works on localhost/https)
// and saves finished photo strips into a OneDrive folder on this laptop.
//
//   npm start
//
// Save folder (first match wins):
//   1. PHOTOBOOTH_SAVE_DIR environment variable
//   2. <your OneDrive folder>/Christmas Photobooth
//   3. <home>/Pictures/Christmas Photobooth (fallback when no OneDrive folder is found)

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 5173;
const PUBLIC_DIR = path.join(__dirname, 'public');
const SUBFOLDER = 'Christmas Photobooth';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.task': 'application/octet-stream',
  '.map': 'application/json',
};

function findOneDrive() {
  const env = process.env;
  const candidates = [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter(Boolean);
  const home = os.homedir();
  candidates.push(path.join(home, 'OneDrive'));
  // macOS: ~/Library/CloudStorage/OneDrive-Personal, OneDrive-<Company>
  const cloud = path.join(home, 'Library', 'CloudStorage');
  try {
    for (const name of fs.readdirSync(cloud)) {
      if (name.startsWith('OneDrive')) candidates.push(path.join(cloud, name));
    }
  } catch { /* not macOS */ }
  // Windows: other "OneDrive - <Company>" folders in the profile
  try {
    for (const name of fs.readdirSync(home)) {
      if (name.startsWith('OneDrive')) candidates.push(path.join(home, name));
    }
  } catch { /* ignore */ }
  return candidates.find((p) => {
    try { return fs.statSync(p).isDirectory(); } catch { return false; }
  });
}

function resolveSaveDir() {
  if (process.env.PHOTOBOOTH_SAVE_DIR) return { dir: process.env.PHOTOBOOTH_SAVE_DIR, onedrive: true };
  const od = findOneDrive();
  if (od) return { dir: path.join(od, SUBFOLDER), onedrive: true };
  return { dir: path.join(os.homedir(), 'Pictures', SUBFOLDER), onedrive: false };
}

const SAVE = resolveSaveDir();

function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

function handleSave(req, res) {
  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > 40 * 1024 * 1024) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const m = /^data:image\/png;base64,(.+)$/.exec(body.image || '');
      if (!m) return sendJson(res, 400, { ok: false, error: 'Expected a PNG data URL' });
      const safe = (s) => String(s || '').replace(/[^a-z0-9-]/gi, '').slice(0, 20);
      const name = `Photostrip_${timestamp()}_${safe(body.design)}-${safe(body.format)}.png`;
      fs.mkdirSync(SAVE.dir, { recursive: true });
      const file = path.join(SAVE.dir, name);
      fs.writeFileSync(file, Buffer.from(m[1], 'base64'));
      console.log(`Saved ${file}`);
      sendJson(res, 200, { ok: true, file, folder: SAVE.dir });
    } catch (err) {
      console.error(err);
      sendJson(res, 500, { ok: false, error: err.message });
    }
  });
}

function serveFile(res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);

  if (req.method === 'POST' && url === '/api/save') return handleSave(req, res);
  if (req.method === 'GET' && url === '/api/config') {
    return sendJson(res, 200, { saveDir: SAVE.dir, onedrive: SAVE.onedrive });
  }

  const base = PUBLIC_DIR;
  const rel = url.endsWith('/') ? url + 'index.html' : url;
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base)) { res.writeHead(403); res.end(); return; }
  serveFile(res, file);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n🎄 Christmas Photobooth running at http://localhost:${PORT}`);
  console.log(`   Photo strips will be saved to: ${SAVE.dir}`);
  if (!SAVE.onedrive) {
    console.log('   (No OneDrive folder found – set PHOTOBOOTH_SAVE_DIR to choose the folder.)');
  }
  console.log('');
});
