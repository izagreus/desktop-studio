# Desktop Studio

**Desktop Studio** by Nezero Studio organizes your real Windows 10/11 desktop icons into glass groups, with widgets,
a notch, live wallpapers and one-click layouts. Your files are never moved, renamed or deleted.

## Download

- **Microsoft Store (recommended):** https://apps.microsoft.com/detail/9P6R2FS53653 (installs and updates through the Store)
- **Direct installer:** the newest `Desktop.Studio_<version>_x64-setup.exe` on the [Releases](https://github.com/izagreus/desktop-studio/releases/latest) page. Installed copies update themselves from this repository.
- **Website:** https://desktop.nezerostudio.com

Each release lists the SHA-256 of its installer. The installer is not Authenticode-signed yet, so Windows SmartScreen
may warn; updates are verified by the app with its own update signature before they install.

## What this repository is now

From December 2026, Desktop Studio is developed in a private repository. This public repository is the official
**distribution** point:

- **Releases**: installers, update signatures (`.sig`) and `latest.json`, which installed apps read to update.
  Old and new releases stay here; nothing is removed.
- **Documentation**: this README and the legal notices.
- **Historical source**: the source code of Desktop Studio up to and including **v0.1.39** stays here, with its full
  history and tags, under the MIT License (see [LICENSE](LICENSE)). That license keeps applying to those versions and
  to any copy or fork made from them.

New source code is not published here. Releases after v0.1.39 contain the app's installer only; the "Source code"
archives GitHub attaches automatically to a release contain this public repository, not the new private source.

## Licence

- **0.1.40 and later:** Copyright (c) 2026 Nezero Studio. All rights reserved. The app is free to use.
- **Up to 0.1.39:** MIT License, see [LICENSE](LICENSE). It covers the source code in this repository.

The libraries inside the app keep their own licences; they are listed in `THIRD-PARTY-NOTICES.txt`, installed with the app.

## Support and feedback

Use [Issues](https://github.com/izagreus/desktop-studio/issues) for bugs and ideas. In the app, **Settings > Save a
problem report** creates a file you can attach.

## Privacy

See the [privacy policy](https://desktop.nezerostudio.com/privacy.html).
