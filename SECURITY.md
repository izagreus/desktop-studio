# Security

## Reporting a problem

Please report security problems privately through GitHub: **Security > Report a vulnerability** on this repository
(private vulnerability reporting). Do not open a public issue for them. You will get an answer as soon as possible.

## Supported versions

Only the newest release receives fixes. The app updates itself (direct installer) or through the Microsoft Store.

## How updates are protected

- Installed apps read `https://github.com/izagreus/desktop-studio/releases/latest/download/latest.json`.
- Every update is signed with the Desktop Studio update key (minisign/Ed25519, key id `AB0B27242A60F632`). The app
  refuses an update whose signature does not match the public key built into it.
- Each release states the SHA-256 of its installer.
- The Microsoft Store version is updated only by the Store.
