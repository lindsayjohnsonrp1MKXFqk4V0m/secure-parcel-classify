/**
 * FHE Utils - Zama FHE SDK Integration
 * Based on Zama FHE Complete Guide v10.0 (FHEVM 0.9 + Relayer SDK 0.3.0-5)
 */

import {
  createInstance,
  initSDK,
  type FhevmInstance
} from '@zama-fhe/relayer-sdk/web';  // ✅ Use /web for Vite projects

// FHEVM 0.9: Define Sepolia config manually
const SepoliaConfig = {
  // Host-chain contracts
  aclContractAddress: '0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D',
  kmsContractAddress: '0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A',
  inputVerifierContractAddress: '0xBBC1fFCdc7C316aAAd72E807D9b0272BE8F84DA0',

  // Gateway-chain verifiers
  verifyingContractAddressDecryption: '0x5D8BD78e2ea6bbE41f26dFe9fdaEAa349e077478',
  verifyingContractAddressInputVerification: '0x483b9dE06E4E4C7D35CCf5837A1668487406D955',

  // Chain + relayer config
  chainId: 11155111,
  gatewayChainId: 10901,
  network: 'https://ethereum-sepolia-rpc.publicnode.com',
  relayerUrl: 'https://relayer.testnet.zama.org'
};

let fheInstance: FhevmInstance | null = null;
let initPromise: Promise<FhevmInstance> | null = null;

/**
 * Initialize FHE SDK (only once)
 * @returns FhevmInstance
 */
export async function initializeFHE(): Promise<FhevmInstance> {
  // Avoid duplicate initialization
  if (fheInstance) return fheInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    console.log('[FHE] Initializing SDK...');

    // 1. Initialize WASM (2-3MB, only once)
    await initSDK();
    console.log('[FHE] WASM initialized');

    // 2. Create instance with Sepolia config
    const instance = await createInstance(SepoliaConfig);
    console.log('[FHE] Instance created');

    fheInstance = instance;
    return instance;
  })();

  return initPromise;
}

/**
 * Get existing FHE instance (must call initializeFHE first)
 */
export function getFHEInstance(): FhevmInstance | null {
  return fheInstance;
}

/**
 * Create encrypted input for a contract
 * @param contractAddress - Contract address (must be checksum format)
 * @param userAddress - User wallet address
 */
export async function createEncryptedInput(
  contractAddress: string,
  userAddress: string
) {
  const fhe = await initializeFHE();

  // Ensure address is checksum format
  const checksumContract = contractAddress as `0x${string}`;

  return fhe.createEncryptedInput(checksumContract, userAddress);
}

/**
 * Encrypt weight value for parcel classification
 * @param weight - Weight in grams (plaintext)
 * @param contractAddress - ParcelShield contract address
 * @param userAddress - User wallet address
 * @returns { handles, inputProof }
 */
export async function encryptWeight(
  weight: number,
  contractAddress: string,
  userAddress: string
) {
  const input = await createEncryptedInput(contractAddress, userAddress);

  // Add weight as euint32 (supports up to ~4 billion grams = 4000 tons)
  input.add32(Math.floor(weight));

  // Encrypt and generate proof
  const { handles, inputProof } = await input.encrypt();

  console.log('[FHE] Weight encrypted:', {
    weight,
    handle: handles[0],
    proofLength: inputProof.length
  });

  return { handles, inputProof };
}

/**
 * Decrypt classification result
 * @param handle - Encrypted classification handle (bytes32)
 * @param contractAddress - Contract address
 * @returns Classification value (0=S, 1=M, 2=L, 3=XL)
 */
export async function decryptClassification(
  handle: string,
  contractAddress: string
): Promise<number> {
  try {
    // FHEVM 0.9: use public decrypt flow
    const { values } = await publicDecrypt([handle], contractAddress);
    const classificationValue = Number(values[0]);

    console.log('[FHE] Classification decrypted via relayer:', classificationValue);
    return classificationValue;
  } catch (error) {
    console.error('[FHE] Decryption failed:', error);
    throw new Error('Failed to decrypt classification');
  }
}

/**
 * Convert classification value to size label
 * @param value - 0=S, 1=M, 2=L, 3=XL
 */
export function classificationToLabel(value: number): 'S' | 'M' | 'L' | 'XL' {
  const labels: ('S' | 'M' | 'L' | 'XL')[] = ['S', 'M', 'L', 'XL'];
  return labels[value] || 'XL';
}

/**
 * Get weight range description for a classification
 */
export function getWeightRange(classification: 'S' | 'M' | 'L' | 'XL'): string {
  const ranges = {
    S: '< 5 kg',
    M: '5 - 15 kg',
    L: '15 - 30 kg',
    XL: '≥ 30 kg'
  };
  return ranges[classification];
}

/* ───────── FHEVM 0.9: Public Decryption ───────── */

/**
 * Public decryption for multiple handles (FHEVM 0.9)
 * @param handles - Array of encrypted handles (bytes32)
 * @param contractAddress - Contract address
 * @returns { cleartexts, decryptionProof, values } - For callback verification
 */
export async function publicDecrypt(
  handles: string[],
  contractAddress: string
): Promise<{
  cleartexts: string;
  decryptionProof: string;
  values: bigint[];
}> {
  const fhe = await initializeFHE();

  try {
    console.log('[FHE] Public decryption starting...', { handles, contractAddress });

    // FHEVM 0.9: Use publicDecrypt from Relayer SDK
    const result = await fhe.publicDecrypt(handles as `0x${string}`[]);

    console.log('[FHE] Public decryption completed:', {
      cleartexts: result.abiEncodedClearValues,
      proofLength: result.decryptionProof.length,
      clearValues: result.clearValues
    });

    // Map handles to bigint results (clearValues is a Record<handle, value>)
    const values = handles.map(handle => {
      const normalizedHandle = handle.toLowerCase() as `0x${string}`;
      const value =
        result.clearValues[normalizedHandle] ??
        result.clearValues[handle as `0x${string}`];

      if (value === undefined) {
        throw new Error(`Missing clear value for handle ${handle}`);
      }

      if (typeof value === 'bigint') return value;
      if (typeof value === 'boolean') return value ? 1n : 0n;
      return BigInt(value);
    });

    return {
      cleartexts: result.abiEncodedClearValues as string,
      decryptionProof: result.decryptionProof as string,
      values
    };
  } catch (error) {
    console.error('[FHE] Public decryption failed:', error);
    throw new Error('Failed to perform public decryption');
  }
}

/**
 * Decrypt a single classification handle (simplified wrapper)
 * @param handle - Classification handle
 * @param contractAddress - Contract address
 * @returns Classification value (0-3)
 */
export async function decryptSingleClassification(
  handle: string,
  contractAddress: string
): Promise<number> {
  const result = await publicDecrypt([handle], contractAddress);
  return Number(result.values[0]);
}
