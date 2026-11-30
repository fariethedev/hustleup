-- 20 confirmed test appointments for the admin barber shop (slug: lennon-cuts), over the next
-- 10 working days at 10:00 and 14:00. Each gets its own booked slot, so the times show as
-- taken to customers.
--
-- Booked by a placeholder customer id that is not a real account, so no real user sees these
-- in their app and nobody is notified. Every row is tagged "[TEST]" in its notes.
--
-- Run against the database you want (it changes nothing else):
--   mysql -h <host> -u <user> -p <database> < scripts/seed-barber-appointments.sql
-- Remove them again with the block at the bottom.

SET @shop_slug := 'lennon-cuts';
SET @test_buyer := '00000000-0000-4000-8000-00000000a001';

SET @shop_id := (SELECT id FROM shops WHERE slug = @shop_slug LIMIT 1);
SET @service_id := (SELECT id FROM shop_services WHERE shop_id = @shop_id AND active = 1 ORDER BY sort_order, created_at LIMIT 1);
SET @service_name := (SELECT name FROM shop_services WHERE id = @service_id);
SET @minutes := COALESCE((SELECT duration_minutes FROM shop_services WHERE id = @service_id), 45);
SET @price := (SELECT price FROM shop_services WHERE id = @service_id);
SET @currency := COALESCE((SELECT currency FROM shop_services WHERE id = @service_id), 'PLN');

-- If the shop or its service is missing these are NULL, and the inserts below fail on the
-- NOT NULL columns instead of adding half-made rows.
SELECT @shop_id AS shop_id, @service_name AS service, @minutes AS minutes, @price AS price;

DROP TEMPORARY TABLE IF EXISTS seed_plan;
CREATE TEMPORARY TABLE seed_plan (
  n INT PRIMARY KEY, slot_id VARCHAR(36), appt_id VARCHAR(36), start_time DATETIME,
  customer_name VARCHAR(120), customer_phone VARCHAR(40)
);

-- The next 10 weekdays, two times each.
INSERT INTO seed_plan (n, slot_id, appt_id, start_time, customer_name, customer_phone)
WITH RECURSIVE days AS (
  SELECT 1 AS d UNION ALL SELECT d + 1 FROM days WHERE d < 20
), weekdays AS (
  SELECT DATE(CURDATE() + INTERVAL d DAY) AS day,
         ROW_NUMBER() OVER (ORDER BY d) AS k
  FROM days WHERE DAYOFWEEK(CURDATE() + INTERVAL d DAY) NOT IN (1, 7)
), times AS (SELECT '10:00:00' AS t, 0 AS o UNION ALL SELECT '14:00:00', 1)
SELECT (w.k - 1) * 2 + tm.o + 1 AS n, UUID(), UUID(), TIMESTAMP(w.day, tm.t), NULL, NULL
FROM weekdays w CROSS JOIN times tm WHERE w.k <= 10;

UPDATE seed_plan SET
  customer_name = ELT(n, 'Kacper Nowak', 'Amara Okafor', 'Jakub Wiśniewski', 'Tendai Moyo', 'Oliwia Zielińska',
                         'David Mensah', 'Filip Kamiński', 'Chipo Ndlovu', 'Szymon Lewandowski', 'Kwame Asante',
                         'Natalia Dąbrowska', 'Tunde Bello', 'Mateusz Wójcik', 'Rufaro Chikwanha', 'Zofia Kozłowska',
                         'Emeka Obi', 'Antoni Jankowski', 'Nia Johnson', 'Wiktor Mazur', 'Farai Dube'),
  customer_phone = CONCAT('+48 600 100 ', LPAD(n, 3, '0'));

INSERT INTO shop_service_slots (id, shop_service_id, shop_id, start_time, end_time, booked, created_at)
SELECT slot_id, @service_id, @shop_id, start_time, start_time + INTERVAL @minutes MINUTE, 1, NOW() FROM seed_plan;

INSERT INTO shop_appointments (id, shop_service_id, shop_id, slot_id, buyer_id, customer_name, customer_email,
                               customer_phone, notes, service_name, price, currency, status, created_at)
SELECT appt_id, @service_id, @shop_id, slot_id, @test_buyer, customer_name,
       CONCAT('test.customer', n, '@example.com'), customer_phone, '[TEST] Seeded appointment',
       @service_name, @price, @currency, 'CONFIRMED', NOW()
FROM seed_plan;

SELECT COUNT(*) AS appointments_added, MIN(start_time) AS first, MAX(start_time) AS last FROM seed_plan;
DROP TEMPORARY TABLE seed_plan;

-- ── To remove them later ──────────────────────────────────────────────────────────────
-- DELETE s FROM shop_service_slots s JOIN shop_appointments a ON a.slot_id = s.id
--   WHERE a.buyer_id = '00000000-0000-4000-8000-00000000a001' AND a.notes LIKE '[TEST]%';
-- DELETE FROM shop_appointments
--   WHERE buyer_id = '00000000-0000-4000-8000-00000000a001' AND notes LIKE '[TEST]%';
