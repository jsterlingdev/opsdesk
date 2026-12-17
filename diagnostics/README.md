# OpsDesk diagnostic utility

`opsdesk_diag.py` collects a **read-only** health snapshot of a Windows, macOS or Linux device and saves it as JSON. A technician then imports the file in OpsDesk under **Diagnostics → Import a report**. OpsDesk scores device health, raises alerts and can start remediation workflows from it.

## What it does and does not do

| Collects | Never touches |
| --- | --- |
| Device name, OS version and build, manufacturer, model, serial number, uptime | User files, documents, downloads |
| CPU model and load, memory, GPU, battery level | Browser history, cookies, saved passwords |
| Size and free space of local drives | Email, chat or any application data |
| Adapter names, IP and MAC addresses, link state | Credentials, tokens, environment variables, user accounts |
| DNS and HTTPS (TCP 443) reachability of **listed hosts only** | Any setting: nothing is installed, changed, deleted or restarted |
| *Optional* (`--include-software`): installed program names and versions | Network traffic other than the listed checks |

Before collecting anything, the tool prints exactly what it will read and which hosts it will contact, then asks for consent. Declining exits with code 3 and collects nothing. The report is only written to a local file. Nothing is uploaded.

## Requirements

- Python 3.10 or newer. Only the standard library is required.
- Optional: `pip install psutil` adds physical core count, CPU frequency and more accurate per-adapter data.
- On Windows, a few fields (manufacturer, model, serial, GPU, adapters) come from fixed, read-only PowerShell CIM queries. No administrator rights are needed.

## Windows quick start

```powershell
# 1. Check Python is installed (install from python.org or: winget install Python.Python.3.13)
python --version

# 2. Run with the interactive consent prompt; the report is saved in the current folder
python .\opsdesk_diag.py

# 3. Or non-interactively, e.g. from an RMM tool, writing to a known path
python .\opsdesk_diag.py --yes --output "$env:TEMP\opsdesk-report.json"
```

If PowerShell blocks scripts, that does not affect this tool: it is run by `python.exe`, not as a `.ps1` script.

## Options

| Flag | Meaning |
| --- | --- |
| `-y`, `--yes` | Give consent on the command line (for unattended runs the user has agreed to). |
| `-o`, `--output PATH` | Output file. `-` writes JSON to stdout and messages to stderr. Default: `opsdesk-diag-<host>-<time>.json`. |
| `--include-software` | Read the installed-programs list from the Windows registry (read-only keys). |
| `--no-network` | Skip DNS and connectivity checks. |
| `--check-host HOST` | Add a host to the check list (repeatable, max 10, must be a valid hostname). |
| `--timeout SECONDS` | Per-check network timeout, 0.2–30, default 3. |

Exit codes: `0` success, `2` invalid arguments, `3` consent declined.

## Output format

The JSON follows the `opsdesk.diagnostic/v1` schema, defined with Zod in [`src/lib/diagnostic-schema.ts`](../src/lib/diagnostic-schema.ts). OpsDesk rejects files that do not match, including any report whose `consent.granted` is not `true`. [`samples/sample-report.json`](samples/sample-report.json) is a synthetic example.

## Tests

```powershell
python -m unittest discover -s diagnostics/tests -t .
```

The tests mock the network and the consent prompt, check that declining collects nothing, that hostnames are validated before any lookup, and that the report contains no credential-like fields. A Vitest contract test (`tests/unit/diagnostic-contract.test.ts`) runs the real tool with `--no-network` and validates its output against the TypeScript schema, so the two sides cannot drift apart.
