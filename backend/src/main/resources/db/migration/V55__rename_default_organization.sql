-- Rename only the original default brand; preserve organization names customized by users.
UPDATE organizations
SET name = 'KEEN ERP', updated_at = now()
WHERE lower(trim(name)) IN ('keen fashions', 'keen fashion');
