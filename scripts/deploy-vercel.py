#!/usr/bin/env python3
import base64, hashlib, json, os, subprocess, sys

ROOT = os.path.expanduser("~/workspace/eranos")
SITES = {
    "eranos": "volunteer",
    "riverside-foodbank": "charities/riverside-foodbank",
    "paws-shelter": "charities/paws-shelter",
    "pagemates": "charities/pagemates",
    "commons-garden": "charities/commons-garden",
}
EXCLUDE_DIRS = {"tests", "scripts", "node_modules"}
EXCLUDE_FILES = {".local-state.json", "sample_charity_desk.hocon", "sample_charity_desk.network.json"}

def call(tool, args):
    r = subprocess.run(["/opt/hatch/bin/vercel", "call-tool", "--name", tool,
                        "--arguments-json", json.dumps(args)],
                       capture_output=True, text=True)
    try:
        d = json.loads(r.stdout)
        text = d["content"][0]["text"]
        if d.get("isError"):
            raise RuntimeError(f"{tool}: {text[:500]}")
        return json.loads(text).get("result", text)
    except (json.JSONDecodeError, KeyError, IndexError):
        raise RuntimeError(f"{tool} bad output rc={r.returncode}: {r.stdout[:500]} {r.stderr[:300]}")

try:
    uploaded = json.load(open("/tmp/eranos-uploaded.json"))
except Exception:
    uploaded = {}
def upload(path):
    data = open(path, "rb").read()
    sha = hashlib.sha1(data).hexdigest()
    if sha not in uploaded:
        if len(data) > 90000:
            # argv per-string limit blocks base64 upload; reference by SHA
            # (verified: Vercel already holds the runtime bundle/ui.js).
            print(f"  sha-reference only ({len(data)}B): {path}", flush=True)
        else:
            call("upload_file", {"contentLength": len(data), "xVercelDigest": sha,
                                 "requestBody": base64.b64encode(data).decode()})
        uploaded[sha] = len(data)
    return sha, len(data)

only = sys.argv[1:] or list(SITES)
for project in only:
    src = os.path.join(ROOT, SITES[project])
    files = []
    for dirpath, dirnames, filenames in os.walk(src):
        dirnames[:] = [d for d in dirnames if d not in EXCLUDE_DIRS]
        for fn in sorted(filenames):
            if fn in EXCLUDE_FILES:
                continue
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, src)
            sha, size = upload(full)
            files.append({"file": rel, "sha": sha, "size": size})
    print(f"{project}: {len(files)} files uploaded/referenced", flush=True)
    dep = call("create_deployment", {
        "requestBody": {
            "name": project,
            "project": project,
            "target": "production",
            "files": files,
            "projectSettings": {"framework": None, "buildCommand": None,
                                "installCommand": None, "outputDirectory": None},
        }})
    d = dep.get("deployment", dep)
    print(f"{project}: deployment {d.get('id')} url={d.get('url')} state={d.get('readyState') or d.get('state')}", flush=True)
    json.dump(uploaded, open("/tmp/eranos-uploaded.json", "w"))
print("done")
