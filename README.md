# AyurChain
Herb traceability: harvest -> lab PDF -> product lot -> pack QR. Solidity (AccessControl) + Hardhat, Express, Supabase, ethers.js.

## Setup (all free, no card needed)
Run commands in a terminal inside this folder (Windows PowerShell is fine). Needs Node 22.

### 1. Install and test
    npm install
    npm test          -> "5 passing"

### 2. Supabase (report files + scan logs)
1. Sign up at supabase.com, New project, **Free** plan.
2. SQL Editor -> paste all of `supabase.sql` -> Run.
3. Storage -> New bucket -> name `reports`, keep it **private**.
4. Project Settings -> API Keys: copy the **secret** key. Copy the Project URL too.

### 3. Wallet and test ETH
1. `node scripts/make-wallet.js` prints a new address and key. Use a new one for this.
2. Get **Sepolia** test ETH for that address from a free faucet (search "Google Cloud Sepolia faucet"). Test ETH has no money value. Never buy ETH.

### 4. .env
Copy `.env.example` to `.env`. Fill RELAYER_PRIVATE_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY, JWT_SECRET. Never upload `.env` or share it.

### 5. Deploy the contract (this is a NEW contract, your old address will not work)
    npm run deploy    -> prints CONTRACT_ADDRESS=0x...  (put it in .env)
    npm start         -> "Blockchain mode: ON"  (open http://localhost:3000)

### 6. Put it online (Render free)
1. Push to GitHub (check `.env` is not listed).
2. Render -> your Web Service (or New -> Web Service -> this repo). Build `npm install`, Start `npm start`, plan **Free**.
3. Environment: add every line of your `.env`, with PUBLIC_URL=https://your-app.onrender.com
4. Deploy, then create fresh lots so the QR codes use the live address.

## Logins (demo)
ritesh_farmer / ritesh123 - medha_lab / medha123 - demo_processor / process123

## 3-minute judge demo
1. Farmer: add a 1000 g harvest.
2. Lab: upload a PDF, Approve.
3. Processor: 25 packs x 50 g -> **fails** (Exceeds harvest). Then 10 x 50 g -> works; show QR codes.
4. Phone: scan a pack. Switch to Telugu/Hindi. Press Verify report.
5. Scan the same QR on 4 devices or browsers -> clone warning.
6. Lab: open the certified batch, upload a second PDF, **Re-test failed: recall**. Refresh the phone -> red warning. New lots are blocked.

## Be ready to explain
- `AccessControl`: admin grants FARMER, PROCESSOR, LAB; each function checks the role.
- `remaining -= gramsPerPack * packCount` stops more product being made than was harvested.
- `relay`: the user signs, our server pays gas; the contract verifies the signature and a nonce stops replay.
- Only hashes go on-chain. Changing one byte of a PDF changes its SHA-256.

## Honest limits (say these before judges do)
- The chain proves records were not altered, not that the farmer or lab told the truth.
- The server is admin and assigns roles to wallets. Production would use verified onboarding and a multisig.
- A copied QR cannot be prevented, only flagged. Clearing browser data counts as a new device.
- The photo check is a simple demo heuristic and the lab is a demo lab.
- Render free erases the local database on restart. Scanned packs still read from the chain and reports stay in Supabase, but dashboards reset. Create demo data on the day.

## Before the event
- Open the site 5 minutes early (free Render sleeps) and check Supabase is not paused.
- Each account is tied to the first wallet that signs. Use one laptop, or Back up / Restore the key.
- Ask a Hindi reader and a Telugu reader to check `public/i18n/*.json`.
- Record a backup video.
