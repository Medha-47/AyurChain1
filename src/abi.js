export const ABI = [
  "function grantRole(bytes32 role, address account)",
  "function hasRole(bytes32 role, address account) view returns (bool)",
  "function nonces(address) view returns (uint256)",
  "function relay(address signer, bytes data, bytes sig)",
  "function createBatch(bytes32 id, string herb, uint256 grams, bytes32 dataHash)",
  "function labResult(bytes32 id, bool passed, bytes32 reportHash)",
  "function createLot(bytes32 lotId, bytes32 batchId, uint256 gramsPerPack, uint256 packCount, bytes32[] packs)",
  "function packLot(bytes32) view returns (bytes32)",
  "function getBatch(bytes32) view returns (tuple(string herb,uint256 grams,uint256 remaining,address farmer,address lab,bytes32 dataHash,bytes32 reportHash,uint64 harvestedAt,uint64 testedAt,bool passed,bool recalled))",
  "function getLot(bytes32) view returns (tuple(bytes32 batchId,uint256 gramsPerPack,uint256 packCount,uint64 createdAt))",
  "error Error(string)",
];
