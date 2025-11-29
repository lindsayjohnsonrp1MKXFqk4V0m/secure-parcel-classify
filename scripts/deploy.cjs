/**
 * ParcelShield Deployment Script
 * Deploy to Sepolia testnet with Zama FHE support
 */

const hre = require("hardhat");

async function main() {
  console.log("==============================================");
  console.log("  ParcelShield Deployment - Zama FHE");
  console.log("==============================================\n");

  const [deployer] = await hre.ethers.getSigners();

  console.log("Deploying contracts with account:", deployer.address);
  console.log(
    "Account balance:",
    hre.ethers.formatEther(await hre.ethers.provider.getBalance(deployer.address)),
    "ETH\n"
  );

  // Deploy ParcelShield
  console.log("Deploying ParcelShield contract...");
  const ParcelShield = await hre.ethers.getContractFactory("ParcelShield");
  const parcelShield = await ParcelShield.deploy();

  await parcelShield.waitForDeployment();
  const contractAddress = await parcelShield.getAddress();

  console.log("✅ ParcelShield deployed to:", contractAddress);
  console.log("✅ Owner:", await parcelShield.owner());
  console.log("✅ Version:", await parcelShield.version());
  console.log("\n==============================================");
  console.log("  Contract Configuration");
  console.log("==============================================");
  console.log("Threshold S/M:  ", await parcelShield.THRESHOLD_S_M(), "g (< 5kg)");
  console.log("Threshold M/L:  ", await parcelShield.THRESHOLD_M_L(), "g (< 15kg)");
  console.log("Threshold L/XL: ", await parcelShield.THRESHOLD_L_XL(), "g (< 30kg)");

  console.log("\n==============================================");
  console.log("  Next Steps");
  console.log("==============================================");
  console.log("1. Update your .env with the contract address:");
  console.log(`   VITE_PARCEL_SHIELD_ADDRESS=${contractAddress}`);
  console.log("\n2. Fund your wallet with Sepolia ETH:");
  console.log("   https://sepoliafaucet.com/");
  console.log("\n3. Verify contract on Etherscan (optional):");
  console.log(`   npx hardhat verify --network sepolia ${contractAddress}`);
  console.log("\n4. Test the contract:");
  console.log("   npx hardhat test");
  console.log("\n5. Run the frontend:");
  console.log("   npm run dev");
  console.log("==============================================\n");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
