"""One-time GitHub App registration for the school cluster. Never print keys."""
import argparse
import html
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import re
import secrets
import subprocess
import time
from urllib.parse import parse_qs, urlsplit
import webbrowser

import requests

SITE = "https://diplomacy.kube.sspu-opava.cz"
NAME = "diplomacy-issues"
OWNER = "toustovac007"


def manifest(base):
    return {
        "name": "Diplomacie Issues " + secrets.token_hex(3),
        "url": SITE,
        "public": False,
        "hook_attributes": {"url": SITE + "/api/feedback/github/webhook/", "active": True},
        "redirect_url": base + "/callback",
        "default_events": ["issues"],
        "default_permissions": {"issues": "write"},
    }


def save_secret(kube, app):
    payload = {"apiVersion": "v1", "kind": "Secret", "metadata": {"name": NAME},
               "stringData": {"ISSUES_APP_ID": str(app["id"]), "ISSUES_PRIVATE_KEY": app["pem"],
                              "ISSUES_WEBHOOK_SECRET": app["webhook_secret"]}}
    # No key in process arguments, files, shell history or last-applied annotations.
    return subprocess.run(kube + ["create", "-f", "-"], input=json.dumps(payload),
                          text=True, capture_output=True).returncode == 0


class Setup(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, body, status=200):
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(("<!doctype html><meta charset=utf-8><title>Diplomacie</title>" + body).encode())

    def do_GET(self):
        server = self.server
        path = urlsplit(self.path)
        if self.headers.get("Host") != server.host:
            return self.reply("Host", 403)
        if path.path == "/" + server.state:
            raw = html.escape(json.dumps(manifest("http://" + server.host)), quote=True)
            return self.reply(
                "<h1>Diplomacie · GitHub Issues</h1>"
                "<p>Přihlas se na GitHubu jako toustovac007. Vytvoříš soukromou aplikaci s právem spravovat Issues. "
                "Klíče se uloží do Kubernetes v namespace diplomacy.</p>"
                "<p>Při instalaci vyber pouze repozitář toustovac007/diplomacy.</p>"
                f'<form method="post" action="https://github.com/settings/apps/new?state={server.state}">'
                f'<input type="hidden" name="manifest" value="{raw}">'
                "<button>Pokračovat na GitHub</button></form>")
        params = parse_qs(path.query)
        code = params.get("code", [""])[0]
        if (path.path != "/callback" or params.get("state") != [server.state]
                or not re.fullmatch(r"[a-zA-Z0-9_-]{1,256}", code)):
            return self.reply("Neplatná žádost.", 400)
        try:
            result = requests.post(f"https://api.github.com/app-manifests/{code}/conversions",
                                   timeout=20, allow_redirects=False)
            result.raise_for_status()
            app = result.json()
            if (app["owner"]["login"].lower() != OWNER or not app["webhook_secret"] or not app["pem"]
                    or not re.fullmatch("[a-z0-9-]+", app["slug"])
                    or app["permissions"].get("issues") != "write"
                    or set(app["permissions"]) - {"issues", "metadata"}):
                return self.reply("Nesprávný vlastník nebo oprávnění. Klíče nebyly uloženy.", 400)
            if not save_secret(server.kube, app):
                return self.reply("Kubernetes odmítl uložení klíčů. Zkontroluj oprávnění.", 500)
        except (requests.RequestException, ValueError, KeyError, TypeError, OSError):
            return self.reply("Registraci se nepodařilo dokončit. Zkontroluj GitHub a připojení.", 502)
        server.done = True
        url = "https://github.com/apps/" + app["slug"] + "/installations/new"
        print("Klíče uloženy. Dokonči instalaci pouze pro diplomacy.", flush=True)
        self.reply(f'<h1>Klíče uloženy</h1><p>Vyber Only select repositories a pouze diplomacy.</p>'
                   f'<a href="{url}">Dokončit instalaci na GitHubu</a>')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--kubeconfig", type=Path, default=Path.home() / "Downloads/student-cluster.yaml")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    kube = ["kubectl", "--kubeconfig", str(args.kubeconfig.resolve(strict=True)), "--context", "student-cluster",
            "--namespace", "diplomacy", "--request-timeout=20s"]
    if subprocess.check_output(kube + ["get", "secret", NAME, "--ignore-not-found", "-o", "name"]).strip():
        raise SystemExit("Secret diplomacy-issues již existuje. Nebyl změněn.")
    with HTTPServer(("127.0.0.1", 0), Setup) as server:
        server.state = secrets.token_urlsafe(32)
        server.host = "127.0.0.1:" + str(server.server_port)
        server.kube, server.done, server.timeout = kube, False, 2
        url = "http://" + server.host + "/" + server.state
        print(url, flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        until = time.monotonic() + 900
        while not server.done and time.monotonic() < until:
            server.handle_request()
        if not server.done:
            raise SystemExit("Platnost odkazu vypršela. Spusť průvodce znovu.")


if __name__ == "__main__":
    main()
