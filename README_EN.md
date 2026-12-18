# WinNet Tunnel

**English** | [فارسی](README.md)

A web panel for managing Xray reverse tunnels on Linux servers. The panel and user inbounds stay on the **Iran server**. Foreign servers act only as **exit bridges**.

> This panel is only the tunnel transport layer. It has no access to your user panel's database or API. In your own panel (3x-ui, x-ui, Marzban, etc.) you add a SOCKS outbound pointing to the location's localhost address.

## Features

**Tunnel**
- Xray portal on Iran and bridge on the foreign server
- Cloudflare and ArvanCloud
- VLESS over WebSocket, HTTPUpgrade and XHTTP with TLS
- Independent port and path per protocol
- Secure pairing bundles for each foreign server
- One localhost SOCKS endpoint per location
- Optional port forwarding through the tunnel
 - UUID rotation that revokes the previous bundle

**Monitoring and switching**
- Live dashboard: CPU, RAM, disk, network, tunnel speed and location latency
- Real end-to-end health checks with exit-IP verification
 - Per-location traffic cap warnings (80% and 100%) with a resettable counter
- CDN monitor with priority list and auto-switch (on the bridge)
- Protocol monitor with suggestions or auto-switch (on the bridge)
- Cloudflare security-challenge detection that pauses switching while active
- Suggestions with approve/reject buttons in the panel and in Telegram
- Clean-IP auto-switch with median-of-3 evaluation, 3-round confirmation and persisted last result
- Configurable thresholds, candidate count, cooldown and a temporary blacklist for failed candidates; per-route manual lock
- Notification bell in the header, showing all events and suggestions on every page

**Maintenance**
- Telegram bot notifications (proxy supported)
- After approval the suggestion message is removed from Telegram and only the latest confirmation remains
- Scheduled database backups, optionally sent to Telegram
- Scheduled log cleanup; manual Clear logs also removes server log files and WinNet journal history
- Configurable time zone (default: Asia/Tehran)
- Logs, generated configuration and Xray service controls
 - Database backup restore (with an automatic safety backup)
 - Automatic panel and Xray update checks and in-panel updates with a step-by-step progress view

**Panel security**
- Native HTTPS with a trusted Let's Encrypt certificate for an IP or a domain (no extra web server)
- Secret entry path with a custom port and path, e.g. `https://IP:PORT/jKJdkjndkjn`
- scrypt password hashing, HttpOnly cookies and login throttling
 - TOTP two-factor login, multiple admins, session list/revoke and logout from other devices
- Password, port, path and certificate can be changed from the **Account** page
- Bilingual Persian/English UI (RTL/LTR) with the language choice stored in the database; English runtime translations for events and evaluation results
- Installable web app (PWA) with a mobile bottom bar and safe-area support
- Stable protocol latency evaluation: 1 warm-up + 3 samples, median; switching after 3 confirming rounds

## Architecture

```text
Users → user panel on Iran
          │ SOCKS outbound to 127.0.0.1:<location-port>
          ▼
     WinNet Xray portal on Iran
          │ VLESS reverse through CDN
          ▼
     WinNet Xray bridge on foreign server
          │
          ▼
       Internet
```

- Each location gets a SOCKS inbound on `127.0.0.1` on the Iran server.
- The foreign server needs no inbound and opens no user-facing port.
- If a bridge is down, connections are dropped immediately and never leak through the Iran server.
- A location is shown as connected only after an exit IP is received through the real tunnel path.

## Requirements

- Ubuntu or Debian, root access
- One Iran server and at least one foreign server
- Port 80 reachable from the internet for panel certificate issuance and renewal
- A domain on a CDN with an A record pointing to the Iran server and the proxy enabled (for the tunnel)

## Install

From GitHub:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/WinNet2/winnet-tunnel/main/install.sh)
```

Or from a local copy:

```bash
sudo bash install.sh
```

The installer asks for:

1. Admin username
2. Admin password (hidden input, with confirmation)
3. Panel HTTPS port: a number from 1 to 65535; leave empty for a random port between 20000 and 60000
4. Panel path: 6 to 64 letters or digits; leave empty for a random one
5. Panel domain (optional): leave empty to issue a certificate for the public IP

Ports `22`, `80`, `2053`, `2083`, `2087`, `2096` and `10085` are reserved and rejected for the panel.

At the end, the full login URL is printed:

```text
https://IP-ADDRESS:PORT/PATH
https://DOMAIN-ADDRESS:PORT/PATH
```

Non-interactive install (empty `PANEL_PORT` / `PANEL_PATH` means random):

```bash
sudo env ADMIN_USERNAME=admin ADMIN_PASSWORD='a-strong-password' PANEL_PORT='' PANEL_PATH='' PANEL_DOMAIN='' bash install.sh
```

### Panel HTTPS certificate

- Certificates are issued by Let's Encrypt through [acme.sh](https://github.com/acmesh-official/acme.sh) using HTTP-01 on port 80.
- For a public IP, the `shortlived` profile is used. These certificates are short-lived and renewed automatically.
- The panel serves HTTPS natively and reloads renewed certificates without a restart.
- If port 80 is blocked by NAT or a cloud firewall, issuance fails.
- On failure the installer does not silently fall back to a self-signed certificate; it shows the error and log.

The panel address is stored in `/etc/winnet-tunnel/panel.json`. You can change the port, path and certificate later from the **Account** page. Changing the port restarts the panel for a few seconds.

## Set up the tunnel

### 1) Cloudflare (do this first)

Cloudflare may serve a security challenge to server-side requests, shown as HTTP `403` with the header `cf-mitigated: challenge`. The tunnel itself may still work, but the monitors cannot judge health and auto-switching is paused. For the tunnel domain:

1. **Security → Bots:** turn `Bot Fight Mode` off.
2. **Security → Settings:** set `Security Level` to `Essentially Off` or the lowest level.
3. **Security → WAF → Custom rules:** create a rule with `Hostname equals <tunnel domain>` and action `Skip`, with all Skip options ticked.
4. Set SSL/TLS to **Full** (not Full strict, because the tunnel origin certificate is self-signed).

Menu names may differ slightly depending on your Cloudflare plan and dashboard version. The same guide is shown above the CDN monitor in the panel. With the challenge off, the WebSocket path returns `400` or `101`.

### 2) Iran server

1. Open the panel and set the role to **Iran · master** in Tunnel settings.
2. Enable the protocols you want and choose their ports.
3. Enter the CDN domain (A record to the Iran IP, proxy on).
4. Click Save and apply.

| Protocol | Default port |
|---|---:|
| WebSocket | 2087 |
| HTTPUpgrade | 2083 |
| XHTTP | 2053 |

Tunnel ports must be CDN-supported: `443`, `2053`, `2083`, `2087`, `2096` or `8443`. Each protocol needs its own port. These are tunnel ports, not user ports.

### 3) Create a location

1. Open Locations and enter the foreign server's name and IP.
2. Choose a local SOCKS port; the suggested value starts at `10810`.
3. Open "Bundle and guide" and copy the Bundle.

### 4) Foreign server

1. Run the same installer on the foreign server.
2. In Tunnel settings, set the role to **Foreign · bridge**.
3. Import the location's Bundle.
4. If needed, set the clean CDN address, then click Save and apply.

Do not create user inbounds on the foreign server.

### 5) User panel on Iran

In your own panel, add an outbound:

```json
{
  "tag": "exit-DE",
  "protocol": "socks",
  "settings": {
    "servers": [
      { "address": "127.0.0.1", "port": 10810 }
    ]
  }
}
```

Then route your user inbounds to it:

```json
{
  "type": "field",
  "inboundTag": ["your-user-inbound-tag"],
  "outboundTag": "exit-DE"
}
```

Replace `10810` with the SOCKS port of that location.

## CDN and protocol monitors

The monitors are on the Tunnel settings page and probe every 30 seconds using the real domain, Host and SNI over the clean IP.

- **Auto-switch** runs only on the bridge. The portal only displays status, and shows a protocol as active when a bridge is actually connected through it.
- **Auto-switch off:** the panel only makes suggestions. They appear in panel notifications and in Telegram with approve/reject buttons. A rejected suggestion is hidden for 6 hours.
- **Auto-switch on:** after changing it, click "Save CDN settings" or "Save and apply". Evaluation starts immediately.
- **CDN:** marked down after 2 consecutive failures and healthy again after 3 successes. The CDN priority list is configurable.
- **Protocol:** a switch happens only if the current protocol is down or another one is at least 20% and 10 ms faster.
- **Security challenge:** the state shows "security challenge", switching is skipped, and only one event is logged when it starts and one when it ends.

## Telegram, backup and maintenance

Configured under Service and logs:

- **Telegram bot:** token (encrypted with AES-256-GCM), Chat ID, optional proxy and notification levels.
- **Database backup:** hourly, daily or weekly, with a configurable retention count and optional Telegram upload (files under 49 MB).
- **Log cleanup:** configurable schedule and retention.
- **Time zone:** backup and cleanup hours follow it.

## Updates, security and extras

Panel changes (protocols, ports, paths, locations, forwards, routing, balancers, clean IPs, ...) are hot-applied through the Xray API without restarting the core. Xray is restarted only on first setup, CDN switching, core updates and the explicit manual restart button.

- **In-panel updates:** Service → Updates shows the installed panel/Xray versions, the latest GitHub versions and the update steps. It checks automatically every 6 hours and records a notification event when a new version exists.
  The panel version comes from the `version` field of `package.json`; bump it for each new release (e.g. `1.1.0` → `1.2.0`).
  - Panel update: download source, build, then restart the panel automatically (a few seconds of downtime). On build failure the previous files are restored.
  - Xray update: download the official release, verify SHA-256, test the current config with the new binary, replace it and restart Xray. The previous binary is restored on failure.
- **Reinstall:** running `install.sh` on an existing installation keeps the panel port, secret path, host and admin account, and just refreshes source/build. `winnet-tunnel update` runs the same path with `--update`.
- **UUID rotation:** the Bundle dialog has a rotate button; the old bundle is revoked and the new one must be added on the bridge.
- **Traffic caps:** set a GB cap per location (0 = unlimited). Warnings are emitted at 80% and 100%; the counter can be reset manually. This is warning-only and does not cut connections.
- **Account security:** TOTP two-factor login, multiple admins, session list with IP/device, revoke sessions and log out other devices. Changing a password revokes the other sessions.
- **Backup restore:** every backup in Database backup has a restore button. A safety backup is taken first; you may need to log in again after a restore.

## Quick troubleshooting

```bash
# Service status
winnet-tunnel info

# Logs
winnet-tunnel logs

# Validate the Xray config
xray run -test -c /etc/winnet-tunnel/xray.json

# Real test of a location, run on Iran
curl -m 12 --socks5-hostname 127.0.0.1:10810 https://api.ipify.org

# Bridge connections, run on the foreign server
ss -tnp | grep xray

# WebSocket path test from the bridge (expected: 400 or 101, not 403)
curl -sk -i --max-time 8 -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Host: DOMAIN' --connect-to 'DOMAIN:PORT:CLEAN-IP:PORT' 'https://DOMAIN:PORT/PATH' \
  | grep -iE '^(HTTP|cf-mitigated)'
```

Full guide: [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)

## CLI

```bash
winnet-tunnel info
winnet-tunnel restart
winnet-tunnel logs
winnet-tunnel reset-password
winnet-tunnel update
winnet-tunnel uninstall
```

## Uninstall

```bash
sudo bash install.sh --uninstall
# skip the first confirmation:
sudo bash install.sh --uninstall --yes
```

## Documentation

- [Installation](docs/INSTALL.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Testing](docs/TESTING.md)
- [Security](SECURITY.md)

## License

MIT — see [LICENSE](LICENSE).
