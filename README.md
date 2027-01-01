# Local Ledger Beta · Windows

Self-hosted source beta. No professional security audit. Not financial advice. No investment suggestions, payments, transfers or trading. Read PRIVACY.md and NOTICES.md first. Keep the originals of all financial records.

## Screenshots

These examples use fictional records in the local Windows beta. Choose a screenshot to see it at full size.

[![Dark Overview with net worth, spending room and a monthly cash flow chart](screenshots/overview-dark-1440.png)](screenshots/overview-dark-1440.png)

[![Light Goals with three savings deadlines and a progress breakdown](screenshots/goals-light-1440.png)](screenshots/goals-light-1440.png)

| Overview on mobile | Goals on mobile |
| --- | --- |
| [![Light Overview on a phone](screenshots/overview-light-375.png)](screenshots/overview-light-375.png) | [![Dark Goals on a phone](screenshots/goals-dark-375.png)](screenshots/goals-dark-375.png) |

## Setup

Use a personal Windows 11 x64 account with PowerShell 7, Microsoft Edge, Node.js 24, pnpm 10 and Docker Desktop running Linux containers with Engine 28 or later. Keep localhost port 8443 available. Confirm your [Docker Desktop licence eligibility](https://docs.docker.com/subscription-billing/desktop-license/). On a low-memory machine close other work and allow extra time for the local build.

1. Download and review this source on a clean PC. From the project folder run `pwsh -NoProfile -File .\Setup.ps1 -CheckOnly`. When the prerequisites pass run `pwsh -NoProfile -File .\Setup.ps1`. No checks require device encryption or USB storage.
2. Review the local storage, package download and Windows trust details. Type INSTALL only if you accept. Offline setup requires the entire dependency cache and local images in advance. No cloud model or subscription is needed.
3. Allow the local synthetic recovery rehearsal to finish. The installer checks an isolated database, a bad receipt, a fresh restore, device login and a separate empty profile before creating the shortcut and scheduled jobs. Keep the installation directory in place.
4. Open the desktop shortcut, go to Connections & Settings and review Start personal records. This action requires your confirmation. Start with no accounts or balances. Enter only records you can verify. Review aliases, dates, every row, and reconciliation totals before confirming an import. The generic layouts are examples, not certified bank exports.
5. Use the account menu to close the workspace. Lock Windows when leaving the computer.

## Operations

From the installation folder run `pwsh -NoProfile -File scripts/home.ps1 -Instance personal -Action Status`. Substitute Verify, Backup, Drill or Stop as needed. The drill uses a new PostgreSQL volume and preserves the encrypted original. Check for security.restore_verified. A failure means preserve the existing files and investigate before entering records. Never initialise over an older profile. A backup key must stay separate from any exported archive.

No prebuilt executable is distributed. For local packaging only, Package.ps1 requires a clean repository with no remotes. Use the executable's --verify flag to check its payload without starting installation. This is an unsigned engineering build. Do not bypass SmartScreen, certificate warnings or system policy. There is no automatic public updater.

## License

Local Ledger Beta is licensed under the [MIT License](LICENSE). Keep the copyright and permission notice with copies or substantial portions of the software. Bundled fonts and third-party packages retain their own licences. See [third-party notices](NOTICES.md).
