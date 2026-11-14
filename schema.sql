CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug VARCHAR(64) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description TEXT NOT NULL,
  image VARCHAR(255) NOT NULL,
  popular_choices TEXT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS restaurants (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(150) NOT NULL,
  category_slug VARCHAR(64) NOT NULL,
  location VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  image VARCHAR(255) NOT NULL,
  halal_note VARCHAR(500) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_restaurants_name (name),
  KEY idx_restaurants_category (category_slug),
  CONSTRAINT fk_restaurants_category
    FOREIGN KEY (category_slug) REFERENCES categories (slug)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  sid VARCHAR(128) NOT NULL,
  sess MEDIUMTEXT NOT NULL,
  expired BIGINT NOT NULL,
  PRIMARY KEY (sid),
  KEY idx_sessions_expired (expired)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS saved_restaurants (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  restaurant_id INT UNSIGNED NOT NULL,
  status ENUM('want_to_try', 'visited') NOT NULL DEFAULT 'want_to_try',
  note VARCHAR(500) NOT NULL DEFAULT '',
  rating TINYINT UNSIGNED NULL,
  must_order VARCHAR(150) NULL,
  occasion_tag VARCHAR(50) NULL,
  personal_halal_note VARCHAR(100) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_saved_user_restaurant (user_id, restaurant_id),
  KEY idx_saved_restaurant (restaurant_id),
  CONSTRAINT fk_saved_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_saved_restaurant
    FOREIGN KEY (restaurant_id) REFERENCES restaurants (id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT chk_saved_rating CHECK (rating IS NULL OR rating BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_resets (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_password_resets_token (token_hash),
  KEY idx_password_resets_user (user_id),
  CONSTRAINT fk_password_resets_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contact_messages (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(254) NOT NULL,
  topic VARCHAR(40) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Upgrading a database created before the journal fields existed?
-- Run this once in phpMyAdmin instead of re-importing the file:
--   ALTER TABLE saved_restaurants
--     ADD COLUMN rating TINYINT UNSIGNED NULL AFTER note,
--     ADD COLUMN must_order VARCHAR(150) NULL AFTER rating,
--     ADD COLUMN occasion_tag VARCHAR(50) NULL AFTER must_order,
--     ADD COLUMN personal_halal_note VARCHAR(100) NULL AFTER occasion_tag,
--     ADD CONSTRAINT chk_saved_rating CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);

INSERT IGNORE INTO categories (slug, name, description, image, popular_choices) VALUES
  ('thai', 'Thai Food', 'Traditional Thai flavors prepared with halal ingredients.', 'restaurant-thai.jpg', 'Green Curry,Pad Thai,Tom Yum'),
  ('middle-eastern', 'Middle Eastern', 'Grilled meats, warm bread and rich Middle Eastern spices.', 'restaurant-grill.jpg', 'Kebab,Hummus,Chicken Shawarma'),
  ('cafe', 'Café & Desserts', 'Relaxing cafés with halal drinks, pastries and sweet treats.', 'restaurant-cafe.jpg', 'Coffee,Pancakes,Chocolate Cake'),
  ('street-food', 'Street Food', 'Quick and tasty halal dishes from Bangkok’s lively streets.', 'restaurant-street.jpg', 'Grilled Skewers,Fried Chicken,Roti');

-- Real Bangkok places collected from public guides (November 2026). Halal status is reported by those
-- sources, not verified by this project. Dish photos are from Wikimedia Commons (see images/CREDITS.md).
INSERT IGNORE INTO restaurants (name, category_slug, location, description, image, halal_note) VALUES
  ('Usman Thai Muslim Food', 'thai', 'Sukhumvit Soi 22, Khlong Toei, Bangkok', 'Long-running family kitchen known for home-style Thai Muslim dishes such as tom yum and curries.', 'place-usman.jpg', 'Listed as a halal Thai Muslim restaurant in public guides. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Sophia Restaurant', 'thai', 'Ramkhamhaeng Soi 5, Suan Luang, Bangkok', 'Long-established Muslim-owned restaurant serving Thai and northeastern Thai dishes.', 'place-sophia.jpg', 'Described as Muslim-owned in public guides. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Yana Restaurant', 'thai', 'MBK Center, 5th floor, Pathum Wan, Bangkok', 'Popular mall restaurant with a wide menu of Thai and international dishes.', 'place-yana.jpg', 'Public guides report certification by the Central Islamic Committee of Thailand. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Phayathai Kitchen', 'thai', 'Soi Phetchaburi 7, Ratchathewi, Bangkok', 'Neighbourhood Thai restaurant with a menu of more than 100 dishes near the Phetchaburi Soi 7 mosque area.', 'place-phayathai.jpg', 'Described as a halal Thai restaurant in public guides. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('The Bung Terrace', 'thai', 'Ramkhamhaeng 24 Yaek 2, Bang Kapi, Bangkok', 'Lakeside restaurant focused on Thai and Chinese-style seafood, including river prawns with tamarind sauce.', 'place-bung-terrace.jpg', 'Described as a halal restaurant in public guides. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Shahrazad', 'middle-eastern', 'Sukhumvit Soi 3/1, Nana, Bangkok', 'One of the oldest restaurants on Bangkok''s Middle Eastern street, known for Persian-style grills and lamb.', 'place-shahrazad.jpg', 'Listed among halal restaurants in public guides. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Nefertiti', 'middle-eastern', 'Sukhumvit Soi 3/1, Nana, Bangkok', 'Middle Eastern restaurant a short walk from BTS Nana, serving mezze, grills and flatbreads.', 'place-nefertiti.jpg', 'Listed among halal Middle Eastern restaurants in public guides. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Al Saray', 'middle-eastern', 'Soi Silom 2/1, Bang Rak, Bangkok', 'Lebanese and Indian restaurant serving hummus, lamb masala and kabsa.', 'place-al-saray.jpg', 'Listed under halal restaurants in public guides; no certificate is stated there. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Arabesque', 'middle-eastern', 'Sukhumvit Soi 2, near Nana, Bangkok', 'Egyptian and Middle Eastern cooking, known for its mixed grill.', 'place-arabesque.jpg', 'Described as having a halal menu in public guides. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Bamboo Al Khaima', 'middle-eastern', 'Sukhumvit Soi 3, Nana, Bangkok', 'Lebanese-style restaurant in the Nana area with grills, wraps and mezze.', 'place-bamboo.jpg', 'Listed as fully halal with no alcohol served on the Zabihah community directory. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Shabeebee House', 'cafe', 'Huai Khwang, Bangkok', 'Roti and tea café run by a Thai Muslim family, known for Thai tea and sweet murtabak.', 'place-shabeebee.jpg', 'Described as serving the owner''s family halal recipes in public reviews. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('ZamZam Cafe', 'cafe', 'Ratchathewi, Bangkok', 'Small modern café with desserts such as Thai tea ice cream, fried banana and crêpe cake.', 'place-zamzam.jpg', 'Listed as a halal café in a 2023 food guide. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('The Tree House Nongchok', 'cafe', 'Mitrmaitree Road, Nong Chok, Bangkok', 'Restaurant, café and bakery with Thai dishes and dozens of baked goods.', 'place-tree-house.jpg', 'Described as a halal restaurant and café in public guides. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Lod Chong Singapore Halal', 'cafe', 'Soi Saint Louis 3, Sathon, Bangkok', 'Dessert shop serving lod chong, the Thai take on cendol with coconut milk.', 'place-lod-chong.jpg', 'Listed as halal in a public halal blog. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Coffee Bangkok', 'cafe', 'Ramkhamhaeng, Bangkok', 'Coffee shop in the Ramkhamhaeng university area.', 'place-coffee-bangkok.jpg', 'Listed as Muslim-owned on the Zabihah community directory. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Karim Roti Mataba', 'street-food', 'Phra Athit Road, Phra Nakhon, Bangkok', 'Old shophouse near the river serving mataba, khao mok and banana roti.', 'place-karim.jpg', 'Listed as halal in public guides. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Mini Plaza Ramkhamhaeng 59', 'street-food', 'Ramkhamhaeng Soi 59, Bang Kapi, Bangkok', 'Student-friendly food court of stalls selling pad thai, roti, beef soup and noodles.', 'place-mini-plaza.jpg', 'Described as a halal food court in public guides; ask each stall. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Gai Ping Nom Sod Halal', 'street-food', 'Soi Charoen Rat 1, Sathon, Bangkok', 'Small stall near Jawa Mosque selling milk-marinated grilled chicken with sticky rice.', 'place-gai-ping.jpg', 'Listed as halal in a public halal blog. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Muslim Restaurant', 'street-food', 'Charoen Krung Road, Bang Rak, Bangkok', 'Old-school canteen known for cheap, fast beef mataba, biryani and curries.', 'place-muslim-restaurant.jpg', 'Listed on the Zabihah community directory. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.'),
  ('Kuey Tiaw Pak Mor Lung Run', 'street-food', 'Chan Road Soi 24, Sathon, Bangkok', 'Local noodle stall known for steamed rice-skin dumpling noodles in clear soup.', 'place-pak-mor.jpg', 'Listed as halal in a public halal blog. Not verified by this site. Confirm current certification, ingredients and preparation with the restaurant.');
