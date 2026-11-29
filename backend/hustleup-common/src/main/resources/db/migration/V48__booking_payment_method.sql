-- How the buyer pays for an appointment: IN_APP (card now), AFTER (card after the
-- appointment) or CASH (in person). Existing bookings were all paid in the app.
SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bookings' AND COLUMN_NAME='payment_method');
SET @s := IF(@c=0, 'ALTER TABLE bookings ADD COLUMN payment_method VARCHAR(16) NULL DEFAULT ''IN_APP''', 'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;
