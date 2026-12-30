/**
 * Zero-dependency E2E DOM Integration Suite for Butterbean's Café: The Ultimate Choice
 * Run via: node e2e-test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const decodeEnt = s => String(s)
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&middot;/g, "·")
  .replace(/&minus;/g, "−").replace(/&times;/g, "×").replace(/&le;/g, "≤");

const VOID_TAGS = new Set(["meta","link","input","br","hr","img"]);
const toCamel = s => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function createDomEnv(rawHtml) {
  const byId = new Map();
  let activeEl = null;

  class FakeClassList {
    constructor(el) { this.el = el; }
    _arr() { return (this.el._className || "").trim().split(/\s+/).filter(Boolean); }
    _set(a) { this.el._className = [...new Set(a)].join(" "); }
    add(...c) { this._set([...this._arr(), ...c]); }
    remove(...c) { this._set(this._arr().filter(x => !c.includes(x))); }
    contains(c) { return this._arr().includes(c); }
    toggle(c, force) {
      const has = this.contains(c);
      const want = force === undefined ? !has : Boolean(force);
      if (want && !has) this.add(c);
      else if (!want && has) this.remove(c);
      return want;
    }
  }

  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.childNodes = [];
      this.parentNode = null;
      this.attributes = {};
      this.listeners = {};
      this._className = "";
      this.classList = new FakeClassList(this);
      this.style = { setProperty() {}, display: "", width: "", background: "" };
      this._value = undefined;
      this.checked = false;
      this.disabled = false;
      this.hidden = false;
      this.dataset = new Proxy({}, {
        get: (_, prop) => {
          const attr = "data-" + String(prop).replace(/[A-Z]/g, m => "-" + m.toLowerCase());
          return this.attributes[attr];
        },
        set: (_, prop, val) => {
          const attr = "data-" + String(prop).replace(/[A-Z]/g, m => "-" + m.toLowerCase());
          this.attributes[attr] = String(val);
          return true;
        }
      });
    }
    get id() { return this.attributes.id || ""; }
    set id(v) {
      if (this.attributes.id && byId.get(this.attributes.id) === this) byId.delete(this.attributes.id);
      this.attributes.id = String(v);
      if (v) byId.set(String(v), this);
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ""); }
    get offsetParent() { return this.hidden || this.style.display === "none" ? null : bodyEl; }
    get options() { return this.querySelectorAll("option"); }
    get value() {
      if (this.tagName === "SELECT") {
        const opts = this.options;
        if (this._value !== undefined && opts.some(o => o.value === this._value)) return this._value;
        const sel = opts.find(o => "selected" in o.attributes);
        return sel ? sel.value : (opts[0] ? opts[0].value : "");
      }
      return this._value !== undefined ? this._value : (this.attributes.value ?? "");
    }
    set value(v) { this._value = String(v); }
    get textContent() {
      return this.childNodes.map(n => typeof n === "string" ? n : (n ? n.textContent : "")).join("");
    }
    set textContent(v) {
      this.children = [];
      this.childNodes = [String(v ?? "")];
    }
    get innerHTML() { return this._rawHtml || this.textContent; }
    set innerHTML(html) {
      this._rawHtml = String(html ?? "");
      this.children = [];
      this.childNodes = [];
      parseInto(this._rawHtml, this);
    }
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      this.childNodes.push(child);
      if (child.id) byId.set(child.id, child);
      return child;
    }
    removeChild(child) {
      this.children = this.children.filter(c => c !== child);
      this.childNodes = this.childNodes.filter(c => c !== child);
      child.parentNode = null;
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
    setAttribute(k, v) {
      if (k === "id") this.id = v;
      else if (k === "class") this._className = String(v);
      else if (k === "checked") this.checked = true;
      else if (k === "disabled") this.disabled = true;
      else if (k === "hidden") this.hidden = true;
      else this.attributes[k] = String(v);
    }
    getAttribute(k) { return k === "class" ? this._className : this.attributes[k] ?? null; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    dispatchEvent(evt) {
      evt.target ||= this;
      evt.preventDefault ||= () => {};
      let cur = this;
      while (cur) {
        evt.currentTarget = cur;
        (cur.listeners[evt.type] || []).forEach(fn => fn.call(cur, evt));
        cur = cur.parentNode;
      }
    }
    click() {
      if (this.tagName === "INPUT" && this.attributes.type === "checkbox") {
        this.checked = !this.checked;
        this.dispatchEvent({ type: "change" });
      }
      this.dispatchEvent({ type: "click" });
    }
    focus() { activeEl = this; }
    select() {}
    scrollIntoView() {}
    matches(sel) { return matchSimpleSelector(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchAnySelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const ch of node.children) {
          if (matchAnySelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  function matchSingle(el, tok) {
    if (!tok) return true;
    const tagM = tok.match(/^([a-zA-Z0-9_-]+)/);
    if (tagM && el.tagName !== tagM[1].toUpperCase()) return false;
    const idM = tok.match(/#([a-zA-Z0-9_-]+)/);
    if (idM && el.id !== idM[1]) return false;
    for (const cm of tok.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
      if (!el.classList.contains(cm[1])) return false;
    }
    for (const am of tok.matchAll(/\[([^\]=]+)(?:=["']?([^\]"']*)["']?)?\]/g)) {
      const key = am[1].trim(), val = am[2];
      if (val === undefined) {
        if (!(key in el.attributes) && !(key === "disabled" && el.disabled)) return false;
      } else if (el.attributes[key] !== val) return false;
    }
    return true;
  }

  function matchSimpleSelector(el, sel) {
    const parts = sel.trim().split(/\s+/).filter(p => p !== ">");
    if (!matchSingle(el, parts[parts.length - 1])) return false;
    let cur = el.parentNode;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (cur && !matchSingle(cur, parts[i])) cur = cur.parentNode;
      if (!cur) return false;
      cur = cur.parentNode;
    }
    return true;
  }

  function matchAnySelector(el, sel) {
    return sel.split(",").some(s => matchSimpleSelector(el, s.trim()));
  }

  function parseInto(html, root) {
    const stack = [root];
    const tagRe = /<!--[\s\S]*?-->|<(\/)?([a-zA-Z0-9_-]+)([^>]*)>|([^<]+)/g;
    let m;
    while ((m = tagRe.exec(html)) !== null) {
      if (m[4]) {
        stack[stack.length - 1].childNodes.push(decodeEnt(m[4]));
        continue;
      }
      if (!m[2]) continue;
      const isClose = Boolean(m[1]), tag = m[2].toLowerCase(), attrStr = m[3] || "";
      if (isClose) {
        for (let s = stack.length - 1; s > 0; s--) {
          if (stack[s].tagName === tag.toUpperCase()) {
            stack.length = s;
            break;
          }
        }
        continue;
      }
      const el = new FakeEl(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1].toLowerCase();
        const v = decodeEnt(am[2] ?? am[3] ?? am[4] ?? "");
        el.setAttribute(k, v);
      }
      stack[stack.length - 1].appendChild(el);
      if (!VOID_TAGS.has(tag) && !attrStr.trim().endsWith("/")) stack.push(el);
    }
  }

  const docEl = new FakeEl("html");
  parseInto(rawHtml, docEl);
  const bodyEl = docEl.querySelector("body") || docEl;

  const docListeners = {};
  const document = {
    body: bodyEl,
    documentElement: docEl,
    get activeElement() { return activeEl; },
    getElementById: id => byId.get(id) || null,
    querySelector: sel => docEl.querySelector(sel),
    querySelectorAll: sel => docEl.querySelectorAll(sel),
    createElement: tag => new FakeEl(tag),
    execCommand: () => true,
    addEventListener: (t, fn) => { (docListeners[t] ||= []).push(fn); },
    dispatchEvent: evt => { (docListeners[evt.type] || []).forEach(fn => fn(evt)); }
  };

  return { document, byId };
}

// Boot real index.html + data.js + engine.js + app.js inside sandbox
const rootDir = __dirname;
const htmlSrc = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
const { document } = createDomEnv(htmlSrc);

const consoleErrors = [];
const lsStore = new Map();
const sandbox = {
  document,
  console: {
    log: () => {}, group: () => {}, groupEnd: () => {}, table: () => {},
    warn: msg => consoleErrors.push(String(msg)),
    error: (...args) => consoleErrors.push(args.join(" "))
  },
  Math, Date, String, Number, Array, Set, Map, JSON, Proxy, URL, Error,
  encodeURIComponent, decodeURIComponent,
  btoa: s => Buffer.from(s, "binary").toString("base64"),
  atob: s => Buffer.from(s, "base64").toString("binary"),
  setTimeout, clearTimeout,
  requestAnimationFrame: () => 1,
  cancelAnimationFrame: () => {},
  performance: { now: () => Date.now() },
  location: { protocol: "http:", href: "http://localhost/", hash: "" },
  history: { replaceState: (_s, _t, url) => { sandbox.location.hash = url; } },
  navigator: { clipboard: { writeText: async () => {} } },
  localStorage: {
    getItem: k => lsStore.has(k) ? lsStore.get(k) : null,
    setItem: (k, v) => lsStore.set(k, String(v)),
    removeItem: k => lsStore.delete(k)
  },
  isSecureContext: true,
  print: () => {},
  addEventListener: () => {}
};
sandbox.window = sandbox;
sandbox.global = sandbox;

// Pre-seed legacy v5 board to verify Schema v2 migration!
lsStore.set("butterbean_ultimate_choice_v5", JSON.stringify([
  { character: "Butterbean", score: 11890, lv: 1, rulesetId: "standard" }
]));

["data.js", "engine.js", "app.js"].forEach(f => {
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, f), "utf8"), sandbox);
});

// Assertions
const tests = [];
const assert = (name, cond, detail = "") => tests.push({ name, ok: Boolean(cond), detail });

assert("Zero startup console errors", consoleErrors.length === 0, consoleErrors.join(" | "));
assert("Migrated legacy v5 board to v2 schema", JSON.parse(lsStore.get("butterbean_ultimate_choice_v7_schema")).version === 2);

const coreSummary = sandbox.runCafeTests();
assert(`In-browser self-test passed (${coreSummary.passed}/${coreSummary.total})`, coreSummary.failed === 0);

// Click Lv. 1 Sweet Breeze
document.querySelector('.lv-btn[data-lv="1"]').click();
assert("Clicking Lv.1 updates #final-score to 11,890 pts", document.getElementById("final-score").textContent === "11,890 pts", document.getElementById("final-score").textContent);

// Click Lv. 10 & test Kirby Paced + Undo/Redo
document.querySelector('.lv-btn[data-lv="10"]').click();
assert("Lv.10 renders 15 rounds", document.querySelectorAll("#round-tbody tr").length === 15);
document.getElementById("btn-kirby-paced").click();
const pacedThird = document.querySelectorAll("#round-tbody tr")[2].textContent;
document.getElementById("btn-hist-undo").click();
const ascThird = document.querySelectorAll("#round-tbody tr")[2].textContent;
assert("Kirby Paced + Undo restores order", pacedThird !== ascThird, `${pacedThird} vs ${ascThird}`);
document.getElementById("btn-hist-redo").click();
assert("Redo re-applies Kirby Paced", document.querySelectorAll("#round-tbody tr")[2].textContent === pacedThird);

// Test Save Run -> Tab 4 Leaderboard & Clear Rate
document.getElementById("btn-save-score").click();
document.querySelector('.tab-btn[data-tab="board"]').click();
assert("Board stats reflect saved + migrated runs (2)", document.getElementById("board-stats").textContent.includes("Runs: 2"));

// Test Command Palette search
document.getElementById("btn-cmd-open").click();
const cmdInp = document.getElementById("cmd-input");
cmdInp.value = "Shadow";
cmdInp.dispatchEvent({ type: "input" });
assert("Command Palette filters Shadow Bean", document.getElementById("cmd-list").textContent.includes("Shadow Bean"));
document.getElementById("cmd-close").click();

// Test Live Simulator Banked Score, Rest Area No-Snack stake & KO parity
document.querySelector('.tab-btn[data-tab="calc"]').click();
document.querySelector('.lv-btn[data-lv="10"]').click();
document.getElementById("btn-open-live").click();
assert("Live Staging opens before Round 1", document.getElementById("live-stage-tag").textContent.includes("KITCHEN STAGING"));
document.getElementById("live-ready-start").click();
assert("Live Fight starts at Banked: 0 pts", document.getElementById("live-run-stats").textContent.includes("Banked: 0 pts"), document.getElementById("live-run-stats").textContent);
document.getElementById("live-split").click();
assert("Rest Area shows Banked 10,440 pts & No-Snack stake", document.getElementById("live-rest-time").textContent.includes("10,440 pts") && document.getElementById("live-rest-time").textContent.includes("No-Snack at stake"), document.getElementById("live-rest-time").textContent);
assert("Rest Area shows upcoming matchup card", document.getElementById("live-next-preview").textContent.includes("Upcoming Matchup"));
document.querySelector('[data-live-food="b"]').click();
assert("Spending snack updates Rest Area to No-Snack spent", document.getElementById("live-rest-time").textContent.includes("No-Snack spent"));
document.getElementById("live-next-round").click();
document.getElementById("live-ko").click();
assert("Live KO Final Score matches Banked Score (10,440 pts)", document.getElementById("final-score").textContent === "10,440 pts", document.getElementById("final-score").textContent);
document.getElementById("live-done-close").click();
document.getElementById("btn-reset-run").click();

// Test zero console errors across all interactions
assert("Zero runtime console errors after E2E flow", consoleErrors.length === 0, consoleErrors.join(" | "));
let failed = 0;
console.log("🧪 E2E DOM Integration Results:\n");
tests.forEach(t => {
  if (t.ok) console.log(`  \x1b[32m✔\x1b[0m ${t.name}`);
  else { failed++; console.log(`  \x1b[31m✖\x1b[0m ${t.name} (${t.detail})`); }
});

if (failed > 0) {
  console.log(`\n❌ ${failed} E2E test(s) failed.`);
  process.exit(1);
}
console.log(`\n✨ ALL ${tests.length} E2E TESTS PASSED!`);
process.exit(0);
