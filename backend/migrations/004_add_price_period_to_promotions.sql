-- Periodo de cobro de tarifas: session|class|week|month|quarter|year
ALTER TABLE promotions ADD COLUMN IF NOT EXISTS price_period VARCHAR;
