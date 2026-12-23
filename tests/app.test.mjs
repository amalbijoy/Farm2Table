import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const htmlFiles = readdirSync(".").filter((f) => f.endsWith(".html")).sort();
const appSource = readFileSync("app.js", "utf8");

function createStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

class FakeElement {
  constructor(tagName, id = "") {
    this.tagName = tagName.toUpperCase();
    this.id = id;
    this.className = "";
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.hidden = false;
    this.src = "";
    this.alt = "";
    this.type = "";
    this._textContent = "";
    this.parentElement = null;
    this.value = undefined;
  }

  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this._textContent + this.children.map((c) => c.textContent).join("");
  }

  set textContent(val) {
    this.children = [];
    this._textContent = val === null || val === undefined ? "" : String(val);
  }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  setAttribute(name, value) {
    const str = String(value);
    this.attributes.set(name, str);
    if (name === "id") this.id = str;
    if (name === "class") this.className = str;
    if (name === "value") this.value = str;
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  dispatch(type, event = {}) {
    for (const fn of this.listeners.get(type) || []) {
      fn({ button: 0, preventDefault() {}, ...event });
    }
  }

  querySelectorAll(selector) {
    const results = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matchesSimpleSelector(child, selector)) results.push(child);
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  getContext() {
    return {};
  }
}

function matchesSimpleSelector(el, selector) {
  if (selector.startsWith("#")) return el.id === selector.slice(1);
  if (selector.startsWith(".")) return el.className.split(/\s+/).includes(selector.slice(1));
  return el.tagName === selector.toUpperCase();
}

function createDom(elementsById = {}, { queryMap = {} } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const byId = new Map(Object.entries(elementsById));

  const document = {
    createElement(tag) {
      return new FakeElement(tag);
    },
    getElementById(id) {
      if (byId.has(id)) return byId.get(id);
      for (const el of byId.values()) {
        const found = el.querySelector(`#${id}`);
        if (found) return found;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (queryMap[selector]) return queryMap[selector];
      const matches = [];
      for (const el of byId.values()) {
        if (matchesSimpleSelector(el, selector)) matches.push(el);
        matches.push(...el.querySelectorAll(selector));
      }
      return [...new Set(matches)];
    },
    querySelector(selector) {
      return document.querySelectorAll(selector)[0] || null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatch(type) {
      for (const fn of docListeners.get(type) || []) fn();
    },
  };

  const windowObj = {
    location: { href: "" },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatch(type) {
      for (const fn of winListeners.get(type) || []) fn();
    },
  };

  return { document, window: windowObj, byId };
}

function loadAppContext({ storageInitial = {}, elements = {}, queryMap = {}, extraGlobals = {} } = {}) {
  const alerts = [];
  const localStorage = createStorage(storageInitial);
  const { document, window: win } = createDom(elements, { queryMap });
  const context = vm.createContext({
    console,
    localStorage,
    document,
    window: win,
    alert: (msg) => alerts.push(String(msg)),
    crypto: { randomUUID: () => "uuid-fixed-1234" },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    ...extraGlobals,
  });
  vm.runInContext(appSource, context, { filename: "app.js" });
  return { context, localStorage, document, window: win, alerts };
}

function extractInlineScript(htmlPath, scriptIndex = -1) {
  const html = readFileSync(htmlPath, "utf8");
  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(matches.length > 0, `${htmlPath} should have an inline script`);
  const idx = scriptIndex < 0 ? matches.length + scriptIndex : scriptIndex;
  return matches[idx][1];
}

test("all HTML pages reference existing assets and meet baseline accessibility/markup checks", () => {
  const diskImages = new Set(readdirSync("images"));

  for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");

    assert.match(html, /<meta\s+name="viewport"/i, `${file} missing viewport meta tag`);
    assert.match(html, /<title>[^<]+<\/title>/i, `${file} missing non-empty title`);

    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${file} has duplicate IDs`);

    for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
      assert.match(match[0], /\balt="[^"]*"/i, `${file} has <img> without alt: ${match[0]}`);
    }

    for (const anchor of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
      assert.doesNotMatch(
        anchor[1],
        /<button\b/i,
        `${file} nests <button> inside <a>`
      );
    }

    for (const btn of html.matchAll(/<button\b([^>]*)>/gi)) {
      assert.match(btn[1], /\btype="(?:button|submit|reset)"/i, `${file} has <button> without explicit type: ${btn[0]}`);
    }

    assert.doesNotMatch(html, /\bonclick=/i, `${file} should avoid inline onclick handlers`);

    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const target = match[1];
      if (/^(https?:|#|mailto:|data:)/i.test(target)) continue;
      assert.ok(existsSync(target), `${file} references missing file: ${target}`);
      if (target.startsWith("images/")) {
        const imageName = target.slice("images/".length);
        assert.ok(diskImages.has(imageName), `${file} image case mismatch or missing: ${target}`);
      }
    }
  }

  for (const match of appSource.matchAll(/images\/[A-Za-z0-9_.-]+/g)) {
    const imageName = match[0].slice("images/".length);
    assert.ok(diskImages.has(imageName), `app.js references missing image: ${match[0]}`);
  }
});

test("corrupt localStorage JSON and invalid cart items do not crash app.js", () => {
  const countEl = new FakeElement("span", "cart-count");
  const cartItems = new FakeElement("div", "cart-items");
  const cartTotal = new FakeElement("span", "cart-total");
  const orderList = new FakeElement("div", "order-list");

  const { context, localStorage } = loadAppContext({
    storageInitial: { cart: "{bad-json", orders: "null" },
    elements: { "cart-count": countEl, "cart-items": cartItems, "cart-total": cartTotal, "order-list": orderList },
  });

  assert.equal(vm.runInContext("getCart().length", context), 0);
  assert.equal(vm.runInContext("getOrders().length", context), 0);

  vm.runInContext("updateCartCount(); renderCart(); renderOrders();", context);
  assert.equal(countEl.textContent, "0");
  assert.equal(cartTotal.textContent, "0.00");
  assert.equal(cartItems.textContent, "Your cart is empty.");
  assert.equal(orderList.textContent, "No orders yet.");

  localStorage.setItem("cart", JSON.stringify([
    null,
    { id: "p1", qty: 0 },
    { id: "p1", qty: -3 },
    { id: "p1", qty: 1.5 },
    { id: "p1", qty: "abc" },
    { id: "p1", qty: true },
    { id: "does-not-exist", qty: 5 },
    { id: "p1", qty: "2" },
  ]));

  vm.runInContext("updateCartCount(); renderCart();", context);
  assert.equal(countEl.textContent, "2");
  assert.equal(cartTotal.textContent, "80.00");
});

test("quantity selection, addToCart, changeCartQty, and currency formatting behave correctly", () => {
  const qtySpan = new FakeElement("span", "qty-p1");
  qtySpan.textContent = "1";
  const countEl = new FakeElement("span", "cart-count");
  const cartItems = new FakeElement("div", "cart-items");
  const cartTotal = new FakeElement("span", "cart-total");

  const { context } = loadAppContext({
    elements: { "qty-p1": qtySpan, "cart-count": countEl, "cart-items": cartItems, "cart-total": cartTotal },
  });

  // Increment starts from default 1 -> 2, decrement clamps at 1
  vm.runInContext("adjustSelectedQty('p1', 1)", context);
  assert.equal(qtySpan.textContent, "2");
  vm.runInContext("adjustSelectedQty('p1', -10)", context);
  assert.equal(qtySpan.textContent, "1");

  // Unknown product is ignored
  vm.runInContext("addSelectedToCart('unknown-id'); addToCart('unknown-id');", context);
  assert.equal(vm.runInContext("getCart().length", context), 0);

  // addToCart reads textContent from span elements
  qtySpan.textContent = "3";
  vm.runInContext("addToCart('p1')", context);
  assert.equal(countEl.textContent, "3");

  vm.runInContext("renderCart()", context);
  assert.equal(cartTotal.textContent, "120.00");
  assert.equal(cartItems.querySelector(".line-total").textContent, "₹120.00");

  // Non-finite/zero deltas are ignored, dropping to 0 removes item
  vm.runInContext("changeCartQty('p1', NaN); changeCartQty('p1', 0);", context);
  assert.equal(countEl.textContent, "3");
  vm.runInContext("changeCartQty('p1', -3)", context);
  assert.equal(countEl.textContent, "0");
  assert.equal(cartTotal.textContent, "0.00");
  assert.equal(vm.runInContext("calculateItemsTotal([{ id: 'p1', qty: 1 }])", context), 40);
});

test("renderOrders avoids XSS injection, handles unknown products, and supports cancellation", () => {
  const xssId = "<img src=x onerror=alert(1)>');alert(2)//";
  const orderList = new FakeElement("div", "order-list");

  const { context, alerts } = loadAppContext({
    storageInitial: {
      orders: JSON.stringify([
        { id: xssId, items: [{ id: "p1", qty: 2 }, { id: "missing", qty: 1 }], status: "Pending" },
        { id: "ord-delivered", items: [{ id: "p2", qty: 1 }], status: "Delivered" },
        { id: "ord-paid", items: [{ id: "p3", qty: 1 }], status: "Paid" },
      ]),
    },
    elements: { "order-list": orderList },
  });

  vm.runInContext("renderOrders()", context);
  assert.equal(orderList.querySelectorAll("img").length, 0);
  assert.equal(orderList.querySelectorAll(".cancellation-statement").length, 2);
  assert.equal(orderList.querySelector("h3").textContent, `Order ${xssId}`);
  assert.ok(orderList.textContent.includes("Unknown item (missing) × 1"));
  assert.ok(orderList.textContent.includes("Total: ₹80.00"));

  const cancelBtn = orderList.querySelector("button");
  cancelBtn.dispatch("click");
  const updatedOrders = vm.runInContext("getOrders()", context);
  assert.equal(updatedOrders[0].status, "Cancelled");
  assert.match(alerts[0], /cancelled/i);

  vm.runInContext("clearDeliveredOrders()", context);
  const remaining = vm.runInContext("getOrders()", context);
  assert.deepEqual(Array.from(remaining, (o) => o.id), ["ord-paid"]);
});

test("checkout stores order total and payment.html charges the pending order accurately", () => {
  const checkoutBtn = new FakeElement("button", "checkout-btn");
  const countEl = new FakeElement("span", "cart-count");
  const cartTotalEl = new FakeElement("span", "cart-total");
  const payBtn = new FakeElement("button", "pay-btn");
  const radio = new FakeElement("input", "debit");
  radio.value = "Debit Card";

  const { context, localStorage, window: win, alerts } = loadAppContext({
    storageInitial: {
      cart: JSON.stringify([{ id: "p5", qty: 2 }, { id: "p2", qty: 1 }]), // 2*500 + 120 = 1120
    },
    elements: {
      "checkout-btn": checkoutBtn,
      "cart-count": countEl,
      "cart-total": cartTotalEl,
      "pay-btn": payBtn,
    },
    queryMap: { "input[name='payment']:checked": [radio] },
  });

  vm.runInContext("setupCheckout()", context);
  checkoutBtn.dispatch("click");

  assert.equal(win.location.href, "payment.html");
  assert.equal(vm.runInContext("getCart().length", context), 0);
  const ordersAfterCheckout = vm.runInContext("getOrders()", context);
  assert.equal(ordersAfterCheckout.length, 1);
  assert.equal(ordersAfterCheckout[0].total, 1120);
  assert.equal(ordersAfterCheckout[0].status, "Pending");

  const paymentScript = extractInlineScript("payment.html");
  vm.runInContext(paymentScript, context, { filename: "payment.html" });
  assert.equal(cartTotalEl.textContent, "₹1120.00");

  // Debit card balance check blocks oversized pending order
  localStorage.setItem("orders", JSON.stringify([
    { id: "big", items: [{ id: "p5", qty: 250 }], total: 125000, status: "Pending" },
    { id: "old-cancelled", items: [{ id: "p1", qty: 1 }], total: 40, status: "Cancelled" },
  ]));
  assert.equal(vm.runInContext("processPayment()", context), false);
  assert.match(alerts.at(-1), /Insufficient balance/);
  assert.equal(vm.runInContext("getOrders()[1].status", context), "Cancelled");

  // Paying a valid pending order updates only that pending order
  localStorage.setItem("orders", JSON.stringify([
    { id: "valid", items: [{ id: "p5", qty: 2 }, { id: "p2", qty: 1 }], total: 1120, status: "Pending" },
    { id: "done", items: [{ id: "p1", qty: 1 }], total: 40, status: "Delivered" },
  ]));
  win.location.href = "";
  assert.equal(vm.runInContext("processPayment()", context), true);
  assert.equal(vm.runInContext("getOrders()[0].status", context), "Paid");
  assert.equal(vm.runInContext("getOrders()[1].status", context), "Delivered");
  assert.equal(win.location.href, "delivery.html");

  // Refuses payment when no pending order exists
  assert.equal(vm.runInContext("processPayment()", context), false);
  assert.match(alerts.at(-1), /No pending order/);
});

test("farmerdashboard.html handles corrupt produceStock, missing Chart CDN, and click updates safely", () => {
  const item = new FakeElement("li");
  item.className = "produce-item";
  item.setAttribute("data-item", "Tomatoes 🍅");
  const decBtn = new FakeElement("button");
  decBtn.className = "decrease";
  const qtySpan = new FakeElement("span");
  qtySpan.className = "quantity";
  qtySpan.textContent = "120";
  const incBtn = new FakeElement("button");
  incBtn.className = "increase";
  const controls = new FakeElement("div");
  controls.appendChild(decBtn);
  controls.appendChild(qtySpan);
  controls.appendChild(incBtn);
  item.appendChild(controls);

  const canvas = new FakeElement("canvas", "profitChart");
  const fallback = new FakeElement("p", "chart-fallback");
  fallback.hidden = true;
  const saveBtn = new FakeElement("button", "save-stock-btn");

  const localStorage = createStorage({ produceStock: "{corrupt" });
  const { document, window: win } = createDom({
    "produce-list": item,
    profitChart: canvas,
    "chart-fallback": fallback,
    "save-stock-btn": saveBtn,
  });

  const alerts = [];
  const context = vm.createContext({
    console,
    localStorage,
    document,
    window: win,
    alert: (msg) => alerts.push(String(msg)),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  });

  const script = extractInlineScript("farmerdashboard.html");
  vm.runInContext(script, context, { filename: "farmerdashboard.html" });
  document.dispatch("DOMContentLoaded");

  assert.equal(qtySpan.textContent, "120");
  assert.equal(canvas.hidden, true);
  assert.equal(fallback.hidden, false);

  localStorage.setItem("produceStock", JSON.stringify({ "Tomatoes 🍅": "not-a-number" }));
  vm.runInContext("loadStock()", context);
  assert.equal(qtySpan.textContent, "120");

  incBtn.dispatch("pointerdown");
  incBtn.dispatch("pointerup");
  incBtn.dispatch("click");
  assert.equal(qtySpan.textContent, "121");

  saveBtn.dispatch("click");
  assert.deepEqual(JSON.parse(localStorage.getItem("produceStock")), { "Tomatoes 🍅": "121 kg" });
  assert.match(alerts[0], /saved/i);
});

test("farmerLogin.html validates credentials and toggles aria-invalid", () => {
  const form = new FakeElement("form", "login-form");
  const username = new FakeElement("input", "username");
  username.value = "";
  const password = new FakeElement("input", "password");
  password.value = "";
  const errorEl = new FakeElement("p", "error");

  const { document, window: win } = createDom({
    "login-form": form,
    username,
    password,
    error: errorEl,
  });

  const context = vm.createContext({ console, document, window: win });
  const script = extractInlineScript("farmerLogin.html");
  vm.runInContext(script, context, { filename: "farmerLogin.html" });

  form.dispatch("submit");
  assert.match(errorEl.textContent, /both username and password/i);
  assert.equal(username.getAttribute("aria-invalid"), "true");
  assert.equal(password.getAttribute("aria-invalid"), "true");

  username.value = "farmer";
  password.value = "wrong";
  form.dispatch("submit");
  assert.match(errorEl.textContent, /Invalid/i);
  assert.equal(win.location.href, "");

  username.value = " farmer ";
  password.value = "farmer";
  form.dispatch("submit");
  assert.equal(errorEl.textContent, "");
  assert.equal(username.getAttribute("aria-invalid"), null);
  assert.equal(win.location.href, "farmerdashboard.html");
});
