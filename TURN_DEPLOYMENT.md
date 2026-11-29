# Coturn deployment for SpeedDrop

SpeedDrop does not install or run coturn. Deploy it on a separate Ubuntu host, then point the backend at that host with environment variables. The long-term shared secret stays on the coturn host and on the backend. It is never placed in frontend source, a `VITE_` variable, or git.

This guide uses placeholders. Substitute the hostname, addresses, and secret from the host you control. Do not commit those values.

Direct peer-to-peer remains SpeedDrop’s first choice. Coturn is used only when a direct path fails.

## 1. Install coturn on Ubuntu

On the TURN host:

```bash
sudo apt update
sudo apt install -y coturn
```

The Ubuntu package leaves the service disabled until you opt in. Edit `/etc/default/coturn` and set:

```
TURNSERVER_ENABLED=1
```

The service name is `coturn`. The server binary reads `/etc/turnserver.conf`.

## 2. Choose the shared secret

Generate a secret on the TURN host:

```bash
openssl rand -base64 32
```

Put that value in exactly two places:

1. `static-auth-secret` in `/etc/turnserver.conf` on the TURN host.
2. `TURN_SECRET` in the backend process environment (the host’s secret store, or `backend/.env` on a machine you control).

Use the same string in both places. SpeedDrop derives each browser password as base64 HMAC-SHA1 of the username, with this secret as the key. Coturn checks that password when `use-auth-secret` is enabled. A mismatch shows up as a TURN authentication failure.

Do not put the secret in any of the following:

- `frontend/.env`, `frontend/.env.example`, or any `VITE_` variable
- frontend source, screenshots, or shell history that you commit
- GitHub, a pull request, Actions logs, or this repository

`backend/.env` and `frontend/.env` are already listed in `.gitignore`. `/etc/turnserver.conf` lives only on the TURN host. Restrict it:

```bash
sudo chown root:turnserver /etc/turnserver.conf
sudo chmod 640 /etc/turnserver.conf
```

Confirm the secret line exists without printing it:

```bash
sudo grep -c '^static-auth-secret=' /etc/turnserver.conf
```

The command prints `1` when the setting is present.

## 3. Configure coturn

Replace the packaged `/etc/turnserver.conf` with a file of this shape. Fill the three angle-bracket values from your own host. Leave the secret out of any copy you store in git.

```
listening-port=3478
fingerprint
lt-cred-mech
use-auth-secret
static-auth-secret=<the same value as TURN_SECRET>
realm=speeddrop

min-port=49152
max-port=65535

# If the host's private address and its public address differ, set both.
# external-ip=<public-address>/<private-address>
# If they are the same address, one value is enough:
# external-ip=<public-address>

no-multicast-peers
no-cli

# Refuse to relay into non-public destinations.
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.0.0.0-192.0.0.255
denied-peer-ip=192.0.2.0-192.0.2.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=198.18.0.0-198.19.255.255
denied-peer-ip=198.51.100.0-198.51.100.255
denied-peer-ip=203.0.113.0-203.0.113.255
denied-peer-ip=240.0.0.0-255.255.255.255
```

What each required part does:

- `listening-port=3478` opens the TURN listener on UDP and TCP port 3478. Do not set `no-tcp` or `no-udp`.
- `lt-cred-mech` and `use-auth-secret` enable the time-limited username that SpeedDrop issues. The username is `<expiry-unix>:speeddrop`. Coturn rejects it once that unix time has passed.
- `min-port` and `max-port` are the UDP ports coturn binds when it allocates a relay. They must be 49152 through 65535 so they match the firewall rules below.
- `external-ip` is required when clients reach a public address that is not the address on the host’s network interface. Read the private address on the host with `ip -4 addr`. Read the public address from your cloud console or DNS record. Do not guess one.

`realm` can stay `speeddrop`. SpeedDrop does not send a realm; coturn uses the value in this file.

## 4. Open the firewall and the cloud security group

Browsers anywhere on the internet must reach the listener and the relay range. Apply the same rules on the host firewall and on the cloud security group or network ACL in front of the host.

Allow:

| Direction | Protocol | Ports | Source |
|---|---|---|---|
| Inbound | UDP | 3478 | any (TURN clients) |
| Inbound | TCP | 3478 | any (TURN clients) |
| Inbound | UDP | 49152–65535 | any (relayed media) |

On Ubuntu with ufw, from the TURN host:

```bash
sudo ufw allow 3478/udp
sudo ufw allow 3478/tcp
sudo ufw allow 49152:65535/udp
sudo ufw status
```

Keep SSH limited to an address you administer. Do not open the relay range on TCP. Do not open coturn’s CLI port.

Outbound UDP and TCP from the TURN host must be allowed so coturn can reach the peers it is relaying.

In a cloud security group, add the same three inbound rules to the group attached to this host. Use the public address you already configured as `external-ip`. A security group that only opens 3478 will accept the TURN handshake and then fail when a relay port in 49152–65535 is allocated.

## 5. Set the backend environment

Set these on the backend only, after the secret in section 2 exists. `<your-turn-hostname>` is the public DNS name or public address of the Ubuntu host from section 3.

```
TURN_URLS=turn:<your-turn-hostname>:3478
TURN_SECRET=<the same value as static-auth-secret>
TURN_CREDENTIAL_TTL_SECONDS=1800
```

`TURN_URLS` is a comma-separated list of TURN URLs. A bare `turn:` URL is expanded by the backend into both of these:

- `turn:<your-turn-hostname>:3478?transport=udp`
- `turn:<your-turn-hostname>:3478?transport=tcp`

You can list those two URLs yourself instead of the bare form. Either way, both transports are offered. The variable contains no password.

`TURN_CREDENTIAL_TTL_SECONDS` is how long each issued username stays valid. The default is `1800` (30 minutes), which matches a SpeedDrop session. The backend clamps the value to the range 60–86400. Each peer connection requests a new credential from `POST /api/session/ice`, so this lifetime covers that connection attempt rather than every future session. Restart the backend after changing it.

Leave `TURN_URLS` or `TURN_SECRET` empty to stay on STUN only. SpeedDrop does not invent a TURN password when either one is missing.

`STUN_URLS` is optional. When it is unset, the backend uses the public Google STUN servers.

On Render, or any other host, enter `TURN_SECRET` in the service environment settings. Do not add it to a committed env file.

## 6. Start coturn and confirm the listener

```bash
sudo systemctl enable coturn
sudo systemctl restart coturn
sudo systemctl status coturn
```

`active (running)` means the process stayed up. If it exits immediately, check that `TURNSERVER_ENABLED=1` is set and that `journalctl` does not report a bad config line.

Confirm both transports on port 3478:

```bash
sudo ss -H -lntu | grep 3478
sudo journalctl -u coturn -n 50 --no-pager
```

`ss` should show one UDP line and one TCP line for port 3478, with `turnserver` as the process. The relay range is not fully bound at startup. Coturn binds a port inside 49152–65535 when a client allocates a relay.

## 7. Test relay connectivity with Trickle ICE

Trickle ICE gathers candidates in a browser without going through SpeedDrop’s file transfer. Use it to prove that coturn accepts a SpeedDrop credential and returns a relay candidate.

1. With the backend running and the variables from section 5 set, create a SpeedDrop session and join it so you have the OTP and a participant token.
2. Request ICE configuration with that token. Replace the API origin, OTP, and token with the ones from your session:

```bash
curl -s -X POST "https://<your-backend-host>/api/session/ice" \
  -H "Content-Type: application/json" \
  -d '{"otp":"<otp>","token":"<participant-token>"}'
```

3. From the JSON, copy the TURN `urls`, `username`, and `credential`. Also note `expiresAt`. The password in `credential` is the short-lived HMAC-SHA1 value. It is not `TURN_SECRET`. The response body must not contain the long-term secret. A `401` means the token is not a participant in that session.
4. Open the WebRTC Trickle ICE sample: <https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/>
5. Remove any pre-filled server you do not want in this test. Add each TURN URL from the response. For a bare `turn:` URL configured as in section 5, add both:

- `turn:<your-turn-hostname>:3478?transport=udp`
- `turn:<your-turn-hostname>:3478?transport=tcp`

6. Paste the `username` and `credential` from the same response into the TURN username and TURN password fields. Add the server, then choose **Gather candidates** before `expiresAt`.

A working server adds rows whose type is `relay`, one for UDP and one for TCP when both listeners are reachable. The relay address is an address on your TURN host, and the port falls inside 49152–65535. `host` and `srflx` rows can appear as well. They do not replace the need for a `relay` row.

If the table has no `relay` row:

- The username has expired. Request a fresh `/api/session/ice` response and gather again.
- `static-auth-secret` and `TURN_SECRET` differ.
- UDP 3478, TCP 3478, or UDP 49152–65535 is closed on ufw or the security group.
- `external-ip` does not match the public address clients used in the TURN URL.

`journalctl -u coturn` shows allocation lines for a successful gather and authentication errors when the secret or username does not match.

## 8. Confirm SpeedDrop selected the relay

SpeedDrop keeps `iceTransportPolicy` at `all`. It gathers host, server-reflexive, and relay candidates, then uses a direct pair when one works. A successful Trickle ICE test plus a **Direct Connection** label on the same LAN is the expected result, not a fault.

Use two browsers that cannot reach each other directly. A phone on a mobile network and a computer on a home or office network is the usual pair. Approve the receiver and wait until the status box leaves **Connecting**.

| Status | Meaning |
|---|---|
| Connecting | ICE is still choosing a pair, or the selected pair is not classified yet |
| Direct Connection | The selected pair is host or server-reflexive. TURN is not carrying this transfer |
| Relay Connection | The selected pair has a relay candidate. The file bytes are going through coturn |
| Failed | The peer connection failed. If TURN rejected the password, the box says TURN authentication failed |

**Relay Connection** is the check that SpeedDrop used the relay instead of a direct candidate. The description under that title says the direct path was unavailable and the transfer is using the TURN relay.

You can confirm the same fact in Chrome at `chrome://webrtc-internals`. Open that page before you approve the receiver. After the status says **Relay Connection**, select the SpeedDrop peer connection and inspect the nominated candidate pair. The local or remote candidate type is `relay`. A type of `host` or `srflx` means the browser still has a direct path, which matches **Direct Connection**.

SpeedDrop asks for a new short-lived credential every time it creates the peer connection. You do not paste `TURN_SECRET` or the Trickle ICE password into the frontend.
