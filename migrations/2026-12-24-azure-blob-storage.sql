-- Step 2 of the EVID-DGC Azure move: record where the Azure copy of an evidence
-- file lives, next to the IPFS CID the row already stores.
--
-- Safe to run more than once. Run it BEFORE setting EVIDENCE_STORAGE_BACKEND to
-- azure-blob on the live app. Until it runs, uploads still succeed: the row is
-- saved without the blob reference and a BLOB_COLUMN_MISSING warning is returned,
-- and downloads keep reading from IPFS exactly as they do today.
--
-- Existing rows are untouched. No file is migrated or backfilled: only uploads
-- made after the switch have a blob_name.

ALTER TABLE evidence ADD COLUMN IF NOT EXISTS blob_name TEXT;
ALTER TABLE evidence ADD COLUMN IF NOT EXISTS storage_backend TEXT;

COMMENT ON COLUMN evidence.blob_name IS
  'Blob name inside the Azure container, e.g. evidence/case-12/2026/12/<sha256>-<file>. NULL means the row only exists on IPFS (every row created before the Azure switch).';
COMMENT ON COLUMN evidence.storage_backend IS
  'Storage backend holding this row''s copy: azure-blob, or NULL for IPFS-only rows.';

CREATE INDEX IF NOT EXISTS idx_evidence_blob_name
  ON evidence(blob_name)
  WHERE blob_name IS NOT NULL;

-- After the switch, check that new uploads are landing where you expect:
--   SELECT id, case_id, ipfs_cid, blob_name, storage_backend, timestamp
--   FROM evidence
--   WHERE blob_name IS NOT NULL
--   ORDER BY id DESC
--   LIMIT 10;
