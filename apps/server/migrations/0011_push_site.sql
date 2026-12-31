-- The address of the site where the device turned notifications on: the contact
-- that a push service gets for a message to it.
ALTER TABLE push_subscriptions ADD COLUMN site TEXT NOT NULL DEFAULT '';
