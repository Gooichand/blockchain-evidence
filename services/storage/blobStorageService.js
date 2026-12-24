/**
 * Azure Blob Storage adapter for evidence files.
 *
 * Step 2 of the EVID-DGC Azure move: evidence bytes get a second, Azure-hosted
 * copy while Pinata pinning and the on-chain hash anchoring stay exactly as they
 * are. Nothing here touches hashes, custody or roles - it moves bytes.
 *
 * Contract:
 *   - uploadFile(buffer, fileName, metadata) writes ONE immutable blob and
 *     returns { blobName, container, size, etag, alreadyPresent }.
 *   - getFile(blobName) returns the stored bytes as a Buffer.
 *   - The blob name is derived from (case, SHA-256, file name), so the same
 *     bytes for the same case always land on the same name. The upload uses
 *     If-None-Match: *, so a name can never be overwritten by different bytes;
 *     a second identical upload is reported as alreadyPresent instead.
 *
 * Authentication, in order of preference (names only, never values in code):
 *   AZURE_STORAGE_CONNECTION_STRING
 *   AZURE_STORAGE_ACCOUNT_NAME + AZURE_STORAGE_ACCOUNT_KEY
 * Optional: AZURE_STORAGE_CONTAINER (default "evidence"),
 *           AZURE_STORAGE_BLOB_PREFIX (default "evidence/").
 *
 * The SDK is required lazily so the app still boots (and every test still runs)
 * when the switch is off and the package is absent.
 */
const crypto = require('crypto');

const DEFAULT_CONTAINER = 'evidence';
const DEFAULT_PREFIX = 'evidence/';
const MAX_FILE_NAME_LENGTH = 120;
const MAX_BLOB_NAME_LENGTH = 1024;

function sanitizeFileName(name) {
  const cleaned = String(name == null ? '' : name)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+/, '')
    .slice(-MAX_FILE_NAME_LENGTH);
  return cleaned || 'file';
}

function normalisePrefix(prefix) {
  const value = String(prefix == null ? '' : prefix)
    .trim()
    .replace(/^\/+/, '');
  if (!value) return DEFAULT_PREFIX;
  return value.endsWith('/') ? value : `${value}/`;
}

// Azure metadata values must be ASCII; anything else is replaced rather than
// rejected, so an upload with a Telugu file name still lands.
function metadataValue(value, max = 512) {
  return String(value == null ? '' : value)
    .replace(/[^\x20-\x7e]/g, '_')
    .slice(0, max);
}

function parseAccountNameFromConnectionString(connectionString) {
  const match = /(?:^|;)AccountName=([^;]+)/i.exec(String(connectionString || ''));
  return match ? match[1] : null;
}

class BlobStorageService {
  constructor(env = process.env) {
    this.env = env;
    this._serviceClient = null;
    this._serviceClientKey = null;
  }

  get containerName() {
    return String(this.env.AZURE_STORAGE_CONTAINER || '').trim() || DEFAULT_CONTAINER;
  }

  get prefix() {
    return normalisePrefix(this.env.AZURE_STORAGE_BLOB_PREFIX);
  }

  get connectionString() {
    return String(this.env.AZURE_STORAGE_CONNECTION_STRING || '').trim() || null;
  }

  get accountName() {
    return (
      String(this.env.AZURE_STORAGE_ACCOUNT_NAME || '').trim() ||
      parseAccountNameFromConnectionString(this.connectionString) ||
      null
    );
  }

  isConfigured() {
    if (this.connectionString) return true;
    return Boolean(String(this.env.AZURE_STORAGE_ACCOUNT_NAME || '').trim()) &&
      Boolean(String(this.env.AZURE_STORAGE_ACCOUNT_KEY || '').trim());
  }

  // Safe to log: no keys, no connection string, no SAS tokens.
  describe() {
    return {
      backend: 'azure-blob',
      configured: this.isConfigured(),
      container: this.containerName,
      account: this.accountName,
      prefix: this.prefix,
    };
  }

  /**
   * Deterministic, human-readable name: evidence/case-12/2026/12/<sha256>-<name>
   * The digest keeps a re-upload idempotent; the trailing file name keeps the
   * container browsable in the portal without opening a file to know what it is.
   */
  buildBlobName({ caseId, sha256, fileName, timestamp } = {}) {
    const when = timestamp ? new Date(timestamp) : new Date();
    const validDate = Number.isNaN(when.getTime()) ? new Date() : when;
    const year = String(validDate.getUTCFullYear());
    const month = String(validDate.getUTCMonth() + 1).padStart(2, '0');
    const casePart =
      caseId == null || caseId === ''
        ? 'case-unassigned'
        : `case-${String(caseId).replace(/[^0-9A-Za-z_-]/g, '') || 'unassigned'}`;
    const digest = /^[a-f0-9]{64}$/i.test(String(sha256 || ''))
      ? String(sha256).toLowerCase()
      : crypto.randomUUID().replace(/-/g, '');
    return `${this.prefix}${casePart}/${year}/${month}/${digest}-${sanitizeFileName(fileName)}`;
  }

  _serviceClientInstance() {
    if (!this.isConfigured()) {
      throw new Error(
        'Azure Blob storage is not configured. Set AZURE_STORAGE_CONNECTION_STRING, or AZURE_STORAGE_ACCOUNT_NAME with AZURE_STORAGE_ACCOUNT_KEY.',
      );
    }
    const cacheKey = `${this.connectionString ? 'cs' : 'key'}:${this.accountName || ''}:${this.containerName}`;
    if (this._serviceClient && this._serviceClientKey === cacheKey) return this._serviceClient;

    // Lazy require: the package is only needed when this adapter is used.
    const { BlobServiceClient, StorageSharedKeyCredential } = require('@azure/storage-blob');
    const retryOptions = { maxTries: 3, tryTimeoutInMs: 120000, maxRetryDelayInMs: 8000 };

    this._serviceClient = this.connectionString
      ? BlobServiceClient.fromConnectionString(this.connectionString, { retryOptions })
      : new BlobServiceClient(
          `https://${this.accountName}.blob.core.windows.net`,
          new StorageSharedKeyCredential(
            this.accountName,
            String(this.env.AZURE_STORAGE_ACCOUNT_KEY || '').trim(),
          ),
          { retryOptions },
        );
    this._serviceClientKey = cacheKey;
    return this._serviceClient;
  }

  _containerClient() {
    return this._serviceClientInstance().getContainerClient(this.containerName);
  }

  _blockBlobClient(blobName) {
    const name = String(blobName == null ? '' : blobName);
    if (!name) throw new Error('Blob name is required');
    if (name.length > MAX_BLOB_NAME_LENGTH) throw new Error('Blob name is too long');
    if (name.startsWith('/') || name.split('/').includes('..')) {
      throw new Error('Invalid blob name');
    }
    return this._containerClient().getBlockBlobClient(name);
  }

  /**
   * Write one evidence file. Write-once: an existing name with different bytes
   * is impossible by construction (the name contains the SHA-256), and an
   * existing identical name is reported rather than overwritten.
   */
  async uploadFile(fileBuffer, fileName, metadata = {}) {
    if (!Buffer.isBuffer(fileBuffer)) throw new Error('File must be a Buffer');
    if (fileBuffer.length === 0) throw new Error('Refusing to store an empty file');

    const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
    const blobName =
      metadata.blobName ||
      this.buildBlobName({
        caseId: metadata.caseId,
        sha256,
        fileName,
        timestamp: metadata.collectedAt || metadata.uploadedAt,
      });

    const blockBlob = this._blockBlobClient(blobName);
    const contentType = metadata.mimeType || 'application/octet-stream';

    try {
      const response = await blockBlob.uploadData(fileBuffer, {
        blobHTTPHeaders: {
          blobContentType: contentType,
          // The SDK wants raw bytes here, not the base64 string Azure puts on the wire.
          blobContentMD5: new Uint8Array(crypto.createHash('md5').update(fileBuffer).digest()),
        },
        metadata: {
          sha256,
          caseid: metadataValue(metadata.caseId),
          uploadedby: metadataValue(metadata.uploadedBy),
          originalname: metadataValue(fileName, 200),
          storagebackend: 'azure-blob',
        },
        conditions: { ifNoneMatch: '*' },
      });

      return {
        blobName,
        container: this.containerName,
        size: fileBuffer.length,
        sha256,
        etag: response && response.etag ? String(response.etag) : null,
        lastModified: response && response.lastModified ? response.lastModified.toISOString() : null,
        alreadyPresent: false,
      };
    } catch (error) {
      const status = error && (error.statusCode || error.status);
      const code = error && error.details && error.details.errorCode;
      if (status === 409 || code === 'BlobAlreadyExists') {
        // Same name, therefore same bytes: the earlier copy already covers it.
        return {
          blobName,
          container: this.containerName,
          size: fileBuffer.length,
          sha256,
          etag: null,
          lastModified: null,
          alreadyPresent: true,
        };
      }
      throw new Error(`Azure Blob upload failed for ${blobName}: ${error.message}`);
    }
  }

  async getFile(blobName) {
    const blockBlob = this._blockBlobClient(blobName);
    try {
      return await blockBlob.downloadToBuffer();
    } catch (error) {
      const status = error && (error.statusCode || error.status);
      if (status === 404) {
        throw new Error(`Blob not found in ${this.containerName}: ${blobName}`);
      }
      throw new Error(`Azure Blob download failed for ${blobName}: ${error.message}`);
    }
  }

  async exists(blobName) {
    const blockBlob = this._blockBlobClient(blobName);
    try {
      return await blockBlob.exists();
    } catch (error) {
      throw new Error(`Azure Blob existence check failed for ${blobName}: ${error.message}`);
    }
  }
}

const blobStorageService = new BlobStorageService();
module.exports = blobStorageService;
module.exports.BlobStorageService = BlobStorageService;
module.exports.sanitizeFileName = sanitizeFileName;
