// Free Supabase: report PDFs and scan logs. Without keys, SQLite is used (local testing).
import { db } from "./db.js";
const URL_ = (process.env.SUPABASE_URL || "").replace(/\/$/, ""), KEY = process.env.SUPABASE_SECRET_KEY || "";
export const enabled = !!(URL_ && KEY);
const headers = (extra) => ({ apikey: KEY, ...(KEY.startsWith("eyJ") ? { Authorization: "Bearer " + KEY } : {}), ...extra });
async function call(path, opts = {}) {
  const r = await fetch(URL_ + path, { ...opts, headers: headers(opts.headers), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Supabase error ${r.status}: ${(await r.text()).slice(0, 150)}`);
  return r;
}
export async function saveReport(hash, buf) {
  if (enabled) await call(`/storage/v1/object/reports/${hash}.pdf`, { method: "POST", body: buf, headers: { "Content-Type": "application/pdf", "x-upsert": "true" } });
  else db.prepare("INSERT OR IGNORE INTO files VALUES(?,?)").run(hash, buf);
}
export async function loadReport(hash) {
  if (enabled) return Buffer.from(await (await call(`/storage/v1/object/reports/${hash}.pdf`)).arrayBuffer());
  return db.prepare("SELECT data FROM files WHERE hash=?").get(hash)?.data;
}
/** Logs a scan and returns the number of different devices that have scanned this pack. */
export async function logScan(pack, device, lat, lng) {
  if (enabled) {
    await call("/rest/v1/scans", { method: "POST", body: JSON.stringify({ pack_hash: pack, device_id: device, lat, lng }), headers: { "Content-Type": "application/json" } });
    const rows = await (await call(`/rest/v1/scans?pack_hash=eq.${pack}&select=device_id&limit=1000`)).json();
    return new Set(rows.map((r) => r.device_id)).size;
  }
  db.prepare("INSERT INTO scans(pack_hash,device_id,lat,lng) VALUES(?,?,?,?)").run(pack, device, lat, lng);
  return db.prepare("SELECT COUNT(DISTINCT device_id) n FROM scans WHERE pack_hash=?").get(pack).n;
}
