"""Create a home media profile once, using only the local AIOStreams API."""
import http.cookiejar
import json
import secrets
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener
from search_profile import configure_search
from settings import read_env, update_env

env = read_env()
base = f"http://{env['LAN_IP']}:{env['HTTP_PORT']}/api/v1/"
client = build_opener(ProxyHandler({}), HTTPCookieProcessor(http.cookiejar.CookieJar()))


def api(path, body=None, method=None):
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    data = json.dumps(body).encode() if body else None
    try:
        with client.open(Request(base + path, data, headers, method=method), timeout=80) as r:
            return json.load(r)["data"]
    except HTTPError as exc:
        raise SystemExit(f"{path}: HTTP {exc.code}") from None


def remember(key, value):
    update_env({key: value})
    env[key] = value


api("auth/login", {"username": "admin", "password": env["ADMIN_PASSWORD"]})
existing = api("profiles")["profiles"]
if existing and not any(p["uuid"] == env.get("HOME_UUID") for p in existing):
    raise SystemExit("Existing profiles found. Skipping initial setup.")

if "HOME_PASSWORD" not in env:
    remember("HOME_PASSWORD", secrets.token_hex(12))
if "HOME_UUID" not in env:
    config = {
        "addonName": "Home",
        "formatter": {"id": "gdrive"},
        "preferredLanguages": ["Russian"],
        "preferredResolutions": ["1080p", "2160p", "720p", "1440p", "576p", "480p"],
        "sortCriteria": {"global": [
            {"key": k, "direction": "desc"}
            for k in ("language", "cached", "resolution", "seeders")
        ]},
        "services": [{
            "id": "aiostreams", "enabled": True,
            "credentials": {"aiostreamsAuth": "player:" + env["PLAYER_PASSWORD"]},
        }],
        "presets": [
            {"type": "tmdb-addon", "instanceId": "home-tmdb", "enabled": True,
             "options": {"name": "TMDB", "language": "ru-RU", "provideImdbId": True,
                         "timeout": 15000}},
            {"type": "knaben", "instanceId": "home-knaben", "enabled": True,
             "options": {"name": "Knaben", "services": ["aiostreams"]}},
        ],
    }
    if env.get("PROWLARR_API_KEY"):
        config["presets"].insert(1, {
            "type": "prowlarr", "instanceId": "home-prowlarr", "enabled": True,
            "options": {"name": "Prowlarr", "services": ["aiostreams"],
                        "sources": ["torrent"], "torrentLookup": "play"},
        })
        config["sortCriteria"]["global"].insert(1, {"key": "addon", "direction": "desc"})
        config["sortCriteria"]["global"].insert(3, {"key": "streamExpressionScore", "direction": "desc"})
        config["rankedStreamExpressions"] = [{
            "enabled": True, "score": 1,
            "expression": "seeders(indexer(streams, 'RuTor'), 3)",
        }]
        config["requiredStreamExpressions"] = [{
            "enabled": True,
            "expression": "count(language(streams, 'Russian')) > 0 ? language(streams, 'Russian') : streams",
        }]
        config["excludedStreamExpressions"] = [
            {"enabled": True, "expression": expression}
            for expression in (
                "(queryType == 'series' or queryType == 'anime.series') ? "
                "keyword(indexer(streams, 'AniLiberty'), 'all', 'AniLiberty Movie') : slice(streams, 0, 0)",
                "season > 0 ? keyword(indexer(streams, 'AniLiberty'), 'all', "
                "'Specials', 'Episode Zero') : slice(streams, 0, 0)",
                "(queryType == 'movie' or queryType == 'anime.movie') ? "
                "keyword(indexer(streams, 'AniLiberty'), 'all', 'AniLiberty Series') : slice(streams, 0, 0)",
            )
        ]
    configure_search(config)
    created = api("user", {"config": config, "password": env["HOME_PASSWORD"]})
    remember("HOME_UUID", created["uuid"])

profile = next((p for p in existing if p["uuid"] == env["HOME_UUID"]), None)
if profile is None:
    profile = api("profiles", {"uuid": env["HOME_UUID"], "password": env["HOME_PASSWORD"],
                               "label": "Home"})["profile"]
if not profile.get("alias"):
    profile = api("profiles/" + profile["id"], {"alias": "home"}, "PATCH")["profile"]
print("Saved media profile:", profile["alias"])
