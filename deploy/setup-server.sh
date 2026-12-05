#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 Lightsail server.
# Run as root:   DOMAIN=shop.yourdomain.in BRANCH=main bash setup-server.sh
# Safe to re-run: it never overwrites /etc/rana.env.
set -euo pipefail
: "${DOMAIN:?Set DOMAIN, for example: DOMAIN=shop.yourdomain.in bash setup-server.sh}"
REPO_URL="${REPO_URL:-https://github.com/vaish1409/supply-app.git}"
BRANCH="${BRANCH:-main}"
APP=/opt/rana DATA=/var/lib/rana ENVFILE=/etc/rana.env

echo "==> Installing packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git sqlite3 ufw gnupg ca-certificates build-essential python3 debian-keyring debian-archive-keyring apt-transport-https openssl
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

echo "==> App user, code and data folders"
id rana >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin rana
if [ ! -d "$APP/.git" ]; then git clone --branch "$BRANCH" "$REPO_URL" "$APP"; else sudo -u rana git -C "$APP" fetch origin && sudo -u rana git -C "$APP" checkout "$BRANCH" && sudo -u rana git -C "$APP" pull --ff-only; fi  # as the app user: git refuses a repo owned by someone else
mkdir -p "$DATA/uploads" /var/backups/rana
chown -R rana:rana "$APP" "$DATA"
(cd "$APP" && sudo -u rana npm ci --omit=dev)

echo "==> Settings file $ENVFILE"
NEW_SECRETS=0
if [ ! -f "$ENVFILE" ]; then
  NEW_SECRETS=1
  ADMIN_PATH="ops-$(openssl rand -hex 6)"
  ADMIN_PASSWORD="$(openssl rand -base64 24 | tr -d '=+/' | cut -c1-20)"
  cat > "$ENVFILE" <<ENV
NODE_ENV=production
PORT=3000
PUBLIC_URL=https://$DOMAIN
STORAGE_DIR=$DATA
JWT_SECRET=$(openssl rand -hex 32)

# Admin console: only reachable at https://$DOMAIN/<ADMIN_PATH>/  (never linked from the shop)
ADMIN_PATH=$ADMIN_PATH
ADMIN_USERNAME=admin
ADMIN_PASSWORD=$ADMIN_PASSWORD
# Optional: only these IPs can reach the admin console and admin login (comma separated)
ADMIN_IP_ALLOWLIST=

# Mobile OTP. Real customers need msg91 (fill the two MSG91 lines, set OTP_PROVIDER=msg91, DELETE the ALLOW_CONSOLE_OTP line).
# Until SMS is approved, this private TEST setup prints codes in the server log (journalctl -u rana -f) so only you can place test orders.
OTP_PROVIDER=console
ALLOW_CONSOLE_OTP=true
MSG91_AUTH_KEY=
MSG91_TEMPLATE_ID=

# Razorpay: start with rzp_test_ keys, switch to rzp_live_ after Razorpay approves your account
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=

# Quote defaults (editable per quote in the admin console)
DEFAULT_GST_PERCENT=0
ADVANCE_PERCENT=50
QUOTE_VALID_DAYS=7

# Shown in the footer, legal pages and invoices
BUSINESS_NAME=Rana Catalogue
BUSINESS_PHONE=
BUSINESS_EMAIL=
BUSINESS_CITY=
BUSINESS_ADDRESS=
BUSINESS_GSTIN=
POLICIES_REVIEWED=false

# Optional emails to you about new requirements / payments
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
NOTIFY_EMAIL_TO=
ENV
  chown root:rana "$ENVFILE"; chmod 640 "$ENVFILE"
fi

echo "==> Services"
install -m 644 "$APP/deploy/rana.service" /etc/systemd/system/rana.service
install -m 644 "$APP/deploy/rana-backup.service" /etc/systemd/system/rana-backup.service
install -m 644 "$APP/deploy/rana-backup.timer" /etc/systemd/system/rana-backup.timer
chmod +x "$APP/deploy/backup.sh" "$APP/deploy/update.sh"
sed "s/{{DOMAIN}}/$DOMAIN/g" "$APP/deploy/Caddyfile" > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now rana rana-backup.timer
systemctl restart caddy

echo "==> Firewall"
ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw --force enable >/dev/null

sleep 3
if curl -fsS http://127.0.0.1:3000/healthz >/dev/null; then echo "App is running."; else echo "App did not start. Run: journalctl -u rana -n 50"; fi
echo
echo "Done. Shop:   https://$DOMAIN   (works once your DNS A record points to this server)"
if [ "$NEW_SECRETS" = 1 ]; then
  echo "Admin URL:      https://$DOMAIN/$ADMIN_PATH/"
  echo "Admin username: admin"
  echo "Admin password: $ADMIN_PASSWORD"
  echo "SAVE THESE NOW (also in $ENVFILE). Change the password in Admin > Settings after logging in."
fi
echo "Next: edit $ENVFILE (OTP, Razorpay, business details), then: systemctl restart rana"
