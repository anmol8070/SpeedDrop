import crypto from 'node:crypto';

export const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
];

const DEFAULT_TURN_TTL_SECONDS = 30 * 60;
const MIN_TURN_TTL_SECONDS = 60;
const MAX_TURN_TTL_SECONDS = 24 * 60 * 60;
const ICE_URL_PATTERN = /^(stun|stuns|turn|turns):/i;

function splitList(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function clampTtl(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return DEFAULT_TURN_TTL_SECONDS;
  return Math.min(MAX_TURN_TTL_SECONDS, Math.max(MIN_TURN_TTL_SECONDS, parsed));
}

/**
 * Accept only STUN/TURN URLs. A bare turn: URL is offered on UDP and TCP.
 * turns: URLs are left as configured because they are already TLS.
 */
export function expandIceUrls(values) {
  const stun = [];
  const turn = [];

  for (const url of values) {
    if (!ICE_URL_PATTERN.test(url)) continue;

    if (/^stuns?:/i.test(url)) {
      stun.push(url);
      continue;
    }

    if (/^turns:/i.test(url) || /[?&]transport=/i.test(url)) {
      turn.push(url);
      continue;
    }

    const base = url.replace(/[?&]$/, '');
    turn.push(`${base}?transport=udp`, `${base}?transport=tcp`);
  }

  return { stun, turn };
}

/**
 * Build the ICE server list for one peer.
 * The long-term TURN secret never leaves this function's input.
 * Coturn's use-auth-secret expects username "<expiry>:<name>" and
 * base64(HMAC-SHA1(secret, username)).
 */
export function createIceConfig(env = process.env, now = Date.now()) {
  const configuredStun = splitList(env.STUN_URLS);
  const { stun, turn } = expandIceUrls([
    ...(configuredStun.length ? configuredStun : DEFAULT_STUN_URLS),
    ...splitList(env.TURN_URLS),
  ]);

  const secret = String(env.TURN_SECRET || '').trim();
  const turnEnabled = Boolean(secret && turn.length > 0);
  const iceServers = [{ urls: stun.length ? stun : DEFAULT_STUN_URLS }];

  if (!turnEnabled) {
    return {
      iceServers,
      iceTransportPolicy: 'all',
      turnEnabled: false,
      expiresAt: null,
    };
  }

  const ttlSeconds = clampTtl(env.TURN_CREDENTIAL_TTL_SECONDS);
  const expirySeconds = Math.floor(now / 1000) + ttlSeconds;
  const username = `${expirySeconds}:speeddrop`;
  const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');

  iceServers.push({
    urls: turn,
    username,
    credential,
  });

  return {
    iceServers,
    iceTransportPolicy: 'all',
    turnEnabled: true,
    expiresAt: new Date(expirySeconds * 1000).toISOString(),
  };
}
