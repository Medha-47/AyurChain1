const { ethers } = require("hardhat");
const assert = require("assert");
const id = ethers.id;
const fails = (p, msg) => assert.rejects(p, (e) => e.message.includes(msg));

describe("AyurChainRegistry", () => {
  let c, admin, farmer, proc, lab;
  beforeEach(async () => {
    [admin, farmer, proc, lab] = await ethers.getSigners();
    c = await (await ethers.getContractFactory("AyurChainRegistry")).deploy();
    for (const [r, a] of [["FARMER", farmer], ["PROCESSOR", proc], ["LAB", lab]]) await c.grantRole(id(r), a.address);
    await c.connect(farmer).createBatch(id("b"), "Tulsi", 1000, id("data"));
  });
  const pass = () => c.connect(lab).labResult(id("b"), true, id("pdf"));
  const lot = (name, g, n, packs = []) => c.connect(proc).createLot(id(name), id("b"), g, n, packs);

  it("blocks 25 x 50 g from a 1000 g harvest", async () => {
    await pass();
    await fails(lot("l", 50, 25), "Exceeds harvest");
    await lot("l", 50, 20);
    assert.equal((await c.getBatch(id("b"))).remaining, 0n);
  });
  it("only a lab can record results", () => fails(c.connect(farmer).labResult(id("b"), true, id("pdf")), "AccessControl"));
  it("recalls on failure and blocks new lots", async () => {
    await pass();
    await lot("l1", 10, 5);
    await c.connect(lab).labResult(id("b"), false, id("pdf2"));
    assert.equal((await c.getBatch(id("b"))).recalled, true);
    await fails(lot("l2", 10, 5), "Batch recalled");
    await fails(pass(), "Batch recalled");
  });
  it("limits pack IDs to packCount and rejects duplicates", async () => {
    await pass();
    await fails(lot("l", 10, 1, [id("p1"), id("p2")]), "Too many pack IDs");
    await fails(lot("l", 10, 2, [id("p1"), id("p1")]), "Duplicate pack ID");
  });
  it("relays a signed call as the signer, once", async () => {
    const data = c.interface.encodeFunctionData("labResult", [id("b"), true, id("pdf")]);
    const sig = await lab.signTypedData(
      { name: "AyurChain", version: "2", chainId: (await ethers.provider.getNetwork()).chainId, verifyingContract: await c.getAddress() },
      { Call: [{ name: "signer", type: "address" }, { name: "data", type: "bytes" }, { name: "nonce", type: "uint256" }] },
      { signer: lab.address, data, nonce: 0 });
    await c.connect(admin).relay(lab.address, data, sig);
    assert.equal((await c.getBatch(id("b"))).lab, lab.address);
    await fails(c.relay(lab.address, data, sig), "bad signature");
  });
});
