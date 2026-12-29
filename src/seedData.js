'use strict';
/**
 * Seed data for Karan Royal Foods B2B.
 * Prices are wholesale (B2B) prices in INR; MRP is derived ~20% higher.
 * Product count: exactly 171 (verified by test/e2e.js and mysql/complete.sql):
 * 110 grocery/dairy + 29 Pashu Aahar + 3 Water + 29 dealer bulk packs.
 * Sections are computed from pack_weight_kg (never stored):
 *   < 5 kg 'small' | 5-50 kg 'high' | >= 100 kg 'dealer'.
 */

const settings = {
  company_name: 'Karan Royal Foods Private Limited',
  company_address: 'Village Utrawali, Aurangabad Road / Anupshahar Road, District Bulandshahr',
  village: 'Utrawali',
  road: 'Aurangabad Road / Anupshahar Road',
  district: 'Bulandshahr',
  owner_name: 'Vipin Kumar',
  phone: '8057905851',
  whatsapp: '8057905851',
  upi_id: '8057905851@ptyes',
  start_year: '2027',
  payment_cash_enabled: '1',
  payment_upi_enabled: '1',
  payment_online_enabled: '0',
  // Shop orders start at Rs.500. Dealer (quintal/ton) orders are a
  // separate option: Rs.5,000 minimum, up to Rs.10 crore per order.
  // min_order_amount is kept for older frontends (= shop minimum).
  min_order_amount: '500',
  shop_min_order_amount: '500',
  dealer_min_order_amount: '5000',
  dealer_max_order_amount: '1000000000',
  upi_discount_percent: '2',
  history_auto_delete_days: '30',
  godown_name: 'Karan Royal Foods Godown, Utrawali',
  godown_latitude: '28.365',
  godown_longitude: '77.985',
  delivery_fee: '0',
  currency: 'INR',
  support_hours: '24x7',
};

// Product image slug: name lowercased, every run of non-alphanumeric
// characters becomes one '-'. Images live in backend/public/images/products/
// and are served by Express static at /images/products/<slug>.png.
function slug(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Section for a pack weight: small shop packs, high-quantity shop packs,
// and dealer bulk (quintal / ton) packs. Computed, never stored in the DB.
function sectionOf(packWeightKg) {
  const w = Number(packWeightKg) || 0;
  if (w >= 100) return 'dealer';
  if (w >= 5) return 'high';
  return 'small';
}

// P(name, category, pack_size, pack_weight_kg, wholesale_price, unit)
// pack_weight_kg for liquids is the litre volume treated as kg.
function P(name, category, pack_size, pack_weight_kg, price, unit = 'pack') {
  const mrp = Math.max(price + 5, Math.round((price * 1.2) / 5) * 5);
  return {
    name,
    category,
    pack_size,
    pack_weight_kg,
    price,
    mrp,
    unit,
    image_url: `/images/products/${slug(name)}.png`,
    description: pack_weight_kg >= 100
      ? `${name} ${pack_size} - dealer bulk pack for big dealers and distributors.`
      : `${name} ${pack_size} - wholesale pack for retail shops.`,
    is_active: 1,
    stock: pack_weight_kg >= 1000 ? 5 : pack_weight_kg >= 100 ? 10 : pack_weight_kg >= 10 ? 25 : 100,
  };
}

const products = [
  // ---- Atta & Flour (11) ----
  P('Atta (Whole Wheat Flour)', 'Atta & Flour', '5 kg', 5, 210),
  P('Atta (Whole Wheat Flour)', 'Atta & Flour', '10 kg', 10, 410),
  P('Atta (Whole Wheat Flour)', 'Atta & Flour', '25 kg', 25, 1000),
  P('Atta (Whole Wheat Flour)', 'Atta & Flour', '45 kg', 45, 1750),
  P('Maida', 'Atta & Flour', '1 kg', 1, 42),
  P('Maida', 'Atta & Flour', '5 kg', 5, 195),
  P('Besan (Gram Flour)', 'Atta & Flour', '500 g', 0.5, 45),
  P('Besan (Gram Flour)', 'Atta & Flour', '1 kg', 1, 85),
  P('Besan (Gram Flour)', 'Atta & Flour', '5 kg', 5, 400),
  P('Suji (Semolina)', 'Atta & Flour', '500 g', 0.5, 28),
  P('Suji (Semolina)', 'Atta & Flour', '1 kg', 1, 52),

  // ---- Ghee (7) ----
  P('Desi Ghee', 'Ghee', '250 g', 0.25, 170),
  P('Desi Ghee', 'Ghee', '500 g', 0.5, 330),
  P('Desi Ghee', 'Ghee', '750 g', 0.75, 485),
  P('Desi Ghee', 'Ghee', '1 kg', 1, 640),
  P('Desi Ghee', 'Ghee', '2 kg', 2, 1260),
  P('Desi Ghee', 'Ghee', '3 kg', 3, 1870),
  P('Desi Ghee', 'Ghee', '15 kg', 15, 9200),

  // ---- Dal & Pulses (15) ----
  P('Masoor Dal', 'Dal & Pulses', '500 g', 0.5, 55),
  P('Masoor Dal', 'Dal & Pulses', '1 kg', 1, 105),
  P('Masoor Dal', 'Dal & Pulses', '5 kg', 5, 500),
  P('Moong Dal', 'Dal & Pulses', '500 g', 0.5, 65),
  P('Moong Dal', 'Dal & Pulses', '1 kg', 1, 125),
  P('Moong Dal', 'Dal & Pulses', '5 kg', 5, 600),
  P('Arhar Dal (Toor)', 'Dal & Pulses', '500 g', 0.5, 85),
  P('Arhar Dal (Toor)', 'Dal & Pulses', '1 kg', 1, 165),
  P('Arhar Dal (Toor)', 'Dal & Pulses', '5 kg', 5, 800),
  P('Chana Dal', 'Dal & Pulses', '500 g', 0.5, 45),
  P('Chana Dal', 'Dal & Pulses', '1 kg', 1, 85),
  P('Chana Dal', 'Dal & Pulses', '5 kg', 5, 400),
  P('Urad Dal', 'Dal & Pulses', '500 g', 0.5, 70),
  P('Urad Dal', 'Dal & Pulses', '1 kg', 1, 135),
  P('Urad Dal', 'Dal & Pulses', '5 kg', 5, 650),

  // ---- Cooking Oil (19) ----
  P('Sarso Oil (Mustard Oil)', 'Cooking Oil', '250 ml', 0.25, 45, 'bottle'),
  P('Sarso Oil (Mustard Oil)', 'Cooking Oil', '500 ml', 0.5, 85, 'bottle'),
  P('Sarso Oil (Mustard Oil)', 'Cooking Oil', '750 ml', 0.75, 125, 'bottle'),
  P('Sarso Oil (Mustard Oil)', 'Cooking Oil', '1 L', 1, 160, 'bottle'),
  P('Sarso Oil (Mustard Oil)', 'Cooking Oil', '2 L', 2, 315, 'bottle'),
  P('Sarso Oil (Mustard Oil)', 'Cooking Oil', '3 L', 3, 465, 'bottle'),
  P('Sarso Oil (Mustard Oil)', 'Cooking Oil', '5 L', 5, 760, 'jar'),
  P('Sarso Oil (Mustard Oil)', 'Cooking Oil', '15 kg', 15, 2250, 'tin'),
  P('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '500 ml', 0.5, 95, 'bottle'),
  P('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '1 L', 1, 185, 'bottle'),
  P('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '2 L', 2, 365, 'bottle'),
  P('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '3 L', 3, 540, 'bottle'),
  P('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '5 L', 5, 880, 'jar'),
  P('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '15 kg', 15, 2600, 'tin'),
  P('Refined Oil', 'Cooking Oil', '1 L', 1, 125, 'bottle'),
  P('Refined Oil', 'Cooking Oil', '5 L', 5, 600, 'jar'),
  P('Refined Oil', 'Cooking Oil', '15 kg', 15, 1750, 'tin'),
  P('Coconut Oil', 'Cooking Oil', '500 ml', 0.5, 140, 'bottle'),
  P('Coconut Oil', 'Cooking Oil', '1 L', 1, 270, 'bottle'),

  // ---- Rice (10) ----
  P('Basmati Rice', 'Rice', '1 kg', 1, 95),
  P('Basmati Rice', 'Rice', '5 kg', 5, 450),
  P('Basmati Rice', 'Rice', '10 kg', 10, 880),
  P('Basmati Rice', 'Rice', '25 kg', 25, 2150),
  P('Basmati Rice', 'Rice', '45 kg', 45, 3800),
  P('Regular Rice', 'Rice', '1 kg', 1, 45),
  P('Regular Rice', 'Rice', '5 kg', 5, 215),
  P('Regular Rice', 'Rice', '10 kg', 10, 420),
  P('Regular Rice', 'Rice', '25 kg', 25, 1025),
  P('Regular Rice', 'Rice', '45 kg', 45, 1800),

  // ---- Dairy (27) ----
  P('Cow Milk', 'Dairy', '500 ml', 0.5, 28, 'pouch'),
  P('Cow Milk', 'Dairy', '1 L', 1, 55, 'pouch'),
  P('Buffalo Milk', 'Dairy', '500 ml', 0.5, 32, 'pouch'),
  P('Buffalo Milk', 'Dairy', '1 L', 1, 63, 'pouch'),
  P('Dahi (Curd)', 'Dairy', '400 g', 0.4, 35, 'cup'),
  P('Dahi (Curd)', 'Dairy', '1 kg', 1, 80, 'bucket'),
  P('Matha / Chaas', 'Dairy', '500 ml', 0.5, 20, 'pouch'),
  P('Matha / Chaas', 'Dairy', '1 L', 1, 38, 'pouch'),
  P('Cheese', 'Dairy', '200 g', 0.2, 95),
  P('Cheese', 'Dairy', '500 g', 0.5, 225),
  P('Paneer', 'Dairy', '250 g', 0.25, 95),
  P('Paneer', 'Dairy', '500 g', 0.5, 185),
  P('Paneer', 'Dairy', '1 kg', 1, 360),
  P('Mawa', 'Dairy', '3 kg', 3, 1050),
  P('Mawa', 'Dairy', '5 kg', 5, 1700),
  P('Mawa', 'Dairy', '10 kg', 10, 3350),
  P('Mawa', 'Dairy', '15 kg', 15, 4950),
  P('Khoya', 'Dairy', '500 g', 0.5, 190),
  P('Khoya', 'Dairy', '1 kg', 1, 370),
  P('Butter', 'Dairy', '100 g', 0.1, 55),
  P('Butter', 'Dairy', '500 g', 0.5, 260),
  P('Cream', 'Dairy', '250 ml', 0.25, 65),
  P('Cream', 'Dairy', '500 ml', 0.5, 125),
  P('Lassi', 'Dairy', '250 ml', 0.25, 25, 'bottle'),
  P('Lassi', 'Dairy', '500 ml', 0.5, 45, 'bottle'),
  P('Shrikhand', 'Dairy', '250 g', 0.25, 60, 'cup'),
  P('Shrikhand', 'Dairy', '500 g', 0.5, 115, 'cup'),

  // ---- Kitchen Essentials (5) ----
  P('Sugar', 'Kitchen Essentials', '1 kg', 1, 45),
  P('Sugar', 'Kitchen Essentials', '5 kg', 5, 215),
  P('Sugar', 'Kitchen Essentials', '25 kg', 25, 1050),
  P('Salt', 'Kitchen Essentials', '1 kg', 1, 22),
  P('Salt', 'Kitchen Essentials', '5 kg', 5, 100),

  // ---- Spices (6) ----
  P('Haldi Powder (Turmeric)', 'Spices', '100 g', 0.1, 35),
  P('Haldi Powder (Turmeric)', 'Spices', '500 g', 0.5, 160),
  P('Lal Mirch Powder', 'Spices', '100 g', 0.1, 45),
  P('Lal Mirch Powder', 'Spices', '500 g', 0.5, 210),
  P('Garam Masala', 'Spices', '100 g', 0.1, 65),
  P('Garam Masala', 'Spices', '500 g', 0.5, 300),

  // ---- Tea & Honey (4) ----
  P('Chai Patti (Tea)', 'Tea & Honey', '250 g', 0.25, 120),
  P('Chai Patti (Tea)', 'Tea & Honey', '500 g', 0.5, 235),
  P('Honey (Shahad)', 'Tea & Honey', '250 g', 0.25, 110, 'jar'),
  P('Honey (Shahad)', 'Tea & Honey', '500 g', 0.5, 210, 'jar'),

  // ---- Dry Fruits (6) ----
  P('Badam (Almonds)', 'Dry Fruits', '250 g', 0.25, 210),
  P('Badam (Almonds)', 'Dry Fruits', '500 g', 0.5, 410),
  P('Kaju (Cashews)', 'Dry Fruits', '250 g', 0.25, 230),
  P('Kaju (Cashews)', 'Dry Fruits', '500 g', 0.5, 450),
  P('Kishmish (Raisins)', 'Dry Fruits', '250 g', 0.25, 90),
  P('Kishmish (Raisins)', 'Dry Fruits', '500 g', 0.5, 175),

  // ---- Pashu Aahar / cattle feed (29) ----
  // Wholesale market rates, owner-editable: choker Rs.22/kg, sarso khal
  // Rs.32/kg, binola khal Rs.28/kg, moongphali khal Rs.38/kg, chana churi
  // Rs.30/kg, makka daliya Rs.24/kg, jau daliya Rs.26/kg, mineral mixture
  // Rs.90/kg, pellets Rs.26/kg, bhusa Rs.8/kg (slight bulk discount).
  P('Choker (Wheat Bran)', 'Pashu Aahar', '1 kg', 1, 22),
  P('Choker (Wheat Bran)', 'Pashu Aahar', '5 kg', 5, 105),
  P('Choker (Wheat Bran)', 'Pashu Aahar', '25 kg', 25, 500),
  P('Choker (Wheat Bran)', 'Pashu Aahar', '50 kg', 50, 975),
  P('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '1 kg', 1, 32),
  P('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '5 kg', 5, 155),
  P('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '25 kg', 25, 750),
  P('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '50 kg', 50, 1475),
  P('Binola Khal (Cottonseed Cake)', 'Pashu Aahar', '5 kg', 5, 135),
  P('Binola Khal (Cottonseed Cake)', 'Pashu Aahar', '25 kg', 25, 650),
  P('Binola Khal (Cottonseed Cake)', 'Pashu Aahar', '50 kg', 50, 1275),
  P('Moongphali Khal (Groundnut Cake)', 'Pashu Aahar', '5 kg', 5, 185),
  P('Moongphali Khal (Groundnut Cake)', 'Pashu Aahar', '25 kg', 25, 900),
  P('Moongphali Khal (Groundnut Cake)', 'Pashu Aahar', '50 kg', 50, 1775),
  P('Chana Churi', 'Pashu Aahar', '1 kg', 1, 30),
  P('Chana Churi', 'Pashu Aahar', '5 kg', 5, 145),
  P('Chana Churi', 'Pashu Aahar', '25 kg', 25, 700),
  P('Makka Daliya (Maize)', 'Pashu Aahar', '5 kg', 5, 115),
  P('Makka Daliya (Maize)', 'Pashu Aahar', '25 kg', 25, 550),
  P('Makka Daliya (Maize)', 'Pashu Aahar', '50 kg', 50, 1075),
  P('Jau Daliya (Barley)', 'Pashu Aahar', '5 kg', 5, 125),
  P('Jau Daliya (Barley)', 'Pashu Aahar', '25 kg', 25, 600),
  P('Mineral Mixture', 'Pashu Aahar', '1 kg', 1, 90),
  P('Mineral Mixture', 'Pashu Aahar', '5 kg', 5, 425),
  P('Pashu Aahar Pellets', 'Pashu Aahar', '5 kg', 5, 125),
  P('Pashu Aahar Pellets', 'Pashu Aahar', '25 kg', 25, 600),
  P('Pashu Aahar Pellets', 'Pashu Aahar', '50 kg', 50, 1175),
  P('Bhusa (Wheat Straw)', 'Pashu Aahar', '10 kg', 10, 80),
  P('Bhusa (Wheat Straw)', 'Pashu Aahar', '25 kg', 25, 190),

  // ---- Water (3) ----
  P('Distilled Water', 'Water', '1 L', 1, 40, 'bottle'),
  P('Distilled Water', 'Water', '5 L', 5, 150, 'jar'),
  P('Distilled Water', 'Water', '20 L', 20, 450, 'jar'),

  // ---- Dealer bulk packs, pack_weight_kg >= 100 (29) ----
  // Quintal / ton packs for big dealers; prices scale down per kg from the
  // shop packs above. Each keeps its product's own category, so a category
  // filter shows its small, high-quantity and dealer packs together.
  P('Atta (Whole Wheat Flour)', 'Atta & Flour', '1 Quintal (100 kg)', 100, 3900, 'bag'),
  P('Atta (Whole Wheat Flour)', 'Atta & Flour', '500 kg', 500, 19000, 'bag'),
  P('Atta (Whole Wheat Flour)', 'Atta & Flour', '1 Ton (1000 kg)', 1000, 37000, 'bag'),
  P('Atta (Whole Wheat Flour)', 'Atta & Flour', '5 Ton (5000 kg)', 5000, 180000, 'bag'),
  P('Atta (Whole Wheat Flour)', 'Atta & Flour', '10 Ton (10000 kg)', 10000, 355000, 'bag'),
  P('Maida', 'Atta & Flour', '1 Quintal (100 kg)', 100, 3600, 'bag'),
  P('Besan (Gram Flour)', 'Atta & Flour', '1 Quintal (100 kg)', 100, 7500, 'bag'),
  P('Basmati Rice', 'Rice', '1 Quintal (100 kg)', 100, 8200, 'bag'),
  P('Basmati Rice', 'Rice', '1 Ton (1000 kg)', 1000, 78000, 'bag'),
  P('Regular Rice', 'Rice', '1 Quintal (100 kg)', 100, 3850, 'bag'),
  P('Regular Rice', 'Rice', '1 Ton (1000 kg)', 1000, 36000, 'bag'),
  P('Regular Rice', 'Rice', '10 Ton (10000 kg)', 10000, 340000, 'bag'),
  P('Masoor Dal', 'Dal & Pulses', '1 Quintal (100 kg)', 100, 9500, 'bag'),
  P('Masoor Dal', 'Dal & Pulses', '1 Ton (1000 kg)', 1000, 90000, 'bag'),
  P('Arhar Dal (Toor)', 'Dal & Pulses', '1 Quintal (100 kg)', 100, 15000, 'bag'),
  P('Arhar Dal (Toor)', 'Dal & Pulses', '1 Ton (1000 kg)', 1000, 142000, 'bag'),
  P('Sarso Oil (Mustard Oil)', 'Cooking Oil', '200 L Drum', 200, 28500, 'drum'),
  P('Sarso Oil (Mustard Oil)', 'Cooking Oil', '1 Ton (1000 kg)', 1000, 140000, 'drum'),
  P('Desi Ghee', 'Ghee', '1 Quintal (100 kg)', 100, 58000, 'tin'),
  P('Sugar', 'Kitchen Essentials', '1 Quintal (100 kg)', 100, 4000, 'bag'),
  P('Sugar', 'Kitchen Essentials', '1 Ton (1000 kg)', 1000, 38000, 'bag'),
  P('Salt', 'Kitchen Essentials', '1 Quintal (100 kg)', 100, 1800, 'bag'),
  P('Choker (Wheat Bran)', 'Pashu Aahar', '1 Quintal (100 kg)', 100, 1900, 'bag'),
  P('Choker (Wheat Bran)', 'Pashu Aahar', '1 Ton (1000 kg)', 1000, 18000, 'bag'),
  P('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '1 Quintal (100 kg)', 100, 2900, 'bag'),
  P('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '1 Ton (1000 kg)', 1000, 27500, 'bag'),
  P('Pashu Aahar Pellets', 'Pashu Aahar', '1 Quintal (100 kg)', 100, 2300, 'bag'),
  P('Pashu Aahar Pellets', 'Pashu Aahar', '1 Ton (1000 kg)', 1000, 21500, 'bag'),
  P('Pashu Aahar Pellets', 'Pashu Aahar', '10 Ton (10000 kg)', 10000, 200000, 'bag'),
];

// Demo users. password_hash values are bcrypt ($2a$10$) hashes of the
// documented demo passwords and match mysql/complete.sql exactly.
const demoUsers = [
  {
    name: 'Vipin Kumar',
    email: 'owner@karanroyal.in',
    mobile: '8057905851',
    password: 'Owner@123',
    password_hash: '$2a$10$t4V6po6hMMgtyPdS8U3mb.D9EELemy/I2admcYHg2sKUWhTLHnYIa',
    role: 'owner',
    shop_name: 'Karan Royal Foods Private Limited',
    address: 'Village Utrawali, Aurangabad Road / Anupshahar Road',
    area: 'Utrawali',
    city: 'Bulandshahr',
    pincode: '245409',
  },
  {
    name: 'Ramesh Gupta',
    email: 'client@gmail.com',
    mobile: '9876543210',
    password: 'Client@123',
    password_hash: '$2a$10$ijohaXsneRolACDqNduUXuzYoqjMDVpk7qhuiKDZtUNY0Yjm87886',
    role: 'client',
    shop_name: 'Gupta Kirana Store',
    address: 'Main Market, Aurangabad Road',
    area: 'Utrawali',
    city: 'Bulandshahr',
    pincode: '245409',
  },
  {
    name: 'Delivery Partner',
    email: 'delivery@gmail.com',
    mobile: '9876543211',
    password: 'Delivery@123',
    password_hash: '$2a$10$2YsWhwvggIZfogoHV3ykeeunq6ImnQ/rvjNBAqOcNYi2BMzXkDqhW',
    role: 'delivery',
    shop_name: '',
    address: 'Village Utrawali, Aurangabad Road / Anupshahar Road',
    area: 'Utrawali',
    city: 'Bulandshahr',
    pincode: '245409',
    vehicle_number: 'UP13-AB-1234',
  },
];

module.exports = { settings, products, demoUsers, slug, sectionOf };
