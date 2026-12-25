-- ============================================================================
-- One-time seed script: sync public.koji_menu_items with src/data/menu.json
-- Total items: 42 (Sushi: 8, Wok & Crisp: 15, Rice & Noodles: 15, Mocktail: 4)
-- Exact columns matched to menuItemToSupabaseRow() in src/services/supabaseSyncService.ts
-- Run this in the Supabase SQL Editor inside a single atomic transaction.
-- ============================================================================

BEGIN;

DELETE FROM public.koji_menu_items;

INSERT INTO public.koji_menu_items (
  id,
  name,
  price,
  category,
  is_veg,
  description,
  image_url,
  is_available,
  availability_status,
  sort_order,
  updated_at
) VALUES
  ('sushi-1', 'California Avocado', 400, 'Sushi', true, 'Avocado, Cucumber, Scallion', NULL, true, 'available', 1, NOW()),
  ('sushi-2', 'Cheese Corn Cheddar Melt', 400, 'Sushi', true, 'Crispy corn Tikki, Scallion, Cheddar cheese', NULL, true, 'available', 2, NOW()),
  ('sushi-3', 'Veg Tempura', 550, 'Sushi', true, 'Sweet Potato, Carrot, Tobiko', NULL, true, 'available', 3, NOW()),
  ('sushi-4', 'Crispy Chicken', 400, 'Sushi', false, 'Crispy chicken, Scallion, Bell pepper', NULL, true, 'available', 4, NOW()),
  ('sushi-5', 'Spicy Black Chicken', 550, 'Sushi', false, 'Spicy chicken, Scallion, Bell pepper', NULL, true, 'available', 5, NOW()),
  ('sushi-6', 'Crispy Prawn Uramaki', 500, 'Sushi', false, 'Crispy prawns, Tobiko', NULL, true, 'available', 6, NOW()),
  ('sushi-7', 'California Crab Roll', 500, 'Sushi', false, 'Crab stick, Scallion, Cucumber', NULL, true, 'available', 7, NOW()),
  ('sushi-8', 'Double Salmon', 999, 'Sushi', false, 'Smoked salmon, cream cheese', NULL, true, 'available', 8, NOW()),
  ('wok-1', 'Bang Bang (Paneer)', 350, 'Wok & Crisp', true, 'Crispy cottage cheese bites tossed in a sweet & spicy bang bang sauce.', NULL, true, 'available', 9, NOW()),
  ('wok-2', 'Bang Bang (Chicken)', 350, 'Wok & Crisp', false, 'Crispy chicken bites tossed in a sweet & spicy bang bang sauce.', NULL, true, 'available', 10, NOW()),
  ('wok-3', 'Bang Bang (Prawn)', 499, 'Wok & Crisp', false, 'Crispy prawn bites tossed in a sweet & spicy bang bang sauce.', NULL, true, 'available', 11, NOW()),
  ('wok-4', 'Gochujang (Paneer)', 350, 'Wok & Crisp', true, 'Crispy cottage cheese bites coated in a Korean-style spicy gochujang glaze.', NULL, true, 'available', 12, NOW()),
  ('wok-5', 'Gochujang (Chicken)', 350, 'Wok & Crisp', false, 'Crispy chicken bites coated in a Korean-style spicy gochujang glaze.', NULL, true, 'available', 13, NOW()),
  ('wok-6', 'Gochujang (Prawn)', 499, 'Wok & Crisp', false, 'Crispy prawn bites coated in a Korean-style spicy gochujang glaze.', NULL, true, 'available', 14, NOW()),
  ('wok-7', 'Kung Pao (Paneer)', 380, 'Wok & Crisp', true, 'Wok-tossed cottage cheese with dried chilli, vegetables, peanuts and Kung Pao sauce.', NULL, true, 'available', 15, NOW()),
  ('wok-8', 'Kung Pao (Chicken)', 380, 'Wok & Crisp', false, 'Wok-tossed chicken with dried chilli, vegetables, peanuts and Kung Pao sauce.', NULL, true, 'available', 16, NOW()),
  ('wok-9', 'Kung Pao (Prawn)', 480, 'Wok & Crisp', false, 'Wok-tossed prawns with dried chilli, vegetables, peanuts and Kung Pao sauce.', NULL, true, 'available', 17, NOW()),
  ('wok-10', 'Dragon (Paneer)', 370, 'Wok & Crisp', true, 'Crispy wok-tossed cottage cheese with vegetables in a bold, spicy Dragon sauce.', NULL, true, 'available', 18, NOW()),
  ('wok-11', 'Dragon (Chicken)', 370, 'Wok & Crisp', false, 'Crispy wok-tossed chicken with vegetables in a bold, spicy Dragon sauce.', NULL, true, 'available', 19, NOW()),
  ('wok-12', 'Dragon (Prawn)', 470, 'Wok & Crisp', false, 'Crispy wok-tossed prawns with vegetables in a bold, spicy Dragon sauce.', NULL, true, 'available', 20, NOW()),
  ('wok-13', 'Honey Chilly (Paneer)', 370, 'Wok & Crisp', true, 'Wok-tossed cottage cheese in a sweet, spicy honeychilli oyster glaze.', NULL, true, 'available', 21, NOW()),
  ('wok-14', 'Honey Chilly (Chicken)', 370, 'Wok & Crisp', false, 'Wok-tossed chicken in a sweet, spicy honeychilli oyster glaze.', NULL, true, 'available', 22, NOW()),
  ('wok-15', 'Honey Chilly (Prawn)', 480, 'Wok & Crisp', false, 'Wok-tossed prawns in a sweet, spicy honeychilli oyster glaze.', NULL, true, 'available', 23, NOW()),
  ('rice-1', 'Fried Rice (Veg)', 280, 'Rice & Noodles', true, 'Wok-tossed rice with fresh vegetables, aromatics and Asian seasoning.', NULL, true, 'available', 24, NOW()),
  ('rice-2', 'Fried Rice (Chicken)', 350, 'Rice & Noodles', false, 'Wok-tossed rice with chicken, fresh vegetables, aromatics and Asian seasoning.', NULL, true, 'available', 25, NOW()),
  ('rice-3', 'Fried Rice (Prawn)', 400, 'Rice & Noodles', false, 'Wok-tossed rice with prawns, fresh vegetables, aromatics and Asian seasoning.', NULL, true, 'available', 26, NOW()),
  ('rice-4', 'Schezwan Rice (Veg)', 280, 'Rice & Noodles', true, 'Wok-tossed rice with chilli, vegetables and a bold, spicy sauce.', NULL, true, 'available', 27, NOW()),
  ('rice-5', 'Schezwan Rice (Chicken)', 350, 'Rice & Noodles', false, 'Wok-tossed rice with chicken, chilli, vegetables and a bold, spicy sauce.', NULL, true, 'available', 28, NOW()),
  ('rice-6', 'Schezwan Rice (Prawn)', 400, 'Rice & Noodles', false, 'Wok-tossed rice with prawns, chilli, vegetables and a bold, spicy sauce.', NULL, true, 'available', 29, NOW()),
  ('rice-7', 'Burnt Garlic Rice (Veg)', 280, 'Rice & Noodles', true, 'Fragrant rice tossed with roasted garlic, vegetables and light Asian seasoning.', NULL, true, 'available', 30, NOW()),
  ('rice-8', 'Burnt Garlic Rice (Chicken)', 350, 'Rice & Noodles', false, 'Fragrant rice tossed with chicken, roasted garlic, vegetables and light Asian seasoning.', NULL, true, 'available', 31, NOW()),
  ('rice-9', 'Burnt Garlic Rice (Prawn)', 400, 'Rice & Noodles', false, 'Fragrant rice tossed with prawns, roasted garlic, vegetables and light Asian seasoning.', NULL, true, 'available', 32, NOW()),
  ('rice-10', 'Chilli Garlic Noodles (Veg)', 300, 'Rice & Noodles', true, 'Smoky wok-tossed noodles with aromatic garlic, fresh chilli and bold Asian flavours.', NULL, true, 'available', 33, NOW()),
  ('rice-11', 'Chilli Garlic Noodles (Chicken)', 350, 'Rice & Noodles', false, 'Smoky wok-tossed noodles with chicken, aromatic garlic, fresh chilli and bold Asian flavours.', NULL, true, 'available', 34, NOW()),
  ('rice-12', 'Chilli Garlic Noodles (Prawn)', 400, 'Rice & Noodles', false, 'Smoky wok-tossed noodles with prawns, aromatic garlic, fresh chilli and bold Asian flavours.', NULL, true, 'available', 35, NOW()),
  ('rice-13', 'Hakka Noodles (Veg)', 300, 'Rice & Noodles', true, 'Classic wok-tossed noodles with fresh vegetables and Asian seasoning.', NULL, true, 'available', 36, NOW()),
  ('rice-14', 'Hakka Noodles (Chicken)', 350, 'Rice & Noodles', false, 'Classic wok-tossed noodles with chicken, fresh vegetables and Asian seasoning.', NULL, true, 'available', 37, NOW()),
  ('rice-15', 'Hakka Noodles (Prawn)', 400, 'Rice & Noodles', false, 'Classic wok-tossed noodles with prawns, fresh vegetables and Asian seasoning.', NULL, true, 'available', 38, NOW()),
  ('mocktail-1', 'Condiments Highball', 220, 'Mocktail', true, 'Ginger Ale, Pickled Ginger, Wasabi, Soy, Lime', NULL, true, 'available', 39, NOW()),
  ('mocktail-2', 'Green Apple Yuzu', 220, 'Mocktail', true, 'Green Apple, Yuzu, Citrus, Soda', NULL, true, 'available', 40, NOW()),
  ('mocktail-3', 'Diet Coke', 50, 'Mocktail', true, 'Chilled Diet Coke can', NULL, true, 'available', 41, NOW()),
  ('mocktail-4', 'Water Bottle', 30, 'Mocktail', true, 'Packaged drinking water', NULL, true, 'available', 42, NOW());

COMMIT;
