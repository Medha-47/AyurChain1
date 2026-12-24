const { ethers } = require("hardhat");
(async () => {
  const c = await (await ethers.getContractFactory("AyurChainRegistry")).deploy();
  await c.waitForDeployment();
  console.log("Put this line in .env:\nCONTRACT_ADDRESS=" + (await c.getAddress()));
})().catch((e) => { console.error(e.message); process.exit(1); });
