// Tiny in-memory fixed-window rate limiter. Fine for a single server process (which this app is,
// because the database is one SQLite file). Keyed by client IP, so set `trust proxy` behind Caddy/Render.
const buckets = new Map();

function limit({ name, windowMs, max, message }) {
  return (req, res, next) => {
    if (process.env.NODE_ENV === 'test') return next(); // tests make many requests from one IP
    const key = `${name}:${req.ip}`;
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || b.reset <= now) { b = { count: 0, reset: now + windowMs }; buckets.set(key, b); }
    b.count += 1;
    if (b.count > max) {
      res.set('Retry-After', String(Math.ceil((b.reset - now) / 1000)));
      return res.status(429).json({ error: message || 'Too many attempts. Please wait a few minutes and try again.' });
    }
    next();
  };
}

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
}, 10 * 60 * 1000).unref();

module.exports = { limit };
