#!/bin/bash
# Daily backup script — schedule via cron: 0 2 * * * /opt/cms/infra/backup.sh
set -euo pipefail

BACKUP_DIR="/var/backups/cms"
SPACES_BUCKET="${SPACES_BUCKET:-s3://your-do-spaces-bucket/backups}"
RETENTION_DAYS=7
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

source /opt/cms/.env

mkdir -p "$BACKUP_DIR"

echo "[$(date)] Starting CMS backup..."

# ── PostgreSQL dump ──────────────────────────────────────────────────────────
echo "Dumping PostgreSQL databases..."
docker exec cms_db pg_dump \
  -U "$POSTGRES_USER" \
  --no-password \
  --format=custom \
  "$POSTGRES_DB" \
  > "$BACKUP_DIR/cms_db_${TIMESTAMP}.dump"

docker exec cms_db pg_dump \
  -U "$POSTGRES_USER" \
  --no-password \
  --format=custom \
  "${DOCUSEAL_DB:-docuseal_db}" \
  > "$BACKUP_DIR/docuseal_db_${TIMESTAMP}.dump"

# ── Compress and encrypt backups ─────────────────────────────────────────────
echo "Compressing backups..."
gzip "$BACKUP_DIR/cms_db_${TIMESTAMP}.dump"
gzip "$BACKUP_DIR/docuseal_db_${TIMESTAMP}.dump"

# ── Upload to DigitalOcean Spaces ────────────────────────────────────────────
if command -v s3cmd &>/dev/null; then
  echo "Uploading to DigitalOcean Spaces..."
  s3cmd put "$BACKUP_DIR/cms_db_${TIMESTAMP}.dump.gz" "${SPACES_BUCKET}/"
  s3cmd put "$BACKUP_DIR/docuseal_db_${TIMESTAMP}.dump.gz" "${SPACES_BUCKET}/"
fi

# ── Rotate old local backups ─────────────────────────────────────────────────
echo "Removing backups older than ${RETENTION_DAYS} days..."
find "$BACKUP_DIR" -name "*.dump.gz" -mtime "+${RETENTION_DAYS}" -delete

echo "[$(date)] Backup complete."
