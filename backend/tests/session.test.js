import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import {
  createSessionStore,
  MAX_FILES,
  MAX_FILE_SIZE,
  MAX_TOTAL_SIZE,
  OTP_TTL_MS,
  SESSION_TTL_MS,
} from '../src/services/sessionStore.js';

const MB = 1024 * 1024;

describe('SessionStore unit tests', () => {
  it('generates a cryptographically random 6-digit OTP independent of internal session ID', () => {
    const store = createSessionStore();
    const res = store.createSession([
      { name: 'photo.png', size: 1024, type: 'image/png' },
    ]);

    assert.match(res.otp, /^\d{6}$/);
    assert.equal(res.status, 'waiting');
    assert.equal(res.fileCount, 1);
    assert.equal(res.totalSize, 1024);
    assert.equal(res.otpTtlSeconds, OTP_TTL_MS / 1000);
    assert.equal(res.sessionTtlSeconds, SESSION_TTL_MS / 1000);
    assert.equal(res.id, undefined);
    assert.equal(res.sessionId, undefined);
  });

  it('expires OTP after 5 minutes while keeping session until 30 minutes, then cleans up expired sessions', () => {
    const store = createSessionStore();
    const t0 = 1_700_000_000_000;

    const created = store.createSession(
      [{ name: 'doc.pdf', size: 2048, type: 'application/pdf' }],
      t0
    );

    assert.ok(store.getSessionByOtp(created.otp, t0 + OTP_TTL_MS - 1));
    assert.equal(store.getStats(t0 + OTP_TTL_MS - 1).activeSessions, 1);

    // OTP expired at 5 minutes
    assert.equal(store.getSessionByOtp(created.otp, t0 + OTP_TTL_MS), null);
    assert.throws(
      () => store.joinSession(created.otp, t0 + OTP_TTL_MS),
      (err) => err.statusCode === 410 && err.code === 'OTP_EXPIRED'
    );

    // Session expired and cleaned up at 30 minutes
    const statsAt30Min = store.getStats(t0 + SESSION_TTL_MS);
    assert.equal(statsAt30Min.activeSessions, 0);
    assert.equal(statsAt30Min.activeOtps, 0);
  });

  it('never stores extra properties or file contents', () => {
    const store = createSessionStore();
    const t0 = 1_700_000_000_000;
    const created = store.createSession(
      [
        {
          name: 'secret.txt',
          size: 12,
          type: 'text/plain',
          content: 'TOP_SECRET_DATA',
          buffer: [1, 2, 3],
        },
      ],
      t0
    );

    const internal = store.getSessionByOtp(created.otp, t0);
    assert.deepEqual(internal.files, [
      { name: 'secret.txt', size: 12, type: 'text/plain' },
    ]);
    assert.equal(internal.files[0].content, undefined);
    assert.equal(internal.files[0].buffer, undefined);
  });

  it('supports sender approval and rejection of receiver requests', () => {
    const store = createSessionStore();
    const created = store.createSession([
      { name: 'archive.zip', size: 4096, type: 'application/zip' },
    ]);

    const joined = store.joinSession(created.otp);
    assert.equal(joined.publicSession.status, 'pending_approval');
    assert.equal(joined.slot, 1);

    const second = store.joinSession(created.otp);
    assert.equal(second.slot, 2);
    assert.ok(second.publicSession.receiverToken);

    assert.throws(
      () => store.joinSession(created.otp),
      (err) => err.statusCode === 409 && err.code === 'SESSION_OCCUPIED'
    );

    assert.ok(store.rejectReceiver(created.otp, created.senderToken, 2));

    // Reject frees the session back to waiting
    const rejected = store.rejectReceiver(created.otp, created.senderToken);
    assert.ok(rejected);
    assert.equal(rejected.session.status, 'waiting');

    // New receiver can now join and be approved
    const rejoined = store.joinSession(created.otp);
    assert.equal(rejoined.publicSession.status, 'pending_approval');

    const approved = store.approveReceiver(created.otp, created.senderToken);
    assert.ok(approved);
    assert.equal(approved.status, 'connected');
  });

  it('restricts WebRTC signaling to authorized, approved peers and cleans up on cancel', () => {
    const store = createSessionStore();
    const created = store.createSession([
      { name: 'video.mp4', size: 1024, type: 'video/mp4' },
    ]);

    const sender = store.findSessionForSender(created.otp, created.senderToken);
    sender.senderSocketId = 'sock-sender';

    // Unapproved session cannot relay WebRTC signaling
    assert.equal(
      store.verifyAuthorizedPeer(created.otp, created.senderToken, 'sock-sender'),
      null
    );

    const joined = store.joinSession(created.otp);
    const receiver = store.findSessionForReceiver(
      created.otp,
      joined.publicSession.receiverToken
    );
    receiver.receiverSocketId = 'sock-receiver';

    // Still pending approval -> blocked
    assert.equal(
      store.verifyAuthorizedPeer(created.otp, joined.publicSession.receiverToken, 'sock-receiver'),
      null
    );

    // Approve -> both authorized peers can relay signaling
    store.approveReceiver(created.otp, created.senderToken);
    const senderAuth = store.verifyAuthorizedPeer(created.otp, created.senderToken, 'sock-sender');
    const receiverAuth = store.verifyAuthorizedPeer(
      created.otp,
      joined.publicSession.receiverToken,
      'sock-receiver'
    );
    assert.equal(senderAuth.role, 'sender');
    assert.equal(senderAuth.peerSocketId, 'sock-receiver');
    assert.equal(receiverAuth.role, 'receiver');
    assert.equal(receiverAuth.peerSocketId, 'sock-sender');

    // Spoofed socket ID or wrong token is rejected
    assert.equal(
      store.verifyAuthorizedPeer(created.otp, created.senderToken, 'sock-evil'),
      null
    );
    assert.equal(
      store.verifyAuthorizedPeer(created.otp, 'wrong-token', 'sock-receiver'),
      null
    );

    // Cancel removes session completely
    const cancelled = store.cancelSession(created.otp, created.senderToken);
    assert.ok(cancelled);
    assert.equal(store.getStats().activeSessions, 0);
  });

  it('keeps an approved session reachable until the 30 minute session expiry', () => {
    const store = createSessionStore();
    const t0 = 1_700_000_000_000;
    const created = store.createSession([
      { name: 'a.txt', size: 4, type: 'text/plain' },
    ], t0);
    const joined = store.joinSession(created.otp, t0 + 1000);
    const sender = store.findSessionForSender(created.otp, created.senderToken, t0 + 1000);
    sender.senderSocketId = 'sender-sock';
    const receiver = store.findSessionForReceiver(
      created.otp,
      joined.publicSession.receiverToken,
      t0 + 1000
    );
    receiver.receiverSocketId = 'recv-sock';
    store.approveReceiver(created.otp, created.senderToken, t0 + 1000);

    const afterOtp = t0 + OTP_TTL_MS + 1000;
    const senderStill = store.findSessionForSender(created.otp, created.senderToken, afterOtp);
    assert.ok(senderStill);
    assert.equal(senderStill.status, 'connected');

    const auth = store.verifyAuthorizedPeer(
      created.otp,
      created.senderToken,
      'sender-sock',
      afterOtp
    );
    assert.equal(auth?.role, 'sender');
    assert.equal(auth?.peerSocketId, 'recv-sock');

    // A second receiver is refused after the OTP window.
    assert.throws(
      () => store.joinSession(created.otp, afterOtp),
      (err) => err.statusCode === 410 && err.code === 'OTP_EXPIRED'
    );

    // A session that nobody joined still reports the OTP as expired,
    // and the sender can still cancel it during the session lifetime.
    const waiting = store.createSession([
      { name: 'b.txt', size: 1, type: 'text/plain' },
    ], t0);
    assert.throws(
      () => store.joinSession(waiting.otp, afterOtp),
      (err) => err.statusCode === 410 && err.code === 'OTP_EXPIRED'
    );
    assert.ok(store.cancelSession(waiting.otp, waiting.senderToken, afterOtp));

    const afterSession = t0 + SESSION_TTL_MS;
    assert.equal(store.getStats(afterSession).activeSessions, 0);
    assert.equal(
      store.findSessionForSender(created.otp, created.senderToken, afterSession),
      null
    );
    assert.throws(
      () => store.joinSession(created.otp, afterSession),
      (err) => err.statusCode === 404 && err.code === 'OTP_INVALID'
    );
  });

  it('keeps a pending session approvable after OTP expiry and deletes it at 30 minutes', () => {
    const store = createSessionStore();
    const t0 = 1_700_000_000_000;
    const created = store.createSession([
      { name: 'a.txt', size: 4, type: 'text/plain' },
    ], t0);
    const joined = store.joinSession(created.otp, t0 + 1000);
    const sender = store.findSessionForSender(created.otp, created.senderToken, t0 + 1000);
    sender.senderSocketId = 'sender-sock';
    store.findSessionForReceiver(
      created.otp,
      joined.publicSession.receiverToken,
      t0 + 1000
    ).receiverSocketId = 'recv-sock';

    const afterOtp = t0 + OTP_TTL_MS + 1000;
    const still = store.findSessionForSender(created.otp, created.senderToken, afterOtp);
    assert.ok(still);
    assert.equal(still.status, 'pending_approval');
    assert.equal(still.files[0].name, 'a.txt');
    assert.equal(still.receiverToken, joined.publicSession.receiverToken);
    assert.equal(store.getStats(afterOtp).activeSessions, 1);

    assert.throws(
      () => store.joinSession(created.otp, afterOtp),
      (err) => err.statusCode === 410 && err.code === 'OTP_EXPIRED'
    );

    const approved = store.approveReceiver(created.otp, created.senderToken, afterOtp);
    assert.equal(approved.status, 'connected');
    const auth = store.verifyAuthorizedPeer(
      created.otp,
      created.senderToken,
      'sender-sock',
      afterOtp + 1
    );
    assert.equal(auth.role, 'sender');
    assert.equal(auth.peerSocketId, 'recv-sock');

    const cleaned = store.cleanupExpired(t0 + SESSION_TTL_MS);
    assert.equal(cleaned.removedSessions, 1);
    assert.equal(cleaned.expiredSessions.length, 1);
    assert.equal(cleaned.expiredSessions[0].id, still.id);
    assert.equal(cleaned.expiredSessions[0].senderSocketId, 'sender-sock');
    assert.equal(cleaned.expiredSessions[0].receiverSocketId, 'recv-sock');
    assert.equal(store.getStats(t0 + SESSION_TTL_MS).activeSessions, 0);
    assert.equal(store.getStats(t0 + SESSION_TTL_MS).activeOtps, 0);

    // A new store is what a backend restart gets: previous sessions are gone.
    const restarted = createSessionStore();
    assert.equal(restarted.getStats().activeSessions, 0);
    assert.throws(
      () => restarted.joinSession(created.otp),
      (err) => err.statusCode === 404 && err.code === 'OTP_INVALID'
    );
  });
});

describe('Session HTTP API integration tests (/api/session/create & /api/session/join)', () => {
  let server;
  let baseUrl;
  const store = createSessionStore();

  // Separate server with short OTP TTL for real HTTP expiry test
  let shortServer;
  let shortBaseUrl;
  const shortStore = createSessionStore({ otpTtlMs: 40, sessionTtlMs: 5000 });

  before(async () => {
    const app = createApp({ store, enableLogging: false });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const shortApp = createApp({ store: shortStore, enableLogging: false });
    shortServer = http.createServer(shortApp);
    await new Promise((resolve) => shortServer.listen(0, '127.0.0.1', resolve));
    shortBaseUrl = `http://127.0.0.1:${shortServer.address().port}`;
  });

  after(async () => {
    store.stopCleanup();
    shortStore.stopCleanup();
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => shortServer.close(resolve));
  });

  async function postJson(url, body) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const json = await res.json();
    return { status: res.status, json };
  }

  it('creates a session and returns 201 with 6-digit OTP and status', async () => {
    const { status, json } = await postJson(`${baseUrl}/api/session/create`, {
      files: [
        { name: 'image.png', size: 5120, type: 'image/png' },
        { name: 'video.mp4', size: 10 * MB, type: 'video/mp4' },
      ],
    });

    assert.equal(status, 201);
    assert.equal(json.success, true);
    assert.match(json.session.otp, /^\d{6}$/);
    assert.equal(json.session.status, 'waiting');
    assert.equal(json.session.fileCount, 2);
    assert.equal(json.session.totalSize, 5120 + 10 * MB);
  });

  it('joins a valid session via POST /api/session/join and blocks duplicate receivers', async () => {
    const created = await postJson(`${baseUrl}/api/session/create`, {
      files: [{ name: 'notes.pdf', size: 1024, type: 'application/pdf' }],
    });
    assert.equal(created.status, 201);
    const { otp } = created.json.session;

    // First receiver joins successfully
    const join1 = await postJson(`${baseUrl}/api/session/join`, { otp });
    assert.equal(join1.status, 200);
    assert.equal(join1.json.success, true);
    assert.equal(join1.json.session.status, 'pending_approval');
    assert.equal(join1.json.session.fileCount, 1);
    assert.deepEqual(join1.json.session.files, [
      { name: 'notes.pdf', size: 1024, type: 'application/pdf' },
    ]);
    assert.ok(join1.json.session.receiverToken);

    const join2 = await postJson(`${baseUrl}/api/session/join`, { otp });
    assert.equal(join2.status, 200);
    assert.equal(join2.json.success, true);
    assert.equal(join2.json.session.slot, 2);
    assert.ok(join2.json.session.receiverToken);
    assert.notEqual(join2.json.session.receiverToken, join1.json.session.receiverToken);

    const join3 = await postJson(`${baseUrl}/api/session/join`, { otp });
    assert.equal(join3.status, 409);
    assert.equal(join3.json.success, false);
    assert.equal(join3.json.code, 'SESSION_OCCUPIED');
    assert.match(join3.json.error, /two receivers/i);
  });

  it('returns 400 for malformed OTP format and 404 for unknown OTP', async () => {
    const badFormat = await postJson(`${baseUrl}/api/session/join`, { otp: '12ab' });
    assert.equal(badFormat.status, 400);
    assert.equal(badFormat.json.code, 'INVALID_FORMAT');

    const unknown = await postJson(`${baseUrl}/api/session/join`, { otp: '999999' });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.json.code, 'OTP_INVALID');
    assert.match(unknown.json.error, /Invalid OTP/i);
  });

  it('returns 410 Gone when joining with an expired OTP', async () => {
    const created = await postJson(`${shortBaseUrl}/api/session/create`, {
      files: [{ name: 'ephemeral.txt', size: 50, type: 'text/plain' }],
    });
    assert.equal(created.status, 201);
    const { otp } = created.json.session;

    await new Promise((resolve) => setTimeout(resolve, 70));

    const expiredJoin = await postJson(`${shortBaseUrl}/api/session/join`, { otp });
    assert.equal(expiredJoin.status, 410);
    assert.equal(expiredJoin.json.success, false);
    assert.equal(expiredJoin.json.code, 'OTP_EXPIRED');
    assert.match(expiredJoin.json.error, /expired/i);
  });

  it('rejects empty files, malformed JSON, >20 files, >100 MB individual, and >100 MB combined', async () => {
    const empty = await postJson(`${baseUrl}/api/session/create`, { files: [] });
    assert.equal(empty.status, 400);

    const badJson = await postJson(`${baseUrl}/api/session/create`, '{bad-json');
    assert.equal(badJson.status, 400);

    const tooMany = await postJson(`${baseUrl}/api/session/create`, {
      files: Array.from({ length: MAX_FILES + 1 }, (_, i) => ({
        name: `f-${i}.txt`,
        size: 100,
        type: 'text/plain',
      })),
    });
    assert.equal(tooMany.status, 400);

    const tooBig = await postJson(`${baseUrl}/api/session/create`, {
      files: [{ name: 'huge.zip', size: MAX_FILE_SIZE + 1, type: 'application/zip' }],
    });
    assert.equal(tooBig.status, 400);

    const combinedTooBig = await postJson(`${baseUrl}/api/session/create`, {
      files: [
        { name: 'a.bin', size: 60 * MB, type: 'application/octet-stream' },
        { name: 'b.bin', size: 41 * MB, type: 'application/octet-stream' },
      ],
    });
    assert.equal(combinedTooBig.status, 400);

    const exact = await postJson(`${baseUrl}/api/session/create`, {
      files: Array.from({ length: MAX_FILES }, (_, i) => ({
        name: `chunk-${i}.bin`,
        size: MAX_TOTAL_SIZE / MAX_FILES,
        type: 'application/octet-stream',
      })),
    });
    assert.equal(exact.status, 201);
  });

  it('enforces rate limiting (429) on repeated OTP join attempts', async () => {
    // Previously 3 join requests were made in this suite; exhaust remaining up to 10/min
    let hitRateLimit = false;
    for (let i = 0; i < 12; i += 1) {
      const res = await postJson(`${baseUrl}/api/session/join`, { otp: '000000' });
      if (res.status === 429) {
        assert.equal(res.json.code, 'RATE_LIMITED');
        hitRateLimit = true;
        break;
      }
    }
    assert.equal(hitRateLimit, true);
  });
});
