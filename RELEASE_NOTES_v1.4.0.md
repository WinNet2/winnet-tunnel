## WinNet Tunnel 1.4.0

### Redesign
- Reworked the whole panel in a shadcn/ui Blocks + Linear direction: neutral dark surfaces, violet accent, compact controls, new page headers, refined sidebar/topbar and consistent cards/inputs/buttons.
- Fixed document direction: the sidebar is on the right in Persian and on the left in English; margins, borders and mobile tab indicators use logical properties.
- Restored the original split login card (form + product showcase) and synced it with the new palette. It keeps password show/hide, TOTP and setup, and now has a language picker.
- Redesigned dashboard statistics and system resources (compact cards + horizontal meters) and restyled charts; service tabs are now underline tabs.
- Added a global notification bell to the app header: recent events and pending suggestions are available on every page, with unread count.

### Added
- English runtime translations for server-generated events and monitor evaluation notes (protocol/CDN/clean-IP evaluation, approval results, switching reasons and action notes).
- Clean-IP auto-switch now uses protocol-style evaluation: candidate IPs are measured with 1 warm-up + median of 3 HTTP/1.1 samples; a candidate must be at least 20% and 10 ms faster for 3 consecutive rounds (1 round when the current IP is down). Changing the winning candidate does not reset the confirmation streak; a 10-minute cooldown applies after a switch unless the IP is completely down.
- Persistent clean-IP last-switch status (manual or automatic, time, from → to, latency and evaluation sentence), including timestamps from older versions; the evaluation is also written to the event and Telegram notification.
- Ping test is merged into the found-IP table on the scanner page; results are sorted by lowest latency first.
- Telegram approval lifecycle: the suggestion message is deleted after approval, a single confirmation remains, the previous confirmation is deleted when a new one is sent, and replaced suggestions are deleted.
- Admin page now states that all admins have full access (use separate accounts with 2FA so each can be revoked independently).

### Fixed
- Language switch no longer shows the transient “This page couldn't load” screen: the choice is written to DB + cookie and the page reloads once without an RSC revalidation race.
- Telegram backup file names no longer have the `winnet-db-` prefix: `<IP>-<date>-<time>.sql.gz`. The caption shows `بکاپ دیتابیس WinNet - پورتال/بریج` and Tehran time with a Jalali date (e.g. `ساعت 12:30 - تاریخ 1405/09/26`); legacy backup names still restore.
- Clean-IP monitor no longer says “no automatic switch yet” after a real switch and its latency badge was removed.
- Finished and old failed update jobs are cleared; no persistent success/error card remains under the update card, the result stays in events.
- Removed the duplicate Telegram text message when a switch suggestion is published (the button message is the notification).

### Verification
- `tsc --noEmit`, `eslint .`, `next build` and `vitest run` (28 tests) pass.
