'use strict';
/**
 * End-to-end API test. Start MariaDB/MySQL + backend first, then:
 *   npm test            (BASE_URL defaults to http://127.0.0.1:5100)
 * The history auto-delete check backdates one delivered order directly in
 * the test database, using DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME
 * (same variables as the backend; backend/.env is loaded when present).
 * Exits non-zero if any check fails.
 */
require('dotenv').config();
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5100';
let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`  FAIL  ${name} ${detail}`);
  }
}

async function api(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = {};
  try { json = await res.json(); } catch (e) { /* non-JSON */ }
  return { status: res.status, json };
}

async function backdateOrder(orderId, days) {
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'karan_royal_b2b',
  });
  try {
    await conn.query(
      `UPDATE orders SET placed_at = DATE_SUB(NOW(), INTERVAL ? DAY),
         delivered_at = DATE_SUB(NOW(), INTERVAL ? DAY),
         updated_at = DATE_SUB(NOW(), INTERVAL ? DAY)
       WHERE id = ?`,
      [days, days, days, orderId]
    );
  } finally {
    await conn.end();
  }
}

async function main() {
  console.log(`E2E against ${BASE}\n`);

  // Health + settings
  let r = await api('GET', '/api/health');
  check('GET /api/health', r.status === 200 && r.json.db === 'ok', JSON.stringify(r.json));
  r = await api('GET', '/api/settings/public');
  const s = r.json.settings || {};
  check('public settings company', s.company_name === 'Karan Royal Foods Private Limited');
  check('public settings phone/upi', s.phone === '8057905851' && s.upi_id === '8057905851@ptyes');
  check('public settings owner/start_year', s.owner_name === 'Vipin Kumar' && Number(s.start_year) === 2027);
  check('payment toggles cash+upi on, online off',
    Number(s.payment_cash_enabled) === 1 && Number(s.payment_upi_enabled) === 1 && Number(s.payment_online_enabled) === 0);
  check('one minimum order Rs.500 for all products, no bulk minimums, history 30 days',
    Number(s.min_order_amount) === 500 && Number(s.history_auto_delete_days) === 30
    && !('min_order_bulk_2kg' in s) && !('min_order_bulk_3kg' in s), JSON.stringify(s));
  check('godown settings present with Utrawali coordinates',
    !!s.godown_name && Number(s.godown_latitude) > 28 && Number(s.godown_latitude) < 29
    && Number(s.godown_longitude) > 77 && Number(s.godown_longitude) < 78);

  // Products
  r = await api('GET', '/api/products?limit=500');
  const products = r.json.products || [];
  check('GET /api/products returns exactly 171 seeded products', r.json.total === 171 && products.length === 171,
    `total=${r.json.total} len=${products.length}`);
  const find = (name, pack) => products.find((p) => p.name === name && p.pack_size === pack);
  check('key products exist (Atta 45kg, Ghee 15kg, Mawa 15kg, Sarso 15kg)',
    !!find('Atta (Whole Wheat Flour)', '45 kg') && !!find('Desi Ghee', '15 kg')
    && !!find('Mawa', '15 kg') && !!find('Sarso Oil (Mustard Oil)', '15 kg'));
  check('every product has an /images/products/<slug>.png image_url',
    products.every((p) => /^\/images\/products\/[a-z0-9-]+\.png$/.test(p.image_url || '')),
    JSON.stringify(products.filter((p) => !p.image_url).slice(0, 3)));
  check('image slug matches product name',
    find('Desi Ghee', '1 kg').image_url === '/images/products/desi-ghee.png'
    && find('Atta (Whole Wheat Flour)', '5 kg').image_url === '/images/products/atta-whole-wheat-flour.png'
    && find('Matha / Chaas', '500 ml').image_url === '/images/products/matha-chaas.png');
  const imgRes = await fetch(BASE + '/images/products/desi-ghee.png');
  check('product image served by static public folder',
    imgRes.status === 200 && (imgRes.headers.get('content-type') || '').includes('image/png'));
  r = await api('GET', '/api/products/categories');
  const catTotal = (r.json.categories || []).reduce((sum, c) => sum + c.count, 0);
  check('categories sum to 171', catTotal === 171, `sum=${catTotal}`);
  r = await api('GET', '/api/products?search=ghee&limit=50');
  check('product search ghee (incl. dealer 1 Quintal pack)', (r.json.products || []).length === 8);
  r = await api('GET', '/api/products?category=Dairy&limit=100');
  check('product category Dairy = 27', r.json.total === 27, `total=${r.json.total}`);
  r = await api('GET', '/api/products?page=2&limit=10');
  check('product pagination', r.json.products.length === 10 && r.json.page === 2 && r.json.totalPages === 18);

  // Sections: computed from pack_weight_kg (<5 small, 5-50 high, >=100 dealer)
  const sectionCount = (name) => products.filter((p) => p.section === name).length;
  check('every product has a computed section (small 83, high 59, dealer 29)',
    products.every((p) => ['small', 'high', 'dealer'].includes(p.section))
    && sectionCount('small') === 83 && sectionCount('high') === 59 && sectionCount('dealer') === 29,
    `small=${sectionCount('small')} high=${sectionCount('high')} dealer=${sectionCount('dealer')}`);
  check('section matches pack weight (1kg small, 25kg high, 100kg dealer)',
    find('Choker (Wheat Bran)', '1 kg').section === 'small'
    && find('Choker (Wheat Bran)', '25 kg').section === 'high'
    && find('Choker (Wheat Bran)', '1 Quintal (100 kg)').section === 'dealer'
    && find('Atta (Whole Wheat Flour)', '10 Ton (10000 kg)').section === 'dealer');
  r = await api('GET', '/api/products?section=dealer&limit=500');
  check('?section=dealer returns only 29 dealer packs, all >= 100 kg',
    r.json.total === 29 && r.json.products.every((p) => p.section === 'dealer' && p.pack_weight_kg >= 100),
    `total=${r.json.total}`);
  r = await api('GET', '/api/products?section=small&limit=500');
  check('?section=small returns 83 packs under 5 kg',
    r.json.total === 83 && r.json.products.every((p) => p.section === 'small' && p.pack_weight_kg < 5),
    `total=${r.json.total}`);
  r = await api('GET', '/api/products?section=high&limit=500');
  check('?section=high returns 59 packs of 5-50 kg',
    r.json.total === 59 && r.json.products.every((p) => p.section === 'high' && p.pack_weight_kg >= 5 && p.pack_weight_kg < 100),
    `total=${r.json.total}`);
  r = await api('GET', '/api/products?section=bogus');
  check('invalid section rejected 400', r.status === 400, `status=${r.status}`);
  r = await api('GET', `/api/products?category=${encodeURIComponent('Pashu Aahar')}&limit=500`);
  check('Pashu Aahar category = 36 (29 shop packs + 7 dealer packs)', r.json.total === 36, `total=${r.json.total}`);
  r = await api('GET', '/api/products?category=Water&limit=50');
  check('Water category = 3 distilled water packs (1L/5L/20L)',
    r.json.total === 3
    && find('Distilled Water', '1 L').price === 40
    && find('Distilled Water', '5 L').price === 150
    && find('Distilled Water', '20 L').price === 450, `total=${r.json.total}`);
  check('pashu + water + dealer key products with photo slugs',
    find('Sarso Khal (Mustard Cake)', '50 kg').price === 1475
    && find('Pashu Aahar Pellets', '10 Ton (10000 kg)').price === 200000
    && find('Sarso Oil (Mustard Oil)', '200 L Drum').pack_weight_kg === 200
    && find('Atta (Whole Wheat Flour)', '1 Quintal (100 kg)').price === 3900
    && find('Atta (Whole Wheat Flour)', '10 Ton (10000 kg)').price === 355000
    && find('Choker (Wheat Bran)', '1 kg').image_url === '/images/products/choker-wheat-bran.png'
    && find('Bhusa (Wheat Straw)', '25 kg').image_url === '/images/products/bhusa-wheat-straw.png'
    && find('Distilled Water', '20 L').image_url === '/images/products/distilled-water.png');

  // Auth: demo logins
  const login = async (identifier, password) =>
    api('POST', '/api/auth/login', { body: { email: identifier, password } });
  r = await login('owner@karanroyal.in', 'Owner@123');
  check('owner login', r.status === 200 && r.json.user.role === 'owner');
  const ownerToken = r.json.token;
  r = await login('client@gmail.com', 'Client@123');
  check('client login (Gupta Kirana Store)',
    r.status === 200 && r.json.user.role === 'client' && r.json.user.shop_name === 'Gupta Kirana Store');
  const clientToken = r.json.token;
  const clientId = r.json.user.id;
  r = await api('POST', '/api/auth/login', { body: { mobile: '9876543210', password: 'Client@123' } });
  check('client login by mobile', r.status === 200 && !!r.json.token);
  r = await login('delivery@gmail.com', 'Delivery@123');
  check('delivery login', r.status === 200 && r.json.user.role === 'delivery');
  const deliveryToken = r.json.token;
  r = await login('client@gmail.com', 'WrongPassword');
  check('wrong password rejected 401', r.status === 401);
  r = await api('GET', '/api/auth/me', { token: clientToken });
  check('GET /api/auth/me', r.status === 200 && r.json.user.email === 'client@gmail.com');
  check('last_login_at recorded on login', !!r.json.user.last_login_at);
  r = await api('GET', '/api/auth/me');
  check('me without token 401', r.status === 401);
  r = await api('GET', '/api/auth/profile', { token: clientToken });
  check('GET /api/auth/profile', r.status === 200 && r.json.user.id === clientId);
  r = await api('PUT', '/api/auth/profile', { token: clientToken, body: { city: 'Bulandshahr', area: 'Utrawali' } });
  check('PUT /api/auth/profile', r.status === 200 && r.json.user.city === 'Bulandshahr');
  r = await api('PUT', '/api/auth/preferences', {
    token: clientToken, body: { language: 'en', notifications: false, privacy: { share_location: true } },
  });
  check('PUT preferences (language/notifications/privacy)',
    r.status === 200 && r.json.preferences.language === 'en'
    && r.json.preferences.notifications === false
    && r.json.preferences.privacy.share_location === true, JSON.stringify(r.json));
  r = await api('PUT', '/api/auth/preferences', { token: clientToken, body: { notifications: true } });
  check('preferences update keeps other values', r.json.preferences.language === 'en' && r.json.preferences.notifications === true);
  r = await api('GET', '/api/auth/devices', { token: clientToken });
  check('GET devices lists login sessions', r.status === 200 && (r.json.devices || []).length >= 1
    && !!r.json.devices[0].last_seen_at);
  r = await api('GET', '/api/owner/dashboard', { token: clientToken });
  check('client blocked from owner API 403', r.status === 403);

  // Register + change password + OTP + forgot/reset
  const stamp = Date.now();
  const newMobile = `9${String(stamp).slice(-9)}`;
  r = await api('POST', '/api/auth/register', {
    body: {
      name: 'Test Shop Owner', email: `test${stamp}@example.com`, mobile: newMobile,
      password: 'Test@123', shop_name: 'Test General Store', address: 'Main Road',
      area: 'Utrawali', city: 'Bulandshahr', pincode: '245409',
    },
  });
  check('register new client', r.status === 201 && r.json.user.role === 'client');
  let testToken = r.json.token;
  r = await api('POST', '/api/auth/register', {
    body: { name: 'Dup', email: 'client@gmail.com', mobile: '9000000001', password: 'Test@123' },
  });
  check('duplicate register 409', r.status === 409);
  r = await api('POST', '/api/auth/register', {
    body: { name: 'Fake Owner', email: `fake${stamp}@example.com`, password: 'Test@123', role: 'owner' },
  });
  check('self-register as owner blocked 403', r.status === 403);
  r = await api('POST', '/api/auth/change-password', {
    token: testToken, body: { current_password: 'Wrong@123', new_password: 'Changed@123' },
  });
  check('change-password wrong current rejected', r.status === 401);
  r = await api('POST', '/api/auth/change-password', {
    token: testToken, body: { current_password: 'Test@123', new_password: 'Changed@123' },
  });
  check('change-password works', r.status === 200);
  r = await login(`test${stamp}@example.com`, 'Changed@123');
  check('login with changed password', r.status === 200);
  testToken = r.json.token;

  r = await api('POST', '/api/auth/otp/request', { body: { mobile: '9876543210' } });
  check('OTP request returns demo_otp', r.status === 200 && !!r.json.demo_otp);
  const demoOtp = r.json.demo_otp;
  r = await api('POST', '/api/auth/otp/verify', { body: { mobile: '9876543210', otp: '000000' } });
  check('wrong OTP rejected', r.status === 401);
  r = await api('POST', '/api/auth/otp/verify', { body: { mobile: '9876543210', otp: demoOtp } });
  check('OTP verify logs client in', r.status === 200 && r.json.user.email === 'client@gmail.com');

  r = await api('POST', '/api/auth/forgot-password', { body: { email: `test${stamp}@example.com` } });
  check('forgot-password returns demo_reset_token', r.status === 200 && !!r.json.demo_reset_token);
  const resetToken = r.json.demo_reset_token;
  r = await api('POST', '/api/auth/reset-password', { body: { token: resetToken, password: 'NewTest@123' } });
  check('reset-password works', r.status === 200);
  r = await login(`test${stamp}@example.com`, 'NewTest@123');
  check('login with reset password', r.status === 200);
  testToken = r.json.token;

  // Addresses CRUD + default
  r = await api('GET', '/api/addresses', { token: clientToken });
  const originalDefault = (r.json.addresses || []).find((a) => Number(a.is_default) === 1);
  r = await api('POST', '/api/addresses', {
    token: clientToken,
    body: {
      label: `Shop ${stamp}`, address: 'Main Market, Aurangabad Road', area: 'Utrawali',
      city: 'Bulandshahr', pincode: '245409', latitude: 28.406, longitude: 77.85, is_default: false,
    },
  });
  check('create address', r.status === 201 && r.json.address.label === `Shop ${stamp}`);
  const addr1 = r.json.address;
  r = await api('POST', '/api/addresses', {
    token: clientToken,
    body: { label: 'Godown side', address: 'Second address', area: 'Utrawali', city: 'Bulandshahr', pincode: '245409' },
  });
  const addr2 = r.json.address;
  check('create second address', r.status === 201 && !!addr2.id);
  r = await api('POST', `/api/addresses/${addr2.id}/default`, { token: clientToken, body: {} });
  check('set default address', r.status === 200 && Number(r.json.address.is_default) === 1);
  r = await api('PUT', `/api/addresses/${addr1.id}`, { token: clientToken, body: { area: 'Aurangabad Road' } });
  check('update address', r.status === 200 && r.json.address.area === 'Aurangabad Road');
  r = await api('GET', '/api/addresses', { token: testToken });
  check('addresses are per user (test user sees only own)',
    (r.json.addresses || []).every((a) => a.id !== addr1.id && a.id !== addr2.id));
  r = await api('DELETE', `/api/addresses/${addr2.id}`, { token: clientToken });
  check('delete address', r.status === 200 && r.json.deleted === true);
  r = await api('DELETE', `/api/addresses/${addr1.id}`, { token: clientToken });
  check('delete second address', r.status === 200);
  if (originalDefault) {
    await api('POST', `/api/addresses/${originalDefault.id}/default`, { token: clientToken, body: {} });
  }

  // Cart: per-user, persistent, save for later
  const ghee500 = find('Desi Ghee', '500 g');
  const salt = find('Salt', '1 kg');
  await api('DELETE', '/api/cart', { token: clientToken });
  r = await api('GET', '/api/cart', { token: testToken });
  check('new user cart is empty', r.status === 200 && (r.json.items || []).length === 0);
  r = await api('POST', '/api/cart/items', { token: clientToken, body: { product_id: ghee500.id, quantity: 1 } });
  check('add to cart', r.status === 201 && r.json.item.quantity === 1
    && r.json.item.product.image_url === '/images/products/desi-ghee.png'
    && !!r.json.item.added_at, JSON.stringify(r.json.item));
  r = await api('POST', '/api/cart/items', { token: clientToken, body: { product_id: ghee500.id, quantity: 1 } });
  check('adding same product upserts quantity', r.json.item.quantity === 2);
  const cartItemId = r.json.item.id;
  r = await api('GET', '/api/cart', { token: clientToken });
  check('cart persists across requests with totals',
    r.json.items.length === 1 && r.json.subtotal === 660 && r.json.meets_minimum === true);
  r = await api('GET', '/api/cart', { token: testToken });
  check('cart is per user (other user still empty)', (r.json.items || []).length === 0);
  r = await api('PUT', `/api/cart/items/${cartItemId}`, { token: clientToken, body: { saved_for_later: true } });
  check('save for later', r.status === 200 && r.json.item.saved_for_later === true
    && r.json.cart.subtotal === 0 && r.json.cart.saved_items.length === 1);
  r = await api('PUT', `/api/cart/items/${cartItemId}`, {
    token: clientToken, body: { saved_for_later: false, quantity: 1 },
  });
  check('move back to cart + set quantity', r.json.item.quantity === 1 && r.json.item.saved_for_later === false);
  r = await api('POST', '/api/cart/items', { token: clientToken, body: { product_id: salt.id, quantity: 2 } });
  check('add second cart product', r.status === 201 && r.json.cart.items.length === 2);
  r = await api('DELETE', `/api/cart/items/${cartItemId}`, { token: clientToken });
  check('delete cart item', r.status === 200 && r.json.cart.items.length === 1);
  r = await api('DELETE', '/api/cart', { token: clientToken });
  check('clear cart', r.status === 200 && r.json.cart.items.length === 0);

  // Shop minimum-order rule: Rs.500 for shop packs (dealer is separate)
  const atta5 = find('Atta (Whole Wheat Flour)', '5 kg');
  const atta25 = find('Atta (Whole Wheat Flour)', '25 kg');
  const besan5 = find('Besan (Gram Flour)', '5 kg');
  const ghee1 = find('Desi Ghee', '1 kg');
  const sugar5 = find('Sugar', '5 kg');

  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: { items: [{ product_id: salt.id, quantity: 1 }], payment_method: 'cash' },
  });
  check('order below Rs.500 rejected', r.status === 400 && r.json.min_order_required === 500, JSON.stringify(r.json));
  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: { items: [{ product_id: besan5.id, quantity: 1 }], payment_method: 'cash' },
  });
  check('Rs.400 order with 5kg pack rejected at Rs.500 minimum (no bulk rule)',
    r.status === 400 && r.json.min_order_required === 500 && r.json.order_total === 400);
  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: { items: [{ product_id: atta5.id, quantity: 1 }], payment_method: 'cash' },
  });
  check('Rs.210 order with 5kg pack rejected at Rs.500 minimum',
    r.status === 400 && r.json.min_order_required === 500);

  // A 2.5 kg pack at Rs.600: accepted now that bulk minimums are gone.
  r = await api('POST', '/api/owner/products', {
    token: ownerToken,
    body: { name: `E2E Bulk Test ${stamp}`, category: 'Test', pack_size: '2.5 kg', pack_weight_kg: 2.5, price: 600, mrp: 720 },
  });
  check('owner creates product', r.status === 201);
  const bulkProduct = r.json.product;
  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: { items: [{ product_id: bulkProduct.id, quantity: 1 }], payment_method: 'cash' },
  });
  check('Rs.600 order with 2.5kg pack accepted (bulk minimum removed)',
    r.status === 201 && r.json.order.total === 600, JSON.stringify(r.json));
  const orderBulk = r.json.order;
  r = await api('POST', `/api/orders/${orderBulk.id}/cancel`, { token: clientToken, body: {} });
  check('cancel without reason rejected', r.status === 400 && /reason/i.test(r.json.message));
  r = await api('POST', `/api/orders/${orderBulk.id}/cancel`, {
    token: clientToken, body: { reason: 'Ordered by mistake' },
  });
  check('cancel with reason works and stores reason',
    r.status === 200 && r.json.order.status === 'cancelled'
    && r.json.order.cancel_reason === 'Ordered by mistake'
    && (r.json.order.timeline || []).some((t) => t.status === 'cancelled'));

  // Dealer option is separate: dealer bulk orders start at Rs.5,000.
  // 1 Quintal Atta (Rs.3900) is below the dealer minimum; 2 Quintal works.
  const attaQuintal = find('Atta (Whole Wheat Flour)', '1 Quintal (100 kg)');
  check('dealer product has rating + per-quintal rate',
    attaQuintal.rating >= 4.2 && attaQuintal.price_per_quintal === 3900
    && attaQuintal.upi_offer_price === Math.round(3900 * 0.98), JSON.stringify(attaQuintal));
  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: { items: [{ product_id: attaQuintal.id, quantity: 1 }], payment_method: 'cash', order_type: 'dealer' },
  });
  check('dealer order below Rs.5,000 rejected',
    r.status === 400 && r.json.min_order_required === 5000 && r.json.order_type === 'dealer',
    JSON.stringify(r.json));
  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: { items: [{ product_id: attaQuintal.id, quantity: 2 }], payment_method: 'upi', order_type: 'dealer' },
  });
  check('dealer order Rs.7,800 accepted with 2% UPI discount (total Rs.7,644)',
    r.status === 201 && r.json.order.order_type === 'dealer'
    && r.json.order.subtotal === 7800 && r.json.order.discount_amount === 156
    && r.json.order.total === 7644, JSON.stringify(r.json));
  const dealerOrderId = r.json.order.id;
  r = await api('POST', `/api/orders/${dealerOrderId}/cancel`, {
    token: clientToken, body: { reason: 'Ordered by mistake' },
  });
  check('dealer pack order cancelled with reason (cleanup)',
    r.status === 200 && r.json.order.status === 'cancelled');

  // Exactly Rs.500 with big packs: 195 (Maida 5kg) + 215 (Sugar 5kg) + 90 (Kishmish 250g)
  const maida5 = find('Maida', '5 kg');
  const kishmish = find('Kishmish (Raisins)', '250 g');
  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: {
      items: [
        { product_id: maida5.id, quantity: 1 },
        { product_id: sugar5.id, quantity: 1 },
        { product_id: kishmish.id, quantity: 1 },
      ],
      payment_method: 'cash',
    },
  });
  check('exactly Rs.500 order with 5kg packs accepted',
    r.status === 201 && r.json.order.total === 500, JSON.stringify(r.json));
  const orderExact = r.json.order;
  r = await api('DELETE', `/api/orders/${orderExact.id}`, { token: clientToken });
  check('client cannot delete a placed order', r.status === 400);
  r = await api('POST', `/api/orders/${orderExact.id}/hide`, { token: clientToken, body: {} });
  check('client cannot hide a placed order', r.status === 400);
  r = await api('PUT', `/api/owner/orders/${orderExact.id}/status`, { token: ownerToken, body: { status: 'confirmed' } });
  check('owner confirms exact-500 order', r.status === 200 && r.json.order.status === 'confirmed');
  r = await api('DELETE', `/api/orders/${orderExact.id}`, { token: clientToken });
  check('client deletes a confirmed order from own history', r.status === 200 && r.json.deleted === true);
  r = await api('GET', '/api/orders/my?limit=100', { token: clientToken });
  check('deleted order absent from my orders', !(r.json.orders || []).some((o) => o.id === orderExact.id));
  r = await api('GET', `/api/owner/orders/${orderExact.id}`, { token: ownerToken });
  check('owner still sees client-deleted order', r.status === 200 && r.json.order.id === orderExact.id);

  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: { items: [{ product_id: ghee500.id, quantity: 2 }], payment_method: 'online' },
  });
  check('online payment rejected while disabled', r.status === 400 && /disabled/i.test(r.json.message));

  // Valid orders
  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: {
      items: [
        { product_id: atta25.id, quantity: 2 },
        { product_id: ghee1.id, quantity: 1 },
        { product_id: sugar5.id, quantity: 1 },
      ],
      payment_method: 'cash', address: 'Gupta Kirana Store, Main Market',
      area: 'Utrawali', city: 'Bulandshahr', pincode: '245409',
      latitude: 28.406, longitude: 77.85,
    },
  });
  check('valid bulk cash order placed', r.status === 201 && r.json.order.status === 'placed',
    JSON.stringify(r.json));
  const order1 = r.json.order;
  check('order total computed server-side', order1 && order1.total === 1000 * 2 + 640 + 215, `total=${order1 && order1.total}`);
  check('client receives delivery OTP', !!(order1 && order1.delivery_otp && order1.otp === order1.delivery_otp));
  check('order detail has timeline, price and delivery details',
    (order1.timeline || []).length === 1 && order1.timeline[0].status === 'placed'
    && order1.price_details.total === order1.total
    && order1.delivery_details.address.includes('Main Market')
    && order1.items.every((i) => !!i.image_url));

  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: { items: [{ product_id: ghee500.id, quantity: 2 }], payment_method: 'upi' },
  });
  check('valid UPI order placed with upi_id', r.status === 201 && r.json.upi_id === '8057905851@ptyes');
  const order2 = r.json.order;

  r = await api('GET', '/api/orders/my?limit=100', { token: clientToken });
  check('GET /api/orders/my contains new orders',
    (r.json.orders || []).some((o) => o.id === order1.id) && r.json.orders.some((o) => o.id === order2.id));
  r = await api('GET', '/api/orders/my?search=ghee&limit=100', { token: clientToken });
  check('my orders search by product name', (r.json.orders || []).some((o) => o.id === order2.id));
  r = await api('GET', '/api/orders/my?status=placed&limit=100', { token: clientToken });
  check('my orders filter by status',
    (r.json.orders || []).every((o) => o.status === 'placed')
    && r.json.orders.some((o) => o.id === order1.id));
  r = await api('GET', `/api/orders/${order1.id}`, { token: clientToken });
  check('GET /api/orders/:id with items', r.status === 200 && r.json.order.items.length === 3);
  r = await api('GET', `/api/orders/${order1.id}/tracking`, { token: clientToken });
  check('tracking before dispatch has godown and shop',
    r.status === 200 && r.json.tracking.status === 'placed'
    && !!r.json.tracking.godown.name && r.json.tracking.godown.lat > 28
    && !!r.json.tracking.shop.name && r.json.tracking.shop.lat === 28.406
    && r.json.tracking.distance_km > 0 && r.json.tracking.eta_minutes > 0,
    JSON.stringify(r.json.tracking));

  // Messages
  r = await api('POST', '/api/messages', { token: clientToken, body: { body: 'Please send the atta tomorrow morning.' } });
  check('client sends message', r.status === 201);
  r = await api('GET', `/api/owner/messages/${clientId}`, { token: ownerToken });
  check('owner reads client thread', (r.json.messages || []).length >= 1);
  r = await api('POST', `/api/owner/messages/${clientId}`, { token: ownerToken, body: { body: 'Sure, it will be delivered tomorrow morning.' } });
  check('owner replies', r.status === 201 && r.json.message.sender_role === 'owner');
  r = await api('GET', '/api/messages', { token: clientToken });
  check('client sees owner reply', (r.json.messages || []).some((m) => m.sender_role === 'owner'));
  r = await api('GET', '/api/owner/messages', { token: ownerToken });
  check('owner message threads list', (r.json.threads || []).some((t) => t.client_id === clientId));

  // Owner operations
  r = await api('GET', '/api/owner/dashboard', { token: ownerToken });
  const dash = r.json.dashboard || {};
  check('owner dashboard', r.status === 200 && dash.total_products >= 171 && dash.total_orders >= 2);
  check('dashboard client counts',
    dash.clients_total >= 2 && dash.clients_logged_in_today >= 1 && dash.clients_active_7d >= 1,
    JSON.stringify({ t: dash.clients_total, today: dash.clients_logged_in_today, w: dash.clients_active_7d }));
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  check('dashboard monthly_sales last 12 months shape',
    Array.isArray(dash.monthly_sales) && dash.monthly_sales.length === 12
    && dash.monthly_sales[11].month === thisMonth
    && /^[A-Z][a-z]{2} \d{4}$/.test(dash.monthly_sales[11].label)
    && dash.monthly_sales[11].sales > 0 && dash.monthly_sales[11].orders >= 1,
    JSON.stringify(dash.monthly_sales && dash.monthly_sales[11]));
  check('dashboard counts by status',
    !!dash.counts_by_status && dash.counts_by_status.placed >= 1
    && typeof dash.counts_by_status.delivered === 'number');
  r = await api('GET', '/api/owner/orders?status=placed', { token: ownerToken });
  check('owner orders filter', (r.json.orders || []).some((o) => o.id === order1.id));
  r = await api('GET', '/api/owner/clients', { token: ownerToken });
  check('owner clients list with order counts',
    (r.json.clients || []).some((c) => c.shop_name === 'Gupta Kirana Store' && c.total_orders >= 2));
  r = await api('GET', '/api/owner/delivery-partners', { token: ownerToken });
  check('owner delivery partners list', (r.json.delivery_partners || []).length >= 1);
  const partnerId = r.json.delivery_partners[0].id;

  r = await api('PUT', `/api/owner/orders/${order1.id}/status`, { token: ownerToken, body: { status: 'confirmed' } });
  check('owner confirms order', r.status === 200 && r.json.order.status === 'confirmed');
  r = await api('PUT', `/api/owner/orders/${order1.id}/status`, { token: ownerToken, body: { status: 'preparing' } });
  check('owner marks preparing', r.status === 200 && r.json.order.status === 'preparing'
    && (r.json.order.timeline || []).map((t) => t.status).join(',') === 'placed,confirmed,preparing');
  r = await api('GET', '/api/owner/production-summary', { token: ownerToken });
  check('production summary includes Atta 25kg x2',
    (r.json.items || []).some((i) => i.name.includes('Atta') && i.pack_size === '25 kg' && i.total_quantity >= 2),
    JSON.stringify(r.json.items));
  r = await api('POST', `/api/owner/orders/${order1.id}/assign`, {
    token: ownerToken, body: { delivery_partner_id: partnerId },
  });
  check('owner assigns delivery partner -> dispatched',
    r.status === 200 && r.json.order.status === 'dispatched' && !!r.json.order.partner_name);

  // Delivery flow
  r = await api('POST', '/api/delivery/duty', { token: deliveryToken, body: { is_on_duty: true } });
  check('delivery duty on', r.status === 200 && r.json.data.is_on_duty === 1);
  r = await api('POST', '/api/delivery/location', {
    token: deliveryToken, body: { latitude: 28.4, longitude: 77.84, area_name: 'Aurangabad Road' },
  });
  check('delivery location update with area name',
    r.status === 200 && r.json.active_orders_updated >= 1 && r.json.current_area === 'Aurangabad Road');
  r = await api('GET', `/api/orders/${order1.id}/tracking`, { token: clientToken });
  const trk = r.json.tracking || {};
  check('tracking shows godown, shop, partner, ETA, distance and current area',
    trk.partner && trk.partner.latitude === 28.4 && !!trk.partner.vehicle
    && trk.godown.lat > 28 && trk.shop.lat === 28.406
    && trk.eta_minutes > 0 && trk.distance_km > 0
    && trk.current_area === 'Aurangabad Road'
    && (trk.timeline || []).length >= 4 && !!trk.placed_at,
    JSON.stringify(trk));
  r = await api('GET', '/api/owner/tracking', { token: ownerToken });
  check('owner tracking lists active orders with partner/godown/shop/eta',
    (r.json.tracking || []).some((t) => t.order_id === order1.id && t.godown && t.shop && t.partner && t.eta_minutes > 0));
  r = await api('GET', '/api/delivery/orders', { token: deliveryToken });
  const deliveryOrder = (r.json.orders || []).find((o) => o.id === order1.id);
  check('delivery sees assigned order', !!deliveryOrder);
  check('delivery order does NOT expose OTP',
    !!deliveryOrder && !('delivery_otp_plain' in deliveryOrder) && !('delivery_otp' in deliveryOrder)
    && !('otp' in deliveryOrder));
  r = await api('POST', `/api/delivery/orders/${order1.id}/status`, { token: deliveryToken, body: { status: 'on_the_way' } });
  check('delivery marks on_the_way', r.status === 200 && r.json.order.status === 'on_the_way');
  r = await api('POST', `/api/delivery/orders/${order1.id}/status`, { token: deliveryToken, body: { status: 'delivered' } });
  check('direct delivered without OTP blocked', r.status === 400);
  r = await api('POST', `/api/delivery/orders/${order1.id}/verify-otp`, { token: deliveryToken, body: { otp: '0000' } });
  // 0000 is never a real OTP (generated 1000-9999).
  check('wrong delivery OTP rejected and attempt counted',
    r.status === 401 && r.json.otp_attempts === 1, JSON.stringify(r.json));
  r = await api('POST', `/api/delivery/orders/${order1.id}/verify-otp`, {
    token: deliveryToken, body: { otp: order1.delivery_otp },
  });
  check('correct OTP delivers order + payment paid',
    r.status === 200 && r.json.order.status === 'delivered' && r.json.order.payment_status === 'paid');
  check('otp attempts and verified time recorded',
    r.json.order.otp_attempts === 2 && r.json.order.otp_verified === true && !!r.json.order.otp_verified_at);
  r = await api('GET', `/api/owner/orders/${order1.id}`, { token: ownerToken });
  check('owner order detail masks OTP and shows verification',
    r.json.order.delivery_otp === '****' && r.json.order.otp === '****'
    && r.json.order.otp_verified === true && r.json.order.otp_attempts === 2
    && !!r.json.order.otp_verified_at
    && (r.json.order.timeline || []).map((t) => t.status).join(',')
      === 'placed,confirmed,preparing,dispatched,on_the_way,delivered',
    JSON.stringify(r.json.order.timeline));
  r = await api('GET', `/api/orders/${order1.id}/tracking`, { token: clientToken });
  check('tracking delivered, ETA 0', r.json.tracking.status === 'delivered' && r.json.tracking.eta_minutes === 0
    && !!r.json.tracking.delivered_at);

  // History auto-delete: backdate the delivered order 40 days in the DB.
  await backdateOrder(order1.id, 40);
  r = await api('GET', '/api/orders/my?limit=100', { token: clientToken });
  check('delivered order older than 30 days auto-excluded from client history',
    !(r.json.orders || []).some((o) => o.id === order1.id));
  r = await api('GET', `/api/owner/orders/${order1.id}`, { token: ownerToken });
  check('owner still sees auto-expired history order', r.status === 200 && r.json.order.id === order1.id);

  // Cancel + hide
  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: { items: [{ product_id: ghee500.id, quantity: 2 }], payment_method: 'cash' },
  });
  const order3 = r.json.order;
  r = await api('POST', `/api/orders/${order3.id}/cancel`, { token: clientToken, body: { reason: 'Ordered by mistake' } });
  check('client cancels placed order', r.status === 200 && r.json.order.status === 'cancelled');
  r = await api('POST', `/api/orders/${order3.id}/cancel`, { token: clientToken, body: { reason: 'Again' } });
  check('re-cancel rejected', r.status === 400);
  r = await api('POST', `/api/orders/${order3.id}/hide`, { token: clientToken, body: {} });
  check('client hides cancelled order from history', r.status === 200);
  r = await api('PUT', `/api/owner/orders/${order2.id}/status`, { token: ownerToken, body: { status: 'confirmed' } });
  check('owner confirms UPI order', r.status === 200 && r.json.order.status === 'confirmed');
  r = await api('POST', `/api/orders/${order2.id}/hide`, { token: clientToken, body: {} });
  check('client hides confirmed order from history', r.status === 200);
  r = await api('GET', '/api/orders/my?limit=100', { token: clientToken });
  check('hidden orders absent from my orders',
    !(r.json.orders || []).some((o) => o.id === order2.id)
    && !(r.json.orders || []).some((o) => o.id === order3.id));

  // Owner customer management: add, update, block, detail, delete
  const custEmail = `owneradded${stamp}@example.com`;
  const custMobile = `8${String(stamp).slice(-9)}`;
  r = await api('POST', '/api/owner/clients', {
    token: ownerToken,
    body: {
      name: 'Owner Added Customer', email: custEmail, mobile: custMobile,
      shop_name: 'Added General Store', address: 'Village Road, Utrawali',
      area: 'Utrawali', city: 'Bulandshahr', pincode: '245409',
    },
  });
  check('owner adds customer without registration', r.status === 201 && !!r.json.customer.id,
    JSON.stringify(r.json));
  const addedId = r.json.customer.id;
  r = await login(custEmail, 'Client@123');
  check('owner-added customer logs in with default password', r.status === 200);
  r = await api('PUT', `/api/owner/clients/${addedId}`, {
    token: ownerToken, body: { shop_name: 'Added Royal Store', area: 'Aurangabad Road' },
  });
  check('owner updates customer', r.status === 200 && r.json.customer.shop_name === 'Added Royal Store');
  r = await api('POST', `/api/owner/clients/${addedId}/block`, { token: ownerToken, body: { blocked: true } });
  check('owner blocks customer', r.status === 200 && r.json.blocked === true
    && Number(r.json.customer.is_blocked) === 1);
  r = await login(custEmail, 'Client@123');
  check('blocked customer cannot login (403)', r.status === 403 && /blocked/i.test(r.json.message));
  r = await api('POST', `/api/owner/clients/${addedId}/block`, { token: ownerToken, body: { blocked: false } });
  check('owner unblocks customer', r.status === 200 && r.json.blocked === false);
  r = await login(custEmail, 'Client@123');
  check('unblocked customer can login again', r.status === 200);
  r = await api('GET', `/api/owner/clients/${clientId}`, { token: ownerToken });
  check('customer detail counts and orders with cancel reasons',
    r.status === 200 && r.json.customer.id === clientId
    && r.json.counts.delivered >= 1 && r.json.counts.cancelled >= 2 && r.json.counts.total >= 4
    && (r.json.orders || []).some((o) => o.status === 'cancelled' && !!o.cancel_reason),
    JSON.stringify(r.json.counts));
  r = await api('DELETE', `/api/owner/clients/${addedId}`, { token: ownerToken });
  check('owner soft-deletes customer', r.status === 200 && r.json.deleted === true);
  r = await api('GET', '/api/owner/clients?limit=200', { token: ownerToken });
  check('deleted customer excluded from list', !(r.json.clients || []).some((c) => c.id === addedId));
  r = await login(custEmail, 'Client@123');
  check('deleted customer cannot login', r.status === 401 || r.status === 403);

  // Owner deletes an order outright
  r = await api('POST', '/api/orders', {
    token: clientToken,
    body: { items: [{ product_id: ghee500.id, quantity: 2 }], payment_method: 'cash' },
  });
  const orderToDelete = r.json.order;
  r = await api('DELETE', `/api/owner/orders/${orderToDelete.id}`, { token: ownerToken });
  check('owner deletes order', r.status === 200 && r.json.deleted === true);
  r = await api('GET', `/api/owner/orders/${orderToDelete.id}`, { token: ownerToken });
  check('deleted order is gone for owner', r.status === 404);

  // Owner product CRUD + settings
  r = await api('PUT', `/api/owner/products/${bulkProduct.id}`, { token: ownerToken, body: { price: 650 } });
  check('owner updates product price', r.status === 200 && Number(r.json.product.price) === 650);
  r = await api('DELETE', `/api/owner/products/${bulkProduct.id}`, { token: ownerToken });
  check('owner deletes product (soft)', r.status === 200 && r.json.deleted === true);
  r = await api('GET', `/api/products?search=${encodeURIComponent('E2E Bulk Test')}`);
  check('deleted product absent from public catalogue', r.json.total === 0);
  r = await api('GET', '/api/products?limit=500');
  check('public catalogue back to 171 after cleanup', r.json.total === 171, `total=${r.json.total}`);

  r = await api('PUT', '/api/owner/settings', { token: ownerToken, body: { payment_online_enabled: 1 } });
  check('owner enables online payment', r.status === 200 && Number(r.json.settings.payment_online_enabled) === 1);
  r = await api('PUT', '/api/owner/settings', { token: ownerToken, body: { settings: { payment_online_enabled: 0 } } });
  check('owner disables online payment again (restored)',
    r.status === 200 && Number(r.json.settings.payment_online_enabled) === 0);
  r = await api('PUT', '/api/owner/settings', {
    token: ownerToken,
    body: {
      company_name: 'Karan Royal Foods Private Limited',
      godown_name: 'Karan Royal Foods Godown, Utrawali',
      godown_latitude: 28.365, godown_longitude: 77.985,
      min_order_amount: 500, history_auto_delete_days: 30,
      payment_cash: true, payment_upi: true,
      min_order_bulk_2kg: 1000,
    },
  });
  check('owner settings: company, godown, minimum, history, payment toggles; bulk key ignored',
    r.status === 200 && r.json.settings.godown_latitude === 28.365
    && Number(r.json.settings.min_order_amount) === 500
    && Number(r.json.settings.history_auto_delete_days) === 30
    && Number(r.json.settings.payment_cash_enabled) === 1
    && !('min_order_bulk_2kg' in r.json.settings), JSON.stringify(r.json.settings));
  r = await api('GET', '/api/owner/settings', { token: ownerToken });
  check('owner settings read', r.status === 200 && r.json.settings.company_name.includes('Karan Royal'));

  // GPS only on duty
  r = await api('POST', '/api/delivery/duty', { token: deliveryToken, body: { is_on_duty: false } });
  check('delivery duty off', r.status === 200 && r.json.data.is_on_duty === 0);
  r = await api('POST', '/api/delivery/location', {
    token: deliveryToken, body: { latitude: 28.4, longitude: 77.84 },
  });
  check('location rejected while off duty', r.status === 403);
  r = await api('POST', '/api/delivery/duty', { token: deliveryToken, body: { is_on_duty: true } });
  check('delivery duty restored on', r.status === 200 && r.json.data.is_on_duty === 1);

  r = await api('GET', '/api/does-not-exist', { token: ownerToken });
  check('unknown API route 404 JSON', r.status === 404 && r.json.success === false);

  console.log(`\n${passed} passed, ${failed} failed (${passed + failed} checks)`);
  if (failures.length) console.log('Failures:', failures.join(' | '));
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('E2E crashed:', err);
  process.exit(1);
});
