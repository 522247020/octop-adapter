"""Run against an isolated local Docker instance: python3 tests/runtime_smoke.py [--desktop]."""

import argparse
import json
import secrets
import subprocess
import time
from contextlib import ExitStack
from pathlib import Path
from uuid import uuid4

import requests
import yaml


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


class Instance:
    def __init__(self, image, service, stack):
        self.name = "octop-smoke-" + uuid4().hex[:12]
        self.image = image
        self.args = []
        for env in service["environment"]:
            self.args.extend(["-e", env])
        for index, bind in enumerate(service["binds"]):
            _, target = bind.split(":")
            volume = self.name + "-" + str(index)
            docker("volume", "create", volume)
            stack.callback(docker, "volume", "rm", volume)
            self.args.extend(["-v", volume + ":" + target])
        stack.callback(self.remove)
        self.base = ""

    def start(self):
        docker("run", "-d", "--name", self.name, "-p", "127.0.0.1::8088", *self.args, self.image)
        self.base = "http://" + docker("port", self.name, "8088/tcp").splitlines()[0]
        for _ in range(90):
            try:
                if requests.get(self.base + "/api/health", timeout=2).ok:
                    return
            except requests.RequestException:
                pass
            time.sleep(1)
        raise RuntimeError("Octop did not become healthy")

    def remove(self):
        subprocess.run(["docker", "rm", "-f", self.name], check=False, capture_output=True)

    def api(self, path, payload=None, token=None, expected=200):
        response = requests.request(
            "POST" if payload is not None else "GET",
            self.base + "/api/" + path,
            json=payload,
            headers={"Authorization": "Bearer " + token} if token else {},
            timeout=60,
        )
        assert response.status_code == expected, (path, response.status_code, expected)
        return response.json() if response.content else None

    def install_desktop(self, token):
        lock_errors = (
            "Could not get lock", "Unable to lock",
            "Another apt/dpkg process is using the package manager.",
            "另一个 apt/dpkg 进程正在占用软件包管理器",
        )
        for attempt in range(12):
            busy = False
            success = False
            with requests.post(
                self.base + "/api/desktop/install",
                headers={"Authorization": "Bearer " + token},
                stream=True, timeout=(10, 900),
            ) as response:
                response.raise_for_status()
                for line in response.iter_lines(decode_unicode=True):
                    if not line.startswith("data: "):
                        continue
                    event = json.loads(line[6:])
                    message = event.get("log", "")
                    if message:
                        print(message, flush=True)
                        if any(error in message for error in lock_errors):
                            busy = True
                    if event.get("done"):
                        success = event.get("success")
                        break
            if success:
                break
            if not busy or attempt == 11:
                raise RuntimeError("desktop installer failed")
            # The official first-run service may still be installing bubblewrap.
            time.sleep(10)
        status = self.api("desktop/status", token=token)
        assert status["ok"], status["setup_state"]
        # The base image may lack ss/netstat, so verify the kernel listener directly.
        tables = docker("exec", self.name, "cat", "/proc/net/tcp", "/proc/net/tcp6")
        listeners = [
            row.split()[1].split(":")[0] for row in tables.splitlines()
            if len(row.split()) > 3 and row.split()[3] == "0A"
            and row.split()[1].endswith(":170C")  # TCP port 5900
        ]
        assert listeners and set(listeners) <= {"0100007F", "00000000000000000000000001000000"}, listeners


def verify(app, desktop):
    app.start()
    status = app.api("setup/status")
    assert status["wizard_password_required"] and status["wizard_password_exists"]
    wizard_path = status["wizard_password_path"]
    assert wizard_path == "/data/octop-login.txt"
    assert docker("exec", app.name, "readlink", "-f", wizard_path) == "/data/.octop/octop-login.txt"
    wizard = docker("exec", app.name, "cat", wizard_path)
    assert docker("exec", app.name, "stat", "-Lc", "%a", wizard_path) == "600"
    if not status["database_bound"]:
        app.api("setup/database", {"driver": "sqlite"})
    app.api("setup/begin", {}, expected=403)
    token = app.api("setup/verify-password", {"password": wizard})["wizard_token"]
    username = "runtime-smoke"
    password = "Aa9" + secrets.token_hex(16)
    login = {"username": username, "password": password}
    created = app.api("setup/initial-admin", login, token, 201)
    app.api("setup/finish", {}, created["access_token"])
    native = app.api("auth/login", login)["access_token"]
    identity = app.api("auth/me", token=native)
    assert identity["role"] == "admin" and identity["username"] == username
    password2 = "Aa9" + secrets.token_hex(16)
    app.api("auth/change-password", {"old_password": password, "new_password": password2}, native, 204)
    token2 = app.api("auth/login", {"username": username, "password": password2})["access_token"]
    print("Wizard password verified, admin created, password changed and native login succeeded.", flush=True)

    print("Fresh desktop state:", app.api("desktop/status", token=token2)["setup_state"], flush=True)
    for directory in ("Desktop", "Documents", "Downloads"):
        docker("exec", app.name, "sh", "-c", 'printf smoke > "$1"', "sh", "/root/" + directory + "/octop-smoke.txt")
    if desktop:
        app.install_desktop(token2)
        docker("exec", "-e", "DISPLAY=:99", app.name, "xfce4-terminal", "--disable-server",
               "-x", "sh", "-c", "printf gui > /root/Desktop/octop-gui-smoke.txt")
    app.remove()
    app.start()
    login2 = app.api("auth/login", {"username": username, "password": password2})
    me = app.api("auth/me", token=login2["access_token"])
    assert me["id"] == identity["id"]
    assert not app.api("setup/status")["setup_required"]
    for directory in ("Desktop", "Documents", "Downloads"):
        assert docker("exec", app.name, "cat", "/root/" + directory + "/octop-smoke.txt") == "smoke"
    print("Recreated container retained the account and three desktop user folders.", flush=True)
    state = app.api("desktop/status", token=login2["access_token"])["setup_state"]
    print("Recreated desktop state:", state, flush=True)
    if desktop:
        app.install_desktop(login2["access_token"])
        assert docker("exec", app.name, "cat", "/root/Desktop/octop-gui-smoke.txt") == "gui"
        print("Reinstalled desktop reached ready with the same user file.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--desktop", action="store_true", help="exercise the upstream desktop package installer twice")
    parser.add_argument("--image", help="use a local copy of the manifest's service image")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    service = yaml.safe_load((root / "lzc-manifest.yml").read_text())["services"]["octop"]
    with ExitStack() as resources:
        verify(Instance(args.image or service["image"], service, resources), args.desktop)
