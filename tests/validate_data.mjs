import { readFileSync } from "node:fs";
import vm from "node:vm";

const appSource = readFileSync("app.js", "utf8");
const dataContext = vm.createContext({});
const { products, farmers } = vm.runInContext(
  `${appSource}\n;({ products, farmers });`,
  dataContext,
  { filename: "app.js" }
);

if (!Array.isArray(products) || products.length === 0) {
  throw new Error("Expected non-empty products array in app.js.");
}
if (!Array.isArray(farmers) || farmers.length === 0) {
  throw new Error("Expected non-empty farmers array in app.js.");
}

// 1. Unique non-empty product and farmer IDs
const ids = [...products, ...farmers].map((record) => record && record.id);
if (ids.some((id) => typeof id !== "string" || id.trim() === "")) {
  throw new Error("All product/farmer records must have non-empty string IDs.");
}
if (new Set(ids).size !== ids.length) {
  throw new Error("Product/farmer IDs must be unique in the demo data.");
}

// 2. Unique non-empty farmer names across all farmers records
const farmerNames = farmers.map((f) => (typeof f.name === "string" ? f.name.trim() : ""));
if (farmerNames.some((name) => name === "")) {
  throw new Error("All farmer records must have a non-empty name.");
}
const normalizedFarmerNames = farmerNames.map((name) => name.toLowerCase());
if (new Set(normalizedFarmerNames).size !== normalizedFarmerNames.length) {
  throw new Error("Farmer names must be unique across all farmers records.");
}

const farmerNameSet = new Set(farmerNames);
for (const product of products) {
  if (!farmerNameSet.has(product.farmer)) {
    throw new Error(`Product ${product.id} references unknown farmer "${product.farmer}".`);
  }
}

// 3. Validate farmerdashboard.html Chart.js pinning, SRI, and Weekly Profit consistency
const dashboardHtml = readFileSync("farmerdashboard.html", "utf8");

const chartScriptMatch = dashboardHtml.match(/<script\b[^>]*chart\.js[^>]*>\s*<\/script>/i);
if (!chartScriptMatch) {
  throw new Error("farmerdashboard.html must include a Chart.js <script> tag.");
}
const chartScriptTag = chartScriptMatch[0];
const srcMatch = chartScriptTag.match(/\bsrc="([^"]+)"/i);
const integrityMatch = chartScriptTag.match(/\bintegrity="([^"]+)"/i);
const crossoriginMatch = chartScriptTag.match(/\bcrossorigin="([^"]+)"/i);

if (
  !srcMatch ||
  !/^https:\/\/cdn\.jsdelivr\.net\/npm\/chart\.js@\d+\.\d+\.\d+\/dist\/chart\.umd\.min\.js$/.test(srcMatch[1])
) {
  throw new Error(
    `Chart.js <script> src must be pinned to a specific jsDelivr version: got ${srcMatch ? srcMatch[1] : "(missing)"}`
  );
}
if (!integrityMatch || !/^sha384-[A-Za-z0-9+/]{64}$/.test(integrityMatch[1])) {
  throw new Error(
    `Chart.js <script> must include a valid sha384 SRI integrity attribute: got ${integrityMatch ? integrityMatch[1] : "(missing)"}`
  );
}
if (!crossoriginMatch || crossoriginMatch[1] !== "anonymous") {
  throw new Error(
    `Chart.js <script> must set crossorigin="anonymous": got ${crossoriginMatch ? crossoriginMatch[1] : "(missing)"}`
  );
}

const inlineScriptMatches = [...dashboardHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (inlineScriptMatches.length === 0) {
  throw new Error("farmerdashboard.html must contain an inline script.");
}
const dashboardScript = inlineScriptMatches[inlineScriptMatches.length - 1][1];

const weeklyProfitMarkupMatch = dashboardHtml.match(/<p\b[^>]*\bid="weekly-profit"[^>]*>([^<]+)<\/p>/i);
if (!weeklyProfitMarkupMatch) {
  throw new Error('farmerdashboard.html must include <p id="weekly-profit"> for Weekly Profit.');
}
const staticWeeklyProfitText = weeklyProfitMarkupMatch[1].trim();

const weeklyProfitEl = { textContent: "₹0" };
const domListeners = [];
const dashboardContext = vm.createContext({
  document: {
    getElementById(id) {
      return id === "weekly-profit" ? weeklyProfitEl : null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener(type, fn) {
      if (type === "DOMContentLoaded") domListeners.push(fn);
    },
  },
  window: { addEventListener() {} },
  localStorage: {
    getItem() {
      return null;
    },
    setItem() {},
  },
  alert() {},
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
});

const dailyProfitValues = vm.runInContext(
  `${dashboardScript}\n;DAILY_PROFIT_VALUES;`,
  dashboardContext,
  { filename: "farmerdashboard.html" }
);

if (!Array.isArray(dailyProfitValues) || dailyProfitValues.length !== 7) {
  throw new Error("farmerdashboard.html must define a 7-day DAILY_PROFIT_VALUES array.");
}
if (dailyProfitValues.some((v) => typeof v !== "number" || !Number.isFinite(v))) {
  throw new Error("All entries in DAILY_PROFIT_VALUES must be finite numbers.");
}

for (const listener of domListeners) {
  listener();
}

const expectedSum = dailyProfitValues.reduce((sum, val) => sum + val, 0);
const expectedFormatted = `₹${expectedSum.toLocaleString("en-IN")}`;

if (staticWeeklyProfitText !== expectedFormatted) {
  throw new Error(
    `farmerdashboard.html static Weekly Profit (${staticWeeklyProfitText}) does not match 7-day sales sum (${expectedFormatted}).`
  );
}
if (weeklyProfitEl.textContent !== expectedFormatted) {
  throw new Error(
    `farmerdashboard.html dynamic Weekly Profit (${weeklyProfitEl.textContent}) does not match 7-day sales sum (${expectedFormatted}).`
  );
}

console.log(
  "Data & dashboard validation passed:",
  ids.length,
  "unique IDs,",
  farmers.length,
  "unique farmer names, weekly profit",
  expectedFormatted,
  "and pinned Chart.js SRI"
);
