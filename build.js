/**
 * Zero-dependency single-file bundler with automated test gate
 * Run via: node build.js
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = __dirname;
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const safeStyle = css => css.replace(/<\/style/gi, "<\\/style");
const safeScript = js => js.replace(/<\/script/gi, "<\\/script");

// 1. Pre-build gate: abort bundle if any test fails
for (const testFile of ["test.js", "e2e-test.js"]) {
  if (fs.existsSync(path.join(root, testFile))) {
    console.log(`▶ Running pre-build gate (${testFile})...`);
    execFileSync(process.execPath, [path.join(root, testFile)], { stdio: "inherit" });
  } else {
    console.warn(`⚠ ${testFile} not found — skipping.`);
  }
}
// 2. Auto-generate PWA icons if missing
if (fs.existsSync(path.join(root, "generate-icons.js")) && !fs.existsSync(path.join(root, "icons", "icon-192.png"))) {
  console.log("▶ Icons missing — running generate-icons.js...");
  execFileSync(process.execPath, [path.join(root, "generate-icons.js")], { stdio: "inherit" });
}

// 3. Load sources
let html = read("index.html");
const css = safeStyle(read("styles.css"));
const dataJs = safeScript(read("data.js"));
const engineJs = safeScript(read("engine.js"));
const appJs = safeScript(read("app.js"));

// 4. Inline styles.css
const cssLinkRe = /<link\s+rel=["']stylesheet["']\s+href=["']styles\.css["']\s*\/?>/i;
if (!cssLinkRe.test(html)) throw new Error("Could not find styles.css <link> in index.html");
html = html.replace(cssLinkRe, () => `<style>\n${css}\n</style>`);

// 5. Remove external manifest / apple-touch-icon links for standalone file:// safety
html = html.replace(/\s*<link\s+rel=["']manifest["']\s+href=["']manifest\.webmanifest["']\s*\/?>/gi, "");
html = html.replace(/\s*<link\s+rel=["']apple-touch-icon["']\s+href=["']icons\/icon-192\.png["']\s*\/?>/gi, "");

// 6. Strip deferred script tags from <head> & verify all 3 were matched
let removedScripts = 0;
html = html.replace(/\s*<script\s+defer\s+src=["'](?:data|engine|app)\.js["']\s*><\/script>/gi, () => {
  removedScripts++;
  return "";
});
if (removedScripts !== 3) {
  throw new Error(`Expected 3 deferred script tags (data.js, engine.js, app.js), found ${removedScripts}`);
}

// 7. Inject inlined scripts cleanly right before </body> (preserves execution order after DOM parses)
if (!/<\/body>/i.test(html)) throw new Error("Could not find </body> in index.html");
const bundleBlock = [
  "  <script>window.__CAFE_SINGLE_FILE__ = true;</script>",
  `  <script>\n${dataJs}\n  </script>`,
  `  <script>\n${engineJs}\n  </script>`,
  `  <script>\n${appJs}\n  </script>`,
  "</body>"
].join("\n");
html = html.replace(/<\/body>/i, () => bundleBlock);

// 8. Write portable output
const distDir = path.join(root, "dist");
fs.mkdirSync(distDir, { recursive: true });
const outPath = path.join(distDir, "CafeGauntlet.html");
fs.writeFileSync(outPath, html, "utf8");

const kb = (Buffer.byteLength(html, "utf8") / 1024).toFixed(1);
console.log(`\n✅ Built dist/CafeGauntlet.html (${kb} KB) — single-file portable build ready!`);