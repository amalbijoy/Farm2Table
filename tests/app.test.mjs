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
    dispatch(type, event = {}) {
      for (const fn of winListeners.get(type) || []) fn(event);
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
    navigator: { locks: { request: (_key, run) => Promise.resolve(run()) } },
    alert: (msg) => alerts.push(String(msg)),
    crypto: { randomUUID: () => "uuid-fixed-1234" },
    URLSearchParams,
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
  assert.match(orderList.textContent, /could not read/i);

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

test("cart edits never overwrite unreadable items or claim a failed write succeeded", () => {
  const original = JSON.stringify({ items: [{ id: "p1", qty: 3 }], checkoutId: "retry" });
  for (const edit of ["addSelectedToCart('p5')", "addToCart('p5')", "changeCartQty('p1', 1)",
                      "changeQty('p5', 1)", "removeFromCart('p1')"]) {
    for (const failure of ["getItem", "setItem"]) {
      const count = new FakeElement("span", "cart-count");
      const { context, localStorage, alerts } = loadAppContext({
        storageInitial: { cart: original }, elements: { "cart-count": count },
      });
      context.updateCartCount();
      const originalMethod = localStorage[failure];
      localStorage[failure] = () => {
        localStorage[failure] = originalMethod;
        throw new Error("storage temporarily unavailable");
      };
      vm.runInContext(edit, context);
      assert.equal(localStorage.getItem("cart"), original, edit);
      assert.equal(count.textContent, "3");
      assert.match(alerts.at(-1), /storage/i);
      vm.runInContext(edit, context);
      assert.equal(count.textContent, edit.startsWith("remove") ? "0" : "4");
      assert.equal(alerts.length, 1);
    }
  }
});

test("adding a product does not overwrite malformed storage", () => {
  for (const cart of ["{invalid", "null", "{}"]) {
    const { context, localStorage, alerts } = loadAppContext({ storageInitial: { cart } });
    context.addSelectedToCart("p5");
    assert.equal(localStorage.getItem("cart"), cart);
    assert.match(alerts.at(-1), /storage/i);
  }
});

test("cart edits and checkout preserve malformed siblings and staged IDs", () => {
  const good = { id: "p1", qty: 1 };
  for (const bad of [null, { id: "p2", qty: "two" }, { id: "p2", qty: 0 },
                     { id: "missing", qty: 1 }, { ...good }]) {
    const items = [good, bad];
    for (const value of [items, { items, checkoutId: "prior" }]) {
      const cart = JSON.stringify(value);
      const ctx = loadAppContext({ storageInitial: { cart } });
      const btn = new FakeElement("button");
      const page = loadAppContext({ elements: { "checkout-btn": btn },
                                    extraGlobals: { localStorage: ctx.localStorage } });
      page.context.setupCheckout();
      for (const edit of [() => page.context.addSelectedToCart("p2"),
                          () => page.context.changeCartQty("p1", 1),
                          () => page.context.removeFromCart("p1"), () => btn.dispatch("click")]) {
        page.alerts.length = 0;
        edit();
        assert.equal(ctx.localStorage.getItem("cart"), cart);
        assert.equal(ctx.localStorage.getItem("orders"), null);
        assert.match(page.alerts.at(-1), /storage/i);
      }
    }
  }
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

function loadPaymentContext({
  orders = [],
  href = "payment.html",
  search = "",
  paymentMethod = "Debit Card",
  extraGlobals = {},
} = {}) {
  const cartTotalEl = new FakeElement("span", "cart-total");
  const payBtn = new FakeElement("button", "pay-btn");
  const radio = new FakeElement("input", "debit");
  radio.value = paymentMethod;

  const ctx = loadAppContext({
    storageInitial: { orders: JSON.stringify(orders) },
    elements: {
      "order-items": new FakeElement("ul", "order-items"),
      "cart-total": cartTotalEl,
      "pay-btn": payBtn,
    },
    queryMap: { "input[name='payment']:checked": [radio] },
    extraGlobals,
  });

  ctx.window.location.href = href;
  if (search) ctx.window.location.search = search;

  const paymentScript = extractInlineScript("payment.html");
  vm.runInContext(paymentScript, ctx.context, { filename: "payment.html" });
  return { ...ctx, cartTotalEl, payBtn, radio };
}

test("cart badges follow cart edits and storage clears on pages without checkout", () => {
  const badge = new FakeElement("span", "cart-count");
  const ctx = loadAppContext({ elements: { "cart-count": badge } });
  ctx.document.dispatch("DOMContentLoaded");
  assert.equal(badge.textContent, "0");
  ctx.localStorage.setItem("cart", JSON.stringify([{ id: "p1", qty: 2 }]));
  ctx.window.dispatch("storage", { key: "orders" });
  assert.equal(badge.textContent, "0");
  ctx.window.dispatch("storage", { key: "cart" });
  assert.equal(badge.textContent, "2");
  ctx.localStorage.clear();
  ctx.window.dispatch("storage", { key: null });
  assert.equal(badge.textContent, "0");
});

test("a stale checkout refreshes the cart and requires review, even for equal totals", () => {
  for (const notify of [true, false]) {
    for (const item of [{ id: "p5", qty: 1 }, { id: "p10", qty: 1 }]) {
      const button = new FakeElement("button", "checkout-btn");
      const total = new FakeElement("span", "cart-total");
      const ctx = loadAppContext({
        storageInitial: { cart: JSON.stringify([{ id: "p1", qty: 1 }]) },
        elements: { "checkout-btn": button, "cart-items": new FakeElement("div"), "cart-total": total },
      });
      ctx.document.dispatch("DOMContentLoaded");
      assert.equal(total.textContent, "40.00");
      ctx.localStorage.setItem("cart", JSON.stringify([item]));
      if (notify) ctx.window.dispatch("storage", { key: "cart" });
      button.dispatch("click");
      assert.equal(ctx.context.getOrders().length, 0);
      assert.equal(ctx.window.location.href, "");
      assert.equal(ctx.localStorage.getItem("cart"), JSON.stringify([item]));
      assert.match(ctx.alerts.at(-1), /review/i);
      assert.equal(total.textContent, item.id === "p5" ? "500.00" : "40.00");
      button.dispatch("click");
      assert.equal(ctx.context.getOrders().length, 1);
      assert.equal(ctx.context.getOrders()[0].items[0].id, item.id);
    }
  }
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
      "order-items": new FakeElement("ul", "order-items"),
      "cart-total": cartTotalEl,
      "pay-btn": payBtn,
    },
    queryMap: { "input[name='payment']:checked": [radio] },
  });

  vm.runInContext("setupCheckout()", context);
  checkoutBtn.dispatch("click");

  assert.equal(vm.runInContext("getCart().length", context), 0);
  const ordersAfterCheckout = vm.runInContext("getOrders()", context);
  assert.equal(ordersAfterCheckout.length, 1);
  assert.equal(ordersAfterCheckout[0].total, 1120);
  assert.equal(ordersAfterCheckout[0].status, "Pending");
  assert.equal(
    win.location.href,
    `payment.html?orderId=${encodeURIComponent(ordersAfterCheckout[0].id)}`
  );

  const paymentScript = extractInlineScript("payment.html");
  vm.runInContext(paymentScript, context, { filename: "payment.html" });
  assert.equal(cartTotalEl.textContent, "₹1120.00");

  // Debit card balance check blocks oversized pending order
  localStorage.setItem("orders", JSON.stringify([
    { id: "big", items: [{ id: "p5", qty: 250 }], total: 125000, status: "Pending" },
    { id: "old-cancelled", items: [{ id: "p1", qty: 1 }], total: 40, status: "Cancelled" },
  ]));
  win.location.href = "payment.html?orderId=big";
  vm.runInContext("loadCartTotal()", context);
  assert.equal(cartTotalEl.textContent, "₹125000.00");
  assert.equal(vm.runInContext("processPayment()", context), false);
  assert.match(alerts.at(-1), /Insufficient balance/);
  assert.equal(vm.runInContext("getOrders()[1].status", context), "Cancelled");

  // Paying a valid pending order updates only that pending order
  localStorage.setItem("orders", JSON.stringify([
    { id: "valid", items: [{ id: "p5", qty: 2 }, { id: "p2", qty: 1 }], total: 1120, status: "Pending" },
    { id: "done", items: [{ id: "p1", qty: 1 }], total: 40, status: "Delivered" },
  ]));
  win.location.href = "payment.html?orderId=valid";
  vm.runInContext("loadCartTotal()", context);
  assert.equal(cartTotalEl.textContent, "₹1120.00");
  assert.equal(vm.runInContext("processPayment()", context), true);
  assert.equal(vm.runInContext("getOrders()[0].status", context), "Paid");
  assert.equal(vm.runInContext("getOrders()[1].status", context), "Delivered");
  assert.equal(win.location.href, "delivery.html");

  // Refuses payment when no pending order exists
  assert.equal(vm.runInContext("processPayment()", context), false);
  assert.match(alerts.at(-1), /No pending order/);
});

test("payment.html pays only the bound ₹40 order when a ₹500 pending order is appended before Pay Now", () => {
  // 1. Bound via ?orderId=...
  const { context, localStorage, cartTotalEl, payBtn, window: win } = loadPaymentContext({
    orders: [
      { id: "ord-40", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" },
    ],
    href: "payment.html?orderId=ord-40",
  });
  assert.equal(cartTotalEl.textContent, "₹40.00");

  // Another tab appends a ₹500 pending order before the user clicks Pay Now
  const withNewOrder = JSON.parse(localStorage.getItem("orders"));
  withNewOrder.push({ id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" });
  localStorage.setItem("orders", JSON.stringify(withNewOrder));

  payBtn.dispatch("click");

  const updated = vm.runInContext("getOrders()", context);
  assert.equal(updated[0].id, "ord-40");
  assert.equal(updated[0].status, "Paid");
  assert.equal(updated[0].total, 40);
  assert.equal(updated[1].id, "ord-500");
  assert.equal(updated[1].status, "Pending");
  assert.equal(win.location.href, "delivery.html");

  // 2. Direct load without ?orderId still binds to the displayed ₹40 order
  const direct = loadPaymentContext({
    orders: [
      { id: "ord-40", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" },
    ],
    href: "payment.html",
  });
  assert.equal(direct.cartTotalEl.textContent, "₹40.00");

  const directOrders = JSON.parse(direct.localStorage.getItem("orders"));
  directOrders.push({ id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" });
  direct.localStorage.setItem("orders", JSON.stringify(directOrders));

  assert.equal(vm.runInContext("processPayment()", direct.context), true);
  const directAfter = vm.runInContext("getOrders()", direct.context);
  assert.equal(directAfter[0].status, "Paid");
  assert.equal(directAfter[1].status, "Pending");
});

test("payment.html handles legacy orders without id safely when another pending order is appended", () => {
  const { context, localStorage, cartTotalEl, payBtn, window: win } = loadPaymentContext({
    orders: [
      { items: [{ id: "p1", qty: 1 }], status: "Pending" }, // legacy ₹40 order with no id and no total
    ],
    href: "payment.html",
  });
  assert.equal(cartTotalEl.textContent, "₹40.00");

  // Append ₹500 pending orders (both with id and legacy without id) before Pay Now
  localStorage.setItem("orders", JSON.stringify([
    { items: [{ id: "p1", qty: 1 }], status: "Pending" },
    { id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" },
    { items: [{ id: "p5", qty: 1 }], status: "Pending" },
  ]));

  payBtn.dispatch("click");

  const updated = vm.runInContext("getOrders()", context);
  assert.equal(updated.length, 3);
  assert.equal(updated[0].status, "Paid");
  assert.equal(updated[0].total, 40);
  assert.equal(updated[1].id, "ord-500");
  assert.equal(updated[1].status, "Pending");
  assert.equal(updated[2].status, "Pending");
  assert.equal(win.location.href, "delivery.html");

  // Duplicate identical legacy orders: if bound index is removed, refuse instead of charging the sibling
  const dup = loadPaymentContext({
    orders: [
      { items: [{ id: "p1", qty: 1 }], status: "Pending" },
      { items: [{ id: "p1", qty: 1 }], status: "Pending" },
    ],
    href: "payment.html",
  });
  dup.localStorage.setItem("orders", JSON.stringify([
    { items: [{ id: "p1", qty: 1 }], status: "Pending" },
  ]));
  assert.equal(vm.runInContext("processPayment()", dup.context), false);
  assert.equal(vm.runInContext("getOrders()[0].status", dup.context), "Pending");

  // Legacy order renders cleanly in delivery list without "Order undefined" and can be cancelled
  const orderList = new FakeElement("div", "order-list");
  const deliveryCtx = loadAppContext({
    storageInitial: {
      orders: JSON.stringify([{ items: [{ id: "p1", qty: 1 }], status: "Pending" }]),
    },
    elements: { "order-list": orderList },
  });
  vm.runInContext("renderOrders()", deliveryCtx.context);
  assert.equal(orderList.querySelector("h3").textContent, "Order #1");
  orderList.querySelector("button").dispatch("click");
  assert.equal(vm.runInContext("getOrders()[0].status", deliveryCtx.context), "Cancelled");
});

test("an old cancel button cannot target a legacy sibling after history changes", () => {
  const order = { items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" };
  for (const sibling of [order, { ...order, note: "second" }]) {
    const list = new FakeElement("div", "order-list");
    const ctx = loadAppContext({
      storageInitial: { orders: JSON.stringify([order, sibling]) },
      elements: { "order-list": list },
    });
    ctx.context.renderOrders();
    const stale = list.querySelectorAll("button")[0];
    const remaining = JSON.stringify([sibling]);
    ctx.localStorage.setItem("orders", remaining);
    stale.dispatch("click");
    assert.equal(ctx.localStorage.getItem("orders"), remaining);
    assert.match(ctx.alerts.at(-1), /no longer available/i);
    list.querySelector("button").dispatch("click");
    assert.equal(ctx.context.getOrders()[0].status, "Cancelled");
  }
});

test("unpriced, empty and zero-total orders cannot be paid, even after loading", () => {
  const good = { id: "P", items: [{ id: "p1", qty: 1 }], status: "Pending" };
  const unknown = { id: "discontinued", qty: 2 };
  for (const order of [{ ...good, items: [] }, { ...good, items: [unknown] },
                       { ...good, items: [...good.items, unknown] }, { ...good, total: 0 }]) {
    for (const initial of [good, order]) {
      const ctx = loadPaymentContext({ orders: [initial], search: "?orderId=P" });
      const history = JSON.stringify([order]);
      ctx.localStorage.setItem("orders", history);
      assert.equal(ctx.context.processPayment(), false);
      assert.equal(ctx.context.processPayment(), false);
      assert.equal(ctx.payBtn.disabled, true);
      assert.match(ctx.cartTotalEl.textContent, /unavailable/i);
      assert.equal(ctx.localStorage.getItem("orders"), history);
    }
  }
});

test("payment.html refuses payment and refreshes UI when bound order is cancelled, paid, removed, or modified", () => {
  // 1. Target order cancelled before Pay Now
  const cancelled = loadPaymentContext({
    orders: [
      { id: "ord-40", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" },
    ],
    href: "payment.html?orderId=ord-40",
  });
  assert.equal(cancelled.cartTotalEl.textContent, "₹40.00");
  cancelled.localStorage.setItem("orders", JSON.stringify([
    { id: "ord-40", items: [{ id: "p1", qty: 1 }], total: 40, status: "Cancelled" },
    { id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" },
  ]));
  assert.equal(vm.runInContext("processPayment()", cancelled.context), false);
  assert.match(cancelled.alerts.at(-1), /no longer pending/i);
  assert.equal(cancelled.cartTotalEl.textContent, "₹0.00");
  assert.equal(vm.runInContext("getOrders()[0].status", cancelled.context), "Cancelled");
  assert.equal(vm.runInContext("getOrders()[1].status", cancelled.context), "Pending");

  // 2. Target order already paid before Pay Now
  const alreadyPaid = loadPaymentContext({
    orders: [
      { id: "ord-40", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" },
    ],
    href: "payment.html?orderId=ord-40",
  });
  alreadyPaid.localStorage.setItem("orders", JSON.stringify([
    { id: "ord-40", items: [{ id: "p1", qty: 1 }], total: 40, status: "Paid" },
    { id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" },
  ]));
  assert.equal(vm.runInContext("processPayment()", alreadyPaid.context), false);
  assert.match(alreadyPaid.alerts.at(-1), /no longer pending/i);
  assert.equal(alreadyPaid.cartTotalEl.textContent, "₹0.00");
  assert.equal(vm.runInContext("getOrders()[1].status", alreadyPaid.context), "Pending");

  // 3. Target order removed before Pay Now
  const removed = loadPaymentContext({
    orders: [
      { id: "ord-40", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" },
    ],
    href: "payment.html?orderId=ord-40",
  });
  removed.localStorage.setItem("orders", JSON.stringify([
    { id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" },
  ]));
  assert.equal(vm.runInContext("processPayment()", removed.context), false);
  assert.match(removed.alerts.at(-1), /no longer available/i);
  assert.equal(removed.cartTotalEl.textContent, "₹0.00");
  assert.equal(vm.runInContext("getOrders()[0].status", removed.context), "Pending");

  // 4. Target order modified (total/items changed) before Pay Now
  const modified = loadPaymentContext({
    orders: [
      { id: "ord-40", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" },
    ],
    href: "payment.html?orderId=ord-40",
  });
  modified.localStorage.setItem("orders", JSON.stringify([
    { id: "ord-40", items: [{ id: "p1", qty: 2 }], total: 80, status: "Pending" },
    { id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" },
  ]));
  assert.equal(vm.runInContext("processPayment()", modified.context), false);
  assert.match(modified.alerts.at(-1), /modified/i);
  assert.equal(modified.cartTotalEl.textContent, "₹80.00");
  assert.equal(vm.runInContext("getOrders()[0].status", modified.context), "Pending");
  assert.equal(vm.runInContext("getOrders()[1].status", modified.context), "Pending");

  // After reviewing refreshed ₹80.00 total, user can pay the modified order without touching ord-500
  assert.equal(vm.runInContext("processPayment()", modified.context), true);
  assert.equal(vm.runInContext("getOrders()[0].status", modified.context), "Paid");
  assert.equal(vm.runInContext("getOrders()[0].total", modified.context), 80);
  assert.equal(vm.runInContext("getOrders()[1].status", modified.context), "Pending");

  // 5. Same total but swapped item still detected as modified
  const swapped = loadPaymentContext({
    orders: [
      { id: "ord-swap", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" },
    ],
    href: "payment.html?orderId=ord-swap",
  });
  const review = swapped.document.getElementById("order-items");
  assert.match(review.textContent, /Tomatoes .* × 1/);
  swapped.localStorage.setItem("orders", JSON.stringify([
    { id: "ord-swap", items: [{ id: "p10", qty: 1 }], total: 40, status: "Pending" },
  ]));
  assert.equal(vm.runInContext("processPayment()", swapped.context), false);
  assert.match(swapped.alerts.at(-1), /modified/i);
  assert.match(review.textContent, /beetroot .* × 1/i);
  assert.doesNotMatch(review.textContent, /Tomatoes/);
  assert.equal(swapped.cartTotalEl.textContent, "₹40.00");
  assert.equal(vm.runInContext("getOrders()[0].status", swapped.context), "Pending");

  // 6. Page opened showing ₹0.00 (no pending order), then a ₹500 order appears before Pay Now -> refused and refreshed
  const emptyThenAdded = loadPaymentContext({
    orders: [],
    href: "payment.html",
  });
  assert.equal(emptyThenAdded.cartTotalEl.textContent, "₹0.00");
  emptyThenAdded.localStorage.setItem("orders", JSON.stringify([
    { id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" },
  ]));
  assert.equal(vm.runInContext("processPayment()", emptyThenAdded.context), false);
  assert.match(emptyThenAdded.alerts.at(-1), /review/i);
  assert.equal(emptyThenAdded.cartTotalEl.textContent, "₹500.00");
  assert.equal(vm.runInContext("getOrders()[0].status", emptyThenAdded.context), "Pending");
});

test("payment.html ?orderId targets a specific pending order and does not fall back when unavailable", () => {
  // Targets specific earlier pending order despite newer ₹500 order at end
  const targeted = loadPaymentContext({
    orders: [
      { id: "ord-40", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" },
      { id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" },
    ],
    search: "?orderId=ord-40",
  });
  assert.equal(targeted.cartTotalEl.textContent, "₹40.00");
  assert.equal(vm.runInContext("processPayment()", targeted.context), true);
  const targetedOrders = vm.runInContext("getOrders()", targeted.context);
  assert.equal(targetedOrders[0].status, "Paid");
  assert.equal(targetedOrders[1].status, "Pending");

  // Supports encoded special characters in orderId (including fallback parser when URLSearchParams is absent)
  const specialId = "order/40 & test=1";
  const encoded = loadPaymentContext({
    orders: [
      { id: specialId, items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" },
      { id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" },
    ],
    href: `payment.html?foo=1&orderId=${encodeURIComponent(specialId)}#top`,
    extraGlobals: { URLSearchParams: undefined },
  });
  assert.equal(encoded.cartTotalEl.textContent, "₹40.00");
  assert.equal(vm.runInContext("processPayment()", encoded.context), true);
  assert.equal(vm.runInContext("getOrders()[0].status", encoded.context), "Paid");
  assert.equal(vm.runInContext("getOrders()[1].status", encoded.context), "Pending");

  // Does NOT fall back to another pending order when requested ?orderId is cancelled or missing
  const missingTarget = loadPaymentContext({
    orders: [
      { id: "ord-cancelled", items: [{ id: "p1", qty: 1 }], total: 40, status: "Cancelled" },
      { id: "ord-500", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" },
    ],
    href: "payment.html?orderId=ord-cancelled",
  });
  assert.equal(missingTarget.cartTotalEl.textContent, "₹0.00");
  assert.equal(vm.runInContext("processPayment()", missingTarget.context), false);
  assert.match(missingTarget.alerts.at(-1), /No pending order/i);
  assert.equal(vm.runInContext("getOrders()[1].status", missingTarget.context), "Pending");
});

test("payment uses only a real query to select an order, ignoring fragment parameters", () => {
  const orders = [
    { id: "A", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" },
    { id: "B", items: [{ id: "p5", qty: 1 }], total: 500, status: "Pending" },
  ];
  for (const extraGlobals of [{}, { URLSearchParams: undefined }]) {
    const latest = loadPaymentContext({ orders, href: "payment.html#section?orderId=A", extraGlobals });
    assert.equal(latest.cartTotalEl.textContent, "₹500.00");
    assert.equal(latest.context.processPayment(), true);
    const saved = JSON.parse(latest.localStorage.getItem("orders"));
    assert.deepEqual(saved.map(order => order.status), ["Pending", "Paid"]);
    const targeted = loadPaymentContext({ orders, href: "payment.html?orderId=A#?orderId=B", extraGlobals });
    assert.equal(targeted.cartTotalEl.textContent, "₹40.00");
  }
});

test("blank and repeated payment targets never select another pending order", () => {
  const orders = ["A", "B"].map(id => ({ id, status: "Pending", items: [], total: 40 }));
  for (const extraGlobals of [{}, { URLSearchParams: undefined }]) {
    for (const search of ["?orderId=", "?orderId", "?x=1&orderId=%20+", "?orderId=A&orderId=B"]) {
      const page = loadPaymentContext({ orders, search, extraGlobals });
      assert.equal(page.cartTotalEl.textContent, "₹0.00");
      assert.equal(page.payBtn.disabled, true);
      assert.equal(page.context.processPayment(), false);
      assert.equal(page.localStorage.getItem("orders"), JSON.stringify(orders));
    }
  }
});

test("duplicate IDs block mutations even if the duplicate appeared after loading", () => {
  const order = { id: "12", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" };
  for (const id of ["12", 12]) {
    const orders = JSON.stringify([order, { ...order, id, total: 500 }]);
    const ctx = loadPaymentContext({ orders: [order], search: "?orderId=12" });
    ctx.localStorage.setItem("orders", orders);
    ctx.context.cancelOrder("12");
    assert.equal(ctx.localStorage.getItem("orders"), orders);
    assert.equal(ctx.context.processPayment(), false);
    assert.equal(ctx.localStorage.getItem("orders"), orders);
    assert.throws(() => ctx.context.saveOrders(JSON.parse(orders)), /duplicate/i);
  }
});

test("setupCheckout assigns unique order IDs and navigates with orderId query param", () => {
  const checkoutBtn = new FakeElement("button", "checkout-btn");
  const countEl = new FakeElement("span", "cart-count");

  const { context, localStorage, window: win } = loadAppContext({
    elements: { "checkout-btn": checkoutBtn, "cart-count": countEl },
    extraGlobals: { crypto: undefined },
  });

  vm.runInContext("setupCheckout()", context);

  localStorage.setItem("cart", JSON.stringify([{ id: "p1", qty: 1 }]));
  checkoutBtn.dispatch("click");
  const firstHref = win.location.href;

  localStorage.setItem("cart", JSON.stringify([{ id: "p5", qty: 1 }]));
  checkoutBtn.dispatch("click");
  const secondHref = win.location.href;

  const orders = vm.runInContext("getOrders()", context);
  assert.equal(orders.length, 2);
  assert.ok(orders[0].id && orders[1].id);
  assert.notEqual(orders[0].id, orders[1].id);
  assert.equal(firstHref, `payment.html?orderId=${encodeURIComponent(orders[0].id)}`);
  assert.equal(secondHref, `payment.html?orderId=${encodeURIComponent(orders[1].id)}`);

  // Even if crypto.randomUUID repeats an existing ID, checkout guarantees uniqueness
  const collidingBtn = new FakeElement("button", "checkout-btn");
  const colliding = loadAppContext({
    storageInitial: {
      orders: JSON.stringify([{ id: "uuid-fixed-1234", items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" }]),
      cart: JSON.stringify([{ id: "p5", qty: 1 }]),
    },
    elements: { "checkout-btn": collidingBtn },
  });
  vm.runInContext("setupCheckout()", colliding.context);
  collidingBtn.dispatch("click");
  const collidingOrders = vm.runInContext("getOrders()", colliding.context);
  assert.equal(collidingOrders.length, 2);
  assert.notEqual(collidingOrders[0].id, collidingOrders[1].id);
  assert.equal(
    colliding.window.location.href,
    `payment.html?orderId=${encodeURIComponent(collidingOrders[1].id)}`
  );
});

test("a failed payment write keeps the same order payable without a success message", () => {
  const ctx = loadPaymentContext({
    orders: [{ id: "A", status: "Pending", items: [{ id: "p1", qty: 1 }], total: 40 }],
  });
  const write = ctx.localStorage.setItem;
  ctx.localStorage.setItem = () => { throw new Error("storage full"); };
  assert.equal(ctx.context.processPayment(), false);
  assert.doesNotMatch(ctx.alerts.join(" "), /successful/i);
  assert.match(ctx.alerts.at(-1), /storage|save/i);
  assert.equal(ctx.context.getOrders()[0].status, "Pending");
  assert.equal(ctx.window.location.href, "payment.html");

  ctx.localStorage.setItem = write;
  assert.equal(ctx.context.processPayment(), true);
  assert.equal(ctx.context.getOrders()[0].status, "Paid");
  assert.ok(Number.isSafeInteger(ctx.context.getOrders()[0].paidAt));
  assert.equal(ctx.alerts.filter(a => /successful/i.test(a)).length, 1);
});

test("checkout retries survive failed writes, reloads and identical future purchases", () => {
  const cart = [{ id: "p1", qty: 1 }];
  for (const failure of ["stage cart", "orders", "clear cart"]) {
    const btn = new FakeElement("button", "checkout-btn");
    const ctx = loadAppContext({
      storageInitial: { cart: JSON.stringify(cart) },
      elements: { "checkout-btn": btn },
    });
    ctx.context.setupCheckout();
    const write = ctx.localStorage.setItem;
    ctx.localStorage.setItem = (key, value) => {
      if ((failure === "stage cart" && key === "cart" && value !== "[]") ||
          (failure === "orders" && key === "orders") ||
          (failure === "clear cart" && key === "cart" && value === "[]")) {
        throw new Error("storage full");
      }
      write(key, value);
    };
    btn.dispatch("click");
    btn.dispatch("click");
    assert.match(ctx.alerts.at(-1), /storage|retry/i);
    assert.doesNotMatch(ctx.window.location.href, /payment/);
    assert.equal(ctx.context.getCart().length, 1);
    const staged = ctx.context.getOrders();
    assert.ok(staged.length <= 1);

    // Recreate the whole page with only persisted data.
    const retry = new FakeElement("button", "checkout-btn");
    const next = loadAppContext({
      elements: { "checkout-btn": retry },
      extraGlobals: { localStorage: ctx.localStorage },
    });
    ctx.localStorage.setItem = write;
    next.context.setupCheckout();
    retry.dispatch("click");
    const orders = next.context.getOrders();
    assert.equal(orders.length, 1);
    if (staged.length) assert.equal(orders[0].id, staged[0].id);
    assert.equal(next.window.location.href, "payment.html?orderId=" + orders[0].id);
    assert.equal(next.context.getCart().length, 0);

    next.context.saveCart(cart);
    retry.dispatch("click");
    const later = next.context.getOrders();
    assert.equal(later.length, 2);
    assert.notEqual(later[0].id, later[1].id);
  }
});

test("editing and undoing a partial checkout reuses its order across reloads", () => {
  const items = [{ id: "p1", qty: 1 }];
  const cart = JSON.stringify({ items, checkoutId: "saved" });
  const orders = JSON.stringify([{ id: "saved", items, status: "Pending", total: 40 }]);
  const first = loadAppContext({ storageInitial: { cart, orders } });
  first.context.changeCartQty("p1", 1);
  first.context.checkout();
  assert.equal(first.localStorage.getItem("orders"), orders);
  assert.equal(first.window.location.href, "");
  const next = loadAppContext({ extraGlobals: { localStorage: first.localStorage } });
  next.context.changeCartQty("p1", -1);
  next.context.checkout();
  assert.equal(first.localStorage.getItem("orders"), orders);
  assert.equal(first.localStorage.getItem("cart"), "[]");
  assert.equal(next.window.location.href, "payment.html?orderId=saved");
});

test("reviewing a cancelled partial checkout permits one new order after a reload", () => {
  const items = [{ id: "p1", qty: 1 }];
  const storage = createStorage({ cart: JSON.stringify(items) });
  const write = storage.setItem;
  const page = () => {
    const checkout = new FakeElement("button");
    const ctx = loadAppContext({
      elements: { "checkout-btn": checkout, "cart-items": new FakeElement("div"),
                  "cart-total": new FakeElement("span") },
      extraGlobals: { localStorage: storage },
    });
    ctx.document.dispatch("DOMContentLoaded");
    return { ...ctx, submit: () => checkout.dispatch("click") };
  };
  const first = page();
  storage.setItem = (key, value) => {
    if (key === "cart" && value === "[]") throw new Error("clear failed");
    write(key, value);
  };
  first.submit();
  const staged = storage.getItem("cart");
  const oldId = JSON.parse(staged).checkoutId;
  assert.ok(oldId);
  storage.setItem = write;
  first.context.cancelOrder(oldId);
  const retry = page();
  storage.setItem = () => { throw new Error("storage full"); };
  retry.submit();
  assert.match(retry.alerts.at(-1), /storage/i);
  assert.equal(storage.getItem("cart"), staged);
  storage.setItem = write;
  retry.submit();
  assert.match(retry.alerts.at(-1), /cancelled.*review/i);
  assert.equal(retry.window.location.href, "");
  assert.deepEqual(JSON.parse(storage.getItem("cart")), items);
  assert.equal(retry.context.getOrders().length, 1);

  const reviewed = page();
  reviewed.submit();
  const orders = reviewed.context.getOrders();
  assert.equal(orders.length, 2);
  assert.equal(orders[0].status, "Cancelled");
  assert.equal(orders[0].id, oldId);
  assert.equal(orders[1].status, "Pending");
  assert.notEqual(orders[1].id, oldId);
  assert.equal(orders[1].total, 40);
  assert.equal(reviewed.window.location.href, "payment.html?orderId=" + orders[1].id);
});

test("clearing a cancelled checkout retires its ID and still requires review after reload", () => {
  const items = [{ id: "p1", qty: 1 }];
  const id = "uuid-fixed-1234"; // also the first candidate from the mock ID generator
  const cart = JSON.stringify({ items, checkoutId: id });
  const orders = JSON.stringify([{ id, items, status: "Cancelled", total: 40 }]);
  const ctx = loadAppContext({ storageInitial: { cart, orders } });
  const storage = ctx.localStorage;
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === "cart") throw new Error("cart write failed");
    write(key, value);
  };
  ctx.context.clearDeliveredOrders();
  assert.equal(storage.getItem("orders"), orders);
  assert.equal(storage.getItem("cart"), cart);
  assert.match(ctx.alerts.at(-1), /storage/i);

  storage.setItem = write;
  ctx.context.clearDeliveredOrders();
  assert.equal(storage.getItem("orders"), "[]");
  const reload = () => loadAppContext({ extraGlobals: { localStorage: storage } });
  const first = reload();
  first.context.checkout();
  assert.match(first.alerts.at(-1), /review/i);
  assert.equal(storage.getItem("orders"), "[]");
  assert.equal(first.window.location.href, "");
  assert.deepEqual(Array.from(first.context.getCart(), i => i.id), ["p1"]);
  const second = reload();
  second.context.checkout();
  const created = JSON.parse(storage.getItem("orders"));
  assert.equal(created.length, 1);
  assert.notEqual(created[0].id, id);
  assert.equal(second.window.location.href, "payment.html?orderId=" + created[0].id);
});

test("a completed order never becomes a second purchase on retry", () => {
  const items = [{ id: "p1", qty: 1 }];
  for (const status of ["Paid", "Delivered"]) {
    const cart = JSON.stringify({ items, checkoutId: "prior" });
    const orders = JSON.stringify([{ id: "prior", status, items, total: 40 }]);
    const ctx = loadAppContext({ storageInitial: { cart, orders } });
    ctx.context.checkout();
    assert.equal(ctx.localStorage.getItem("cart"), cart);
    assert.equal(ctx.localStorage.getItem("orders"), orders);
    assert.equal(ctx.window.location.href, "");
  }
});

test("a cart rebuilt after payment can check out with a new ID after review", () => {
  const original = [{ id: "p1", qty: 1 }];
  for (const status of ["Paid", "Delivered"]) {
    const cart = JSON.stringify({ items: original, checkoutId: "prior" });
    const orders = JSON.stringify([{ id: "prior", status, items: original, total: 40 }]);
    const ctx = loadAppContext({ storageInitial: { cart, orders } });
    ctx.context.removeFromCart("p1");
    ctx.context.addToCart("p5");
    ctx.context.checkout();
    assert.equal(ctx.localStorage.getItem("orders"), orders);
    assert.match(ctx.alerts.at(-1), /review/i);
    const next = loadAppContext({ extraGlobals: { localStorage: ctx.localStorage } });
    next.context.checkout();
    const saved = next.context.getOrders();
    assert.equal(saved.length, 2);
    assert.equal(saved[0].status, status);
    assert.notEqual(saved[1].id, "prior");
    assert.equal(saved[1].items[0].id, "p5");
    assert.equal(next.window.location.href, "payment.html?orderId=" + saved[1].id);
  }
});

test("mutations leave partially malformed order history intact", () => {
  const items = [{ id: "p1", qty: 1 }];
  const pending = { id: "A", status: "Pending", items, total: 40 };
  const cart = JSON.stringify(items);
  for (const invalid of [
    null, { id: "B", items }, { status: "  ", items },
    { status: "Delivered", items: [...items, { id: "p2", qty: -1 }] },
    { status: "Paid", items, total: "invalid" },
  ]) {
    const orders = JSON.stringify([pending, invalid, { ...pending, id: "C", status: "Delivered" }]);
    const btn = new FakeElement("button", "checkout-btn");
    const ctx = loadAppContext({ storageInitial: { orders, cart }, elements: { "checkout-btn": btn } });
    ctx.context.setupCheckout();
    for (const act of [
      () => ctx.context.clearDeliveredOrders(),
      () => ctx.context.cancelOrder("A"),
      () => btn.dispatch("click"),
    ]) {
      ctx.alerts.length = 0;
      act();
      assert.match(ctx.alerts.at(-1), /storage/i);
      assert.equal(ctx.localStorage.getItem("orders"), orders);
      assert.equal(ctx.localStorage.getItem("cart"), cart);
    }
    const payment = loadPaymentContext({ orders: [pending] });
    payment.localStorage.setItem("orders", orders);
    assert.equal(payment.context.processPayment(), false);
    assert.match(payment.alerts.at(-1), /storage/i);
    assert.equal(payment.localStorage.getItem("orders"), orders);
  }
});

test("clearing history preserves extra fields on retained orders and their items", () => {
  const kept = { status: "Pending", note: "keep", items: [{ id: "p1", qty: 1, unit: "bag" }] };
  const orders = JSON.stringify([kept, { status: "Delivered", items: [] }]);
  const ctx = loadAppContext({ storageInitial: { orders } });
  ctx.context.clearDeliveredOrders();
  assert.deepEqual(JSON.parse(ctx.localStorage.getItem("orders")), [kept]);
  assert.match(ctx.alerts.at(-1), /Removed 1 /);
});

test("checkout keeps the cart and existing order history when storage cannot be read", () => {
  const btn = new FakeElement("button", "checkout-btn");
  const history = JSON.stringify([{ id: "old", status: "Paid", items: [] }]);
  const ctx = loadAppContext({
    storageInitial: { cart: JSON.stringify([{ id: "p1", qty: 1 }]), orders: history },
    elements: { "checkout-btn": btn },
  });
  const read = ctx.localStorage.getItem;
  ctx.localStorage.getItem = key => {
    if (key === "orders") throw new Error("read failed");
    return read(key);
  };
  ctx.context.setupCheckout();
  btn.dispatch("click");
  assert.equal(read("orders"), history);
  assert.equal(ctx.context.getCart().length, 1);
  assert.match(ctx.alerts.at(-1), /storage|retry/i);
  ctx.context.clearDeliveredOrders();
  assert.equal(read("orders"), history);
  assert.match(ctx.alerts.at(-1), /storage/i);
});

test("cancellation checks payment time at click, including legacy orders without IDs", () => {
  const paidAt = Date.UTC(2026, 5, 15, 8);
  const windowMs = 4 * 60 * 60 * 1000;
  for (const hasId of [true, false]) {
    for (const age of [0, windowMs, windowMs + 1]) {
      let now = paidAt;
      const order = { items: [{ id: "p1", qty: 1 }], total: 40, status: "Pending" };
      if (hasId) order.id = "A";
      const payment = loadPaymentContext({
        orders: [order], extraGlobals: { Date: { now: () => now } },
      });
      assert.equal(payment.context.processPayment(), true);
      const list = new FakeElement("div", "order-list");
      const ctx = loadAppContext({
        elements: { "order-list": list },
        extraGlobals: { localStorage: payment.localStorage, Date: { now: () => now } },
      });
      ctx.context.renderOrders();
      assert.equal(ctx.context.getOrders()[0].paidAt, paidAt);
      const cancel = list.querySelector("button");
      assert.ok(cancel);
      now += age;
      cancel.dispatch("click");
      if (age <= windowMs) {
        assert.equal(ctx.context.getOrders()[0].status, "Cancelled");
        assert.match(ctx.alerts.at(-1), /refund/i);
      } else {
        assert.equal(ctx.context.getOrders()[0].status, "Paid");
        assert.match(ctx.alerts.at(-1), /4.hour|four.hour/i);
        assert.equal(list.querySelectorAll("button").length, 0);
      }
    }
  }
});

test("a failed cancellation read is reported and can be retried with or without an ID", () => {
  for (const id of ["order-a", undefined]) {
    const list = new FakeElement("div", "order-list");
    const orders = JSON.stringify([{ id, items: [{ id: "p1", qty: 1 }], status: "Pending" }]);
    const ctx = loadAppContext({ elements: { "order-list": list }, storageInitial: { orders } });
    ctx.context.renderOrders();
    const cancel = list.querySelector("button");
    const read = ctx.localStorage.getItem;
    ctx.localStorage.getItem = () => { throw new Error("read failure"); };
    cancel.dispatch("click");
    assert.match(ctx.alerts.at(-1), /read.*try again/i);
    assert.equal(read("orders"), orders);
    ctx.localStorage.getItem = read;
    cancel.dispatch("click");
    assert.equal(ctx.context.getOrders()[0].status, "Cancelled");
  }
});

test("a failed cancellation write keeps the order and never announces a refund", () => {
  const ctx = loadAppContext({
    storageInitial: { orders: JSON.stringify([
      { id: "paid", status: "Paid", paidAt: Date.now(), items: [] },
    ]) },
  });
  ctx.localStorage.setItem = () => { throw new Error("storage full"); };
  ctx.context.cancelOrder("paid");
  assert.equal(ctx.context.getOrders()[0].status, "Paid");
  assert.match(ctx.alerts.at(-1), /storage/i);
  assert.doesNotMatch(ctx.alerts.at(-1), /refund/i);
});

test("unpaid cancellations never promise refunds and unknown payment times stay protected", () => {
  const list = new FakeElement("div", "order-list");
  const ctx = loadAppContext({
    elements: { "order-list": list },
    storageInitial: { orders: JSON.stringify([
      { id: "pending", status: "Pending", items: [] },
      { id: "old", status: "Paid", items: [] },
    ]) },
  });
  ctx.context.renderOrders();
  assert.equal(list.querySelectorAll("button").length, 1);
  ctx.context.cancelOrder("pending");
  assert.equal(ctx.context.getOrders()[0].status, "Cancelled");
  assert.doesNotMatch(ctx.alerts.at(-1), /refund/i);
  ctx.context.cancelOrder("old");
  assert.equal(ctx.context.getOrders()[1].status, "Paid");
  assert.match(ctx.alerts.at(-1), /payment time/i);
});

test("demo data has unique product/farmer IDs, unique farmer names, and valid product-farmer references", () => {
  const farmerGrid = new FakeElement("div", "farmer-grid");
  const { context } = loadAppContext({
    elements: { "farmer-grid": farmerGrid },
  });

  const { products, farmers } = vm.runInContext("({ products, farmers })", context);

  assert.ok(Array.isArray(products) && products.length > 0);
  assert.ok(Array.isArray(farmers) && farmers.length > 0);

  const allIds = [...products, ...farmers].map((r) => r.id);
  assert.equal(new Set(allIds).size, allIds.length, "All product and farmer IDs must be unique");

  const farmerNames = farmers.map((f) => f.name.trim());
  assert.ok(farmerNames.every((name) => name.length > 0), "Every farmer must have a non-empty name");
  const normalizedNames = farmerNames.map((name) => name.toLowerCase());
  assert.equal(
    new Set(normalizedNames).size,
    normalizedNames.length,
    "Farmer names must be unique across all farmers records"
  );

  const f1 = farmers.find((f) => f.id === "f1");
  const f11 = farmers.find((f) => f.id === "f11");
  assert.equal(f1.name, "Ravi Kumar");
  assert.notEqual(f11.name, f1.name);

  const farmerNameSet = new Set(farmerNames);
  for (const product of products) {
    assert.ok(
      farmerNameSet.has(product.farmer),
      `Product ${product.id} references unknown farmer "${product.farmer}"`
    );
  }

  vm.runInContext("renderFarmers()", context);
  assert.equal(farmerGrid.children.length, farmers.length);
});

test("farmerdashboard.html pins Chart.js CDN URL with SHA-384 SRI and anonymous CORS", () => {
  const dashboardHtml = readFileSync("farmerdashboard.html", "utf8");
  const chartTagMatch = dashboardHtml.match(/<script\b[^>]*chart\.js[^>]*>\s*<\/script>/i);
  assert.ok(chartTagMatch, "farmerdashboard.html must contain a Chart.js <script> tag");

  const chartTag = chartTagMatch[0];
  const srcMatch = chartTag.match(/\bsrc="([^"]+)"/i);
  const integrityMatch = chartTag.match(/\bintegrity="([^"]+)"/i);
  const crossoriginMatch = chartTag.match(/\bcrossorigin="([^"]+)"/i);
  const referrerPolicyMatch = chartTag.match(/\breferrerpolicy="([^"]+)"/i);

  assert.ok(srcMatch, "Chart.js <script> must have a src attribute");
  assert.match(
    srcMatch[1],
    /^https:\/\/cdn\.jsdelivr\.net\/npm\/chart\.js@\d+\.\d+\.\d+\/dist\/chart\.umd\.min\.js$/,
    `Chart.js src must be version-pinned: ${srcMatch[1]}`
  );
  assert.ok(integrityMatch, "Chart.js <script> must have an integrity attribute");
  assert.match(
    integrityMatch[1],
    /^sha384-[A-Za-z0-9+/]{64}$/,
    `Chart.js integrity must be a valid sha384 digest: ${integrityMatch[1]}`
  );
  assert.equal(crossoriginMatch && crossoriginMatch[1], "anonymous");
  assert.equal(referrerPolicyMatch && referrerPolicyMatch[1], "no-referrer");

  for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");
    for (const match of html.matchAll(/<script\b[^>]*\bsrc="https?:\/\/[^"]+"[^>]*>/gi)) {
      const tag = match[0];
      assert.match(tag, /\bintegrity="sha384-[A-Za-z0-9+/]{64}"/i, `${file} external script missing sha384 integrity`);
      assert.match(tag, /\bcrossorigin="anonymous"/i, `${file} external script missing crossorigin="anonymous"`);
    }
  }
});

test("farmerdashboard.html Weekly Profit dynamically matches the 7-day sales array", () => {
  const dashboardHtml = readFileSync("farmerdashboard.html", "utf8");
  const staticProfitMatch = dashboardHtml.match(/<p\b[^>]*\bid="weekly-profit"[^>]*>([^<]+)<\/p>/i);
  assert.ok(staticProfitMatch, 'farmerdashboard.html must include <p id="weekly-profit">');

  const weeklyProfitEl = new FakeElement("p", "weekly-profit");
  weeklyProfitEl.textContent = "₹99,999";
  const canvas = new FakeElement("canvas", "profitChart");
  const fallback = new FakeElement("p", "chart-fallback");
  fallback.hidden = false;
  const saveBtn = new FakeElement("button", "save-stock-btn");

  const chartConfigs = [];
  function MockChart(_ctx, config) {
    chartConfigs.push(config);
  }

  const localStorage = createStorage();
  const { document, window: win } = createDom({
    "weekly-profit": weeklyProfitEl,
    profitChart: canvas,
    "chart-fallback": fallback,
    "save-stock-btn": saveBtn,
  });

  const context = vm.createContext({
    console,
    localStorage,
    document,
    window: win,
    Chart: MockChart,
    alert() {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  });

  const script = extractInlineScript("farmerdashboard.html");
  vm.runInContext(script, context, { filename: "farmerdashboard.html" });
  document.dispatch("DOMContentLoaded");

  assert.equal(chartConfigs.length, 1);
  const chartLabels = chartConfigs[0].data.labels;
  const chartData = chartConfigs[0].data.datasets[0].data;
  assert.equal(chartLabels.length, 7);
  assert.equal(chartData.length, 7);

  const expectedSum = chartData.reduce((sum, val) => sum + val, 0);
  const expectedFormatted = `₹${expectedSum.toLocaleString("en-IN")}`;

  assert.equal(expectedSum, 3450);
  assert.equal(staticProfitMatch[1].trim(), expectedFormatted);
  assert.equal(weeklyProfitEl.textContent, expectedFormatted);
  assert.equal(canvas.hidden, false);
  assert.equal(fallback.hidden, true);

  // Confirm dynamic recomputation for custom 7-day values
  const customTotal = vm.runInContext("renderWeeklyProfit([100, 200, 300, 400, 500, 600, 700])", context);
  assert.equal(customTotal, 2800);
  assert.equal(weeklyProfitEl.textContent, "₹2,800");
  assert.equal(vm.runInContext("calculateWeeklyProfit([10, NaN, null, 20])", context), 30);
});

function loadDashboard(initial = {}, timers = {}) {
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

  const weeklyProfitEl = new FakeElement("p", "weekly-profit");
  weeklyProfitEl.textContent = "₹0";
  const canvas = new FakeElement("canvas", "profitChart");
  const fallback = new FakeElement("p", "chart-fallback");
  fallback.hidden = true;
  const saveBtn = new FakeElement("button", "save-stock-btn");

  const localStorage = createStorage(initial);
  const notice = new FakeElement("p", "stock-notice");
  const { document, window: win } = createDom({
    "produce-list": item,
    "stock-notice": notice,
    "weekly-profit": weeklyProfitEl,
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
    ...timers,
  });

  const script = extractInlineScript("farmerdashboard.html");
  vm.runInContext(script, context, { filename: "farmerdashboard.html" });
  return { context, document, localStorage, qtySpan, incBtn, decBtn, saveBtn, alerts,
           weeklyProfitEl, canvas, fallback, notice };
}

test("dashboard keeps invalid stock intact and loads the chart fallback independently", () => {
  const { context, document, localStorage, qtySpan, incBtn, saveBtn, alerts,
          weeklyProfitEl, canvas, fallback, notice } = loadDashboard({ produceStock: "{corrupt" });
  document.dispatch("DOMContentLoaded");

  assert.equal(qtySpan.textContent, "120");
  assert.equal(weeklyProfitEl.textContent, "₹3,450");
  assert.equal(canvas.hidden, true);
  assert.equal(fallback.hidden, false);
  assert.match(fallback.textContent, /Mon 320.*Sun 460/);

  localStorage.setItem("produceStock", JSON.stringify({ "Tomatoes 🍅": "not-a-number" }));
  vm.runInContext("loadStock()", context);
  assert.equal(qtySpan.textContent, "120");
  saveBtn.dispatch("click");
  assert.match(notice.textContent, /reload/i);
  assert.equal(JSON.parse(localStorage.getItem("produceStock"))["Tomatoes 🍅"], "not-a-number");
  assert.equal(alerts.length, 0);
  localStorage.removeItem("produceStock");
  saveBtn.dispatch("click");
  assert.equal(localStorage.getItem("produceStock"), null);

  incBtn.dispatch("pointerdown");
  incBtn.dispatch("pointerup");
  incBtn.dispatch("click");
  assert.equal(qtySpan.textContent, "121");

  saveBtn.dispatch("click");
  assert.deepEqual(JSON.parse(localStorage.getItem("produceStock")), { "Tomatoes 🍅": "121 kg" });
  assert.match(alerts[0], /saved/i);
});

test("a failed inventory read requires a successful reload before saving", () => {
  const old = JSON.stringify({ "Tomatoes 🍅": "9 kg" });
  const { document, localStorage, qtySpan, incBtn, saveBtn, alerts, notice } =
    loadDashboard({ produceStock: old });
  const read = localStorage.getItem;
  localStorage.getItem = () => {
    localStorage.getItem = read;
    throw new Error("read failure");
  };
  document.dispatch("DOMContentLoaded");
  assert.match(notice.textContent, /reload/i);
  assert.equal(incBtn.disabled, true);
  saveBtn.dispatch("click");
  assert.equal(read("produceStock"), old);
  assert.equal(alerts.length, 0);
  assert.equal(qtySpan.textContent, "9");
  incBtn.dispatch("click");
  const write = localStorage.setItem;
  localStorage.setItem = () => { throw new Error("full"); };
  saveBtn.dispatch("click");
  assert.equal(read("produceStock"), old);
  assert.equal(alerts.length, 0);
  localStorage.setItem = write;
  saveBtn.dispatch("click");
  assert.equal(JSON.parse(read("produceStock"))["Tomatoes 🍅"], "10 kg");
  assert.equal(alerts.length, 1);
  const newer = JSON.stringify({ "Tomatoes 🍅": "25 kg" });
  write("produceStock", newer);
  saveBtn.dispatch("click");
  assert.equal(read("produceStock"), newer);
  assert.equal(alerts.length, 1);
});

test("stock adjustments work on either side of the hold threshold and stop on release", () => {
  for (const [ms, steps] of [[100, 1], [349, 1], [350, 1], [400, 1], [449, 1], [450, 2], [650, 4]]) {
    let delay, repeat;
    const { document, incBtn, decBtn, qtySpan } = loadDashboard({}, {
      setTimeout(fn, after) { delay = { fn, after }; return 1; },
      setInterval(fn, every) { repeat = { fn, every }; return 2; },
      clearTimeout() { delay = null; }, clearInterval() { repeat = null; },
    });
    document.dispatch("DOMContentLoaded");
    for (const button of [incBtn, decBtn]) {
      button.dispatch("pointerdown");
      if (ms >= delay.after) {
        delay.fn();
        for (let t = delay.after + repeat.every; t <= ms; t += repeat.every) repeat.fn();
      }
      button.dispatch("pointerup");
      button.dispatch("click");
      assert.equal(Number(qtySpan.textContent), button === incBtn ? 120 + steps : 120, ms + "ms");
      assert.ok(!delay && !repeat);
    }
  }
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

test("an old pending-order button cannot initiate a refund after payment in another tab", () => {
  for (const notify of [true, false]) {
    const pending = { id: "A", items: [{ id: "p1", qty: 1 }], status: "Pending" };
    const list = new FakeElement("div", "order-list");
    const ctx = loadAppContext({
      elements: { "order-list": list },
      storageInitial: { orders: JSON.stringify([pending]) },
    });
    ctx.document.dispatch("DOMContentLoaded");
    const stale = list.querySelector("button");
    const paid = JSON.stringify([{ ...pending, status: "Paid", paidAt: Date.now() }]);
    ctx.localStorage.setItem("orders", paid);
    if (notify) {
      ctx.window.dispatch("storage", { key: "orders" });
      assert.match(list.textContent, /Cancel and refund/);
    }
    stale.dispatch("click");
    assert.equal(ctx.localStorage.getItem("orders"), paid);
    assert.match(ctx.alerts.at(-1), /review/i);
    assert.match(list.textContent, /Cancel and refund/);
    list.querySelector("button").dispatch("click");
    assert.equal(ctx.context.getOrders()[0].status, "Cancelled");
    assert.match(ctx.alerts.at(-1), /refunded/i);
    ctx.localStorage.clear();
    ctx.window.dispatch("storage", { key: null });
    assert.match(list.textContent, /No orders/);
  }
});

test("remove unavailable products individually and retain the other items and checkout ID", () => {
  const good = { id: "p1", qty: 2, note: "keep" };
  const items = [{ id: "gone", qty: 1 }, { id: "missing", qty: 3 }, good];
  const list = new FakeElement("div", "cart-items");
  const checkout = new FakeElement("button", "checkout-btn");
  const total = new FakeElement("span", "cart-total");
  const ctx = loadAppContext({
    elements: { "cart-items": list, "cart-total": total, "checkout-btn": checkout },
    storageInitial: { cart: JSON.stringify({ items, checkoutId: "pending" }) },
  });
  ctx.document.dispatch("DOMContentLoaded");
  assert.match(list.textContent, /Unavailable item \(gone\)/);
  assert.equal(total.textContent, "80.00");
  assert.equal(checkout.disabled, true);
  list.querySelector("button").dispatch("click");
  assert.deepEqual(JSON.parse(ctx.localStorage.getItem("cart")), { items: items.slice(1), checkoutId: "pending" });
  assert.equal(checkout.disabled, true);
  list.querySelector("button").dispatch("click");
  assert.deepEqual(JSON.parse(ctx.localStorage.getItem("cart")), { items: [good], checkoutId: "pending" });
  assert.equal(checkout.disabled, false);
  assert.equal(ctx.localStorage.getItem("orders"), null);
});

test("an unavailable cart row cannot delete changed or malformed data", () => {
  const list = new FakeElement("div", "cart-items");
  const original = JSON.stringify([{ id: "gone", qty: 1 }]);
  const ctx = loadAppContext({
    elements: { "cart-items": list, "cart-total": new FakeElement("span") },
    storageInitial: { cart: original },
  });
  for (const next of [[{ id: "gone", qty: 2 }], [{ id: "gone", qty: 1 }, null]]) {
    ctx.localStorage.setItem("cart", original);
    ctx.context.renderCart();
    const stale = list.querySelector("button");
    assert.doesNotMatch(list.textContent, /empty/i);
    ctx.localStorage.setItem("cart", JSON.stringify(next));
    stale.dispatch("click");
    assert.equal(ctx.localStorage.getItem("cart"), JSON.stringify(next));
  }
  ctx.localStorage.setItem("cart", original);
  ctx.context.renderCart();
  list.querySelector("button").dispatch("click");
  assert.match(list.textContent, /empty/i);
  ctx.context.addToCart("p1");
  assert.deepEqual(JSON.parse(ctx.localStorage.getItem("cart")), [{ id: "p1", qty: 1 }]);
});

test("payments read the shared history only after acquiring the order lock", () => {
  const pending = ["A", "B"].map(id => ({
    id, status: "Pending", items: [{ id: "p1", qty: 1 }], total: 40,
  }));
  const storage = createStorage({ orders: JSON.stringify(pending) });
  const queue = [];
  const locks = { request(name, run) {
    return new Promise(resolve => queue.push({ name, execute: () => resolve(run()) }));
  } };
  const pages = pending.map(order => loadPaymentContext({
    search: "?orderId=" + order.id,
    extraGlobals: { localStorage: storage, navigator: { locks } },
  }));
  pages.forEach(page => page.payBtn.dispatch("click"));
  assert.equal(queue.length, 2);
  assert.equal(queue[0].name, queue[1].name);
  assert.deepEqual(JSON.parse(storage.getItem("orders")), pending);
  queue[1].execute();
  queue[0].execute();
  const statuses = JSON.parse(storage.getItem("orders")).map(row => row.status);
  assert.deepEqual(statuses, ["Paid", "Paid"]);
  for (const page of pages) assert.equal(page.window.location.href, "delivery.html");
});

test("a failed lock cannot report payment success or change an order", async () => {
  const orders = [{ id: "A", status: "Pending", items: [{ id: "p1", qty: 1 }] }];
  const locks = { request: () => Promise.reject(new Error("unavailable")) };
  const page = loadPaymentContext({ orders, extraGlobals: { navigator: { locks } } });
  page.payBtn.dispatch("click");
  await Promise.resolve();
  assert.match(page.alerts.at(-1), /coordinate/);
  assert.equal(page.localStorage.getItem("orders"), JSON.stringify(orders));
});

test("restoring products in another order resumes only an identical checkout", () => {
  const items = [{ id: "p1", qty: 1 }, { id: "p2", qty: 1 }];
  const orders = JSON.stringify([{ id: "retry", status: "Pending", items, total: 160 }]);
  const cart = JSON.stringify({ items, checkoutId: "retry" });
  const ctx = loadAppContext({ storageInitial: { cart, orders } });
  ctx.context.changeCartQty("p1", -1);
  ctx.context.addToCart("p10"); // same price but a different product
  ctx.context.checkout();
  assert.equal(ctx.window.location.href, "");
  ctx.context.changeCartQty("p10", -1);
  ctx.context.addToCart("p1");
  ctx.context.checkout();
  assert.equal(ctx.window.location.href, "payment.html?orderId=retry");
  assert.equal(ctx.localStorage.getItem("cart"), "[]");
  assert.equal(ctx.localStorage.getItem("orders"), orders);
});

test("Pay Now is disabled until the requested pending order is available", () => {
  const order = { id: "A", status: "Pending", items: [{ id: "p1", qty: 1 }] };
  for (const orders of [[], [{ ...order, id: "B" }], [{ ...order, status: "Paid" }]]) {
    const page = loadPaymentContext({ orders, search: "?orderId=A" });
    assert.equal(page.payBtn.disabled, true);
    assert.match(page.payBtn.textContent, /No pending/);
    page.localStorage.setItem("orders", JSON.stringify([order]));
    page.window.dispatch("storage", { key: "orders" });
    assert.equal(page.payBtn.disabled, false);
    assert.equal(page.cartTotalEl.textContent, "₹40.00");
    page.localStorage.setItem("orders", JSON.stringify([{ ...order, id: "B" }]));
    page.window.dispatch("storage", { key: "orders" });
    assert.equal(page.payBtn.disabled, true);
    assert.equal(page.cartTotalEl.textContent, "₹0.00");
  }
});
