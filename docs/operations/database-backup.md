# Production database backup

The workflow `.github/workflows/database-backup.yml` creates an online, consistent
MySQL dump every day at 02:23 Asia/Ho_Chi_Minh (19:23 UTC). It compresses the dump,
encrypts it with GnuPG AES-256, verifies decryption locally, uploads it to a private
Backblaze B2 bucket, and checks the uploaded object size. It can also be started with
`workflow_dispatch`.

## Configuration

Create a private B2 bucket and a bucket-scoped application key with permission to
upload and read objects. Configure these GitHub Actions repository secrets:

| Secret | Value |
| --- | --- |
| `BACKUP_DB_HOST` | Botkeep database TLS host |
| `BACKUP_DB_PORT` | Botkeep database port |
| `BACKUP_DB_NAME` | Application database name |
| `BACKUP_DB_USER` | Database backup user |
| `BACKUP_DB_PASSWORD` | Database backup user password |
| `BACKUP_DB_CA_BASE64` | Base64-encoded Botkeep CA certificate file |
| `BACKUP_ENCRYPTION_PASSPHRASE` | Unique recovery passphrase, saved offline |
| `B2_KEY_ID` | Bucket-scoped application key ID |
| `B2_APPLICATION_KEY` | Bucket-scoped application key secret |

Configure repository variables `B2_BACKUP_BUCKET`, `B2_S3_ENDPOINT`, and
`B2_REGION`. The endpoint has the form `https://s3.<region>.backblazeb2.com`.
Do not put production credentials or recovery passphrases in the repository.

## Recovery check

Download one `database/ceh-db-*.sql.gz.gpg` object from B2. Decrypt it with the
offline recovery passphrase, check the gzip archive, and restore into a **new test
database**. Compare the table count and a few important records with production.
Never run a recovery test against production. Only an actual restored and checked
copy is a verified recovery point.

The workflow reports a failed run if configuration, dumping, compression,
encryption, upload, or remote size verification fails. Review the GitHub Actions
history daily; a missing scheduled run is also a backup failure. B2 storage usage
should be reviewed before the database grows enough to approach the free quota.

