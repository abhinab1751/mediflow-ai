"""Sets up sign-up, forgotten passwords, emails, Google login and the website's own access to
accounts, and updates the database.

  python -m scripts.setup_login

Safe to run again, for example after adding the Google key to .env. Accounts are kept.

Online (APP_ENV=production) it does not use Docker. It then also lets only WEB_APP_URL use the login,
and switches the demo accounts off, because everybody can read their passwords on GitHub.
"""

import json
import secrets
import subprocess
import sys
from datetime import datetime
from pathlib import Path

from sqlalchemy import select

from backend.app.core.config import get_settings, online_problems
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services.accounts import DEMO_ACCOUNTS
from scripts.keycloak_admin import Keycloak

ROOT = Path(__file__).parents[1]
DATA = "/opt/keycloak/data"


def docker(*command: str) -> str:
    try:
        done = subprocess.run(["docker", *command], cwd=ROOT, text=True, check=True,
                              stdout=subprocess.PIPE)
    except FileNotFoundError:
        sys.exit("Docker was not found. Please start Docker Desktop first.")
    except subprocess.CalledProcessError:  # Docker has printed the reason
        sys.exit(f"This did not work: docker {' '.join(command)}")
    return done.stdout.strip()


def keep_accounts() -> None:
    """Moves accounts out of an older container, which would lose them when it is replaced."""
    container = docker("compose", "ps", "--all", "--quiet", "keycloak")
    if not container:
        return
    mounts = json.loads(docker("inspect", "--format", "{{json .Mounts}}", container))
    if any(mount["Destination"] == DATA for mount in mounts):
        return
    backup = ROOT / "data" / f"keycloak-backup-{datetime.now():%Y%m%d-%H%M%S}"  # not in git
    backup.mkdir(parents=True)
    print(f"Moving the accounts to a safe place. A backup stays in {backup.relative_to(ROOT)}")
    docker("compose", "stop", "keycloak")  # so that the copied file is complete
    docker("cp", f"{container}:{DATA}/h2", str(backup))
    docker("compose", "run", "--rm", "--no-deps", "--user", "0", "--entrypoint", "sh",
           "--volume", f"{backup}:/backup:ro", "keycloak", "-c",
           # Accounts that are already in the safe place are never replaced.
           f"[ -e {DATA}/h2 ] || (cp -r /backup/h2 {DATA}/h2 && chown -R 1000:0 {DATA}/h2)")


def set_up_realm(keycloak: Keycloak) -> None:
    settings = get_settings()
    smtp = {"host": settings.smtp_host, "port": str(settings.smtp_port),
            "from": settings.smtp_from, "fromDisplayName": "MediFlow"}
    if settings.smtp_user:
        smtp |= {"auth": "true", "user": settings.smtp_user,
                 "password": settings.smtp_password.get_secret_value(),
                 "ssl" if settings.smtp_port == 465 else "starttls": "true"}
    keycloak.call("PUT", json={
        "displayName": "MediFlow",
        "loginTheme": "mediflow",
        "registrationAllowed": True,
        "registrationEmailAsUsername": True,
        "verifyEmail": True,  # nobody can use an email address that is not theirs
        "resetPasswordAllowed": True,
        "smtpServer": smtp,
    })
    if not keycloak.call("GET", "/roles/reception", missing_ok=True):
        keycloak.call("POST", "/roles", json={
            "name": "reception", "description": "Books for walk-in patients and people who phone"})
    client = keycloak.call("GET", "/clients", params={"clientId": "mediflow-web"})[0]
    web_app = settings.web_app_url.rstrip("/")
    client["baseUrl"] = f"{web_app}/"
    if settings.online:
        client |= {"redirectUris": [f"{web_app}/*"], "webOrigins": [web_app]}
    keycloak.call("PUT", f"/clients/{client['id']}", json=client)
    # Many people have one name only.
    profile = keycloak.call("GET", "/users/profile")
    for attribute in profile["attributes"]:
        if attribute["name"] == "lastName":
            attribute.pop("required", None)
    keycloak.call("PUT", "/users/profile", json=profile)


def set_up_google(keycloak: Keycloak) -> str:
    settings = get_settings()
    client_id = settings.google_client_id
    secret = settings.google_client_secret.get_secret_value()
    path = "/identity-provider/instances"
    before = keycloak.call("GET", f"{path}/google", missing_ok=True)
    if not (client_id and secret):
        if before:
            keycloak.call("PUT", f"{path}/google", json={**before, "enabled": False})
        return "off. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env, then run this again"
    google = {
        "alias": "google", "providerId": "google", "enabled": True,
        "trustEmail": True,  # Google has checked the address already
        "config": {"clientId": client_id, "clientSecret": secret,
                   "defaultScope": "openid profile email",
                   "prompt": "select_account"},  # a shared computer must ask who it is
    }
    if before:
        keycloak.call("PUT", f"{path}/google", json={**before, **google})
    else:
        keycloak.call("POST", path, json=google)
    return "on"


def server_secret() -> str:
    """From .env. The first time, a new one is made and added to the end of .env."""
    secret = get_settings().keycloak_server_secret.get_secret_value()
    if secret:
        return secret
    secret = secrets.token_urlsafe(32)
    env = ROOT / ".env"
    before = env.read_text(encoding="utf-8") if env.exists() else ""
    gap = "\n" if before and not before.endswith("\n") else ""
    with env.open("a", encoding="utf-8") as file:
        file.write(f"{gap}\n# Made by scripts/setup_login.py. Never share it.\n"
                   f"KEYCLOAK_SERVER_SECRET={secret}\n")
    print("Added KEYCLOAK_SERVER_SECRET to .env.")
    return secret


def set_up_server_access(keycloak: Keycloak) -> None:
    """Lets the admin page add doctors and reception staff. It can manage users and read settings."""
    wanted = {"clientId": "mediflow-server", "name": "MediFlow server", "enabled": True,
              "publicClient": False, "secret": server_secret(), "serviceAccountsEnabled": True,
              "standardFlowEnabled": False, "directAccessGrantsEnabled": False,
              "fullScopeAllowed": False}  # its tokens hold only the two roles below

    def find(name: str) -> dict | None:
        return next(iter(keycloak.call("GET", "/clients", params={"clientId": name})), None)

    before = find("mediflow-server")
    if before:
        keycloak.call("PUT", f"/clients/{before['id']}", json={**before, **wanted})
    else:
        keycloak.call("POST", "/clients", json=wanted)
    server = f"/clients/{find('mediflow-server')['id']}"
    # Keycloak's admin API refuses every token without this scope.
    scope = next(s for s in keycloak.call("GET", "/client-scopes") if s["name"] == "kc-admin-api")
    keycloak.call("PUT", f"{server}/default-client-scopes/{scope['id']}")
    account = keycloak.call("GET", f"{server}/service-account-user")
    manager = find("realm-management")["id"]
    roles = [keycloak.call("GET", f"/clients/{manager}/roles/{name}")
             for name in ("manage-users", "view-realm")]
    keycloak.call("POST", f"/users/{account['id']}/role-mappings/clients/{manager}", json=roles)
    keycloak.call("POST", f"{server}/scope-mappings/clients/{manager}", json=roles)


def reconnect_demo_accounts(keycloak: Keycloak) -> None:
    """A demo account that Keycloak made again has a new id. Points our records to it."""
    with get_session_factory().begin() as session:
        for name in DEMO_ACCOUNTS:
            account = keycloak.find_user(name)
            if not account or session.scalar(
                    select(User).where(User.oidc_subject == account["id"])):
                continue
            old = session.scalars(select(User).where(User.username == name)
                                  .order_by(User.created_at.desc()).limit(1)).first()
            if old:
                old.oidc_subject = account["id"]
                print(f"Connected {name} to its earlier records again.")


def switch_off_demo_accounts(keycloak: Keycloak) -> None:
    for name in DEMO_ACCOUNTS:
        if account := keycloak.find_user(name):
            keycloak.call("PUT", f"/users/{account['id']}", json={**account, "enabled": False})
            keycloak.call("POST", f"/users/{account['id']}/logout")
            print(f"Switched off {name}.")


def check_online(settings) -> None:
    problems = online_problems(settings)
    if len(settings.keycloak_admin_password.get_secret_value()) < 12:
        problems.append("KEYCLOAK_ADMIN_PASSWORD must have at least 12 characters")
    if not settings.smtp_user:  # nobody could confirm an email address
        problems.append("SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM must be set")
    if problems:
        sys.exit("Please change these settings first: " + "; ".join(problems))


def main() -> None:
    online = get_settings().online
    if online:
        check_online(get_settings())
    else:
        keep_accounts()
        docker("compose", "up", "--detach", "--wait", "db")
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=ROOT, check=True)
    if not online:
        docker("compose", "up", "--detach")
    print("Waiting for Keycloak...")
    keycloak = Keycloak(wait_seconds=180)
    set_up_realm(keycloak)
    google = set_up_google(keycloak)
    set_up_server_access(keycloak)
    if online:
        switch_off_demo_accounts(keycloak)
    else:
        reconnect_demo_accounts(keycloak)
    settings = get_settings()
    print("\nLogin is ready.")
    print("  Sign-up and forgotten passwords: on")
    print(f"  Google: {google}")
    print("  Adding doctors and reception staff on the admin page: on. Start the website's server again now")
    print("  Emails: " + (f"sent with {settings.smtp_host}" if settings.smtp_user
                          else "test inbox at http://127.0.0.1:8025"))


if __name__ == "__main__":
    main()
