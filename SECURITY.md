# Security

## Reporting

Please report a suspected vulnerability privately through GitHub's **Report a vulnerability** button, not in a public issue. Never include real vault data.

## Design

- **Vault:** AES-256-GCM with a random salt and IV for every save. The key comes from the master password through PBKDF2-SHA-256.
- **Passkey unlock:** the WebAuthn PRF output is run through HKDF to make a key that wraps the master password.
- **Attachments:** each file has its own random AES-256-GCM key, kept only inside the encrypted vault. The ciphertext is stored in IndexedDB, bound to the file's ID, and checked against a SHA-256 hash when opened.
- **Sync:** only the encrypted vault leaves the device. Attachments are not synchronized.
- **Randomness:** Web Crypto only.

## BitLocker keys

The app stores recovery passwords that Windows created. It checks their format to catch typing mistakes. It never generates them, and a valid format does not prove that a key unlocks a drive.
