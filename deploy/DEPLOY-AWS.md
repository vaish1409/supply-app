# Deploying to AWS (Lightsail, Mumbai)

Your data lives in one SQLite file, so the right AWS home is **one always-on Lightsail server** with its own disk, not an auto-scaling service (those would lose data). It is fast for Indian buyers, cheap, and gets daily snapshots.

You will do four things: **create the server → point your domain → run one script → connect Razorpay and SMS.** About 30 minutes. Never paste AWS or Razorpay secret keys into a chat; they go only on the server.

## Start here: test for free first, then AWS, then buy the domain

| Stage | Cost | What it proves |
|---|---|---|
| **A. On your own computer** | free | The whole site, quotes, and the Razorpay test payment window with your test keys |
| **B. AWS test server, no domain** | uses your new-account AWS credits (Micro 1 GB is $7/month) | Real server, HTTPS, webhook, backups |
| **C. Buy the domain** | domain price only | Switch the same server to your own address |

### Stage A: try it on your own computer (free, about 15 minutes)
1. Install **Node.js 22 (LTS)** from nodejs.org (accept the defaults).
2. On the GitHub repo page choose **Code → Download ZIP** (or `git clone`), unzip it, and open a terminal in that folder.
3. Run `npm install`.
4. Copy `.env.example` to a new file named `.env`. In `.env` set `RAZORPAY_KEY_ID` (starts `rzp_test_`) and `RAZORPAY_KEY_SECRET` from Razorpay → Test Mode → Settings → API Keys. Leave the rest as it is.
5. Run `npm start`, then open `http://localhost:3000`. The admin console is at `http://localhost:3000/admin-dev/` (user `admin`, password from `.env`).
6. Place a test requirement. The OTP code is **printed in the terminal window**, not sent by SMS.
7. In the admin console open the requirement → send a quote → **Open tracking page** → approve with *Pay online* → in Razorpay's test window choose UPI and enter `success@razorpay`.
The webhook cannot reach your computer, so Stage A checks the in-browser confirmation only. Stage B checks the webhook.

## 1. Create the server (Stage B)
1. AWS Console → **Lightsail** → **Create instance**.
2. Region **Mumbai (ap-south-1)**. Platform **Linux/Unix**, blueprint **OS Only → Ubuntu 24.04 LTS**.
3. Plan: **Micro, 1 GB RAM, with a public IPv4 address ($7/month)**. Do **not** pick the cheaper IPv6-only plans: GitHub, Razorpay and many phones need IPv4. Name it `rana`. Create. (Price from AWS's Lightsail bundles page; new AWS accounts get free credits, see the cost note below.)
4. Instance → **Networking** tab:
   - **Create static IP** and attach it to the instance (so the address never changes).
   - **IPv4 Firewall**: keep SSH (22), add **HTTP (80)** and **HTTPS (443)**.
5. Instance → **Snapshots** tab → turn on **Automatic snapshots** (a full-disk daily safety net, in addition to our own backups).

## 2. Point your domain (or use a free address for now)
**No domain yet?** Use the static IP written with dashes plus `.sslip.io`. For IP `52.66.12.34` your address is `52-66-12-34.sslip.io`, and it already points at that IP. Use it as `DOMAIN=` in step 3. HTTPS certificates are normally issued for such names automatically. If the certificate fails, run `journalctl -u caddy -n 50` and send me the output; buying a domain is the fallback.

**With a domain:**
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

## Stage C: when you buy your domain
1. At the registrar, add an **A record** for the name you want pointing at the same static IP.
2. On the server run `sudo -i`, then `nano /etc/caddy/Caddyfile`. Change the address on the line ending in `{` (`52-66-12-34.sslip.io {`) to `shop.yourdomain.in {`, save, then `systemctl reload caddy`. HTTPS for the new name is issued automatically once the A record works.
3. Edit `/etc/rana.env`: change `PUBLIC_URL=https://shop.yourdomain.in`, then `systemctl restart rana`.
4. In Razorpay → Webhooks, change the webhook URL to `https://shop.yourdomain.in/api/razorpay/webhook`.
5. Old tracking links on the sslip.io address stop working, so only share links made after the switch.

## Cost notes
- AWS needs a card to sign up. AWS says new accounts get **$100 in credits (up to $200 with activities) for six months** on its Free plan, and that Lightsail is covered by the Free Tier. Confirm on the signup screen that Lightsail is included. An older AWS account does not get these credits and pays the plan price.
- Set a budget alert first: **Billing → Budgets → Create budget → Zero spend or a $5 monthly budget**.
- If you stop testing, delete the instance and the static IP in Lightsail so nothing keeps billing.

## Using Azure for Students instead of AWS
The setup script works on **any Ubuntu 24.04 server with a public IPv4 address**, so Azure (or any other provider) works the same way.

**What Azure for Students gives:** $100 of credit usable in the first 12 months, no credit card at sign-up, for full-time students aged 18+ verified through their college email. When the credit runs out the subscription is disabled instead of billing you.

**Watch out:** many student subscriptions can only create servers in certain regions and sizes, and the allowed list differs per student. Before creating the server, open **Policy → Authoring → Assignments → "Allowed resource deployment regions"** and use one of those regions. Sizes that student users report working are `Standard_B2ats_v2`, `Standard_B2ts_v2` and `Standard_B2als_v2` (the old `B1s` is blocked). If you get a `RequestDisallowedByAzure` error, try another allowed region. 1 GB of RAM is enough for this app.

1. Create the account at azure.microsoft.com/free/students (college email, no card).
2. **Virtual machines → Create**: image **Ubuntu Server 24.04 LTS**, an allowed region and size (above), availability "No infrastructure redundancy required", authentication by **SSH key** (download the key file and keep it safe).
3. **Networking:** keep the public IP, and allow inbound **SSH (22), HTTP (80) and HTTPS (443)**.
4. When the VM is created: VM → **Properties** → under *Public IP address\DNS name label* click the IP → enter a **DNS name label** (for example `ranacat`) → Save. Back on the VM **Overview** you will see the full DNS name (it looks like `ranacat.<region>.cloudapp.azure.com`). That free name is your `DOMAIN`.
5. Connect with SSH from your computer: `ssh -i yourkey.pem azureuser@<the VM's IP>`.
6. Run the same three commands as in step 3 above, with `DOMAIN=<that DNS name>`.
7. Continue from step 4 (settings, Razorpay, MSG91) exactly as for AWS.
When you later get a real domain, follow Stage C.

**GitHub Student Developer Pack** (education.github.com/pack) has also listed a free domain for a year (Namecheap `.me`, Name.com, `.TECH`), which could replace buying one. Offers change, so check the pack page.
