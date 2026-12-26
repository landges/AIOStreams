"""Integration test. Run on the Docker host with a freshly built home image."""
import concurrent.futures
import http.cookiejar
import json
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request

admin, player, password = (secrets.token_hex(16) for _ in range(3))
container = subprocess.check_output([
    "docker", "run", "--rm", "-d", "--tmpfs", "/app/data:mode=1777",
    "-p", "127.0.0.1::3000", "-e", "BASE_URL=http://127.0.0.1:3000",
    "-e", "DATABASE_URI=sqlite://./data/db.sqlite",
    "-e", "ANIME_DB_LEVEL_OF_DETAIL=none", "-e", "SCENE_MAPPINGS_ENABLED=false",
    "-e", "ID_MAPPINGS_ENABLED=false", "-e", "TEMPLATE_URLS=[]",
    "-e", "SECRET_KEY=" + secrets.token_hex(32),
    "-e", f"AIOSTREAMS_AUTH=admin:{admin},player:{player}",
    "-e", "AIOSTREAMS_AUTH_PERMISSIONS=admin=admin,player=service",
    "-e", "AIOSTREAMS_AUTH_REQUIRED=true", sys.argv[1]
], text=True).strip()


def client():
    return urllib.request.build_opener(urllib.request.ProxyHandler({}),
        urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


owner = client()
guest = client()


def call(path, body=None, *, status=200, session=None, method=None, headers=None):
    req = urllib.request.Request(base + path, json.dumps(body).encode() if body else None,
        {"Accept": "application/json", "Content-Type": "application/json", **(headers or {})},
        method=method)
    try:
        response = (session or client()).open(req, timeout=100)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        data = response.read()
        if response.status != status:
            raise AssertionError(f"{path} expected {status}, got {response.status}")
        return json.loads(data) if data and status < 300 else None


def issue():
    return call("/invitations", {"action": "issue"}, session=owner,
        headers={"X-Home-Admin": "1", "Origin": base}, status=201)["code"]


def register(code, user, status):
    call("/jellyfin/Users/RegisterByInvite", {"Username": user, "Pw": password, "Code": code},
         status=status)


def test():
    for step in range(100):
        try:
            info = call("/jellyfin/System/Info/Public")
            break
        except (OSError, AssertionError, urllib.error.URLError) as exc:
            if step % 10 == 5:
                print("Waiting for startup:", str(exc), flush=True)
                if isinstance(exc, AssertionError):
                    raise
            time.sleep(1)
    else:
        raise AssertionError("Container did not start")
    assert info["aiostreams"]["features"]["invitations"] == 1
    call("/invitations/list", status=401)
    for session, name, pw in [(owner, "admin", admin), (guest, "player", player)]:
        call("/api/v1/auth/login", {"username": name, "password": pw}, session=session)
    call("/invitations/list", status=403, session=guest)
    call("/invitations", {"action": "issue"}, status=403, session=owner)
    call("/invitations", {"action": "issue"}, status=403, session=owner,
         headers={"X-Home-Admin": "1", "Origin": "https://other.invalid"})
    print("Admin access checks passed", flush=True)
    home = secrets.token_hex(16)
    config = {"addonName": "Home", "formatter": {"id": "gdrive"},
              "sortCriteria": {"global": [{"key": "resolution", "direction": "desc"}]},
              "presets": [], "services": [], "profiles": [{"id": "", "name": "Original"}]}
    uuid = call("/api/v1/user", {"config": config, "password": home},
                status=201, session=owner)["data"]["uuid"]
    profile = call("/api/v1/profiles", {"uuid": uuid, "password": home, "label": "Home"},
                   status=201, session=owner)["data"]["profile"]
    call("/api/v1/profiles/" + profile["id"], {"alias": "home"}, method="PATCH", session=owner)
    revoked = issue()
    row = call("/invitations/list", session=owner)[0]
    assert "digest" not in row and revoked not in str(row)
    call("/invitations", {"action": "revoke", "id": row["id"]}, session=owner,
         headers={"X-Home-Admin": "1"}, status=204)
    register(revoked, "alice", 403)
    code = issue()
    register(code, "admin", 400)
    register(code.lower(), "Alice", 201)
    register(code, "bob", 403)
    other = issue()
    register(other, "ALICE", 409)
    auth = "/jellyfin/Users/AuthenticateByName"
    call(auth, {"Username": "Alice", "Pw": "incorrect"}, status=401)
    alice = call(auth, {"Username": "ALICE", "Pw": password})
    assert alice["User"]["Name"] == "alice" and not alice["User"]["Policy"]["IsAdministrator"]
    assert call(auth, {"Username": "home", "Pw": home})["User"]["Name"] == "Original"
    users = call("/jellyfin/Users", headers={"X-Emby-Token": alice["AccessToken"]})
    assert [user["Name"] for user in users] == ["alice"]
    print("Registration, revocation, replay, account isolation and sign-in passed", flush=True)

    def race(name):
        try:
            register(other, name, 201)
            return True
        except AssertionError as error:
            if "got 403" not in str(error):
                raise
            return False

    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        assert sum(pool.map(race, ["bob", "carol"])) == 1
    assert sum(bool(row["used"]) for row in call("/invitations/list", session=owner)) == 2
    print("Concurrent single-use claim passed", flush=True)


try:
    port = subprocess.check_output(["docker", "port", container, "3000/tcp"], text=True).strip()
    base = "http://" + port
    test()
except Exception:
    logs = subprocess.run(["docker", "logs", "--tail", "18", container],
                          capture_output=True, text=True)
    for line in (logs.stdout + logs.stderr).splitlines():
        if not any(s in line.lower() for s in ["token", "password", "key", "secret", "auth"]):
            print(line[:220])
    raise
finally:
    subprocess.run(["docker", "stop", "-t", "3", container], check=True, stdout=subprocess.DEVNULL)
