"""Deploy the two app workflows without modifying unrelated n8n workflows.

Credentials are read from process variables and stored only by n8n. Local state
files are ignored by Git and created with owner-only permissions.
"""
import json
import os
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://n8n-production-3e2d1.up.railway.app/api/v1"
STATE_PATH = ROOT / ".env.n8n-deploy"


def private_write(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as stream:
        stream.write(value)
    path.chmod(0o600)


def main():
    # The official dataset release uses the isolated persisted workflow; never overwrite
    # the old public workflow with the large legacy Agent export by accident.
    import re, runpy
    html = (ROOT / "public/index.html").read_text()
    match = re.search(r'<script[^>]*id="panel-data"[^>]*>(.*?)</script>', html, re.S)
    if match and json.loads(match[1]).get("source") == "nvidia/Nemotron-Personas-Korea":
        runpy.run_path(str(ROOT / "scripts/deploy-nemotron-v3.py"), run_name="__main__")
        return
    api_key = os.environ.get("n8n_cosmetic_panel")
    gemini_key = os.environ.get("GEMINI_API")
    if not api_key or not gemini_key:
        raise RuntimeError("n8n_cosmetic_panel and GEMINI_API must be injected into this runtime.")
    state = json.loads(STATE_PATH.read_text()) if STATE_PATH.exists() else {}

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
            for secret in [api_key, gemini_key]:
                text = text.replace(secret, "[REDACTED]")
            raise RuntimeError(f"n8n {method} {path}: HTTP {error.code}: {text[:500]}") from None

    if not state:
        existing = call("GET", "/workflows?limit=100")
        managed_names = {"Panel Lab · Report chat API", "Panel Lab · Research API"}
        if any(item.get("name") in managed_names for item in existing.get("data", [])) or existing.get("nextCursor"):
            raise RuntimeError("Existing workflows or additional workflow pages found. Restore the private deployment state before creating workflows, to avoid duplicates.")

    if "gemini_credential" not in state:
        result = call("POST", "/credentials", {"name": "Panel Lab Gemini production", "type": "googlePalmApi", "data": {"host": "https://generativelanguage.googleapis.com", "apiKey": gemini_key, "allowedHttpRequestDomains": "domains", "allowedDomains": "generativelanguage.googleapis.com"}})
        state["gemini_credential"] = {"id": result["id"], "name": result["name"]}
        save()
        print("Created Gemini credential (value not logged).", flush=True)
    if (ROOT / "n8n/panel-agent.json").exists():
        target = "2tln6jZE6UnkUTgD"
        current = call("GET", "/workflows/" + target)
        private_write(ROOT / ".env.n8n-backup-owner-agent", json.dumps(current))
        source = json.loads((ROOT / "n8n/panel-agent.json").read_text())
        for node in source["nodes"]:
            node.pop("credentials", None)
            if node["type"] in ["n8n-nodes-base.httpRequest", "@n8n/n8n-nodes-langchain.lmChatGoogleGemini"]:
                node["credentials"] = {"googlePalmApi": state["gemini_credential"]}
                if node["type"] == "n8n-nodes-base.httpRequest":
                    node["parameters"].pop("headerParameters", None)
                    node["parameters"]["sendHeaders"] = False
                    node["parameters"]["authentication"] = "predefinedCredentialType"
                    node["parameters"]["nodeCredentialType"] = "googlePalmApi"
        payload = {k: source[k] for k in ["name", "nodes", "connections", "settings"]}
        retired = []
        try:
            for role in ["research", "chat"]:
                old = state.get(role + "_workflow")
                if old and old != target:
                    existing = call("GET", "/workflows/" + old)
                    if existing.get("active"):
                        call("POST", "/workflows/" + old + "/deactivate", {})
                        retired.append(old)
            call("PUT", "/workflows/" + target, payload)
            call("POST", "/workflows/" + target + "/activate", {})
            if not call("GET", "/workflows/" + target).get("active"):
                raise RuntimeError("Owner workflow activation was not confirmed")
        except Exception:
            restore = {k: current[k] for k in ["name", "nodes", "connections", "settings"]}
            call("PUT", "/workflows/" + target, restore)
            if current.get("active"):
                call("POST", "/workflows/" + target + "/activate", {})
            for old in retired:
                call("POST", "/workflows/" + old + "/activate", {})
            raise
        state["unified_workflow"] = target
        save()
        print("Activated owner Agent workflow: " + target + "; frontend API URLs unchanged.")
        return
    for role, filename in [("chat", "report-chat.json"), ("research", "research.json")]:
        source = json.loads((ROOT / "n8n" / filename).read_text())
        for node in source["nodes"]:
            if node["type"] == "n8n-nodes-base.webhook":
                node["parameters"]["authentication"] = "none"
                node.pop("credentials", None)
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
    print("Deployed both public app workflows. Gemini credentials remain server-side.")


if __name__ == "__main__":
    main()
