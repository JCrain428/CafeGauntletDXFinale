/**
 * Headless CLI Test Suite for Butterbean's Café: The Ultimate Choice
 * Run via: node test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const sandbox = { console, Math, Date, String, Number, Array, Set, Map, JSON };
sandbox.window = sandbox;
sandbox.global = sandbox;

const loadScript = relPath => {
  const code = fs.readFileSync(path.join(__dirname, relPath), "utf8");
  vm.runInNewContext(code, sandbox);
};

console.log("⏳ Loading data.js and engine.js into headless context...");
loadScript("data.js");
loadScript("engine.js");

console.log("🧪 Executing CafeEngine.runCoreSelfTests()...\n");
const results = sandbox.CafeEngine.runCoreSelfTests();

let passed = 0;
let failed = 0;

results.forEach(r => {
  if (r.status === "PASS") {
    passed++;
    console.log(`  \x1b[32m✔\x1b[0m ${r.test}`);
  } else {
    failed++;
    console.log(`  \x1b[31m✖\x1b[0m ${r.test} (\x1b[33m${r.detail}\x1b[0m)`);
  }
});

console.log(`\n==================================================`);
if (failed === 0) {
  console.log(`\x1b[32m✨ ALL ${passed} TESTS PASSED CLEANLY! (100% S+ CERTIFIED)\x1b[0m`);
  process.exit(0);
} else {
  console.log(`\x1b[31m❌ ${failed} TEST(S) FAILED out of ${results.length}\x1b[0m`);
  process.exit(1);
}