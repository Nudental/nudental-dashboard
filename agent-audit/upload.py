"""Outbound-only publisher. Refuse redirects and never log report or token contents."""
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from publish import snapshot


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def upload(folder, credential):
    token = credential.read_text().strip()
    if not re.fullmatch(r"[-_a-zA-Z0-9]{43}", token):
        raise ValueError("Invalid publisher credential")
    report = snapshot(folder)
    body = json.dumps(report, allow_nan=False).encode()
    request = urllib.request.Request("https://agents.nudashboard.com/snapshot", method="PUT", data=body,
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json",
                 "User-Agent": "NuDashboard-Aggregate-Publisher/1.0"})
    with urllib.request.build_opener(NoRedirect).open(request, timeout=15) as response:
        receipt = json.load(response)
        if response.status != 200 or "generated" not in receipt:
            raise RuntimeError("Publication not confirmed")
    print("Aggregate publication confirmed")


if __name__ == "__main__":
    upload(Path(sys.argv[1]), Path(sys.argv[2]))
