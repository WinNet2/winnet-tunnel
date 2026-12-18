## WinNet Tunnel 1.3.0

### Added
- Bilingual panel UI: Persian (RTL) and English (LTR), with a language picker on the login page stored in the database.
- Redesigned login page with a product/feature showcase; new responsive app shell with a mobile bottom tab bar and a swipe-style “More” sheet.
- Installable web app (PWA): manifest, app icons, standalone display, safe-area aware mobile layout and a static-asset service worker; install button when the browser offers it.
- Protocol latency evaluation v2: one warm-up request + three HTTP/1.1 samples, median used for comparison, health separated from latency.
- Protocol auto-switch confirmation is now round-based: a changing best candidate no longer resets the streak. Switch after 3 consecutive qualifying rounds (1 when the current protocol is down). The baseline comes from actual tunnel traffic when no protocol was pinned.
- Protocol monitor UI shows median latency labels and the decision reason; protocol descriptions mention the new measurement method.

### Fixed
- In-panel panel update failed at build: `NODE_ENV=production` from the service caused `npm ci` to skip devDependencies (typescript/tailwind/next build tooling). Dependency install and build now run with NODE_ENV unset and `--include=dev`.
- Update failures now show the real reason: last 25 lines of the npm/build log (exit code + line tail) are stored in the step detail and the error box; error badge is red.
- Telegram bot now only accepts the admin's private chat: positive numeric user ID or @username is verified with Telegram `getChat` and stored as the numeric chat ID. Groups, channels and negative IDs are rejected; callback buttons additionally require a private chat and the matching user.
- Removed the duplicate “send these levels to Telegram” filter; Telegram notification types now follow the per-type notification settings (panel/Telegram toggles).
- Backup upload label no longer says “(from Telegram)”; helper text updated too.
- Removed stale module-level translated labels so switching language applies immediately everywhere.

### Verification
- `tsc --noEmit`, `eslint .`, `next build`, `vitest run` (24 tests) all pass.
