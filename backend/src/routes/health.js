import { Router } from 'express';

const router = Router();

/**
 * GET /api/health
 * Basic health-check endpoint – returns server status and timestamp.
 */
router.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'speeddrop-backend',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
  });
});

export default router;

