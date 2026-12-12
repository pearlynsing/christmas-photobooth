// Saving finished strips. Tries, in order:
//  1. The local server (npm start) – writes straight into the OneDrive folder it found.
//  2. Chrome/Edge folder access – you pick the OneDrive folder once; the choice is remembered.
//  3. A normal browser download.
import { CONFIG } from './config.js';

const DB = 'photobooth';
const STORE = 'kv';
const KEY = 'saveFolder';

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}
const getStoredFolder = () => idb('readonly', (s) => s.get(KEY)).catch(() => null);
const storeFolder = (handle) => idb('readwrite', (s) => s.put(handle, KEY));

let serverChecked = null;
function hasLocalServer() {
  serverChecked ??= fetch('api/config')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => Boolean(j && j.saveDir))
    .catch(() => false);
  return serverChecked;
}

export const canPickFolder = () => 'showDirectoryPicker' in window;

/** Name of the remembered folder, or null. */
export async function savedFolderName() {
  if (await hasLocalServer()) return null;
  const h = canPickFolder() ? await getStoredFolder() : null;
  return h ? h.name : null;
}

/** Ask the user to choose (or change) the save folder. Must be called from a click. */
export async function chooseFolder() {
  const handle = await window.showDirectoryPicker({ id: 'photobooth', mode: 'readwrite', startIn: 'pictures' });
  await storeFolder(handle);
  return handle;
}

async function folderWithPermission() {
  let handle = await getStoredFolder();
  if (!handle) return chooseFolder();
  const opts = { mode: 'readwrite' };
  if ((await handle.queryPermission(opts)) === 'granted') return handle;
  if ((await handle.requestPermission(opts)) === 'granted') return handle;
  return chooseFolder();
}

function fileName(format, design) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `Photostrip_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}_${design}-${format}.png`;
}

// ---------- PNG with its print size ----------
// Browsers save canvas PNGs without a resolution, so printers and photo apps guess the size.
// Adding a pHYs chunk (pixels per metre) makes the strip print at exactly 54 × 85 mm.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
async function pngWithDpi(canvas, dpi) {
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const png = new Uint8Array(await blob.arrayBuffer());
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const v = new DataView(chunk.buffer);
  v.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  v.setUint32(8, ppm);
  v.setUint32(12, ppm);
  chunk[16] = 1; // unit: metre
  v.setUint32(17, crc32(chunk.subarray(4, 17)));
  const at = 8 + 25; // after the signature and the IHDR chunk
  return new Blob([png.subarray(0, at), chunk, png.subarray(at)], { type: 'image/png' });
}
const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(fr.result);
  fr.onerror = () => reject(fr.error);
  fr.readAsDataURL(blob);
});

/**
 * @returns {Promise<{method:'server'|'folder'|'download', where:string}>}
 */
export async function saveStrip(canvas, { format, design }) {
  const name = fileName(format, design);
  const blob = await pngWithDpi(canvas, CONFIG.stripPrint.dpi);

  if (await hasLocalServer()) {
    const res = await fetch('api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: await blobToDataUrl(blob), format, design }),
    });
    const out = await res.json();
    if (!out.ok) throw new Error(out.error || 'Save failed');
    return { method: 'server', where: out.folder };
  }

  if (canPickFolder()) {
    try {
      const dir = await folderWithPermission();
      const file = await dir.getFileHandle(name, { create: true });
      const w = await file.createWritable();
      await w.write(blob);
      await w.close();
      return { method: 'folder', where: dir.name };
    } catch (err) {
      if (err.name !== 'AbortError') console.error(err);
      // fall through to a download (also if the picker was cancelled)
    }
  }

  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return { method: 'download', where: 'Downloads' };
}
