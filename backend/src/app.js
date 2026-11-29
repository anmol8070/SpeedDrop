import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import healthRouter from './routes/health.js';
import { createSessionRouter } from './routes/session.js';
import { sessionStore } from './services/sessionStore.js';

export function parseAllowedOrigins(clientOrigin) {
  return Array.isArray(clientOrigin)
    ? clientOrigin
    : String(clientOrigin || '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
}

export function createApp({
  clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  store = sessionStore,
  enableLogging = true,
  getIceConfig,
} = {}) {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);

  const allowedOrigins = parseAllowedOrigins(clientOrigin);

  // ─── Middleware ─────────────────────────────────────────────────────────────
  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins,
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type'],
      credentials: false,
    })
  );
  if (enableLogging) {
    app.use(morgan(isProd ? 'combined' : 'dev'));
  }
  app.use(express.json({ limit: '256kb' }));

  // ─── Routes ─────────────────────────────────────────────────────────────────
  app.use('/api', healthRouter);
  app.use('/api/session', createSessionRouter(store, { getIceConfig }));

  // ─── Error handling ─────────────────────────────────────────────────────────
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      return res.status(400).json({
        success: false,
        error: 'Malformed JSON request body.',
      });
    }

    if (err?.type === 'entity.too.large') {
      return res.status(413).json({
        success: false,
        error: 'Request payload is too large.',
      });
    }

    console.error('[error]', err?.message || 'Unexpected error');
    return res.status(500).json({
      success: false,
      error: 'Internal server error.',
    });
  });

  return app;
}

