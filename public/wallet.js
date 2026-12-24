/* A wallet kept in this browser signs each action; the server pays the testnet gas. */
const walletKey = () => "ayur_wallet_" + ((currentUser() || {}).id || "anon");
function getWallet() {
  let pk = localStorage.getItem(walletKey());
  if (!pk) localStorage.setItem(walletKey(), (pk = ethers.Wallet.createRandom().privateKey));
  return new ethers.Wallet(pk);
}
async function chainTx(body) {
  const w = getWallet(), post = (u, b) => api(u, { method: "POST", body: JSON.stringify(b) });
  const r = await post("/api/tx", { ...body, address: w.address });
  if (r.done) return r;
  const { domain } = await api("/api/config");
  const signature = await w.signTypedData(domain,
    { Call: [{ name: "signer", type: "address" }, { name: "data", type: "bytes" }, { name: "nonce", type: "uint256" }] }, r.sign);
  return post("/api/tx/send", { signature });
}
async function anchorBatch(id) {
  try { const r = await chainTx({ batchId: id }); return r.offChain ? { skipped: true } : { ok: true, tx_hash: r.tx_hash }; }
  catch (e) { return { ok: false, error: e.message }; }
}
const chainLine = (r) => !r || r.skipped ? "" : r.ok
  ? `<p class="ok">Recorded on the blockchain. <code>${esc(r.tx_hash)}</code></p>`
  : `<p class="err">Could not record on-chain: ${esc(r.error)}. Retry from the batch list.</p>`;
function chainBadge(b, kind) {
  if (/-DEMO-\d+$/.test(b.id)) return `<span class="badge b-wait">Sample (not on-chain)</span>`;
  return (kind === "register" ? b.reg_tx : b.decide_tx) ? `<span class="badge b-ok">On-chain</span>`
    : `<button type="button" class="mini" onclick="anchorBatch('${esc(b.id)}').then(r=>r.ok?location.reload():alert(r.error||'Blockchain mode is off'))">Record on-chain</button>`;
}
function initWallet(elId) {
  const w = getWallet();
  $(elId).innerHTML = `<div class="card"><b>Your wallet</b> <code>${esc(w.address)}</code>
    <button type="button" class="mini" onclick="prompt('Private key (keep secret, save it):', localStorage.getItem(walletKey()))">Back up</button>
    <button type="button" class="mini" onclick="const k=prompt('Paste private key');if(k){localStorage.setItem(walletKey(),k.trim());location.reload()}">Restore</button></div>`;
  return Promise.resolve();
}
