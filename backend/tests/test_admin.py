"""The admin page: adding and removing doctors, and changing check-up prices."""

import time
import uuid
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.main import app
from backend.app.models import Appointment, AuditEvent, CheckupPrice, User
from backend.app.services.keycloak_service import NO_ANSWER, get_keycloak
from backend.tests.test_appointments import book as book_doctor
from backend.tests.test_appointments import mine, patient, set_hours
from backend.tests.test_checkups import book as book_checkup
from backend.tests.tokens import auth

client = TestClient(app)
ADMIN = auth("boss", ("admin",))
NOBODY = "00000000-0000-4000-8000-000000000000"
NEW = {"email": "New.Doctor@example.com", "full_name": "Dr N Doctor"}


class FakeKeycloak:
    def __init__(self):
        self.accounts, self.role_names = {}, {}
        self.signed_out, self.invites = [], []
        self.mail_works, self.down = True, False

    def add(self, email, roles=("patient",), verified=True, name="Asha Das"):
        account_id = str(uuid.uuid4())
        self.accounts[account_id] = {
            "id": account_id, "username": email, "email": email, "firstName": name,
            "emailVerified": verified, "enabled": True}
        self.role_names[account_id] = set(roles)
        return account_id

    def members(self, role):
        return [a for a in self.accounts.values() if role in self.role_names[a["id"]]]

    def find(self, email):
        return next((a for a in self.accounts.values() if a["email"] == email), None)

    def roles(self, account_id):
        return self.role_names.get(account_id, set())

    def create(self, email, full_name):
        return self.add(email, verified=False, name=full_name)

    def delete(self, account_id):
        del self.accounts[account_id]

    def set_role(self, account_id, role, on):
        if self.down:
            raise HTTPException(*NO_ANSWER)
        (self.role_names[account_id].add if on else self.role_names[account_id].discard)(role)

    def sign_out(self, account_id):
        self.signed_out.append(account_id)

    def send_invite(self, account_id):
        self.invites.append(account_id)
        return self.mail_works


@pytest.fixture(autouse=True)
def keycloak(db):
    fake = FakeKeycloak()
    app.dependency_overrides[get_keycloak] = lambda: fake
    return fake


def doctors():
    return client.get("/admin/doctors", headers=ADMIN).json()


def add(**changes):
    return client.post("/admin/doctors", json=NEW | changes, headers=ADMIN)


def remove(account_id):
    return client.delete(f"/admin/doctors/{account_id}", headers=ADMIN)


def prices():
    return client.get("/public/checkups/prices").json()


def set_price(price, key="basic", headers=ADMIN):
    return client.put(f"/admin/prices/{key}", json={"price": price}, headers=headers)


def working_doctor(keycloak, db):
    """A doctor with hours, and the Keycloak account that belongs to them."""
    set_hours()
    account_id = keycloak.add("doc_a@example.com", ("patient", "clinician"))
    with db.begin() as session:
        user = session.scalars(select(User).where(User.username == "doc_a")).one()
        user.oidc_subject = account_id
    return account_id


@pytest.mark.parametrize(("method", "path"), [
    ("GET", "/admin/doctors"), ("POST", "/admin/doctors"),
    ("POST", f"/admin/doctors/{NOBODY}/invite"),
    ("DELETE", f"/admin/doctors/{NOBODY}"),
    ("GET", "/admin/reception"), ("POST", "/admin/reception"),
    ("POST", f"/admin/reception/{NOBODY}/invite"),
    ("DELETE", f"/admin/reception/{NOBODY}"),
    ("GET", "/admin/prices"), ("PUT", "/admin/prices/basic")])
def test_only_an_admin_can_open_any_of_it(method, path):
    assert client.request(method, path).status_code == 401
    for role in ("patient", "clinician", "reception"):
        assert client.request(method, path, headers=auth("sam", (role,))).status_code == 403


def test_an_admin_sees_no_patients():
    for path in ("/review/today", "/review/checkups", "/review/queue", "/intakes", "/profile"):
        assert client.get(path, headers=ADMIN).status_code == 403


def test_a_new_person_gets_an_invitation(keycloak):
    reply = add().json()
    assert (reply["result"], reply["email_sent"]) == ("invited", True)
    (shown,) = doctors()
    assert (shown["name"], shown["email"], shown["status"]) == (
        "Dr N Doctor", "new.doctor@example.com", "invited")
    assert keycloak.invites == [shown["id"]]
    assert add().json()["detail"] == "This person is already a doctor."


def test_the_invitation_can_be_sent_again_until_it_is_opened(keycloak):
    keycloak.mail_works = False
    assert add().json()["email_sent"] is False
    (shown,) = doctors()
    path = f"/admin/doctors/{shown['id']}/invite"
    assert client.post(path, headers=ADMIN).json() == {"email_sent": False}
    keycloak.mail_works = True
    assert client.post(path, headers=ADMIN).json() == {"email_sent": True}
    keycloak.accounts[shown["id"]]["emailVerified"] = True
    assert client.post(path, headers=ADMIN).status_code == 409
    assert client.post(f"/admin/doctors/{NOBODY}/invite", headers=ADMIN).status_code == 404


def test_a_failed_invitation_leaves_no_half_account(keycloak):
    keycloak.down = True
    assert add().status_code == 503
    keycloak.down = False
    assert add().json()["result"] == "invited"


def test_an_account_that_exists_is_changed_only_after_a_yes(keycloak):
    account_id = keycloak.add("new.doctor@example.com")
    reply = add().json()
    assert (reply["result"], reply["name"]) == ("confirm", "Asha Das")
    assert doctors() == []
    assert add(confirmed=True).json()["result"] == "added"
    assert [d["id"] for d in doctors()] == [account_id]
    assert keycloak.signed_out == [account_id] and keycloak.invites == []


@pytest.mark.parametrize(("account", "words"), [
    ({"verified": False}, "not confirmed"), ({"roles": ("patient", "admin")}, "admin account"),
    ({"roles": ("clinician",)}, "already a doctor"),
    ({"roles": ("reception",)}, "is reception staff")])
def test_some_accounts_are_refused(keycloak, account, words):
    keycloak.add("new.doctor@example.com", **account)
    reply = add(confirmed=True)
    assert reply.status_code == 409 and words in reply.json()["detail"]


@pytest.mark.parametrize("email", ["", "asha", "asha@example", "a b@example.com", "a@b@c.com"])
def test_a_wrong_email_is_refused(email):
    assert add(email=email).status_code == 422


def test_the_list_shows_who_takes_bookings(keycloak, db):
    working_doctor(keycloak, db)
    keycloak.add("later@example.com", ("clinician",), name="Zoya Khan")
    first, second = doctors()
    assert (first["name"], first["status"], first["coming_up"]) == ("Dr A Sen", "taking", 0)
    assert (second["name"], second["status"]) == ("Zoya Khan", "no_hours")
    book_doctor(patient())
    assert doctors()[0]["coming_up"] == 1


def test_removing_a_doctor_cancels_coming_visits_and_stops_new_ones(keycloak, db):
    account_id = working_doctor(keycloak, db)
    headers = patient()
    assert book_doctor(headers).status_code == 200
    assert remove(account_id).json() == {"cancelled": 1}
    (row,) = mine(headers)
    assert row["status"] == "cancelled" and "left the clinic" in row["clinic_reason"]
    assert client.get("/public/doctors").json() == []
    assert doctors() == [] and keycloak.roles(account_id) == {"patient"}
    assert remove(account_id).status_code == 404


def test_a_removed_doctor_is_out_at_once_and_can_sign_in_again_as_a_patient(keycloak, db):
    account_id = working_doctor(keycloak, db)
    now = int(time.time())
    old = auth("doc_a", ("clinician",), sub=account_id, iat=now - 60)
    assert client.get("/review/queue", headers=old).status_code == 200
    remove(account_id)
    assert client.get("/review/queue", headers=old).status_code == 401
    assert client.get("/public/doctors").json() == []  # the old token did not undo it
    with db.begin() as session:  # as if it was half a minute ago
        user = session.scalars(select(User).where(User.username == "doc_a")).one()
        user.signed_out_at = datetime.fromtimestamp(now - 30, timezone.utc)
    assert client.get("/review/queue", headers=old).status_code == 401
    new = auth("doc_a", sub=account_id, iat=now)
    assert client.get("/me", headers=new).json()["role"] == "patient"


def test_nothing_is_saved_when_keycloak_does_not_answer(keycloak, db):
    account_id = working_doctor(keycloak, db)
    book_doctor(patient())
    keycloak.down = True
    assert remove(account_id).status_code == 503
    with db() as session:
        assert session.scalars(select(Appointment)).one().status == "booked"
        assert session.scalars(select(User).where(User.username == "doc_a")).one().role == (
            "clinician")


def test_reception_staff_are_added_and_removed_like_doctors(keycloak):
    def people():
        return client.get("/admin/reception", headers=ADMIN).json()

    reply = client.post("/admin/reception", json=NEW, headers=ADMIN).json()
    assert (reply["result"], reply["email_sent"]) == ("invited", True)
    (person,) = people()
    assert (person["email"], person["status"]) == ("new.doctor@example.com", "invited")
    assert doctors() == []
    assert client.post("/admin/reception", json=NEW, headers=ADMIN).json()["detail"] == (
        "This person is already reception staff.")
    path = f"/admin/reception/{person['id']}"
    assert client.post(f"{path}/invite", headers=ADMIN).json() == {"email_sent": True}
    assert client.post(f"/admin/doctors/{person['id']}/invite", headers=ADMIN).status_code == 404
    keycloak.accounts[person["id"]]["emailVerified"] = True
    assert people()[0]["status"] == "active"
    old = auth("desk", ("reception",), sub=person["id"], iat=int(time.time()) - 60)
    assert client.get("/reception/day", headers=old).status_code == 200
    assert client.delete(path, headers=ADMIN).json() == {"removed": True}
    assert client.get("/reception/day", headers=old).status_code == 401
    assert people() == [] and client.delete(path, headers=ADMIN).status_code == 404


def test_without_the_secret_the_page_says_what_to_do(monkeypatch):
    from backend.app.core.config import Settings
    from backend.app.services import keycloak_service

    monkeypatch.setattr(keycloak_service, "get_settings",
                        lambda: Settings(_env_file=None, keycloak_server_secret=""))
    app.dependency_overrides.pop(get_keycloak)
    reply = client.get("/admin/doctors", headers=ADMIN)
    assert reply.status_code == 503 and "scripts.setup_login" in reply.json()["detail"]


def test_a_new_price_is_used_everywhere(db):
    assert prices()["basic"] == 999
    changed = set_price(1200).json()
    assert (changed["price"], changed["changed_by"]) == (1200, "boss")
    assert prices()["basic"] == 1200 and prices()["heart"] == 2499
    booked = book_checkup(patient()).json()
    assert booked["package"]["price"] == 1200
    set_price(1300)
    assert prices()["basic"] == 1300
    listed = client.get("/admin/prices", headers=ADMIN).json()
    assert [p["price"] for p in listed] == list(prices().values())
    assert listed[1]["changed_at"] is None
    with db() as session:
        assert session.query(CheckupPrice).count() == 2  # every change is kept
        assert session.scalars(select(AuditEvent.action)).all().count("admin.price") == 2


def test_a_patient_never_books_at_a_price_they_did_not_see():
    headers = patient()
    set_price(1200)
    refused = book_checkup(headers, price=999)
    assert refused.status_code == 409 and "₹1200" in refused.json()["detail"]
    assert book_checkup(headers, price=1200).status_code == 200


def test_the_same_price_again_is_not_a_change(db):
    set_price(999)
    with db() as session:
        assert session.query(CheckupPrice).count() == 0


@pytest.mark.parametrize("price", [0, -5, 1_000_001, 99.5, None])
def test_a_wrong_price_is_refused(price):
    assert set_price(price).status_code == 422
    assert set_price(500, "gold").status_code == 404
