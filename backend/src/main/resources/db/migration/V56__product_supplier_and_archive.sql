ALTER TABLE products ADD COLUMN supplier_id UUID REFERENCES suppliers(id);
ALTER TABLE products ADD COLUMN archived BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX idx_products_supplier ON products (organization_id, supplier_id);
