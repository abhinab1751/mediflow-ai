"""Makes someone a doctor. Only the clinic can do this: sign-ups are always patients.

  python -m scripts.doctor add someone@example.com
  python -m scripts.doctor remove someone@example.com
"""

import argparse
import sys

from scripts.keycloak_admin import Keycloak


def main() -> None:
    parser = argparse.ArgumentParser(prog="doctor")
    parser.add_argument("action", choices=("add", "remove"))
    parser.add_argument("email")
    args = parser.parse_args()
    keycloak = Keycloak()
    account = keycloak.find_user(args.email)
    if not account:
        sys.exit(f"There is no account for {args.email}. Ask the person to sign up first.")
    if args.action == "add" and not account.get("emailVerified"):
        # Someone else may have typed this address.
        sys.exit(f"{args.email} has not confirmed the email yet. Ask the person to open the link.")
    role = keycloak.call("GET", "/roles/clinician")
    keycloak.call("POST" if args.action == "add" else "DELETE",
                  f"/users/{account['id']}/role-mappings/realm", json=[role])
    keycloak.call("POST", f"/users/{account['id']}/logout")
    print(f"{args.email} is {'now' if args.action == 'add' else 'no longer'} a doctor. "
          "The person must sign in again.")


if __name__ == "__main__":
    main()
