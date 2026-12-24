# Azure Blob storage for evidence files (step 2)

The app can keep evidence files on IPFS only, or on IPFS plus Azure Blob. One
environment variable decides which, and no code is forked.

## The switch

| `EVIDENCE_STORAGE_BACKEND` | Upload | Download / verify / nightly re-hash |
| --- | --- | --- |
| `ipfs` (default, also for an empty or unknown value) | Pinata pin only | IPFS gateway |
| `azure-blob` | Pinata pin **and** a Blob copy | Blob first, IPFS as fallback |

In both modes the SHA-256, the Pinata CID, the custody entry and the on-chain
anchor are identical. The switch moves bytes; it never touches the hash, the
anchor, the roles or the custody flow.

## Environment variable names

Only names are listed. Values live in Render's environment (or a local `.env`
that is git-ignored) and never in the repository.

- `EVIDENCE_STORAGE_BACKEND` - `ipfs` or `azure-blob`
- `AZURE_STORAGE_CONNECTION_STRING` - preferred; or
- `AZURE_STORAGE_ACCOUNT_NAME` + `AZURE_STORAGE_ACCOUNT_KEY`
- `AZURE_STORAGE_CONTAINER` - defaults to `evidence`
- `AZURE_STORAGE_BLOB_PREFIX` - defaults to `evidence/`

## Blob layout

```
evidence/case-<caseId>/<YYYY>/<MM>/<sha256>-<original file name>
```

The name is derived from the case, the file's SHA-256 and its name, so:

- the same file re-uploaded to the same case lands on the same name;
- different bytes can never overwrite an existing blob, because different bytes
  produce a different name;
- every write uses `If-None-Match: *`, so an existing blob is reported as
  `alreadyPresent` instead of being replaced.

The container stays private. Nothing is served to a browser from Azure directly;
the app streams the bytes through the existing download and preview routes, which
already watermark, log custody and re-hash the file before serving it.

## Database

`migrations/2026-12-24-azure-blob-storage.sql` adds:

- `evidence.blob_name` - the full blob name, next to the existing `ipfs_cid`
- `evidence.storage_backend` - `azure-blob` for rows written after the switch

Run it before flipping the switch. If it has not run, uploads still succeed: the
row is saved without the blob reference and the upload response carries a
`BLOB_COLUMN_MISSING` warning, and downloads keep using IPFS.

Existing evidence rows keep `blob_name` NULL and keep reading from IPFS. Nothing
is migrated or backfilled.

## Turning it off again

Set `EVIDENCE_STORAGE_BACKEND=ipfs` and restart. Downloads return to IPFS for
every row, including rows written while the switch was on (they still carry their
CID). The Blob copies stay where they are and cost only storage until deleted.

## Failure behaviour

| Situation | Result |
| --- | --- |
| Blob write fails during upload | Upload succeeds on IPFS; a `BLOB_FAILED` warning is returned; no `blob_name` is recorded |
| Blob read fails during download | The IPFS copy is served and the failure is logged |
| Blob read fails during verification | `blobVerified: false` and an `AzureBlob` error; the IPFS copy is still checked |
| Row has neither a blob name nor a CID | 404 on download, an error in the nightly scan (never a silent skip) |
| Azure credentials missing while the switch is on | Upload succeeds on IPFS with a `BLOB_FAILED` warning |

## Smoke test

`node scripts/azure-blob-smoke.js` with the Azure variables set in the
environment uploads a few bytes to `<prefix>_smoke/`, reads them back, compares
the SHA-256 and deletes the blob. It never touches the `evidence/` prefix and
never writes to the database.
