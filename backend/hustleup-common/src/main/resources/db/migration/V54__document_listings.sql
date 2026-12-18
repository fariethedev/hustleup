SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='listings' AND COLUMN_NAME='document_ref');
SET @s := IF(@c=0, 'ALTER TABLE listings ADD COLUMN document_ref VARCHAR(200) NULL', 'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;
SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='listings' AND COLUMN_NAME='document_name');
SET @s := IF(@c=0, 'ALTER TABLE listings ADD COLUMN document_name VARCHAR(200) NULL', 'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;
SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bookings' AND COLUMN_NAME='document_ref');
SET @s := IF(@c=0, 'ALTER TABLE bookings ADD COLUMN document_ref VARCHAR(200) NULL', 'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;
SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bookings' AND COLUMN_NAME='document_name');
SET @s := IF(@c=0, 'ALTER TABLE bookings ADD COLUMN document_name VARCHAR(200) NULL', 'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;
CREATE TABLE IF NOT EXISTS document_updates (
 sequence_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 booking_id VARCHAR(36) NOT NULL,
 update_id VARCHAR(36) NOT NULL,
 payload MEDIUMTEXT NOT NULL,
 author_id VARCHAR(36) NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_document_update (booking_id, update_id),
 INDEX ix_document_updates (booking_id, sequence_id)
);
