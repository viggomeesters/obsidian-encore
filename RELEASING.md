# Releasing

A release is made by the maintainer, or by an agent the maintainer has asked to release. GitHub Actions is not used for now, so a release is made locally with `scripts/release-local.sh`.

1. Set the same version in `manifest.json` and `package.json` (and so in `package-lock.json`), add it to `versions.json` with its `minAppVersion`, and move the `[Unreleased]` notes in `CHANGELOG.md` under the new version and date.
2. Run `./scripts/check.sh` and merge the change through a pull request.
3. Release from `main`; see [Without GitHub Actions](#without-github-actions). The tag is exactly the manifest version, without a `v`.

A published version stays as it is; a fix gets a new version. Making the repository public and submitting to the community catalog are the maintainer's decisions.

## Without GitHub Actions

```bash
./scripts/release-local.sh 0.1.0 --dry-run   # everything except tagging and publishing
./scripts/release-local.sh 0.1.0
```

It clones `origin/main` into `~/.cache/obsidian-encore/release/`, checks that `manifest.json` has that version and `CHANGELOG.md` a section for it, runs `scripts/check.sh`, writes `SHA256SUMS.txt`, tags and pushes the tag, creates the release with `main.js`, `manifest.json`, `styles.css` and `SHA256SUMS.txt` as assets and the changelog section, the commit and the checksums as notes, and reads it back with `scripts/check.sh --release`. Nothing from your working tree is published. If publishing fails after the tag was pushed, the script removes the tag and any draft again, so you can simply run it again. It never removes a release that is already public, or one whose state it cannot read; once the release exists, a later problem gets a new version.

Verify the assets: `sha256sum -c SHA256SUMS.txt` (or `shasum -a 256 -c`) in a folder with the downloaded files. The script does this itself after publishing.
