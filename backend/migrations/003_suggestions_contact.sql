-- Contact fields for suggestion votes / proposals
ALTER TABLE suggestions ADD COLUMN IF NOT EXISTS contact_name VARCHAR;
ALTER TABLE suggestions ADD COLUMN IF NOT EXISTS contact VARCHAR;
