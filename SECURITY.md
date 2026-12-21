# Security

## Reporting

Please do not describe a suspected vulnerability in a public issue. Use the **Report a vulnerability** button on the repository's Security tab. If it is not there, open an issue that asks for a private contact and gives no details. Never include real vault data.

## Design

- **Vault:** AES-256-GCM with a random salt and IV for every save. The key comes from the master password through PBKDF2-SHA-256, with 250,000 iterations by default. The app can raise a vault to 600,000, but this is switched off for now. It needs explicit confirmation because it cannot be undone: afterwards, only app versions that support it can open the vault.
- **Passkey unlock:** the WebAuthn PRF output is run through HKDF to make a key that wraps the master password.
- **Attachments:** see [docs/ATTACHMENTS.md](docs/ATTACHMENTS.md).
- **Randomness:** Web Crypto only, with rejection sampling.
- **Network:** the page makes no request except to its own site and the sync server. A content security policy enforces this. There are no outside icons, fonts, scripts or analytics.
- **Logging:** the app and the Worker log nothing. A lint rule and a test keep it that way.

## Sync

- Only the encrypted vault is uploaded. The server refuses anything that is not in the encrypted format.
- A save must name the version it replaces. If another device saved first, the server refuses and the app merges, then tries again.
- Merging is three-way, against the last version both sides shared. An entry disappears only if one side deleted it and the other left it alone. If both sides changed the same value, both versions are kept.
- A sync that would delete more than half of the vault asks first.
- A copy with weaker encryption never replaces a strengthened one.
- If the server goes back to an older version, nothing counts as deleted.
- A vault with a different master password never replaces the cloud copy.
- The app keeps an encrypted copy of the vault from before sync last changed it.
- Session tokens are stored hashed. Disconnecting ends the session on the server.

## Sensitive actions

Showing or copying BitLocker keys, MFA recovery codes, API secrets, backup passwords and signing key passwords needs the master password or passkey again if the last sign-in was more than two minutes ago. So do editing those entries, exporting, downloading files, setting up a passkey and connecting sync.

## BitLocker keys

The app stores recovery passwords that Windows created. It checks their format to catch typing mistakes. It never generates them, and a valid format does not prove that a key unlocks a drive.
