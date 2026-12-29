// Mints against the deployed Fuji bytecode on a local fork: no key, no faucet,
// nothing is broadcast. Opt in with FUJI_FORK=true (needs network access).
const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const ADDRESS = "0x75123e5fF2efB0ECa8b8DaBE532c0f4844BBa439";
const CODE_HASH = "0xecbbdafac2ab2e3ee62cded34abc10b7a4e86b18c3c42833e2f5d17837dd4bf9";
const RPC = process.env.FUJI_RPC_URL || "https://api.avax-test.network/ext/bc/C/rpc";
// The subset of the ABI that the app calls.
const ABI = [
  "function mintPrice() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  "function tokenURI(uint256) view returns (string)",
  "function mintNFT(address,string,string) payable returns (uint256)",
  "function mintCollaborativeNFT(address,address,string,string,string) payable returns (uint256)",
];

(process.env.FUJI_FORK === "true" ? describe : describe.skip)("Deployed Fuji contract (fork)", function () {
  let nft, host, guest, outsider, price;

  before(async function () {
    await network.provider.request({ method: "hardhat_reset", params: [{ forking: { jsonRpcUrl: RPC } }] });
    [host, guest, outsider] = await ethers.getSigners();
    for (const signer of [host, guest, outsider]) {
      await network.provider.send("hardhat_setBalance", [signer.address, "0x8ac7230489e80000"]); // 10 AVAX
    }
    nft = new ethers.Contract(ADDRESS, ABI, host);
    price = await nft.mintPrice();
  });

  after(async function () {
    await network.provider.request({ method: "hardhat_reset", params: [] });
  });

  it("is the verified bytecode", async function () {
    expect(ethers.keccak256(await ethers.provider.getCode(ADDRESS))).to.equal(CODE_HASH);
  });

  it("mints a solo NFT with the next token ID", async function () {
    const id = (await nft.totalSupply()) + 1n;
    await (await nft.mintNFT(host.address, "solo", "ipfs://solo", { value: price })).wait();
    expect(await nft.ownerOf(id)).to.equal(host.address);
    expect(await nft.tokenURI(id)).to.equal("ipfs://solo");
  });

  it("mints a collaborative NFT to the host", async function () {
    const id = (await nft.totalSupply()) + 1n;
    await (await nft.mintCollaborativeNFT(host.address, guest.address, "a", "b", "ipfs://duo", { value: price })).wait();
    expect(await nft.ownerOf(id)).to.equal(host.address);
    expect(await nft.tokenURI(id)).to.equal("ipfs://duo");
  });

  it("rejects a mint without payment", async function () {
    await expect(nft.mintNFT.staticCall(host.address, "solo", "ipfs://solo")).to.be.reverted;
  });

  it("rejects a collaborative mint from a non-participant", async function () {
    await expect(
      nft.connect(outsider).mintCollaborativeNFT.staticCall(host.address, guest.address, "a", "b", "ipfs://duo", { value: price })
    ).to.be.reverted;
  });
});
