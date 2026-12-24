-- Document Intelligence: the text read out of an evidence file.
--
-- One row per evidence item. The original file, its SHA-256 and its anchor are
-- not touched: this table only records what the reader found inside the file.
-- Extraction runs after the upload has been accepted, so a failure here never
-- costs the upload - it is recorded as status='failed' with the reason.
--
-- status: pending | done | failed | skipped
--   skipped = file type the reader does not handle, or the service is switched off
-- page_count is the number Document Intelligence billed for, so the cost of a
-- document is visible in the same row as its text.

CREATE TABLE IF NOT EXISTS evidence_document_text (
  evidence_id bigint PRIMARY KEY,
  status text NOT NULL DEFAULT 'pending',
  text text,
  char_count integer NOT NULL DEFAULT 0,
  page_count integer NOT NULL DEFAULT 0,
  model text,
  api_version text,
  provider text DEFAULT 'azure-document-intelligence',
  file_name text,
  mime_type text,
  error text,
  attempts integer NOT NULL DEFAULT 0,
  duration_ms integer,
  extracted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Keep the state names closed so a typo in code shows up as an error, not as a
-- status the UI cannot render.
ALTER TABLE evidence_document_text DROP CONSTRAINT IF EXISTS evidence_document_text_status_check;
ALTER TABLE evidence_document_text
  ADD CONSTRAINT evidence_document_text_status_check
  CHECK (status IN ('pending', 'done', 'failed', 'skipped'));

CREATE INDEX IF NOT EXISTS idx_evidence_document_text_status ON evidence_document_text (status);

-- Full-text search over the extracted text. Generated, so it can never drift
-- from the text column, and the app's global search reads it directly.
ALTER TABLE evidence_document_text
  ADD COLUMN IF NOT EXISTS tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce(text, ''))) STORED;

CREATE INDEX IF NOT EXISTS idx_evidence_document_text_tsv ON evidence_document_text USING gin (tsv);

-- Tidy up with the evidence row. Added defensively: if the existing evidence
-- table's key type ever differs, the table still gets created and the index on
-- evidence_id keeps lookups fast.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'evidence_document_text_evidence_id_fkey'
  ) THEN
    BEGIN
      ALTER TABLE evidence_document_text
        ADD CONSTRAINT evidence_document_text_evidence_id_fkey
        FOREIGN KEY (evidence_id) REFERENCES evidence (id) ON DELETE CASCADE;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'evidence_document_text: foreign key not added (%), lookups still indexed', SQLERRM;
    END;
  END IF;
END $$;

-- Same posture as the rest of the schema: the API reaches this table with the
-- service role, nothing else reads it.
ALTER TABLE evidence_document_text ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE evidence_document_text IS
  'Text read out of an evidence file by Azure Document Intelligence (prebuilt-read). Written after upload; never blocks or fails an upload.';
COMMENT ON COLUMN evidence_document_text.page_count IS
  'Pages the reader processed and billed for, not pages guessed from the file.';
