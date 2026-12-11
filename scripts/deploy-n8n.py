"""Deploy the two app workflows without modifying unrelated n8n workflows.

Credentials are read from process variables and stored only by n8n. Local access
code/state files are ignored by Git and created with owner-only permissions.
"""
import json
import os
import secrets
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://n8n-production-3e2d1.up.railway.app/api/v1"
STATE_PATH = ROOT / ".env.n8n-deploy"
ACCESS_PATH = ROOT / ".env.production-access"


def private_write(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as stream:
        stream.write(value)
    path.chmod(0o600)


def main():
    api_key = os.environ.get("n8n_cosmetic_panel")
    gemini_key = os.environ.get("GEMINI_API")
    if not api_key or not gemini_key:
        raise RuntimeError("n8n_cosmetic_panel and GEMINI_API must be injected into this runtime.")
    state = json.loads(STATE_PATH.read_text()) if STATE_PATH.exists() else {}
    if state.get("webhook_credential") and not ACCESS_PATH.exists():
        raise RuntimeError("Restore the private .env.production-access file before redeployment; do not replace an existing access code silently.")
    if ACCESS_PATH.exists():
        access_code = ACCESS_PATH.read_text().strip().split("=", 1)[1]
    else:
        access_code = secrets.token_urlsafe(32)
        private_write(ACCESS_PATH, "PANEL_ACCESS_CODE=" + access_code + "\n")

    def save():
        private_write(STATE_PATH, json.dumps(state, indent=2))

    def call(method, path, body=None):
        raw = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
        request = urllib.request.Request(BASE + path, data=raw, method=method, headers={"X-N8N-API-KEY": api_key, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            text = error.read().decode(errors="replace")
            for secret in [api_key, gemini_key, access_code]:
                text = text.replace(secret, "[REDACTED]")
            raise RuntimeError(f"n8n {method} {path}: HTTP {error.code}: {text[:500]}") from None

    if not state:
        existing = call("GET", "/workflows?limit=100")
        managed_names = {"Panel Lab · Report chat API", "Panel Lab · Research API"}
        if any(item.get("name") in managed_names for item in existing.get("data", [])) or existing.get("nextCursor"):
            raise RuntimeError("Existing workflows or additional workflow pages found. Restore the private deployment state before creating workflows, to avoid duplicates or changing access codes.")

    if "webhook_credential" not in state:
        result = call("POST", "/credentials", {"name": "Panel Lab frontend access", "type": "httpHeaderAuth", "data": {"name": "X-Panel-Token", "value": access_code, "allowedHttpRequestDomains": "domains", "allowedDomains": "n8n-production-3e2d1.up.railway.app"}})
        state["webhook_credential"] = {"id": result["id"], "name": result["name"]}
        save()
        print("Created scoped frontend access credential (value not logged).", flush=True)
    if "gemini_credential" not in state:
        result = call("POST", "/credentials", {"name": "Panel Lab Gemini production", "type": "googlePalmApi", "data": {"host": "https://generativelanguage.googleapis.com", "apiKey": gemini_key, "allowedHttpRequestDomains": "domains", "allowedDomains": "generativelanguage.googleapis.com"}})
        state["gemini_credential"] = {"id": result["id"], "name": result["name"]}
        save()
        print("Created Gemini credential (value not logged).", flush=True)
    for role, filename in [("chat", "report-chat.json"), ("research", "research.json")]:
        source = json.loads((ROOT / "n8n" / filename).read_text())
        for node in source["nodes"]:
            if node["type"] == "n8n-nodes-base.webhook":
                node["credentials"] = {"httpHeaderAuth": state["webhook_credential"]}
            elif node["type"] == "n8n-nodes-base.httpRequest":
                parameters = node["parameters"]
                parameters.pop("headerParameters", None)
                parameters["sendHeaders"] = False
                parameters["authentication"] = "predefinedCredentialType"
                parameters["nodeCredentialType"] = "googlePalmApi"
                node["credentials"] = {"googlePalmApi": state["gemini_credential"]}
        payload = {key: source[key] for key in ["name", "nodes", "connections", "settings"]}
        workflow_id = state.get(role + "_workflow")
        if workflow_id:
            current = call("GET", "/workflows/" + workflow_id)
            private_write(ROOT / (".env.n8n-backup-" + role), json.dumps(current))
            result = call("PUT", "/workflows/" + workflow_id, payload)
        else:
            result = call("POST", "/workflows", payload)
            workflow_id = result["id"]
            state[role + "_workflow"] = workflow_id
            save()
        result = call("POST", "/workflows/" + workflow_id + "/activate", {})
        confirmed = call("GET", "/workflows/" + workflow_id)
        if not confirmed.get("active"):
            raise RuntimeError(role + " workflow activation was not confirmed.")
        print(f"Activated {role} workflow: {workflow_id}", flush=True)
    print("Deployed both authenticated workflows. Access code is in the private .env.production-access file; it was not printed or committed.")


if __name__ == "__main__":
    main()
