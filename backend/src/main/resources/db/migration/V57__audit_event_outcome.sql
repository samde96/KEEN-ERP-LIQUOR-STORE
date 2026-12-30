ALTER TABLE audit_events ADD COLUMN outcome VARCHAR(16);
ALTER TABLE audit_events ADD CONSTRAINT ck_audit_event_outcome
  CHECK (outcome IS NULL OR outcome IN ('SUCCESS', 'FAILURE'));
