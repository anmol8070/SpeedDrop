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
    candidate.candidate.length > 0 &&
    candidate.candidate.length <= 2048
  );
}

const MAX_QUEUED_SIGNALS = 64;

function signalState(session) {
  if (!session.signalRelay) {
    session.signalRelay = {
      ready: { sender: false, receiver: false, receiver2: false },
      queue: { sender: [], receiver: [], receiver2: [] },
    };
  }
  return session.signalRelay;
}

function enqueueSignal(session, targetRole, event, payload) {
  const queue = signalState(session).queue[targetRole];
  queue.push({ event, payload });
  if (queue.length > MAX_QUEUED_SIGNALS) queue.shift();
}

function flushSignals(socket, session, role) {
  const state = signalState(session);
  state.ready[role] = true;
  const queued = state.queue[role].splice(0);
  for (const item of queued) {
    socket.emit(item.event, item.payload);
  }
}

function clearSignalReady(session, role) {
  if (!session?.signalRelay) return;
  session.signalRelay.ready[role] = false;
  session.signalRelay.queue[role] = [];
}

// Deliver now when the other browser has attached its signaling listeners.
// Otherwise hold the signal: host candidates are generated before the peer joins.
function signalKey(auth) {
  if (auth.role === 'sender') return 'sender';
  return auth.slot === 2 ? 'receiver2' : 'receiver';
}

function deliverSignal(io, session, key, socketId, event, payload) {
  const state = signalState(session);
  if (state.ready[key] && socketId) {
    io.to(socketId).emit(event, payload);
    return;
  }
  enqueueSignal(session, key, event, payload);
}

function relaySignal(io, auth, event, payload, slot) {
  if (auth.role === 'sender') {
    const targetSlot = slot === 2 ? 2 : 1;
    const socketId = targetSlot === 2 ? auth.session.receiver2SocketId : auth.session.receiverSocketId;
    const key = targetSlot === 2 ? 'receiver2' : 'receiver';
    deliverSignal(io, auth.session, key, socketId, event, { ...payload, slot: targetSlot });
    return;
  }
  const stamped = auth.slot === 2 ? 2 : 1;
  deliverSignal(io, auth.session, 'sender', auth.peerSocketId, event, { ...payload, slot: stamped });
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

      const isSecond = session.receiver2Token === receiverToken;
      if (isSecond) {
        session.receiver2SocketId = socket.id;
      } else {
        session.receiverSocketId = socket.id;
      }
      socket.join(`session:${session.id}`);
      const joinedStatus = isSecond
        ? (session.receiver2Status === 'approved' ? 'connected' : 'pending_approval')
        : session.status;
      socket.emit('session:status', { status: joinedStatus, slot: isSecond ? 2 : 1 });
    });

    socket.on('sender:decision', ({ otp, senderToken, decision, slot } = {}) => {
      const targetSlot = slot === 2 ? 2 : 1;
      if (decision === 'approve') {
        const session = store.approveReceiver(otp, senderToken, targetSlot);
        if (!session) {
          socket.emit('session:error', { error: 'No pending receiver to approve.' });
          return;
        }
        const peerId = targetSlot === 2 ? session.receiver2SocketId : session.receiverSocketId;
        const notice = {
          status: 'connected',
          slot: targetSlot,
          message: 'Connection approved! Establishing WebRTC peer connection…',
        };
        if (peerId) io.to(peerId).emit('session:status', notice);
        socket.emit('session:status', notice);
        return;
      }

      if (decision === 'reject') {
        const result = store.rejectReceiver(otp, senderToken, targetSlot);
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
              slot: targetSlot,
              message: 'The sender declined your connection request.',
            });
            receiverSocket.leave(`session:${session.id}`);
          }
        }
        socket.emit('session:status', {
          status: session.status,
          slot: targetSlot,
          message: targetSlot === 2
            ? 'Second receiver declined.'
            : 'Connection request declined. Waiting for a receiver.',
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
    socket.on('webrtc:ready', ({ otp, token } = {}) => {
      const auth = store.verifyAuthorizedPeer(otp, token, socket.id);
      if (!auth) return;
      flushSignals(socket, auth.session, signalKey(auth));
    });

    socket.on('webrtc:offer', ({ otp, token, sdp, slot } = {}) => {
      const auth = store.verifyAuthorizedPeer(otp, token, socket.id);
      if (!auth || auth.role !== 'sender' || !isValidSdp(sdp) || sdp.type !== 'offer') {
        socket.emit('webrtc:error', { error: 'Unauthorized or invalid WebRTC offer.' });
        return;
      }
      relaySignal(io, auth, 'webrtc:offer', { sdp }, slot);
    });

    socket.on('webrtc:answer', ({ otp, token, sdp } = {}) => {
      const auth = store.verifyAuthorizedPeer(otp, token, socket.id);
      if (!auth || auth.role !== 'receiver' || !isValidSdp(sdp) || sdp.type !== 'answer') {
        socket.emit('webrtc:error', { error: 'Unauthorized or invalid WebRTC answer.' });
        return;
      }
      relaySignal(io, auth, 'webrtc:answer', { sdp });
    });

    socket.on('webrtc:ice-candidate', ({ otp, token, candidate, slot } = {}) => {
      const auth = store.verifyAuthorizedPeer(otp, token, socket.id);
      if (!auth || !isValidCandidate(candidate)) {
        socket.emit('webrtc:error', { error: 'Unauthorized or invalid ICE candidate.' });
        return;
      }
      relaySignal(io, auth, 'webrtc:ice-candidate', { candidate }, slot);
    });

    socket.on('disconnect', (reason) => {
      if (isDev) {
        console.log(`[socket] client disconnected id=${socket.id}  reason=${reason}`);
      }
      const affected = store.handleSocketDisconnect(socket.id);
      if (!affected) return;
      const signalRole = affected.role === 'sender'
        ? 'sender'
        : (affected.slot === 2 ? 'receiver2' : 'receiver');
      clearSignalReady(affected.session, signalRole);

      const { role, session, slot } = affected;
      if (role === 'receiver' && session.senderSocketId) {
        if (session.status === 'connected') {
          io.to(session.senderSocketId).emit('session:peer-left', {
            slot: slot || 1,
            message: slot === 2
              ? 'The second receiver disconnected.'
              : 'The first receiver disconnected.',
          });
        } else {
          io.to(session.senderSocketId).emit('session:status', {
            status: 'waiting',
            slot: slot || 1,
            message: 'Receiver disconnected. Waiting for a receiver.',
          });
        }
      } else if (role === 'sender') {
        const notice = {
          status: 'sender_disconnected',
          message: 'The sender disconnected from the session.',
        };
        if (session.receiverSocketId) io.to(session.receiverSocketId).emit('session:status', notice);
        if (session.receiver2SocketId) io.to(session.receiver2SocketId).emit('session:status', notice);
      }
    });
  });
}
