-- Periodo de cobro también en tratamientos y actividades
ALTER TABLE massage_types ADD COLUMN IF NOT EXISTS price_period VARCHAR;
ALTER TABLE therapy_types ADD COLUMN IF NOT EXISTS price_period VARCHAR;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS price_period VARCHAR;
