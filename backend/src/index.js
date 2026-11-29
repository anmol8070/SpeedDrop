import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp, parseAllowedOrigins } from './app.js';
import { registerSocketHandlers } from './socket/index.js';
import { sessionStore } from './services/sessionStore.js';

const PORT = process.env.PORT || 5000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const allowedOrigins = parseAllowedOrigins(CLIENT_ORIGIN);

const app = createApp({ clientOrigin: allowedOrigins, store: sessionStore });
const httpServer = http.createServer(app);

// ─── Socket.IO ────────────────────────────────────────────────────────────────
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
    credentials: false,
  },
});

app.set('io', io);
registerSocketHandlers(io, sessionStore);
sessionStore.startCleanup((expiredSessions) => {
  for (const s of expiredSessions) {
    io.to(`session:${s.id}`).emit('session:expired', {
      message: 'This sharing session has expired.',
    });
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────
httpServer.listen(PORT, () => {
  console.log(`🚀 SpeedDrop backend running on http://localhost:${PORT}`);
  console.log(`   Accepting connections from ${CLIENT_ORIGIN}`);
});
