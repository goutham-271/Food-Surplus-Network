"""End-to-end check against a running server.
Usage: python smoke_test.py http://localhost:8000 admin@example.com admin-password
Creates a donor and an NGO, approves them with the admin account, then runs
post -> claim -> wrong code -> second claim -> collect, and prints PASS/FAIL per step."""
import json, secrets, sys, urllib.request, urllib.error
BASE, ADMIN, ADMIN_PW = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3]
def call(method, path, body=None, token=None):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    req.add_header("Content-Type", "application/json")
    if token: req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.load(r)
    except urllib.error.HTTPError as e: return e.code, json.load(e)
def check(name, ok): print(("PASS " if ok else "FAIL ") + name); ok or sys.exit(1)
tag = secrets.token_hex(3)
s, r = call("POST", "/api/auth/login", {"email": ADMIN, "password": ADMIN_PW}); check("admin login", s == 200); admin = r["token"]
for role in ("donor", "ngo"):
    s, _ = call("POST", "/api/auth/register", {"name": f"Test {role}", "email": f"{role}{tag}@test.com", "password": "secret123", "role": role}); check(f"register {role}", s == 201)
s, _ = call("POST", "/api/auth/login", {"email": f"donor{tag}@test.com", "password": "secret123"}); check("unapproved user blocked", s == 403)
s, pending = call("GET", "/api/admin/pending", token=admin)
for u in pending:
    if u["email"].endswith(f"{tag}@test.com"): call("PATCH", f"/api/admin/users/{u['_id']}/verify", token=admin)
_, d = call("POST", "/api/auth/login", {"email": f"donor{tag}@test.com", "password": "secret123"})
_, n = call("POST", "/api/auth/login", {"email": f"ngo{tag}@test.com", "password": "secret123"})
check("approved users can log in", "token" in d and "token" in n)
body = {"title": "Smoke test rice", "servings": 7, "pickupAddress": "Test street", "preparedAt": "2026-01-01T10:00:00Z", "expiresAt": "2099-01-01T10:00:00Z", "lat": 17.3616, "lng": 78.4747}
s, item = call("POST", "/api/listings", body, d["token"]); check("donor posts food", s == 201)
s, near = call("GET", "/api/listings/nearby?lat=17.3616&lng=78.4747&km=10", token=n["token"]); check("NGO finds it nearby", any(i["_id"] == item["_id"] for i in near))
s, c = call("PATCH", f"/api/listings/{item['_id']}/claim", token=n["token"]); check("NGO claims it", s == 200 and len(c["pickupCode"]) == 4)
s, _ = call("PATCH", f"/api/listings/{item['_id']}/claim", token=n["token"]); check("second claim rejected", s == 409)
s, _ = call("PATCH", f"/api/listings/{item['_id']}/collect", {"code": "0000"}, d["token"]); check("wrong code rejected", s == 400)
s, _ = call("PATCH", f"/api/listings/{item['_id']}/collect", {"code": c["pickupCode"]}, d["token"]); check("right code collects", s == 200)
print("All checks passed")
