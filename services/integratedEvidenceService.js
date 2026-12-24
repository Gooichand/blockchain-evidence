const blockchainService = require('./blockchain/blockchainService');
const ipfsStorageService = require('./storage/ipfsStorageService');
const evidenceStorage = require('./storage/evidenceStorage');
const { supabase } = require('../config');
const { extractMetadata } = require('./metadataExtractor');
const crypto = require('crypto');

// PostgREST answers PGRST204 / 42703 when an insert names a column the table
// does not have yet. Used only to retry an insert without the new blob columns.
function isMissingColumnError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const message = String(error.message || '');
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    /column .* does not exist|Could not find the '.*' column/i.test(message)
  );
}

class IntegratedEvidenceService {
  async uploadEvidence(fileBuffer, fileName, metadata, uploadedBy) {
    const results = {
      hash: null,
      ipfs: null,
      // Azure Blob copy, only populated when EVIDENCE_STORAGE_BACKEND=azure-blob
      blob: null,
      blockchain: null,
      database: null,
      errors: [],
    };

    try {
      results.hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

      // S1: automatic metadata/EXIF extraction (never throws; failures are logged)
      try {
        results.metadata = await extractMetadata(fileBuffer, metadata.mimeType, {
          forensic: metadata.forensic || {},
          uploadedAt: new Date().toISOString(),
        });
      } catch (metaErr) {
        console.error('metadata extraction failed:', metaErr.message);
        results.metadata = { extracted: {}, flags: [] };
      }

      // S2: merge file-type verification results recorded by the controller
      if (metadata.detectedType) {
        results.metadata.extracted.detected_type = metadata.detectedType.label;
        if (metadata.detectedType.mime !== metadata.mimeType) {
          results.metadata.extracted.claimed_type = metadata.mimeType;
        }
      }
      if (Array.isArray(metadata.verificationFlags) && metadata.verificationFlags.length) {
        results.metadata.flags = results.metadata.flags.concat(metadata.verificationFlags);
      }

      try {
        results.ipfs = await ipfsStorageService.uploadFile(fileBuffer, fileName, {
          ...metadata,
          uploadedBy,
        });
      } catch (ipfsError) {
        console.error('IPFS pinning failed:', ipfsError.message);
        results.errors.push({
          service: 'IPFS',
          error: 'File storage pinning failed. Please retry the upload.',
          code: 'IPFS_FAILED',
        });
      }

      // Step 2 of the Azure move: a second, Azure-hosted copy of the same bytes.
      // The Pinata pin above is untouched, so the CID, the hash and the anchor
      // are identical in both modes. A blob failure is a warning, never a lost
      // upload: the IPFS copy (or the row itself) still exists.
      if (evidenceStorage.blobEnabled()) {
        try {
          results.blob = await evidenceStorage.storeToBlob(fileBuffer, fileName, {
            caseId: metadata.caseId,
            mimeType: metadata.mimeType,
            uploadedBy,
            collectedAt: metadata.collectionDate,
          });
        } catch (blobError) {
          console.error('Azure Blob copy failed:', blobError.message);
          results.errors.push({
            service: 'AzureBlob',
            code: 'BLOB_FAILED',
            error:
              'The file is pinned to IPFS but was not copied to Azure Blob storage. Downloads will fall back to IPFS.',
          });
        }
      }

      const blockchainMetadata = {
        fileName,
        fileSize: fileBuffer.length,
        mimeType: metadata.mimeType,
        caseId: metadata.caseId,
        ipfsCid: results.ipfs?.cid || null,
        uploadedBy,
      };

      try {
        results.blockchain = await blockchainService.storeEvidence(
          results.hash,
          blockchainMetadata,
        );
      } catch (blockchainError) {
        // C1 fix: never hand raw ethers output (contract, wallet, calldata) to
        // the browser. Log the detail server-side, return a clean reason.
        console.error('Blockchain anchoring failed:', blockchainError.message);
        results.errors.push({
          service: 'Blockchain',
          error:
            'Blockchain anchoring is currently unavailable. The upload is stored but is not anchored; retry completion is not guaranteed.',
          code: 'ANCHOR_UNAVAILABLE',
        });
      }

      try {
        const record = {
          case_id: metadata.caseId,
          title: metadata.title || fileName,
          name: metadata.title || fileName,
          forensic_metadata: metadata.forensic || {},
          extracted_metadata: (results.metadata && results.metadata.extracted) || {},
          metadata_flags: (results.metadata && results.metadata.flags) || [],
          file_name: fileName,
          type: metadata.type,
          // title, type, file_data, file_name and file_size are all NOT NULL in
          // the evidence schema; the insert previously omitted four of them, so
          // every upload died on a constraint violation.
          //
          // file_data is consumed as a locator, not as raw bytes: the UI does
          // `<img src="${evidence.file_data}">`, `<iframe src=...>` and
          // `link.href = evidence.file_data`. So it points at the IPFS gateway
          // rather than duplicating the payload into Postgres, which is also
          // what the architecture intends. If the pin failed we fall back to an
          // inline data URI so the row stays valid and viewable in that case.
          // The Azure copy, when the switch is on, is a second storage location
          // and does not change this locator.
          file_data: results.ipfs?.cid
            ? ipfsStorageService.getGatewayUrl(results.ipfs.cid)
            : `data:${metadata.mimeType || 'application/octet-stream'};base64,${fileBuffer.toString('base64')}`,
          file_type: metadata.mimeType,
          file_size: fileBuffer.length,
          hash: results.hash,
          ipfs_cid: results.ipfs?.cid || null,
          blockchain_tx_hash: results.blockchain?.txHash || null,
          blockchain_block_number: results.blockchain?.blockNumber || null,
          gas_used: results.blockchain?.gasUsed || null,
          submitted_by: uploadedBy,
          description: metadata.description,
          location: metadata.location,
          collection_date: metadata.collectionDate,
          blockchain_verified: !!results.blockchain,
          blockchain_timestamp: results.blockchain ? new Date().toISOString() : null,
          // C1 fix: honest anchoring status instead of a silent "pending" forever
          blockchain_status: results.blockchain ? 'confirmed' : 'failed',
          blockchain_error_message: results.blockchain
            ? null
            : 'Anchoring unavailable: service wallet not authorized or not funded',
          timestamp: new Date().toISOString(),
        };

        // The blob reference is written only when the Azure copy really exists,
        // so a row can never claim a copy that was never made.
        if (results.blob) {
          record.blob_name = results.blob.blobName;
          record.storage_backend = evidenceStorage.BACKENDS.AZURE_BLOB;
        }

        let { data: evidence, error: dbError } =
          (await supabase.from('evidence').insert(record).select().single()) || {};

        // The blob columns arrive with migrations/2026-12-24-azure-blob-storage.sql.
        // Until that has run on the live database, save the row without the blob
        // reference instead of failing an upload whose file is already stored.
        if (dbError && record.blob_name && isMissingColumnError(dbError)) {
          console.warn(
            'evidence.blob_name column is missing - run migrations/2026-12-24-azure-blob-storage.sql. Saving the row without the Azure Blob reference.',
          );
          results.errors.push({
            service: 'Database',
            code: 'BLOB_COLUMN_MISSING',
            error:
              'Evidence saved, but the Azure Blob reference was not recorded because the blob_name column does not exist yet. Run migrations/2026-12-24-azure-blob-storage.sql; downloads use IPFS until then.',
          });
          const withoutBlob = { ...record };
          delete withoutBlob.blob_name;
          delete withoutBlob.storage_backend;
          ({ data: evidence, error: dbError } =
            (await supabase.from('evidence').insert(withoutBlob).select().single()) || {});
        }

        if (dbError) throw dbError;
        results.database = evidence;
      } catch (dbError) {
        results.errors.push({ service: 'Database', error: dbError.message });
        throw dbError;
      }

      // Record the anchoring outcome for auditability
      try {
        await supabase.from('blockchain_transactions').insert({
          evidence_id: results.database.id,
          case_id: metadata.caseId,
          tx_hash: results.blockchain?.txHash || null,
          block_number: results.blockchain?.blockNumber || null,
          gas_used: results.blockchain?.gasUsed || null,
          status: results.blockchain ? 'confirmed' : 'failed',
          error_message: results.blockchain ? null : 'ANCHOR_UNAVAILABLE',
          operation_type: 'storeEvidence',
          submitted_by: uploadedBy,
          submitted_at: new Date().toISOString(),
        });
      } catch (txLogErr) {
        console.error('blockchain_transactions log failed:', txLogErr.message);
      }

      // Record a retry request. A queue write is not proof of eventual anchoring.
      if (!results.blockchain) {
        try {
          const queueResult = await supabase.from('blockchain_retry_queue').insert({
            operation: 'storeEvidence',
            target_id: null,
            payload: {
              evidence_id: results.database.id,
              hash: results.hash,
              metadata: blockchainMetadata,
            },
            retry_count: 0,
            next_retry_at: new Date().toISOString(),
            status: 'pending',
          });
          if (!queueResult || queueResult.error) throw new Error('Retry queue write failed');
        } catch (retryErr) {
          console.error('blockchain_retry_queue insert failed:', retryErr.message);
          results.errors.push({
            service: 'Blockchain',
            error:
              'The upload is stored, but anchoring retry could not be queued. Contact an administrator before relying on anchoring recovery.',
            code: 'RETRY_QUEUE_FAILED',
          });
        }
      }

      await supabase.from('activity_logs').insert({
        user_id: uploadedBy,
        action: 'evidence_uploaded',
        details: JSON.stringify({
          evidence_id: results.database.id,
          file_name: fileName,
          ipfs_cid: results.ipfs?.cid || null,
          blob_name: results.blob?.blobName || null,
          tx_hash: results.blockchain?.txHash || null,
          errors: results.errors,
        }),
        timestamp: new Date().toISOString(),
      });

      return results;
    } catch (error) {
      throw new Error(`Evidence upload failed: ${error.message}`);
    }
  }

  async verifyEvidence(evidenceId) {
    try {
      const { data: evidence, error } =
        (await supabase.from('evidence').select('*').eq('id', evidenceId).single()) || {};

      if (error || !evidence) {
        throw new Error('Evidence not found');
      }

      const verification = {
        evidenceId,
        databaseHash: evidence.hash,
        blockchainVerified: false,
        ipfsVerified: false,
        // Which stored copy answered, and whether it re-hashed to the intake hash.
        // ipfsVerified keeps its old meaning (the IPFS copy matched) so existing
        // UI and custody-log readers see no change when the switch is off.
        blobVerified: null,
        storageSource: null,
        errors: [],
      };

      if (evidence.hash) {
        try {
          const blockchainResult = await blockchainService.verifyHash(evidence.hash);
          verification.blockchainVerified = blockchainResult.exists;
        } catch (error) {
          verification.errors.push({ service: 'Blockchain', error: error.message });
        }
      }

      // Step 2: verify every stored copy that exists, not just one. With the
      // Azure switch on, a row normally has both a blob name and a CID, and both
      // must re-hash to the intake hash. A missing blob (deleted, soft-deleted,
      // wrong container) is reported, and the IPFS copy still has to pass.
      const blobCopy = evidenceStorage.blobEnabled() && evidence.blob_name ? evidence.blob_name : null;
      const ipfsCopy = evidence.ipfs_cid || evidence.ipfs_hash || null;

      if (blobCopy) {
        try {
          const blobFile = await evidenceStorage.readFromBlob(blobCopy);
          const blobHash = crypto.createHash('sha256').update(blobFile).digest('hex');
          verification.blobVerified = blobHash === evidence.hash;
          verification.blobHash = blobHash;
          verification.storageSource = evidenceStorage.BACKENDS.AZURE_BLOB;
        } catch (error) {
          verification.blobVerified = false;
          verification.errors.push({ service: 'AzureBlob', error: error.message });
        }
      }

      if (ipfsCopy) {
        try {
          const ipfsFile = await evidenceStorage.readFromIpfs(ipfsCopy);
          const recalculatedHash = crypto.createHash('sha256').update(ipfsFile).digest('hex');
          verification.ipfsVerified = recalculatedHash === evidence.hash;
          verification.ipfsHash = recalculatedHash;
          if (!verification.storageSource) verification.storageSource = evidenceStorage.BACKENDS.IPFS;
        } catch (error) {
          verification.errors.push({ service: 'IPFS', error: error.message });
        }
      }

      // The copy the download path would actually serve decides validity: the
      // blob when it exists, IPFS otherwise.
      const storageVerified = blobCopy ? verification.blobVerified === true : verification.ipfsVerified;
      verification.storageVerified = storageVerified;
      verification.overallValid = verification.blockchainVerified && (storageVerified || (!blobCopy && !ipfsCopy));

      return verification;
    } catch (error) {
      throw new Error(`Evidence verification failed: ${error.message}`);
    }
  }

  async getEvidenceProof(evidenceId) {
    try {
      const { data: evidence, error } =
        (await supabase.from('evidence').select('*').eq('id', evidenceId).single()) || {};

      if (error || !evidence) {
        throw new Error('Evidence not found');
      }

      const proof = {
        evidence_id: evidence.id,
        file_name: evidence.name,
        hash: evidence.hash,
        ipfs_cid: evidence.ipfs_cid,
        blockchain_tx_hash: evidence.blockchain_tx_hash,
        blockchain_block_number: evidence.blockchain_block_number,
        timestamp: evidence.timestamp,
        submitted_by: evidence.submitted_by,
        verification_urls: {},
      };

      if (evidence.blockchain_tx_hash) {
        proof.verification_urls.blockchain = blockchainService.getExplorerUrl(
          evidence.blockchain_tx_hash,
        );
      }

      if (evidence.ipfs_cid) {
        proof.verification_urls.ipfs = ipfsStorageService.getGatewayUrl(evidence.ipfs_cid);
      }

      return proof;
    } catch (error) {
      throw new Error(`Failed to get evidence proof: ${error.message}`);
    }
  }

  async getSystemStatus() {
    const status = {
      blockchain: {
        enabled: false,
        initialized: false,
        network: null,
        balance: null,
        blockNumber: null,
      },
      ipfs: {
        enabled: false,
        configured: false,
      },
      timestamp: new Date().toISOString(),
    };

    try {
      await blockchainService.initialize();
      status.blockchain.enabled = true;
      status.blockchain.initialized = blockchainService.isInitialized();
      const networkInfo = blockchainService.getNetworkInfo();
      status.blockchain.network = {
        name: networkInfo.name,
        chainId: Number(networkInfo.chainId),
        contractAddress: networkInfo.contractAddress,
        walletAddress: networkInfo.walletAddress,
      };
      status.blockchain.balance = await blockchainService.getBalance();
      status.blockchain.blockNumber = await blockchainService.getBlockNumber();
    } catch (error) {
      status.blockchain.error = error.message;
    }

    status.ipfs.enabled = true;
    status.ipfs.configured = ipfsStorageService.isConfigured();

    // Names and booleans only - never the connection string or the account key.
    status.storage = evidenceStorage.describe();

    return status;
  }
}

module.exports = new IntegratedEvidenceService();
