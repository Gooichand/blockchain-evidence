-- Cloud Custodian role (EVID-DGC).
-- The archive itself needs NO new tables: it is stored as court_orders rows
-- (ARCHIVE_SEAL / ARCHIVE_CHECK / ARCHIVE_PULL / ARCHIVE_RETENTION).
-- The only database change is letting users.role hold the new role value.
-- Run once on the live Supabase project BEFORE an admin assigns the role.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN (
  'public_viewer', 'investigator', 'forensic_analyst', 'legal_professional',
  'court_official', 'evidence_manager', 'auditor', 'cloud_custodian', 'admin'));
