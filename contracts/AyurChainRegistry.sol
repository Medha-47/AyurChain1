// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

contract AyurChainRegistry is AccessControl, EIP712 {
    bytes32 public constant FARMER = keccak256("FARMER");
    bytes32 public constant PROCESSOR = keccak256("PROCESSOR");
    bytes32 public constant LAB = keccak256("LAB");
    bytes32 private constant CALL = keccak256("Call(address signer,bytes data,uint256 nonce)");

    struct Batch {
        string herb; uint256 grams; uint256 remaining; address farmer; address lab;
        bytes32 dataHash; bytes32 reportHash; uint64 harvestedAt; uint64 testedAt;
        bool passed; bool recalled;
    }
    struct Lot { bytes32 batchId; uint256 gramsPerPack; uint256 packCount; uint64 createdAt; }

    mapping(bytes32 => Batch) private batches;
    mapping(bytes32 => Lot) private lots;
    mapping(bytes32 => bytes32) public packLot; // sha256(packId) => lotId
    mapping(address => uint256) public nonces;

    event Harvested(bytes32 indexed batchId, address farmer, uint256 grams);
    event LabResult(bytes32 indexed batchId, bool passed, bytes32 reportHash);
    event LotCreated(bytes32 indexed lotId, bytes32 indexed batchId, uint256 gramsUsed);

    constructor() EIP712("AyurChain", "2") { _grantRole(DEFAULT_ADMIN_ROLE, msg.sender); }

    /// Gas-free for users: they sign, the relayer pays. The call runs as the signer.
    function relay(address signer, bytes calldata data, bytes calldata sig) external {
        bytes32 h = keccak256(abi.encode(CALL, signer, keccak256(data), nonces[signer]++));
        require(ECDSA.recover(_hashTypedDataV4(h), sig) == signer, "bad signature");
        (bool ok, bytes memory ret) = address(this).call(abi.encodePacked(data, signer));
        if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
    }

    function _msgSender() internal view override returns (address s) {
        if (msg.sender != address(this)) return msg.sender;
        assembly { s := shr(96, calldataload(sub(calldatasize(), 20))) }
    }

    function createBatch(bytes32 id, string calldata herb, uint256 grams, bytes32 dataHash) external onlyRole(FARMER) {
        require(batches[id].grams == 0, "Batch exists");
        require(grams > 0, "No weight");
        Batch storage b = batches[id];
        b.herb = herb; b.grams = grams; b.remaining = grams; b.farmer = _msgSender();
        b.dataHash = dataHash; b.harvestedAt = uint64(block.timestamp);
        emit Harvested(id, b.farmer, grams);
    }

    /// A later failing result can recall a batch that passed earlier. Recall is permanent.
    function labResult(bytes32 id, bool passed, bytes32 reportHash) external onlyRole(LAB) {
        Batch storage b = batches[id];
        require(b.grams != 0, "Unknown batch");
        require(!b.recalled, "Batch recalled");
        require(reportHash != bytes32(0), "Report required");
        b.lab = _msgSender(); b.reportHash = reportHash; b.testedAt = uint64(block.timestamp);
        b.passed = passed; b.recalled = !passed;
        emit LabResult(id, passed, reportHash);
    }

    function createLot(bytes32 lotId, bytes32 batchId, uint256 gramsPerPack, uint256 packCount, bytes32[] calldata packs)
        external onlyRole(PROCESSOR)
    {
        Batch storage b = batches[batchId];
        require(!b.recalled, "Batch recalled");
        require(b.passed, "Not lab approved");
        require(lots[lotId].packCount == 0, "Lot exists");
        require(gramsPerPack > 0 && packCount > 0, "Empty lot");
        require(packs.length <= packCount, "Too many pack IDs");
        uint256 used = gramsPerPack * packCount;
        require(used <= b.remaining, "Exceeds harvest");
        b.remaining -= used;
        lots[lotId] = Lot(batchId, gramsPerPack, packCount, uint64(block.timestamp));
        for (uint256 i; i < packs.length; i++) {
            require(packLot[packs[i]] == bytes32(0), "Duplicate pack ID");
            packLot[packs[i]] = lotId;
        }
        emit LotCreated(lotId, batchId, used);
    }

    function getBatch(bytes32 id) external view returns (Batch memory) { return batches[id]; }
    function getLot(bytes32 id) external view returns (Lot memory) { return lots[id]; }
}
