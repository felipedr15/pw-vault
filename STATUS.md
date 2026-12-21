# Status

Branch `feature/vault-phases-2-5`, based on the live commit `5a4ace5`. Local only: nothing here is pushed or deployed.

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
