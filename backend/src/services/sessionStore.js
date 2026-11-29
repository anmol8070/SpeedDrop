import crypto from 'node:crypto';

export const MAX_FILES = 20;
export const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB
export const MAX_TOTAL_SIZE = 100 * 1024 * 1024; // 100 MB
export const MAX_ACTIVE_SESSIONS = 1000;
export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const CLEANUP_INTERVAL_MS = 60 * 1000; // 1 minute

export class ValidationError extends Error {
  constructor(message, statusCode = 400, code = 'VALIDATION_ERROR') {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Validate and sanitize incoming file metadata.
 * Never accepts or stores file contents.
 */
export function validateFilesMetadata(files) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new ValidationError('Please provide at least one file metadata entry.');
  }

  if (files.length > MAX_FILES) {
    throw new ValidationError(`Maximum ${MAX_FILES} files allowed per session.`);
  }

  let totalSize = 0;
  const sanitized = [];

  for (let i = 0; i < files.length; i += 1) {
    const item = files[i];
    if (!item || typeof item !== 'object') {
      throw new ValidationError(`Invalid file metadata at index ${i}.`);
    }

    const rawName = typeof item.name === 'string' ? item.name.trim() : '';
    const name = rawName.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, '') || '';
    if (!name || name.length > 512) {
      throw new ValidationError(`Invalid file name at index ${i}.`);
    }

    const size = item.size;
    if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) {
      throw new ValidationError(`Invalid file size for "${name}".`);
    }

    if (size > MAX_FILE_SIZE) {
      throw new ValidationError(
        `"${name}" exceeds the 100 MB individual file size limit.`
      );
    }

    totalSize += size;
    if (totalSize > MAX_TOTAL_SIZE) {
      throw new ValidationError(
        'Combined file size exceeds the 100 MB session limit.'
      );
    }

    const type =
      typeof item.type === 'string' && item.type.trim()
        ? item.type.trim().slice(0, 128)
        : 'application/octet-stream';

    // Strictly whitelist metadata fields only (never store file content)
    sanitized.push({ name, size, type });
  }

  return { files: sanitized, totalSize };
}

/**
 * Create an in-memory session store with automatic expiry cleanup.
 */
export function createSessionStore({
  otpTtlMs = OTP_TTL_MS,
  sessionTtlMs = SESSION_TTL_MS,
  cleanupIntervalMs = CLEANUP_INTERVAL_MS,
} = {}) {
  const sessions = new Map(); // sessionId -> session
  const otpIndex = new Map(); // otp -> sessionId
  const expiredOtpSet = new Map(); // otp -> sessionExpiresAt (tracks OTPs whose 5-min window expired)
  let cleanupTimer = null;

  function generateUniqueOtp() {
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
      if (!otpIndex.has(otp) && !expiredOtpSet.has(otp)) {
        return otp;
      }
    }
    throw new Error('Unable to generate a unique OTP. Please try again.');
  }

  function cleanupExpired(now = Date.now()) {
    let removedSessions = 0;
    let expiredOtps = 0;
    const expiredSessions = [];

    for (const [sessionId, session] of sessions.entries()) {
      if (now >= session.expiresAt) {
        sessions.delete(sessionId);
        if (otpIndex.get(session.otp) === sessionId) {
          otpIndex.delete(session.otp);
        }
        expiredOtpSet.delete(session.otp);
        expiredSessions.push({
          id: session.id,
          senderSocketId: session.senderSocketId,
          receiverSocketId: session.receiverSocketId,
        });
        removedSessions += 1;
        continue;
      }

      if (session.otpActive && now >= session.otpExpiresAt) {
        session.otpActive = false;
        // Keep the OTP index until the session itself expires. Sender approval,
        // cancel, and WebRTC signaling all look the session up by OTP, and an
        // approved transfer is allowed to continue until session.expiresAt.
        // New joins are rejected because otpActive is now false.
        if (!session.receiverToken) {
          expiredOtpSet.set(session.otp, session.expiresAt);
        }
        expiredOtps += 1;
      }
    }

    for (const [otp, expiresAt] of expiredOtpSet.entries()) {
      if (now >= expiresAt) {
        expiredOtpSet.delete(otp);
      }
    }

    return { removedSessions, expiredOtps, expiredSessions };
  }

  function createSession(rawFiles, now = Date.now()) {
    cleanupExpired(now);

    if (sessions.size >= MAX_ACTIVE_SESSIONS) {
      throw new ValidationError(
        'Server is at temporary session capacity. Please try again shortly.',
        503,
        'CAPACITY_REACHED'
      );
    }

    const { files, totalSize } = validateFilesMetadata(rawFiles);
    const sessionId = crypto.randomUUID();
    const senderToken = crypto.randomUUID();
    const otp = generateUniqueOtp();

    const session = {
      id: sessionId, // Internal only; never exposed as the OTP
      senderToken,
      senderSocketId: null,
      receiverToken: null,
      receiverSocketId: null,
      otp,
      otpActive: true,
      status: 'waiting', // 'waiting' | 'pending_approval' | 'connected'
      files,
      totalSize,
      createdAt: now,
      otpExpiresAt: now + otpTtlMs,
      expiresAt: now + sessionTtlMs,
    };

    sessions.set(sessionId, session);
    otpIndex.set(otp, sessionId);

    return {
      otp: session.otp,
      senderToken: session.senderToken,
      status: session.status,
      fileCount: session.files.length,
      totalSize: session.totalSize,
      otpExpiresAt: new Date(session.otpExpiresAt).toISOString(),
      sessionExpiresAt: new Date(session.expiresAt).toISOString(),
      otpTtlSeconds: Math.floor(otpTtlMs / 1000),
      sessionTtlSeconds: Math.floor(sessionTtlMs / 1000),
    };
  }

  function getSessionByOtp(otp, now = Date.now()) {
    cleanupExpired(now);
    const sessionId = otpIndex.get(otp);
    if (!sessionId) return null;

    const session = sessions.get(sessionId);
    if (!session || !session.otpActive || now >= session.otpExpiresAt || now >= session.expiresAt) {
      return null;
    }
    return session;
  }

  /**
   * Attempt to join a session using a 6-digit OTP.
   * Allows only one receiver per session.
   */
  function joinSession(otp, now = Date.now()) {
    cleanupExpired(now);

    if (typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim())) {
      throw new ValidationError('Please enter a valid 6-digit OTP.', 400, 'INVALID_FORMAT');
    }

    const normalizedOtp = otp.trim();

    if (expiredOtpSet.has(normalizedOtp)) {
      throw new ValidationError(
        'This OTP has expired. Ask the sender to generate a new code.',
        410,
        'OTP_EXPIRED'
      );
    }

    const sessionId = otpIndex.get(normalizedOtp);
    if (!sessionId) {
      throw new ValidationError(
        'Invalid OTP. Please check the 6-digit code and try again.',
        404,
        'OTP_INVALID'
      );
    }

    const session = sessions.get(sessionId);
    if (!session || now >= session.expiresAt) {
      throw new ValidationError(
        'Invalid OTP. Please check the 6-digit code and try again.',
        404,
        'OTP_INVALID'
      );
    }

    if (session.receiverToken || session.status === 'pending_approval' || session.status === 'connected') {
      throw new ValidationError(
        'Another receiver is already occupying this session. Only one receiver is allowed, including while approval is pending.',
        409,
        'SESSION_OCCUPIED'
      );
    }

    if (!session.otpActive || now >= session.otpExpiresAt) {
      throw new ValidationError(
        'This OTP has expired. Ask the sender to generate a new code.',
        410,
        'OTP_EXPIRED'
      );
    }

    session.receiverToken = crypto.randomUUID();
    session.status = 'pending_approval';

    return {
      sessionId: session.id,
      senderSocketId: session.senderSocketId,
      publicSession: {
        otp: session.otp,
        status: session.status,
        fileCount: session.files.length,
        totalSize: session.totalSize,
        files: session.files,
        receiverToken: session.receiverToken,
      },
    };
  }

  function findSessionForSender(otp, senderToken, now = Date.now()) {
    cleanupExpired(now);
    const sessionId = otpIndex.get(otp);
    if (!sessionId) return null;
    const session = sessions.get(sessionId);
    if (!session || session.senderToken !== senderToken || now >= session.expiresAt) {
      return null;
    }
    return session;
  }

  function findSessionForReceiver(otp, receiverToken, now = Date.now()) {
    cleanupExpired(now);
    const sessionId = otpIndex.get(otp);
    if (!sessionId) return null;
    const session = sessions.get(sessionId);
    if (!session || !receiverToken || session.receiverToken !== receiverToken || now >= session.expiresAt) {
      return null;
    }
    return session;
  }

  function approveReceiver(otp, senderToken, now = Date.now()) {
    const session = findSessionForSender(otp, senderToken, now);
    if (!session || !session.receiverToken) return null;
    session.status = 'connected';
    return session;
  }

  function rejectReceiver(otp, senderToken, now = Date.now()) {
    const session = findSessionForSender(otp, senderToken, now);
    if (!session || !session.receiverToken) return null;
    const rejectedReceiverSocketId = session.receiverSocketId;
    session.receiverToken = null;
    session.receiverSocketId = null;
    session.status = 'waiting';
    return { session, rejectedReceiverSocketId };
  }

  function handleSocketDisconnect(socketId) {
    for (const session of sessions.values()) {
      if (session.senderSocketId === socketId) {
        session.senderSocketId = null;
        return { role: 'sender', session };
      }
      if (session.receiverSocketId === socketId) {
        session.receiverSocketId = null;
        session.receiverToken = null;
        session.status = 'waiting';
        return { role: 'receiver', session };
      }
    }
    return null;
  }

  /**
   * Verify that a socket is an authorized participant (sender or approved receiver)
   * of an active, approved ('connected') session before relaying WebRTC signaling.
   */
  function verifyAuthorizedPeer(otp, token, socketId, now = Date.now()) {
    cleanupExpired(now);
    if (!otp || !token || !socketId) return null;

    const sessionId = otpIndex.get(otp);
    if (!sessionId) return null;

    const session = sessions.get(sessionId);
    if (!session || now >= session.expiresAt || session.status !== 'connected') {
      return null;
    }

    if (token === session.senderToken && socketId === session.senderSocketId) {
      return { role: 'sender', peerSocketId: session.receiverSocketId, session };
    }

    if (token === session.receiverToken && socketId === session.receiverSocketId) {
      return { role: 'receiver', peerSocketId: session.senderSocketId, session };
    }

    return null;
  }

  /**
   * Cancel an active session (initiated by sender).
   */
  function cancelSession(otp, senderToken, now = Date.now()) {
    const session = findSessionForSender(otp, senderToken, now);
    if (!session) return null;

    sessions.delete(session.id);
    if (otpIndex.get(session.otp) === session.id) {
      otpIndex.delete(session.otp);
    }
    expiredOtpSet.delete(session.otp);

    return {
      sessionId: session.id,
      receiverSocketId: session.receiverSocketId,
    };
  }

  function getStats(now = Date.now()) {
    cleanupExpired(now);
    return {
      activeSessions: sessions.size,
      activeOtps: otpIndex.size,
    };
  }

  function startCleanup(onExpired) {
    if (cleanupTimer) return;
    cleanupTimer = setInterval(() => {
      const { expiredSessions } = cleanupExpired();
      if (typeof onExpired === 'function' && expiredSessions.length > 0) {
        onExpired(expiredSessions);
      }
    }, cleanupIntervalMs);
    if (typeof cleanupTimer.unref === 'function') {
      cleanupTimer.unref();
    }
  }

  function stopCleanup() {
    if (cleanupTimer) {
      clearInterval(cleanupTimer);
      cleanupTimer = null;
    }
  }

  return {
    createSession,
    joinSession,
    getSessionByOtp,
    findSessionForSender,
    findSessionForReceiver,
    approveReceiver,
    rejectReceiver,
    cancelSession,
    verifyAuthorizedPeer,
    handleSocketDisconnect,
    cleanupExpired,
    getStats,
    startCleanup,
    stopCleanup,
  };
}

export const sessionStore = createSessionStore();
