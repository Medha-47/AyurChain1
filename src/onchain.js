// Users sign in the browser; the server builds the call and pays the (free testnet) gas.
import "dotenv/config";
import { ethers } from "ethers";
import { db } from "./db.js";
import { ABI } from "./abi.js";

export const CHAIN_ID = Number(process.env.CHAIN_ID || 11155111);
export const RPC_URL = process.env.CHAIN_RPC || "https://ethereum-sepolia-rpc.publicnode.com";
export const EXPLORER = (process.env.EXPLORER_URL || "https://sepolia.etherscan.io").replace(/\/$/, "");
export const CONTRACT = process.env.CONTRACT_ADDRESS || "";
const KEY = process.env.RELAYER_PRIVATE_KEY || "";
export const chainEnabled = ethers.isAddress(CONTRACT) && /^0x[0-9a-fA-F]{64}$/.test(KEY);
export const domain = { name: "AyurChain", version: "2", chainId: CHAIN_ID, verifyingContract: CONTRACT };

const contract = chainEnabled
  ? new ethers.Contract(CONTRACT, ABI, new ethers.Wallet(KEY, new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true, cacheTimeout: -1 })))
  : null;
export const iface = new ethers.Interface(ABI);
export const key = (s) => ethers.id(s);

let queue = Promise.resolve(); // one transaction at a time, so nonces never clash
const serial = (fn) => { const r = queue.then(fn); queue = r.catch(() => {}); return r; };

export async function prepare(userId, role, address, data) {
  if (!ethers.isAddress(address)) throw new Error("Invalid wallet");
  const roleId = ethers.id({ farmer: "FARMER", processor: "PROCESSOR", laboratory: "LAB" }[role]);
  // One wallet per account: the first one used is kept.
  const known = db.prepare("SELECT address FROM wallets WHERE user_id=?").get(userId);
  if (known && known.address !== ethers.getAddress(address))
    throw new Error("This account is linked to a different wallet. Restore that wallet's key.");
  await serial(async () => {
    if (!(await contract.hasRole(roleId, address))) await (await contract.grantRole(roleId, address)).wait();
    db.prepare("INSERT OR IGNORE INTO wallets VALUES(?,?)").run(userId, ethers.getAddress(address));
  });
  return { signer: address, data, nonce: String(await contract.nonces(address)) };
}

export const send = (req, signature) => serial(async () => {
  await contract.relay.staticCall(req.signer, req.data, signature); // readable error before spending gas
  const tx = await contract.relay(req.signer, req.data, signature);
  await tx.wait();
  return tx.hash;
});
