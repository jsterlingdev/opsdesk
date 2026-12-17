export interface SeedArticle {
  slug: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  body: string;
}

export const SEED_ARTICLES: SeedArticle[] = [
  {
    slug: "dns-resolution-failures-windows",
    title: "Troubleshooting DNS resolution failures on Windows",
    category: "Networking",
    tags: ["dns", "windows", "network", "nxdomain", "ipconfig", "nslookup"],
    summary: "Work out whether a 'site can't be reached' error is DNS, routing or the site itself, and fix the common client-side causes.",
    body: `## Symptoms
- Browser shows \`DNS_PROBE_FINISHED_NXDOMAIN\` or "server IP address could not be found".
- Internal names (e.g. \`intranet.corp.local\`) fail while public sites work, or the reverse.
- \`ping hostname\` fails but \`ping 10.0.0.25\` succeeds.

## 1. Separate DNS from connectivity
1. \`ping 1.1.1.1\` — if this fails, it is not a DNS problem. Go to the network connectivity article.
2. \`nslookup intranet.corp.local\` — note **which server** answered.
3. \`nslookup intranet.corp.local 10.0.0.10\` — query the domain DNS server directly.

If step 3 works but step 2 does not, the client is using the wrong resolver.

## 2. Check which resolvers the client uses
\`\`\`powershell
Get-DnsClientServerAddress -AddressFamily IPv4 | Where-Object ServerAddresses
ipconfig /all
\`\`\`
Common causes:
- **VPN disconnected**: internal zones are only reachable through the tunnel.
- **Static DNS left on the adapter** (often 8.8.8.8 from home troubleshooting): public resolvers cannot answer internal zones.
- **Wrong adapter priority**: a virtual adapter (Hyper-V, WSL, VirtualBox) with its own DNS ranks above Wi-Fi/Ethernet.

## 3. Clear stale cache
\`\`\`powershell
ipconfig /flushdns
Clear-DnsClientCache
\`\`\`
A record changed recently (server migration, new load balancer) will keep resolving to the old address until the TTL expires or the cache is cleared.

## 4. Check the hosts file
Open \`C:\\Windows\\System32\\drivers\\etc\\hosts\`. Any line for the failing name overrides DNS. Remove stale entries (requires admin).

## 5. Server-side checks (technician with DNS access)
- Confirm the record exists in the zone and has the expected IP.
- For split-horizon setups, confirm the record exists in the **internal** view.
- Check the DNS server event log for zone transfer or replication errors.

## When to escalate
Multiple users on the same site fail to resolve internal names → likely a DNS server or DHCP scope option problem. Escalate to Network as a **high** priority incident.`,
  },
  {
    slug: "dhcp-and-tcpip-fundamentals",
    title: "DHCP and TCP/IP fundamentals for support technicians",
    category: "Networking",
    tags: ["dhcp", "tcp/ip", "apipa", "subnet", "gateway", "network"],
    summary: "How a Windows client gets an address, what 169.254.x.x means, and the five values to check on every network ticket.",
    body: `## The five values that matter
Run \`ipconfig /all\` and read, for the active adapter:
| Value | Healthy example | What wrong looks like |
|---|---|---|
| IPv4 address | 10.20.4.57 | 169.254.x.x (APIPA) |
| Subnet mask | 255.255.252.0 | Mismatch with other devices on the VLAN |
| Default gateway | 10.20.4.1 | Blank |
| DNS servers | 10.0.0.10, 10.0.0.11 | Public resolvers only, or blank |
| DHCP enabled / lease | Yes, lease obtained today | Lease expired, or static config on a DHCP network |

## DHCP in four packets (DORA)
1. **Discover** — the client broadcasts asking for an address.
2. **Offer** — a DHCP server offers one.
3. **Request** — the client asks for that specific offer.
4. **Acknowledge** — the server confirms and the lease starts.

If no offer arrives, Windows self-assigns **169.254.x.x** (APIPA). The client can then only talk to other APIPA devices.

## Fixing a 169.254 address
1. Check the physical link: cable, dock, switch port light, Wi-Fi connected to the right SSID.
2. \`ipconfig /release\` then \`ipconfig /renew\`.
3. If renew times out: the scope may be exhausted, the port may be on the wrong VLAN, or a DHCP relay (IP helper) is missing on that VLAN. Check from another device on the same port.
4. On the server: check free addresses in the scope and look for a rogue DHCP server (\`Get-DhcpServerv4Lease\`, or a packet capture showing two different offering servers).

## Quick connectivity ladder
\`ping 127.0.0.1\` (stack) → \`ping <own IP>\` (adapter) → \`ping <gateway>\` (LAN) → \`ping 1.1.1.1\` (internet routing) → \`nslookup example.com\` (DNS). The first failing rung tells you where to look.`,
  },
  {
    slug: "vpn-connection-troubleshooting",
    title: "VPN won't connect or connects with no access",
    category: "Networking",
    tags: ["vpn", "remote work", "mfa", "split tunnel", "network"],
    summary: "Step-by-step checks for VPN clients that fail to connect, drop repeatedly, or connect but cannot reach internal resources.",
    body: `## First, classify the failure
- **Cannot connect at all** — authentication, certificate, client or network path problem.
- **Connects, then drops every few minutes** — unstable home network, MTU, or idle timeout.
- **Connected but nothing internal works** — DNS or routing through the tunnel.

## Cannot connect
1. Confirm the user's account is not locked and their MFA method works (see the account lockout article).
2. Check the client's error text. Certificate errors usually mean the device certificate expired or the system clock is wrong — check the clock first.
3. Test the home connection: can the user open a public website? Hotel and guest Wi-Fi often block VPN ports (UDP 500/4500, or the vendor port). Try a phone hotspot to confirm.
4. Reinstall or update the VPN client if the version is older than the supported baseline.

## Connects then drops
- Ask whether the drops line up with the Wi-Fi signal or with other devices streaming.
- Ask the user to test on Ethernet if possible.
- Lower MTU on the virtual adapter only if the vendor documents it; fragmented packets cause drops on some ISPs.

## Connected, no access
1. \`ipconfig /all\` — the VPN adapter should have an address and internal DNS servers.
2. \`nslookup intranet.corp.local\` — if this fails, the client is resolving through the home router. Check the VPN profile's DNS settings.
3. \`route print\` — for split-tunnel profiles, confirm internal subnets are routed through the VPN adapter.
4. A home network that uses the same private range as the office (e.g. both 192.168.1.0/24) causes routing conflicts. The user can change the home router's range, or IT can push more specific routes.

## Escalate when
Several remote users fail at once → VPN concentrator, certificate or identity provider outage. Raise a **critical** incident.`,
  },
  {
    slug: "network-connectivity-checklist",
    title: "No network connectivity: a structured checklist",
    category: "Networking",
    tags: ["network", "wifi", "ethernet", "connectivity", "troubleshooting"],
    summary: "A bottom-up checklist from physical link to application for 'the internet is down' tickets.",
    body: `Work from the bottom of the stack up. Stop at the first failure.

1. **Scope** — Is it one user, one room, one site, or everyone? Check the dashboard for related open tickets before touching the device.
2. **Physical / wireless link** — Cable seated, link lights on, dock firmware current. For Wi-Fi: correct SSID, signal strength, airplane mode off, and the adapter not disabled.
3. **Address** — \`ipconfig\`: a 169.254.x.x address means DHCP failed (see the DHCP article).
4. **Gateway** — \`ping\` the default gateway. Failure points at the LAN, VLAN or wireless controller.
5. **Routing** — \`ping 1.1.1.1\` and \`tracert 1.1.1.1\`. Note the last hop that answers.
6. **DNS** — \`nslookup example.com\`. If IPs work but names do not, see the DNS article.
7. **Proxy / security software** — Check for a PAC file or proxy setting, and whether endpoint protection is blocking the browser.
8. **Application** — If only one app or site fails, it is not a network outage. Check that service's status page.

## Reset commands (use in order, test after each)
\`\`\`powershell
ipconfig /release; ipconfig /renew
ipconfig /flushdns
netsh winsock reset      # requires restart
netsh int ip reset       # requires restart
\`\`\`
Document every step you tried in the ticket so the next technician does not repeat it.`,
  },
  {
    slug: "slow-windows-pc-performance",
    title: "Slow Windows 10/11 computer: diagnosing performance problems",
    category: "Windows",
    tags: ["windows", "performance", "slow", "laptop", "boot", "startup", "memory"],
    summary: "Identify whether CPU, memory, disk or startup load is the bottleneck, and fix it without reimaging.",
    body: `## Gather evidence before changing anything
- Ask **when** it is slow: at sign-in, all day, or when a specific app is open.
- Import an OpsDesk diagnostic report for the device. It shows CPU and memory load, free disk space and uptime in one place.
- Open **Task Manager → Performance** and **Resource Monitor** while the slowness is happening.

## CPU constantly high
- Sort Task Manager by CPU. Common culprits: Windows Update (\`TiWorker.exe\`), search indexing, antivirus full scans, browser tabs, and sync clients re-uploading large folders.
- If a single process sits at 100% of one core, update or reinstall that application.

## Memory pressure
- Memory "In use" above ~85% with a large "Committed" value means the machine is paging. 8 GB is the practical minimum for Office plus Teams plus a browser.
- Close or replace memory-heavy apps; if usage is legitimate, request a RAM upgrade through the asset record.

## Disk
- Free space under 10% hurts performance and blocks updates. Run **Storage Sense** or \`cleanmgr /sageset:1\`, clear \`%TEMP%\`, and check for large \`Downloads\` folders (with the user's permission).
- Active time pinned at 100% on a spinning disk → replace with an SSD. On an SSD, check SMART health (\`Get-PhysicalDisk | Get-StorageReliabilityCounter\`).

## Startup load
- Task Manager → **Startup apps**: disable anything with "High" impact that the user does not need at sign-in.
- Uptime longer than 14 days: restart. Pending updates and memory leaks accumulate.

## Last resort
Run \`sfc /scannow\` and \`DISM /Online /Cleanup-Image /RestoreHealth\` to repair system files, then consider an in-place upgrade before a full reimage.`,
  },
  {
    slug: "windows-update-failures",
    title: "Windows Update fails or is stuck",
    category: "Windows",
    tags: ["windows", "windows update", "patching", "0x80070002", "dism"],
    summary: "Reset Windows Update components and resolve the most common error codes.",
    body: `## Check the basics
1. At least 20 GB free on the system drive.
2. Correct date, time and time zone.
3. The device can reach the update source (WSUS, Intune/Windows Update for Business, or Microsoft directly).

## Read the error
\`Settings → Windows Update → Update history\` shows the KB number and error code. Typical codes:
| Code | Meaning | Action |
|---|---|---|
| 0x80070002 / 0x80070003 | Files missing from the update cache | Reset components (below) |
| 0x800f081f | Component store corruption | \`DISM /RestoreHealth\` |
| 0x80240034 | Download failed | Check proxy/firewall, retry |
| 0x80070070 | Not enough disk space | Free space, retry |

## Reset components (elevated PowerShell)
\`\`\`powershell
Stop-Service wuauserv, bits, cryptsvc -Force
Rename-Item C:\\Windows\\SoftwareDistribution SoftwareDistribution.old
Rename-Item C:\\Windows\\System32\\catroot2 catroot2.old
Start-Service wuauserv, bits, cryptsvc
\`\`\`
Then run \`DISM /Online /Cleanup-Image /RestoreHealth\` followed by \`sfc /scannow\`, restart, and retry the update.

Record the KB and error code in the ticket. If several devices fail on the same KB, escalate to the patching owner rather than fixing each device individually.`,
  },
  {
    slug: "microsoft-365-sign-in-problems",
    title: "Microsoft 365 sign-in problems",
    category: "Microsoft 365",
    tags: ["microsoft 365", "entra id", "sign-in", "password", "mfa", "conditional access"],
    summary: "Resolve the most common Microsoft 365 sign-in failures: wrong account, expired password, MFA, Conditional Access and token cache issues.",
    body: `## Gather the exact message
Ask for a screenshot. The error code (e.g. **AADSTS50126**, **AADSTS50076**, **AADSTS53003**) tells you most of what you need.

| Code | Meaning | Typical fix |
|---|---|---|
| AADSTS50126 | Wrong username or password | Confirm UPN (often first.last@company.com, not an alias); reset password if needed |
| AADSTS50053 | Account locked (smart lockout) | Wait out lockout or unlock; check for a device with an old saved password |
| AADSTS50076 / 50079 | MFA required / registration required | Guide user through MFA, or register a method |
| AADSTS53003 | Blocked by Conditional Access | Check the sign-in log for which policy failed (device compliance, location) |
| AADSTS700016 | App not found in tenant | Wrong tenant or app misconfiguration — escalate |

## Check the sign-in log
Entra admin center → **Users → Sign-in logs**, filter by user. The **Conditional Access** tab shows which policy blocked the sign-in and why (e.g. device not compliant, sign-in from a blocked country).

## Client-side fixes
- **Wrong account cached**: Windows → Settings → Accounts → Access work or school → disconnect stale entries. In Office apps: File → Account → Sign out, then sign in.
- **Token loop / keeps prompting**: close all Office apps, clear credentials in **Credential Manager** for entries starting with \`MicrosoftOffice\`, and sign in again.
- **Browser**: try a private window to rule out a cached session for a different tenant.

## Security note
Several failed sign-ins from unfamiliar locations followed by a successful one is a possible account compromise. Do not just reset the password — follow the security incident article.`,
  },
  {
    slug: "outlook-not-syncing",
    title: "Outlook not syncing or stuck on 'Trying to connect'",
    category: "Microsoft 365",
    tags: ["outlook", "exchange online", "email", "ost", "profile"],
    summary: "Fix Outlook desktop clients that do not send or receive, show disconnected, or have a corrupt cache.",
    body: `## Confirm the scope
- Does Outlook on the web (outlook.office.com) work? If yes, the mailbox is fine and the issue is the desktop client.
- Is it one user or many? Many users → check the Microsoft 365 service health dashboard first.

## Desktop client steps
1. Check the status bar: "Working offline" → **Send/Receive → Work Offline** to toggle back.
2. Restart Outlook in safe mode: \`outlook.exe /safe\`. If it works, disable add-ins one by one (File → Options → Add-ins).
3. Run **Microsoft Support and Recovery Assistant** for Outlook connectivity.
4. Rebuild the cache: close Outlook, rename the \`.ost\` file in \`%LOCALAPPDATA%\\Microsoft\\Outlook\`, reopen. The mailbox resynchronizes from the server.
5. Create a new profile: Control Panel → Mail → Show Profiles → Add, then set it as default.

## Mailbox full
A mailbox at quota stops sending, then receiving. Check size in the Exchange admin center; enable archiving or ask the user to clear large attachments.

## Shared mailboxes
Auto-mapped shared mailboxes that are very large slow down the whole profile. Consider removing auto-mapping and adding the mailbox as a separate account.`,
  },
  {
    slug: "teams-audio-video-issues",
    title: "Microsoft Teams: audio, video and sign-in issues",
    category: "Microsoft 365",
    tags: ["teams", "audio", "video", "camera", "microphone", "cache", "blank window"],
    summary: "Fix microphone, camera and 'can't sign in' problems in the Teams desktop client.",
    body: `## Audio and video
1. In Teams: **Settings → Devices** — select the correct speaker, microphone and camera, then **Make a test call**.
2. Windows privacy settings: **Settings → Privacy & security → Microphone / Camera** — allow desktop apps.
3. Docking stations and headsets often register several audio devices. Pick the headset explicitly instead of "Default".
4. A camera light that stays off usually means another app (Zoom, a browser tab) is holding it. Close other apps.
5. Update headset firmware and the dock driver; check Device Manager for disabled devices.

## Clear the Teams cache
Quit Teams fully (system tray → Quit), then:
\`\`\`powershell
Remove-Item "$env:LOCALAPPDATA\\Packages\\MSTeams_8wekyb3d8bbwe\\LocalCache\\Microsoft\\MSTeams" -Recurse -Force
\`\`\`
Restart Teams and sign in. Clearing the cache resolves most blank-window, stuck-loading and sign-in loop problems.

## Call quality
Ask the user for the time of the bad call. Admins can open the **Call Quality Dashboard** or the user's call analytics in the Teams admin center; packet loss and jitter on the user's network leg point to home Wi-Fi rather than Teams.`,
  },
  {
    slug: "printer-troubleshooting",
    title: "Printer offline, jobs stuck, or printing garbage",
    category: "Hardware",
    tags: ["printer", "print spooler", "driver", "offline", "hardware"],
    summary: "Clear stuck print queues, bring offline printers back, and fix driver-related output problems.",
    body: `## Is it the printer or the computer?
- Print a **configuration page** from the printer's own panel. If that fails, it is a printer hardware or consumables problem (paper, toner, jam, error code on the panel).
- Try printing from a second computer. If that works, the problem is on the first client.

## Printer shows "Offline"
1. Check the printer has a network connection and the expected IP (configuration page).
2. On the client: Settings → Printers → printer → **Printer properties → Ports**. Confirm the port points at the current IP or hostname. Printers on DHCP without a reservation change address and go "offline".
3. Disable **SNMP status enabled** on the port if the printer's SNMP community differs; Windows then marks it offline incorrectly.

## Jobs stuck in the queue
\`\`\`powershell
Stop-Service spooler -Force
Remove-Item C:\\Windows\\System32\\spool\\PRINTERS\\* -Force
Start-Service spooler
\`\`\`
Restart the print server's spooler instead if every user on that queue is affected.

## Garbage characters or wrong formatting
This is almost always a driver mismatch. Remove the printer, remove the driver package from **Print Management → Drivers**, and reinstall using the manufacturer's universal PCL6 driver.

## Consumables and hardware faults
Log maintenance on the printer's asset record (toner changes, fuser replacements) so repeat failures show up in its history.`,
  },
  {
    slug: "pc-hardware-diagnostics",
    title: "PC hardware diagnostics: disks, memory, overheating",
    category: "Hardware",
    tags: ["hardware", "overheating", "shutdown", "bsod", "smart", "monitor", "dock"],
    summary: "Identify failing disks, bad memory and thermal problems before they cause data loss.",
    body: `## Disk health
- \`Get-PhysicalDisk | Select FriendlyName, MediaType, HealthStatus, OperationalStatus\`
- \`Get-PhysicalDisk | Get-StorageReliabilityCounter | Select Temperature, Wear, ReadErrorsTotal\`
- Any **HealthStatus** other than Healthy, rising read errors, or SSD wear above 90% → back up the user's data and schedule a replacement. Log it in the asset's maintenance history.

## Memory
- Random blue screens with different stop codes, application crashes and corrupt files point at RAM.
- Run **Windows Memory Diagnostic** (\`mdsched.exe\`) or the vendor's preboot diagnostics (Dell ePSA, HP PC Hardware Diagnostics, Lenovo Diagnostics).

## Blue screens
- Note the stop code. \`Get-WinEvent -LogName System | Where-Object Id -eq 1001\` lists BugCheck events.
- The same stop code naming a driver (\`nvlddmkm.sys\`, \`rtwlane.sys\`) → update or roll back that driver.

## Overheating and fans
- Sudden shutdowns under load, loud fans, and CPU clock throttling indicate thermal issues.
- Check vents for dust, confirm the laptop is not used on soft surfaces, and update BIOS/firmware (vendors often adjust fan curves).

## Warranty
Check the warranty date on the asset record before ordering parts. In-warranty repairs should go through the vendor.`,
  },
  {
    slug: "remote-desktop-support",
    title: "Remote desktop support: connecting safely to user devices",
    category: "Remote Support",
    tags: ["remote desktop", "rdp", "quick assist", "remote support", "security"],
    summary: "Choose the right remote tool, connect safely, and troubleshoot RDP connection failures.",
    body: `## Choosing a tool
| Situation | Tool |
|---|---|
| Helping a signed-in user, they need to see what you do | Quick Assist or the approved remote support tool |
| Administering a server or a device with no user present | RDP over VPN or through a bastion/RD Gateway |
| Device is offline or won't boot | Not remote — arrange hands-on or a loaner |

## Safe practice
- **Verify identity before connecting.** Call the user back on a number from the directory, not a number in the ticket. Attackers impersonate both users and IT.
- Tell the user what you are going to do and get consent before taking control.
- Never ask the user for their password. If you need elevation, use your own admin account or LAPS.
- Disconnect at the end and note the session in the ticket.

## RDP won't connect
1. \`Test-NetConnection server01 -Port 3389\` — if this fails, it is network or firewall.
2. Confirm Remote Desktop is enabled and the user is in the **Remote Desktop Users** group.
3. "An authentication error has occurred" with CredSSP → patch level mismatch between client and server. Update both; do not weaken the policy.
4. Never expose RDP directly to the internet. Use VPN or an RD Gateway with MFA.`,
  },
  {
    slug: "account-lockout-resolution",
    title: "Account lockouts: unlocking and finding the source",
    category: "Identity & Security",
    tags: ["account lockout", "password reset", "forgot password", "active directory", "entra id"],
    summary: "Unlock locked accounts safely and find the device that keeps locking them out.",
    body: `## Unlock safely
1. **Verify identity** using the help desk verification procedure (callback, manager confirmation or a verification code). Never unlock based on an email alone.
2. Unlock the account:
\`\`\`powershell
Unlock-ADAccount -Identity jdoe
\`\`\`
For cloud-only accounts, smart lockout clears on its own after the lockout period; an admin can also reset the password.
3. Record who requested the unlock and how identity was verified.

## Repeated lockouts — find the source
Repeated lockouts within minutes after an unlock almost always come from a device still using an old password.
- On a domain controller, the **4740** event shows the *Caller Computer Name*:
\`\`\`powershell
Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4740} | Where-Object { $_.Properties[0].Value -eq 'jdoe' }
\`\`\`
- Common sources: a phone with the old password in its mail app, a mapped drive with saved credentials, a scheduled task, or a second signed-in session.
- Clear saved credentials in **Credential Manager** on the source device.

## Watch for attacks
Lockouts with no matching user device, from many source IPs, or for many accounts at once indicate password spraying. Treat it as a security incident.`,
  },
  {
    slug: "mfa-setup-and-recovery",
    title: "MFA setup, lost phones and recovery",
    category: "Identity & Security",
    tags: ["mfa", "authenticator", "identity", "security", "lost device"],
    summary: "Register MFA methods, handle new and lost phones, and recognize MFA fatigue attacks.",
    body: `## Registering MFA
Users register at the security info page (https://mysignins.microsoft.com/security-info). Recommend at least **two** methods: the Authenticator app plus a phone number or FIDO2 key, so a single lost device does not lock them out.

## New phone
If the old phone is still available, the user adds the account to Authenticator on the new phone first, then removes it from the old one. Authenticator backup can restore accounts on the same platform.

## Lost phone
1. Verify the user's identity using the help desk verification procedure.
2. In the Entra admin center: user → **Authentication methods** → delete the lost device's methods, or **Require re-register multifactor authentication**.
3. Issue a **Temporary Access Pass** so the user can sign in once and register the new device.
4. Revoke sessions (\`Revoke-MgUserSignInSession\`) if the phone may be in someone else's hands.

## MFA fatigue
A user reporting repeated, unexpected approval prompts means someone has their password. Tell the user to deny all prompts, reset the password immediately, revoke sessions, and open a **security** incident. Enable number matching if it is not already enforced.`,
  },
  {
    slug: "basic-security-incident-handling",
    title: "Basic cybersecurity incident handling for the help desk",
    category: "Identity & Security",
    tags: ["security", "incident response", "phishing", "malware", "compromise"],
    summary: "What the first technician on a suspected phishing, malware or account compromise ticket should do — and not do.",
    body: `## Principles
- **Contain first, investigate second.** Limit the damage, then gather facts.
- **Preserve evidence.** Do not wipe or reimage a device until the security lead says so.
- **Escalate early.** Over-escalating costs minutes; under-escalating can cost the company.

## Reported phishing email
1. Ask the user whether they clicked a link, opened an attachment, or entered credentials.
2. If they only received it: report it through the phishing report button, and search for other recipients (Microsoft 365 Defender → Explorer) to purge it.
3. If they entered credentials: treat it as a **compromised account** (below).

## Suspected compromised account
1. Reset the password and **revoke all sessions**.
2. Review sign-in logs for unfamiliar locations or devices.
3. Check mailbox rules for forwarding or deletion rules created by the attacker.
4. Check MFA methods for any the user did not register.
5. Open a **security** ticket at **high** priority and notify the security lead.

## Suspected malware
1. **Isolate the device from the network** (EDR isolate, or unplug/disable Wi-Fi). Do not power it off — memory evidence is lost.
2. Record what the user saw and when.
3. Escalate to the security lead before running cleanup tools.

## Don'ts
- Don't forward suspicious attachments by email.
- Don't discuss a suspected insider incident in the ticket's public replies — use internal notes.`,
  },
  {
    slug: "software-installation-requests",
    title: "Software installation requests and approved catalog",
    category: "Windows",
    tags: ["software", "installation", "intune", "company portal", "licensing"],
    summary: "How software requests are handled: catalog apps, license checks, and unapproved software.",
    body: `## Catalog software
Apps in the approved catalog (e.g. 7-Zip, Notepad++, Zoom, Adobe Acrobat Reader, Visual Studio Code, Slack) can be installed by the user from **Company Portal** without a ticket. Point users there first.

## Licensed software
Apps that need a paid license (Adobe Acrobat Pro, Visio, Project, AutoCAD) require manager approval. The automation workflow checks the catalog, requests approval, and assigns the license once approved.

## Unapproved software
Requests for software not in the catalog go to the security review queue. Explain to the user that this protects them and the company; give them an estimated turnaround.

## Install failures
1. Check Company Portal → **Downloads & updates** for the error code.
2. Confirm the device has synced recently (Settings → Accounts → Access work or school → Info → Sync).
3. Check free disk space and pending restarts.
4. Review the Intune Management Extension log: \`C:\\ProgramData\\Microsoft\\IntuneManagementExtension\\Logs\\IntuneManagementExtension.log\`.`,
  },
  {
    slug: "employee-onboarding-checklist",
    title: "New employee onboarding checklist",
    category: "Processes",
    tags: ["onboarding", "accounts", "licenses", "process", "automation"],
    summary: "Everything IT must complete before a new hire's first day, and which steps the onboarding workflow automates.",
    body: `## At least 5 working days before start
- Receive the onboarding request from HR with name, title, department, manager, start date and location.
- Run the **New employee onboarding** workflow (it requires approval). It creates the account, adds department groups, assigns the Microsoft 365 license, and creates the setup ticket.

## Hardware
- Assign a laptop from stock: update the asset record's owner and status.
- Enroll in Intune/Autopilot; confirm compliance before handover.
- Peripherals: dock, monitor, headset per department standard.

## First day
- Hand over the device in person; user sets their password and registers MFA in front of the technician.
- Confirm Outlook, Teams, OneDrive and department apps work.
- Walk through how to raise a ticket.

## Verification
- The manager confirms access to shared drives and Teams channels by the end of week one. Close the onboarding ticket only after that confirmation.`,
  },
  {
    slug: "employee-offboarding-checklist",
    title: "Employee offboarding checklist",
    category: "Processes",
    tags: ["offboarding", "accounts", "security", "process", "automation"],
    summary: "Securely remove access for departing employees while preserving data the business needs.",
    body: `## On the last working day (or immediately for involuntary departures)
Run the **Employee offboarding** workflow. It requires approval and:
1. Disables sign-in and revokes all sessions.
2. Removes the user from groups and distribution lists.
3. Converts the mailbox to a shared mailbox and grants the manager access.
4. Removes licenses after conversion.
5. Creates a ticket to collect the device.

## Manual steps
- Transfer OneDrive files to the manager (retention period per policy).
- Collect laptop, phone, badge and tokens; update the asset records to **in storage** and wipe devices.
- Rotate any shared passwords the person knew (shared mailboxes, vendor portals, Wi-Fi PSKs).

## Timing matters
For involuntary departures, coordinate with HR so access is removed **during** the exit meeting, not after.`,
  },
  {
    slug: "low-disk-space-remediation",
    title: "Low disk space remediation",
    category: "Windows",
    tags: ["disk full", "low disk space", "storage", "cleanup", "windows"],
    summary: "Safely recover disk space on Windows endpoints and prevent recurrence.",
    body: `## Thresholds used by OpsDesk
- **Warning**: system drive below 15% free.
- **Critical**: system drive below 10% free, or less than 10 GB.

## Safe cleanup (no user data removed)
\`\`\`powershell
cleanmgr /verylowdisk /d C
Remove-Item "$env:TEMP\\*" -Recurse -Force -ErrorAction SilentlyContinue
DISM /Online /Cleanup-Image /StartComponentCleanup
\`\`\`
- Empty the Recycle Bin only with the user's consent.
- Turn on **Storage Sense** to delete temp files automatically.

## Find what is large
Use **Settings → System → Storage** or a tool like WizTree. Common causes: OneDrive files set to "Always keep on this device", old Windows upgrade folders (\`C:\\Windows.old\`), virtual machine disks, and large PST files.

## When cleanup isn't enough
Request a larger SSD through the asset record. Small disks (128–256 GB) on devices with large mail caches and development tools will keep filling up.`,
  },
];
