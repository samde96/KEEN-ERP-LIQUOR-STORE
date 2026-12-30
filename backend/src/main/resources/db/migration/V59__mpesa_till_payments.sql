CREATE TABLE mpesa_till_payments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id),
  branch_id UUID NOT NULL REFERENCES branches(id),
  shortcode VARCHAR(30) NOT NULL,
  receipt_number VARCHAR(40) NOT NULL UNIQUE,
  amount NUMERIC(19,2) NOT NULL CHECK (amount > 0),
  payer_mask VARCHAR(32) NOT NULL DEFAULT '',
  paid_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sale_id UUID UNIQUE REFERENCES sales(id),
  review_required BOOLEAN NOT NULL DEFAULT FALSE,
  claimed_at TIMESTAMPTZ,
  claimed_by UUID REFERENCES users(id)
);
CREATE INDEX ix_mpesa_till_unmatched ON mpesa_till_payments (organization_id, branch_id, received_at DESC) WHERE sale_id IS NULL;
CREATE INDEX ix_payments_mpesa_reference ON payments (organization_id, upper(trim(reference))) WHERE method = 'MPESA' AND reference IS NOT NULL;
