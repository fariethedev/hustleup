-- Street address for shops customers visit (barbers, salons), shown on their bookings.
SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shops' AND COLUMN_NAME='address');
SET @s := IF(@c=0, 'ALTER TABLE shops ADD COLUMN address VARCHAR(300) NULL', 'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;
