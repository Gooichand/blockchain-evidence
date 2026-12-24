#!/usr/bin/env node
/**
 * Azure Blob smoke test - run this against the real storage account before the
 * app is switched over, and again after.
 *
 *   AZURE_STORAGE_CONNECTION_STRING=... node scripts/azure-blob-smoke.js
 *
 * It uploads a few bytes under <prefix>_smoke/, reads them back, compares the
 * SHA-256 and deletes the blob. It never touches the evidence/ prefix and never
 * writes to the database. Exit code 0 means upload, download and delete all work.
 *
 * No secret is printed: only the account name, the container and the blob name.
 */
const crypto = require('crypto');
const blobStorageService = require('../services/storage/blobStorageService');

async function main() {
  if (!blobStorageService.isConfigured()) {
    console.error(
      'Not configured. Set AZURE_STORAGE_CONNECTION_STRING, or AZURE_STORAGE_ACCOUNT_NAME with AZURE_STORAGE_ACCOUNT_KEY.',
    );
    process.exit(2);
  }

  const payload = Buffer.from(
    `EVID-DGC azure blob smoke test ${new Date().toISOString()}\n`,
    'utf8',
  );
  const expected = crypto.createHash('sha256').update(payload).digest('hex');

  // The container is created by step 1 and stays private. The smoke test only
  // checks that it is there - it never creates or reconfigures it.
  const { BlobServiceClient, StorageSharedKeyCredential } = require('@azure/storage-blob');
  const connectionString = String(process.env.AZURE_STORAGE_CONNECTION_STRING || '').trim();
  const serviceClient = connectionString
    ? BlobServiceClient.fromConnectionString(connectionString)
    : new BlobServiceClient(
        `https://${process.env.AZURE_STORAGE_ACCOUNT_NAME}.blob.core.windows.net`,
        new StorageSharedKeyCredential(
          process.env.AZURE_STORAGE_ACCOUNT_NAME,
          process.env.AZURE_STORAGE_ACCOUNT_KEY,
        ),
      );
  const containerClient = serviceClient.getContainerClient(blobStorageService.containerName);
  if (!(await containerClient.exists())) {
    console.error(`Container "${blobStorageService.containerName}" does not exist in this account.`);
    process.exit(3);
  }

  const smokePrefix = `${blobStorageService.prefix.replace(/\/$/, '')}_smoke/`;
  const blobName = `${smokePrefix}${expected}-smoke.txt`;

  console.log('account  :', blobStorageService.accountName || '(from connection string)');
  console.log('container:', blobStorageService.containerName);
  console.log('blob     :', blobName);

  const written = await blobStorageService.uploadFile(payload, 'smoke.txt', {
    blobName,
    caseId: 'smoke',
    mimeType: 'text/plain',
    uploadedBy: 'azure-blob-smoke',
  });
  console.log('uploaded :', written.size, 'bytes, alreadyPresent =', written.alreadyPresent);

  const readBack = await blobStorageService.getFile(blobName);
  const actual = crypto.createHash('sha256').update(readBack).digest('hex');
  if (actual !== expected) {
    console.error('HASH MISMATCH: expected', expected, 'got', actual);
    process.exit(1);
  }
  console.log('read back:', readBack.length, 'bytes, sha256 matches');

  // The app's adapter has no delete path on purpose: nothing in the evidence
  // flow removes a stored file. The smoke blob is cleaned up here, directly.
  await containerClient.getBlockBlobClient(blobName).deleteIfExists();
  console.log('deleted  : yes');
  console.log('OK');
}

main().catch((error) => {
  console.error('SMOKE TEST FAILED:', error.message);
  process.exit(1);
});
