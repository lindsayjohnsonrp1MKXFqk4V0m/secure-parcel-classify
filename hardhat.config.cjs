// Note: @fhevm/hardhat-plugin is disabled for FHEVM 0.9.1 compatibility
// The plugin expects 0.8.0 config but we're using 0.9.1
// require("@fhevm/hardhat-plugin");
require("dotenv").config();
require("ts-node").register({
  transpileOnly: true,
});
require("@nomicfoundation/hardhat-ethers");

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24", // ✅ Required for Zama FHE
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      evmVersion: "cancun", // ✅ Required
    },
  },
  networks: {
    // Local development (Hardhat node)
    hardhat: {
      chainId: 31337,
    },
    // Sepolia testnet (for Zama FHE)
    sepolia: {
      url: process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
      accounts:
        process.env.PRIVATE_KEY && process.env.PRIVATE_KEY.length === 66
          ? [process.env.PRIVATE_KEY]
          : [],
      chainId: 11155111,
    },
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
};
