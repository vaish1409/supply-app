const express = require('express');
const cfg = require('../lib/config');
const r = express.Router();
const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const b = cfg.business;
const reviewed = b.reviewed;

const PAGES = {
  terms: ['Terms & conditions', `
<p>These terms govern orders placed on this website with <b>${esc(b.name)}</b> ("we", "us"), ${esc(b.address)}${b.gstin ? ', GSTIN ' + esc(b.gstin) : ''}.</p>
<h2>Requirements and quotes</h2><p>You submit a requirement with your headcount and delivery details, and verify your mobile number with a one-time password (OTP). Quantities are calculated from the headcount you enter and each item's per-person rule, subject to the minimum order quantity shown. We then send a quote that includes any delivery charge, discount and GST. Nothing is charged until you approve the quote, and a quote is valid only until the date shown on it. We may decline a requirement or withdraw a quote if an item is unavailable or a price was listed in error.</p>
<h2>Payment</h2><p>Payments are processed by Razorpay (UPI, cards, netbanking). We do not store your card details. Cash on delivery and advance-plus-balance options are available where your quote allows them.</p>
<h2>Delivery</h2><p>See our Shipping &amp; delivery policy. Risk in the goods passes to you on delivery.</p>
<h2>Cancellations and refunds</h2><p>See our Cancellation &amp; refunds policy.</p>
<h2>Liability</h2><p>To the extent permitted by law, our liability for any order is limited to the amount you paid for it.</p>
<h2>Governing law</h2><p>These terms are governed by the laws of India. Courts at [your city] have jurisdiction.</p>
<h2>Contact</h2><p>${esc(b.email)} · ${esc(b.phone)}</p>`],
  privacy: ['Privacy policy', `
<p>${esc(b.name)} respects your privacy. This page explains what we collect and why.</p>
<h2>What we collect</h2><p>Name, mobile number, organisation and GSTIN, delivery address, requirement and order history, and the OTPs we send you (stored only as a one-way hash, and expired automatically). Payment details are entered on Razorpay's secure window and never reach our servers.</p>
<h2>How we use it</h2><p>To verify your mobile number, process and deliver orders, issue invoices, provide support, and meet legal and tax obligations. We do not sell your data.</p>
<h2>Who we share it with</h2><p>Razorpay (payments), our SMS provider (to deliver OTPs), our cloud hosting provider (Amazon Web Services, Mumbai region), and delivery partners (name, phone and address only).</p>
<h2>Retention and your rights</h2><p>We keep order records as long as tax law requires. You may ask us to correct or delete your account data by writing to ${esc(b.email)}; we will act unless we must retain it by law.</p>
<h2>Cookies</h2><p>We do not use tracking cookies. Your browser's local storage remembers your requirement list and your tracking links on this device.</p>`],
  refunds: ['Cancellation & refunds', `
<h2>Cancelling an order</h2><p>You can cancel before dispatch by calling ${esc(b.phone)} or emailing ${esc(b.email)} with your order number. Once an order is dispatched it cannot be cancelled.</p>
<h2>Damaged, wrong or short deliveries</h2><p>Tell us within 48 hours of delivery with photos and your order number. We will replace the goods or refund the affected amount.</p>
<h2>How refunds are paid</h2><p>Approved refunds for online payments go back to the original payment method within 5-7 working days of approval. For cash-on-delivery orders we refund by bank transfer or UPI.</p>
<h2>Made-to-order or customised goods</h2><p>These cannot be cancelled once production has started.</p>`],
  shipping: ['Shipping & delivery', `
<h2>Where we deliver</h2><p>[List the cities, states or PIN codes you serve.]</p>
<h2>Timelines</h2><p>We confirm stock and a delivery date after you place the order. Typical delivery is [x-y] working days; the date you request at checkout is a preference we will try to meet.</p>
<h2>Charges</h2><p>[Free delivery above ₹x / delivery charges are shown before you pay.]</p>
<h2>On delivery</h2><p>Please check the goods in front of the delivery person. For cash-on-delivery orders, payment is due at the time of delivery. Your quote and tax details are available from your tracking link.</p>`],
  contact: ['Contact us', `
<p><b>${esc(b.name)}</b><br>${esc(b.address)}</p><p>Phone: ${esc(b.phone)}<br>Email: <a href="mailto:${esc(b.email)}">${esc(b.email)}</a>${b.gstin ? '<br>GSTIN: ' + esc(b.gstin) : ''}</p><p>Support hours: [Mon-Sat, 10:00-18:00 IST]</p>`],
};
r.get('/:slug', (req, res, next) => {
  const p = PAGES[req.params.slug]; if (!p) return next();
  res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${p[0]} - ${esc(b.name)}</title>
<link rel="stylesheet" href="/css/site.css">
<style>.doc{max-width:760px;margin:0 auto;padding:48px 20px 96px}.doc h1{font-size:44px;margin-bottom:20px}.doc h2{font-size:22px;margin:26px 0 8px}.doc p{margin-bottom:10px;color:#2a2f20}.draft{background:#F3DDB0;padding:10px 14px;border-radius:6px;margin-bottom:20px;font-size:14px}</style></head><body>
<div class="wrap" style="padding-top:24px"><a class="btn btn-secondary btn-sm" href="/">← Back to the catalogue</a></div>
<main class="doc">${reviewed ? '' : '<div class="draft"><b>Draft.</b> Fill in the [bracketed] parts and have a lawyer review this page. Set POLICIES_REVIEWED=true to hide this notice.</div>'}<h1>${p[0]}</h1>${p[1]}</main></body></html>`);
});
module.exports = r;
