"""Smoke the actual image without a backend or production resources."""

import json
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


image = sys.argv[1]
assert docker("image", "inspect", "--format", "{{.Config.User}}", image) not in ("", "0", "root")
container = docker("run", "-d", "--rm", "-p", "127.0.0.1::8080", image)
try:
    port = json.loads(docker("inspect", container))[0]["NetworkSettings"]["Ports"]["8080/tcp"][0]["HostPort"]
    base = "http://127.0.0.1:" + port

    def get(path):
        with urllib.request.urlopen(base + path, timeout=3) as response:
            return response.read(), response.headers

    for attempt in range(30):
        try:
            index, headers = get("/")
            break
        except (OSError, urllib.error.URLError):
            time.sleep(1)
    else:
        raise RuntimeError("nginx did not start")
    assert headers.get_content_type() == "text/html"
    assert headers["Cache-Control"] == "no-cache"
    assert get("/auth/login")[0] == index
    assert get("/deep/route/refresh")[0] == index
    assets = re.findall(r'(?:src|href)="(/assets/[^" ]+)"', index.decode())
    assert assets, "No built assets in index"
    javascript = b""
    for asset in assets:
        body, headers = get(asset)
        assert body and headers.get_content_type() != "text/html"
        assert "immutable" in headers["Cache-Control"]
        if asset.endswith(".js"):
            javascript += body
    assert re.search(rb'baseURL:\s*["\'`]/api["\'`]', javascript), "Bundled axios base must be /api"
    for path in ("/assets/missing.js", "/api", "/api/products/active"):
        try:
            get(path)
        except urllib.error.HTTPError as error:
            assert error.code == 404
        else:
            raise AssertionError(path + " unexpectedly served the SPA")
    assert docker("exec", container, "id", "-u") != "0"
    docker("exec", container, "nginx", "-t")
    print("PASS: non-root:8080, root, deep routes, assets/cache, /api bundle, missing asset/API 404, nginx -t")
finally:
    docker("rm", "-f", container)
