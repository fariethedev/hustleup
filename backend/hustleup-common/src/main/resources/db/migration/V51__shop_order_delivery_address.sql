-- Where a shop order is being sent. Checkout always collected it, but storefront orders only
-- kept it inside the free-text notes, so the seller had no clear "deliver to" line.
SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shop_orders' AND COLUMN_NAME='delivery_address');
SET @s := IF(@c=0, 'ALTER TABLE shop_orders ADD COLUMN delivery_address TEXT NULL', 'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;
