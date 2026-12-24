/**
 * The one place that decides where an evidence file is read from.
 *
 * Two backends, one switch:
 *   EVIDENCE_STORAGE_BACKEND=ipfs         (default) - today's behaviour exactly:
 *                                          Pinata pins, reads come from the IPFS gateway.
 *   EVIDENCE_STORAGE_BACKEND=azure-blob   - the file is ALSO written to the Azure
 *                                          Blob container on upload, and reads prefer
 *                                          that copy, falling back to IPFS if it is
 *                                          missing or unreadable.
 *
 * Uploads never lose the Pinata pin: the hash, the anchor and the CID are the
 * same in both modes, so switching back is a one-line env change with no data
 * migration. Existing evidence rows keep ipfs_cid and no blob_name, which means
 * they keep reading from IPFS - only new uploads use Blob.
 */
const ipfsStorageService = require('./ipfsStorageService');
const blobStorageService = require('./blobStorageService');

const BACKENDS = Object.freeze({
  IPFS: 'ipfs',
  AZURE_BLOB: 'azure-blob',
});

const AZURE_ALIASES = ['azure-blob', 'azure_blob', 'azureblob', 'blob', 'azure'];
const IPFS_ALIASES = ['ipfs', 'pinata'];

function normaliseBackend(raw) {
  const value = String(raw == null ? '' : raw)
    .trim()
    .toLowerCase();
  if (AZURE_ALIASES.includes(value)) return BACKENDS.AZURE_BLOB;
  if (IPFS_ALIASES.includes(value)) return BACKENDS.IPFS;
  // Unknown or empty value: keep the behaviour the app had before this existed.
  return BACKENDS.IPFS;
}

function activeBackend(env = process.env) {
  return normaliseBackend(env.EVIDENCE_STORAGE_BACKEND);
}

function blobEnabled(env = process.env) {
  return activeBackend(env) === BACKENDS.AZURE_BLOB;
}

/**
 * True when this evidence row has a copy the active backend can read.
 * Used by the download routes to answer 404 honestly instead of 500.
 */
function hasStoredCopy(evidence = {}, env = process.env) {
  if (blobEnabled(env) && evidence.blob_name) return true;
  return Boolean(evidence.ipfs_cid || evidence.ipfs_hash);
}

/**
 * Write the Azure copy. Only called when the switch is on; the caller keeps the
 * Pinata result either way. Throws on failure so the caller can record a warning.
 */
async function storeToBlob(fileBuffer, fileName, metadata = {}, env = process.env) {
  if (!blobEnabled(env)) {
    throw new Error('Azure Blob is not the active evidence backend (EVIDENCE_STORAGE_BACKEND)');
  }
  return blobStorageService.uploadFile(fileBuffer, fileName, metadata);
}

/**
 * Read the bytes of one evidence row.
 * Returns { buffer, source, blobName?, cid? }.
 *
 * Blob first when the switch is on and the row has a blob name; IPFS otherwise
 * (including when the blob copy has been deleted or is unreachable). The caller
 * re-hashes the bytes and compares with the recorded hash, so a fallback copy is
 * still proven, never trusted.
 */
async function readEvidenceFile(evidence = {}, env = process.env) {
  const notes = [];

  if (blobEnabled(env) && evidence.blob_name) {
    try {
      const buffer = await blobStorageService.getFile(evidence.blob_name);
      return { buffer, source: BACKENDS.AZURE_BLOB, blobName: evidence.blob_name };
    } catch (error) {
      notes.push(`azure-blob: ${error.message}`);
      console.error(
        `evidence storage: blob read failed for "${evidence.blob_name}", falling back to IPFS:`,
        error.message,
      );
    }
  }

  const cid = evidence.ipfs_cid || evidence.ipfs_hash;
  if (cid) {
    const buffer = await ipfsStorageService.getFile(cid);
    return { buffer, source: BACKENDS.IPFS, cid };
  }

  const detail = notes.length ? ` (${notes.join('; ')})` : '';
  throw new Error(`No readable stored copy for this evidence record${detail}`);
}

// Explicit, single-backend reads. Used by verification, which checks each copy
// on its own rather than accepting whichever answers first.
async function readFromBlob(blobName) {
  return blobStorageService.getFile(blobName);
}

async function readFromIpfs(cid) {
  return ipfsStorageService.getFile(cid);
}

async function readEvidenceBytes(evidence = {}, env = process.env) {
  const { buffer } = await readEvidenceFile(evidence, env);
  return buffer;
}

// Safe for a status endpoint: names and booleans only.
function describe(env = process.env) {
  const backend = activeBackend(env);
  return {
    backend,
    blobEnabled: backend === BACKENDS.AZURE_BLOB,
    ipfsConfigured: ipfsStorageService.isConfigured(),
    blob: blobStorageService.describe(),
  };
}

module.exports = {
  BACKENDS,
  activeBackend,
  blobEnabled,
  hasStoredCopy,
  storeToBlob,
  readEvidenceFile,
  readEvidenceBytes,
  readFromBlob,
  readFromIpfs,
  describe,
  // exposed for tests
  normaliseBackend,
};
