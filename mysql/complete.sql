-- =====================================================================
-- Karan Royal Foods Private Limited - B2B (Wholesale) Database
-- Village Utrawali, Aurangabad Road / Anupshahar Road, District Bulandshahr
-- Owner: Vipin Kumar | Phone: 8057905851 | UPI: 8057905851@ptyes
--
-- SINGLE RUNNABLE FILE: paste the whole file into MySQL Workbench and
-- run it, or:  mysql -u root -p < complete.sql
-- It creates database karan_royal_b2b, all tables, company settings,
-- 171 wholesale products and the 3 demo users.
-- Safe to re-run on a fresh OR an older database: tables use
-- IF NOT EXISTS, missing columns are added only when absent, and
-- seeds use INSERT IGNORE (existing orders/users/settings edits
-- are NOT deleted). Minimum order is Rs.500 for ALL products.
-- Delivered/cancelled orders leave the client history after 30 days.
--
-- Demo logins (change passwords before going live):
--   Owner:    owner@karanroyal.in / Owner@123
--   Client:   client@gmail.com    / Client@123   (Gupta Kirana Store)
--   Delivery: delivery@gmail.com  / Delivery@123
-- =====================================================================

CREATE DATABASE IF NOT EXISTS karan_royal_b2b CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE karan_royal_b2b;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(190) NOT NULL UNIQUE,
    mobile VARCHAR(20) NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('client','owner','delivery') NOT NULL DEFAULT 'client',
    shop_name VARCHAR(190) NULL,
    address VARCHAR(500) NULL,
    area VARCHAR(150) NULL,
    city VARCHAR(100) NULL,
    pincode VARCHAR(10) NULL,
    latitude DECIMAL(10,7) NULL,
    longitude DECIMAL(10,7) NULL,
    photo_url VARCHAR(500) NULL,
    reset_token VARCHAR(255) NULL,
    reset_token_expires DATETIME NULL,
    is_blocked TINYINT(1) NOT NULL DEFAULT 0,
    last_login_at DATETIME NULL,
    preferences TEXT NULL,
    deleted_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS delivery_partners (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    vehicle_number VARCHAR(50) NULL,
    is_on_duty TINYINT(1) NOT NULL DEFAULT 0,
    latitude DECIMAL(10,7) NULL,
    longitude DECIMAL(10,7) NULL,
    location_updated_at DATETIME NULL,
    CONSTRAINT fk_dp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS products (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(190) NOT NULL,
    category VARCHAR(100) NOT NULL DEFAULT 'General',
    pack_size VARCHAR(50) NOT NULL DEFAULT '1 kg',
    pack_weight_kg DECIMAL(10,3) NOT NULL DEFAULT 1,
    price DECIMAL(10,2) NOT NULL DEFAULT 0,
    mrp DECIMAL(10,2) NOT NULL DEFAULT 0,
    unit VARCHAR(50) NOT NULL DEFAULT 'pack',
    image_url VARCHAR(500) NULL,
    description TEXT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    stock INT NOT NULL DEFAULT 100,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_product_pack (name, pack_size),
    INDEX idx_products_category (category),
    INDEX idx_products_active (is_active)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS orders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    client_id INT NOT NULL,
    status ENUM('placed','confirmed','preparing','dispatched','on_the_way','delivered','cancelled') NOT NULL DEFAULT 'placed',
    payment_method ENUM('cash','upi','online') NOT NULL DEFAULT 'cash',
    payment_status VARCHAR(30) NOT NULL DEFAULT 'pending',
    order_type ENUM('shop','dealer') NOT NULL DEFAULT 'shop',
    subtotal DECIMAL(14,2) NOT NULL DEFAULT 0,
    discount_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
    delivery_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    total DECIMAL(14,2) NOT NULL DEFAULT 0,
    address VARCHAR(500) NULL,
    area VARCHAR(150) NULL,
    city VARCHAR(100) NULL,
    pincode VARCHAR(10) NULL,
    latitude DECIMAL(10,7) NULL,
    longitude DECIMAL(10,7) NULL,
    delivery_partner_id INT NULL,
    partner_name VARCHAR(150) NULL,
    partner_mobile VARCHAR(20) NULL,
    partner_latitude DECIMAL(10,7) NULL,
    partner_longitude DECIMAL(10,7) NULL,
    partner_location_updated_at DATETIME NULL,
    delivery_otp_plain VARCHAR(10) NULL,
    placed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    delivered_at DATETIME NULL,
    cancel_reason VARCHAR(500) NULL,
    hidden_by_client TINYINT(1) NOT NULL DEFAULT 0,
    deleted_by_client TINYINT(1) NOT NULL DEFAULT 0,
    otp_attempts INT NOT NULL DEFAULT 0,
    otp_verified_at DATETIME NULL,
    current_area VARCHAR(150) NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_orders_client FOREIGN KEY (client_id) REFERENCES users(id),
    CONSTRAINT fk_orders_partner FOREIGN KEY (delivery_partner_id) REFERENCES delivery_partners(id) ON DELETE SET NULL,
    INDEX idx_orders_client (client_id),
    INDEX idx_orders_status (status),
    INDEX idx_orders_partner (delivery_partner_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS order_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL,
    product_id INT NULL,
    name VARCHAR(190) NOT NULL,
    pack_size VARCHAR(50) NULL,
    pack_weight_kg DECIMAL(10,3) NOT NULL DEFAULT 0,
    price DECIMAL(10,2) NOT NULL DEFAULT 0,
    quantity INT NOT NULL DEFAULT 1,
    line_total DECIMAL(12,2) NOT NULL DEFAULT 0,
    image_url VARCHAR(500) NULL,
    CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    CONSTRAINT fk_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
    INDEX idx_items_order (order_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    client_id INT NOT NULL,
    sender_id INT NULL,
    sender_role ENUM('client','owner','delivery') NOT NULL DEFAULT 'client',
    body TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_messages_client FOREIGN KEY (client_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_messages_client (client_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS settings (
    `k` VARCHAR(100) PRIMARY KEY,
    `v` TEXT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS otp_codes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    mobile VARCHAR(20) NOT NULL,
    otp VARCHAR(10) NOT NULL,
    expires_at DATETIME NOT NULL,
    used TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_otp_mobile (mobile)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS addresses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    label VARCHAR(100) NOT NULL DEFAULT 'Shop',
    address VARCHAR(500) NOT NULL,
    area VARCHAR(150) NULL,
    city VARCHAR(100) NULL,
    pincode VARCHAR(10) NULL,
    latitude DECIMAL(10,7) NULL,
    longitude DECIMAL(10,7) NULL,
    is_default TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_addresses_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_addresses_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS cart_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    product_id INT NOT NULL,
    quantity INT NOT NULL DEFAULT 1,
    saved_for_later TINYINT(1) NOT NULL DEFAULT 0,
    added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_cart_user_product (user_id, product_id),
    CONSTRAINT fk_cart_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_cart_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    INDEX idx_cart_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS order_status_history (
    id INT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL,
    status VARCHAR(30) NOT NULL,
    note VARCHAR(500) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_history_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    INDEX idx_history_order (order_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sessions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    device_label VARCHAR(255) NULL,
    last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_sessions_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- Upgrade older databases: add any missing columns (no data deleted)
-- ---------------------------------------------------------------------
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'shop_name') = 0, 'ALTER TABLE `users` ADD COLUMN `shop_name` VARCHAR(190) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'address') = 0, 'ALTER TABLE `users` ADD COLUMN `address` VARCHAR(500) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'area') = 0, 'ALTER TABLE `users` ADD COLUMN `area` VARCHAR(150) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'city') = 0, 'ALTER TABLE `users` ADD COLUMN `city` VARCHAR(100) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'pincode') = 0, 'ALTER TABLE `users` ADD COLUMN `pincode` VARCHAR(10) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'latitude') = 0, 'ALTER TABLE `users` ADD COLUMN `latitude` DECIMAL(10,7) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'longitude') = 0, 'ALTER TABLE `users` ADD COLUMN `longitude` DECIMAL(10,7) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'photo_url') = 0, 'ALTER TABLE `users` ADD COLUMN `photo_url` VARCHAR(500) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'reset_token') = 0, 'ALTER TABLE `users` ADD COLUMN `reset_token` VARCHAR(255) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'reset_token_expires') = 0, 'ALTER TABLE `users` ADD COLUMN `reset_token_expires` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'is_blocked') = 0, 'ALTER TABLE `users` ADD COLUMN `is_blocked` TINYINT(1) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'last_login_at') = 0, 'ALTER TABLE `users` ADD COLUMN `last_login_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'preferences') = 0, 'ALTER TABLE `users` ADD COLUMN `preferences` TEXT NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'deleted_at') = 0, 'ALTER TABLE `users` ADD COLUMN `deleted_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'pack_weight_kg') = 0, 'ALTER TABLE `products` ADD COLUMN `pack_weight_kg` DECIMAL(10,3) NOT NULL DEFAULT 1', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'mrp') = 0, 'ALTER TABLE `products` ADD COLUMN `mrp` DECIMAL(10,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'image_url') = 0, 'ALTER TABLE `products` ADD COLUMN `image_url` VARCHAR(500) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'description') = 0, 'ALTER TABLE `products` ADD COLUMN `description` TEXT NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'is_active') = 0, 'ALTER TABLE `products` ADD COLUMN `is_active` TINYINT(1) NOT NULL DEFAULT 1', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'stock') = 0, 'ALTER TABLE `products` ADD COLUMN `stock` INT NOT NULL DEFAULT 100', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'order_type') = 0, 'ALTER TABLE `orders` ADD COLUMN `order_type` ENUM(''shop'',''dealer'') NOT NULL DEFAULT ''shop''', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'discount_amount') = 0, 'ALTER TABLE `orders` ADD COLUMN `discount_amount` DECIMAL(14,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'payment_status') = 0, 'ALTER TABLE `orders` ADD COLUMN `payment_status` VARCHAR(30) NOT NULL DEFAULT ''pending''', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'delivery_fee') = 0, 'ALTER TABLE `orders` ADD COLUMN `delivery_fee` DECIMAL(12,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'partner_name') = 0, 'ALTER TABLE `orders` ADD COLUMN `partner_name` VARCHAR(150) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'partner_mobile') = 0, 'ALTER TABLE `orders` ADD COLUMN `partner_mobile` VARCHAR(20) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'partner_latitude') = 0, 'ALTER TABLE `orders` ADD COLUMN `partner_latitude` DECIMAL(10,7) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'partner_longitude') = 0, 'ALTER TABLE `orders` ADD COLUMN `partner_longitude` DECIMAL(10,7) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'partner_location_updated_at') = 0, 'ALTER TABLE `orders` ADD COLUMN `partner_location_updated_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'delivery_otp_plain') = 0, 'ALTER TABLE `orders` ADD COLUMN `delivery_otp_plain` VARCHAR(10) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'delivered_at') = 0, 'ALTER TABLE `orders` ADD COLUMN `delivered_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'cancel_reason') = 0, 'ALTER TABLE `orders` ADD COLUMN `cancel_reason` VARCHAR(500) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'hidden_by_client') = 0, 'ALTER TABLE `orders` ADD COLUMN `hidden_by_client` TINYINT(1) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'deleted_by_client') = 0, 'ALTER TABLE `orders` ADD COLUMN `deleted_by_client` TINYINT(1) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'otp_attempts') = 0, 'ALTER TABLE `orders` ADD COLUMN `otp_attempts` INT NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'otp_verified_at') = 0, 'ALTER TABLE `orders` ADD COLUMN `otp_verified_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'current_area') = 0, 'ALTER TABLE `orders` ADD COLUMN `current_area` VARCHAR(150) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'image_url') = 0, 'ALTER TABLE `order_items` ADD COLUMN `image_url` VARCHAR(500) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'sender_id') = 0, 'ALTER TABLE `messages` ADD COLUMN `sender_id` INT NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_partners' AND COLUMN_NAME = 'vehicle_number') = 0, 'ALTER TABLE `delivery_partners` ADD COLUMN `vehicle_number` VARCHAR(50) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_partners' AND COLUMN_NAME = 'is_on_duty') = 0, 'ALTER TABLE `delivery_partners` ADD COLUMN `is_on_duty` TINYINT(1) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_partners' AND COLUMN_NAME = 'latitude') = 0, 'ALTER TABLE `delivery_partners` ADD COLUMN `latitude` DECIMAL(10,7) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_partners' AND COLUMN_NAME = 'longitude') = 0, 'ALTER TABLE `delivery_partners` ADD COLUMN `longitude` DECIMAL(10,7) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_partners' AND COLUMN_NAME = 'location_updated_at') = 0, 'ALTER TABLE `delivery_partners` ADD COLUMN `location_updated_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ---------------------------------------------------------------------
-- Company settings
-- ---------------------------------------------------------------------
INSERT IGNORE INTO settings (`k`, `v`) VALUES
  ('company_name', 'Karan Royal Foods Private Limited'),
  ('company_address', 'Village Utrawali, Aurangabad Road / Anupshahar Road, District Bulandshahr'),
  ('village', 'Utrawali'),
  ('road', 'Aurangabad Road / Anupshahar Road'),
  ('district', 'Bulandshahr'),
  ('owner_name', 'Vipin Kumar'),
  ('phone', '8057905851'),
  ('whatsapp', '8057905851'),
  ('upi_id', '8057905851@ptyes'),
  ('start_year', '2027'),
  ('payment_cash_enabled', '1'),
  ('payment_upi_enabled', '1'),
  ('payment_online_enabled', '0'),
  ('min_order_amount', '500'),
  ('shop_min_order_amount', '500'),
  ('dealer_min_order_amount', '5000'),
  ('dealer_max_order_amount', '1000000000'),
  ('upi_discount_percent', '2'),
  ('history_auto_delete_days', '30'),
  ('godown_name', 'Karan Royal Foods Godown, Utrawali'),
  ('godown_latitude', '28.365'),
  ('godown_longitude', '77.985'),
  ('delivery_fee', '0'),
  ('currency', 'INR'),
  ('support_hours', '24x7');
-- Remove the old bulk-pack minimums; upgrade the old 5-day history default.
DELETE FROM settings WHERE `k` IN ('min_order_bulk_2kg', 'min_order_bulk_3kg');
UPDATE settings SET `v` = '30' WHERE `k` = 'history_auto_delete_days' AND `v` = '5';

-- ---------------------------------------------------------------------
-- Wholesale products (171)
-- ---------------------------------------------------------------------
INSERT IGNORE INTO products
  (name, category, pack_size, pack_weight_kg, price, mrp, unit, image_url, description, is_active, stock)
VALUES
  ('Atta (Whole Wheat Flour)', 'Atta & Flour', '5 kg', 5, 210, 250, 'pack', '/images/products/atta-whole-wheat-flour.png', 'Atta (Whole Wheat Flour) 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Atta (Whole Wheat Flour)', 'Atta & Flour', '10 kg', 10, 410, 490, 'pack', '/images/products/atta-whole-wheat-flour.png', 'Atta (Whole Wheat Flour) 10 kg - wholesale pack for retail shops.', 1, 25),
  ('Atta (Whole Wheat Flour)', 'Atta & Flour', '25 kg', 25, 1000, 1200, 'pack', '/images/products/atta-whole-wheat-flour.png', 'Atta (Whole Wheat Flour) 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Atta (Whole Wheat Flour)', 'Atta & Flour', '45 kg', 45, 1750, 2100, 'pack', '/images/products/atta-whole-wheat-flour.png', 'Atta (Whole Wheat Flour) 45 kg - wholesale pack for retail shops.', 1, 25),
  ('Maida', 'Atta & Flour', '1 kg', 1, 42, 50, 'pack', '/images/products/maida.png', 'Maida 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Maida', 'Atta & Flour', '5 kg', 5, 195, 235, 'pack', '/images/products/maida.png', 'Maida 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Besan (Gram Flour)', 'Atta & Flour', '500 g', 0.5, 45, 55, 'pack', '/images/products/besan-gram-flour.png', 'Besan (Gram Flour) 500 g - wholesale pack for retail shops.', 1, 100),
  ('Besan (Gram Flour)', 'Atta & Flour', '1 kg', 1, 85, 100, 'pack', '/images/products/besan-gram-flour.png', 'Besan (Gram Flour) 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Besan (Gram Flour)', 'Atta & Flour', '5 kg', 5, 400, 480, 'pack', '/images/products/besan-gram-flour.png', 'Besan (Gram Flour) 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Suji (Semolina)', 'Atta & Flour', '500 g', 0.5, 28, 35, 'pack', '/images/products/suji-semolina.png', 'Suji (Semolina) 500 g - wholesale pack for retail shops.', 1, 100),
  ('Suji (Semolina)', 'Atta & Flour', '1 kg', 1, 52, 60, 'pack', '/images/products/suji-semolina.png', 'Suji (Semolina) 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Desi Ghee', 'Ghee', '250 g', 0.25, 170, 205, 'pack', '/images/products/desi-ghee.png', 'Desi Ghee 250 g - wholesale pack for retail shops.', 1, 100),
  ('Desi Ghee', 'Ghee', '500 g', 0.5, 330, 395, 'pack', '/images/products/desi-ghee.png', 'Desi Ghee 500 g - wholesale pack for retail shops.', 1, 100),
  ('Desi Ghee', 'Ghee', '750 g', 0.75, 485, 580, 'pack', '/images/products/desi-ghee.png', 'Desi Ghee 750 g - wholesale pack for retail shops.', 1, 100),
  ('Desi Ghee', 'Ghee', '1 kg', 1, 640, 770, 'pack', '/images/products/desi-ghee.png', 'Desi Ghee 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Desi Ghee', 'Ghee', '2 kg', 2, 1260, 1510, 'pack', '/images/products/desi-ghee.png', 'Desi Ghee 2 kg - wholesale pack for retail shops.', 1, 100),
  ('Desi Ghee', 'Ghee', '3 kg', 3, 1870, 2245, 'pack', '/images/products/desi-ghee.png', 'Desi Ghee 3 kg - wholesale pack for retail shops.', 1, 100),
  ('Desi Ghee', 'Ghee', '15 kg', 15, 9200, 11040, 'pack', '/images/products/desi-ghee.png', 'Desi Ghee 15 kg - wholesale pack for retail shops.', 1, 25),
  ('Masoor Dal', 'Dal & Pulses', '500 g', 0.5, 55, 65, 'pack', '/images/products/masoor-dal.png', 'Masoor Dal 500 g - wholesale pack for retail shops.', 1, 100),
  ('Masoor Dal', 'Dal & Pulses', '1 kg', 1, 105, 125, 'pack', '/images/products/masoor-dal.png', 'Masoor Dal 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Masoor Dal', 'Dal & Pulses', '5 kg', 5, 500, 600, 'pack', '/images/products/masoor-dal.png', 'Masoor Dal 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Moong Dal', 'Dal & Pulses', '500 g', 0.5, 65, 80, 'pack', '/images/products/moong-dal.png', 'Moong Dal 500 g - wholesale pack for retail shops.', 1, 100),
  ('Moong Dal', 'Dal & Pulses', '1 kg', 1, 125, 150, 'pack', '/images/products/moong-dal.png', 'Moong Dal 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Moong Dal', 'Dal & Pulses', '5 kg', 5, 600, 720, 'pack', '/images/products/moong-dal.png', 'Moong Dal 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Arhar Dal (Toor)', 'Dal & Pulses', '500 g', 0.5, 85, 100, 'pack', '/images/products/arhar-dal-toor.png', 'Arhar Dal (Toor) 500 g - wholesale pack for retail shops.', 1, 100),
  ('Arhar Dal (Toor)', 'Dal & Pulses', '1 kg', 1, 165, 200, 'pack', '/images/products/arhar-dal-toor.png', 'Arhar Dal (Toor) 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Arhar Dal (Toor)', 'Dal & Pulses', '5 kg', 5, 800, 960, 'pack', '/images/products/arhar-dal-toor.png', 'Arhar Dal (Toor) 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Chana Dal', 'Dal & Pulses', '500 g', 0.5, 45, 55, 'pack', '/images/products/chana-dal.png', 'Chana Dal 500 g - wholesale pack for retail shops.', 1, 100),
  ('Chana Dal', 'Dal & Pulses', '1 kg', 1, 85, 100, 'pack', '/images/products/chana-dal.png', 'Chana Dal 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Chana Dal', 'Dal & Pulses', '5 kg', 5, 400, 480, 'pack', '/images/products/chana-dal.png', 'Chana Dal 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Urad Dal', 'Dal & Pulses', '500 g', 0.5, 70, 85, 'pack', '/images/products/urad-dal.png', 'Urad Dal 500 g - wholesale pack for retail shops.', 1, 100),
  ('Urad Dal', 'Dal & Pulses', '1 kg', 1, 135, 160, 'pack', '/images/products/urad-dal.png', 'Urad Dal 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Urad Dal', 'Dal & Pulses', '5 kg', 5, 650, 780, 'pack', '/images/products/urad-dal.png', 'Urad Dal 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Sarso Oil (Mustard Oil)', 'Cooking Oil', '250 ml', 0.25, 45, 55, 'bottle', '/images/products/sarso-oil-mustard-oil.png', 'Sarso Oil (Mustard Oil) 250 ml - wholesale pack for retail shops.', 1, 100),
  ('Sarso Oil (Mustard Oil)', 'Cooking Oil', '500 ml', 0.5, 85, 100, 'bottle', '/images/products/sarso-oil-mustard-oil.png', 'Sarso Oil (Mustard Oil) 500 ml - wholesale pack for retail shops.', 1, 100),
  ('Sarso Oil (Mustard Oil)', 'Cooking Oil', '750 ml', 0.75, 125, 150, 'bottle', '/images/products/sarso-oil-mustard-oil.png', 'Sarso Oil (Mustard Oil) 750 ml - wholesale pack for retail shops.', 1, 100),
  ('Sarso Oil (Mustard Oil)', 'Cooking Oil', '1 L', 1, 160, 190, 'bottle', '/images/products/sarso-oil-mustard-oil.png', 'Sarso Oil (Mustard Oil) 1 L - wholesale pack for retail shops.', 1, 100),
  ('Sarso Oil (Mustard Oil)', 'Cooking Oil', '2 L', 2, 315, 380, 'bottle', '/images/products/sarso-oil-mustard-oil.png', 'Sarso Oil (Mustard Oil) 2 L - wholesale pack for retail shops.', 1, 100),
  ('Sarso Oil (Mustard Oil)', 'Cooking Oil', '3 L', 3, 465, 560, 'bottle', '/images/products/sarso-oil-mustard-oil.png', 'Sarso Oil (Mustard Oil) 3 L - wholesale pack for retail shops.', 1, 100),
  ('Sarso Oil (Mustard Oil)', 'Cooking Oil', '5 L', 5, 760, 910, 'jar', '/images/products/sarso-oil-mustard-oil.png', 'Sarso Oil (Mustard Oil) 5 L - wholesale pack for retail shops.', 1, 100),
  ('Sarso Oil (Mustard Oil)', 'Cooking Oil', '15 kg', 15, 2250, 2700, 'tin', '/images/products/sarso-oil-mustard-oil.png', 'Sarso Oil (Mustard Oil) 15 kg - wholesale pack for retail shops.', 1, 25),
  ('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '500 ml', 0.5, 95, 115, 'bottle', '/images/products/moongphali-oil-groundnut-oil.png', 'Moongphali Oil (Groundnut Oil) 500 ml - wholesale pack for retail shops.', 1, 100),
  ('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '1 L', 1, 185, 220, 'bottle', '/images/products/moongphali-oil-groundnut-oil.png', 'Moongphali Oil (Groundnut Oil) 1 L - wholesale pack for retail shops.', 1, 100),
  ('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '2 L', 2, 365, 440, 'bottle', '/images/products/moongphali-oil-groundnut-oil.png', 'Moongphali Oil (Groundnut Oil) 2 L - wholesale pack for retail shops.', 1, 100),
  ('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '3 L', 3, 540, 650, 'bottle', '/images/products/moongphali-oil-groundnut-oil.png', 'Moongphali Oil (Groundnut Oil) 3 L - wholesale pack for retail shops.', 1, 100),
  ('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '5 L', 5, 880, 1055, 'jar', '/images/products/moongphali-oil-groundnut-oil.png', 'Moongphali Oil (Groundnut Oil) 5 L - wholesale pack for retail shops.', 1, 100),
  ('Moongphali Oil (Groundnut Oil)', 'Cooking Oil', '15 kg', 15, 2600, 3120, 'tin', '/images/products/moongphali-oil-groundnut-oil.png', 'Moongphali Oil (Groundnut Oil) 15 kg - wholesale pack for retail shops.', 1, 25),
  ('Refined Oil', 'Cooking Oil', '1 L', 1, 125, 150, 'bottle', '/images/products/refined-oil.png', 'Refined Oil 1 L - wholesale pack for retail shops.', 1, 100),
  ('Refined Oil', 'Cooking Oil', '5 L', 5, 600, 720, 'jar', '/images/products/refined-oil.png', 'Refined Oil 5 L - wholesale pack for retail shops.', 1, 100),
  ('Refined Oil', 'Cooking Oil', '15 kg', 15, 1750, 2100, 'tin', '/images/products/refined-oil.png', 'Refined Oil 15 kg - wholesale pack for retail shops.', 1, 25),
  ('Coconut Oil', 'Cooking Oil', '500 ml', 0.5, 140, 170, 'bottle', '/images/products/coconut-oil.png', 'Coconut Oil 500 ml - wholesale pack for retail shops.', 1, 100),
  ('Coconut Oil', 'Cooking Oil', '1 L', 1, 270, 325, 'bottle', '/images/products/coconut-oil.png', 'Coconut Oil 1 L - wholesale pack for retail shops.', 1, 100),
  ('Basmati Rice', 'Rice', '1 kg', 1, 95, 115, 'pack', '/images/products/basmati-rice.png', 'Basmati Rice 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Basmati Rice', 'Rice', '5 kg', 5, 450, 540, 'pack', '/images/products/basmati-rice.png', 'Basmati Rice 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Basmati Rice', 'Rice', '10 kg', 10, 880, 1055, 'pack', '/images/products/basmati-rice.png', 'Basmati Rice 10 kg - wholesale pack for retail shops.', 1, 25),
  ('Basmati Rice', 'Rice', '25 kg', 25, 2150, 2580, 'pack', '/images/products/basmati-rice.png', 'Basmati Rice 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Basmati Rice', 'Rice', '45 kg', 45, 3800, 4560, 'pack', '/images/products/basmati-rice.png', 'Basmati Rice 45 kg - wholesale pack for retail shops.', 1, 25),
  ('Regular Rice', 'Rice', '1 kg', 1, 45, 55, 'pack', '/images/products/regular-rice.png', 'Regular Rice 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Regular Rice', 'Rice', '5 kg', 5, 215, 260, 'pack', '/images/products/regular-rice.png', 'Regular Rice 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Regular Rice', 'Rice', '10 kg', 10, 420, 505, 'pack', '/images/products/regular-rice.png', 'Regular Rice 10 kg - wholesale pack for retail shops.', 1, 25),
  ('Regular Rice', 'Rice', '25 kg', 25, 1025, 1230, 'pack', '/images/products/regular-rice.png', 'Regular Rice 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Regular Rice', 'Rice', '45 kg', 45, 1800, 2160, 'pack', '/images/products/regular-rice.png', 'Regular Rice 45 kg - wholesale pack for retail shops.', 1, 25),
  ('Cow Milk', 'Dairy', '500 ml', 0.5, 28, 35, 'pouch', '/images/products/cow-milk.png', 'Cow Milk 500 ml - wholesale pack for retail shops.', 1, 100),
  ('Cow Milk', 'Dairy', '1 L', 1, 55, 65, 'pouch', '/images/products/cow-milk.png', 'Cow Milk 1 L - wholesale pack for retail shops.', 1, 100),
  ('Buffalo Milk', 'Dairy', '500 ml', 0.5, 32, 40, 'pouch', '/images/products/buffalo-milk.png', 'Buffalo Milk 500 ml - wholesale pack for retail shops.', 1, 100),
  ('Buffalo Milk', 'Dairy', '1 L', 1, 63, 75, 'pouch', '/images/products/buffalo-milk.png', 'Buffalo Milk 1 L - wholesale pack for retail shops.', 1, 100),
  ('Dahi (Curd)', 'Dairy', '400 g', 0.4, 35, 40, 'cup', '/images/products/dahi-curd.png', 'Dahi (Curd) 400 g - wholesale pack for retail shops.', 1, 100),
  ('Dahi (Curd)', 'Dairy', '1 kg', 1, 80, 95, 'bucket', '/images/products/dahi-curd.png', 'Dahi (Curd) 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Matha / Chaas', 'Dairy', '500 ml', 0.5, 20, 25, 'pouch', '/images/products/matha-chaas.png', 'Matha / Chaas 500 ml - wholesale pack for retail shops.', 1, 100),
  ('Matha / Chaas', 'Dairy', '1 L', 1, 38, 45, 'pouch', '/images/products/matha-chaas.png', 'Matha / Chaas 1 L - wholesale pack for retail shops.', 1, 100),
  ('Cheese', 'Dairy', '200 g', 0.2, 95, 115, 'pack', '/images/products/cheese.png', 'Cheese 200 g - wholesale pack for retail shops.', 1, 100),
  ('Cheese', 'Dairy', '500 g', 0.5, 225, 270, 'pack', '/images/products/cheese.png', 'Cheese 500 g - wholesale pack for retail shops.', 1, 100),
  ('Paneer', 'Dairy', '250 g', 0.25, 95, 115, 'pack', '/images/products/paneer.png', 'Paneer 250 g - wholesale pack for retail shops.', 1, 100),
  ('Paneer', 'Dairy', '500 g', 0.5, 185, 220, 'pack', '/images/products/paneer.png', 'Paneer 500 g - wholesale pack for retail shops.', 1, 100),
  ('Paneer', 'Dairy', '1 kg', 1, 360, 430, 'pack', '/images/products/paneer.png', 'Paneer 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Mawa', 'Dairy', '3 kg', 3, 1050, 1260, 'pack', '/images/products/mawa.png', 'Mawa 3 kg - wholesale pack for retail shops.', 1, 100),
  ('Mawa', 'Dairy', '5 kg', 5, 1700, 2040, 'pack', '/images/products/mawa.png', 'Mawa 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Mawa', 'Dairy', '10 kg', 10, 3350, 4020, 'pack', '/images/products/mawa.png', 'Mawa 10 kg - wholesale pack for retail shops.', 1, 25),
  ('Mawa', 'Dairy', '15 kg', 15, 4950, 5940, 'pack', '/images/products/mawa.png', 'Mawa 15 kg - wholesale pack for retail shops.', 1, 25),
  ('Khoya', 'Dairy', '500 g', 0.5, 190, 230, 'pack', '/images/products/khoya.png', 'Khoya 500 g - wholesale pack for retail shops.', 1, 100),
  ('Khoya', 'Dairy', '1 kg', 1, 370, 445, 'pack', '/images/products/khoya.png', 'Khoya 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Butter', 'Dairy', '100 g', 0.1, 55, 65, 'pack', '/images/products/butter.png', 'Butter 100 g - wholesale pack for retail shops.', 1, 100),
  ('Butter', 'Dairy', '500 g', 0.5, 260, 310, 'pack', '/images/products/butter.png', 'Butter 500 g - wholesale pack for retail shops.', 1, 100),
  ('Cream', 'Dairy', '250 ml', 0.25, 65, 80, 'pack', '/images/products/cream.png', 'Cream 250 ml - wholesale pack for retail shops.', 1, 100),
  ('Cream', 'Dairy', '500 ml', 0.5, 125, 150, 'pack', '/images/products/cream.png', 'Cream 500 ml - wholesale pack for retail shops.', 1, 100),
  ('Lassi', 'Dairy', '250 ml', 0.25, 25, 30, 'bottle', '/images/products/lassi.png', 'Lassi 250 ml - wholesale pack for retail shops.', 1, 100),
  ('Lassi', 'Dairy', '500 ml', 0.5, 45, 55, 'bottle', '/images/products/lassi.png', 'Lassi 500 ml - wholesale pack for retail shops.', 1, 100),
  ('Shrikhand', 'Dairy', '250 g', 0.25, 60, 70, 'cup', '/images/products/shrikhand.png', 'Shrikhand 250 g - wholesale pack for retail shops.', 1, 100),
  ('Shrikhand', 'Dairy', '500 g', 0.5, 115, 140, 'cup', '/images/products/shrikhand.png', 'Shrikhand 500 g - wholesale pack for retail shops.', 1, 100),
  ('Sugar', 'Kitchen Essentials', '1 kg', 1, 45, 55, 'pack', '/images/products/sugar.png', 'Sugar 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Sugar', 'Kitchen Essentials', '5 kg', 5, 215, 260, 'pack', '/images/products/sugar.png', 'Sugar 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Sugar', 'Kitchen Essentials', '25 kg', 25, 1050, 1260, 'pack', '/images/products/sugar.png', 'Sugar 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Salt', 'Kitchen Essentials', '1 kg', 1, 22, 27, 'pack', '/images/products/salt.png', 'Salt 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Salt', 'Kitchen Essentials', '5 kg', 5, 100, 120, 'pack', '/images/products/salt.png', 'Salt 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Haldi Powder (Turmeric)', 'Spices', '100 g', 0.1, 35, 40, 'pack', '/images/products/haldi-powder-turmeric.png', 'Haldi Powder (Turmeric) 100 g - wholesale pack for retail shops.', 1, 100),
  ('Haldi Powder (Turmeric)', 'Spices', '500 g', 0.5, 160, 190, 'pack', '/images/products/haldi-powder-turmeric.png', 'Haldi Powder (Turmeric) 500 g - wholesale pack for retail shops.', 1, 100),
  ('Lal Mirch Powder', 'Spices', '100 g', 0.1, 45, 55, 'pack', '/images/products/lal-mirch-powder.png', 'Lal Mirch Powder 100 g - wholesale pack for retail shops.', 1, 100),
  ('Lal Mirch Powder', 'Spices', '500 g', 0.5, 210, 250, 'pack', '/images/products/lal-mirch-powder.png', 'Lal Mirch Powder 500 g - wholesale pack for retail shops.', 1, 100),
  ('Garam Masala', 'Spices', '100 g', 0.1, 65, 80, 'pack', '/images/products/garam-masala.png', 'Garam Masala 100 g - wholesale pack for retail shops.', 1, 100),
  ('Garam Masala', 'Spices', '500 g', 0.5, 300, 360, 'pack', '/images/products/garam-masala.png', 'Garam Masala 500 g - wholesale pack for retail shops.', 1, 100),
  ('Chai Patti (Tea)', 'Tea & Honey', '250 g', 0.25, 120, 145, 'pack', '/images/products/chai-patti-tea.png', 'Chai Patti (Tea) 250 g - wholesale pack for retail shops.', 1, 100),
  ('Chai Patti (Tea)', 'Tea & Honey', '500 g', 0.5, 235, 280, 'pack', '/images/products/chai-patti-tea.png', 'Chai Patti (Tea) 500 g - wholesale pack for retail shops.', 1, 100),
  ('Honey (Shahad)', 'Tea & Honey', '250 g', 0.25, 110, 130, 'jar', '/images/products/honey-shahad.png', 'Honey (Shahad) 250 g - wholesale pack for retail shops.', 1, 100),
  ('Honey (Shahad)', 'Tea & Honey', '500 g', 0.5, 210, 250, 'jar', '/images/products/honey-shahad.png', 'Honey (Shahad) 500 g - wholesale pack for retail shops.', 1, 100),
  ('Badam (Almonds)', 'Dry Fruits', '250 g', 0.25, 210, 250, 'pack', '/images/products/badam-almonds.png', 'Badam (Almonds) 250 g - wholesale pack for retail shops.', 1, 100),
  ('Badam (Almonds)', 'Dry Fruits', '500 g', 0.5, 410, 490, 'pack', '/images/products/badam-almonds.png', 'Badam (Almonds) 500 g - wholesale pack for retail shops.', 1, 100),
  ('Kaju (Cashews)', 'Dry Fruits', '250 g', 0.25, 230, 275, 'pack', '/images/products/kaju-cashews.png', 'Kaju (Cashews) 250 g - wholesale pack for retail shops.', 1, 100),
  ('Kaju (Cashews)', 'Dry Fruits', '500 g', 0.5, 450, 540, 'pack', '/images/products/kaju-cashews.png', 'Kaju (Cashews) 500 g - wholesale pack for retail shops.', 1, 100),
  ('Kishmish (Raisins)', 'Dry Fruits', '250 g', 0.25, 90, 110, 'pack', '/images/products/kishmish-raisins.png', 'Kishmish (Raisins) 250 g - wholesale pack for retail shops.', 1, 100),
  ('Kishmish (Raisins)', 'Dry Fruits', '500 g', 0.5, 175, 210, 'pack', '/images/products/kishmish-raisins.png', 'Kishmish (Raisins) 500 g - wholesale pack for retail shops.', 1, 100),
  ('Choker (Wheat Bran)', 'Pashu Aahar', '1 kg', 1, 22, 27, 'pack', '/images/products/choker-wheat-bran.png', 'Choker (Wheat Bran) 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Choker (Wheat Bran)', 'Pashu Aahar', '5 kg', 5, 105, 125, 'pack', '/images/products/choker-wheat-bran.png', 'Choker (Wheat Bran) 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Choker (Wheat Bran)', 'Pashu Aahar', '25 kg', 25, 500, 600, 'pack', '/images/products/choker-wheat-bran.png', 'Choker (Wheat Bran) 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Choker (Wheat Bran)', 'Pashu Aahar', '50 kg', 50, 975, 1170, 'pack', '/images/products/choker-wheat-bran.png', 'Choker (Wheat Bran) 50 kg - wholesale pack for retail shops.', 1, 25),
  ('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '1 kg', 1, 32, 40, 'pack', '/images/products/sarso-khal-mustard-cake.png', 'Sarso Khal (Mustard Cake) 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '5 kg', 5, 155, 185, 'pack', '/images/products/sarso-khal-mustard-cake.png', 'Sarso Khal (Mustard Cake) 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '25 kg', 25, 750, 900, 'pack', '/images/products/sarso-khal-mustard-cake.png', 'Sarso Khal (Mustard Cake) 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '50 kg', 50, 1475, 1770, 'pack', '/images/products/sarso-khal-mustard-cake.png', 'Sarso Khal (Mustard Cake) 50 kg - wholesale pack for retail shops.', 1, 25),
  ('Binola Khal (Cottonseed Cake)', 'Pashu Aahar', '5 kg', 5, 135, 160, 'pack', '/images/products/binola-khal-cottonseed-cake.png', 'Binola Khal (Cottonseed Cake) 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Binola Khal (Cottonseed Cake)', 'Pashu Aahar', '25 kg', 25, 650, 780, 'pack', '/images/products/binola-khal-cottonseed-cake.png', 'Binola Khal (Cottonseed Cake) 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Binola Khal (Cottonseed Cake)', 'Pashu Aahar', '50 kg', 50, 1275, 1530, 'pack', '/images/products/binola-khal-cottonseed-cake.png', 'Binola Khal (Cottonseed Cake) 50 kg - wholesale pack for retail shops.', 1, 25),
  ('Moongphali Khal (Groundnut Cake)', 'Pashu Aahar', '5 kg', 5, 185, 220, 'pack', '/images/products/moongphali-khal-groundnut-cake.png', 'Moongphali Khal (Groundnut Cake) 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Moongphali Khal (Groundnut Cake)', 'Pashu Aahar', '25 kg', 25, 900, 1080, 'pack', '/images/products/moongphali-khal-groundnut-cake.png', 'Moongphali Khal (Groundnut Cake) 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Moongphali Khal (Groundnut Cake)', 'Pashu Aahar', '50 kg', 50, 1775, 2130, 'pack', '/images/products/moongphali-khal-groundnut-cake.png', 'Moongphali Khal (Groundnut Cake) 50 kg - wholesale pack for retail shops.', 1, 25),
  ('Chana Churi', 'Pashu Aahar', '1 kg', 1, 30, 35, 'pack', '/images/products/chana-churi.png', 'Chana Churi 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Chana Churi', 'Pashu Aahar', '5 kg', 5, 145, 175, 'pack', '/images/products/chana-churi.png', 'Chana Churi 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Chana Churi', 'Pashu Aahar', '25 kg', 25, 700, 840, 'pack', '/images/products/chana-churi.png', 'Chana Churi 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Makka Daliya (Maize)', 'Pashu Aahar', '5 kg', 5, 115, 140, 'pack', '/images/products/makka-daliya-maize.png', 'Makka Daliya (Maize) 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Makka Daliya (Maize)', 'Pashu Aahar', '25 kg', 25, 550, 660, 'pack', '/images/products/makka-daliya-maize.png', 'Makka Daliya (Maize) 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Makka Daliya (Maize)', 'Pashu Aahar', '50 kg', 50, 1075, 1290, 'pack', '/images/products/makka-daliya-maize.png', 'Makka Daliya (Maize) 50 kg - wholesale pack for retail shops.', 1, 25),
  ('Jau Daliya (Barley)', 'Pashu Aahar', '5 kg', 5, 125, 150, 'pack', '/images/products/jau-daliya-barley.png', 'Jau Daliya (Barley) 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Jau Daliya (Barley)', 'Pashu Aahar', '25 kg', 25, 600, 720, 'pack', '/images/products/jau-daliya-barley.png', 'Jau Daliya (Barley) 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Mineral Mixture', 'Pashu Aahar', '1 kg', 1, 90, 110, 'pack', '/images/products/mineral-mixture.png', 'Mineral Mixture 1 kg - wholesale pack for retail shops.', 1, 100),
  ('Mineral Mixture', 'Pashu Aahar', '5 kg', 5, 425, 510, 'pack', '/images/products/mineral-mixture.png', 'Mineral Mixture 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Pashu Aahar Pellets', 'Pashu Aahar', '5 kg', 5, 125, 150, 'pack', '/images/products/pashu-aahar-pellets.png', 'Pashu Aahar Pellets 5 kg - wholesale pack for retail shops.', 1, 100),
  ('Pashu Aahar Pellets', 'Pashu Aahar', '25 kg', 25, 600, 720, 'pack', '/images/products/pashu-aahar-pellets.png', 'Pashu Aahar Pellets 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Pashu Aahar Pellets', 'Pashu Aahar', '50 kg', 50, 1175, 1410, 'pack', '/images/products/pashu-aahar-pellets.png', 'Pashu Aahar Pellets 50 kg - wholesale pack for retail shops.', 1, 25),
  ('Bhusa (Wheat Straw)', 'Pashu Aahar', '10 kg', 10, 80, 95, 'pack', '/images/products/bhusa-wheat-straw.png', 'Bhusa (Wheat Straw) 10 kg - wholesale pack for retail shops.', 1, 25),
  ('Bhusa (Wheat Straw)', 'Pashu Aahar', '25 kg', 25, 190, 230, 'pack', '/images/products/bhusa-wheat-straw.png', 'Bhusa (Wheat Straw) 25 kg - wholesale pack for retail shops.', 1, 25),
  ('Distilled Water', 'Water', '1 L', 1, 40, 50, 'bottle', '/images/products/distilled-water.png', 'Distilled Water 1 L - wholesale pack for retail shops.', 1, 100),
  ('Distilled Water', 'Water', '5 L', 5, 150, 180, 'jar', '/images/products/distilled-water.png', 'Distilled Water 5 L - wholesale pack for retail shops.', 1, 100),
  ('Distilled Water', 'Water', '20 L', 20, 450, 540, 'jar', '/images/products/distilled-water.png', 'Distilled Water 20 L - wholesale pack for retail shops.', 1, 25),
  ('Atta (Whole Wheat Flour)', 'Atta & Flour', '1 Quintal (100 kg)', 100, 3900, 4680, 'bag', '/images/products/atta-whole-wheat-flour.png', 'Atta (Whole Wheat Flour) 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Atta (Whole Wheat Flour)', 'Atta & Flour', '500 kg', 500, 19000, 22800, 'bag', '/images/products/atta-whole-wheat-flour.png', 'Atta (Whole Wheat Flour) 500 kg - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Atta (Whole Wheat Flour)', 'Atta & Flour', '1 Ton (1000 kg)', 1000, 37000, 44400, 'bag', '/images/products/atta-whole-wheat-flour.png', 'Atta (Whole Wheat Flour) 1 Ton (1000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Atta (Whole Wheat Flour)', 'Atta & Flour', '5 Ton (5000 kg)', 5000, 180000, 216000, 'bag', '/images/products/atta-whole-wheat-flour.png', 'Atta (Whole Wheat Flour) 5 Ton (5000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Atta (Whole Wheat Flour)', 'Atta & Flour', '10 Ton (10000 kg)', 10000, 355000, 426000, 'bag', '/images/products/atta-whole-wheat-flour.png', 'Atta (Whole Wheat Flour) 10 Ton (10000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Maida', 'Atta & Flour', '1 Quintal (100 kg)', 100, 3600, 4320, 'bag', '/images/products/maida.png', 'Maida 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Besan (Gram Flour)', 'Atta & Flour', '1 Quintal (100 kg)', 100, 7500, 9000, 'bag', '/images/products/besan-gram-flour.png', 'Besan (Gram Flour) 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Basmati Rice', 'Rice', '1 Quintal (100 kg)', 100, 8200, 9840, 'bag', '/images/products/basmati-rice.png', 'Basmati Rice 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Basmati Rice', 'Rice', '1 Ton (1000 kg)', 1000, 78000, 93600, 'bag', '/images/products/basmati-rice.png', 'Basmati Rice 1 Ton (1000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Regular Rice', 'Rice', '1 Quintal (100 kg)', 100, 3850, 4620, 'bag', '/images/products/regular-rice.png', 'Regular Rice 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Regular Rice', 'Rice', '1 Ton (1000 kg)', 1000, 36000, 43200, 'bag', '/images/products/regular-rice.png', 'Regular Rice 1 Ton (1000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Regular Rice', 'Rice', '10 Ton (10000 kg)', 10000, 340000, 408000, 'bag', '/images/products/regular-rice.png', 'Regular Rice 10 Ton (10000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Masoor Dal', 'Dal & Pulses', '1 Quintal (100 kg)', 100, 9500, 11400, 'bag', '/images/products/masoor-dal.png', 'Masoor Dal 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Masoor Dal', 'Dal & Pulses', '1 Ton (1000 kg)', 1000, 90000, 108000, 'bag', '/images/products/masoor-dal.png', 'Masoor Dal 1 Ton (1000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Arhar Dal (Toor)', 'Dal & Pulses', '1 Quintal (100 kg)', 100, 15000, 18000, 'bag', '/images/products/arhar-dal-toor.png', 'Arhar Dal (Toor) 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Arhar Dal (Toor)', 'Dal & Pulses', '1 Ton (1000 kg)', 1000, 142000, 170400, 'bag', '/images/products/arhar-dal-toor.png', 'Arhar Dal (Toor) 1 Ton (1000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Sarso Oil (Mustard Oil)', 'Cooking Oil', '200 L Drum', 200, 28500, 34200, 'drum', '/images/products/sarso-oil-mustard-oil.png', 'Sarso Oil (Mustard Oil) 200 L Drum - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Sarso Oil (Mustard Oil)', 'Cooking Oil', '1 Ton (1000 kg)', 1000, 140000, 168000, 'drum', '/images/products/sarso-oil-mustard-oil.png', 'Sarso Oil (Mustard Oil) 1 Ton (1000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Desi Ghee', 'Ghee', '1 Quintal (100 kg)', 100, 58000, 69600, 'tin', '/images/products/desi-ghee.png', 'Desi Ghee 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Sugar', 'Kitchen Essentials', '1 Quintal (100 kg)', 100, 4000, 4800, 'bag', '/images/products/sugar.png', 'Sugar 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Sugar', 'Kitchen Essentials', '1 Ton (1000 kg)', 1000, 38000, 45600, 'bag', '/images/products/sugar.png', 'Sugar 1 Ton (1000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Salt', 'Kitchen Essentials', '1 Quintal (100 kg)', 100, 1800, 2160, 'bag', '/images/products/salt.png', 'Salt 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Choker (Wheat Bran)', 'Pashu Aahar', '1 Quintal (100 kg)', 100, 1900, 2280, 'bag', '/images/products/choker-wheat-bran.png', 'Choker (Wheat Bran) 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Choker (Wheat Bran)', 'Pashu Aahar', '1 Ton (1000 kg)', 1000, 18000, 21600, 'bag', '/images/products/choker-wheat-bran.png', 'Choker (Wheat Bran) 1 Ton (1000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '1 Quintal (100 kg)', 100, 2900, 3480, 'bag', '/images/products/sarso-khal-mustard-cake.png', 'Sarso Khal (Mustard Cake) 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Sarso Khal (Mustard Cake)', 'Pashu Aahar', '1 Ton (1000 kg)', 1000, 27500, 33000, 'bag', '/images/products/sarso-khal-mustard-cake.png', 'Sarso Khal (Mustard Cake) 1 Ton (1000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Pashu Aahar Pellets', 'Pashu Aahar', '1 Quintal (100 kg)', 100, 2300, 2760, 'bag', '/images/products/pashu-aahar-pellets.png', 'Pashu Aahar Pellets 1 Quintal (100 kg) - dealer bulk pack for big dealers and distributors.', 1, 10),
  ('Pashu Aahar Pellets', 'Pashu Aahar', '1 Ton (1000 kg)', 1000, 21500, 25800, 'bag', '/images/products/pashu-aahar-pellets.png', 'Pashu Aahar Pellets 1 Ton (1000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5),
  ('Pashu Aahar Pellets', 'Pashu Aahar', '10 Ton (10000 kg)', 10000, 200000, 240000, 'bag', '/images/products/pashu-aahar-pellets.png', 'Pashu Aahar Pellets 10 Ton (10000 kg) - dealer bulk pack for big dealers and distributors.', 1, 5);

-- Backfill product images on older databases (only where empty, so
-- an owner-set custom image is never overwritten).
UPDATE products SET image_url = '/images/products/atta-whole-wheat-flour.png' WHERE name = 'Atta (Whole Wheat Flour)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/maida.png' WHERE name = 'Maida' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/besan-gram-flour.png' WHERE name = 'Besan (Gram Flour)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/suji-semolina.png' WHERE name = 'Suji (Semolina)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/desi-ghee.png' WHERE name = 'Desi Ghee' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/masoor-dal.png' WHERE name = 'Masoor Dal' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/moong-dal.png' WHERE name = 'Moong Dal' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/arhar-dal-toor.png' WHERE name = 'Arhar Dal (Toor)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/chana-dal.png' WHERE name = 'Chana Dal' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/urad-dal.png' WHERE name = 'Urad Dal' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/sarso-oil-mustard-oil.png' WHERE name = 'Sarso Oil (Mustard Oil)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/moongphali-oil-groundnut-oil.png' WHERE name = 'Moongphali Oil (Groundnut Oil)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/refined-oil.png' WHERE name = 'Refined Oil' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/coconut-oil.png' WHERE name = 'Coconut Oil' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/basmati-rice.png' WHERE name = 'Basmati Rice' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/regular-rice.png' WHERE name = 'Regular Rice' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/cow-milk.png' WHERE name = 'Cow Milk' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/buffalo-milk.png' WHERE name = 'Buffalo Milk' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/dahi-curd.png' WHERE name = 'Dahi (Curd)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/matha-chaas.png' WHERE name = 'Matha / Chaas' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/cheese.png' WHERE name = 'Cheese' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/paneer.png' WHERE name = 'Paneer' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/mawa.png' WHERE name = 'Mawa' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/khoya.png' WHERE name = 'Khoya' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/butter.png' WHERE name = 'Butter' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/cream.png' WHERE name = 'Cream' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/lassi.png' WHERE name = 'Lassi' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/shrikhand.png' WHERE name = 'Shrikhand' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/sugar.png' WHERE name = 'Sugar' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/salt.png' WHERE name = 'Salt' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/haldi-powder-turmeric.png' WHERE name = 'Haldi Powder (Turmeric)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/lal-mirch-powder.png' WHERE name = 'Lal Mirch Powder' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/garam-masala.png' WHERE name = 'Garam Masala' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/chai-patti-tea.png' WHERE name = 'Chai Patti (Tea)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/honey-shahad.png' WHERE name = 'Honey (Shahad)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/badam-almonds.png' WHERE name = 'Badam (Almonds)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/kaju-cashews.png' WHERE name = 'Kaju (Cashews)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/kishmish-raisins.png' WHERE name = 'Kishmish (Raisins)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/choker-wheat-bran.png' WHERE name = 'Choker (Wheat Bran)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/sarso-khal-mustard-cake.png' WHERE name = 'Sarso Khal (Mustard Cake)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/binola-khal-cottonseed-cake.png' WHERE name = 'Binola Khal (Cottonseed Cake)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/moongphali-khal-groundnut-cake.png' WHERE name = 'Moongphali Khal (Groundnut Cake)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/chana-churi.png' WHERE name = 'Chana Churi' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/makka-daliya-maize.png' WHERE name = 'Makka Daliya (Maize)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/jau-daliya-barley.png' WHERE name = 'Jau Daliya (Barley)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/mineral-mixture.png' WHERE name = 'Mineral Mixture' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/pashu-aahar-pellets.png' WHERE name = 'Pashu Aahar Pellets' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/bhusa-wheat-straw.png' WHERE name = 'Bhusa (Wheat Straw)' AND (image_url IS NULL OR image_url = '');
UPDATE products SET image_url = '/images/products/distilled-water.png' WHERE name = 'Distilled Water' AND (image_url IS NULL OR image_url = '');

-- ---------------------------------------------------------------------
-- Demo users (bcrypt password hashes match the passwords listed above)
-- ---------------------------------------------------------------------
INSERT IGNORE INTO users
  (name, email, mobile, password_hash, role, shop_name, address, area, city, pincode)
VALUES
  ('Vipin Kumar', 'owner@karanroyal.in', '8057905851', '$2a$10$t4V6po6hMMgtyPdS8U3mb.D9EELemy/I2admcYHg2sKUWhTLHnYIa', 'owner', 'Karan Royal Foods Private Limited', 'Village Utrawali, Aurangabad Road / Anupshahar Road', 'Utrawali', 'Bulandshahr', '245409'),
  ('Ramesh Gupta', 'client@gmail.com', '9876543210', '$2a$10$ijohaXsneRolACDqNduUXuzYoqjMDVpk7qhuiKDZtUNY0Yjm87886', 'client', 'Gupta Kirana Store', 'Main Market, Aurangabad Road', 'Utrawali', 'Bulandshahr', '245409'),
  ('Delivery Partner', 'delivery@gmail.com', '9876543211', '$2a$10$2YsWhwvggIZfogoHV3ykeeunq6ImnQ/rvjNBAqOcNYi2BMzXkDqhW', 'delivery', NULL, 'Village Utrawali, Aurangabad Road / Anupshahar Road', 'Utrawali', 'Bulandshahr', '245409');

-- Delivery partner row for the demo delivery user
INSERT IGNORE INTO delivery_partners (user_id, vehicle_number, is_on_duty)
SELECT id, 'UP13-AB-1234', 1 FROM users WHERE email = 'delivery@gmail.com';

-- ---------------------------------------------------------------------
-- Verification counts (check these after running the file)
-- ---------------------------------------------------------------------
SELECT 'products' AS item, COUNT(*) AS count FROM products
UNION ALL SELECT 'active_products', COUNT(*) FROM products WHERE is_active = 1
UNION ALL SELECT 'users', COUNT(*) FROM users
UNION ALL SELECT 'clients', COUNT(*) FROM users WHERE role = 'client'
UNION ALL SELECT 'owners', COUNT(*) FROM users WHERE role = 'owner'
UNION ALL SELECT 'delivery_users', COUNT(*) FROM users WHERE role = 'delivery'
UNION ALL SELECT 'delivery_partners', COUNT(*) FROM delivery_partners
UNION ALL SELECT 'settings', COUNT(*) FROM settings
UNION ALL SELECT 'orders', COUNT(*) FROM orders
UNION ALL SELECT 'addresses', COUNT(*) FROM addresses
UNION ALL SELECT 'cart_items', COUNT(*) FROM cart_items
UNION ALL SELECT 'order_status_history', COUNT(*) FROM order_status_history
UNION ALL SELECT 'sessions', COUNT(*) FROM sessions;

SELECT category, COUNT(*) AS products FROM products GROUP BY category ORDER BY category;

SELECT id, name, email, mobile, role, shop_name FROM users ORDER BY id;
