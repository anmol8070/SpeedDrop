import { sessionStore as defaultStore } from '../services/sessionStore.js';

/**
 * Socket.IO handler registry.
 * Manages real-time connection notifications, sender approval/rejection,
 * and authorized WebRTC signaling (offer, answer, ICE candidates).
 *
 * @param {import('socket.io').Server} io
 * @param {ReturnType<typeof import('../services/sessionStore.js').createSessionStore>} store
 */
function isValidSdp(sdp) {
  return (
    Boolean(sdp) &&
    typeof sdp === 'object' &&
    (sdp.type === 'offer' || sdp.type === 'answer') &&
    typeof sdp.sdp === 'string' &&
    sdp.sdp.length > 0 &&
    sdp.sdp.length <= 65536
  );
}

function isValidCandidate(candidate) {
  return (
    Boolean(candidate) &&
    typeof candidate === 'object' &&
    typeof candidate.candidate === 'string' &&
    candidate.candidate.length <= 2048
  );
}

export function registerSocketHandlers(io, store = defaultStore) {
  const isDev = process.env.NODE_ENV !== 'production';

  io.on('connection', (socket) => {
    if (isDev) {
      console.log(`[socket] client connected   id=${socket.id}`);
    }

    socket.on('sender:join', ({ otp, senderToken } = {}) => {
      const session = store.findSessionForSender(otp, senderToken);
      if (!session) {
        socket.emit('session:error', { error: 'Session not found or unauthorized.' });
        return;
      }

      session.senderSocketId = socket.id;
      socket.join(`session:${session.id}`);
      socket.emit('session:status', { status: session.status });

      if (session.status === 'pending_approval') {
        socket.emit('session:receiver-requested', {
          status: session.status,
          requestedAt: new Date().toISOString(),
        });
      }
    });

    socket.on('receiver:join', ({ otp, receiverToken } = {}) => {
      const session = store.findSessionForReceiver(otp, receiverToken);
      if (!session) {
        socket.emit('session:error', { error: 'Session not found or unauthorized.' });
        return;
      }

      session.receiverSocketId = socket.id;
      socket.join(`session:${session.id}`);
      socket.emit('session:status', { status: session.status });
    });

    socket.on('sender:decision', ({ otp, senderToken, decision } = {}) => {
      if (decision === 'approve') {
        const session = store.approveReceiver(otp, senderToken);
        if (!session) {
          socket.emit('session:error', { error: 'No pending receiver to approve.' });
          return;
        }
        io.to(`session:${session.id}`).emit('session:status', {
          status: 'connected',
          message: 'Connection approved! Establishing WebRTC peer connection…',
        });
        return;
      }

      if (decision === 'reject') {
        const result = store.rejectReceiver(otp, senderToken);
        if (!result) {
          socket.emit('session:error', { error: 'No pending receiver to reject.' });
          return;
        }
        const { session, rejectedReceiverSocketId } = result;
        if (rejectedReceiverSocketId) {
          const receiverSocket = io.sockets.sockets.get(rejectedReceiverSocketId);
          if (receiverSocket) {
            receiverSocket.emit('session:status', {
              status: 'rejected',
              message: 'The sender declined your connection request.',
            });
            receiverSocket.leave(`session:${session.id}`);
          }
        }
        socket.emit('session:status', {
          status: 'waiting',
          message: 'Connection request declined. Waiting for a receiver.',
        });
      }
    });

    socket.on('session:cancel', ({ otp, senderToken } = {}) => {
      const cancelled = store.cancelSession(otp, senderToken);
      if (!cancelled) return;

      io.to(`session:${cancelled.sessionId}`).emit('session:cancelled', {
        message: 'The sender cancelled this session.',
      });
      socket.leave(`session:${cancelled.sessionId}`);
    });

    // ─── WebRTC Signaling (restricted to authorized, approved peers) ─────────
    socket.on('webrtc:offer', ({ otp, token, sdp } = {}) => {
      const auth = store.verifyAuthorizedPeer(otp, token, socket.id);
      if (!auth || auth.role !== 'sender' || !auth.peerSocketId || !isValidSdp(sdp) || sdp.type !== 'offer') {
        socket.emit('webrtc:error', { error: 'Unauthorized or invalid WebRTC offer.' });
        return;
      }
      io.to(auth.peerSocketId).emit('webrtc:offer', { sdp });
    });

    socket.on('webrtc:answer', ({ otp, token, sdp } = {}) => {
      const auth = store.verifyAuthorizedPeer(otp, token, socket.id);
      if (!auth || auth.role !== 'receiver' || !auth.peerSocketId || !isValidSdp(sdp) || sdp.type !== 'answer') {
        socket.emit('webrtc:error', { error: 'Unauthorized or invalid WebRTC answer.' });
        return;
      }
      io.to(auth.peerSocketId).emit('webrtc:answer', { sdp });
    });

    socket.on('webrtc:ice-candidate', ({ otp, token, candidate } = {}) => {
      const auth = store.verifyAuthorizedPeer(otp, token, socket.id);
      if (!auth || !auth.peerSocketId || !isValidCandidate(candidate)) {
        socket.emit('webrtc:error', { error: 'Unauthorized or invalid ICE candidate.' });
        return;
      }
      io.to(auth.peerSocketId).emit('webrtc:ice-candidate', { candidate });
    });

    socket.on('disconnect', (reason) => {
      if (isDev) {
        console.log(`[socket] client disconnected id=${socket.id}  reason=${reason}`);
      }
      const affected = store.handleSocketDisconnect(socket.id);
      if (!affected) return;

      const { role, session } = affected;
      if (role === 'receiver' && session.senderSocketId) {
        io.to(session.senderSocketId).emit('session:status', {
          status: 'waiting',
          message: 'Receiver disconnected. Waiting for a receiver.',
        });
      } else if (role === 'sender' && session.receiverSocketId) {
        io.to(session.receiverSocketId).emit('session:status', {
          status: 'sender_disconnected',
          message: 'The sender disconnected from the session.',
        });
      }
    });
  });
}
