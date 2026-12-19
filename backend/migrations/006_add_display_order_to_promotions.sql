-- Orden de visualización de tarifas y promociones en la web
ALTER TABLE promotions ADD COLUMN IF NOT EXISTS display_order INTEGER DEFAULT 0;
