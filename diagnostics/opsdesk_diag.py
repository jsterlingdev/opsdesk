#!/usr/bin/env python3
"""OpsDesk diagnostic utility.

Collects a read-only health snapshot of the local device and writes it as JSON in the
``opsdesk.diagnostic/v1`` format, ready to import into OpsDesk (Diagnostics > Import a report).

Design rules:
  * Read-only. Nothing is installed, changed, deleted or restarted.
  * Consent first. The categories and the exact network hosts are listed before anything is collected.
  * Minimal data. No user files, browser data, credentials, tokens, environment variables or user names.
  * Allowlisted network checks only: DNS lookups and TCP connects to the hosts printed at the consent prompt.
  * Standard library only. ``psutil`` is used when installed for more accurate numbers.

Usage:
    python opsdesk_diag.py                       # interactive consent, writes ./opsdesk-diag-<host>-<time>.json
    python opsdesk_diag.py --yes --output r.json # non-interactive (consent given on the command line)
    python opsdesk_diag.py --include-software    # also read the installed-programs list (Windows registry, read-only)
    python opsdesk_diag.py --no-network          # skip DNS and connectivity checks
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

try:  # Optional dependency: better CPU, memory, disk and NIC data on every OS.
    import psutil  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover - depends on the environment
    psutil = None

TOOL_NAME = "opsdesk-diag"
TOOL_VERSION = "1.0.0"
SCHEMA_ID = "opsdesk.diagnostic/v1"

DEFAULT_HOSTS = ["login.microsoftonline.com", "outlook.office365.com", "www.msftconnecttest.com"]
MAX_EXTRA_HOSTS = 10
HOSTNAME_RE = re.compile(r"^(?=.{1,253}$)(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))*$")
SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]")

CATEGORIES = {
    "system": "Device name, OS version and build, manufacturer, model, serial number, uptime",
    "hardware": "CPU model and load, memory size and usage, GPU model, battery level",
    "storage": "Size and free space of local drives",
    "network": "Network adapter names, IP and MAC addresses, link state",
}

# Fixed, read-only PowerShell queries (no user input is ever interpolated).
PS_COMPUTER = "Get-CimInstance Win32_ComputerSystem | Select-Object Manufacturer,Model | ConvertTo-Json -Compress"
PS_BIOS = "Get-CimInstance Win32_BIOS | Select-Object SerialNumber | ConvertTo-Json -Compress"
PS_GPU = "Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,AdapterRAM | ConvertTo-Json -Compress"
PS_NET = (
    "Get-NetAdapter | ForEach-Object { $a = $_; [pscustomobject]@{ Name = $a.Name; Mac = $a.MacAddress; "
    "Up = ($a.Status -eq 'Up'); Speed = $a.LinkSpeed; "
    "V4 = @(Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object IPAddress); "
    "V6 = @(Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv6 -ErrorAction SilentlyContinue | ForEach-Object IPAddress) } } "
    "| ConvertTo-Json -Compress -Depth 3"
)


# --------------------------------------------------------------------------- helpers


def now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)


def iso(dt: datetime) -> str:
    return dt.isoformat()


def clip(value: Any, limit: int) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text[:limit] if text else None


def gb(num_bytes: float | int | None) -> float | None:
    if num_bytes is None:
        return None
    return round(float(num_bytes) / (1024**3), 1)


def run_powershell(command: str, timeout: float = 15.0) -> Any:
    """Runs a fixed read-only PowerShell query and parses its JSON output. Returns None on any failure."""
    exe = shutil.which("powershell") or shutil.which("pwsh")
    if not exe:
        return None
    try:
        out = subprocess.run(
            [exe, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0 or not out.stdout.strip():
        return None
    try:
        return json.loads(out.stdout)
    except json.JSONDecodeError:
        return None


def as_list(value: Any) -> list[Any]:
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


def read_text(path: str) -> str | None:
    try:
        return Path(path).read_text(encoding="utf-8", errors="replace").strip()
    except OSError:
        return None


def run_cmd(args: list[str], timeout: float = 5.0) -> str | None:
    try:
        out = subprocess.run(args, capture_output=True, text=True, timeout=timeout, check=False)
    except (OSError, subprocess.SubprocessError):
        return None
    return out.stdout.strip() if out.returncode == 0 else None


IS_WINDOWS = sys.platform == "win32"
IS_MAC = sys.platform == "darwin"


# --------------------------------------------------------------------------- collectors


def collect_system(warnings: list[str]) -> dict[str, Any]:
    hostname = SAFE_NAME_RE.sub("-", socket.gethostname().split(".")[0])[:63] or "unknown-host"
    if not hostname[0].isalnum():
        hostname = f"h{hostname}"[:63]
    uname = platform.uname()
    os_info: dict[str, Any] = {
        "name": {"Windows": "Windows", "Darwin": "macOS", "Linux": "Linux"}.get(uname.system, uname.system or "Unknown"),
        "version": clip(uname.version, 120) or "unknown",
        "release": clip(uname.release, 60),
        "build": None,
        "architecture": clip(uname.machine, 30),
    }
    manufacturer = model = serial = None

    if IS_WINDOWS:
        ver = sys.getwindowsversion()  # type: ignore[attr-defined]
        os_info["version"] = f"{ver.major}.{ver.minor}.{ver.build}"
        os_info["build"] = str(ver.build)
        # platform.release() reports "10" on Windows 11; the build number is authoritative (>= 22000 is Windows 11).
        os_info["release"] = "11" if ver.build >= 22000 and ver.product_type == 1 else clip(uname.release, 60)
        if ver.product_type != 1:
            os_info["version"] = f"Server {os_info['version']}"
        comp = run_powershell(PS_COMPUTER)
        if isinstance(comp, dict):
            manufacturer, model = clip(comp.get("Manufacturer"), 80), clip(comp.get("Model"), 120)
        bios = run_powershell(PS_BIOS)
        if isinstance(bios, dict):
            serial = clip(bios.get("SerialNumber"), 80)
        if comp is None:
            warnings.append("Manufacturer and model unavailable (PowerShell CIM query failed).")
    elif IS_MAC:
        os_info["version"] = clip(platform.mac_ver()[0], 120) or os_info["version"]
        os_info["build"] = clip(run_cmd(["sw_vers", "-buildVersion"]), 60)
        manufacturer, model = "Apple", clip(run_cmd(["sysctl", "-n", "hw.model"]), 120)
    else:
        pretty = read_text("/etc/os-release") or ""
        match = re.search(r'^PRETTY_NAME="?([^"\n]+)"?', pretty, re.MULTILINE)
        if match:
            os_info["version"] = clip(match.group(1), 120)
        manufacturer = clip(read_text("/sys/class/dmi/id/sys_vendor"), 80)
        model = clip(read_text("/sys/class/dmi/id/product_name"), 120)
        # product_serial is root-only on most distributions; collected only when readable.
        serial = clip(read_text("/sys/class/dmi/id/product_serial"), 80)

    if serial and serial.lower() in {"to be filled by o.e.m.", "default string", "system serial number", "0"}:
        serial = None

    boot = boot_time()
    uptime = int(time.time() - boot.timestamp()) if boot else None
    return {
        "hostname": hostname,
        "os": os_info,
        "manufacturer": manufacturer,
        "model": model,
        "serialNumber": serial,
        "bootTime": iso(boot) if boot else None,
        "uptimeSeconds": uptime if uptime is not None and uptime >= 0 else None,
    }


def boot_time() -> datetime | None:
    if psutil:
        return datetime.fromtimestamp(psutil.boot_time(), timezone.utc).replace(microsecond=0)
    if IS_WINDOWS:
        ticks = ctypes.windll.kernel32.GetTickCount64  # type: ignore[attr-defined]
        ticks.restype = ctypes.c_ulonglong
        return (now_utc() - timedelta(milliseconds=int(ticks()))).replace(microsecond=0)
    uptime = read_text("/proc/uptime")
    if uptime:
        return (now_utc() - timedelta(seconds=float(uptime.split()[0]))).replace(microsecond=0)
    if IS_MAC:
        raw = run_cmd(["sysctl", "-n", "kern.boottime"])
        match = re.search(r"sec = (\d+)", raw or "")
        if match:
            return datetime.fromtimestamp(int(match.group(1)), timezone.utc)
    return None


def cpu_model() -> str:
    if IS_WINDOWS:
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as key:
                return str(winreg.QueryValueEx(key, "ProcessorNameString")[0]).strip()
        except OSError:
            pass
    if IS_MAC:
        brand = run_cmd(["sysctl", "-n", "machdep.cpu.brand_string"])
        if brand:
            return brand
    info = read_text("/proc/cpuinfo") or ""
    match = re.search(r"^model name\s*:\s*(.+)$", info, re.MULTILINE)
    if match:
        return match.group(1).strip()
    return platform.processor() or "Unknown CPU"


def windows_cpu_percent(interval: float = 1.0) -> float | None:
    """CPU utilization from two GetSystemTimes samples (kernel time includes idle time)."""

    def sample() -> tuple[int, int, int] | None:
        idle, kernel, user = (ctypes.c_ulonglong() for _ in range(3))
        ok = ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user))  # type: ignore[attr-defined]
        return (idle.value, kernel.value, user.value) if ok else None

    first = sample()
    time.sleep(interval)
    second = sample()
    if not first or not second:
        return None
    idle, total = second[0] - first[0], (second[1] - first[1]) + (second[2] - first[2])
    return round(max(0.0, min(100.0, (1 - idle / total) * 100)), 1) if total > 0 else None


def collect_cpu() -> dict[str, Any]:
    result: dict[str, Any] = {
        "model": clip(cpu_model(), 160) or "Unknown CPU",
        "physicalCores": None,
        "logicalCores": os.cpu_count(),
        "utilizationPercent": None,
        "frequencyMhz": None,
    }
    if psutil:
        result["physicalCores"] = psutil.cpu_count(logical=False)
        result["utilizationPercent"] = round(psutil.cpu_percent(interval=1.0), 1)
        freq = psutil.cpu_freq()
        result["frequencyMhz"] = round(freq.current) if freq else None
    elif IS_WINDOWS:
        result["utilizationPercent"] = windows_cpu_percent()
    elif hasattr(os, "getloadavg") and os.cpu_count():
        # 1-minute load average as a rough utilization proxy on Linux/macOS.
        load = os.getloadavg()[0]
        result["utilizationPercent"] = round(min(100.0, load / os.cpu_count() * 100), 1)  # type: ignore[operator]
    return result


class _MemoryStatusEx(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def collect_memory(warnings: list[str]) -> dict[str, Any]:
    total = avail = None
    if psutil:
        vm = psutil.virtual_memory()
        total, avail = vm.total, vm.available
    elif IS_WINDOWS:
        status = _MemoryStatusEx()
        status.dwLength = ctypes.sizeof(_MemoryStatusEx)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):  # type: ignore[attr-defined]
            total, avail = status.ullTotalPhys, status.ullAvailPhys
    else:
        info = read_text("/proc/meminfo")
        if info:
            fields = {k: int(v.split()[0]) * 1024 for k, v in (line.split(":", 1) for line in info.splitlines() if ":" in line)}
            total, avail = fields.get("MemTotal"), fields.get("MemAvailable")
        elif IS_MAC:
            total_raw = run_cmd(["sysctl", "-n", "hw.memsize"])
            vm_stat = run_cmd(["vm_stat"]) or ""
            page = int((re.search(r"page size of (\d+)", vm_stat) or [None, "4096"])[1])
            free_pages = sum(int(m) for m in re.findall(r"Pages (?:free|inactive|speculative):\s+(\d+)", vm_stat))
            if total_raw:
                total, avail = int(total_raw), free_pages * page
    if not total:
        warnings.append("Memory figures unavailable on this platform.")
        return {"totalGb": 0, "availableGb": 0, "usedPercent": 0}
    avail = avail or 0
    return {"totalGb": gb(total), "availableGb": gb(avail), "usedPercent": round((1 - avail / total) * 100, 1)}


def collect_storage() -> list[dict[str, Any]]:
    system_root = (os.environ.get("SystemDrive", "C:") + "\\") if IS_WINDOWS else "/"
    mounts: list[tuple[str, str, str | None]] = []
    if psutil:
        for part in psutil.disk_partitions(all=False):
            if IS_WINDOWS and "cdrom" in part.opts:
                continue
            if not IS_WINDOWS and (part.fstype in {"squashfs", "tmpfs", "devtmpfs", "overlay"} or part.mountpoint.startswith(("/snap", "/boot/efi", "/System/Volumes/VM"))):
                continue
            mounts.append((part.device, part.mountpoint, part.fstype or None))
    elif IS_WINDOWS:
        drive_type = ctypes.windll.kernel32.GetDriveTypeW  # type: ignore[attr-defined]
        for letter in "CDEFGHIJKLMNOPQRSTUVWXYZ":
            root = f"{letter}:\\"
            if drive_type(root) == 3:  # DRIVE_FIXED
                mounts.append((root, root, None))
    else:
        mounts.append(("/", "/", None))

    drives = []
    for device, mountpoint, fs in mounts[:64]:
        try:
            usage = shutil.disk_usage(mountpoint)
        except OSError:
            continue
        if usage.total <= 0:
            continue
        drives.append(
            {
                "device": clip(device, 120) or mountpoint,
                "mountpoint": clip(mountpoint, 260) or mountpoint,
                "filesystem": clip(fs, 30),
                "totalGb": gb(usage.total),
                "freeGb": gb(usage.free),
                "usedPercent": round(usage.used / usage.total * 100, 1),
                "isSystem": os.path.normcase(mountpoint) == os.path.normcase(system_root),
            }
        )
    if drives and not any(d["isSystem"] for d in drives):
        drives[0]["isSystem"] = True
    return drives


def collect_gpu() -> list[dict[str, Any]]:
    if not IS_WINDOWS:
        return []
    gpus = []
    for item in as_list(run_powershell(PS_GPU))[:16]:
        if not isinstance(item, dict) or not item.get("Name"):
            continue
        ram = item.get("AdapterRAM")
        gpus.append(
            {
                "name": clip(item["Name"], 160),
                "driverVersion": clip(item.get("DriverVersion"), 60),
                "memoryGb": gb(ram) if isinstance(ram, int) and ram > 0 else None,
            }
        )
    return gpus


def _speed_mbps(text: Any) -> float | None:
    match = re.match(r"([\d.]+)\s*([GMK])bps", str(text or ""))
    if not match:
        return None
    factor = {"G": 1000, "M": 1, "K": 0.001}[match.group(2)]
    return round(float(match.group(1)) * factor, 1)


def collect_interfaces(warnings: list[str]) -> list[dict[str, Any]]:
    interfaces: list[dict[str, Any]] = []
    if psutil:
        stats = psutil.net_if_stats()
        link_family = getattr(psutil, "AF_LINK", -1)
        for name, addrs in psutil.net_if_addrs().items():
            if name.lower().startswith(("lo", "loopback")):
                continue
            st = stats.get(name)
            interfaces.append(
                {
                    "name": clip(name, 120),
                    "macAddress": next((a.address for a in addrs if a.family == link_family), None),
                    "ipv4": [a.address for a in addrs if a.family == socket.AF_INET][:16],
                    "ipv6": [a.address.split("%")[0] for a in addrs if a.family == socket.AF_INET6][:16],
                    "isUp": bool(st and st.isup),
                    "speedMbps": st.speed if st and st.speed else None,
                }
            )
    elif IS_WINDOWS:
        for item in as_list(run_powershell(PS_NET))[:64]:
            if not isinstance(item, dict):
                continue
            interfaces.append(
                {
                    "name": clip(item.get("Name"), 120) or "adapter",
                    "macAddress": clip(item.get("Mac"), 40),
                    "ipv4": [str(x) for x in as_list(item.get("V4"))][:16],
                    "ipv6": [str(x).split("%")[0] for x in as_list(item.get("V6"))][:16],
                    "isUp": bool(item.get("Up")),
                    "speedMbps": _speed_mbps(item.get("Speed")),
                }
            )
    if not interfaces:
        # Fallback: the address the OS would use for outbound traffic (UDP connect sends no packets).
        address = None
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                sock.connect(("192.0.2.1", 9))
                address = sock.getsockname()[0]
        except OSError:
            pass
        warnings.append("Detailed adapter information unavailable; install psutil for per-adapter data.")
        interfaces.append({"name": "primary", "macAddress": None, "ipv4": [address] if address else [], "ipv6": [], "isUp": bool(address), "speedMbps": None})
    return interfaces[:64]


def check_dns(host: str, timeout: float) -> dict[str, Any]:
    started = time.perf_counter()
    previous = socket.getdefaulttimeout()
    socket.setdefaulttimeout(timeout)
    try:
        infos = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
        addresses = sorted({str(info[4][0]) for info in infos})[:16]
        return {"host": host, "resolved": True, "addresses": addresses, "ms": round((time.perf_counter() - started) * 1000, 1), "error": None}
    except OSError as exc:
        return {"host": host, "resolved": False, "addresses": [], "ms": round((time.perf_counter() - started) * 1000, 1), "error": clip(exc.strerror or exc, 200)}
    finally:
        socket.setdefaulttimeout(previous)


def check_tcp(host: str, port: int, timeout: float) -> dict[str, Any]:
    started = time.perf_counter()
    try:
        with socket.create_connection((host, port), timeout=timeout):
            pass
        return {"host": host, "port": port, "reachable": True, "ms": round((time.perf_counter() - started) * 1000, 1), "error": None}
    except OSError as exc:
        return {"host": host, "port": port, "reachable": False, "ms": round((time.perf_counter() - started) * 1000, 1), "error": clip(exc.strerror or exc.__class__.__name__, 200)}


def collect_battery() -> dict[str, Any] | None:
    if psutil and hasattr(psutil, "sensors_battery"):
        battery = psutil.sensors_battery()
        if battery:
            return {"percent": round(battery.percent), "pluggedIn": battery.power_plugged}
    if IS_WINDOWS:

        class _PowerStatus(ctypes.Structure):
            _fields_ = [
                ("ACLineStatus", ctypes.c_ubyte),
                ("BatteryFlag", ctypes.c_ubyte),
                ("BatteryLifePercent", ctypes.c_ubyte),
                ("SystemStatusFlag", ctypes.c_ubyte),
                ("BatteryLifeTime", ctypes.c_ulong),
                ("BatteryFullLifeTime", ctypes.c_ulong),
            ]

        status = _PowerStatus()
        if ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(status)) and status.BatteryFlag != 128 and status.BatteryLifePercent <= 100:  # type: ignore[attr-defined]
            return {"percent": int(status.BatteryLifePercent), "pluggedIn": status.ACLineStatus == 1}
    return None


def collect_software(warnings: list[str]) -> list[dict[str, Any]] | None:
    if not IS_WINDOWS:
        warnings.append("Software inventory is only supported on Windows.")
        return None
    import winreg

    roots = [
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ]

    def value(key: Any, name: str) -> Any:
        try:
            return winreg.QueryValueEx(key, name)[0]
        except OSError:
            return None

    seen: dict[str, dict[str, Any]] = {}
    for hive, path in roots:
        try:
            root = winreg.OpenKey(hive, path, 0, winreg.KEY_READ)  # read-only access
        except OSError:
            continue
        with root:
            for index in range(winreg.QueryInfoKey(root)[0]):
                try:
                    with winreg.OpenKey(root, winreg.EnumKey(root, index), 0, winreg.KEY_READ) as sub:
                        name = value(sub, "DisplayName")
                        if not name or value(sub, "SystemComponent") == 1 or value(sub, "ParentKeyName"):
                            continue
                        entry = {"name": clip(name, 200), "version": clip(value(sub, "DisplayVersion"), 60), "publisher": clip(value(sub, "Publisher"), 160)}
                        seen.setdefault(f"{entry['name']}|{entry['version']}", entry)
                except OSError:
                    continue
    return sorted(seen.values(), key=lambda e: (e["name"] or "").lower())[:2000]


# --------------------------------------------------------------------------- orchestration


def validate_hosts(extra: list[str]) -> list[str]:
    hosts = list(DEFAULT_HOSTS)
    for host in extra[:MAX_EXTRA_HOSTS]:
        host = host.strip().lower()
        if not HOSTNAME_RE.match(host):
            raise ValueError(f"Not a valid hostname: {host!r}")
        if host not in hosts:
            hosts.append(host)
    return hosts


def describe_consent(include_software: bool, hosts: list[str] | None) -> str:
    lines = ["OpsDesk diagnostic utility " + TOOL_VERSION, "", "This tool reads, and does not change, the following information about this device:"]
    lines += [f"  - {name}: {desc}" for name, desc in CATEGORIES.items()]
    if include_software:
        lines.append("  - software: Names, versions and publishers of installed programs (from the Windows registry)")
    if hosts:
        lines.append("")
        lines.append("It will test DNS resolution and an HTTPS (TCP 443) connection to these hosts only:")
        lines += [f"  - {h}" for h in hosts]
    lines += [
        "",
        "It does NOT read your files, browser data, email, passwords, tokens or user accounts.",
        "The report is saved to a local file. Nothing is uploaded; you decide whether to share it with IT.",
    ]
    return "\n".join(lines)


def build_report(*, include_software: bool, hosts: list[str] | None, timeout: float, consent_at: datetime, progress: Callable[[str], None] = lambda _m: None) -> dict[str, Any]:
    warnings: list[str] = []
    if psutil is None:
        warnings.append("psutil is not installed; some figures (physical cores, CPU frequency) are missing.")
    categories = list(CATEGORIES) + (["software"] if include_software else [])

    progress("system")
    system = collect_system(warnings)
    progress("cpu")
    cpu = collect_cpu()
    progress("memory")
    memory = collect_memory(warnings)
    progress("storage")
    storage = collect_storage()
    progress("network")
    interfaces = collect_interfaces(warnings)
    dns = [check_dns(h, timeout) for h in hosts] if hosts else []
    connectivity = [check_tcp(h, 443, timeout) for h in hosts] if hosts else []
    if not hosts:
        warnings.append("Network checks skipped (--no-network).")
    progress("hardware")
    gpu = collect_gpu()
    battery = collect_battery()
    software = None
    if include_software:
        progress("software")
        software = collect_software(warnings)

    return {
        "schema": SCHEMA_ID,
        "tool": {"name": TOOL_NAME, "version": TOOL_VERSION},
        "collectedAt": iso(now_utc()),
        "consent": {"granted": True, "grantedAt": iso(consent_at), "categories": categories},
        "system": system,
        "cpu": cpu,
        "memory": memory,
        "storage": storage,
        "gpu": gpu,
        "network": {"interfaces": interfaces, "dns": dns, "connectivity": connectivity},
        "battery": battery,
        "software": software,
        "warnings": [w[:300] for w in warnings][:50],
    }


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="opsdesk_diag", description="Collect a read-only device health report for OpsDesk.")
    parser.add_argument("-o", "--output", help="Where to write the JSON report ('-' for stdout). Default: ./opsdesk-diag-<host>-<time>.json")
    parser.add_argument("-y", "--yes", action="store_true", help="Give consent on the command line instead of the interactive prompt.")
    parser.add_argument("--include-software", action="store_true", help="Also collect the installed-programs list (Windows only, read-only).")
    parser.add_argument("--no-network", action="store_true", help="Skip DNS and connectivity checks.")
    parser.add_argument("--check-host", action="append", default=[], metavar="HOST", help=f"Extra host for DNS/HTTPS checks (repeatable, max {MAX_EXTRA_HOSTS}).")
    parser.add_argument("--timeout", type=float, default=3.0, help="Per-check network timeout in seconds (default 3).")
    parser.add_argument("--version", action="version", version=f"%(prog)s {TOOL_VERSION}")
    args = parser.parse_args(argv)
    if not 0.2 <= args.timeout <= 30:
        parser.error("--timeout must be between 0.2 and 30 seconds")
    return args


def main(argv: list[str] | None = None, *, input_fn: Callable[[str], str] = input) -> int:
    args = parse_args(argv)
    try:
        hosts = None if args.no_network else validate_hosts(args.check_host)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    to_stdout = args.output == "-"
    log = sys.stderr if to_stdout else sys.stdout
    print(describe_consent(args.include_software, hosts), file=log)
    print("", file=log)
    if args.yes:
        print("Consent given with --yes.", file=log)
    else:
        try:
            answer = input_fn("Collect this information now? [y/N] ").strip().lower()
        except EOFError:
            answer = ""
        if answer not in {"y", "yes"}:
            print("No consent given. Nothing was collected.", file=log)
            return 3
    consent_at = now_utc()

    report = build_report(
        include_software=args.include_software,
        hosts=hosts,
        timeout=args.timeout,
        consent_at=consent_at,
        progress=lambda step: print(f"  collecting {step}...", file=log),
    )
    payload = json.dumps(report, indent=2, ensure_ascii=False)
    if to_stdout:
        sys.stdout.write(payload + "\n")
        return 0

    out = Path(args.output) if args.output else Path.cwd() / f"opsdesk-diag-{report['system']['hostname']}-{consent_at.strftime('%Y%m%dT%H%M%SZ')}.json"
    out.write_text(payload + "\n", encoding="utf-8")
    print(f"\nReport written to {out.resolve()}", file=log)
    print("Import it in OpsDesk under Diagnostics > Import a report.", file=log)
    return 0


if __name__ == "__main__":
    sys.exit(main())
