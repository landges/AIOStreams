"""Rebuild the web UI in the first ARM64 AIOStreams RU APK. See README-ru.md."""

import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
import time
import zipfile


ANDROID = Path(__file__).resolve().parent
WEB = ANDROID.parent / "web" / "dist-standalone"
OUT = ANDROID / "out"
PRIVATE = Path.home() / ".android" / "aiostreams-ru"
BASE = PRIVATE / "base-0.22.1-arm64-v8a.apk"
KEY = PRIVATE / "signing.p12"
ALIAS = "androiddebugkey"
BASE_SHA256 = "a29759aceb95c51e92187f2b9b4d959a1445570d7881e3bd1c272e614bf1e5bb"
CERT_SHA256 = "850999cc9b77208b00d845774ce3ef67a537116b0ce294defb9eaeac6253be8f"
PACKAGE = "io.github.viren070.aiostreams.ru"
BASE_CODE = 1554598
PREFIX = "AIOStreams-0.22.1-ru-arm64-v8a-"
FEED = "https://github.com/landges/AIOStreams/releases/download/"
TAG = "ru-android"
SDK = Path(os.environ.get("ANDROID_HOME", Path.home() / "AppData/Local/Android/Sdk"))
TOOLS = SDK / "build-tools" / "35.0.0"
SIGNER = ["java", "-jar", TOOLS / "lib" / "apksigner.jar"]


def verify(apk: Path, code: int) -> None:
    report = subprocess.check_output([*SIGNER, "verify", "--print-certs", apk])
    fingerprints = re.findall(rb"certificate SHA-256 digest: ([0-9a-f]+)", report)
    if fingerprints != [CERT_SHA256.encode()]:
        raise SystemExit("Unexpected signer. Restore the original AIOStreams RU key.")
    info = subprocess.check_output([TOOLS / "aapt2", "dump", "badging", apk])
    expected = f"package: name='{PACKAGE}' versionCode='{code}' "
    if not info.startswith(expected.encode()) or b"native-code: 'arm64-v8a'" not in info:
        raise SystemExit("Unexpected application ID, version code or ABI.")


def next_code() -> int:
    # Seconds since 2024 keep increasing even after a clean checkout.
    previous = [BASE_CODE]
    for apk in OUT.glob(f"{PREFIX}*.apk"):
        suffix = apk.stem.removeprefix(PREFIX)
        if suffix.isdecimal():
            previous.append(int(suffix))
    code = max(max(previous) + 1, int(time.time()) - 1704067200)
    if code > 2_100_000_000:
        raise SystemExit("Invalid version code. Check the system clock and previous APKs.")
    return code


def update_checker(dex: bytes, work: Path, code: int) -> bytes:
    # Use the SDK's DEX reader/writer so the string pool and offsets stay valid.
    libs = SDK / "cmdline-tools"
    jar = next(libs.rglob("smali-dexlib2-*.jar"), None)
    if not jar:
        raise SystemExit("Install Android SDK Command-line Tools with smali-dexlib2.")
    lib = next(parent for parent in jar.parents if parent.name == "lib")
    jars = [jar, *lib.rglob("guava-[0-9]*.jar"), *lib.rglob("failureaccess-*.jar")]
    source, result = work / "base.dex", work / "ru.dex"
    source.write_bytes(dex)
    subprocess.run([
        "java", "-cp", os.pathsep.join(map(str, jars)), ANDROID / "RuUpdater.java",
        source, result, str(BASE_CODE), str(code), FEED, TAG,
    ], check=True)
    subprocess.run([TOOLS / "dexdump", "-c", result], check=True)
    updated = result.read_bytes()
    if (FEED.encode() not in updated or TAG.encode() not in updated
            or b"Viren070/AIOStreams/releases/download" in updated
            or struct.pack("<I", code) not in updated):
        raise SystemExit("Invalid RU update feed or version code.")
    return updated


def repack(target: Path, code: int) -> None:
    # Only the versionCode integer changes in the pinned binary XML. Keep the
    # original package, provider authorities, permission and launcher label.
    old = struct.pack("<HBBI", 8, 0, 0x10, BASE_CODE)
    new = struct.pack("<HBBI", 8, 0, 0x10, code)
    signatures = {"META-INF/MANIFEST.MF", "META-INF/ANDROIDD.SF", "META-INF/ANDROIDD.RSA"}
    with zipfile.ZipFile(BASE) as src, zipfile.ZipFile(target, "w") as dst:
        for item in src.infolist():
            name = item.filename
            if name.startswith("assets/web/") or name in signatures:
                continue
            data = src.read(item)
            if name == "classes.dex":
                data = update_checker(data, target.parent, code)
            elif name == "AndroidManifest.xml":
                if data.count(old) != 1:
                    raise SystemExit("Unexpected versionCode in the RU manifest.")
                data = data.replace(old, new)
            dst.writestr(name, data, compress_type=item.compress_type)
        for file in sorted(WEB.rglob("*")):
            if file.is_file():
                method = zipfile.ZIP_STORED if file.suffix == ".png" else zipfile.ZIP_DEFLATED
                dst.write(file, "assets/web/" + file.relative_to(WEB).as_posix(), method)


def main() -> None:
    if not KEY.is_file() or not BASE.is_file():
        raise SystemExit(f"Restore signing.p12 and {BASE.name} in {PRIVATE}.")
    if hashlib.sha256(BASE.read_bytes()).hexdigest() != BASE_SHA256:
        raise SystemExit("Wrong template. Restore the first signed AIOStreams RU APK.")
    password = (os.environ.pop("AIOSTREAMS_KEYSTORE_PASSWORD", None)
                or getpass.getpass("Signing key password: ")).encode() + b"\n"
    cert = subprocess.run(
        ["keytool", "-exportcert", "-keystore", KEY, "-alias", ALIAS],
        input=password, capture_output=True,
    )
    if cert.returncode or hashlib.sha256(cert.stdout).hexdigest() != CERT_SHA256:
        raise SystemExit(f"Wrong signing key. Restore the original {KEY}.")
    if not (TOOLS / "lib" / "apksigner.jar").is_file():
        raise SystemExit(f"Android Build Tools 35.0.0 missing in {TOOLS}. Set ANDROID_HOME.")
    verify(BASE, BASE_CODE)
    pnpm = shutil.which("pnpm")
    if not pnpm:
        raise SystemExit("pnpm is missing from PATH.")
    code = next_code()
    subprocess.run(
        [pnpm, "--config.verify-deps-before-run=false", "-F",
         "@aiostreams/web", "build:standalone"],
        cwd=ANDROID.parents[1],
        env={**os.environ, "AIOSTREAMS_RU_ANIME": "1", "AIOSTREAMS_RU_BUILD": str(code)},
        check=True,
    )
    if not (WEB / "index.html").is_file() or not any(
        "Адрес сервера" in file.read_text(encoding="utf-8")
        for file in (WEB / "static" / "js").rglob("*.js")
    ):
        raise SystemExit("Missing web build or Russian translation.")

    OUT.mkdir(exist_ok=True)
    result = OUT / f"{PREFIX}{code}.apk"
    with tempfile.TemporaryDirectory(dir=OUT) as work:
        unsigned = Path(work) / "unsigned.apk"
        aligned = Path(work) / "aligned.apk"
        signed = Path(work) / "signed.apk"
        repack(unsigned, code)
        subprocess.run([TOOLS / "zipalign", "-P", "16", "4", unsigned, aligned], check=True)
        subprocess.run(
            [*SIGNER, "sign", "--ks", KEY, "--ks-key-alias", ALIAS,
             "--ks-pass", "stdin", "--key-pass", "stdin", "--v4-signing-enabled", "false",
             "--out", signed, aligned],
            input=password * 2,
            stdout=subprocess.DEVNULL,
            check=True,
        )
        verify(signed, code)
        subprocess.run([TOOLS / "zipalign", "-c", "-P", "16", "4", signed], check=True)
        signed.rename(result)
    manifest = {
        "version": f"0.22.1-ru.{code}",
        "versionCode": code,
        "apks": {"arm64-v8a": {
            "name": result.name,
            "sha256": hashlib.sha256(result.read_bytes()).hexdigest(),
            "size": result.stat().st_size,
        }},
    }
    (OUT / "update.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Verified {PACKAGE} (versionCode {code})\n{result}")


if __name__ == "__main__":
    main()
