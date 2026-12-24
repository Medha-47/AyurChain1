// Routes for processor lots, lab PDFs, recall, pack scans and signing.
import crypto from "crypto";
import bcrypt from "bcryptjs";
import path from "path";
import express from "express";
import QRCode from "qrcode";
import { db } from "./db.js";
import { addEvent, sha256 } from "./chain.js";
import { requireRoles } from "./auth.js";
import { snapshotHash } from "./batches.js";
import * as chain from "./onchain.js";
import * as store from "./supabase.js";
import { ABI } from "./abi.js";

db.exec(`
CREATE TABLE IF NOT EXISTS wallets(user_id INTEGER PRIMARY KEY, address TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chain_txs(batch_id TEXT, kind TEXT, tx_hash TEXT, PRIMARY KEY(batch_id,kind));
CREATE TABLE IF NOT EXISTS reports(batch_id TEXT PRIMARY KEY, hash TEXT NOT NULL, passed INTEGER);
CREATE TABLE IF NOT EXISTS files(hash TEXT PRIMARY KEY, data BLOB);
CREATE TABLE IF NOT EXISTS lots(id TEXT PRIMARY KEY, batch_id TEXT, grams_per_pack INTEGER, pack_count INTEGER, owner_id INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS packs(id TEXT PRIMARY KEY, lot_id TEXT);
CREATE TABLE IF NOT EXISTS scans(pack_hash TEXT, device_id TEXT, lat REAL, lng REAL);
`);
const batch = (id) => db.prepare("SELECT * FROM batches WHERE id=?").get(String(id || ""));
const report = (id) => db.prepare("SELECT * FROM reports WHERE batch_id=?").get(id);
const used = (id) => db.prepare("SELECT COALESCE(SUM(grams_per_pack*pack_count),0) n FROM lots WHERE batch_id=?").get(id).n;
const isSample = (id) => /-DEMO-\d+$/.test(id);
const isInt = (n) => Number.isInteger(n) && n > 0;
const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req, res)); }
  catch (e) { res.status(400).json({ error: String(e.reason || e.shortMessage || e.message).slice(0, 200) }); }
};

function checkLot(batchId, g, n) {
  const b = batch(batchId);
  if (!b) throw new Error("Batch not found");
  if (b.recalled) throw new Error("Batch recalled: no new lots allowed");
  if (b.status !== "certified") throw new Error("Not lab approved");
  if (!isInt(g) || !isInt(n) || n > 100) throw new Error("Use whole grams and 1 to 100 packs");
  if (g * n > b.quantity - used(b.id)) throw new Error("Exceeds harvest");
  return b;
}

/** What to put on-chain (calldata) and what to save afterwards, decided by the server. */
function plan(user, body) {
  if (body.action === "lot") {
    if (user.role !== "processor") throw new Error("Processor only");
    const g = Number(body.gramsPerPack), n = Number(body.packCount);
    const b = checkLot(body.batchId, g, n);
    const lotId = "LOT-" + crypto.randomBytes(5).toString("hex").toUpperCase();
    const packs = Array.from({ length: n }, () => crypto.randomBytes(12).toString("hex"));
    return {
      onChain: !isSample(b.id),
      data: chain.iface.encodeFunctionData("createLot", [chain.key(lotId), chain.key(b.id), g, n, packs.map((p) => "0x" + sha256(p))]),
      save: db.transaction(() => {
        checkLot(b.id, g, n);
        db.prepare("INSERT INTO lots(id,batch_id,grams_per_pack,pack_count,owner_id) VALUES(?,?,?,?,?)").run(lotId, b.id, g, n, user.id);
        for (const p of packs) db.prepare("INSERT INTO packs VALUES(?,?)").run(p, lotId);
        addEvent(b.id, "LOT_CREATED", { lot: lotId, grams_per_pack: g, packs: n, snapshot_hash: snapshotHash(batch(b.id)) }, user.id);
        return { lotId };
      }),
    };
  }
  const b = batch(body.batchId);
  if (!b) throw new Error("Batch not found");
  const done = (kind) => (tx) => {
    if (tx) db.prepare("INSERT OR REPLACE INTO chain_txs VALUES(?,?,?)").run(b.id, kind, tx);
    return {};
  };
  if (user.role === "farmer") {
    if (b.owner_id !== user.id) throw new Error("Not your batch");
    const first = db.prepare("SELECT payload FROM events WHERE batch_id=? AND type='COLLECTED'").get(b.id);
    return { onChain: !isSample(b.id), save: done("register"),
      data: chain.iface.encodeFunctionData("createBatch", [chain.key(b.id), b.name, Math.round(b.quantity), "0x" + JSON.parse(first.payload).snapshot_hash]) };
  }
  const r = report(b.id);
  if (user.role !== "laboratory" || !r || r.passed === null) throw new Error("No lab result to record");
  return { onChain: !isSample(b.id), save: done("decide"),
    data: chain.iface.encodeFunctionData("labResult", [chain.key(b.id), !!r.passed, "0x" + r.hash]) };
}

const pending = new Map();

export function mount(app, root) {
  db.prepare("INSERT OR IGNORE INTO users(name,username,password_hash,role) VALUES(?,?,?,?)")
    .run("Processor", "demo_processor", bcrypt.hashSync("process123", 10), "processor");
  const any = requireRoles("farmer", "processor", "laboratory");

  app.get("/api/config", (req, res) => res.json({ enabled: chain.chainEnabled, chainId: chain.CHAIN_ID, rpc: chain.RPC_URL,
    explorer: chain.EXPLORER, contract: chain.CONTRACT, domain: chain.domain, abi: ABI }));

  app.post("/api/tx", any, wrap(async (req) => {
    const p = plan(req.user, req.body || {});
    if (!chain.chainEnabled || !p.onChain) return { done: true, offChain: true, ...p.save(null) };
    const call = await chain.prepare(req.user.id, req.user.role, req.body.address, p.data);
    pending.set(req.user.id, { call, save: p.save });
    return { sign: call };
  }));
  app.post("/api/tx/send", any, wrap(async (req) => {
    const p = pending.get(req.user.id);
    if (!p) throw new Error("Nothing to send. Try again.");
    pending.delete(req.user.id);
    const tx = await chain.send(p.call, req.body.signature);
    return { done: true, tx_hash: tx, ...p.save(tx) };
  }));

  // Lab PDF. First test: before approve/reject. Re-test of a certified batch: pass or fail here.
  app.post("/api/lab/batches/:id/report", requireRoles("laboratory"), wrap(async (req) => {
    const b = batch(req.params.id);
    if (!b) throw new Error("Batch not found");
    if (b.recalled || b.status === "rejected") throw new Error("This batch is already failed");
    const buf = Buffer.from(String(req.body.pdf || "").split(",").pop(), "base64");
    if (buf.subarray(0, 5).toString() !== "%PDF-" || buf.length > 4e6) throw new Error("Upload a PDF under 4 MB");
    const hash = sha256(buf), retest = b.status === "certified";
    if (retest && !["pass", "fail"].includes(req.body.result)) throw new Error("Choose pass or fail");
    await store.saveReport(hash, buf);
    const passed = retest ? Number(req.body.result === "pass") : null;
    db.prepare("INSERT OR REPLACE INTO reports VALUES(?,?,?)").run(b.id, hash, passed);
    if (retest) {
      if (!passed) db.prepare("UPDATE batches SET recalled=1 WHERE id=?").run(b.id);
      addEvent(b.id, passed ? "RETEST_PASSED" : "RECALLED", { report_hash: hash, snapshot_hash: snapshotHash(b) }, req.user.id);
    }
    return { hash, retest };
  }));

  app.get("/api/public/report/:hash", async (req, res) => {
    try {
      const buf = /^[0-9a-f]{64}$/.test(req.params.hash) && (await store.loadReport(req.params.hash));
      if (!buf) return res.status(404).end();
      res.type("pdf").send(buf);
    } catch { res.status(502).end(); }
  });

  app.get("/api/lots", requireRoles("processor"), (req, res) => res.json({
    batches: db.prepare("SELECT id,name,quantity FROM batches WHERE status='certified' AND recalled=0").all()
      .map((b) => ({ ...b, remaining: b.quantity - used(b.id) })),
    lots: db.prepare("SELECT * FROM lots WHERE owner_id=? ORDER BY rowid DESC").all(req.user.id),
  }));
  app.get("/api/lots/:id/packs", requireRoles("processor"), wrap(async (req) => {
    const lot = db.prepare("SELECT * FROM lots WHERE id=? AND owner_id=?").get(req.params.id, req.user.id);
    if (!lot) throw new Error("Lot not found");
    const base = process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`;
    return Promise.all(db.prepare("SELECT id FROM packs WHERE lot_id=?").all(lot.id).map(async ({ id }) =>
      ({ id, url: `${base}/verify/${id}`, qr: await QRCode.toDataURL(`${base}/verify/${id}`, { width: 200 }) })));
  }));

  app.get("/verify/:pack", (req, res) => res.sendFile(path.join(root, "public", "pack.html")));
  app.use("/i18n", express.static(path.join(root, "public", "i18n")));

  app.post("/api/public/scan", wrap(async (req) => {
    const { pack, device, lat, lng } = req.body || {};
    if (!/^[0-9a-f]{24}$/.test(pack) || !/^[\w-]{8,64}$/.test(device)) throw new Error("Bad scan");
    const coord = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null); // about 1 km
    const row = db.prepare("SELECT l.*, b.name, b.collected_on, b.status, b.recalled, r.hash report FROM packs p JOIN lots l ON l.id=p.lot_id JOIN batches b ON b.id=l.batch_id LEFT JOIN reports r ON r.batch_id=b.id WHERE p.id=?").get(pack);
    let devices = null;
    try { devices = await store.logScan(sha256(pack), device, coord(lat), coord(lng)); } catch (e) { console.error(e.message); }
    return { hash: sha256(pack), record: row || null, devices, warn: devices !== null && devices > Number(process.env.SCAN_LIMIT || 3) };
  }));
}
