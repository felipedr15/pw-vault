# Status

Phases 2 to 5 were released on 2026-12-21 and accepted by the owner the same day. The development milestone is closed.

## Release and acceptance

- **Released 2026-12-21:** the site first (pull request #2), then the sync Worker. The database schema did not change, and no stored vault was rewritten.
- **Automated testing, before release:**
  - 97 unit tests;
  - 11 browser suites, in light and dark themes from 320 to 1280 pixels wide;
  - update and rollback rehearsals with 39-entry synthetic vaults;
  - sync tests against a local Worker, including clients on the earlier release.
- **Automated testing, in production:** a smoke test with a throwaway synthetic vault, which never signed in to sync.
- **Physical Android testing, by the owner with synthetic data:** passkey registration, biometric unlock, Recovery Export and passkey replacement.
- **Owner acceptance in production, with real data: PASS.**
  - The installed Android app opens.
  - The restored vault is complete.
  - Biometric and master password unlock work, and so does sync between devices.
  - Recovery Export and the backup check pass.
  - The existing Android app stays in use; no new APK was needed.

These checks were done by the owner and are reported, not automated.

## Phase 2: credential management

- Nine entry types: login, BitLocker key, MFA recovery codes, API credential, software license, secure note, backup encryption, Wi-Fi network, and file or signing key.
- Encrypted attachments, favorites, tags, type and tag filters, and search that never looks inside secret fields.
- Spreadsheet import only adds entries. It no longer replaces existing ones.
- Restore asks before it replaces an entry that differs from the backup.

### Data compatibility

- Entries from earlier versions open unchanged and count as logins. Nothing is rewritten until the first save.
- That first save keeps the original encrypted vault under `password_vault_pre_v2_backup`.
- New data is held in optional properties. The previous release can open the vault and keeps them when it edits an entry.
- Backups without attachments keep the version 2 format. Backups with attachments are version 3, and the previous release can still restore their entries, without the files.

## Phase 3: generator

- Passwords of 8 to 64 characters with selectable character kinds, custom symbols, excluded characters and look-alike avoidance. Passphrases of 4 to 12 words from the EFF large wordlist. PINs of 4 to 12 digits that skip runs such as `1234`.
- Available on its own and inside every password field. A value can be saved straight into a new entry.
- Strength feedback and reuse detection run on the device only. Strength is an estimate and does not check for leaked passwords.

## Phase 4: security and synchronization

- Sync merges changes and never replaces a version it has not seen. Two open tabs no longer overwrite each other. See [SECURITY.md](SECURITY.md).
- Sensitive actions need a fresh sign-in. The vault also locks when a phone wakes after the timeout.
- **Check a backup** opens a backup and all of its files, compares it with the vault and changes nothing. Restore accepts a backup made with a different password.
- Website icons are drawn locally. A content security policy blocks outside scripts and connections.
- `xlsx` comes from its maintainer's own server, because the npm copy no longer gets fixes. `npm audit` reports nothing in code that ships to users.

## Phase 5: interface

- A dashboard shows weak, reused, old and expiring entries and entries that are not backed up. Each tile opens the list of affected entries.
- Separate pages for BitLocker keys (searchable by key ID), the generator, and security and settings.
- A side menu on wide screens and a bottom bar on phones. Every page is checked in light and dark themes from 320 to 1280 pixels wide.
- Dialogs keep keyboard focus and close with Escape. An automated WCAG 2.2 AA check finds no problems. It does not replace a test with a screen reader.
- The web app manifest has a fixed `id` equal to the previous implicit one, so installed apps stay the same app. It also adds shortcuts to the generator and the BitLocker page.
- `/.well-known/` no longer returns the app page. Verifying the Android app still needs the `assetlinks.json` file described in the [roadmap](ROADMAP.md).

## Release review

- Strengthening the encryption is switched off in normal builds until recovery and migration are proven in use. It cannot be undone, so where a build allows it, it needs two explicit confirmations and offers a backup first. It is confirmed on each device: until then, a device pauses sync and does not weaken the cloud copy.
- If the server is ever restored from an older copy, entries missing there are kept, not treated as deleted.
- Sync was tested against failures at every step: no connection, a lost answer, a full disk, and a damaged or cut-off cloud copy.

## Passkeys

- A failed passkey now says why: refused or not on this device, no PRF key from the phone or browser, or no longer matching the vault. Nothing changes, and the master password still works.
- **Replace passkey** in Settings sets up a new one. The existing one stays in use unless the new one works.
- New passkeys are named with the date, so they can be told apart in a passkey manager.

## Release order

1. Release the site and open it on every device, so that each one updates. Sync pauses.
2. Release the Worker. Sync starts again.

The Worker goes last because it refuses saves from the earlier app. The first sync after the update has no shared history yet, so an entry that differs between devices is kept twice, one marked "conflict copy", and an entry deleted on only one device comes back. The database schema is unchanged.

## Known limitations

- **Attachments do not sync.** Another device lists a synced entry's files but cannot open them until a backup that holds them is restored there. Backups carry the files. See [docs/ATTACHMENTS.md](docs/ATTACHMENTS.md).
- **Passkey unlock needs the WebAuthn PRF extension** in both the browser and the passkey provider. Where it is missing, the app says so and the master password still works.
- **The stronger encryption setting is not offered yet.** Vaults keep 250,000 PBKDF2 iterations.
- **Strength is an estimate.** Passwords are not checked against lists of leaked passwords.
- **The Android app shows the browser's address bar** until `assetlinks.json` is published.
- **Accessibility** is checked automatically against WCAG 2.2 AA in every theme and width. A full screen-reader review has not been done.
- **The first sync after this update** keeps differing entries twice and brings back entries deleted on only one device, as described under [Release order](#release-order).
