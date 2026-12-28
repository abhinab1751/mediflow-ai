"""Paying for a check-up online. A stand-in plays Razorpay, so no test needs a key or the internet."""

import hashlib
import hmac
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.main import app
from backend.app.models import AuditEvent, CheckupBooking, Payment
from backend.app.services import razorpay_service
from backend.tests.test_appointments import patient
from backend.tests.test_checkups import book, clinic, mark, mine, move_to_today
from backend.tests.test_workflow import doctor
from backend.tests.tokens import auth

client = TestClient(app)
KEYS = ("rzp_test_abc", "secret")


class FakeRazorpay:
    """Answers like api.razorpay.com. Everything above httpx is the real code."""

    def __init__(self):
        self.orders, self.payments, self.refunds = {}, {}, {}
        self.down = self.refunds_fail = self.captures_by_itself = False
        self.calls = []

    def pay(self, order_id, status="captured"):
        payment_id = f"pay_{len(self.payments) + 1}"
        self.payments[payment_id] = {"id": payment_id, "order_id": order_id, "status": status}
        text = f"{order_id}|{payment_id}".encode()
        return {"payment_id": payment_id,
                "signature": hmac.new(KEYS[1].encode(), text, hashlib.sha256).hexdigest()}

    def request(self, method, url, auth, timeout, json=None, headers=None):
        path = url.removeprefix(razorpay_service.API).strip("/").split("/")
        self.calls.append((method, "/".join(path)))
        if self.down:
            raise httpx.ConnectError("no internet")
        if auth != KEYS:
            return httpx.Response(401, json={})
        if path == ["orders"]:
            order_id = f"order_{len(self.orders) + 1}"
            self.orders[order_id] = json
            return httpx.Response(200, json={"id": order_id})
        if path[0] == "orders":
            return httpx.Response(200, json={"items": [
                p for p in self.payments.values() if p["order_id"] == path[1]]})
        payment = self.payments[path[1]]
        if path[2] == "capture":
            payment["status"] = "captured"
            return httpx.Response(400 if self.captures_by_itself else 200, json={})
        if self.refunds_fail:
            return httpx.Response(400, json={"error": {}})
        payment["status"] = "refunded"
        self.refunds.setdefault(headers["X-Refund-Idempotency"], payment["id"])
        return httpx.Response(200, json={"id": "rfnd_1", "status": "processed"})


@pytest.fixture
def razorpay(db, monkeypatch):
    fake = FakeRazorpay()
    monkeypatch.setattr(razorpay_service, "_keys", lambda: KEYS)
    monkeypatch.setattr(razorpay_service.httpx, "request", fake.request)
    return fake


def post(booking_id, step, headers=None, json=None):
    return client.post(f"/checkups/{booking_id}/{step}", json=json, headers=headers or patient())


def booked(headers=None):
    return book(headers or patient()).json()["id"]


def paid(razorpay):
    booking_id = booked()
    order = post(booking_id, "pay").json()
    assert post(booking_id, "pay/done", json=razorpay.pay(order["order_id"])).status_code == 200
    return booking_id


def test_pay_and_see_it_on_both_sides(razorpay, db):
    booking_id = booked()
    assert (mine(patient())[0]["payment"], mine(patient())[0]["can_pay"]) == (None, True)
    order = post(booking_id, "pay").json()
    assert order == {"paid": False, "key_id": KEYS[0], "order_id": "order_1", "amount": 99900,
                     "currency": "INR"}
    done = post(booking_id, "pay/done", json=razorpay.pay("order_1"))
    assert done.json() == {"payment": "paid", "can_pay": False}
    assert mine(patient())[0]["payment"] == clinic()[0]["payment"] == "paid"
    with db() as session:
        assert {"payment.start", "payment.paid"} <= set(session.scalars(select(AuditEvent.action)))


def test_razorpay_learns_only_the_amount_and_our_number(razorpay):
    post(booked(), "pay")
    order = razorpay.orders["order_1"]
    assert set(order) == {"amount", "currency", "receipt"} and uuid.UUID(order["receipt"])


def test_the_secret_never_reaches_the_page(razorpay):
    assert KEYS[1] not in post(booked(), "pay").text


def test_without_keys_patients_pay_at_the_clinic():
    booking_id = booked()
    assert mine(patient())[0]["can_pay"] is False
    assert post(booking_id, "pay").status_code == 503
    assert post(booking_id, "cancel").json()["status"] == "cancelled"


def test_a_live_key_is_ignored(razorpay, monkeypatch):
    monkeypatch.setattr(razorpay_service, "_keys", lambda: ("rzp_live_abc", "secret"))
    assert mine(patient()) == [] and post(booked(), "pay").status_code == 503
    assert mine(patient())[0]["can_pay"] is False and razorpay.calls == []


def test_a_wrong_secret_says_not_set_up(razorpay, monkeypatch):
    monkeypatch.setattr(razorpay_service, "_keys", lambda: (KEYS[0], "wrong"))
    assert post(booked(), "pay").status_code == 503


def test_two_clicks_use_one_order(razorpay):
    booking_id = booked()
    assert post(booking_id, "pay").json() == post(booking_id, "pay").json()
    assert len(razorpay.orders) == 1


def test_a_false_signature_is_refused(razorpay, db):
    booking_id = booked()
    post(booking_id, "pay")
    real = razorpay.pay("order_1", status="failed")
    for wrong in ({**real, "signature": "0" * 64}, {**real, "signature": "é"},
                  {**real, "payment_id": "pay_9"}, razorpay.pay("order_of_someone_else")):
        assert post(booking_id, "pay/done", json=wrong).status_code == 400
    assert mine(patient())[0]["payment"] == "started"
    # A right signature is not enough either: Razorpay itself says that this one failed.
    assert post(booking_id, "pay/done", json=real).json()["payment"] == "started"


def test_a_payment_is_found_after_the_connection_was_lost(razorpay):
    booking_id = booked()
    post(booking_id, "pay")
    assert post(booking_id, "pay/check").json() == {"payment": "started", "can_pay": True}
    razorpay.pay("order_1")
    assert post(booking_id, "pay").json() == {"paid": True}  # not asked to pay again
    assert mine(patient())[0]["payment"] == "paid"


@pytest.mark.parametrize("by_itself", [False, True])
def test_money_that_is_only_set_aside_is_captured(razorpay, by_itself):
    razorpay.captures_by_itself = by_itself  # then our own capture is refused
    booking_id = booked()
    post(booking_id, "pay")
    done = razorpay.pay("order_1", status="authorized")
    assert post(booking_id, "pay/done", json=done).json()["payment"] == "paid"


def test_the_patient_cancels_and_gets_the_money_back_once(razorpay):
    booking_id = paid(razorpay)
    for _ in range(2):
        reply = post(booking_id, "cancel").json()
        assert (reply["status"], reply["payment"]) == ("cancelled", "refunded")
    assert len(razorpay.refunds) == 1
    assert sum(path.endswith("/refund") for _, path in razorpay.calls) == 1


def test_the_clinic_cancels_and_the_money_goes_back(razorpay):
    booking_id = paid(razorpay)
    assert mark(booking_id, "cancel", "The lab is closed").json()["payment"] == "refunded"
    assert mine(patient())[0]["payment"] == "refunded"


@pytest.mark.parametrize("problem", ["down", "refunds_fail"])
def test_a_refund_that_fails_stays_due_and_is_tried_again(razorpay, problem):
    booking_id = paid(razorpay)
    setattr(razorpay, problem, True)
    reply = post(booking_id, "cancel").json()
    assert (reply["status"], reply["payment"]) == ("cancelled", "refund_due")
    setattr(razorpay, problem, False)
    assert post(booking_id, "pay/check").json()["payment"] == "refunded"


def test_a_refund_made_on_razorpays_page_is_not_made_again(razorpay):
    booking_id = paid(razorpay)
    razorpay.refunds_fail = True
    post(booking_id, "cancel")
    razorpay.payments["pay_1"]["status"] = "refunded"
    assert post(booking_id, "pay/check").json()["payment"] == "refunded"


def test_paying_in_an_open_window_after_cancelling_is_refunded(razorpay):
    booking_id = booked()
    post(booking_id, "pay")
    assert post(booking_id, "cancel").json()["payment"] == "started"
    done = razorpay.pay("order_1")
    assert post(booking_id, "pay/done", json=done).json()["payment"] == "refunded"


def test_a_payment_that_was_never_confirmed_is_refunded_when_cancelling(razorpay):
    booking_id = booked()
    post(booking_id, "pay")
    razorpay.pay("order_1")  # and the browser closed before it could tell us
    assert post(booking_id, "cancel").json()["payment"] == "refunded"


def test_a_cancelled_or_past_booking_cannot_be_paid(razorpay, db):
    first = booked()
    post(first, "cancel")
    assert post(first, "pay").status_code == 409
    book(patient("patient_b"))
    with db.begin() as session:
        session.delete(session.get(CheckupBooking, uuid.UUID(first)))
    move_to_today(db)
    assert mine(patient("patient_b"))[0]["can_pay"] is False
    assert post(mine(patient("patient_b"))[0]["id"], "pay",
                patient("patient_b")).status_code == 409


def test_the_payment_belongs_to_one_patient(razorpay):
    booking_id = booked()
    done = {"payment_id": "pay_1", "signature": "x"}
    for step, json in (("pay", None), ("pay/done", done), ("pay/check", None)):
        assert post(booking_id, step, patient("patient_b"), json).status_code == 404
        assert post(booking_id, step, doctor(), json).status_code == 403
        assert client.post(f"/checkups/{booking_id}/{step}", json=json).status_code == 401
    assert razorpay.calls == []


def test_a_price_change_does_not_change_the_amount(razorpay):
    booking_id = booked()
    client.put("/admin/prices/basic", json={"price": 1}, headers=auth("boss", ("admin",)))
    assert post(booking_id, "pay").json()["amount"] == 99900


def test_nothing_is_saved_when_razorpay_does_not_answer(razorpay, db):
    booking_id = booked()
    razorpay.down = True
    assert post(booking_id, "pay").status_code == 503
    with db() as session:
        assert session.scalars(select(Payment)).all() == []
    razorpay.down = False
    assert post(booking_id, "pay").status_code == 200
