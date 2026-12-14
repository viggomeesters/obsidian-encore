# Contributing

Thanks for helping. Open an issue first for anything larger than a small fix, so we can agree on the approach.

## Check

One command runs everything a change must pass: the manifest and version rules, the build, the tests and the official Obsidian lint.

```bash
npm ci
./scripts/check.sh
```

Enable the pre-push hook once per clone so the check runs before every push:

```bash
git config core.hooksPath .githooks
```

There is no hosted CI for now: a pull request merges on a green local run of `./scripts/check.sh`, stated in the pull request.

## Data

Never commit your own listening history. Tests, fixtures and screenshots use made-up artists and titles only. The screenshots are made from `test/fixtures/`; see [docs/screenshots.md](docs/screenshots.md).
