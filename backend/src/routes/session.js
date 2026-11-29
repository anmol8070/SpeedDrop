import { Router } from 'express';
import { sessionStore, ValidationError } from '../services/sessionStore.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { createIceConfig } from '../services/iceConfig.js';

function findParticipant(store, otp, token) {
  if (typeof otp !== 'string' || typeof token !== 'string' || !otp.trim() || !token.trim()) {
    return null;
  }
  const senderSession = store.findSessionForSender(otp.trim(), token);
  if (senderSession) return senderSession;
  return store.findSessionForReceiver(otp.trim(), token);
}

export function createSessionRouter(
  store = sessionStore,
  {
    createLimiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 20,
      message: 'Too many sessions created. Please wait a minute before trying again.',
    }),
    joinLimiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 10,
      message: 'Too many OTP verification attempts. Please wait a minute and try again.',
    }),
    iceLimiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 30,
      message: 'Too many ICE credential requests. Please wait a minute and try again.',
    }),
    getIceConfig = (now) => createIceConfig(process.env, now),
  } = {}
) {
  const router = Router();

  /**
   * POST /api/session/create
   * Creates a temporary 30-minute sharing session with a 5-minute 6-digit OTP
   * and associates validated file metadata (no file contents stored).
   */
  router.post('/create', createLimiter, (req, res, next) => {
    try {
      if (!req.body || typeof req.body !== 'object') {
        throw new ValidationError('Request body must be a JSON object.');
      }

      const session = store.createSession(req.body.files);
      return res.status(201).json({
        success: true,
        session,
      });
    } catch (err) {
      if (err instanceof ValidationError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          error: err.message,
        });
      }
      return next(err);
    }
  });

  /**
   * POST /api/session/join
   * Validates the 6-digit OTP. A code accepts one receiver, or a second one.
   * and notifies the sender in real time via Socket.IO.
   */
  router.post('/join', joinLimiter, (req, res, next) => {
    try {
      if (!req.body || typeof req.body !== 'object') {
        throw new ValidationError('Request body must be a JSON object.');
      }

      const result = store.joinSession(req.body.otp);
      const io = req.app.get('io');
      if (io) {
        io.to(`session:${result.sessionId}`).emit('session:receiver-requested', {
          status: result.publicSession.status,
          slot: result.slot || 1,
          requestedAt: new Date().toISOString(),
        });
      }

      return res.status(200).json({
        success: true,
        session: result.publicSession,
      });
    } catch (err) {
      if (err instanceof ValidationError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          error: err.message,
        });
      }
      return next(err);
    }
  });

  /**
   * POST /api/session/ice
   * Gives an authenticated participant STUN servers and, when coturn is
   * configured, a short-lived TURN username and password. The long-term
   * secret stays on the server.
   */
  router.post('/ice', iceLimiter, (req, res, next) => {
    try {
      if (!req.body || typeof req.body !== 'object') {
        throw new ValidationError('Request body must be a JSON object.');
      }

      const { otp, token } = req.body;
      if (typeof otp !== 'string' || typeof token !== 'string' || !otp.trim() || !token.trim()) {
        throw new ValidationError('OTP and session token are required.');
      }

      const session = findParticipant(store, otp, token);
      if (!session) {
        throw new ValidationError(
          'Unauthorized ICE request.',
          401,
          'ICE_UNAUTHORIZED'
        );
      }

      return res.status(200).json({
        success: true,
        ice: getIceConfig(Date.now()),
      });
    } catch (err) {
      if (err instanceof ValidationError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          error: err.message,
        });
      }
      return next(err);
    }
  });

  return router;
}

export default createSessionRouter();
