/**
 * Wallet Connection Utils - MetaMask Integration
 */

import { BrowserProvider, Contract, getAddress } from 'ethers';
import type { Eip1193Provider } from 'ethers';

// ParcelShield Contract ABI (FHEVM 0.9)
export const PARCEL_SHIELD_ABI = [
  // Core classification functions
  "function classifyParcel(bytes32 weightExt, bytes calldata proof) external returns (bytes32 classification)",
  "function classifyParcelPublic(bytes32 weightExt, bytes calldata proof) external returns (bytes32 classification)",

  // FHEVM 0.9: Event-driven public decryption
  "function requestClassificationReveal() external returns (uint256 requestId)",
  "function resolveClassificationCallback(uint256 requestId, bytes memory cleartexts, bytes memory decryptionProof) external",
  "function getRevealedClassification(uint256 requestId) external view returns (uint8)",
  "function isRequestResolved(uint256 requestId) external view returns (bool)",

  // View functions
  "function getClassificationHandle(address user) external view returns (bytes32)",
  "function getWeightHandle(address user) external view returns (bytes32)",
  "function hasClassification(address user) external view returns (bool)",
  "function version() external pure returns (string memory)",

  // Events
  "event ParcelClassified(address indexed user, bytes32 weightHandle, bytes32 classificationHandle)",
  "event ClassificationRevealRequested(address indexed user, uint256 indexed requestId, bytes32 classificationHandle)",
  "event ClassificationRevealed(address indexed user, uint256 indexed requestId, uint8 classification)"
];

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export const PARCEL_SHIELD_ADDRESS = import.meta.env.VITE_PARCEL_SHIELD_ADDRESS?.trim() ?? "";

type ProviderRpcError = Error & { code?: number };

const isProviderRpcError = (error: unknown): error is ProviderRpcError => {
  return Boolean(
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "number"
  );
};

/**
 * Resolve and validate the ParcelShield contract address from env vars
 */
export function getParcelShieldAddress(): string {
  if (!PARCEL_SHIELD_ADDRESS) {
    throw new Error("ParcelShield contract address is not configured. Set VITE_PARCEL_SHIELD_ADDRESS in your .env file.");
  }

  if (PARCEL_SHIELD_ADDRESS === ZERO_ADDRESS) {
    throw new Error("ParcelShield contract address is still the placeholder value. Deploy the contract and set VITE_PARCEL_SHIELD_ADDRESS in your .env file.");
  }

  return getChecksumAddress(PARCEL_SHIELD_ADDRESS);
}

/**
 * Check if the ParcelShield contract address has been provided
 */
export function isParcelShieldAddressConfigured(): boolean {
  try {
    getParcelShieldAddress();
    return true;
  } catch {
    return false;
  }
}

/**
 * Check if MetaMask is installed
 */
export function isMetaMaskInstalled(): boolean {
  return typeof window !== 'undefined' && typeof window.ethereum !== 'undefined';
}

/**
 * Connect to MetaMask wallet
 * @returns User address
 */
export async function connectWallet(): Promise<string> {
  if (!isMetaMaskInstalled()) {
    throw new Error('MetaMask is not installed. Please install MetaMask extension.');
  }

  try {
    const provider = new BrowserProvider(window.ethereum);

    // Request account access
    const accounts = await provider.send("eth_requestAccounts", []);
    const address = accounts[0];

    console.log('[Wallet] Connected:', address);
    return address;
  } catch (error) {
    console.error('[Wallet] Connection failed:', error);
    throw new Error('Failed to connect wallet');
  }
}

/**
 * Get connected wallet address
 */
export async function getWalletAddress(): Promise<string | null> {
  if (!isMetaMaskInstalled()) return null;

  try {
    const provider = new BrowserProvider(window.ethereum);
    const accounts = await provider.send("eth_accounts", []);
    return accounts[0] || null;
  } catch (error) {
    console.error('[Wallet] Failed to get address:', error);
    return null;
  }
}

/**
 * Get ethers provider
 */
export async function getProvider(): Promise<BrowserProvider> {
  if (!isMetaMaskInstalled()) {
    throw new Error('MetaMask is not installed');
  }

  return new BrowserProvider(window.ethereum);
}

/**
 * Get signer (for transactions)
 */
export async function getSigner() {
  const provider = await getProvider();
  return provider.getSigner();
}

/**
 * Get ParcelShield contract instance
 * @param withSigner - If true, returns contract with signer for transactions
 */
export async function getParcelShieldContract(withSigner = true): Promise<Contract> {
  const provider = await getProvider();
  const contractAddress = getParcelShieldAddress();

  if (withSigner) {
    const signer = await provider.getSigner();
    return new Contract(contractAddress, PARCEL_SHIELD_ABI, signer);
  } else {
    return new Contract(contractAddress, PARCEL_SHIELD_ABI, provider);
  }
}

/**
 * Get checksum address (required for FHE SDK)
 */
export function getChecksumAddress(address: string): string {
  return getAddress(address);
}

/**
 * Switch to Sepolia testnet
 */
export async function switchToSepolia(): Promise<void> {
  if (!isMetaMaskInstalled()) {
    throw new Error('MetaMask is not installed');
  }

  try {
    await window.ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: '0xaa36a7' }], // Sepolia chainId = 11155111 = 0xaa36a7
    });
  } catch (switchError) {
    // Chain not added to MetaMask
    if (isProviderRpcError(switchError) && switchError.code === 4902) {
      try {
        await window.ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: '0xaa36a7',
            chainName: 'Sepolia Testnet',
            nativeCurrency: {
              name: 'Sepolia ETH',
              symbol: 'ETH',
              decimals: 18
            },
            rpcUrls: ['https://ethereum-sepolia-rpc.publicnode.com'],
            blockExplorerUrls: ['https://sepolia.etherscan.io']
          }],
        });
      } catch (addError) {
        console.error('[Wallet] Failed to add Sepolia network:', addError);
        throw new Error('Failed to add Sepolia network');
      }
    } else {
      throw switchError;
    }
  }
}

/**
 * Format address for display (0x1234...5678)
 */
export function formatAddress(address: string): string {
  if (!address || address.length < 10) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

// Type declarations for window.ethereum
declare global {
  interface Window {
    ethereum?: (Eip1193Provider & { isMetaMask?: boolean }) | undefined;
  }
}
