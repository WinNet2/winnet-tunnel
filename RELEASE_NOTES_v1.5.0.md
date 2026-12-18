## WinNet Tunnel 1.5.0

### Clean-IP switching (bridge page)
- Added a per-bridge Smart settings panel: improvement threshold, minimum latency gain, confirmation rounds, switch cooldown, candidates tested per round and failed-candidate timeout (defaults: 20%, 10 ms, 3 rounds, 10 minutes, 3 candidates, 30 minutes).
- Only the fastest configured number of stored IPs are tested each round (default 3).
- A candidate that fails evaluation is temporarily blacklisted and skipped until its timeout expires; the UI shows the count and has a Clear blacklist button.
- Added a per-route Manual lock switch. While enabled, automatic switching never changes that route; health checking continues.
- Settings, locks and the blacklist are stored per bridge in the database, so they survive restarts and page reloads.

### Fixed
- Mobile layout: removed an unconditional 16rem desktop offset; below 1024px the page uses the full width again and no longer collapses into a corner.
- Login flow: the login page no longer issues a second unprefixed redirect during the login Server Action re-render; the form performs one navigation to the secret path. Framework redirects are re-thrown instead of being shown as a connection error. This addresses the transient page-load error after login on mobile.
- Service worker: static assets are network-first with cache fallback, old caches are removed on activation, and a page reloads once when a new worker takes over, preventing mixed old JS/CSS after an update.
- English UI: moved misplaced dictionary keys so the System resources card, add-admin note and notification labels are translated; certificate expiry dates use English dates/digits; update step titles, details and errors are translated; direct outbound detail and balancer labels are translated; outbound ping tabs and links have consistent spacing.
- CDN monitor: the Cloudflare guide ordered list is aligned with its paragraph and has breathing room in both RTL and LTR.
- Toast notifications and the mobile notification panel are positioned below the header.
- Collapsible cards now have an explicit open/close affordance and pointer cursor (Tunnel CDN card and all details/summary cards).
- Psiphon/Tor balancer cards, Outbounds cards and the account avatar use the neutral/violet palette instead of the old indigo palette.
- Persian menu labels: Outbounds → «اوتباندها» and Routing → «روتینگ» (also used as page titles).
- Clear events now also deletes /tmp/winnet-*.log* and /var/log/winnet-tunnel log files, then rotates/vacuums journald archives so the Xray log is emptied as well. The confirmation text says server logs will be removed.
- Account: added a Show QR code button next to Copy key for 2FA setup. The QR is generated locally in the browser (no secret leaves the panel).

### Verification
- `tsc --noEmit`, `eslint .`, `next build` and `vitest run` pass (tests include QR round-trip/RS verification and clean-IP settings validation).
