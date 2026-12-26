"""Use the dedicated DuckDNS hostname for ACME DNS-01 and IPv4 updates."""
import os
import sys
import time
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import ProxyHandler, build_opener, HTTPRedirectHandler


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def update(**params):
    token = Path("/run/secrets/duckdns").read_text().strip()
    query = urlencode(dict(domains=os.environ["DUCKDNS_NAME"], token=token, **params))
    client = build_opener(ProxyHandler({}), NoRedirect())
    for delay in (0, 5, 15):
        time.sleep(delay)
        try:
            with client.open("https://www.duckdns.org/update?" + query, timeout=15) as r:
                if r.read(64).strip() == b"OK":
                    return
        except OSError:
            pass  # The query string contains the account token.
    sys.exit("DuckDNS update failed. Check connectivity, hostname and token.")


action = sys.argv[1]
if action == "ipv4":
    update(ip="")
elif os.environ.get("CERTBOT_IDENTIFIER", os.environ.get("CERTBOT_DOMAIN")) != os.environ["DUCKDNS_NAME"] + ".duckdns.org":
    sys.exit("Unexpected ACME identifier")
elif action == "auth":
    update(txt=os.environ["CERTBOT_VALIDATION"])
    time.sleep(75)
elif action == "cleanup":
    update(txt=os.environ["CERTBOT_VALIDATION"], clear="true")
else:
    sys.exit("Unknown action")
