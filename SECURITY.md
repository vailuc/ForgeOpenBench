# Security Policy

## Reporting a Vulnerability

Please report vulnerabilities through GitHub's private vulnerability
reporting ("Report a vulnerability" on the Security tab of this
repository). This keeps the report private until a fix is available.

You can expect an acknowledgment within a few days. If the issue is
urgent and unacknowledged after a week, open a public issue asking for
contact — without including vulnerability details.

## Scope

Forge Open Bench is a local-first bench-instrument workbench: no
telemetry, no accounts, no cloud dependencies. Particularly in scope:

- the BLE/USB device bridges (input validation on device-controlled
  data paths),
- dependency vulnerabilities in the frontend/backend trees — please
  check open Dependabot alerts first,
- anything that could corrupt or exfiltrate a user's captured data.

Out of scope: vulnerabilities in upstream dependencies without a
demonstrated impact path through this project.
