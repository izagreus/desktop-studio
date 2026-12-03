# SignPath Foundation application (draft answers)

Form: https://signpath.org/apply . Hassan fills it in and submits it himself (it has his e-mail and declarations).

- **Project name:** Desktop Studio
- **Repository:** https://github.com/izagreus/desktop-studio
- **Homepage / download page:** https://izagreus.github.io/desktop-studio/
- **Licence:** MIT (OSI approved), file `LICENSE`. No proprietary parts.
- **What it does:** A free Windows app that sorts the real desktop icons into styled glass groups, with optional widgets
  (clock, calendar, weather), a notch/island and wallpapers. It only changes icon positions; it never moves, renames or
  deletes files.
- **What should be signed:** the NSIS installer `Desktop.Studio_<version>_x64-setup.exe`.
- **Build system:** GitHub Actions, `.github/workflows/release.yml` (windows-latest, `npx tauri build`).
- **Code signing policy page:** https://izagreus.github.io/desktop-studio/signing.html
- **Releases so far:** v0.1.0 to v0.1.12 on GitHub; also submitted to the Microsoft Store.
- **Team:** izagreus (only committer and approver). MFA must be on for GitHub and SignPath.

After acceptance, in SignPath: project slug `desktop-studio`, artifact configuration `installer` (a single PE file),
signing policy `release-signing`, trusted build system GitHub.com linked to this repository. Then add the repository
secret `SIGNPATH_API_TOKEN` and the variable `SIGNPATH_ORGANIZATION_ID`.
