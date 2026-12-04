const jwt = require('jsonwebtoken');

function requireAdmin(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Login required.' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (payload.role !== 'admin') throw new Error('not an admin token');
    req.admin = payload;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Session expired — please log in again.' });
  }
}

// Optional IP allow-list for the admin console and admin login (ADMIN_IP_ALLOWLIST). Answers 404 so it looks like nothing is there.
function adminIpGate(req, res, next) {
  const cfg = require('../lib/config');
  if (cfg.adminIps.length && !cfg.adminIps.includes(req.ip)) return res.status(404).end();
  next();
}

module.exports = { requireAdmin, adminIpGate };
