/**
 * Document text for evidence rows - the bridge between an upload and the
 * Document Intelligence reader.
 *
 * Design rules that matter:
 *   - Extraction NEVER blocks or fails an upload. It starts after the evidence
 *     row exists, runs in the background, and every failure is recorded on the
 *     evidence_document_text row instead of being thrown at the uploader.
 *   - The original file, its SHA-256 and its anchor are untouched. This module
 *     only reads bytes and writes text.
 *   - One row per evidence item, keyed by evidence_id, so a re-run replaces the
 *     previous attempt instead of piling up rows.
 *   - A missing table (migration not run yet) is logged and ignored: the app
 *     keeps working exactly as it did before.
 *
 * Status values: pending -> done | failed | skipped
 *   skipped = the file type is not something Document Intelligence reads, or
 *             the service is not configured.
 */
const { supabase } = require('../config');
const docIntelligence = require('./docIntelligence');

const TABLE = 'evidence_document_text';

function isEnabled(env = process.env) {
  return docIntelligence.isConfigured(env);
}

function truncate(value, max) {
  const text = String(value == null ? '' : value);
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

async function readRow(evidenceId) {
  const { data, error } = (await supabase
    .from(TABLE)
    .select('*')
    .eq('evidence_id', evidenceId)
    .maybeSingle()) || {};
  if (error) throw error;
  return data || null;
}

async function writeRow(row) {
  const payload = { ...row, updated_at: new Date().toISOString() };
  const { data, error } = (await supabase
    .from(TABLE)
    .upsert(payload, { onConflict: 'evidence_id' })
    .select()
    .maybeSingle()) || {};
  if (error) throw error;
  return data || null;
}

/**
 * Record a state for one evidence item. Never throws: a failed bookkeeping
 * write is logged and the caller carries on.
 */
async function setStatus(evidenceId, fields) {
  try {
    return await writeRow({ evidence_id: evidenceId, provider: 'azure-document-intelligence', ...fields });
  } catch (error) {
    console.error(`document text: could not record status for evidence #${evidenceId}:`, error.message);
    return null;
  }
}

/**
 * Run the reader over bytes and store the result. Returns a small result object
 * describing what happened; never throws.
 */
async function extractFromBuffer(evidenceId, buffer, mimeType, fileName, options = {}) {
  const id = Number(evidenceId);
  if (!Number.isFinite(id)) return { status: 'failed', error: 'Invalid evidence id' };

  if (!isEnabled(options.env)) {
    return { status: 'skipped', error: 'Document Intelligence is not configured' };
  }
  if (!docIntelligence.supportsMimeType(mimeType)) {
    await setStatus(id, {
      status: 'skipped',
      error: `File type ${mimeType || 'unknown'} is not read by Document Intelligence`,
      attempts: 0,
    });
    return { status: 'skipped', error: 'unsupported file type' };
  }

  const existing = await readRow(id).catch(() => null);
  const attempts = Number(existing && existing.attempts ? existing.attempts : 0) + 1;

  await setStatus(id, {
    status: 'pending',
    attempts,
    error: null,
    file_name: truncate(fileName || (existing && existing.file_name) || '', 255),
    mime_type: truncate(mimeType || '', 120),
  });

  const startedAt = Date.now();
  try {
    const result = await docIntelligence.analyzeBuffer(buffer, mimeType, options);
    const text = result.text || '';
    await setStatus(id, {
      status: 'done',
      text,
      char_count: text.length,
      page_count: result.pageCount || 0,
      model: result.model,
      api_version: result.apiVersion,
      error: null,
      extracted_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt,
    });
    return { status: 'done', pageCount: result.pageCount || 0, charCount: text.length };
  } catch (error) {
    const message = truncate(error && error.message ? error.message : error, 500);
    console.error(`document text: extraction failed for evidence #${id}:`, message);
    await setStatus(id, {
      status: 'failed',
      error: message,
      page_count: 0,
      char_count: 0,
      extracted_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt,
    });
    return { status: 'failed', error: message };
  }
}

/**
 * Start extraction without holding the request open. The upload response has
 * already been sent by the time this runs.
 */
function scheduleExtraction(evidenceId, buffer, mimeType, fileName, options = {}) {
  if (!isEnabled(options.env)) return false;
  if (!docIntelligence.supportsMimeType(mimeType)) return false;
  const bytes = Buffer.from(buffer || []);
  setImmediate(() => {
    extractFromBuffer(evidenceId, bytes, mimeType, fileName, options).catch((error) => {
      console.error(`document text: background extraction crashed for evidence #${evidenceId}:`, error.message);
    });
  });
  return true;
}

/** Read the stored text for one evidence item (null when there is none yet). */
async function getForEvidence(evidenceId) {
  const row = await readRow(evidenceId);
  if (!row) return null;
  return {
    evidence_id: row.evidence_id,
    status: row.status,
    text: row.text || '',
    char_count: row.char_count || 0,
    page_count: row.page_count || 0,
    model: row.model || null,
    provider: row.provider || null,
    attempts: row.attempts || 0,
    error: row.error || null,
    extracted_at: row.extracted_at || null,
    updated_at: row.updated_at || null,
  };
}

/**
 * Status for many evidence rows at once, for the case view. Returns a map keyed
 * by evidence id with no text, so a case with 50 items stays small.
 */
async function getStatusForEvidenceIds(ids = []) {
  const clean = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isFinite(id)))];
  if (clean.length === 0) return {};
  try {
    const { data, error } = (await supabase
      .from(TABLE)
      .select('evidence_id, status, char_count, page_count, model, error, extracted_at')
      .in('evidence_id', clean)) || {};
    if (error) throw error;
    const map = {};
    for (const row of data || []) {
      map[row.evidence_id] = {
        status: row.status,
        char_count: row.char_count || 0,
        page_count: row.page_count || 0,
        model: row.model || null,
        error: row.error || null,
        extracted_at: row.extracted_at || null,
      };
    }
    return map;
  } catch (error) {
    // Migration not run yet, or the table is unreadable: the case view simply
    // shows no document-text line.
    console.error('document text: status lookup failed:', error.message);
    return {};
  }
}

module.exports = {
  TABLE,
  extractFromBuffer,
  getForEvidence,
  getStatusForEvidenceIds,
  isEnabled,
  readRow,
  scheduleExtraction,
  setStatus,
};
