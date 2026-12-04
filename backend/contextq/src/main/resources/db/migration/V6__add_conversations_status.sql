-- V6__add_conversations_status.sql
-- Stored conversation state ACTIVE / DELETED (db-design §3.6, policy §6.1, api-spec §4.3).
-- Deleting a conversation only flips this column: messages and sources stay, so today's usage
-- (USER message quota_cost sum, policy §8.1) and the admin request log are unchanged.
-- No DB DEFAULT (db-design §4): existing rows are filled with ACTIVE, then the column is NOT NULL.
ALTER TABLE conversations ADD COLUMN status VARCHAR(30) NULL;
UPDATE conversations SET status = 'ACTIVE';
ALTER TABLE conversations ALTER COLUMN status SET NOT NULL;
