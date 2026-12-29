'use strict';
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const { initDb, query, getSettings, typedSettings, DB_NAME } = require('./db');
const { sectionOf } = require('./seedData');

const app = express();
const PORT = Number(process.env.PORT || 5100);
const JWT_SECRET = process.env.JWT_SECRET || 'karan-royal-b2b-dev-secret-change-in-production';
const JWT_EXPIRES = process.env.JWT_EXPIRES || '7d';

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
// Product images: backend/public/images/products/<slug>.png is served at
// /images/products/<slug>.png (products.image_url holds that path).
app.use(express.static(path.join(__dirname, '..', 'public')));

// ---------------------------------------------------------------------------
// Rate limiting - generous, because apps poll orders/tracking/messages
// every 5 seconds. GET: 30000 / 15 min / IP, writes: 5000 / 15 min / IP,
// auth/OTP: 500 / 15 min / IP.
// ---------------------------------------------------------------------------
function rateLimit(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    let entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({ success: false, message: 'Too many requests, please try again shortly.' });
    }
    return next();
  };
}
const getLimiter = rateLimit(30000, 15 * 60 * 1000);
const writeLimiter = rateLimit(5000, 15 * 60 * 1000);
app.use('/api', (req, res, next) =>
  (req.method === 'GET' ? getLimiter : writeLimiter)(req, res, next));
const authLimiter = rateLimit(500, 15 * 60 * 1000);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bad = (res, status, message, extra = {}) =>
  res.status(status).json({ success: false, message, ...extra });

const DEFAULT_PREFERENCES = { language: 'en', notifications: true, privacy: {} };
function parsePreferences(raw) {
  if (!raw) return { ...DEFAULT_PREFERENCES };
  if (typeof raw === 'object') return { ...DEFAULT_PREFERENCES, ...raw };
  try { return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) }; }
  catch (e) { return { ...DEFAULT_PREFERENCES }; }
}

function publicUser(u) {
  if (!u) return null;
  const { password_hash, reset_token, reset_token_expires, ...rest } = u;
  return {
    ...rest,
    latitude: rest.latitude == null ? null : Number(rest.latitude),
    longitude: rest.longitude == null ? null : Number(rest.longitude),
    is_blocked: Number(rest.is_blocked || 0),
    blocked: Number(rest.is_blocked || 0) === 1,
    preferences: parsePreferences(rest.preferences),
    shopName: rest.shop_name || '',
  };
}

// Record a login: last_login_at + one sessions (device) row.
async function recordLogin(user, req) {
  const b = (req && req.body) || {};
  const deviceLabel = String(
    b.device_label || b.deviceLabel || b.device
    || (req && req.headers && req.headers['user-agent']) || 'Unknown device'
  ).slice(0, 255);
  await query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
  await query(
    'INSERT INTO sessions (user_id, device_label, last_seen_at) VALUES (?, ?, NOW())',
    [user.id, deviceLabel]
  );
  user.last_login_at = new Date();
}

async function addHistory(orderId, status, note) {
  await query(
    'INSERT INTO order_status_history (order_id, status, note) VALUES (?, ?, ?)',
    [orderId, status, note || null]
  );
}

async function getTimeline(orderId) {
  const [rows] = await query(
    'SELECT id, order_id, status, note, created_at FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC, id ASC',
    [orderId]
  );
  return rows;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v === null || v === undefined || Number.isNaN(Number(v)))) return null;
  const toRad = (d) => (Number(d) * Math.PI) / 180;
  const dLat = toRad(Number(lat2) - Number(lat1));
  const dLng = toRad(Number(lng2) - Number(lng1));
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES }
  );
}

function authPayload(user) {
  const token = signToken(user);
  const safe = publicUser(user);
  return { success: true, token, user: safe, data: { token, user: safe } };
}

async function auth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return bad(res, 401, 'Login required.');
    const decoded = jwt.verify(token, JWT_SECRET);
    const [rows] = await query('SELECT * FROM users WHERE id = ?', [decoded.id]);
    // Stale token: the user row is gone (or soft-deleted) - force re-login.
    if (!rows.length || rows[0].deleted_at) {
      return bad(res, 401, 'Session expired. Please login again.');
    }
    if (Number(rows[0].is_blocked) === 1) {
      return bad(res, 403, 'Your account is blocked. Please contact the company.');
    }
    req.user = rows[0];
    return next();
  } catch (err) {
    return bad(res, 401, 'Session expired. Please login again.');
  }
}

const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return bad(res, 403, `This action is only for: ${roles.join(', ')}.`);
  }
  return next();
};

const num = (v, fallback = null) => {
  if (v === undefined || v === null || v === '') return fallback;
  const n = Number(v);
  return Number.isNaN(n) ? fallback : n;
};
const str = (v) => (v === undefined || v === null ? null : String(v).trim() || null);
const pick = (obj, ...keys) => {
  for (const k of keys) if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  return undefined;
};

function pagination(req, defaultLimit = 50) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || defaultLimit));
  return { page, limit, offset: (page - 1) * limit };
}

// Product section is computed from pack_weight_kg, never stored:
// < 5 kg 'small', 5-50 kg 'high', >= 100 kg 'dealer' (quintal / ton).
const productOut = (p) => {
  const price = Number(p.price);
  const w = Number(p.pack_weight_kg) || 0;
  // Stable display rating (4.2-4.9) derived from the product id, so the
  // same product always shows the same rating on website and apps.
  const seed = (Number(p.id) || 7) * 37;
  return {
    ...p,
    price, mrp: Number(p.mrp),
    pack_weight_kg: w, is_active: Number(p.is_active),
    section: sectionOf(p.pack_weight_kg),
    rating: Math.round((4.2 + (seed % 8) / 10) * 10) / 10,
    rating_count: 120 + (seed % 4800),
    upi_offer_price: Math.round(price * 0.98),
    price_per_quintal: w > 0 ? Math.round((price / w) * 100) : null,
    price_per_kg: w > 0 ? Math.round((price / w) * 100) / 100 : null,
  };
};
// SQL fragment for ?section=small|high|dealer; '' = no filter, null = invalid.
function sectionWhere(raw) {
  const section = String(raw || '').trim().toLowerCase();
  if (!section || section === 'all') return '';
  if (section === 'small') return 'pack_weight_kg < 5';
  if (section === 'high') return 'pack_weight_kg >= 5 AND pack_weight_kg < 100';
  if (section === 'dealer') return 'pack_weight_kg >= 100';
  return null;
}

async function attachItems(orders) {
  if (!orders.length) return orders;
  const ids = orders.map((o) => o.id);
  const [items] = await query(
    `SELECT oi.*, COALESCE(oi.image_url, p.image_url) AS image_url
     FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id IN (${ids.map(() => '?').join(',')}) ORDER BY oi.id`,
    ids
  );
  const byOrder = new Map();
  for (const it of items) {
    if (!byOrder.has(it.order_id)) byOrder.set(it.order_id, []);
    byOrder.get(it.order_id).push({
      ...it,
      price: Number(it.price),
      line_total: Number(it.line_total),
      pack_weight_kg: Number(it.pack_weight_kg),
      section: sectionOf(it.pack_weight_kg),
    });
  }
  return orders.map((o) => ({ ...o, items: byOrder.get(o.id) || [] }));
}

function shapeOrder(o, viewerRole) {
  const out = {
    ...o,
    subtotal: Number(o.subtotal),
    delivery_fee: Number(o.delivery_fee),
    total: Number(o.total),
    latitude: o.latitude == null ? null : Number(o.latitude),
    longitude: o.longitude == null ? null : Number(o.longitude),
    partner_latitude: o.partner_latitude == null ? null : Number(o.partner_latitude),
    partner_longitude: o.partner_longitude == null ? null : Number(o.partner_longitude),
    hidden_by_client: Number(o.hidden_by_client || 0),
    deleted_by_client: Number(o.deleted_by_client || 0),
    otp_attempts: Number(o.otp_attempts || 0),
    otp_verified: !!o.otp_verified_at,
    otp_verified_at: o.otp_verified_at || null,
    current_area: o.current_area || null,
  };
  // OTP visibility: the client sees their own OTP. The owner only ever
  // sees it masked as ****. The delivery partner never sees it - they
  // must ask the client for it at the shop.
  if (viewerRole === 'delivery') {
    delete out.delivery_otp_plain;
  } else if (viewerRole === 'owner') {
    out.delivery_otp_plain = out.delivery_otp_plain ? '****' : null;
    out.delivery_otp = out.delivery_otp_plain;
    out.otp = out.delivery_otp_plain;
  } else {
    out.delivery_otp = out.delivery_otp_plain || null;
    out.otp = out.delivery_otp;
  }
  return out;
}

// Full order detail: items (with image_url), timeline, price details,
// delivery details, partner and cancel reason.
async function enrichOrder(order, viewerRole) {
  const [withItems] = await attachItems([order]);
  const shaped = shapeOrder(withItems, viewerRole);
  const timeline = await getTimeline(order.id);
  let partner = null;
  if (order.delivery_partner_id) {
    const [rows] = await query(
      `SELECT dp.id, dp.vehicle_number, dp.is_on_duty, dp.latitude, dp.longitude,
              dp.location_updated_at, u.name, u.mobile
       FROM delivery_partners dp JOIN users u ON u.id = dp.user_id WHERE dp.id = ?`,
      [order.delivery_partner_id]
    );
    if (rows.length) {
      const p = rows[0];
      partner = {
        id: p.id, name: p.name, mobile: p.mobile,
        vehicle: p.vehicle_number, vehicle_number: p.vehicle_number,
        is_on_duty: Number(p.is_on_duty),
        latitude: p.latitude == null ? null : Number(p.latitude),
        longitude: p.longitude == null ? null : Number(p.longitude),
        lat: p.latitude == null ? null : Number(p.latitude),
        lng: p.longitude == null ? null : Number(p.longitude),
        updated_at: p.location_updated_at,
      };
    }
  }
  if (!partner && order.partner_name) {
    partner = {
      id: order.delivery_partner_id, name: order.partner_name,
      mobile: order.partner_mobile, vehicle: null, vehicle_number: null,
      latitude: shaped.partner_latitude, longitude: shaped.partner_longitude,
      lat: shaped.partner_latitude, lng: shaped.partner_longitude,
      updated_at: order.partner_location_updated_at,
    };
  }
  const [clients] = await query(
    'SELECT id, name, email, mobile, shop_name FROM users WHERE id = ?', [order.client_id]
  );
  shaped.timeline = timeline;
  shaped.history = timeline;
  shaped.price_details = {
    subtotal: shaped.subtotal, delivery_fee: shaped.delivery_fee,
    total: shaped.total, payment_method: order.payment_method,
    payment_status: order.payment_status,
  };
  shaped.delivery_details = {
    address: order.address, area: order.area, city: order.city,
    pincode: order.pincode, current_area: order.current_area || null,
    latitude: shaped.latitude, longitude: shaped.longitude,
    lat: shaped.latitude, lng: shaped.longitude,
    placed_at: order.placed_at, delivered_at: order.delivered_at,
  };
  shaped.partner = partner;
  shaped.delivery_partner = partner;
  shaped.customer = clients.length ? clients[0] : null;
  shaped.shop = clients.length
    ? { name: clients[0].shop_name || clients[0].name, owner_name: clients[0].name, mobile: clients[0].mobile }
    : null;
  return shaped;
}

// Live tracking payload shared by client/owner/delivery tracking routes.
async function buildTracking(order, viewerRole) {
  const settings = await getSettings();
  const godown = {
    name: settings.godown_name || 'Karan Royal Foods Godown, Utrawali',
    latitude: num(settings.godown_latitude, 28.365),
    longitude: num(settings.godown_longitude, 77.985),
  };
  godown.lat = godown.latitude; godown.lng = godown.longitude;
  const [clients] = await query(
    'SELECT id, name, mobile, shop_name, latitude, longitude FROM users WHERE id = ?',
    [order.client_id]
  );
  const client = clients[0] || {};
  const shopLat = order.latitude == null ? (client.latitude == null ? null : Number(client.latitude)) : Number(order.latitude);
  const shopLng = order.longitude == null ? (client.longitude == null ? null : Number(client.longitude)) : Number(order.longitude);
  const shop = {
    name: client.shop_name || client.name || null,
    owner_name: client.name || null, mobile: client.mobile || null,
    address: order.address, area: order.area, city: order.city, pincode: order.pincode,
    latitude: shopLat, longitude: shopLng, lat: shopLat, lng: shopLng,
  };
  const detail = await enrichOrder(order, viewerRole);
  const partner = detail.partner;
  // ETA/distance from the live partner position, else from the godown.
  const fromLat = partner && partner.latitude != null ? partner.latitude : godown.latitude;
  const fromLng = partner && partner.longitude != null ? partner.longitude : godown.longitude;
  const distanceKm = haversineKm(fromLat, fromLng, shopLat, shopLng);
  let etaMinutes = distanceKm === null ? null : Math.max(1, Math.round((distanceKm / 25) * 60));
  if (order.status === 'delivered') etaMinutes = 0;
  if (order.status === 'cancelled') etaMinutes = null;
  const steps = ['placed', 'confirmed', 'preparing', 'dispatched', 'on_the_way', 'delivered'];
  const currentIndex = steps.indexOf(order.status);
  const tracking = {
    order_id: order.id,
    status: order.status,
    steps: steps.map((s, i) => ({ status: s, done: currentIndex >= i && order.status !== 'cancelled' })),
    timeline: detail.timeline,
    godown, shop, partner,
    current_area: order.current_area || null,
    distance_km: distanceKm,
    eta_minutes: etaMinutes,
    placed_at: order.placed_at,
    delivered_at: order.delivered_at,
    cancel_reason: order.cancel_reason || null,
    // Backwards-compatible flat fields.
    partner_name: partner ? partner.name : order.partner_name,
    partner_mobile: partner ? partner.mobile : order.partner_mobile,
    partner_vehicle: partner ? partner.vehicle_number : null,
    partner_latitude: partner ? partner.latitude : null,
    partner_longitude: partner ? partner.longitude : null,
    partner_location_updated_at: partner ? partner.updated_at : order.partner_location_updated_at,
    client_latitude: shopLat, client_longitude: shopLng,
    address: order.address, area: order.area, city: order.city, pincode: order.pincode,
    customer: detail.customer,
  };
  if (viewerRole === 'client') tracking.delivery_otp = order.delivery_otp_plain;
  if (viewerRole === 'owner') tracking.delivery_otp = order.delivery_otp_plain ? '****' : null;
  return tracking;
}

async function getOrderForUser(orderId, user) {
  const [rows] = await query('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!rows.length) return null;
  const order = rows[0];
  if (user.role === 'owner') return order;
  if (user.role === 'client' && order.client_id === user.id) return order;
  if (user.role === 'delivery') {
    const [dp] = await query('SELECT id FROM delivery_partners WHERE user_id = ?', [user.id]);
    if (dp.length && order.delivery_partner_id === dp[0].id) return order;
  }
  return null;
}

async function partnerRowFor(userId, createIfMissing = false) {
  const [rows] = await query('SELECT * FROM delivery_partners WHERE user_id = ?', [userId]);
  if (rows.length) return rows[0];
  if (!createIfMissing) return null;
  const [r] = await query(
    'INSERT INTO delivery_partners (user_id, is_on_duty) VALUES (?, 0)', [userId]
  );
  const [created] = await query('SELECT * FROM delivery_partners WHERE id = ?', [r.insertId]);
  return created[0];
}

// ---------------------------------------------------------------------------
// Health & public settings
// ---------------------------------------------------------------------------
app.get('/api/health', wrap(async (req, res) => {
  let db = 'ok';
  try { await query('SELECT 1'); } catch (e) { db = 'error'; }
  res.json({
    success: true, status: 'ok', service: 'Karan Royal Foods B2B Backend',
    database: DB_NAME, db, port: PORT, time: new Date().toISOString(),
  });
}));
app.get('/', (req, res) => res.json({ success: true, service: 'Karan Royal Foods B2B Backend', health: '/api/health' }));

app.get('/api/settings/public', wrap(async (req, res) => {
  const settings = typedSettings(await getSettings());
  res.json({ success: true, settings, data: settings });
}));

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
app.post('/api/auth/register', authLimiter, wrap(async (req, res) => {
  const b = req.body || {};
  const name = str(pick(b, 'name'));
  const email = str(pick(b, 'email'));
  const mobile = str(pick(b, 'mobile', 'phone'));
  const password = pick(b, 'password');
  if (!name || !password) return bad(res, 400, 'Name and password are required.');
  if (!email && !mobile) return bad(res, 400, 'Email or mobile number is required.');
  if (String(password).length < 6) return bad(res, 400, 'Password must be at least 6 characters.');
  // Self-registration is for clients (shops) only. Owner/delivery accounts
  // are created by the owner, never through public registration.
  if (b.role && b.role !== 'client') {
    return bad(res, 403, 'Only client (shop) registration is allowed here.');
  }
  const finalEmail = email ? email.toLowerCase() : `${mobile}@mobile.karanroyal.in`;
  const [existing] = await query(
    'SELECT id FROM users WHERE email = ? OR (mobile IS NOT NULL AND mobile = ?)',
    [finalEmail, mobile || '']
  );
  if (existing.length) return bad(res, 409, 'An account with this email or mobile already exists. Please login.');

  const hash = await bcrypt.hash(String(password), 10);
  const [r] = await query(
    `INSERT INTO users (name, email, mobile, password_hash, role, shop_name, address, area, city, pincode, latitude, longitude, photo_url)
     VALUES (?, ?, ?, ?, 'client', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [name, finalEmail, mobile, hash,
     str(pick(b, 'shop_name', 'shopName')), str(b.address), str(b.area),
     str(b.city), str(b.pincode), num(b.latitude), num(b.longitude),
     str(pick(b, 'photo_url', 'photoUrl'))]
  );
  const [rows] = await query('SELECT * FROM users WHERE id = ?', [r.insertId]);
  if (rows[0].address) {
    await query(
      `INSERT INTO addresses (user_id, label, address, area, city, pincode, latitude, longitude, is_default)
       VALUES (?, 'Shop', ?, ?, ?, ?, ?, ?, 1)`,
      [rows[0].id, rows[0].address, rows[0].area, rows[0].city, rows[0].pincode,
       rows[0].latitude, rows[0].longitude]
    );
  }
  await recordLogin(rows[0], req);
  return res.status(201).json({ ...authPayload(rows[0]), message: 'Registration successful.' });
}));

app.post('/api/auth/login', authLimiter, wrap(async (req, res) => {
  const b = req.body || {};
  const identifier = str(pick(b, 'email', 'mobile', 'identifier', 'login', 'phone'));
  const password = pick(b, 'password');
  if (!identifier || !password) return bad(res, 400, 'Email/mobile and password are required.');
  const [rows] = await query(
    'SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR mobile = ? LIMIT 1',
    [identifier, identifier]
  );
  if (!rows.length || rows[0].deleted_at) return bad(res, 401, 'Invalid email/mobile or password.');
  const ok = await bcrypt.compare(String(password), rows[0].password_hash);
  if (!ok) return bad(res, 401, 'Invalid email/mobile or password.');
  if (Number(rows[0].is_blocked) === 1) {
    return bad(res, 403, 'Your account is blocked. Please contact the company.');
  }
  await recordLogin(rows[0], req);
  return res.json({ ...authPayload(rows[0]), message: 'Login successful.' });
}));

// OTP login. NOTE: demo mode returns the OTP in the response (demo_otp).
// Production needs a real SMS provider (e.g. MSG91 / Twilio) to send it.
app.post('/api/auth/otp/request', authLimiter, wrap(async (req, res) => {
  const mobile = str(pick(req.body || {}, 'mobile', 'phone'));
  if (!mobile) return bad(res, 400, 'Mobile number is required.');
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  await query(
    'INSERT INTO otp_codes (mobile, otp, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))',
    [mobile, otp]
  );
  res.json({
    success: true,
    message: 'OTP sent. (Demo mode: OTP is returned below. Connect an SMS provider for production.)',
    demo_otp: otp,
    otp, // alias for demo frontends
    expires_in_minutes: 10,
  });
}));

app.post('/api/auth/otp/verify', authLimiter, wrap(async (req, res) => {
  const b = req.body || {};
  const mobile = str(pick(b, 'mobile', 'phone'));
  const otp = str(pick(b, 'otp', 'code'));
  if (!mobile || !otp) return bad(res, 400, 'Mobile number and OTP are required.');
  const [codes] = await query(
    `SELECT * FROM otp_codes WHERE mobile = ? AND otp = ? AND used = 0 AND expires_at > NOW()
     ORDER BY id DESC LIMIT 1`,
    [mobile, otp]
  );
  if (!codes.length) return bad(res, 401, 'Invalid or expired OTP.');
  await query('UPDATE otp_codes SET used = 1 WHERE id = ?', [codes[0].id]);

  let [rows] = await query('SELECT * FROM users WHERE mobile = ? LIMIT 1', [mobile]);
  if (!rows.length) {
    // New shop signing in by OTP: create the client account if a name is
    // given, otherwise ask them to register first.
    const name = str(b.name);
    if (!name) {
      return bad(res, 404, 'No account found for this mobile. Please register first, or send your name to create an account.', { needs_registration: true });
    }
    const hash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10);
    const [r] = await query(
      `INSERT INTO users (name, email, mobile, password_hash, role, shop_name, address, area, city, pincode)
       VALUES (?, ?, ?, ?, 'client', ?, ?, ?, ?, ?)`,
      [name, str(b.email) || `${mobile}@mobile.karanroyal.in`, mobile, hash,
       str(pick(b, 'shop_name', 'shopName')), str(b.address), str(b.area), str(b.city), str(b.pincode)]
    );
    [rows] = await query('SELECT * FROM users WHERE id = ?', [r.insertId]);
  }
  if (rows[0].deleted_at) return bad(res, 401, 'Invalid or expired OTP.');
  if (Number(rows[0].is_blocked) === 1) {
    return bad(res, 403, 'Your account is blocked. Please contact the company.');
  }
  await recordLogin(rows[0], req);
  return res.json({ ...authPayload(rows[0]), message: 'OTP verified. Login successful.' });
}));

// Forgot password. NOTE: demo mode returns the reset token in the response
// (demo_reset_token). Production must email/SMS it instead.
app.post('/api/auth/forgot-password', authLimiter, wrap(async (req, res) => {
  const identifier = str(pick(req.body || {}, 'email', 'mobile', 'identifier'));
  if (!identifier) return bad(res, 400, 'Email or mobile number is required.');
  const [rows] = await query(
    'SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR mobile = ? LIMIT 1',
    [identifier, identifier]
  );
  if (!rows.length) return bad(res, 404, 'No account found with this email/mobile.');
  const token = crypto.randomBytes(24).toString('hex');
  await query(
    'UPDATE users SET reset_token = ?, reset_token_expires = DATE_ADD(NOW(), INTERVAL 30 MINUTE) WHERE id = ?',
    [token, rows[0].id]
  );
  res.json({
    success: true,
    message: 'Password reset token generated. (Demo mode: token returned below. Connect email/SMS for production.)',
    demo_reset_token: token,
    reset_token: token,
    expires_in_minutes: 30,
  });
}));

app.post('/api/auth/reset-password', authLimiter, wrap(async (req, res) => {
  const b = req.body || {};
  const token = str(pick(b, 'token', 'reset_token', 'demo_reset_token'));
  const password = pick(b, 'password', 'new_password', 'newPassword');
  if (!token || !password) return bad(res, 400, 'Reset token and new password are required.');
  if (String(password).length < 6) return bad(res, 400, 'Password must be at least 6 characters.');
  const [rows] = await query(
    'SELECT * FROM users WHERE reset_token = ? AND reset_token_expires > NOW() LIMIT 1', [token]
  );
  if (!rows.length) return bad(res, 401, 'Invalid or expired reset token.');
  const hash = await bcrypt.hash(String(password), 10);
  await query(
    'UPDATE users SET password_hash = ?, reset_token = NULL, reset_token_expires = NULL WHERE id = ?',
    [hash, rows[0].id]
  );
  res.json({ success: true, message: 'Password updated. Please login with your new password.' });
}));

app.get('/api/auth/me', auth, wrap(async (req, res) => {
  const user = publicUser(req.user);
  res.json({ success: true, user, data: user });
}));

const putProfile = wrap(async (req, res) => {
  const b = req.body || {};
  const fields = {
    name: str(b.name),
    shop_name: str(pick(b, 'shop_name', 'shopName')),
    address: str(b.address),
    area: str(b.area),
    city: str(b.city),
    pincode: str(b.pincode),
    photo_url: str(pick(b, 'photo_url', 'photoUrl')),
  };
  const sets = [];
  const params = [];
  for (const [col, val] of Object.entries(fields)) {
    if (val !== null) { sets.push(`\`${col}\` = ?`); params.push(val); }
  }
  if (b.latitude !== undefined) { sets.push('latitude = ?'); params.push(num(b.latitude)); }
  if (b.longitude !== undefined) { sets.push('longitude = ?'); params.push(num(b.longitude)); }
  const mobile = str(pick(b, 'mobile', 'phone'));
  if (mobile && mobile !== req.user.mobile) {
    const [dup] = await query('SELECT id FROM users WHERE mobile = ? AND id <> ?', [mobile, req.user.id]);
    if (dup.length) return bad(res, 409, 'This mobile number is already used by another account.');
    sets.push('mobile = ?'); params.push(mobile);
  }
  if (b.password) {
    if (String(b.password).length < 6) return bad(res, 400, 'Password must be at least 6 characters.');
    sets.push('password_hash = ?');
    params.push(await bcrypt.hash(String(b.password), 10));
  }
  if (b.preferences && typeof b.preferences === 'object') {
    sets.push('preferences = ?');
    params.push(JSON.stringify({ ...parsePreferences(req.user.preferences), ...b.preferences }));
  }
  if (!sets.length) return bad(res, 400, 'Nothing to update.');
  params.push(req.user.id);
  await query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
  const [rows] = await query('SELECT * FROM users WHERE id = ?', [req.user.id]);
  const user = publicUser(rows[0]);
  res.json({ success: true, message: 'Profile updated.', user, data: user });
});
app.put('/api/auth/profile', auth, putProfile);
app.put('/api/profile', auth, putProfile);

const getProfile = wrap(async (req, res) => {
  const user = publicUser(req.user);
  res.json({ success: true, user, profile: user, data: user });
});
app.get('/api/auth/profile', auth, getProfile);
app.get('/api/profile', auth, getProfile);

const changePassword = wrap(async (req, res) => {
  const b = req.body || {};
  const current = pick(b, 'current_password', 'currentPassword', 'old_password', 'password');
  const next = pick(b, 'new_password', 'newPassword');
  if (!current || !next) return bad(res, 400, 'Current password and new password are required.');
  if (String(next).length < 6) return bad(res, 400, 'New password must be at least 6 characters.');
  const ok = await bcrypt.compare(String(current), req.user.password_hash);
  if (!ok) return bad(res, 401, 'Current password is wrong.');
  await query('UPDATE users SET password_hash = ? WHERE id = ?',
    [await bcrypt.hash(String(next), 10), req.user.id]);
  res.json({ success: true, message: 'Password changed successfully.' });
});
app.post('/api/auth/change-password', auth, changePassword);
app.post('/api/profile/change-password', auth, changePassword);

const putPreferences = wrap(async (req, res) => {
  const b = req.body || {};
  const incoming = (b.preferences && typeof b.preferences === 'object') ? b.preferences : b;
  const prefs = { ...parsePreferences(req.user.preferences) };
  if (incoming.language !== undefined) {
    // The app is English only.
    prefs.language = 'en';
  }
  if (incoming.notifications !== undefined) prefs.notifications = !!incoming.notifications;
  if (incoming.privacy !== undefined) {
    prefs.privacy = (incoming.privacy && typeof incoming.privacy === 'object')
      ? { ...(prefs.privacy || {}), ...incoming.privacy }
      : incoming.privacy;
  }
  for (const [k, v] of Object.entries(incoming)) {
    if (!['language', 'notifications', 'privacy'].includes(k)) prefs[k] = v;
  }
  await query('UPDATE users SET preferences = ? WHERE id = ?', [JSON.stringify(prefs), req.user.id]);
  const [rows] = await query('SELECT * FROM users WHERE id = ?', [req.user.id]);
  const user = publicUser(rows[0]);
  res.json({ success: true, message: 'Preferences saved.', preferences: prefs, user, data: prefs });
});
app.put('/api/auth/preferences', auth, putPreferences);
app.put('/api/profile/preferences', auth, putPreferences);
app.get('/api/auth/preferences', auth, wrap(async (req, res) => {
  const preferences = parsePreferences(req.user.preferences);
  res.json({ success: true, preferences, data: preferences });
}));

const getDevices = wrap(async (req, res) => {
  const [rows] = await query(
    'SELECT id, user_id, device_label, last_seen_at, created_at FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC, id DESC LIMIT 50',
    [req.user.id]
  );
  res.json({ success: true, devices: rows, sessions: rows, data: rows });
});
app.get('/api/auth/devices', auth, getDevices);
app.get('/api/profile/devices', auth, getDevices);
app.get('/api/devices', auth, getDevices);

// ---------------------------------------------------------------------------
// Addresses (saved shop addresses, one default)
// ---------------------------------------------------------------------------
function shapeAddress(a) {
  return {
    ...a,
    latitude: a.latitude == null ? null : Number(a.latitude),
    longitude: a.longitude == null ? null : Number(a.longitude),
    lat: a.latitude == null ? null : Number(a.latitude),
    lng: a.longitude == null ? null : Number(a.longitude),
    is_default: Number(a.is_default || 0),
  };
}

app.get('/api/addresses', auth, wrap(async (req, res) => {
  const [rows] = await query(
    'SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id ASC', [req.user.id]
  );
  const addresses = rows.map(shapeAddress);
  res.json({ success: true, addresses, data: addresses });
}));

app.post('/api/addresses', auth, wrap(async (req, res) => {
  const b = req.body || {};
  const address = str(b.address);
  if (!address) return bad(res, 400, 'Address is required.');
  const [[{ c }]] = await query('SELECT COUNT(*) AS c FROM addresses WHERE user_id = ?', [req.user.id]);
  const makeDefault = b.is_default === undefined && b.isDefault === undefined
    ? Number(c) === 0
    : !!(b.is_default ?? b.isDefault);
  if (makeDefault) {
    await query('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [req.user.id]);
  }
  const [r] = await query(
    `INSERT INTO addresses (user_id, label, address, area, city, pincode, latitude, longitude, is_default)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.user.id, str(b.label) || 'Shop', address, str(b.area), str(b.city), str(b.pincode),
     num(pick(b, 'latitude', 'lat')), num(pick(b, 'longitude', 'lng', 'lon')), makeDefault ? 1 : 0]
  );
  const [rows] = await query('SELECT * FROM addresses WHERE id = ?', [r.insertId]);
  const shaped = shapeAddress(rows[0]);
  res.status(201).json({ success: true, message: 'Address saved.', address: shaped, data: shaped });
}));

app.put('/api/addresses/:id', auth, wrap(async (req, res) => {
  const b = req.body || {};
  const [rows] = await query('SELECT * FROM addresses WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!rows.length) return bad(res, 404, 'Address not found.');
  const cur = rows[0];
  const makeDefault = b.is_default === undefined && b.isDefault === undefined
    ? Number(cur.is_default) === 1
    : !!(b.is_default ?? b.isDefault);
  if (makeDefault) {
    await query('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [req.user.id]);
  }
  await query(
    `UPDATE addresses SET label = ?, address = ?, area = ?, city = ?, pincode = ?,
       latitude = ?, longitude = ?, is_default = ? WHERE id = ?`,
    [str(b.label) || cur.label, str(b.address) || cur.address,
     b.area === undefined ? cur.area : str(b.area),
     b.city === undefined ? cur.city : str(b.city),
     b.pincode === undefined ? cur.pincode : str(b.pincode),
     b.latitude === undefined && b.lat === undefined ? cur.latitude : num(pick(b, 'latitude', 'lat')),
     b.longitude === undefined && b.lng === undefined ? cur.longitude : num(pick(b, 'longitude', 'lng', 'lon')),
     makeDefault ? 1 : 0, cur.id]
  );
  const [updated] = await query('SELECT * FROM addresses WHERE id = ?', [cur.id]);
  const shaped = shapeAddress(updated[0]);
  res.json({ success: true, message: 'Address updated.', address: shaped, data: shaped });
}));

const setDefaultAddress = wrap(async (req, res) => {
  const [rows] = await query('SELECT * FROM addresses WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!rows.length) return bad(res, 404, 'Address not found.');
  await query('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [req.user.id]);
  await query('UPDATE addresses SET is_default = 1 WHERE id = ?', [req.params.id]);
  const [updated] = await query('SELECT * FROM addresses WHERE id = ?', [req.params.id]);
  const shaped = shapeAddress(updated[0]);
  res.json({ success: true, message: 'Default address set.', address: shaped, data: shaped });
});
app.post('/api/addresses/:id/default', auth, setDefaultAddress);
app.put('/api/addresses/:id/default', auth, setDefaultAddress);

app.delete('/api/addresses/:id', auth, wrap(async (req, res) => {
  const [rows] = await query('SELECT * FROM addresses WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!rows.length) return bad(res, 404, 'Address not found.');
  const wasDefault = Number(rows[0].is_default) === 1;
  await query('DELETE FROM addresses WHERE id = ?', [req.params.id]);
  if (wasDefault) {
    const [next] = await query(
      'SELECT id FROM addresses WHERE user_id = ? ORDER BY id ASC LIMIT 1', [req.user.id]
    );
    if (next.length) await query('UPDATE addresses SET is_default = 1 WHERE id = ?', [next[0].id]);
  }
  res.json({ success: true, message: 'Address deleted.', deleted: true, id: Number(req.params.id) });
}));

// ---------------------------------------------------------------------------
// Cart (per client, persistent in the database)
// POST /api/cart/items adds quantity to the existing row (upsert);
// send mode:'set' to replace the quantity instead. PUT sets quantity /
// saved_for_later. Totals exclude saved-for-later items.
// ---------------------------------------------------------------------------
async function cartPayload(userId) {
  const [rows] = await query(
    `SELECT ci.id, ci.user_id, ci.product_id, ci.quantity, ci.saved_for_later,
            ci.added_at, ci.updated_at,
            p.name, p.category, p.pack_size, p.pack_weight_kg, p.price, p.mrp,
            p.unit, p.image_url, p.is_active, p.stock
     FROM cart_items ci JOIN products p ON p.id = ci.product_id
     WHERE ci.user_id = ? ORDER BY ci.saved_for_later ASC, ci.added_at ASC, ci.id ASC`,
    [userId]
  );
  const items = rows.map((r) => {
    const product = {
      id: r.product_id, name: r.name, category: r.category, pack_size: r.pack_size,
      pack_weight_kg: Number(r.pack_weight_kg), price: Number(r.price), mrp: Number(r.mrp),
      unit: r.unit, image_url: r.image_url, is_active: Number(r.is_active), stock: r.stock,
      section: sectionOf(r.pack_weight_kg),
    };
    return {
      id: r.id, user_id: r.user_id, product_id: r.product_id,
      quantity: Number(r.quantity), qty: Number(r.quantity),
      saved_for_later: Number(r.saved_for_later) === 1,
      added_at: r.added_at, updated_at: r.updated_at,
      name: r.name, pack_size: r.pack_size, price: Number(r.price),
      image_url: r.image_url,
      line_total: Number(r.price) * Number(r.quantity),
      product,
    };
  });
  const active = items.filter((i) => !i.saved_for_later);
  const settings = await getSettings();
  const shopMin = num(settings.shop_min_order_amount, num(settings.min_order_amount, 500));
  const dealerMin = num(settings.dealer_min_order_amount, 5000);
  const hasDealer = active.some((i) => i.product.section === 'dealer');
  const minOrder = hasDealer ? dealerMin : shopMin;
  const subtotal = active.reduce((s, i) => s + i.line_total, 0);
  return {
    items,
    saved_items: items.filter((i) => i.saved_for_later),
    total_items: active.reduce((s, i) => s + i.quantity, 0),
    subtotal, total: subtotal,
    order_type: hasDealer ? 'dealer' : 'shop',
    min_order_amount: minOrder,
    shop_min_order_amount: shopMin,
    dealer_min_order_amount: dealerMin,
    dealer_max_order_amount: num(settings.dealer_max_order_amount, 1000000000),
    amount_to_minimum: Math.max(0, minOrder - subtotal),
    meets_minimum: subtotal >= minOrder,
  };
}

app.get('/api/cart', auth, requireRole('client'), wrap(async (req, res) => {
  const cart = await cartPayload(req.user.id);
  res.json({ success: true, cart, items: cart.items, data: cart, ...cart });
}));

app.post('/api/cart/items', auth, requireRole('client'), wrap(async (req, res) => {
  const b = req.body || {};
  const productId = num(pick(b, 'product_id', 'productId', 'id'));
  const quantity = Math.floor(num(pick(b, 'quantity', 'qty'), 1));
  if (!productId) return bad(res, 400, 'product_id is required.');
  if (!quantity || quantity < 1) return bad(res, 400, 'Quantity must be at least 1.');
  const [products] = await query('SELECT id FROM products WHERE id = ? AND is_active = 1', [productId]);
  if (!products.length) return bad(res, 400, `Product ${productId} is not available.`);
  const saved = b.saved_for_later === undefined ? null : (b.saved_for_later ? 1 : 0);
  if (String(b.mode || '').toLowerCase() === 'set') {
    await query(
      `INSERT INTO cart_items (user_id, product_id, quantity, saved_for_later)
       VALUES (?, ?, ?, COALESCE(?, 0))
       ON DUPLICATE KEY UPDATE quantity = VALUES(quantity),
         saved_for_later = COALESCE(?, saved_for_later)`,
      [req.user.id, productId, quantity, saved, saved]
    );
  } else {
    await query(
      `INSERT INTO cart_items (user_id, product_id, quantity, saved_for_later)
       VALUES (?, ?, ?, COALESCE(?, 0))
       ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity),
         saved_for_later = COALESCE(?, saved_for_later)`,
      [req.user.id, productId, quantity, saved, saved]
    );
  }
  const cart = await cartPayload(req.user.id);
  const item = cart.items.find((i) => i.product_id === productId);
  res.status(201).json({ success: true, message: 'Added to cart.', item, cart, items: cart.items, data: cart });
}));

app.put('/api/cart/items/:id', auth, requireRole('client'), wrap(async (req, res) => {
  const b = req.body || {};
  const [rows] = await query(
    'SELECT * FROM cart_items WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]
  );
  if (!rows.length) return bad(res, 404, 'Cart item not found.');
  const quantityRaw = pick(b, 'quantity', 'qty');
  if (quantityRaw !== undefined && Math.floor(num(quantityRaw, -1)) === 0) {
    await query('DELETE FROM cart_items WHERE id = ?', [req.params.id]);
    const cart = await cartPayload(req.user.id);
    return res.json({ success: true, message: 'Cart item removed.', cart, items: cart.items, data: cart });
  }
  const quantity = quantityRaw === undefined
    ? Number(rows[0].quantity)
    : Math.floor(num(quantityRaw, 0));
  if (!quantity || quantity < 1) return bad(res, 400, 'Quantity must be at least 1.');
  const saved = b.saved_for_later === undefined && b.savedForLater === undefined
    ? Number(rows[0].saved_for_later)
    : ((b.saved_for_later ?? b.savedForLater) ? 1 : 0);
  await query(
    'UPDATE cart_items SET quantity = ?, saved_for_later = ? WHERE id = ?',
    [quantity, saved, req.params.id]
  );
  const cart = await cartPayload(req.user.id);
  const item = cart.items.find((i) => i.id === Number(req.params.id));
  return res.json({ success: true, message: 'Cart updated.', item, cart, items: cart.items, data: cart });
}));

app.delete('/api/cart/items/:id', auth, requireRole('client'), wrap(async (req, res) => {
  const [result] = await query(
    'DELETE FROM cart_items WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]
  );
  if (!result.affectedRows) return bad(res, 404, 'Cart item not found.');
  const cart = await cartPayload(req.user.id);
  res.json({ success: true, message: 'Cart item removed.', deleted: true, cart, items: cart.items, data: cart });
}));

app.delete('/api/cart', auth, requireRole('client'), wrap(async (req, res) => {
  await query('DELETE FROM cart_items WHERE user_id = ?', [req.user.id]);
  const cart = await cartPayload(req.user.id);
  res.json({ success: true, message: 'Cart cleared.', cart, items: [], data: cart });
}));

// ---------------------------------------------------------------------------
// Products (public catalogue)
// ---------------------------------------------------------------------------
app.get('/api/products/categories', wrap(async (req, res) => {
  const [rows] = await query(
    `SELECT category, COUNT(*) AS count FROM products WHERE is_active = 1
     GROUP BY category ORDER BY category`
  );
  const categories = rows.map((r) => ({ name: r.category, category: r.category, count: Number(r.count) }));
  res.json({ success: true, categories, data: categories });
}));

app.get('/api/products', wrap(async (req, res) => {
  const { page, limit, offset } = pagination(req, 100);
  const where = ['is_active = 1'];
  const params = [];
  const search = str(req.query.search || req.query.q);
  const category = str(req.query.category);
  const sectionSql = sectionWhere(req.query.section);
  if (sectionSql === null) {
    return bad(res, 400, 'Section must be small, high or dealer.');
  }
  if (search) {
    where.push('(name LIKE ? OR category LIKE ? OR description LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (category && category.toLowerCase() !== 'all') {
    where.push('category = ?');
    params.push(category);
  }
  if (sectionSql) where.push(`(${sectionSql})`);
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await query(`SELECT COUNT(*) AS total FROM products WHERE ${whereSql}`, params);
  const [rows] = await query(
    `SELECT * FROM products WHERE ${whereSql} ORDER BY category, name, pack_weight_kg LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const products = rows.map(productOut);
  res.json({
    success: true, products, data: products,
    total: Number(total), page, limit,
    totalPages: Math.max(1, Math.ceil(Number(total) / limit)),
  });
}));

// ---------------------------------------------------------------------------
// Orders (client)
// Two separate options: SHOP orders from Rs.500, DEALER orders
// (quintal/ton bulk, or order_type:'dealer') from Rs.5,000 up to
// Rs.10 crore. All limits are owner-editable in Settings. UPI orders
// get upi_discount_percent (default 2%) off the subtotal.
// ---------------------------------------------------------------------------
app.post('/api/orders', auth, requireRole('client'), wrap(async (req, res) => {
  const b = req.body || {};
  const rawItems = Array.isArray(b.items) ? b.items : [];
  if (!rawItems.length) return bad(res, 400, 'Order items are required.');

  const paymentMethod = String(pick(b, 'payment_method', 'paymentMethod') || 'cash').toLowerCase();
  if (!['cash', 'upi', 'online'].includes(paymentMethod)) {
    return bad(res, 400, 'Payment method must be cash, upi or online.');
  }
  const settings = await getSettings();
  const enabledKey = {
    cash: 'payment_cash_enabled', upi: 'payment_upi_enabled', online: 'payment_online_enabled',
  }[paymentMethod];
  if (Number(settings[enabledKey]) !== 1) {
    return bad(res, 400, `Payment by ${paymentMethod} is currently disabled. Please choose another payment method.`);
  }

  // Resolve products from the DB - never trust prices sent by the client.
  const lines = [];
  let subtotal = 0;
  for (const raw of rawItems) {
    const productId = num(pick(raw, 'product_id', 'productId', 'id'));
    const quantity = Math.floor(num(pick(raw, 'quantity', 'qty'), 0));
    if (!productId || quantity < 1) {
      return bad(res, 400, 'Each item needs a valid product_id and quantity of at least 1.');
    }
    const [rows] = await query('SELECT * FROM products WHERE id = ? AND is_active = 1', [productId]);
    if (!rows.length) return bad(res, 400, `Product ${productId} is not available.`);
    const p = rows[0];
    const lineTotal = Number(p.price) * quantity;
    subtotal += lineTotal;
    lines.push({ product: p, quantity, lineTotal });
  }

  const deliveryFee = num(settings.delivery_fee, 0) || 0;
  const hasDealerItem = lines.some((l) => sectionOf(l.product.pack_weight_kg) === 'dealer');
  const requestedType = String(pick(b, 'order_type', 'orderType') || '').toLowerCase();
  const orderType = (requestedType === 'dealer' || hasDealerItem) ? 'dealer' : 'shop';
  const shopMin = num(settings.shop_min_order_amount, num(settings.min_order_amount, 500));
  const dealerMin = num(settings.dealer_min_order_amount, 5000);
  const dealerMax = num(settings.dealer_max_order_amount, 1000000000);
  const requiredMin = orderType === 'dealer' ? dealerMin : shopMin;
  const upiPct = paymentMethod === 'upi' ? Math.min(50, Math.max(0, num(settings.upi_discount_percent, 2))) : 0;
  const discount = Math.round(subtotal * upiPct) / 100;
  const total = Math.round((subtotal - discount + deliveryFee) * 100) / 100;
  if (subtotal < requiredMin) {
    return bad(res, 400,
      orderType === 'dealer'
        ? `Dealer minimum order is Rs.${dealerMin} (quintal/ton bulk). Your order total is Rs.${subtotal}. Please add Rs.${dealerMin - subtotal} more.`
        : `Minimum order amount is Rs.${requiredMin} for shop orders. Your order total is Rs.${subtotal}. Please add Rs.${requiredMin - subtotal} more.`,
      { min_order_required: requiredMin, order_total: subtotal, short_by: requiredMin - subtotal, order_type: orderType });
  }
  if (orderType === 'dealer' && total > dealerMax) {
    return bad(res, 400,
      `Dealer orders can be up to Rs.${dealerMax} (Rs.10 crore) per order. Please split this order or call the company.`,
      { max_order_amount: dealerMax, order_total: total, order_type: orderType });
  }

  // Delivery address: explicit fields, else a saved address_id, else the
  // client's default saved address, else the profile address.
  let saved = null;
  const addressId = num(pick(b, 'address_id', 'addressId'));
  if (addressId) {
    const [rows] = await query(
      'SELECT * FROM addresses WHERE id = ? AND user_id = ?', [addressId, req.user.id]
    );
    if (!rows.length) return bad(res, 400, 'Saved address not found.');
    saved = rows[0];
  } else if (!str(b.address)) {
    const [rows] = await query(
      'SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id ASC LIMIT 1',
      [req.user.id]
    );
    if (rows.length) saved = rows[0];
  }
  const address = str(b.address) || (saved && saved.address) || req.user.address;
  if (!address) return bad(res, 400, 'Delivery address is required.');
  const otp = String(Math.floor(1000 + Math.random() * 9000));

  const [r] = await query(
    `INSERT INTO orders
       (client_id, order_type, status, payment_method, payment_status, subtotal, discount_amount, delivery_fee, total,
        address, area, city, pincode, latitude, longitude, delivery_otp_plain)
     VALUES (?, ?, 'placed', ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.user.id, orderType, paymentMethod, subtotal, discount, deliveryFee, total,
     address,
     str(b.area) || (saved && saved.area) || req.user.area,
     str(b.city) || (saved && saved.city) || req.user.city,
     str(b.pincode) || (saved && saved.pincode) || req.user.pincode,
     num(pick(b, 'latitude', 'lat'), saved ? saved.latitude : req.user.latitude),
     num(pick(b, 'longitude', 'lng', 'lon'), saved ? saved.longitude : req.user.longitude),
     otp]
  );
  const orderId = r.insertId;
  for (const line of lines) {
    await query(
      `INSERT INTO order_items (order_id, product_id, name, pack_size, pack_weight_kg, price, quantity, line_total, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [orderId, line.product.id, line.product.name, line.product.pack_size,
       line.product.pack_weight_kg, line.product.price, line.quantity, line.lineTotal,
       line.product.image_url]
    );
  }
  await addHistory(orderId, 'placed', 'Order placed by client.');
  if (b.clear_cart === true || b.clearCart === true) {
    const ids = lines.map((l) => l.product.id);
    await query(
      `DELETE FROM cart_items WHERE user_id = ? AND product_id IN (${ids.map(() => '?').join(',')})`,
      [req.user.id, ...ids]
    );
  }
  const [rows] = await query('SELECT * FROM orders WHERE id = ?', [orderId]);
  const order = await enrichOrder(rows[0], req.user.role);
  return res.status(201).json({
    success: true, message: 'Order placed successfully.',
    order, data: order,
    upi_id: paymentMethod === 'upi' ? settings.upi_id : undefined,
  });
}));

app.get('/api/orders/my', auth, requireRole('client'), wrap(async (req, res) => {
  const settings = await getSettings();
  const days = Math.max(0, num(settings.history_auto_delete_days, 30));
  const { page, limit, offset } = pagination(req, 50);
  // Customer view only: hidden/deleted orders are excluded, and
  // delivered/cancelled orders older than the history window
  // (history_auto_delete_days, default 30) drop out automatically.
  // The owner dashboard still sees every order.
  const where = [
    'o.client_id = ?', 'o.hidden_by_client = 0', 'o.deleted_by_client = 0',
    `NOT (o.status IN ('delivered','cancelled')
       AND COALESCE(o.delivered_at, o.updated_at, o.placed_at) < DATE_SUB(NOW(), INTERVAL ? DAY))`,
  ];
  const params = [req.user.id, days];
  const status = str(req.query.status);
  if (status && status.toLowerCase() !== 'all') {
    where.push('o.status = ?');
    params.push(status);
  }
  const search = str(req.query.search || req.query.q);
  if (search) {
    where.push(`(CAST(o.id AS CHAR) = ? OR o.status LIKE ? OR o.address LIKE ? OR o.area LIKE ?
      OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.name LIKE ?))`);
    params.push(search, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await query(
    `SELECT COUNT(*) AS total FROM orders o WHERE ${whereSql}`, params
  );
  const [rows] = await query(
    `SELECT o.* FROM orders o WHERE ${whereSql}
     ORDER BY o.placed_at DESC, o.id DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const orders = (await attachItems(rows)).map((o) => shapeOrder(o, req.user.role));
  res.json({
    success: true, orders, data: orders,
    total: Number(total), page, limit,
    totalPages: Math.max(1, Math.ceil(Number(total) / limit)),
  });
}));

app.get('/api/orders/:id', auth, wrap(async (req, res) => {
  const order = await getOrderForUser(req.params.id, req.user);
  if (!order) return bad(res, 404, 'Order not found.');
  const shaped = await enrichOrder(order, req.user.role);
  res.json({ success: true, order: shaped, data: shaped });
}));

app.get('/api/orders/:id/tracking', auth, wrap(async (req, res) => {
  const order = await getOrderForUser(req.params.id, req.user);
  if (!order) return bad(res, 404, 'Order not found.');
  const tracking = await buildTracking(order, req.user.role);
  res.json({ success: true, tracking, data: tracking, ...tracking });
}));

app.post('/api/orders/:id/cancel', auth, requireRole('client'), wrap(async (req, res) => {
  const order = await getOrderForUser(req.params.id, req.user);
  if (!order) return bad(res, 404, 'Order not found.');
  const reason = str(pick(req.body || {}, 'reason', 'cancel_reason'));
  if (!reason) return bad(res, 400, 'A cancellation reason is required.');
  if (!['placed', 'confirmed', 'preparing'].includes(order.status)) {
    return bad(res, 400, `Order cannot be cancelled now (status: ${order.status}). Please call the company.`);
  }
  await query(
    "UPDATE orders SET status = 'cancelled', cancel_reason = ? WHERE id = ?",
    [reason, order.id]
  );
  await addHistory(order.id, 'cancelled', `Cancelled by client: ${reason}`);
  const [rows] = await query('SELECT * FROM orders WHERE id = ?', [order.id]);
  const shaped = await enrichOrder(rows[0], req.user.role);
  res.json({ success: true, message: 'Order cancelled.', order: shaped, data: shaped });
}));

// Hide/delete from the client's own history. Only finished orders can be
// removed this way (confirmed, cancelled or delivered) - never an order
// that is placed, preparing, dispatched or on the way. The owner's
// record is never touched.
const CLIENT_REMOVABLE_STATUSES = ['confirmed', 'cancelled', 'delivered'];
app.post('/api/orders/:id/hide', auth, requireRole('client'), wrap(async (req, res) => {
  const order = await getOrderForUser(req.params.id, req.user);
  if (!order) return bad(res, 404, 'Order not found.');
  if (!CLIENT_REMOVABLE_STATUSES.includes(order.status)) {
    return bad(res, 400,
      `This order cannot be removed from history yet (status: ${order.status}). Only confirmed, cancelled or delivered orders can be hidden.`);
  }
  await query('UPDATE orders SET hidden_by_client = 1 WHERE id = ?', [order.id]);
  res.json({ success: true, message: 'Order removed from your history.' });
}));

app.delete('/api/orders/:id', auth, requireRole('client'), wrap(async (req, res) => {
  const order = await getOrderForUser(req.params.id, req.user);
  if (!order) return bad(res, 404, 'Order not found.');
  if (!CLIENT_REMOVABLE_STATUSES.includes(order.status)) {
    return bad(res, 400,
      `This order cannot be deleted yet (status: ${order.status}). Only confirmed, cancelled or delivered orders can be deleted.`);
  }
  await query(
    'UPDATE orders SET deleted_by_client = 1, hidden_by_client = 1 WHERE id = ?', [order.id]
  );
  res.json({ success: true, message: 'Order deleted from your history.', deleted: true, id: order.id });
}));

// ---------------------------------------------------------------------------
// Messages (client <-> owner chat, one thread per client)
// ---------------------------------------------------------------------------
app.get('/api/messages', auth, requireRole('client'), wrap(async (req, res) => {
  const [rows] = await query(
    'SELECT * FROM messages WHERE client_id = ? ORDER BY created_at ASC, id ASC',
    [req.user.id]
  );
  res.json({ success: true, messages: rows, data: rows });
}));

app.post('/api/messages', auth, requireRole('client'), wrap(async (req, res) => {
  const body = str(pick(req.body || {}, 'body', 'message', 'text'));
  if (!body) return bad(res, 400, 'Message text is required.');
  const [r] = await query(
    'INSERT INTO messages (client_id, sender_id, sender_role, body) VALUES (?, ?, ?, ?)',
    [req.user.id, req.user.id, 'client', body]
  );
  const [rows] = await query('SELECT * FROM messages WHERE id = ?', [r.insertId]);
  res.status(201).json({ success: true, message: rows[0], data: rows[0] });
}));

// ---------------------------------------------------------------------------
// Owner
// ---------------------------------------------------------------------------
const ownerOnly = [auth, requireRole('owner')];
const ORDER_STATUSES = ['placed', 'confirmed', 'preparing', 'dispatched', 'on_the_way', 'delivered', 'cancelled'];

app.get('/api/owner/dashboard', ...ownerOnly, wrap(async (req, res) => {
  const [[totals]] = await query(`
    SELECT
      (SELECT COUNT(*) FROM orders) AS total_orders,
      (SELECT COUNT(*) FROM orders WHERE DATE(placed_at) = CURDATE()) AS orders_today,
      (SELECT COUNT(*) FROM orders WHERE status IN ('placed','confirmed','preparing')) AS pending_orders,
      (SELECT COUNT(*) FROM orders WHERE status IN ('dispatched','on_the_way')) AS active_deliveries,
      (SELECT COUNT(*) FROM orders WHERE status = 'delivered') AS delivered_orders,
      (SELECT COUNT(*) FROM orders WHERE status = 'cancelled') AS cancelled_orders,
      (SELECT COALESCE(SUM(total),0) FROM orders WHERE status <> 'cancelled') AS total_revenue,
      (SELECT COALESCE(SUM(total),0) FROM orders WHERE status <> 'cancelled' AND DATE(placed_at) = CURDATE()) AS revenue_today,
      (SELECT COUNT(*) FROM users WHERE role = 'client' AND deleted_at IS NULL) AS total_clients,
      (SELECT COUNT(*) FROM users WHERE role = 'client' AND deleted_at IS NULL
         AND DATE(last_login_at) = CURDATE()) AS clients_logged_in_today,
      (SELECT COUNT(*) FROM users WHERE role = 'client' AND deleted_at IS NULL
         AND last_login_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)) AS clients_active_7d,
      (SELECT COUNT(*) FROM products WHERE is_active = 1) AS total_products,
      (SELECT COUNT(*) FROM products WHERE is_active = 1 AND stock <= 10) AS low_stock_products,
      (SELECT COUNT(*) FROM delivery_partners WHERE is_on_duty = 1) AS partners_on_duty
  `);
  const [statusRows] = await query(
    'SELECT status, COUNT(*) AS count FROM orders GROUP BY status'
  );
  const statusCounts = {};
  for (const s of ORDER_STATUSES) statusCounts[s] = 0;
  for (const r of statusRows) statusCounts[r.status] = Number(r.count);

  const [recent] = await query(`
    SELECT o.*, u.name AS client_name, u.shop_name AS client_shop, u.mobile AS client_mobile
    FROM orders o JOIN users u ON u.id = o.client_id
    ORDER BY o.placed_at DESC, o.id DESC LIMIT 10
  `);
  const recentOrders = (await attachItems(recent)).map((o) => shapeOrder(o, 'owner'));

  // Sales for the last 12 months (cancelled orders excluded), oldest first.
  const [monthRows] = await query(`
    SELECT DATE_FORMAT(placed_at, '%Y-%m') AS month,
           COALESCE(SUM(total),0) AS sales, COUNT(*) AS orders
    FROM orders
    WHERE status <> 'cancelled'
      AND placed_at >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 11 MONTH)
    GROUP BY DATE_FORMAT(placed_at, '%Y-%m')
  `);
  const byMonth = new Map(monthRows.map((r) => [r.month, r]));
  const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const monthlySales = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const row = byMonth.get(key);
    monthlySales.push({
      month: key,
      label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`,
      sales: row ? Number(row.sales) : 0,
      orders: row ? Number(row.orders) : 0,
    });
  }

  const dashboard = {
    total_orders: Number(totals.total_orders),
    orders_today: Number(totals.orders_today),
    pending_orders: Number(totals.pending_orders),
    active_deliveries: Number(totals.active_deliveries),
    delivered_orders: Number(totals.delivered_orders),
    cancelled_orders: Number(totals.cancelled_orders),
    total_revenue: Number(totals.total_revenue),
    revenue_today: Number(totals.revenue_today),
    total_clients: Number(totals.total_clients),
    clients_total: Number(totals.total_clients),
    clients_logged_in_today: Number(totals.clients_logged_in_today),
    clients_active_7d: Number(totals.clients_active_7d),
    monthly_sales: monthlySales,
    counts_by_status: statusCounts,
    total_products: Number(totals.total_products),
    low_stock_products: Number(totals.low_stock_products),
    partners_on_duty: Number(totals.partners_on_duty),
    status_counts: statusCounts,
    recent_orders: recentOrders,
  };
  res.json({ success: true, dashboard, data: dashboard, ...dashboard });
}));

app.get('/api/owner/orders', ...ownerOnly, wrap(async (req, res) => {
  const { page, limit, offset } = pagination(req, 50);
  const where = [];
  const params = [];
  const status = str(req.query.status);
  const search = str(req.query.search || req.query.q);
  if (status && status !== 'all') { where.push('o.status = ?'); params.push(status); }
  if (search) {
    where.push('(u.name LIKE ? OR u.shop_name LIKE ? OR u.mobile LIKE ? OR CAST(o.id AS CHAR) = ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, search);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await query(
    `SELECT COUNT(*) AS total FROM orders o JOIN users u ON u.id = o.client_id ${whereSql}`, params
  );
  const [rows] = await query(
    `SELECT o.*, u.name AS client_name, u.shop_name AS client_shop,
            u.mobile AS client_mobile, u.email AS client_email
     FROM orders o JOIN users u ON u.id = o.client_id ${whereSql}
     ORDER BY o.placed_at DESC, o.id DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const orders = (await attachItems(rows)).map((o) => shapeOrder(o, 'owner'));
  res.json({
    success: true, orders, data: orders,
    total: Number(total), page, limit,
    totalPages: Math.max(1, Math.ceil(Number(total) / limit)),
  });
}));

app.get('/api/owner/orders/:id', ...ownerOnly, wrap(async (req, res) => {
  const [rows] = await query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
  if (!rows.length) return bad(res, 404, 'Order not found.');
  // enrichOrder masks the OTP as **** for the owner and adds timeline,
  // otp_verified / otp_attempts / otp_verified_at and cancel_reason.
  const order = await enrichOrder(rows[0], 'owner');
  res.json({ success: true, order, data: order });
}));

app.delete('/api/owner/orders/:id', ...ownerOnly, wrap(async (req, res) => {
  const [rows] = await query('SELECT id FROM orders WHERE id = ?', [req.params.id]);
  if (!rows.length) return bad(res, 404, 'Order not found.');
  await query('DELETE FROM orders WHERE id = ?', [req.params.id]);
  res.json({ success: true, message: 'Order deleted.', deleted: true, id: Number(req.params.id) });
}));

// Every active order with godown / shop / partner / ETA for the live map.
app.get('/api/owner/tracking', ...ownerOnly, wrap(async (req, res) => {
  const [rows] = await query(
    `SELECT * FROM orders
     WHERE status IN ('placed','confirmed','preparing','dispatched','on_the_way')
     ORDER BY placed_at DESC, id DESC LIMIT 200`
  );
  const tracking = [];
  for (const order of rows) {
    const t = await buildTracking(order, 'owner');
    tracking.push({
      ...t,
      total: Number(order.total),
      payment_method: order.payment_method,
      payment_status: order.payment_status,
    });
  }
  res.json({ success: true, tracking, orders: tracking, data: tracking, total: tracking.length });
}));

app.put('/api/owner/orders/:id/status', ...ownerOnly, wrap(async (req, res) => {
  const status = str(pick(req.body || {}, 'status'));
  if (!ORDER_STATUSES.includes(status)) {
    return bad(res, 400, `Status must be one of: ${ORDER_STATUSES.join(', ')}.`);
  }
  const [rows] = await query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
  if (!rows.length) return bad(res, 404, 'Order not found.');
  const sets = ['status = ?'];
  const params = [status];
  if (status === 'delivered') {
    sets.push('delivered_at = COALESCE(delivered_at, NOW())', "payment_status = 'paid'");
  }
  if (status === 'cancelled') {
    sets.push('cancel_reason = ?');
    params.push(str(pick(req.body || {}, 'reason', 'cancel_reason')) || 'Cancelled by owner');
  }
  params.push(req.params.id);
  await query(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`, params);
  if (rows[0].status !== status) {
    const note = status === 'cancelled'
      ? `Cancelled by owner: ${str(pick(req.body || {}, 'reason', 'cancel_reason')) || 'Cancelled by owner'}`
      : `Status changed to ${status} by owner.`;
    await addHistory(req.params.id, status, note);
  }
  const [updated] = await query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
  const order = await enrichOrder(updated[0], 'owner');
  res.json({ success: true, message: `Order status updated to ${status}.`, order, data: order });
}));

app.post('/api/owner/orders/:id/assign', ...ownerOnly, wrap(async (req, res) => {
  const b = req.body || {};
  const partnerRef = num(pick(b, 'delivery_partner_id', 'deliveryPartnerId', 'partner_id', 'partnerId', 'user_id', 'userId'));
  if (!partnerRef) return bad(res, 400, 'delivery_partner_id is required.');
  // Accept either a delivery_partners.id or the delivery user's users.id.
  let [partners] = await query(
    `SELECT dp.*, u.name, u.mobile FROM delivery_partners dp
     JOIN users u ON u.id = dp.user_id WHERE dp.id = ?`, [partnerRef]
  );
  if (!partners.length) {
    [partners] = await query(
      `SELECT dp.*, u.name, u.mobile FROM delivery_partners dp
       JOIN users u ON u.id = dp.user_id WHERE dp.user_id = ?`, [partnerRef]
    );
  }
  if (!partners.length) {
    // Maybe it is a delivery user with no partner row yet - create one.
    const [users] = await query("SELECT * FROM users WHERE id = ? AND role = 'delivery'", [partnerRef]);
    if (!users.length) return bad(res, 404, 'Delivery partner not found.');
    const created = await partnerRowFor(users[0].id, true);
    partners = [{ ...created, name: users[0].name, mobile: users[0].mobile }];
  }
  const partner = partners[0];
  const [orders] = await query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
  if (!orders.length) return bad(res, 404, 'Order not found.');
  if (['delivered', 'cancelled'].includes(orders[0].status)) {
    return bad(res, 400, `Cannot assign a partner to a ${orders[0].status} order.`);
  }
  const nextStatus = ['placed', 'confirmed', 'preparing'].includes(orders[0].status)
    ? 'dispatched' : orders[0].status;
  await query(
    `UPDATE orders SET delivery_partner_id = ?, partner_name = ?, partner_mobile = ?,
       partner_latitude = ?, partner_longitude = ?, status = ?
     WHERE id = ?`,
    [partner.id, partner.name, partner.mobile, partner.latitude, partner.longitude,
     nextStatus, req.params.id]
  );
  if (nextStatus !== orders[0].status) {
    await addHistory(req.params.id, nextStatus, `Assigned to delivery partner ${partner.name}.`);
  }
  const [updated] = await query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
  const order = await enrichOrder(updated[0], 'owner');
  res.json({ success: true, message: `Order assigned to ${partner.name}.`, order, data: order });
}));

app.get('/api/owner/delivery-partners', ...ownerOnly, wrap(async (req, res) => {
  const [rows] = await query(`
    SELECT dp.id, dp.user_id, dp.vehicle_number, dp.is_on_duty,
           dp.latitude, dp.longitude, dp.location_updated_at,
           u.name, u.email, u.mobile,
           (SELECT COUNT(*) FROM orders o WHERE o.delivery_partner_id = dp.id
              AND o.status IN ('dispatched','on_the_way')) AS active_orders
    FROM delivery_partners dp JOIN users u ON u.id = dp.user_id
    ORDER BY dp.is_on_duty DESC, u.name
  `);
  const partners = rows.map((r) => ({
    ...r,
    is_on_duty: Number(r.is_on_duty),
    latitude: r.latitude == null ? null : Number(r.latitude),
    longitude: r.longitude == null ? null : Number(r.longitude),
    active_orders: Number(r.active_orders),
  }));
  res.json({ success: true, delivery_partners: partners, partners, data: partners });
}));

app.get('/api/owner/clients', ...ownerOnly, wrap(async (req, res) => {
  const { page, limit, offset } = pagination(req, 100);
  const where = ["u.role = 'client'", 'u.deleted_at IS NULL'];
  const params = [];
  const search = str(req.query.search || req.query.q);
  if (search) {
    where.push('(u.name LIKE ? OR u.shop_name LIKE ? OR u.mobile LIKE ? OR u.email LIKE ? OR u.area LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await query(`SELECT COUNT(*) AS total FROM users u WHERE ${whereSql}`, params);
  const [rows] = await query(
    `SELECT u.*,
       (SELECT COUNT(*) FROM orders o WHERE o.client_id = u.id) AS total_orders,
       (SELECT COUNT(*) FROM orders o WHERE o.client_id = u.id AND o.status = 'delivered') AS delivered_orders,
       (SELECT COUNT(*) FROM orders o WHERE o.client_id = u.id AND o.status = 'confirmed') AS confirmed_orders,
       (SELECT COUNT(*) FROM orders o WHERE o.client_id = u.id AND o.status = 'cancelled') AS cancelled_orders,
       (SELECT COALESCE(SUM(o.total),0) FROM orders o WHERE o.client_id = u.id AND o.status <> 'cancelled') AS total_spent,
       (SELECT MAX(o.placed_at) FROM orders o WHERE o.client_id = u.id) AS last_order_at
     FROM users u WHERE ${whereSql}
     ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const clients = rows.map((r) => ({
    ...publicUser(r),
    total_orders: Number(r.total_orders),
    order_count: Number(r.total_orders),
    delivered_orders: Number(r.delivered_orders),
    confirmed_orders: Number(r.confirmed_orders),
    cancelled_orders: Number(r.cancelled_orders),
    total_spent: Number(r.total_spent),
    last_order_at: r.last_order_at,
  }));
  res.json({
    success: true, clients, data: clients,
    total: Number(total), page, limit,
    totalPages: Math.max(1, Math.ceil(Number(total) / limit)),
  });
}));

async function clientDetail(clientId) {
  const [rows] = await query(
    "SELECT * FROM users WHERE id = ? AND role = 'client'", [clientId]
  );
  if (!rows.length) return null;
  const [[counts]] = await query(
    `SELECT COUNT(*) AS total,
       SUM(status = 'delivered') AS delivered,
       SUM(status = 'confirmed') AS confirmed,
       SUM(status = 'cancelled') AS cancelled,
       SUM(status IN ('placed','preparing','dispatched','on_the_way')) AS active,
       COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total ELSE 0 END),0) AS total_spent
     FROM orders WHERE client_id = ?`,
    [clientId]
  );
  const [orderRows] = await query(
    'SELECT * FROM orders WHERE client_id = ? ORDER BY placed_at DESC, id DESC LIMIT 200',
    [clientId]
  );
  const orders = (await attachItems(orderRows)).map((o) => shapeOrder(o, 'owner'));
  const customer = publicUser(rows[0]);
  return {
    customer, client: customer,
    counts: {
      total: Number(counts.total || 0),
      delivered: Number(counts.delivered || 0),
      confirmed: Number(counts.confirmed || 0),
      cancelled: Number(counts.cancelled || 0),
      active: Number(counts.active || 0),
      total_spent: Number(counts.total_spent || 0),
    },
    orders,
  };
}

app.get('/api/owner/clients/:id', ...ownerOnly, wrap(async (req, res) => {
  const detail = await clientDetail(req.params.id);
  if (!detail) return bad(res, 404, 'Customer not found.');
  res.json({ success: true, ...detail, data: detail });
}));

// Owner adds a customer directly, without the customer registering first.
app.post('/api/owner/clients', ...ownerOnly, wrap(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name);
  const mobile = str(pick(b, 'mobile', 'phone'));
  const email = str(b.email) ? str(b.email).toLowerCase()
    : (mobile ? `${mobile}@mobile.karanroyal.in` : null);
  if (!name) return bad(res, 400, 'Customer name is required.');
  if (!email && !mobile) return bad(res, 400, 'Customer email or mobile is required.');
  const password = pick(b, 'password') || 'Client@123';
  if (String(password).length < 6) return bad(res, 400, 'Password must be at least 6 characters.');
  const [existing] = await query(
    'SELECT * FROM users WHERE email = ? OR (mobile IS NOT NULL AND mobile = ?)',
    [email, mobile || '']
  );
  if (existing.length && !existing[0].deleted_at) {
    return bad(res, 409, 'A customer with this email or mobile already exists.');
  }
  const hash = await bcrypt.hash(String(password), 10);
  let clientId;
  if (existing.length) {
    // Reactivate a soft-deleted customer instead of breaking order history.
    clientId = existing[0].id;
    await query(
      `UPDATE users SET name = ?, email = ?, mobile = ?, password_hash = ?,
         shop_name = ?, address = ?, area = ?, city = ?, pincode = ?,
         latitude = ?, longitude = ?, is_blocked = 0, deleted_at = NULL
       WHERE id = ?`,
      [name, email, mobile, hash,
       str(pick(b, 'shop_name', 'shopName', 'shop')), str(b.address), str(b.area),
       str(b.city), str(b.pincode),
       num(pick(b, 'latitude', 'lat')), num(pick(b, 'longitude', 'lng', 'lon')), clientId]
    );
  } else {
    const [r] = await query(
      `INSERT INTO users (name, email, mobile, password_hash, role, shop_name, address, area, city, pincode, latitude, longitude)
       VALUES (?, ?, ?, ?, 'client', ?, ?, ?, ?, ?, ?, ?)`,
      [name, email, mobile, hash,
       str(pick(b, 'shop_name', 'shopName', 'shop')), str(b.address), str(b.area),
       str(b.city), str(b.pincode),
       num(pick(b, 'latitude', 'lat')), num(pick(b, 'longitude', 'lng', 'lon'))]
    );
    clientId = r.insertId;
  }
  if (str(b.address)) {
    const [[{ c }]] = await query('SELECT COUNT(*) AS c FROM addresses WHERE user_id = ?', [clientId]);
    if (Number(c) === 0) {
      await query(
        `INSERT INTO addresses (user_id, label, address, area, city, pincode, latitude, longitude, is_default)
         VALUES (?, 'Shop', ?, ?, ?, ?, ?, ?, 1)`,
        [clientId, str(b.address), str(b.area), str(b.city), str(b.pincode),
         num(pick(b, 'latitude', 'lat')), num(pick(b, 'longitude', 'lng', 'lon'))]
      );
    }
  }
  const detail = await clientDetail(clientId);
  res.status(201).json({
    success: true, message: 'Customer added.',
    customer: detail.customer, client: detail.customer, data: detail.customer,
  });
}));

app.put('/api/owner/clients/:id', ...ownerOnly, wrap(async (req, res) => {
  const b = req.body || {};
  const [rows] = await query(
    "SELECT * FROM users WHERE id = ? AND role = 'client' AND deleted_at IS NULL", [req.params.id]
  );
  if (!rows.length) return bad(res, 404, 'Customer not found.');
  const cur = rows[0];
  const email = str(b.email) ? str(b.email).toLowerCase() : cur.email;
  const mobile = b.mobile === undefined && b.phone === undefined
    ? cur.mobile : str(pick(b, 'mobile', 'phone'));
  const [dup] = await query(
    'SELECT id FROM users WHERE id <> ? AND (email = ? OR (mobile IS NOT NULL AND mobile = ?))',
    [cur.id, email, mobile || '']
  );
  if (dup.length) return bad(res, 409, 'This email or mobile is already used by another account.');
  const sets = [
    'name = ?', 'email = ?', 'mobile = ?', 'shop_name = ?', 'address = ?',
    'area = ?', 'city = ?', 'pincode = ?', 'latitude = ?', 'longitude = ?',
  ];
  const params = [
    str(b.name) || cur.name, email, mobile,
    b.shop_name === undefined && b.shopName === undefined && b.shop === undefined
      ? cur.shop_name : str(pick(b, 'shop_name', 'shopName', 'shop')),
    b.address === undefined ? cur.address : str(b.address),
    b.area === undefined ? cur.area : str(b.area),
    b.city === undefined ? cur.city : str(b.city),
    b.pincode === undefined ? cur.pincode : str(b.pincode),
    b.latitude === undefined && b.lat === undefined ? cur.latitude : num(pick(b, 'latitude', 'lat')),
    b.longitude === undefined && b.lng === undefined ? cur.longitude : num(pick(b, 'longitude', 'lng', 'lon')),
  ];
  if (b.password) {
    if (String(b.password).length < 6) return bad(res, 400, 'Password must be at least 6 characters.');
    sets.push('password_hash = ?');
    params.push(await bcrypt.hash(String(b.password), 10));
  }
  if (b.is_blocked !== undefined || b.blocked !== undefined) {
    sets.push('is_blocked = ?');
    params.push((b.is_blocked ?? b.blocked) ? 1 : 0);
  }
  params.push(cur.id);
  await query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
  const detail = await clientDetail(cur.id);
  res.json({
    success: true, message: 'Customer updated.',
    customer: detail.customer, client: detail.customer, data: detail.customer,
  });
}));

app.post('/api/owner/clients/:id/block', ...ownerOnly, wrap(async (req, res) => {
  const [rows] = await query(
    "SELECT * FROM users WHERE id = ? AND role = 'client' AND deleted_at IS NULL", [req.params.id]
  );
  if (!rows.length) return bad(res, 404, 'Customer not found.');
  const b = req.body || {};
  const raw = b.blocked ?? b.is_blocked ?? b.block;
  const blocked = raw === undefined ? Number(rows[0].is_blocked) !== 1 : !!raw;
  await query('UPDATE users SET is_blocked = ? WHERE id = ?', [blocked ? 1 : 0, req.params.id]);
  const detail = await clientDetail(req.params.id);
  res.json({
    success: true,
    message: blocked ? 'Customer blocked.' : 'Customer unblocked.',
    blocked, customer: detail.customer, client: detail.customer, data: detail.customer,
  });
}));

// Soft delete: block + deleted_at, excluded from the customer list.
// The row (and its orders) stays, so order history and foreign keys
// are never broken. The customer can no longer log in.
app.delete('/api/owner/clients/:id', ...ownerOnly, wrap(async (req, res) => {
  const [rows] = await query(
    "SELECT id FROM users WHERE id = ? AND role = 'client'", [req.params.id]
  );
  if (!rows.length) return bad(res, 404, 'Customer not found.');
  await query(
    'UPDATE users SET is_blocked = 1, deleted_at = NOW() WHERE id = ?', [req.params.id]
  );
  res.json({ success: true, message: 'Customer deleted.', deleted: true, id: Number(req.params.id) });
}));

// Owner product management (list includes inactive products).
app.get('/api/owner/products', ...ownerOnly, wrap(async (req, res) => {
  const { page, limit, offset } = pagination(req, 200);
  const where = [];
  const params = [];
  const search = str(req.query.search || req.query.q);
  const category = str(req.query.category);
  const sectionSql = sectionWhere(req.query.section);
  if (sectionSql === null) {
    return bad(res, 400, 'Section must be small, high or dealer.');
  }
  if (search) { where.push('(name LIKE ? OR category LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
  if (category && category !== 'all') { where.push('category = ?'); params.push(category); }
  if (sectionSql) where.push(`(${sectionSql})`);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await query(`SELECT COUNT(*) AS total FROM products ${whereSql}`, params);
  const [rows] = await query(
    `SELECT * FROM products ${whereSql} ORDER BY category, name, pack_weight_kg LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const products = rows.map(productOut);
  res.json({
    success: true, products, data: products,
    total: Number(total), page, limit,
    totalPages: Math.max(1, Math.ceil(Number(total) / limit)),
  });
}));

function productFields(b, existing = {}) {
  const price = num(b.price, existing.price);
  return {
    name: str(b.name) || existing.name,
    category: str(b.category) || existing.category || 'General',
    pack_size: str(pick(b, 'pack_size', 'packSize')) || existing.pack_size || '1 kg',
    pack_weight_kg: num(pick(b, 'pack_weight_kg', 'packWeightKg'), existing.pack_weight_kg ?? 1),
    price,
    mrp: num(b.mrp, existing.mrp ?? (price ? Math.round(price * 1.2) : 0)),
    unit: str(b.unit) || existing.unit || 'pack',
    image_url: str(pick(b, 'image_url', 'imageUrl')) ?? existing.image_url ?? '',
    description: str(b.description) ?? existing.description ?? '',
    is_active: b.is_active === undefined && b.isActive === undefined
      ? (existing.is_active ?? 1)
      : (Number(pick(b, 'is_active', 'isActive')) ? 1 : 0),
    stock: Math.floor(num(b.stock, existing.stock ?? 100)),
  };
}

app.post('/api/owner/products', ...ownerOnly, wrap(async (req, res) => {
  const f = productFields(req.body || {});
  if (!f.name || f.price === null || f.price < 0) {
    return bad(res, 400, 'Product name and a valid price are required.');
  }
  try {
    const [r] = await query(
      `INSERT INTO products (name, category, pack_size, pack_weight_kg, price, mrp, unit, image_url, description, is_active, stock)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [f.name, f.category, f.pack_size, f.pack_weight_kg, f.price, f.mrp,
       f.unit, f.image_url, f.description, f.is_active, f.stock]
    );
    const [rows] = await query('SELECT * FROM products WHERE id = ?', [r.insertId]);
    const product = productOut(rows[0]);
    return res.status(201).json({ success: true, message: 'Product added.', product, data: product });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return bad(res, 409, 'A product with this name and pack size already exists.');
    }
    throw err;
  }
}));

app.put('/api/owner/products/:id', ...ownerOnly, wrap(async (req, res) => {
  const [rows] = await query('SELECT * FROM products WHERE id = ?', [req.params.id]);
  if (!rows.length) return bad(res, 404, 'Product not found.');
  const f = productFields(req.body || {}, rows[0]);
  try {
    await query(
      `UPDATE products SET name = ?, category = ?, pack_size = ?, pack_weight_kg = ?,
         price = ?, mrp = ?, unit = ?, image_url = ?, description = ?, is_active = ?, stock = ?
       WHERE id = ?`,
      [f.name, f.category, f.pack_size, f.pack_weight_kg, f.price, f.mrp,
       f.unit, f.image_url, f.description, f.is_active, f.stock, req.params.id]
    );
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return bad(res, 409, 'A product with this name and pack size already exists.');
    }
    throw err;
  }
  const [updated] = await query('SELECT * FROM products WHERE id = ?', [req.params.id]);
  const product = productOut(updated[0]);
  res.json({ success: true, message: 'Product updated.', product, data: product });
}));

// Soft delete by default (order history keeps its product reference and the
// product disappears from the catalogue). ?hard=1 deletes the row for real.
app.delete('/api/owner/products/:id', ...ownerOnly, wrap(async (req, res) => {
  const [rows] = await query('SELECT id FROM products WHERE id = ?', [req.params.id]);
  if (!rows.length) return bad(res, 404, 'Product not found.');
  if (String(req.query.hard) === '1') {
    await query('DELETE FROM products WHERE id = ?', [req.params.id]);
  } else {
    await query('UPDATE products SET is_active = 0 WHERE id = ?', [req.params.id]);
  }
  res.json({ success: true, message: 'Product deleted.', deleted: true, id: Number(req.params.id) });
}));

app.get('/api/owner/settings', ...ownerOnly, wrap(async (req, res) => {
  const settings = typedSettings(await getSettings());
  res.json({ success: true, settings, data: settings });
}));

app.put('/api/owner/settings', ...ownerOnly, wrap(async (req, res) => {
  const b = req.body || {};
  const rawIncoming = (b.settings && typeof b.settings === 'object') ? b.settings : b;
  // Friendly aliases from dashboard toggles/fields.
  const incoming = { ...rawIncoming };
  const aliases = {
    payment_cash: 'payment_cash_enabled', payment_upi: 'payment_upi_enabled',
    payment_online: 'payment_online_enabled',
    godown_lat: 'godown_latitude', godown_lng: 'godown_longitude',
    godown_lon: 'godown_longitude',
  };
  for (const [from, to] of Object.entries(aliases)) {
    if (incoming[from] !== undefined && incoming[to] === undefined) incoming[to] = incoming[from];
    delete incoming[from];
  }
  // The old bulk-pack minimums no longer exist.
  delete incoming.min_order_bulk_2kg;
  delete incoming.min_order_bulk_3kg;
  for (const k of ['min_order_amount', 'shop_min_order_amount', 'dealer_min_order_amount',
    'dealer_max_order_amount', 'upi_discount_percent']) {
    if (incoming[k] !== undefined && !(Number(incoming[k]) >= 0)) {
      return bad(res, 400, `${k} must be a number of 0 or more.`);
    }
  }
  // Keep the legacy key in sync with the shop minimum.
  if (incoming.shop_min_order_amount !== undefined && incoming.min_order_amount === undefined) {
    incoming.min_order_amount = incoming.shop_min_order_amount;
  }
  if (incoming.history_auto_delete_days !== undefined
      && !(Number(incoming.history_auto_delete_days) >= 0)) {
    return bad(res, 400, 'History auto-delete days must be a number of 0 or more.');
  }
  if (incoming.godown_latitude !== undefined
      && !(Number(incoming.godown_latitude) >= -90 && Number(incoming.godown_latitude) <= 90)) {
    return bad(res, 400, 'Godown latitude must be between -90 and 90.');
  }
  if (incoming.godown_longitude !== undefined
      && !(Number(incoming.godown_longitude) >= -180 && Number(incoming.godown_longitude) <= 180)) {
    return bad(res, 400, 'Godown longitude must be between -180 and 180.');
  }
  const entries = Object.entries(incoming).filter(
    ([k, v]) => typeof k === 'string' && k.length <= 100 && v !== undefined && typeof v !== 'object'
  );
  if (!entries.length) return bad(res, 400, 'No settings to update.');
  for (const [k, v] of entries) {
    // Booleans from dashboard toggles become 1/0 for *_enabled keys.
    const value = typeof v === 'boolean' ? (v ? '1' : '0') : String(v);
    await query(
      'INSERT INTO settings (`k`, `v`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `v` = VALUES(`v`)',
      [k, value]
    );
  }
  const settings = typedSettings(await getSettings());
  res.json({ success: true, message: 'Settings saved.', settings, data: settings });
}));

// What to prepare/pack: quantities grouped by product across open orders.
app.get('/api/owner/production-summary', ...ownerOnly, wrap(async (req, res) => {
  const statusParam = str(req.query.status);
  const statuses = statusParam
    ? statusParam.split(',').map((s) => s.trim()).filter((s) => ORDER_STATUSES.includes(s))
    : ['placed', 'confirmed', 'preparing'];
  const effective = statuses.length ? statuses : ['placed', 'confirmed', 'preparing'];
  const [rows] = await query(
    `SELECT oi.name, oi.pack_size, oi.pack_weight_kg,
            SUM(oi.quantity) AS total_quantity,
            SUM(oi.quantity * oi.pack_weight_kg) AS total_weight_kg,
            COUNT(DISTINCT oi.order_id) AS orders_count,
            SUM(oi.line_total) AS total_value
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status IN (${effective.map(() => '?').join(',')})
     GROUP BY oi.name, oi.pack_size, oi.pack_weight_kg
     ORDER BY oi.name, oi.pack_weight_kg`,
    effective
  );
  const items = rows.map((r) => ({
    name: r.name,
    pack_size: r.pack_size,
    pack_weight_kg: Number(r.pack_weight_kg),
    total_quantity: Number(r.total_quantity),
    total_weight_kg: Math.round(Number(r.total_weight_kg) * 1000) / 1000,
    orders_count: Number(r.orders_count),
    total_value: Number(r.total_value),
  }));
  const summary = {
    statuses: effective,
    items,
    total_items: items.reduce((s, i) => s + i.total_quantity, 0),
    total_weight_kg: Math.round(items.reduce((s, i) => s + i.total_weight_kg, 0) * 1000) / 1000,
    total_value: items.reduce((s, i) => s + i.total_value, 0),
  };
  res.json({ success: true, summary, items, data: summary });
}));

// Owner message threads.
app.get('/api/owner/messages', ...ownerOnly, wrap(async (req, res) => {
  const [rows] = await query(`
    SELECT m.client_id, u.name AS client_name, u.shop_name AS client_shop, u.mobile AS client_mobile,
           COUNT(*) AS message_count, MAX(m.created_at) AS last_message_at,
           (SELECT body FROM messages WHERE client_id = m.client_id ORDER BY id DESC LIMIT 1) AS last_message
    FROM messages m JOIN users u ON u.id = m.client_id
    GROUP BY m.client_id, u.name, u.shop_name, u.mobile
    ORDER BY last_message_at DESC
  `);
  const threads = rows.map((r) => ({ ...r, message_count: Number(r.message_count) }));
  res.json({ success: true, threads, data: threads });
}));

app.get('/api/owner/messages/:clientId', ...ownerOnly, wrap(async (req, res) => {
  const [rows] = await query(
    'SELECT * FROM messages WHERE client_id = ? ORDER BY created_at ASC, id ASC',
    [req.params.clientId]
  );
  res.json({ success: true, messages: rows, data: rows });
}));

app.post('/api/owner/messages/:clientId', ...ownerOnly, wrap(async (req, res) => {
  const body = str(pick(req.body || {}, 'body', 'message', 'text'));
  if (!body) return bad(res, 400, 'Message text is required.');
  const [clients] = await query(
    "SELECT id FROM users WHERE id = ? AND role = 'client'", [req.params.clientId]
  );
  if (!clients.length) return bad(res, 404, 'Client not found.');
  const [r] = await query(
    'INSERT INTO messages (client_id, sender_id, sender_role, body) VALUES (?, ?, ?, ?)',
    [req.params.clientId, req.user.id, 'owner', body]
  );
  const [rows] = await query('SELECT * FROM messages WHERE id = ?', [r.insertId]);
  res.status(201).json({ success: true, message: rows[0], data: rows[0] });
}));

// ---------------------------------------------------------------------------
// Delivery partner
// ---------------------------------------------------------------------------
const deliveryOnly = [auth, requireRole('delivery')];

app.post('/api/delivery/duty', ...deliveryOnly, wrap(async (req, res) => {
  const b = req.body || {};
  const raw = pick(b, 'is_on_duty', 'isOnDuty', 'on_duty', 'onDuty', 'available', 'duty');
  if (raw === undefined) return bad(res, 400, 'is_on_duty (true/false) is required.');
  const isOnDuty = (raw === true || raw === 1 || raw === '1' || raw === 'true' || raw === 'on') ? 1 : 0;
  const partner = await partnerRowFor(req.user.id, true);
  const vehicle = str(pick(b, 'vehicle_number', 'vehicleNumber'));
  await query(
    'UPDATE delivery_partners SET is_on_duty = ?, vehicle_number = COALESCE(?, vehicle_number) WHERE id = ?',
    [isOnDuty, vehicle, partner.id]
  );
  const updated = await partnerRowFor(req.user.id);
  const data = {
    ...updated,
    is_on_duty: Number(updated.is_on_duty),
    name: req.user.name, mobile: req.user.mobile,
  };
  res.json({
    success: true,
    message: isOnDuty ? 'You are now ON duty.' : 'You are now OFF duty.',
    partner: data, data,
  });
}));

app.post('/api/delivery/location', ...deliveryOnly, wrap(async (req, res) => {
  const b = req.body || {};
  const latitude = num(pick(b, 'latitude', 'lat'));
  const longitude = num(pick(b, 'longitude', 'lng', 'lon'));
  if (latitude === null || longitude === null) {
    return bad(res, 400, 'latitude and longitude are required.');
  }
  const partner = await partnerRowFor(req.user.id, true);
  // GPS is only accepted while the partner is on duty.
  if (Number(partner.is_on_duty) !== 1) {
    return bad(res, 403, 'You are OFF duty. Turn duty ON to share your location.');
  }
  const areaName = str(pick(b, 'area_name', 'areaName', 'current_area', 'area'));
  await query(
    'UPDATE delivery_partners SET latitude = ?, longitude = ?, location_updated_at = NOW() WHERE id = ?',
    [latitude, longitude, partner.id]
  );
  // Push the live position (and current area name, when sent) onto every
  // active assigned order so client tracking and the owner map move live.
  const [result] = await query(
    `UPDATE orders SET partner_latitude = ?, partner_longitude = ?,
       partner_location_updated_at = NOW(),
       current_area = COALESCE(?, current_area)
     WHERE delivery_partner_id = ? AND status IN ('dispatched','on_the_way')`,
    [latitude, longitude, areaName, partner.id]
  );
  res.json({
    success: true, message: 'Location updated.',
    latitude, longitude, current_area: areaName,
    active_orders_updated: result.affectedRows,
  });
}));

app.get('/api/delivery/orders', ...deliveryOnly, wrap(async (req, res) => {
  const partner = await partnerRowFor(req.user.id, true);
  const where = ['o.delivery_partner_id = ?'];
  const params = [partner.id];
  const status = str(req.query.status);
  if (status && status !== 'all') { where.push('o.status = ?'); params.push(status); }
  const [rows] = await query(
    `SELECT o.*, u.name AS client_name, u.shop_name AS client_shop, u.mobile AS client_mobile
     FROM orders o JOIN users u ON u.id = o.client_id
     WHERE ${where.join(' AND ')}
     ORDER BY o.placed_at DESC, o.id DESC LIMIT 200`,
    params
  );
  // shapeOrder strips the delivery OTP for the delivery role.
  const orders = (await attachItems(rows)).map((o) => shapeOrder(o, 'delivery'));
  res.json({ success: true, orders, data: orders, total: orders.length });
}));

app.post('/api/delivery/orders/:id/status', ...deliveryOnly, wrap(async (req, res) => {
  const status = str(pick(req.body || {}, 'status'));
  const order = await getOrderForUser(req.params.id, req.user);
  if (!order) return bad(res, 404, 'Order not found or not assigned to you.');
  if (status === 'delivered') {
    return bad(res, 400, 'Use POST /api/delivery/orders/:id/verify-otp with the client OTP to mark delivered.');
  }
  if (!['dispatched', 'on_the_way'].includes(status)) {
    return bad(res, 400, 'Delivery partner can set status to dispatched or on_the_way.');
  }
  if (['delivered', 'cancelled'].includes(order.status)) {
    return bad(res, 400, `Order is already ${order.status}.`);
  }
  await query('UPDATE orders SET status = ? WHERE id = ?', [status, order.id]);
  if (order.status !== status) {
    await addHistory(order.id, status, `Status changed to ${status} by delivery partner.`);
  }
  const [rows] = await query('SELECT * FROM orders WHERE id = ?', [order.id]);
  const shaped = await enrichOrder(rows[0], 'delivery');
  res.json({ success: true, message: `Order status updated to ${status}.`, order: shaped, data: shaped });
}));

app.post('/api/delivery/orders/:id/verify-otp', ...deliveryOnly, wrap(async (req, res) => {
  const otp = str(pick(req.body || {}, 'otp', 'code', 'delivery_otp'));
  if (!otp) return bad(res, 400, 'Delivery OTP is required.');
  const order = await getOrderForUser(req.params.id, req.user);
  if (!order) return bad(res, 404, 'Order not found or not assigned to you.');
  if (order.status === 'delivered') return bad(res, 400, 'Order is already delivered.');
  if (order.status === 'cancelled') return bad(res, 400, 'Order is cancelled.');
  // Every verification attempt is counted, right or wrong.
  await query('UPDATE orders SET otp_attempts = otp_attempts + 1 WHERE id = ?', [order.id]);
  if (!order.delivery_otp_plain || String(order.delivery_otp_plain) !== otp) {
    return bad(res, 401, 'Wrong OTP. Please ask the client for the correct delivery OTP.',
      { otp_attempts: Number(order.otp_attempts || 0) + 1 });
  }
  await query(
    `UPDATE orders SET status = 'delivered', delivered_at = NOW(),
       otp_verified_at = NOW(), payment_status = 'paid'
     WHERE id = ?`,
    [order.id]
  );
  await addHistory(order.id, 'delivered', 'Delivered. Client OTP verified by delivery partner.');
  const [rows] = await query('SELECT * FROM orders WHERE id = ?', [order.id]);
  const shaped = await enrichOrder(rows[0], 'delivery');
  res.json({ success: true, message: 'OTP verified. Order delivered.', order: shaped, data: shaped });
}));

// ---------------------------------------------------------------------------
// 404 + error handler + start
// ---------------------------------------------------------------------------
app.use('/api', (req, res) => bad(res, 404, `API route not found: ${req.method} ${req.originalUrl}`));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.code === 'ER_DUP_ENTRY'
      ? 'Duplicate entry - this record already exists.'
      : (err.message || 'Something went wrong on the server.'),
  });
});

async function start() {
  await initDb();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Karan Royal Foods B2B backend running on http://0.0.0.0:${PORT} (health: /api/health)`);
  });
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Failed to start backend:', err.message);
    console.error('Check MySQL is running and DB_HOST/DB_USER/DB_PASSWORD in backend/.env are correct.');
    process.exit(1);
  });
}

module.exports = app;
