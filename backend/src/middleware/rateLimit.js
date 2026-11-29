/**
 * Lightweight in-memory sliding-window rate limiter middleware.
 * No external database required.
 */
export function createRateLimiter({
  windowMs = 60_000,
  maxRequests = 10,
  message = 'Too many requests. Please wait and try again.',
  code = 'RATE_LIMITED',
} = {}) {
  const hits = new Map(); // key -> number[] (timestamps)

  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const recent = timestamps.filter((t) => t > cutoff);
      if (recent.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, recent);
      }
    }
  }, Math.max(10_000, windowMs));

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  function middleware(req, res, next) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const key = req.ip || req.socket?.remoteAddress || 'unknown';

    const recent = (hits.get(key) || []).filter((t) => t > cutoff);
    if (recent.length >= maxRequests) {
      const oldest = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      res.set('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        code,
        error: message,
        retryAfterSeconds: retryAfterSec,
      });
    }

    recent.push(now);
    hits.set(key, recent);
    return next();
  }

  middleware.stopCleanup = () => clearInterval(cleanupTimer);
  return middleware;
}

