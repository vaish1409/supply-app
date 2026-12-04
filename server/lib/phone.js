// Indian mobile numbers. Stored as 10 digits.
function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
const mask = (p) => '+91 ******' + p.slice(-4);
module.exports = { normalizePhone, mask };
