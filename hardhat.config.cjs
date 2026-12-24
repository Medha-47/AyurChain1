require("@nomicfoundation/hardhat-ethers");
require("dotenv").config();
const { subtask } = require("hardhat/config");
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");
// Use the compiler from node_modules (no extra download).
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async ({ solcVersion }) => ({
  compilerPath: require.resolve("solc/soljson.js"), isSolcJs: true, version: solcVersion, longVersion: solcVersion,
}));
const key = process.env.RELAYER_PRIVATE_KEY;
module.exports = {
  solidity: { version: require("solc/package.json").version, settings: { evmVersion: "cancun", optimizer: { enabled: true, runs: 200 }, viaIR: true } },
  networks: { sepolia: { url: process.env.CHAIN_RPC || "https://ethereum-sepolia-rpc.publicnode.com", accounts: key ? [key] : [] } },
};
