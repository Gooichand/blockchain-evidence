/**
 * Step 2 of the Azure move: the Blob adapter, the backend switch, and the
 * upload path's behaviour when the blob columns have not been migrated yet.
 *
 * The Azure SDK and the IPFS service are mocked, so these tests never touch the
 * network and never need credentials.
 */
const crypto = require('crypto');

// ---- Azure SDK mock (in-memory container) --------------------------------
const mockBlobs = new Map();
const mockUploadCalls = [];
let mockUploadError = null;

jest.mock('@azure/storage-blob', () => {
  class StorageSharedKeyCredential {
    constructor(accountName, accountKey) {
      this.accountName = accountName;
      this.accountKey = accountKey;
    }
  }

  class BlobServiceClient {
    constructor(url) {
      this.url = url;
    }

    static fromConnectionString(connectionString) {
      return new BlobServiceClient(`connection-string:${connectionString.length}`);
    }

    getContainerClient(containerName) {
      return {
        containerName,
        getBlockBlobClient: (name) => ({
          name,
          async uploadData(buffer, options) {
            mockUploadCalls.push({ name, options });
            if (mockUploadError) throw mockUploadError;
            if (mockBlobs.has(name)) {
              const exists = new Error('The specified blob already exists.');
              exists.statusCode = 409;
              exists.details = { errorCode: 'BlobAlreadyExists' };
              throw exists;
            }
            mockBlobs.set(name, Buffer.from(buffer));
            return { etag: 'W/"etag-1"', lastModified: new Date('2026-12-24T00:00:00.000Z') };
          },
          async downloadToBuffer() {
            if (!mockBlobs.has(name)) {
              const missing = new Error('The specified blob does not exist.');
              missing.statusCode = 404;
              throw missing;
            }
            return mockBlobs.get(name);
          },
          async exists() {
            return mockBlobs.has(name);
          },
        }),
      };
    }
  }

  return { BlobServiceClient, StorageSharedKeyCredential };
});

// ---- IPFS mock -----------------------------------------------------------
jest.mock('../services/storage/ipfsStorageService', () => ({
  getFile: jest.fn(),
  uploadFile: jest.fn(),
  isConfigured: jest.fn(() => true),
  getGatewayUrl: jest.fn((cid) => `https://gateway.example/ipfs/${cid}`),
}));

const ipfsStorageService = require('../services/storage/ipfsStorageService');
const blobStorageService = require('../services/storage/blobStorageService');
const evidenceStorage = require('../services/storage/evidenceStorage');

const MANAGED_ENV = [
  'EVIDENCE_STORAGE_BACKEND',
  'AZURE_STORAGE_CONNECTION_STRING',
  'AZURE_STORAGE_ACCOUNT_NAME',
  'AZURE_STORAGE_ACCOUNT_KEY',
  'AZURE_STORAGE_CONTAINER',
  'AZURE_STORAGE_BLOB_PREFIX',
];

function setEnv(vars) {
  for (const [key, value] of Object.entries(vars)) process.env[key] = value;
}

function enableBlobStorage(extra = {}) {
  setEnv({
    EVIDENCE_STORAGE_BACKEND: 'azure-blob',
    AZURE_STORAGE_CONNECTION_STRING: 'UseDevelopmentStorage=true',
    ...extra,
  });
}

beforeEach(() => {
  MANAGED_ENV.forEach((key) => delete process.env[key]);
  mockBlobs.clear();
  mockUploadCalls.length = 0;
  mockUploadError = null;
  jest.clearAllMocks();
});

afterAll(() => {
  MANAGED_ENV.forEach((key) => delete process.env[key]);
});

describe('backend switch', () => {
  test('defaults to IPFS when the variable is unset', () => {
    expect(evidenceStorage.activeBackend()).toBe('ipfs');
    expect(evidenceStorage.blobEnabled()).toBe(false);
  });

  test('selects azure-blob for the documented value and its aliases', () => {
    for (const value of ['azure-blob', 'Azure_Blob', 'blob', 'azure']) {
      expect(evidenceStorage.normaliseBackend(value)).toBe('azure-blob');
    }
    expect(evidenceStorage.normaliseBackend('ipfs')).toBe('ipfs');
    expect(evidenceStorage.normaliseBackend('pinata')).toBe('ipfs');
  });

  test('an unknown value keeps the previous behaviour instead of guessing', () => {
    expect(evidenceStorage.normaliseBackend('s3')).toBe('ipfs');
    expect(evidenceStorage.normaliseBackend('')).toBe('ipfs');
    expect(evidenceStorage.normaliseBackend(undefined)).toBe('ipfs');
  });

  test('refuses to write to Blob while the switch is off', async () => {
    await expect(
      evidenceStorage.storeToBlob(Buffer.from('evidence'), 'a.txt', { caseId: 1 }),
    ).rejects.toThrow(/not the active evidence backend/);
    expect(mockUploadCalls).toHaveLength(0);
  });
});

describe('blob adapter', () => {
  test('names the blob from case, hash and file name', () => {
    const name = blobStorageService.buildBlobName({
      caseId: 7,
      sha256: 'a'.repeat(64),
      fileName: 'FIR scan.pdf',
      timestamp: '2026-12-24T05:00:00.000Z',
    });
    expect(name).toBe(`evidence/case-7/2026/12/${'a'.repeat(64)}-FIR_scan.pdf`);
  });

  test('keeps unsafe characters out of the blob name', () => {
    const name = blobStorageService.buildBlobName({
      caseId: 12,
      sha256: 'b'.repeat(64),
      fileName: '../../etc/pa ss wd?.pdf',
      timestamp: '2026-12-24T05:00:00.000Z',
    });
    expect(name.startsWith('evidence/case-12/2026/12/')).toBe(true);
    expect(name).not.toContain('..');
    expect(name).not.toContain(' ');
    expect(name.endsWith('.pdf')).toBe(true);
  });

  test('uploads with write-once conditions and the integrity headers', async () => {
    enableBlobStorage();
    const payload = Buffer.from('forensic payload');
    const sha256 = crypto.createHash('sha256').update(payload).digest('hex');

    const result = await blobStorageService.uploadFile(payload, 'note.txt', {
      caseId: 3,
      mimeType: 'text/plain',
      uploadedBy: 'user-1',
      collectedAt: '2026-12-24T05:00:00.000Z',
    });

    expect(result.blobName).toBe(`evidence/case-3/2026/12/${sha256}-note.txt`);
    expect(result.alreadyPresent).toBe(false);
    expect(result.sha256).toBe(sha256);
    expect(mockBlobs.get(result.blobName).equals(payload)).toBe(true);

    const call = mockUploadCalls[0];
    expect(call.options.conditions).toEqual({ ifNoneMatch: '*' });
    expect(call.options.blobHTTPHeaders.blobContentType).toBe('text/plain');
    expect(Buffer.from(call.options.blobHTTPHeaders.blobContentMD5)).toEqual(
      crypto.createHash('md5').update(payload).digest(),
    );
    expect(call.options.metadata.sha256).toBe(sha256);
    expect(call.options.metadata.caseid).toBe('3');
  });

  test('a repeat upload of the same bytes is reported, never overwritten', async () => {
    enableBlobStorage();
    const payload = Buffer.from('same bytes');
    const first = await blobStorageService.uploadFile(payload, 'a.bin', { caseId: 1 });
    const second = await blobStorageService.uploadFile(payload, 'a.bin', { caseId: 1 });

    expect(second.blobName).toBe(first.blobName);
    expect(second.alreadyPresent).toBe(true);
    expect(mockBlobs.size).toBe(1);
    expect(mockBlobs.get(first.blobName).equals(payload)).toBe(true);
  });

  test('refuses an empty file', async () => {
    enableBlobStorage();
    await expect(blobStorageService.uploadFile(Buffer.alloc(0), 'empty.txt', {})).rejects.toThrow(
      /empty file/,
    );
  });

  test('a storage error is surfaced with the blob name', async () => {
    enableBlobStorage();
    mockUploadError = new Error('authorization failure');
    await expect(
      blobStorageService.uploadFile(Buffer.from('x'), 'x.txt', { caseId: 2 }),
    ).rejects.toThrow(/Azure Blob upload failed for evidence\/case-2\//);
  });

  test('rejects a blob name that tries to escape the container path', async () => {
    enableBlobStorage();
    await expect(blobStorageService.getFile('../../secrets.txt')).rejects.toThrow(
      /Invalid blob name/,
    );
  });

  test('reports a missing blob as not found', async () => {
    enableBlobStorage();
    await expect(blobStorageService.getFile('evidence/case-1/2026/12/missing.txt')).rejects.toThrow(
      /Blob not found in evidence/,
    );
  });

  test('describe() exposes names and booleans, never the key', () => {
    setEnv({
      AZURE_STORAGE_ACCOUNT_NAME: 'eviddgcevidence01',
      AZURE_STORAGE_ACCOUNT_KEY: 'super-secret-key-value',
    });
    const described = evidenceStorage.describe();
    expect(described.blob.account).toBe('eviddgcevidence01');
    expect(described.blob.container).toBe('evidence');
    expect(described.blob.configured).toBe(true);
    expect(JSON.stringify(described)).not.toContain('super-secret-key-value');
  });

  test('an unconfigured adapter says so instead of throwing at import time', async () => {
    enableBlobStorage();
    delete process.env.AZURE_STORAGE_CONNECTION_STRING;
    expect(blobStorageService.isConfigured()).toBe(false);
    await expect(
      blobStorageService.uploadFile(Buffer.from('x'), 'x.txt', { caseId: 1 }),
    ).rejects.toThrow(/not configured/);
  });
});

describe('reading evidence bytes', () => {
  const payload = Buffer.from('stored evidence');

  test('reads the blob copy when the switch is on', async () => {
    enableBlobStorage();
    const { blobName } = await blobStorageService.uploadFile(payload, 'e.bin', { caseId: 9 });

    const result = await evidenceStorage.readEvidenceFile({
      blob_name: blobName,
      ipfs_cid: 'bafyfromipfs',
    });

    expect(result.source).toBe('azure-blob');
    expect(result.buffer.equals(payload)).toBe(true);
    expect(ipfsStorageService.getFile).not.toHaveBeenCalled();
  });

  test('falls back to IPFS when the blob copy is gone', async () => {
    enableBlobStorage();
    ipfsStorageService.getFile.mockResolvedValue(payload);

    const result = await evidenceStorage.readEvidenceFile({
      blob_name: 'evidence/case-9/2026/12/deleted.bin',
      ipfs_cid: 'bafyfromipfs',
    });

    expect(result.source).toBe('ipfs');
    expect(ipfsStorageService.getFile).toHaveBeenCalledWith('bafyfromipfs');
  });

  test('ignores a blob name while the switch is off', async () => {
    ipfsStorageService.getFile.mockResolvedValue(payload);

    const result = await evidenceStorage.readEvidenceFile({
      blob_name: 'evidence/case-9/2026/12/anything.bin',
      ipfs_cid: 'bafyfromipfs',
    });

    expect(result.source).toBe('ipfs');
    expect(mockUploadCalls).toHaveLength(0);
  });

  test('throws a clear error when there is no copy at all', async () => {
    enableBlobStorage();
    await expect(evidenceStorage.readEvidenceFile({ id: 1 })).rejects.toThrow(
      /No readable stored copy/,
    );
  });

  test('hasStoredCopy answers for the active backend', () => {
    expect(evidenceStorage.hasStoredCopy({ ipfs_cid: 'bafy' })).toBe(true);
    expect(evidenceStorage.hasStoredCopy({ ipfs_hash: 'Qmlegacy' })).toBe(true);
    expect(evidenceStorage.hasStoredCopy({ blob_name: 'evidence/x' })).toBe(false);
    process.env.EVIDENCE_STORAGE_BACKEND = 'azure-blob';
    expect(evidenceStorage.hasStoredCopy({ blob_name: 'evidence/x' })).toBe(true);
    expect(evidenceStorage.hasStoredCopy({})).toBe(false);
  });
});

// ---- upload path: blob reference, and the un-migrated column case ---------
describe('integrated upload path', () => {
  const mockInserts = [];
  let mockInsertErrors = [];

  const mockSupabase = {
    from(table) {
      const builder = {
        _table: table,
        select() {
          return builder;
        },
        eq() {
          return builder;
        },
        single() {
          return Promise.resolve({ data: null, error: null });
        },
        insert(row) {
          if (table === 'evidence') {
            mockInserts.push(row);
            const error = mockInsertErrors.shift() || null;
            return {
              select() {
                return {
                  single: async () =>
                    error ? { data: null, error } : { data: { id: 101, ...row }, error: null },
                };
              },
              then: (resolve) => Promise.resolve({ data: null, error }).then(resolve),
            };
          }
          return {
            then: (resolve) => Promise.resolve({ data: null, error: null }).then(resolve),
          };
        },
      };
      return builder;
    },
  };

  jest.mock('../config', () => ({ supabase: mockSupabase }));
  jest.mock('../services/blockchain/blockchainService', () => ({
    storeEvidence: jest.fn(async () => ({ txHash: '0xtx', blockNumber: 12, gasUsed: 21000 })),
    verifyHash: jest.fn(),
    getExplorerUrl: jest.fn(() => 'https://explorer.example/tx'),
  }));
  jest.mock('../services/metadataExtractor', () => ({
    extractMetadata: jest.fn(async () => ({ extracted: {}, flags: [] })),
  }));

  const integratedEvidenceService = require('../services/integratedEvidenceService');

  const metadata = {
    caseId: 55,
    type: 'document',
    title: 'FIR copy',
    description: '',
    location: '',
    collectionDate: '2026-12-24T05:00:00.000Z',
    mimeType: 'application/pdf',
  };

  beforeEach(() => {
    mockInserts.length = 0;
    mockInsertErrors = [];
    ipfsStorageService.uploadFile.mockResolvedValue({
      cid: 'bafypinned',
      size: 10,
      timestamp: '2026-12-24T05:00:00.000Z',
    });
  });

  test('records the blob name next to the CID and keeps the pin', async () => {
    enableBlobStorage();

    const results = await integratedEvidenceService.uploadEvidence(
      Buffer.from('%PDF-1.4 evidence'),
      'fir.pdf',
      metadata,
      'user-7',
    );

    expect(ipfsStorageService.uploadFile).toHaveBeenCalled();
    expect(results.ipfs.cid).toBe('bafypinned');
    expect(results.blob.blobName).toMatch(/^evidence\/case-55\/\d{4}\/\d{2}\/[a-f0-9]{64}-fir\.pdf$/);
    expect(results.blockchain.txHash).toBe('0xtx');

    const row = mockInserts[0];
    expect(row.blob_name).toBe(results.blob.blobName);
    expect(row.storage_backend).toBe('azure-blob');
    expect(row.ipfs_cid).toBe('bafypinned');
    expect(row.hash).toBe(results.hash);
    expect(results.errors).toHaveLength(0);
  });

  test('saves the row without the blob reference when the column is missing', async () => {
    enableBlobStorage();
    mockInsertErrors = [
      {
        code: 'PGRST204',
        message: "Could not find the 'blob_name' column of 'evidence' in the schema cache",
      },
    ];

    const results = await integratedEvidenceService.uploadEvidence(
      Buffer.from('%PDF-1.4 evidence'),
      'fir.pdf',
      metadata,
      'user-7',
    );

    expect(mockInserts).toHaveLength(2);
    expect(mockInserts[0].blob_name).toBeTruthy();
    expect(mockInserts[1].blob_name).toBeUndefined();
    expect(mockInserts[1].storage_backend).toBeUndefined();
    expect(mockInserts[1].ipfs_cid).toBe('bafypinned');
    expect(results.database.id).toBe(101);
    expect(results.errors.map((e) => e.code)).toContain('BLOB_COLUMN_MISSING');
  });

  test('an IPFS-only upload is unchanged when the switch is off', async () => {
    const results = await integratedEvidenceService.uploadEvidence(
      Buffer.from('%PDF-1.4 evidence'),
      'fir.pdf',
      metadata,
      'user-7',
    );

    expect(results.blob).toBeNull();
    expect(mockInserts).toHaveLength(1);
    expect(mockInserts[0].blob_name).toBeUndefined();
    expect(mockUploadCalls).toHaveLength(0);
  });

  test('a blob failure keeps the upload and reports a warning', async () => {
    enableBlobStorage();
    mockUploadError = new Error('container unreachable');

    const results = await integratedEvidenceService.uploadEvidence(
      Buffer.from('%PDF-1.4 evidence'),
      'fir.pdf',
      metadata,
      'user-7',
    );

    expect(results.blob).toBeNull();
    expect(results.ipfs.cid).toBe('bafypinned');
    expect(results.database.id).toBe(101);
    expect(mockInserts[0].blob_name).toBeUndefined();
    expect(results.errors.map((e) => e.code)).toContain('BLOB_FAILED');
  });
});
