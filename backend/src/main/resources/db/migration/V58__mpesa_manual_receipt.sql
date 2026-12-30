ALTER TABLE mpesa_transactions ADD COLUMN manual_receipt_by UUID REFERENCES users(id);
ALTER TABLE mpesa_transactions ADD COLUMN manual_receipt_at TIMESTAMPTZ;
