import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { createSessionStore } from '../src/services/sessionStore.js';
import { createIceConfig, expandIceUrls } from '../src/services/iceConfig.js';

describe('ICE configuration and time-limited TURN credentials', () => {
  it('offers a bare TURN server on both UDP and TCP and keeps turns URLs intact', () => {
    const { stun, turn } = expandIceUrls([
      'stun:stun.example.com:19302',
      'turn:turn.example.com:3478',
      'turn:turn.example.com:3478?transport=tcp',
      'turns:turn.example.com:5349',
      'http://evil.example',
    ]);

    assert.deepEqual(stun, ['stun:stun.example.com:19302']);
    assert.deepEqual(turn, [
      'turn:turn.example.com:3478?transport=udp',
      'turn:turn.example.com:3478?transport=tcp',
      'turn:turn.example.com:3478?transport=tcp',
      'turns:turn.example.com:5349',
    ]);
  });

  it('returns STUN only when TURN is not configured and never invents a credential', () => {
    const ice = createIceConfig({}, 1_700_000_000_000);
    assert.equal(ice.turnEnabled, false);
    assert.equal(ice.expiresAt, null);
    assert.equal(ice.iceTransportPolicy, 'all');
    assert.equal(ice.iceServers.length, 1);
    assert.equal(ice.iceServers[0].username, undefined);
    assert.equal(ice.iceServers[0].credential, undefined);
    assert.equal(JSON.stringify(ice).includes('credential'), false);
  });

  it('issues an HMAC-SHA1 credential that expires and does not reveal the long-term secret', () => {
    const now = 1_700_000_000_000;
    const secret = 'coturn-long-term-secret';
    const ice = createIceConfig({
      STUN_URLS: 'stun:stun.example.com:19302',
      TURN_URLS: 'turn:turn.example.com:3478,turns:turn.example.com:5349',
      TURN_SECRET: secret,
      TURN_CREDENTIAL_TTL_SECONDS: '120',
    }, now);

    assert.equal(ice.turnEnabled, true);
    assert.equal(ice.iceTransportPolicy, 'all');
    assert.deepEqual(ice.iceServers[0].urls, ['stun:stun.example.com:19302']);
    assert.equal(ice.iceServers[0].credential, undefined);

    const turnServer = ice.iceServers[1];
    assert.deepEqual(turnServer.urls, [
      'turn:turn.example.com:3478?transport=udp',
      'turn:turn.example.com:3478?transport=tcp',
      'turns:turn.example.com:5349',
    ]);
    assert.equal(turnServer.username, '1700000120:speeddrop');
    const expected = crypto.createHmac('sha1', secret).update(turnServer.username).digest('base64');
    const wrongAlgorithm = crypto.createHmac('sha256', secret).update(turnServer.username).digest('base64');
    assert.equal(turnServer.credential, expected);
    assert.notEqual(turnServer.credential, wrongAlgorithm);
    assert.equal(ice.expiresAt, new Date(1_700_000_120_000).toISOString());
    assert.equal(JSON.stringify(ice).includes(secret), false);
  });

  it('does not enable TURN when the URL or the secret is missing', () => {
    const urlsOnly = createIceConfig({ TURN_URLS: 'turn:turn.example.com:3478' });
    const secretOnly = createIceConfig({ TURN_SECRET: 'secret' });
    assert.equal(urlsOnly.turnEnabled, false);
    assert.equal(secretOnly.turnEnabled, false);
    assert.equal(JSON.stringify(urlsOnly).includes('turn:'), false);
    assert.equal(JSON.stringify(secretOnly).includes('secret'), false);
  });
});

describe('POST /api/session/ice', () => {
  let server;
  let baseUrl;
  const store = createSessionStore();
  const secret = 'endpoint-secret-must-stay-on-server';

  before(async () => {
    const app = createApp({
      store,
      enableLogging: false,
      getIceConfig: (now) => createIceConfig({
        TURN_URLS: 'turn:turn.example.com:3478',
        TURN_SECRET: secret,
        TURN_CREDENTIAL_TTL_SECONDS: '600',
      }, now),
    });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    store.stopCleanup();
    await new Promise((resolve) => server.close(resolve));
  });

  async function postJson(body) {
    const res = await fetch(`${baseUrl}/api/session/ice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text) };
  }

  it('rejects missing and unauthorized tokens without issuing a credential', async () => {
    const missing = await postJson({});
    assert.equal(missing.status, 400);

    const created = store.createSession([
      { name: 'a.txt', size: 4, type: 'text/plain' },
    ]);
    const unknown = await postJson({ otp: created.otp, token: 'not-a-participant' });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.text.includes(secret), false);
    assert.equal(unknown.text.includes('credential'), false);
  });

  it('gives the sender and the approved receiver a short-lived credential, not the secret', async () => {
    const created = store.createSession([
      { name: 'b.txt', size: 8, type: 'text/plain' },
    ]);
    const joined = store.joinSession(created.otp);

    const sender = await postJson({ otp: created.otp, token: created.senderToken });
    assert.equal(sender.status, 200);
    assert.equal(sender.json.success, true);
    assert.equal(sender.json.ice.turnEnabled, true);
    assert.equal(sender.json.ice.iceTransportPolicy, 'all');
    assert.equal(sender.text.includes(secret), false);
    assert.match(sender.json.ice.iceServers[1].username, /^\d+:speeddrop$/);
    assert.ok(sender.json.ice.iceServers[1].urls.includes('turn:turn.example.com:3478?transport=udp'));
    assert.ok(sender.json.ice.iceServers[1].urls.includes('turn:turn.example.com:3478?transport=tcp'));

    const receiver = await postJson({
      otp: created.otp,
      token: joined.publicSession.receiverToken,
    });
    assert.equal(receiver.status, 200);
    assert.equal(receiver.json.ice.turnEnabled, true);
    assert.equal(receiver.text.includes(secret), false);
    assert.match(receiver.json.ice.iceServers[1].username, /^\d+:speeddrop$/);
  });
});
