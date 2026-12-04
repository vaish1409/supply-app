#!/usr/bin/env bash
# Deploy the latest code:  sudo bash /opt/rana/deploy/update.sh
set -euo pipefail
cd /opt/rana
/opt/rana/deploy/backup.sh                       # always back up first
sudo -u rana git pull --ff-only
sudo -u rana npm ci --omit=dev
systemctl restart rana
sleep 2
curl -fsS http://127.0.0.1:3000/healthz && echo " <- app is healthy"
