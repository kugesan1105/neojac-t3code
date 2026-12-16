# Releasing neojac-t3code

[`release-neojac.yml`](../../.github/workflows/release-neojac.yml) builds the desktop app for Windows
and Linux on x64 and for macOS on Apple Silicon, and publishes one GitHub release, tagged `v<version>`, in this
repository. Other architectures and launch checks were left out to keep a release fast; an Intel macOS build runs
under Rosetta on GitHub's Mac runners and times out. Upstream's
`release.yml` does not run here.

## Cut a release

1. Actions → **Release neojac-t3code** → **Run workflow** on the branch to ship.
2. Enter a version higher than the last release, such as `0.2.0`.

Installed apps update from this repository's latest release, so a version must only go up. The release carries
the installers, the updater manifests (`latest*.yml`, blockmaps), the CLI archives and `SHA256SUMS`.

## Runners

Every job uses GitHub-hosted standard runners.

## Signing

Each platform signs once all of its secrets exist, and ships unsigned until then. Add them under Settings →
Secrets and variables → Actions.

| Platform | Secrets                                                                                                                                                                                                                       | Variables                                   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| macOS    | `CSC_LINK` (base64 Developer ID Application .p12), `CSC_KEY_PASSWORD`, `APPLE_API_KEY` (.p8 contents), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, `MACOS_PROVISIONING_PROFILE` (base64)                                          | `APPLE_TEAM_ID`, `CLERK_PASSKEY_RP_DOMAINS` |
| Windows  | `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TRUSTED_SIGNING_ENDPOINT`, `AZURE_TRUSTED_SIGNING_ACCOUNT_NAME`, `AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE_NAME`, `AZURE_TRUSTED_SIGNING_PUBLISHER_NAME` |                                             |
| Linux    | none                                                                                                                                                                                                                          |                                             |

A signed macOS build also needs the provisioning profile for the app id `dev.neojac.t3code` and a passkey domain,
because the app is built with passkey entitlements. Windows signs only through Azure Trusted Signing; a `.pfx`
certificate is not supported by this pipeline.

Unsigned builds still install. macOS blocks the first launch until the user allows it in System Settings →
Privacy & Security; Windows SmartScreen asks the user to choose "Run anyway".
