/**
 * Document text endpoints.
 *
 *   GET  /api/evidence/:id/document-text           read the stored text
 *   POST /api/evidence/:id/document-text/extract   run (or re-run) extraction
 *
 * Both require a signed-in user who can access the evidence item's case. The
 * text is case material, so it follows the same access rules as the file.
 */
const { supabase } = require('../config');
const { getAuthUser } = require('../middleware/identity');
const { canAccessCase } = require('../middleware/caseAccess');
const documentText = require('../services/documentText');
const docIntelligence = require('../services/docIntelligence');
const evidenceStorage = require('../services/storage/evidenceStorage');

const MAX_TEXT_IN_RESPONSE = 200000;

const EXTRACT_ROLES = new Set(['investigator', 'evidence_manager', 'admin', 'super_admin']);

async function loadEvidence(id) {
  // Only columns the evidence table actually has: it stores file_name, not a
  // mime type, so the type is derived from the extension below.
  const { data, error } = (await supabase
    .from('evidence')
    .select('id, case_id, title, file_name, hash, ipfs_cid, ipfs_hash, blob_name')
    .eq('id', id)
    .maybeSingle()) || {};
  if (error) throw error;
  return data || null;
}

const EXTENSION_MIME = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  bmp: 'image/bmp',
  heic: 'image/heic',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  htm: 'text/html',
  html: 'text/html',
};

function mimeOf(evidence) {
  const name = String(evidence.file_name || evidence.title || '');
  const dot = name.lastIndexOf('.');
  if (dot === -1) return '';
  return EXTENSION_MIME[name.slice(dot + 1).toLowerCase()] || '';
}

const getDocumentText = async (req, res) => {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Valid evidence id is required' });
    }

    const evidence = await loadEvidence(id);
    if (!evidence) {
      return res.status(404).json({ success: false, error: 'Evidence not found' });
    }
    if (!(await canAccessCase(user, evidence.case_id))) {
      return res.status(403).json({ success: false, error: 'You do not have access to this case' });
    }

    const row = await documentText.getForEvidence(id);
    const text = row ? row.text : '';
    res.json({
      success: true,
      data: {
        evidence_id: id,
        configured: docIntelligence.isConfigured(),
        status: row ? row.status : 'not_extracted',
        page_count: row ? row.page_count : 0,
        char_count: row ? row.char_count : 0,
        model: row ? row.model : null,
        provider: row ? row.provider : null,
        error: row ? row.error : null,
        attempts: row ? row.attempts : 0,
        extracted_at: row ? row.extracted_at : null,
        truncated: text.length > MAX_TEXT_IN_RESPONSE,
        text: text.slice(0, MAX_TEXT_IN_RESPONSE),
      },
    });
  } catch (error) {
    console.error('Get document text error:', error);
    res.status(500).json({ success: false, error: 'Could not read the document text' });
  }
};

const extractDocumentText = async (req, res) => {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }
    if (!EXTRACT_ROLES.has(user.role)) {
      return res.status(403).json({
        success: false,
        error: 'Only investigators, evidence managers and administrators can read a document',
      });
    }
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Valid evidence id is required' });
    }
    if (!docIntelligence.isConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'Document Intelligence is not configured on this server',
      });
    }

    const evidence = await loadEvidence(id);
    if (!evidence) {
      return res.status(404).json({ success: false, error: 'Evidence not found' });
    }
    if (!(await canAccessCase(user, evidence.case_id))) {
      return res.status(403).json({ success: false, error: 'You do not have access to this case' });
    }

    // Already read once: answer from the stored result instead of paying Azure
    // for the same pages again.
    const existing = await documentText.getForEvidence(id);
    if (existing && existing.status === 'done') {
      return res.json({
        success: true,
        data: {
          evidence_id: id,
          status: 'done',
          page_count: existing.page_count || 0,
          char_count: existing.char_count || 0,
          error: null,
          cached: true,
        },
      });
    }

    const mimeType = mimeOf(evidence);
    if (!docIntelligence.supportsMimeType(mimeType)) {
      return res.status(400).json({
        success: false,
        error: `Document Intelligence cannot read ${mimeType || 'this file type'}`,
      });
    }

    // The stored copy is re-read, so the text always describes the bytes the
    // custody record covers - never a different file with the same name.
    let buffer;
    try {
      buffer = await evidenceStorage.readEvidenceBytes(evidence);
    } catch (readError) {
      return res.status(502).json({
        success: false,
        error: `Could not read the stored file: ${readError.message}`,
      });
    }

    const result = await documentText.extractFromBuffer(
      id,
      buffer,
      mimeType,
      evidence.file_name || evidence.title,
    );

    const status = result.status === 'done' ? 200 : 502;
    res.status(status).json({
      success: result.status === 'done',
      data: {
        evidence_id: id,
        status: result.status,
        page_count: result.pageCount || 0,
        char_count: result.charCount || 0,
        error: result.error || null,
      },
    });
  } catch (error) {
    console.error('Extract document text error:', error);
    res.status(500).json({ success: false, error: 'Could not read the document' });
  }
};

module.exports = {
  extractDocumentText,
  getDocumentText,
};
