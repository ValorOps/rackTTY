# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

**Status:** Vormux has applied to the SignPath Foundation. Until the application is approved, Windows releases are not signed, and Windows SmartScreen warns the first time you run the installer. This page will say so when signed releases begin. The macOS build is not covered by SignPath and is not signed or notarized yet.

## What gets signed

Only the Windows installers (`.exe` and `.msi`) and the Vormux program inside them, built from the source code in this repository. Nothing built elsewhere and no third-party program is signed with this certificate.

Signed builds come only from the [Release workflow](.github/workflows/release.yml), which runs on GitHub-hosted runners when a version tag is pushed. Each release is approved by hand before it is signed.

## Team roles

- Committers and reviewers: [Dillan Valor (DillanValor)](https://github.com/DillanValor)
- Approvers: [Dillan Valor (DillanValor)](https://github.com/DillanValor)

Changes from anyone outside this list come in as pull requests and are reviewed by a committer before they are merged. Everyone in these roles must use multi-factor authentication on GitHub and SignPath.

## Privacy policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

Vormux has no telemetry, analytics or update checks. The only network connections it makes are the ones you start yourself: SSH sessions to hosts you add, and links you choose to open in your browser (such as "Report a problem", which opens GitHub). Settings, hosts, notes and saved workspaces stay on your computer.

## Uninstalling

On Windows, remove Vormux from **Settings > Apps > Installed apps** (or **Add or remove programs**). On macOS, move Vormux from Applications to the Trash.
