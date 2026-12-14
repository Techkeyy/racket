#!/usr/bin/env python3
"""Serve the Racket deploy page and the package bundle on 127.0.0.1 only.

Usage: python scripts/deploy.py <owner g1... address> [--gno-dir DIR]

Nothing here holds a key. The page signs with the owner's Adena wallet in
the browser. This script only reads gno/ and never writes to it.
"""
import argparse
import http.server
import json
import pathlib
import re
import sys
import urllib.parse

REPO_OWNER = "g1xl2gp6v82f6a3hsgeghtlqnj0hl7jlmy6dugkp"
ADDRESS_RE = re.compile(r"^g1[a-z0-9]{38}$")
PACKAGE_DIRS = ["p/marble", "r/racket"]  # physics first, realm second
HOST = "127.0.0.1"
PORT = 8077
HERE = pathlib.Path(__file__).resolve().parent
DEFAULT_GNO = HERE.parent / "gno"


def is_package_file(name):
    if name.endswith("_test.gno") or name.endswith("_filetest.gno"):
        return False
    return name.endswith(".gno") or name == "gnomod.toml"


def read_package(gno_dir, rel, owner):
    d = gno_dir / rel
    if not d.is_dir():
        sys.exit(f"missing package directory: {d}")
    files = []
    for f in sorted(d.iterdir(), key=lambda p: p.name):
        if not f.is_file() or not is_package_file(f.name):
            continue
        body = f.read_text(encoding="utf-8").replace(REPO_OWNER, owner)  # a copy of your own lives under your own address
        files.append({"name": f.name, "body": body})
    gnomod = [f for f in files if f["name"] == "gnomod.toml"]
    if not gnomod:
        sys.exit(f"{d}: no gnomod.toml")
    m = re.search(r'^\s*module\s*=\s*"([^"]+)"', gnomod[0]["body"], re.M)
    if not m:
        sys.exit(f"{d}/gnomod.toml: no module field")
    path = m.group(1)
    if f"/{owner}/" not in path:
        sys.exit(f"{d}/gnomod.toml: module {path} does not contain the owner address")
    pkg_name = None
    for f in files:
        if f["name"].endswith(".gno"):
            pm = re.search(r"^package\s+(\w+)", f["body"], re.M)
            if pm:
                pkg_name = pm.group(1)
                break
    if not pkg_name:
        sys.exit(f"{d}: no package clause in any .gno file")
    return {"name": pkg_name, "path": path, "files": files}


def build_bundle(gno_dir, owner):
    packages = [read_package(gno_dir, rel, owner) for rel in PACKAGE_DIRS]
    return {"owner": owner, "packages": packages}


def make_handler(page_bytes, bundle_bytes):
    class Handler(http.server.BaseHTTPRequestHandler):
        def _send(self, status, ctype, body):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.headers.get("Host", "").split(":")[0] not in ("127.0.0.1", "localhost"):
                return self._send(403, "text/plain; charset=utf-8", b"forbidden host\n")
            path = urllib.parse.urlsplit(self.path).path
            if path in ("/", "/index.html"):
                return self._send(200, "text/html; charset=utf-8", page_bytes)
            if path == "/bundle.json":
                return self._send(200, "application/json; charset=utf-8", bundle_bytes)
            return self._send(404, "text/plain; charset=utf-8", b"not found\n")

        def log_message(self, fmt, *args):
            sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))

    return Handler


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("owner", help="owner address, g1 + 38 lowercase alphanumerics")
    ap.add_argument("--gno-dir", type=pathlib.Path, default=DEFAULT_GNO,
                    help="directory holding p/ and r/ (default: repo gno/)")
    args = ap.parse_args()

    owner = args.owner.strip()
    if not ADDRESS_RE.match(owner):
        sys.exit("owner must be g1 followed by 38 lowercase letters or digits (40 characters)")

    bundle = build_bundle(args.gno_dir.resolve(), owner)
    bundle_bytes = json.dumps(bundle, ensure_ascii=False).encode("utf-8")
    page_bytes = (HERE / "deploy.html").read_bytes()

    server = http.server.ThreadingHTTPServer((HOST, PORT), make_handler(page_bytes, bundle_bytes))
    for p in bundle["packages"]:
        size = sum(len(f["body"].encode("utf-8")) for f in p["files"])
        print(f"{p['path']}: {len(p['files'])} files, {size} bytes", flush=True)
    print(f"serving http://{HOST}:{PORT}  (Ctrl+C to stop)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
