import { defineConfig } from "hardhat/config";

const templates = ["ADIVoting", "ADIToken", "ADINFT", "ADIFaucet", "ADIPaymaster"];
export default defineConfig({
  solidity: { version: "0.8.24", npmFilesToBuild: templates.map((t) => `@adi-devtools/contracts/src/${t}.sol`) },
});
