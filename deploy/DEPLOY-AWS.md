# Deploying to AWS (Lightsail, Mumbai)

Your data lives in one SQLite file, so the right AWS home is **one always-on Lightsail server** with its own disk, not an auto-scaling service (those would lose data). It is fast for Indian buyers, cheap, and gets daily snapshots.

You will do four things: **create the server → point your domain → run one script → connect Razorpay and SMS.** About 30 minutes. Never paste AWS or Razorpay secret keys into a chat; they go only on the server.

## 1. Create the server
1. AWS Console → **Lightsail** → **Create instance**.
2. Region **Mumbai (ap-south-1)**. Platform **Linux/Unix**, blueprint **OS Only → Ubuntu 24.04 LTS**.
3. Plan: the smallest with **at least 1 GB RAM** (2 GB gives headroom). Name it `rana`. Create.
4. Instance → **Networking** tab:
   - **Create static IP** and attach it to the instance (so the address never changes).
   - **IPv4 Firewall**: keep SSH (22), add **HTTP (80)** and **HTTPS (443)**.
5. Instance → **Snapshots** tab → turn on **Automatic snapshots** (a full-disk daily safety net, in addition to our own backups).

## 2. Point your domain
At your domain registrar (or Lightsail's DNS zone), create an **A record**: `shop` (or `@`) → the static IP. Wait until `https://yourdomain` resolves (a few minutes to an hour). HTTPS certificates are then issued and renewed automatically.

## 3. Install the app
Open the instance's **Connect using SSH** (browser terminal), then:

```bash
sudo -i
curl -fsSL https://raw.githubusercontent.com/vaish1409/supply-app/main/deploy/setup-server.sh -o setup-server.sh
DOMAIN=shop.yourdomain.in BRANCH=main bash setup-server.sh
```
(Use the branch that holds this code. If it is still `redesign`, use `BRANCH=redesign` and the same branch name in the URL.)

At the end it prints your **secret admin URL, username and password**. Save them in a password manager. The admin console exists only at that URL; the shop never links to it. Open it, log in, and change the password under **Settings**.

## 4. Configure (edit `/etc/rana.env`, then `systemctl restart rana`)
```bash
nano /etc/rana.env
```
| Setting | What to do |
|---|---|
| `BUSINESS_*` | Your phone, email, city, address, GSTIN. Appear in the footer, legal pages and invoices. |
| `RAZORPAY_*` | Test mode first (below). |
| `OTP_PROVIDER` | Starts as `console` with `ALLOW_CONSOLE_OTP=true`: a **private test run** where codes appear only in the server log (`journalctl -u rana -f`), so only you can place test orders. For real customers change it to `msg91`, fill the two MSG91 lines (below) and **delete the `ALLOW_CONSOLE_OTP` line**. Without that line the server refuses to start with `console`, so customers can never be locked out silently. |
| `DEFAULT_GST_PERCENT` | Pre-fills each quote; you can change it per quote. Ask your CA which rate applies to your goods. |
| `POLICIES_REVIEWED` | Set `true` after you have filled in and had `/policies/*` reviewed. |

### Razorpay, test mode (no real money)
1. Razorpay Dashboard → switch to **Test Mode** → **Settings → API Keys → Generate**. Put `RAZORPAY_KEY_ID` (`rzp_test_…`) and `RAZORPAY_KEY_SECRET` in `/etc/rana.env`.
2. **Settings → Webhooks → Add**: URL `https://yourdomain/api/razorpay/webhook`, a secret you invent (put the same value in `RAZORPAY_WEBHOOK_SECRET`), events **payment.captured** and **order.paid**.
3. Restart, then open **Admin → Settings**: Razorpay should show **TEST mode** and the webhook secret as **Set**.
4. Test: submit a requirement → quote it in the admin console → open the tracking link → approve → pay with Razorpay's test card/UPI. Then close the tab right after paying and confirm the order still becomes *Paid* (that is the webhook doing its job).

### Going live
Complete Razorpay's KYC and activate the account. Razorpay will review your website, so the Terms, Privacy, Refunds, Shipping and Contact pages (linked in the footer) must be filled in. Then replace the test keys with `rzp_live_…` keys, create the same webhook in **Live Mode**, restart, and make one small real payment to yourself. Refunds are done from the Razorpay dashboard.

### Real SMS OTP (MSG91)
India requires DLT registration for SMS. Register your business entity and an OTP template on a DLT portal (Jio, Airtel, Vi…), then create the MSG91 account, add the template, and put `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID` in the env file. The template must match the wording sent by the app (`server/lib/sms.js` uses MSG91's template variable for the code). This approval can take days, so start early. Meanwhile you can test everything (quotes, Razorpay test payments, webhooks) on the server with the private test setup above: read each OTP from `journalctl -u rana -f` while you place a test order from your own phone.

## Everyday operations
| Task | Command (run `sudo -i` first) |
|---|---|
| See logs | `journalctl -u rana -f` |
| Restart | `systemctl restart rana` |
| Deploy new code | `bash /opt/rana/deploy/update.sh` (backs up first) |
| Run a backup now | `bash /opt/rana/deploy/backup.sh` |
| Where backups are | `/var/backups/rana` (14 days) |
| Restore | `systemctl stop rana; gunzip -c /var/backups/rana/data-DATE.sqlite.gz > /var/lib/rana/data.sqlite; chown rana:rana /var/lib/rana/data.sqlite; systemctl start rana` |

Off-server backups (recommended): create an S3 bucket in Mumbai, an IAM user allowed only to write to it, install the AWS CLI (`apt install awscli`), run `aws configure` as root, and set `BACKUP_S3_BUCKET=your-bucket` in `/etc/rana.env`. The nightly job then also uploads there.

## Security summary
- Admin console only at the secret path; admin API needs a login token; login is rate-limited; optional IP allow-list.
- Every requirement and every account needs a verified mobile OTP; codes are stored hashed, expire in 5 minutes, allow 5 tries, and each proof is single-use.
- A requirement is private to its secret link; a phone number alone never opens one.
- Payments are confirmed by Razorpay's signed result and by the signed webhook; amounts are checked on the server.
- Server runs as an unprivileged user, firewall allows only 22/80/443, HTTPS is automatic.
