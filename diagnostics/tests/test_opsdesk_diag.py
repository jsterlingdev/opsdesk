"""Unit tests for opsdesk_diag. Run with: python -m unittest discover -s diagnostics/tests  (or pytest)."""

from __future__ import annotations

import io
import json
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import opsdesk_diag as diag  # noqa: E402

FORBIDDEN_KEYS = {"password", "token", "secret", "cookie", "username", "user", "env", "environment", "history", "files"}


def walk_keys(value):
    if isinstance(value, dict):
        for key, inner in value.items():
            yield key
            yield from walk_keys(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from walk_keys(inner)


class HostValidationTests(unittest.TestCase):
    def test_defaults_always_present(self):
        self.assertEqual(diag.validate_hosts([])[: len(diag.DEFAULT_HOSTS)], diag.DEFAULT_HOSTS)

    def test_extra_hosts_are_normalised_and_deduplicated(self):
        hosts = diag.validate_hosts(["Intranet.Northwind.Example", "intranet.northwind.example"])
        self.assertEqual(hosts.count("intranet.northwind.example"), 1)

    def test_rejects_non_hostnames(self):
        for bad in ["http://evil.example", "a b", "-bad.example", "host;rm -rf /", "x" * 300]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                diag.validate_hosts([bad])

    def test_extra_hosts_are_capped(self):
        hosts = diag.validate_hosts([f"h{i}.example" for i in range(50)])
        self.assertEqual(len(hosts), len(diag.DEFAULT_HOSTS) + diag.MAX_EXTRA_HOSTS)


class ConsentTests(unittest.TestCase):
    def run_main(self, argv, answer="n"):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err), mock.patch.object(diag, "build_report") as build:
            build.return_value = {"system": {"hostname": "test"}}
            code = diag.main(argv, input_fn=lambda _prompt: answer)
        return code, out.getvalue(), build

    def test_declining_collects_nothing(self):
        code, out, build = self.run_main(["--output", "-"], answer="n")
        self.assertEqual(code, 3)
        build.assert_not_called()

    def test_eof_counts_as_decline(self):
        def raise_eof(_prompt):
            raise EOFError

        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()), mock.patch.object(diag, "build_report") as build:
            self.assertEqual(diag.main(["--output", "-"], input_fn=raise_eof), 3)
        build.assert_not_called()

    def test_hosts_are_listed_before_consent(self):
        text = diag.describe_consent(False, ["login.microsoftonline.com", "intranet.example"])
        self.assertIn("intranet.example", text)
        self.assertIn("does NOT read your files", text)

    def test_yes_flag_grants_consent(self):
        code, out, build = self.run_main(["--yes", "--no-network", "--output", "-"])
        self.assertEqual(code, 0)
        build.assert_called_once()
        self.assertIsNone(build.call_args.kwargs["hosts"])

    def test_invalid_host_exits_before_prompt(self):
        prompted = []
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            code = diag.main(["--check-host", "not a host"], input_fn=lambda p: prompted.append(p) or "y")
        self.assertEqual(code, 2)
        self.assertEqual(prompted, [])


class NetworkCheckTests(unittest.TestCase):
    def test_dns_failure_is_reported_not_raised(self):
        with mock.patch.object(diag.socket, "getaddrinfo", side_effect=OSError(11001, "getaddrinfo failed")):
            result = diag.check_dns("intranet.example", 1.0)
        self.assertFalse(result["resolved"])
        self.assertEqual(result["addresses"], [])
        self.assertIn("getaddrinfo", result["error"])

    def test_tcp_failure_is_reported_not_raised(self):
        with mock.patch.object(diag.socket, "create_connection", side_effect=TimeoutError()):
            result = diag.check_tcp("example.com", 443, 0.5)
        self.assertFalse(result["reachable"])
        self.assertEqual(result["port"], 443)


class ReportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        consent = datetime(2026, 12, 1, 9, 0, tzinfo=timezone.utc)
        with mock.patch.object(diag, "windows_cpu_percent", return_value=12.5):
            cls.report = diag.build_report(include_software=False, hosts=None, timeout=1.0, consent_at=consent)

    def test_envelope(self):
        self.assertEqual(self.report["schema"], "opsdesk.diagnostic/v1")
        self.assertTrue(self.report["consent"]["granted"])
        self.assertEqual(self.report["consent"]["grantedAt"], "2026-12-01T09:00:00+00:00")
        self.assertNotIn("software", self.report["consent"]["categories"])
        self.assertIsNone(self.report["software"])

    def test_required_sections_present(self):
        for key in ["system", "cpu", "memory", "storage", "gpu", "network", "battery", "warnings"]:
            self.assertIn(key, self.report)
        self.assertRegex(self.report["system"]["hostname"], r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
        self.assertGreater(self.report["memory"]["totalGb"], 0)
        self.assertTrue(any(d["isSystem"] for d in self.report["storage"]))

    def test_network_skipped_without_hosts(self):
        self.assertEqual(self.report["network"]["dns"], [])
        self.assertEqual(self.report["network"]["connectivity"], [])

    def test_no_sensitive_fields(self):
        keys = {k.lower() for k in walk_keys(self.report)}
        self.assertEqual(keys & FORBIDDEN_KEYS, set())

    def test_is_json_serialisable(self):
        json.loads(json.dumps(self.report))


class HelperTests(unittest.TestCase):
    def test_speed_parsing(self):
        self.assertEqual(diag._speed_mbps("1 Gbps"), 1000.0)
        self.assertEqual(diag._speed_mbps("866.7 Mbps"), 866.7)
        self.assertIsNone(diag._speed_mbps("unknown"))

    def test_clip(self):
        self.assertIsNone(diag.clip("   ", 10))
        self.assertEqual(diag.clip("abcdef", 3), "abc")


if __name__ == "__main__":
    unittest.main()
