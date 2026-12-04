const jwt = require('jsonwebtoken');

/** Returns the logged-in customer from the Authorization header, or null. Never throws. */
function readCustomer(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return null;
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    return payload.role === 'customer' ? payload : null;
  } catch (e) {
    return null;
  }
}

function requireCustomer(req, res, next) {
  const c = readCustomer(req);
  if (!c) return res.status(401).json({ error: 'Please log in to continue.' });
  req.customer = c;
  next();
}

module.exports = { readCustomer, requireCustomer };
