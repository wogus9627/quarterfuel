#!/usr/bin/env python3
"""Publish this folder to GitHub (repo + Pages) through the REST API.

Used because git-over-HTTPS in this environment authenticates with a different
account than the token. Reads the token from $GITHUB_PAT (never printed).

    GITHUB_PAT=... python3 tools/deploy_github.py <owner>/<repo> [--create]
"""
import base64, json, os, sys, time, urllib.error, urllib.request

TOKEN = os.environ.get("GITHUB_PAT", "")
API = "https://api.github.com"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP_DIRS = {".git", "tests/artifacts", "node_modules", ".idea"}


def call(method, path, payload=None, ok=(200, 201)):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(API + path, data=data, method=method)
    req.add_header("Authorization", "Bearer " + TOKEN)
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "quarterfuel-deploy")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            body = r.read()
            return r.status, (json.loads(body) if body else None)
    except urllib.error.HTTPError as e:
        body = e.read()
        try:
            parsed = json.loads(body)
        except Exception:
            parsed = body.decode("utf-8", "replace")[:300]
        return e.code, parsed


def files():
    out = []
    for base, dirs, names in os.walk(ROOT):
        rel_base = os.path.relpath(base, ROOT).replace("\\", "/")
        rel_base = "" if rel_base == "." else rel_base
        dirs[:] = [d for d in dirs if os.path.join(rel_base, d).strip("/") not in SKIP_DIRS]
        for n in names:
            rel = (rel_base + "/" + n).strip("/")
            if rel.startswith(".git/"):
                continue
            out.append(rel)
    return sorted(out)


def main():
    if not TOKEN:
        sys.exit("GITHUB_PAT is empty")
    target = sys.argv[1] if len(sys.argv) > 1 else "wogus9627/quarterfuel"
    owner, repo = target.split("/")

    status, me = call("GET", "/user")
    print("token user:", me.get("login"), "id", me.get("id"))

    status, info = call("GET", f"/repos/{owner}/{repo}")
    if status == 404 and "--create" in sys.argv:
        status, info = call("POST", "/user/repos", {
            "name": repo,
            "description": "IFTA quarterly fuel tax calculator — runs entirely in the browser",
            "homepage": f"https://{owner}.github.io/{repo}/",
            "private": False, "has_issues": True, "auto_init": False,
        })
        print("repo created:", info.get("html_url"))
    if status not in (200, 201):
        sys.exit(f"repo unavailable: {status} {info}")

    # previous commit, if any
    status, ref = call("GET", f"/repos/{owner}/{repo}/git/ref/heads/main")
    parents = []
    if status == 200:
        parents = [ref["object"]["sha"]]
    print("parent commit:", parents[0][:8] if parents else "none (initial)")

    tree = []
    for rel in files():
        with open(os.path.join(ROOT, rel), "rb") as f:
            content = f.read()
        status, blob = call("POST", f"/repos/{owner}/{repo}/git/blobs", {
            "content": base64.b64encode(content).decode(), "encoding": "base64"})
        if status not in (200, 201):
            sys.exit(f"blob failed for {rel}: {status} {blob}")
        tree.append({"path": rel, "mode": "100644", "type": "blob", "sha": blob["sha"]})
    print(f"uploaded {len(tree)} files")

    status, new_tree = call("POST", f"/repos/{owner}/{repo}/git/trees", {"tree": tree})
    if status not in (200, 201):
        sys.exit(f"tree failed: {status} {new_tree}")

    msg = sys.argv[sys.argv.index("--message") + 1] if "--message" in sys.argv else "Publish QuarterFuel"
    status, commit = call("POST", f"/repos/{owner}/{repo}/git/commits", {
        "message": msg,
        "tree": new_tree["sha"],
        "parents": parents,
        "author": {"name": "QuarterFuel", "email": f"{me.get('id')}+{me.get('login')}@users.noreply.github.com"},
        "committer": {"name": "QuarterFuel", "email": f"{me.get('id')}+{me.get('login')}@users.noreply.github.com"},
    })
    if status not in (200, 201):
        sys.exit(f"commit failed: {status} {commit}")
    print("commit:", commit["sha"][:8])

    if parents:
        status, res = call("PATCH", f"/repos/{owner}/{repo}/git/refs/heads/main", {"sha": commit["sha"], "force": False})
    else:
        status, res = call("POST", f"/repos/{owner}/{repo}/git/refs", {"ref": "refs/heads/main", "sha": commit["sha"]})
    if status not in (200, 201):
        sys.exit(f"ref update failed: {status} {res}")
    print("main ->", commit["sha"][:8])

    # Pages
    status, pages = call("GET", f"/repos/{owner}/{repo}/pages")
    if status == 404:
        status, pages = call("POST", f"/repos/{owner}/{repo}/pages",
                             {"source": {"branch": "main", "path": "/"}})
        print("pages enabled:", status, (pages or {}).get("html_url") if isinstance(pages, dict) else "")
    else:
        status, pages = call("POST", f"/repos/{owner}/{repo}/pages/builds")
        print("pages rebuild requested:", status)
        status, pages = call("PUT", f"/repos/{owner}/{repo}/pages",
                             {"source": {"branch": "main", "path": "/"}})
        print("pages source set:", status)

    for _ in range(20):
        status, p = call("GET", f"/repos/{owner}/{repo}/pages")
        st = (p or {}).get("status")
        print("pages status:", st)
        if st == "built":
            break
        time.sleep(6)
    print("site:", f"https://{owner}.github.io/{repo}/")


if __name__ == "__main__":
    main()
