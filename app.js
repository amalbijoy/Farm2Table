/* 
  Farm2Table Demo Frontend
  - Uses localStorage for cart & order persistence
  - Sample data for products & farmers
  - Delivery status and payment are mocked
*/

const products = [
  { id: "p1", title: "Tomatoes (250gm)", price: 40, farmer: "Ravi Kumar", category: "vegetable", image:"images/tomatoes.jpg" },
  { id: "p2", title: "Fresh Mangoes (1kg)", price: 120, farmer: "Meera Devi", category: "fruit", image:"images/mangoes.jpg" },
  { id: "p3", title: "Cow Milk (1L)", price: 60, farmer: "Suresh", category: "other", image:"images/milk.jpg" },
  { id: "p4", title: "Brown Rice (5kg)", price: 450, farmer: "Anita Sharma", category: "other", image:"images/brownrice.jpg" },
  { id: "p5", title: "Honey (250ml)", price: 500, farmer: "Vineet", category: "other", image:"images/honey.jpg"},
  { id: "p6", title: "Bananas (12pcs)", price: 60, farmer: "Ajay Sharma", category: "fruit", image:"images/bananas.jpg"},
  { id: "p7", title: "Grapes (250gm)", price: 100, farmer: "Santosh Ram", category: "fruit", image:"images/grapes.jpg"},
  { id: "p8", title: "Apples (5pcs)", price: 100, farmer : "Satvik", category: "fruit", image:"images/apples.jpg" },
  { id: "p19", title: "Watermelon (1pc)", price: 80, farmer : "Amal", category: "fruit", image:"images/watermelon.jpg" },
  { id: "p9", title: "Fresh Carrots (250gm)", price: 30, farmer: "Ashok", category: "vegetable", image:"images/carrots.jpg"},
  { id: "p10", title: "beetroot (250gm)", price: 40, farmer: "Ravi Kumar", category: "vegetable", image:"images/beetroot.jpg"},
  { id: "p11", title: "Fresh potatoes (250gm)", price: 35, farmer: "Kiran", category: "vegetable", image: "images/potatoes.jpg"},
  { id: "p12", title: "Capsicum (250gm)", price: 40, farmer: "Teja", category: "vegetable", image:"images/capsicum.jpg"},
  { id: "p13", title: "Spinach (1 bunch)", price: 35, farmer: "Amal", category: "vegetable", image: "images/spinach.jpg"},
  { id: "p14", title: "Cauliflower (1 pc)", price: 40, farmer: "Satvik", category:"vegetable", image: "images/cauliflower.jpg"},
  { id: "p15", title: "Cucumber (250gm)", price: 30, farmer: "Santosh Ram", category: "vegetable", image: "images/cucumber.jpg"},
  { id: "p16", title: "Oranges (250gm)", price: 50, farmer: "Karan", category:"fruit", image:"images/oranges.jpg"},
  { id: "p17", title: "Pineapple (1pc)", price: 50, farmer: "Karan", category: "fruit", image: "images/pineapples.jpg"},
  { id: "p18", title: "Strawberries (250gm)", price: 80, farmer: "Teja", category: "fruit", image: "images/strawberries.jpg"},
];

const farmers = [
  { id: "f1", name: "Ravi Kumar", location: "Kolar", status: "(Verified)", description: "3rd generation farmer specializing organic vegetables. Certified organic farm with sustainable farming practices.", rating:"4.8" },
  { id: "f2", name: "Meera Devi", location: "Belagavi", status: "", description:"Sustainable farming advocate growing traditional crops and millets using natural methods.", rating:"4.7" },
  { id: "f3", name: "Suresh", location: "Mandya", status: "(Verified)", description:"Multi-crop farmer with expertise in seasonal fruits and vegetables. Known for premium quality produce.", rating:"4.5" },
  { id: "f4", name: "Anita Sharma", location: "Mysuru", status: "(Verified)", description:"Family-owned dairy farm operated by a 4th generation farmer. Emphasizes animal welfare and uses renewable energy sources.", rating:"4.2"  },
  { id: "f5", name: "Vineet", location: "warangal", status:"(Verified)", description:"Experienced grain farmer specializing in non-GMO wheat. Implements crop rotation and soil health management techniques.", rating:"3.5" },
  { id: "f6", name: "Ajay Sharma", location: "chennai", status:"(Verified)", description:"1st generation farmer growing specialty herbs and medicinal plants. Practices water conservation and natural pest control methods.",rating:"3.9" },
  { id: "f7", name: "Santosh Ram", location: "tirupati", status:"(Verified)", description:"5th generation farmer raising grass-fed cattle. Maintains rotational grazing and regenerative soil practices for sustainability.", rating:"4.1" },
  { id: "f8", name: "Satvik", location: "hyderabad", status:"(Verified)", description:"Organic berry farmer with over 20 years of experience. Certified organic with emphasis on minimal chemical inputs and biodiversity.", rating:"5.0" },
  { id: "f9", name: "Amal", location: "punjab", status:"(Verified)", description:"Technology-driven farmer cultivating high-value vegetables hydroponically. Focused on resource efficiency and reducing environmental footprint.",rating:"4.2" },
  { id: "f10", name: "Ashok", location: "delhi", status:"(Verified)", description:"Small-scale poultry farmer specializing in free-range eggs. Adheres to ethical husbandry and eco-friendly waste recycling programs.", rating:"3.6" },
  { id: "f11", name: "Ramesh Reddy", location: "hyderabad", status:"", description:"3rd generation rice farmer embracing traditional and modern techniques. Focuses on water-efficient irrigation and soil fertility preservation.",rating:"3.8" },
  { id: "f12", name: "Kiran", location: "mysuru", status:"", description:"Long-standing vineyard owner specializing in organic wines. Uses cover crops and natural pest management to enhance terroir.", rating:"3.0" },
  { id: "f13", name: "Teja", location: "kolar", status:"(Verified)", description:"2nd generation orchard farmer cultivating exotic fruits. Practices integrated pest management and organic fertilization methods.", rating:"4.0" },
  { id: "f14", name: "Karan", location: "chennai", status:"", description:"Family-operated vegetable farm with a focus on community-supported agriculture. Certified organic with strong emphasis on local food systems and sustainability.",rating:"4.5" },
];

// Temporary selected quantities (not yet in cart)
const selectedQty = {}; // key = product id, value = qty

// Safe parsing & normalization helpers
function readStoredValue(key) {
  const raw = localStorage.getItem(key);
  return raw === null ? [] : JSON.parse(raw);
}

function toPositiveInt(value) {
  let num = NaN;
  if (typeof value === "number") {
    num = value;
  } else if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    num = Number(value.trim());
  }
  return Number.isInteger(num) && num >= 1 ? num : null;
}

function sanitizeCartItems(items) {
  if (!Array.isArray(items)) return [];
  const valid = [];
  items.forEach(item => {
    if (!item || typeof item !== "object" || typeof item.id !== "string") return;
    const qty = toPositiveInt(item.qty);
    if (qty === null) return;
    valid.push({ id: item.id, qty });
  });
  return valid;
}

function findProduct(id) {
  return products.find(pr => pr.id === id);
}

function calculateItemsTotal(items) {
  let totalPaise = 0;
  sanitizeCartItems(items).forEach(item => {
    const product = findProduct(item.id);
    if (!product) return;
    totalPaise += Math.round(product.price * 100) * item.qty;
  });
  return totalPaise / 100;
}

function calculateOrderTotal(order) {
  if (order && typeof order.total === "number" && Number.isFinite(order.total) && order.total >= 0) {
    return Math.round(order.total * 100) / 100;
  }
  return calculateItemsTotal(order ? order.items : []);
}

let orderIdCounter = 0;

function generateOrderId(existingOrders) {
  const existingIds = new Set(
    Array.isArray(existingOrders)
      ? existingOrders.map(o => (o && typeof o.id === "string" ? o.id : "")).filter(Boolean)
      : []
  );

  let candidate = "";
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    candidate = crypto.randomUUID();
  }
  if (!candidate || existingIds.has(candidate)) {
    do {
      orderIdCounter += 1;
      const randomPart = Math.random().toString(36).slice(2, 8);
      candidate = `order-${Date.now()}-${orderIdCounter}-${randomPart}`;
    } while (existingIds.has(candidate));
  }
  return candidate;
}

// History is a single storage value. Never discard rows or item fields while
// preparing to update an unrelated order. Legacy orders may lack an ID or total.
function validateOrders(orders) {
  if (!Array.isArray(orders)) throw new Error("Invalid order history");
  const ids = new Set();
  for (const order of orders) {
    if (!order || typeof order.status !== "string" || !order.status.trim() ||
        !Array.isArray(order.items) ||
        order.items.some(item => !item || typeof item.id !== "string" ||
          !item.id.trim() || toPositiveInt(item.qty) === null) ||
        (order.id !== undefined && !Number.isFinite(order.id) &&
          (typeof order.id !== "string" || !order.id.trim())) ||
        (order.total !== undefined && (!Number.isFinite(order.total) || order.total < 0)) ||
        (order.paidAt !== undefined && (!Number.isSafeInteger(order.paidAt) || order.paidAt < 0))) {
      throw new Error("Invalid stored order");
    }
    if (order.id !== undefined) {
      const id = String(order.id);
      if (ids.has(id)) throw new Error("Duplicate order ID");
      ids.add(id);
    }
  }
}

function serializeOrderItems(items) {
  return JSON.stringify(sanitizeCartItems(items));
}

// A removed and re-added product can occupy a different row on retry.
// Keep duplicates and quantities significant, and leave display order intact.
function checkoutItemsKey(items) {
  return JSON.stringify(sanitizeCartItems(items).map(item => [item.id, item.qty]).sort());
}

function createLegacyOrderSnapshot(order, index, orders) {
  // Legacy rows can share the same items and price. Keep all identifying
  // fields, and only trust an ambiguous index while history is unchanged.
  const key = JSON.stringify(order);
  const duplicates = orders.filter(row => JSON.stringify(row) === key).length;
  return { index, key, history: duplicates > 1 ? JSON.stringify(orders) : null };
}

function findOrderIndexById(orders, orderId) {
  if (!Array.isArray(orders) || typeof orderId !== "string" || orderId.trim() === "") {
    return -1;
  }
  return orders.findIndex(o => o && o.id === orderId);
}

function findLegacyOrderIndex(orders, snapshot) {
  if (!Array.isArray(orders) || !snapshot) return -1;
  if (snapshot.history !== null) {
    return JSON.stringify(orders) === snapshot.history ? snapshot.index : -1;
  }
  let match = -1;
  for (let i = 0; i < orders.length; i++) {
    if (JSON.stringify(orders[i]) !== snapshot.key) continue;
    if (match !== -1) return -1;
    match = i;
  }
  return match;
}

function getPendingOrderIndex(orders) {
  for (let i = orders.length - 1; i >= 0; i--) {
    if (orders[i] && orders[i].status === "Pending") return i;
  }
  return -1;
}

function formatCurrency(amount) {
  const safe = typeof amount === "number" && Number.isFinite(amount) ? amount : 0;
  return safe.toFixed(2);
}

function createQtyControls(labelPrefix, qtyValue, qtyId, onDecrease, onIncrease) {
  const controls = document.createElement("div");
  controls.className = "qty-controls";

  const decBtn = document.createElement("button");
  decBtn.type = "button";
  decBtn.className = "qty-btn";
  decBtn.textContent = "−";
  decBtn.setAttribute("aria-label", `Decrease quantity for ${labelPrefix}`);
  decBtn.addEventListener("click", onDecrease);

  const qtySpan = document.createElement("span");
  qtySpan.className = "qty";
  qtySpan.id = qtyId;
  qtySpan.textContent = String(qtyValue);

  const incBtn = document.createElement("button");
  incBtn.type = "button";
  incBtn.className = "qty-btn";
  incBtn.textContent = "+";
  incBtn.setAttribute("aria-label", `Increase quantity for ${labelPrefix}`);
  incBtn.addEventListener("click", onIncrease);

  controls.appendChild(decBtn);
  controls.appendChild(qtySpan);
  controls.appendChild(incBtn);
  return controls;
}

// Display may omit a damaged row. Edits and checkout must retain every row.
function readStoredCart() {
  const value = readStoredValue("cart");
  if (Array.isArray(value)) return { items: value };
  if (value && Array.isArray(value.items)) {
    const { checkoutId, retiredCheckoutId } = value;
    if (typeof checkoutId === "string" && checkoutId.trim() && retiredCheckoutId === undefined) return value;
    if (typeof retiredCheckoutId === "string" && retiredCheckoutId.trim() && checkoutId === undefined) return value;
  }
  throw new Error("Invalid stored cart");
}

function validatedCartItems(items, allowUnavailable = false) {
  const ids = new Set();
  return items.map(item => {
    const qty = toPositiveInt(item?.qty);
    if (!Number.isSafeInteger(qty) || typeof item?.id !== "string" || !item.id.trim() ||
        ids.has(item.id) || (!allowUnavailable && !findProduct(item.id))) {
      throw new Error("Invalid stored cart item");
    }
    ids.add(item.id);
    return { ...item, qty };
  });
}

function readCartState(allowUnavailable = false) {
  const cart = readStoredCart();
  return { ...cart, items: validatedCartItems(cart.items, allowUnavailable) };
}

function getCart() {
  try {
    return sanitizeCartItems(readStoredCart().items);
  } catch {
    return [];
  }
}

function saveCart(cart, state = {}, allowUnavailable = false) {
  const items = validatedCartItems(cart, allowUnavailable);
  const staged = state.checkoutId || state.retiredCheckoutId;
  localStorage.setItem("cart", JSON.stringify(staged ? { ...state, items } : items));
}

// An empty fallback is safe for rendering only. Never write it back over
// existing items or a pending checkout ID when storage is unavailable.
function editCart(change, allowUnavailable = false) {
  let state;
  try {
    state = readCartState(allowUnavailable);
  } catch {
    alert("Could not read the cart. Remove unavailable items on the cart page or check browser storage.");
    return null;
  }
  const updated = change(state.items);
  if (!updated) return null;
  try {
    if (state.checkoutId) {
      const prior = readOrders().find(order => order.id === state.checkoutId);
      if (prior && (prior.status === "Paid" || prior.status === "Delivered")) {
        // Another tab may have finished payment after the cart clear failed.
        // Editing now starts a separate purchase that still requires review.
        state = { retiredCheckoutId: state.checkoutId };
      }
    }
    saveCart(updated, state, allowUnavailable);
  } catch {
    alert("Could not save the cart. Check browser storage and try again.");
    return null;
  }
  updateCartCount();
  return updated;
}

function adjustCartItem(id, step, allowNew) {
  return editCart(cart => {
    const item = cart.find(i => i.id === id);
    if (!item) {
      if (!allowNew || step <= 0 || !findProduct(id)) return null;
      cart.push({ id, qty: step });
    } else {
      item.qty += step;
      if (item.qty <= 0) return cart.filter(i => i.id !== id);
    }
    return cart;
  });
}

// The entire history is stored under one key. Hold the same origin-wide
// lock across each synchronous read, validation and write, including checkout.
function withOrderLock(change) {
  const key = "farm2table-orders";
  const unavailable = () => {
    alert("Could not coordinate orders between tabs. Check browser storage and try again.");
    return false;
  };
  try {
    if (navigator.locks) {
      return navigator.locks.request(key, change).catch(unavailable);
    }
    // On origins without Web Locks, overlapping IndexedDB readwrite
    // transactions on the same store are exclusive. Orders stay in localStorage.
    const request = indexedDB.open(key, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("lock");
    request.onerror = unavailable;
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction("lock", "readwrite");
        tx.onabort = unavailable;
        tx.objectStore("lock").get(key).onsuccess = () => change();
      } catch {
        unavailable();
      } finally {
        db.close();
      }
    };
  } catch {
    unavailable();
  }
}

function readOrders() {
  const orders = readStoredValue("orders");
  validateOrders(orders);
  for (const order of orders) {
    if (typeof order.id === "number") order.id = String(order.id);
  }
  return orders;
}

function getOrders() {
  // Rendering can fall back to an empty view. Checkout must stop on a read error.
  try {
    return readOrders();
  } catch {
    return [];
  }
}

function saveOrders(orders) {
  validateOrders(orders);
  localStorage.setItem("orders", JSON.stringify(orders));
}

// Update cart count everywhere
function updateCartCount() {
  const count = getCart().reduce((sum, item) => {
    return findProduct(item.id) ? sum + item.qty : sum;
  }, 0);
  document.querySelectorAll("#cart-count").forEach(el => {
    el.textContent = String(count);
  });
}

// Render products on Home page
function renderProducts() {
  const vegGrid = document.getElementById("veg-grid");
  const fruitGrid = document.getElementById("fruit-grid");
  const otherGrid = document.getElementById("other-grid");

  if (!vegGrid || !fruitGrid || !otherGrid) return;

  vegGrid.textContent = "";
  fruitGrid.textContent = "";
  otherGrid.textContent = "";

  products.forEach(p => {
    if (!selectedQty[p.id]) selectedQty[p.id] = 1;

    const el = document.createElement("div");
    el.className = "card product-card";

    const img = document.createElement("img");
    img.src = p.image;
    img.alt = p.title;
    img.className = "product-img";

    const title = document.createElement("h3");
    title.textContent = p.title;

    const price = document.createElement("div");
    price.className = "price";
    price.textContent = `₹${p.price}`;

    const farmer = document.createElement("div");
    farmer.className = "small";
    farmer.textContent = `by ${p.farmer}`;

    const controls = createQtyControls(
      p.title,
      selectedQty[p.id],
      `qty-${p.id}`,
      () => adjustSelectedQty(p.id, -1),
      () => adjustSelectedQty(p.id, 1)
    );

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn primary";
    addBtn.textContent = "Add to Cart";
    addBtn.addEventListener("click", () => addSelectedToCart(p.id));

    el.appendChild(img);
    el.appendChild(title);
    el.appendChild(price);
    el.appendChild(farmer);
    el.appendChild(controls);
    el.appendChild(addBtn);

    if (p.category === "vegetable") vegGrid.appendChild(el);
    else if (p.category === "fruit") fruitGrid.appendChild(el);
    else otherGrid.appendChild(el);
  });
}

// Render farmers
function renderFarmers() {
  const grid = document.getElementById("farmer-grid");
  if (!grid) return;
  grid.textContent = "";
  farmers.forEach(f => {
    const el = document.createElement("div");
    el.className = "card";

    const heading = document.createElement("h3");
    heading.textContent = `${f.name} `;

    const meta = document.createElement("small");
    meta.className = "small-font1";
    meta.textContent = `${f.status ? f.status + " " : ""}⭐${f.rating}`;
    heading.appendChild(meta);

    const location = document.createElement("div");
    location.textContent = `📍 ${f.location}`;

    const desc = document.createElement("p");
    desc.className = "farmer-desc";
    desc.textContent = f.description;

    el.appendChild(heading);
    el.appendChild(location);
    el.appendChild(desc);
    grid.appendChild(el);
  });
}

// Add to cart
function addToCart(id) {
  if (!findProduct(id)) return;
  const qtyField = document.getElementById(`qty-${id}`);
  const rawQty = qtyField ? (qtyField.value !== undefined ? qtyField.value : qtyField.textContent) : "";
  const qty = toPositiveInt(rawQty) || 1;

  adjustCartItem(id, qty, true);
}

// Remember exactly which products and quantities the customer has seen.
let displayedCart = null;
let cartNeedsReview = false;

function renderCart() {
  const list = document.getElementById("cart-items");
  const totalEl = document.getElementById("cart-total");
  if (!list || !totalEl) return;

  const cart = getCart();
  const checkoutButton = document.getElementById("checkout-btn");
  if (checkoutButton) checkoutButton.disabled = cart.some(item => !findProduct(item.id));
  displayedCart = serializeOrderItems(cart);
  list.textContent = "";
  if (cart.length === 0) {
    const empty = document.createElement("div");
    empty.textContent = "Your cart is empty.";
    list.appendChild(empty);
    totalEl.textContent = "0.00";
    return;
  }

  let totalPaise = 0;
  cart.forEach(item => {
    const p = findProduct(item.id);
    if (!p) {
      const row = document.createElement("div");
      row.className = "cart-item";
      row.textContent = `Unavailable item (${item.id}) × ${item.qty}. Excluded from total. `;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn secondary small";
      remove.textContent = "Remove unavailable item";
      remove.addEventListener("click", () => {
        // Only this explicit action may edit a cart with unknown products.
        // Never remove an item the customer has not reviewed.
        editCart(items => {
          if (serializeOrderItems(items) !== serializeOrderItems(cart)) {
            alert("Your cart changed. Review the current items before removing anything.");
            return null;
          }
          return items.filter(entry => entry.id !== item.id);
        }, true);
        renderCart();
      });
      row.appendChild(remove);
      list.appendChild(row);
      return;
    }
    const lineTotalPaise = Math.round(p.price * 100) * item.qty;
    totalPaise += lineTotalPaise;

    const el = document.createElement("div");
    el.className = "cart-item";

    const info = document.createElement("div");
    info.className = "cart-info";

    const title = document.createElement("span");
    title.className = "title";
    title.textContent = p.title;

    const controls = createQtyControls(
      p.title,
      item.qty,
      `cart-qty-${item.id}`,
      () => changeCartQty(item.id, -1),
      () => changeCartQty(item.id, 1)
    );

    const lineTotalEl = document.createElement("span");
    lineTotalEl.className = "line-total";
    lineTotalEl.textContent = `₹${formatCurrency(lineTotalPaise / 100)}`;

    info.appendChild(title);
    info.appendChild(controls);
    info.appendChild(lineTotalEl);
    el.appendChild(info);
    list.appendChild(el);
  });
  totalEl.textContent = formatCurrency(totalPaise / 100);
}

// Changing cart quantity
function changeCartQty(id, delta) {
  if (typeof delta !== "number" || !Number.isFinite(delta)) return;
  const step = Math.trunc(delta);
  if (step === 0) return;

  if (adjustCartItem(id, step, false)) renderCart();
}

// Adjusting selected quantity
function adjustSelectedQty(id, delta) {
  if (!findProduct(id)) return;
  if (typeof delta !== "number" || !Number.isFinite(delta)) return;
  const step = Math.trunc(delta);
  if (step === 0) return;

  const current = toPositiveInt(selectedQty[id]) || 1;
  selectedQty[id] = Math.max(1, current + step);
  const span = document.getElementById(`qty-${id}`);
  if (span) span.textContent = String(selectedQty[id]);
}

// Adding selected quantity to cart
function addSelectedToCart(id) {
  if (!findProduct(id)) return;
  const qty = toPositiveInt(selectedQty[id]) || 1;
  adjustCartItem(id, qty, true);
}

// Remove from cart
function removeFromCart(id) {
  const updated = editCart(cart => {
    const remaining = cart.filter(item => item.id !== id);
    return remaining.length === cart.length ? null : remaining;
  });
  if (updated) renderCart();
}

// Change quantity
function changeQty(id, delta) {
  if (typeof delta !== "number" || !Number.isFinite(delta)) return;
  const step = Math.trunc(delta);
  if (step === 0) return;

  const cart = adjustCartItem(id, step, true);
  if (!cart) return;

  // Update qty display in product grid if present
  const qtySpan = document.getElementById(`qty-${id}`);
  if (qtySpan) {
    const updatedItem = cart.find(i => i.id === id);
    const displayQty = updatedItem ? updatedItem.qty : 1;
    selectedQty[id] = displayQty;
    qtySpan.textContent = String(displayQty);
  }

  // Refresh cart page if we're on it
  if (document.getElementById("cart-items")) {
    renderCart();
  }
}

// Keep the checkout ID with the cart until both writes finish. A retry after
// a reload can then reuse the exact order, even if clearing the cart failed.
function checkout() {
  const cart = readCartState();
  const items = cart.items;
  // The storage event may still be queued when the user clicks Checkout.
  if (cartNeedsReview || (displayedCart !== null && displayedCart !== serializeOrderItems(items))) {
    renderCart();
    updateCartCount();
    cartNeedsReview = false;
    alert("Your cart changed. Review the updated items and total before checking out again.");
    return;
  }
  if (!items.length) {
    alert("Cart is empty");
    return;
  }

  const orders = readOrders();
  if (cart.retiredCheckoutId) {
    // Keep the review step after reload and exclude the retired ID.
    const checkoutId = generateOrderId([...orders, { id: cart.retiredCheckoutId }]);
    localStorage.setItem("cart", JSON.stringify({ items, checkoutId }));
    alert("The previous checkout has ended. Review your cart and check out again to place a new order.");
    return;
  }
  const total = calculateItemsTotal(items);
  const orderId = cart.checkoutId || generateOrderId(orders);
  if (!cart.checkoutId) {
    localStorage.setItem("cart", JSON.stringify({ items: cart.items, checkoutId: orderId }));
  }

  const existing = orders.find(order => order.id === orderId);
  if (!existing) {
    orders.push({ id: orderId, items, total, status: "Pending" });
    saveOrders(orders);
  } else if (existing.status === "Cancelled") {
    // Clearing the cart may have failed after the order was saved. Retire
    // only its checkout ID and require a new click before making a purchase.
    saveCart(cart.items);
    renderCart();
    updateCartCount();
    alert("The previous order was cancelled. Review your cart and check out again to place a new order.");
    return;
  } else if (existing.status !== "Pending" || calculateOrderTotal(existing) !== total ||
             checkoutItemsKey(existing.items) !== checkoutItemsKey(items)) {
    alert(existing.status === "Pending"
      ? "Your cart differs from the pending order. Restore the original items or cancel that order first."
      : "This order has changed. Review your orders and cart before continuing.");
    return;
  }

  saveCart([]);
  updateCartCount();
  window.location.href = "payment.html?orderId=" + encodeURIComponent(orderId);
}

function setupCheckout() {
  const btn = document.getElementById("checkout-btn");
  window.addEventListener("storage", event => {
    if (event.key !== "cart" && event.key !== null) return;
    updateCartCount();
    if (!btn) return;
    const previous = displayedCart;
    renderCart();
    if (displayedCart !== previous) cartNeedsReview = true;
  });
  if (!btn) return;
  btn.addEventListener("click", () => withOrderLock(() => {
    try {
      checkout();
    } catch {
      alert("Checkout could not finish. Check browser storage and retry with the same cart.");
    }
  }));
}

const CANCELLATION_WINDOW_MS = 4 * 60 * 60 * 1000;

function cancellationBlock(order) {
  if (order.status === "Pending") return null;
  if (order.status !== "Paid") return "This order has already been processed.";
  const elapsed = Date.now() - order.paidAt;
  if (!Number.isSafeInteger(order.paidAt) || elapsed < 0) {
    return "Cancellation unavailable because the payment time cannot be verified.";
  }
  if (elapsed > CANCELLATION_WINDOW_MS) return "The 4-hour cancellation window has closed.";
  return null;
}

// Render delivery status
function renderOrders() {
  const list = document.getElementById("order-list");
  if (!list) return;
  let orders;
  try {
    orders = readOrders();
  } catch {
    list.textContent = "Could not read your order history. Check browser storage and try again.";
    return;
  }

  list.textContent = "";
  if (orders.length === 0) {
    const empty = document.createElement("div");
    empty.textContent = "No orders yet.";
    list.appendChild(empty);
    return;
  }

  orders.forEach((order, index) => {
    const el = document.createElement("div");
    el.className = "card";

    const heading = document.createElement("h3");
    heading.textContent = order.id ? `Order ${order.id}` : `Order #${index + 1}`;

    const statusLine = document.createElement("p");
    statusLine.textContent = "Status: ";
    const statusStrong = document.createElement("strong");
    statusStrong.textContent = order.status;
    statusLine.appendChild(statusStrong);

    const itemsLine = document.createElement("p");
    const itemsText = order.items.map(i => {
      const p = findProduct(i.id);
      const label = p ? p.title : `Unknown item (${i.id})`;
      return `${label} × ${i.qty}`;
    }).join(", ");
    itemsLine.textContent = `Items: ${itemsText || "None"}`;

    const totalLine = document.createElement("p");
    totalLine.textContent = `Total: ₹${formatCurrency(calculateOrderTotal(order))}`;

    el.appendChild(heading);
    el.appendChild(statusLine);
    el.appendChild(itemsLine);
    el.appendChild(totalLine);

    const blocked = cancellationBlock(order);
    if (order.status === "Pending" || order.status === "Paid") {
      const note = document.createElement("div");
      note.className = "cancellation-statement";
      note.textContent = blocked || (order.status === "Paid"
        ? "You can cancel within 4 hours of payment."
        : "You can cancel this unpaid order before payment.");
      el.appendChild(note);
    }

    if (!blocked) {
      const actions = document.createElement("div");
      actions.className = "right-align";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn secondary small";
      cancelBtn.textContent = order.status === "Paid" ? "Cancel and refund" : "Cancel Order";
      cancelBtn.addEventListener("click", () => withOrderLock(() => {
        if (order.id) {
          cancelOrder(order.id, order);
        } else {
          cancelLegacyOrder(createLegacyOrderSnapshot(order, index, orders));
        }
      }));

      actions.appendChild(cancelBtn);
      el.appendChild(actions);
    }

    list.appendChild(el);
  });
}

// Check the current status and time again, even if the page was left open.
function cancelStoredOrder(findIndex) {
  let orders;
  try {
    orders = readOrders();
  } catch {
    alert("Could not read your orders. Check browser storage and try again.");
    return;
  }
  const index = findIndex(orders);
  const order = orders[index];
  if (!order) {
    renderOrders();
    alert("The order changed or is no longer available. Review your updated orders.");
    return;
  }
  const blocked = cancellationBlock(order);
  if (blocked) {
    renderOrders();
    alert(blocked);
    return;
  }

  const paid = order.status === "Paid";
  order.status = "Cancelled";
  try {
    saveOrders(orders);
  } catch {
    alert("Cancellation could not be saved. Check browser storage and try again.");
    return;
  }
  renderOrders();
  const label = order.id || "#" + (index + 1);
  alert("Order " + label + " has been cancelled." + (paid ? " The mock payment was refunded." : ""));
}

function cancelOrder(orderId, displayedOrder) {
  cancelStoredOrder(orders => {
    const index = findOrderIndexById(orders, orderId);
    // The storage event may still be queued when a user clicks Cancel.
    if (displayedOrder && JSON.stringify(orders[index]) !== JSON.stringify(displayedOrder)) return -1;
    return index;
  });
}

function cancelLegacyOrder(snapshot) {
  cancelStoredOrder(orders => findLegacyOrderIndex(orders, snapshot));
}

// Clear up delivery history
function clearDeliveredOrders() {
  let orders;
  let before;
  try {
    orders = readOrders();
    before = orders.length;
    const removable = o => o.status === "Delivered" || o.status === "Cancelled";
    if (orders.some(o => o.id && removable(o))) {
      const cart = readStoredCart();
      if (cart.checkoutId && orders.some(o => o.id === cart.checkoutId && removable(o))) {
        // Retire the active ID before its history disappears. A failed cart
        // write must leave the original order available for a safe retry.
        localStorage.setItem("cart", JSON.stringify({
          items: cart.items, retiredCheckoutId: cart.checkoutId,
        }));
      }
    }
    orders = orders.filter(o => !removable(o));
    saveOrders(orders);
  } catch {
    alert("Order history could not be cleared. Check browser storage and try again.");
    return;
  }
  renderOrders();
  alert(`Removed ${before - orders.length} delivered/cancelled order(s) from history.`);
}

// Run relevant renderers per page
if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    updateCartCount();
    renderProducts();
    renderFarmers();
    renderCart();
    setupCheckout();
    renderOrders();
    if (document.getElementById("order-list")) {
      window.addEventListener("storage", event => {
        if (event.key === "orders" || event.key === null) renderOrders();
      });
    }

    const clearBtn = document.getElementById("clear-orders-btn");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => withOrderLock(clearDeliveredOrders));
    }
  });
}
