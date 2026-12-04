#!/usr/bin/env bash
# Daily backup of the database and uploaded photos. Keeps 14 days locally.
# Optional off-server copy: set BACKUP_S3_BUCKET in /etc/rana.env and install the AWS CLI with an IAM user limited to that bucket.
set -euo pipefail
[ -f /etc/rana.env ] && set -a && . /etc/rana.env && set +a
DATA="${STORAGE_DIR:-/var/lib/rana}" DIR=/var/backups/rana TS="$(date +%F-%H%M)"
mkdir -p "$DIR"
sqlite3 "$DATA/data.sqlite" ".backup '$DIR/data-$TS.sqlite'"   # safe while the app is running
gzip -f "$DIR/data-$TS.sqlite"
tar czf "$DIR/uploads-$TS.tgz" -C "$DATA" uploads
find "$DIR" -type f -mtime +14 -delete
if [ -n "${BACKUP_S3_BUCKET:-}" ] && command -v aws >/dev/null; then
  aws s3 cp "$DIR/data-$TS.sqlite.gz" "s3://$BACKUP_S3_BUCKET/rana/" --only-show-errors
  aws s3 cp "$DIR/uploads-$TS.tgz" "s3://$BACKUP_S3_BUCKET/rana/" --only-show-errors
fi
echo "Backup written: $DIR/data-$TS.sqlite.gz"
