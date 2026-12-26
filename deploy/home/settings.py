"""Manage the single private file in the server's state directory."""
import argparse
import ipaddress
import os
from pathlib import Path
import re
import secrets
import tempfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent
HOME = Path(os.environ.get("AIOSTREAMS_HOME", Path.home() / "aiostreams")).resolve()
ENV = HOME / ".env"


def read_env():
    if ENV.is_symlink() or not ENV.is_file():
        raise SystemExit("Expected a regular .env file")
    values = {}
    seen = set()
    for line in ENV.read_text().splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, sep, value = line.partition("=")
        if not sep or not re.fullmatch(r"[A-Z][A-Z_0-9]*", key) or key in seen:
            raise SystemExit("Expected unique KEY=value lines in .env")
        seen.add(key)
        if value:
            values[key] = value
    return values


def update_env(changes):
    if not changes:
        return
    read_env()
    lines = [line for line in ENV.read_text().splitlines()
             if line.partition("=")[0] not in changes]
    for key, value in changes.items():
        if not re.fullmatch(r"[a-zA-Z0-9_./:@+-]+", value):
            raise SystemExit(f"Invalid value for {key}")
        lines.append(f"{key}={value}")
    with tempfile.NamedTemporaryFile(mode="w", dir=HOME, prefix=".env.",
                                     encoding="utf-8", delete=False) as out:
        out.write("\n".join(lines) + "\n")
    os.replace(out.name, ENV)


def init():
    HOME.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not ENV.exists():
        if (HOME / "data/db.sqlite").exists():
            raise SystemExit("Restore the original .env for this database")
        with ENV.open("x") as out:
            out.write((ROOT / ".env.example").read_text())
    values = read_env()
    if (HOME / "data/db.sqlite").exists():
        for key in ("SECRET_KEY", "ADMIN_PASSWORD", "PLAYER_PASSWORD"):
            if key not in values:
                raise SystemExit(f"Restore original {key} before proceeding")
    defaults = dict(APP_UID=str(os.getuid()), APP_GID=str(os.getgid()),
                    SECRET_KEY=secrets.token_hex(32), HTTP_PORT="3000",
                    ADMIN_PASSWORD=secrets.token_hex(16), PLAYER_PASSWORD=secrets.token_hex(16))
    update_env({k: v for k, v in defaults.items() if k not in values})
    ENV.chmod(0o600)
    for folder in ("data", "prowlarr"):
        (HOME / folder).mkdir(mode=0o700, exist_ok=True)
    print("Set LAN_IP, PROXY_NETWORK and optional proxy and HTTPS settings in", ENV)


def render_https(values):
    name = values.get("DUCKDNS_NAME", "")
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", name):
        raise SystemExit("Expected a single DuckDNS label")
    if not re.fullmatch(r"[a-zA-Z0-9-]{20,128}", values.get("DUCKDNS_TOKEN", "")):
        raise SystemExit("Set DUCKDNS_TOKEN in .env")
    ip = ipaddress.IPv4Address(values["LAN_IP"])
    if ip.is_unspecified:
        raise SystemExit("Use a specific LAN address")
    http, https = int(values.get("HTTP_PORT", "3000")), int(values.get("HTTPS_PORT", "8443"))
    if not (1 <= http <= 65535 and 1 <= https <= 65535 and http != https):
        raise SystemExit("Invalid HTTP or HTTPS port")
    host = name + ".duckdns.org"
    state = HOME / "https/state/config"
    state.mkdir(parents=True, exist_ok=True)
    for filename in ("nginx.conf", "media.conf"):
        template = (ROOT / "https" / filename).read_text()
        rendered = (template.replace("@LAN_IP@", str(ip)).replace("@HOST@", host)
                    .replace("@HTTP_PORT@", str(http)).replace("@HTTPS_PORT@", str(https)))
        with tempfile.NamedTemporaryFile(mode="w", dir=state, delete=False) as out:
            out.write(rendered)
        os.replace(out.name, state / filename)
    print(host)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=("init", "prowlarr", "migrate", "https"))
    args = parser.parse_args()
    if args.action == "init":
        init()
    elif args.action == "prowlarr":
        key = ET.parse(HOME / "prowlarr/config.xml").findtext("ApiKey") or ""
        if not re.fullmatch(r"[a-zA-Z0-9-]{25,64}", key):
            raise SystemExit("Check prowlarr/config.xml")
        update_env({"PROWLARR_API_KEY": key})
    elif args.action == "migrate":
        values = read_env()
        legacy = HOME / "https/private/duckdns.token"
        token = legacy.read_text().strip()
        if not re.fullmatch(r"[a-zA-Z0-9-]{20,128}", token):
            raise SystemExit("Invalid legacy token")
        if values.get("DUCKDNS_TOKEN", token) != token:
            raise SystemExit("Different token already in .env")
        update_env({"DUCKDNS_TOKEN": token})
    else:
        render_https(read_env())
