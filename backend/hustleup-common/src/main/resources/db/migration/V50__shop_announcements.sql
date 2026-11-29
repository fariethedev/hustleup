-- Short updates a shop owner posts to their storefront ("Back in stock Friday", "20% off
-- this weekend"). Shown at the top of the shop and sent to the owner's followers.
CREATE TABLE IF NOT EXISTS shop_announcements (
  id          VARCHAR(36)  NOT NULL PRIMARY KEY,
  shop_id     VARCHAR(36)  NOT NULL,
  owner_id    VARCHAR(36)  NOT NULL,
  message     VARCHAR(500) NOT NULL,
  created_at  DATETIME(6)  NOT NULL,
  KEY idx_shop_announcements_shop (shop_id, created_at)
);
