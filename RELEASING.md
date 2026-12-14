# Releasing

Nothing is released yet. A release is made by the maintainer, or by an agent the maintainer has asked to release.

1. Set the same version in `manifest.json` and `package.json`, add it to `versions.json` with its `minAppVersion`, and move the `[Unreleased]` notes in `CHANGELOG.md` under the new version and date.
2. Run `./scripts/check.sh` and merge the change through a pull request.
3. From a clean checkout of `main`, tag the merge commit with exactly the manifest version, without a `v`, build, and create the GitHub release with `main.js`, `manifest.json` and `styles.css` as assets.
4. Run `./scripts/check.sh --release`.

A published version stays as it is; a fix gets a new version. The repository is private; making it public and submitting to the community catalog are the maintainer's decisions.
