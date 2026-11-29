-- The buyer protection fee each booking and shop order carried at checkout, so a refund
-- can return it. Null on everything paid before the fee existed.
SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bookings' AND COLUMN_NAME='buyer_fee');
SET @s := IF(@c=0, 'ALTER TABLE bookings ADD COLUMN buyer_fee DECIMAL(12,2) NULL', 'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shop_orders' AND COLUMN_NAME='buyer_fee');
SET @s := IF(@c=0, 'ALTER TABLE shop_orders ADD COLUMN buyer_fee DECIMAL(12,2) NULL', 'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;
