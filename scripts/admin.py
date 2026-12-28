"""Makes someone an admin of the website, who can add doctors and change prices.

  python -m scripts.admin add someone@example.com
  python -m scripts.admin remove someone@example.com

An admin opens the admin page instead of the patient or doctor pages, so use a separate account.
"""

import argparse
import sys

from scripts.keycloak_admin import Keycloak


def main() -> None:
    parser = argparse.ArgumentParser(prog="admin")
    parser.add_argument("action", choices=("add", "remove"))
    parser.add_argument("email")
    args = parser.parse_args()
    adding = args.action == "add"
    keycloak = Keycloak()
    account = keycloak.find_user(args.email)
    if not account:
        sys.exit(f"There is no account for {args.email}. Sign up on the website first.")
    if adding and not account.get("emailVerified"):
        # Someone else may have typed this address.
        sys.exit(f"{args.email} has not confirmed the email yet. Open the link in the email first.")
    path = f"/users/{account['id']}/role-mappings/realm"
    if adding and any(role["name"] == "clinician" for role in keycloak.call("GET", path)):
        sys.exit(f"{args.email} is a doctor and would lose the doctor pages. Use another account.")
    role = keycloak.call("GET", "/roles/admin")
    keycloak.call("POST" if adding else "DELETE", path, json=[role])
    keycloak.call("POST", f"/users/{account['id']}/logout")
    print(f"{args.email} is {'now' if adding else 'no longer'} an admin. "
          "The person must sign in again.")


if __name__ == "__main__":
    main()
