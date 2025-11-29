// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/*
 * ParcelShield - Private Parcel Classification using Zama FHE
 * -----------------------------------------------------------
 * Users submit encrypted parcel weights (in grams).
 * The contract classifies parcels into sizes (S/M/L/XL) without revealing weights.
 * Classification:
 *   S:  weight < 5000g  (< 5kg)
 *   M:  5000g ≤ weight < 15000g  (5-15kg)
 *   L:  15000g ≤ weight < 30000g (15-30kg)
 *   XL: weight ≥ 30000g (≥ 30kg)
 *
 * Requirements implemented:
 *  - Uses ONLY the official Zama Solidity library
 *  - No FHE operations inside view/pure functions
 *  - Access control via FHE.allow / FHE.allowThis
 *  - Privacy: only classification is revealed, weight stays encrypted
 */

import { FHE, ebool, euint8, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract ParcelShield is ZamaEthereumConfig {
    /* ───────── Ownable ───────── */
    address public owner;
    modifier onlyOwner() { require(msg.sender == owner, "Not owner"); _; }

    constructor() {
        owner = msg.sender;
        // FHEVM 0.9: Config is automatically loaded from ZamaConfig based on chainid
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "Zero owner");
        owner = newOwner;
    }

    /* ───────── Classification Thresholds (in grams) ───────── */
    uint32 public constant THRESHOLD_S_M = 5000;   // S < 5kg
    uint32 public constant THRESHOLD_M_L = 15000;  // M < 15kg
    uint32 public constant THRESHOLD_L_XL = 30000; // L < 30kg

    /* ───────── Events ───────── */
    event ParcelClassified(
        address indexed user,
        bytes32 weightHandle,
        bytes32 classificationHandle
    );

    // FHEVM 0.9: Event-driven decryption request
    event ClassificationRevealRequested(
        address indexed user,
        uint256 indexed requestId,
        bytes32 classificationHandle
    );

    // FHEVM 0.9: Decryption result stored
    event ClassificationRevealed(
        address indexed user,
        uint256 indexed requestId,
        uint8 classification
    );

    /* ───────── Storage ───────── */
    // Store the last classification for each user
    mapping(address => euint8) private _lastClassification;
    mapping(address => euint32) private _lastWeight;
    mapping(address => bool) private _hasClassification;

    // FHEVM 0.9: Public decryption state
    uint256 private _nextRequestId = 1;
    mapping(uint256 => address) private _requestOwner;
    mapping(uint256 => bytes32) private _requestHandle;
    mapping(uint256 => uint8) private _revealedClassification;
    mapping(uint256 => bool) private _requestResolved;

    /* ───────── Core Classification Logic ───────── */
    /**
     * @notice Classifies parcel by encrypted weight:
     *   Returns: 0=S, 1=M, 2=L, 3=XL (as euint8)
     * @param weightExt Encrypted weight in grams (euint32)
     * @param proof Zero-knowledge proof
     */
    function classifyParcel(
        externalEuint32 weightExt,
        bytes calldata proof
    ) external returns (euint8 classification) {
        classification = _classifyParcel(weightExt, proof);
    }

    /**
     * @notice Public classification - makes result publicly decryptable
     */
    function classifyParcelPublic(
        externalEuint32 weightExt,
        bytes calldata proof
    ) external returns (euint8 classification) {
        classification = _classifyParcel(weightExt, proof);
        FHE.makePubliclyDecryptable(classification);
    }

    function _classifyParcel(
        externalEuint32 weightExt,
        bytes calldata proof
    ) private returns (euint8 classification) {
        require(proof.length > 0, "Empty proof");

        // 1) Import encrypted weight
        euint32 weight = FHE.fromExternal(weightExt, proof);
        FHE.allowThis(weight);
        FHE.allow(weight, msg.sender);

        // 2) Perform classification using FHE comparisons
        // S: weight < 5000  → 0
        // M: 5000 ≤ weight < 15000 → 1
        // L: 15000 ≤ weight < 30000 → 2
        // XL: weight ≥ 30000 → 3

        // Check boundaries
        ebool isS = FHE.lt(weight, FHE.asEuint32(THRESHOLD_S_M));
        ebool isM = FHE.and(
            FHE.ge(weight, FHE.asEuint32(THRESHOLD_S_M)),
            FHE.lt(weight, FHE.asEuint32(THRESHOLD_M_L))
        );
        ebool isL = FHE.and(
            FHE.ge(weight, FHE.asEuint32(THRESHOLD_M_L)),
            FHE.lt(weight, FHE.asEuint32(THRESHOLD_L_XL))
        );
        // XL is everything else (>= 30000)

        // Encode classification: S=0, M=1, L=2, XL=3
        euint8 zero = FHE.asEuint8(0);
        euint8 one = FHE.asEuint8(1);
        euint8 two = FHE.asEuint8(2);
        euint8 three = FHE.asEuint8(3);

        // Use select to build the result
        classification = FHE.select(isS, zero, one); // S → 0, else 1
        classification = FHE.select(isM, one, classification); // M → 1
        classification = FHE.select(isL, two, classification); // L → 2

        // If none of S, M, L matched, it's XL (3)
        ebool isXL = FHE.ge(weight, FHE.asEuint32(THRESHOLD_L_XL));
        classification = FHE.select(isXL, three, classification);

        // 3) Grant access permissions
        FHE.allowThis(classification);
        FHE.allow(classification, msg.sender);

        // 4) Store for later retrieval
        _lastWeight[msg.sender] = weight;
        _lastClassification[msg.sender] = classification;
        _hasClassification[msg.sender] = true;

        emit ParcelClassified(
            msg.sender,
            FHE.toBytes32(weight),
            FHE.toBytes32(classification)
        );
    }

    /* ───────── View helpers (no FHE ops) ───────── */

    /** Get the classification handle for a user */
    function getClassificationHandle(address user) external view returns (bytes32) {
        return _hasClassification[user]
            ? FHE.toBytes32(_lastClassification[user])
            : bytes32(0);
    }

    /** Get the weight handle for a user */
    function getWeightHandle(address user) external view returns (bytes32) {
        return _hasClassification[user]
            ? FHE.toBytes32(_lastWeight[user])
            : bytes32(0);
    }

    /** Check if user has a classification */
    function hasClassification(address user) external view returns (bool) {
        return _hasClassification[user];
    }

    function version() external pure returns (string memory) {
        return "ParcelShield/1.0.0-FHEVM0.9";
    }

    /* ───────── FHEVM 0.9: Event-Driven Public Decryption ───────── */

    /**
     * @notice Request public decryption of user's classification
     * @dev Follows FHEVM 0.9 event-driven architecture
     * @return requestId - ID to track this decryption request
     */
    function requestClassificationReveal() external returns (uint256 requestId) {
        require(_hasClassification[msg.sender], "No classification found");

        // Get user's classification handle
        euint8 classification = _lastClassification[msg.sender];

        // Mark as publicly decryptable (FHEVM 0.9)
        FHE.makePubliclyDecryptable(classification);

        // Generate request ID
        requestId = _nextRequestId++;
        _requestOwner[requestId] = msg.sender;
        _requestHandle[requestId] = FHE.toBytes32(classification);

        // Emit event for frontend to listen
        emit ClassificationRevealRequested(
            msg.sender,
            requestId,
            FHE.toBytes32(classification)
        );

        return requestId;
    }

    /**
     * @notice Callback to verify and store decrypted classification
     * @dev Frontend calls this after decrypting via Relayer SDK
     * @param requestId - The request ID from requestClassificationReveal()
     * @param cleartexts - ABI-encoded decrypted value
     * @param decryptionProof - Proof from Zama KMS
     */
    function resolveClassificationCallback(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory decryptionProof
    ) external {
        require(_requestOwner[requestId] != address(0), "Invalid request");
        require(!_requestResolved[requestId], "Already resolved");
        require(msg.sender == _requestOwner[requestId], "Not request owner");

        // Prepare handles list for verification
        bytes32[] memory handlesList = new bytes32[](1);
        handlesList[0] = _requestHandle[requestId];

        // Verify decryption proof using FHEVM 0.9 API
        // checkSignatures will revert if signatures are invalid
        FHE.checkSignatures(handlesList, cleartexts, decryptionProof);

        // Decode the revealed classification
        uint8 revealedClassification = abi.decode(cleartexts, (uint8));
        require(revealedClassification <= 3, "Invalid classification value");

        // Store the revealed result
        _revealedClassification[requestId] = revealedClassification;
        _requestResolved[requestId] = true;

        emit ClassificationRevealed(
            _requestOwner[requestId],
            requestId,
            revealedClassification
        );
    }

    /**
     * @notice Get revealed classification for a request
     * @param requestId - The request ID
     * @return classification - 0=S, 1=M, 2=L, 3=XL (255 if not resolved)
     */
    function getRevealedClassification(uint256 requestId) external view returns (uint8) {
        if (!_requestResolved[requestId]) {
            return 255; // Not resolved yet
        }
        return _revealedClassification[requestId];
    }

    /**
     * @notice Check if a decryption request is resolved
     */
    function isRequestResolved(uint256 requestId) external view returns (bool) {
        return _requestResolved[requestId];
    }
}
