// Run from the repo root: npm run test:jest
// Jest needs ESM mode: node --experimental-vm-modules node_modules/jest/bin/jest.js
export default {
  rootDir: "../..",
  testMatch: ["<rootDir>/examples/jest/**/*.test.mjs"],
  setupFilesAfterEnv: ["mcp-tool-test/jest"],
  transform: {},
};
