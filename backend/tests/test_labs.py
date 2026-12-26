import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from agents.safety.radiation import check_tests
from backend.app.main import app
from backend.app.models import AuditEvent, TestOrder
from backend.app.services.appointment_links import clinic_day
from backend.tests.test_prescriptions import DETAILS, seen
from backend.tests.test_workflow import doctor, submit

client = TestClient(app)
LAB = {"name": "Demo Lab", "address": "Ground floor, 1 Test Road, Kolkata", "phone": "000",
       "hours": "7 AM to 6 PM", "tests": [
           {"name": "CBC", "price": 300},
           {"name": "Fasting blood sugar", "price": 100, "prep": "Nothing to eat for 8 hours"}]}
RESULT = "Hemoglobin: 10.8 g/dL (Low)\nPlatelets: 250"


def save_lab(lab_id=None, name="doc_a", **changes):
    lab_id = lab_id or str(uuid.uuid4())
    reply = client.put(f"/review/labs/{lab_id}", json=LAB | changes, headers=doctor(name))
    assert reply.status_code == 200, reply.text
    return lab_id


def body(*names, **changes):
    return {"order_id": str(uuid.uuid4()), "patient_name": "Asha Test", "sex": "female",
            "tests": [{"name": n} for n in names or ["CBC"]], "within_days": 3} | changes


def order(intake_id, data, name="doc_a"):
    return client.post(f"/review/intakes/{intake_id}/tests", json=data, headers=doctor(name))


def step(order_id, name, doc="doc_a", reason=""):
    return client.post(f"/review/test-orders/{order_id}/{name}", json={"reason": reason},
                       headers=doctor(doc))


def mine(headers):
    return client.get("/test-orders", headers=headers).json()


def doctors_list(name="doc_a"):
    return client.get("/review/test-orders", headers=doctor(name)).json()


def analyze(headers, order_id, text=RESULT):
    return client.post("/reports/analyze", headers=headers, json={
        "title": "CBC", "raw_text": text, "order_id": order_id})


def send_result(headers, order_id, text=RESULT):
    report_id = analyze(headers, order_id, text).json()["report_id"]
    client.post(f"/reports/{report_id}/confirm", json={}, headers=headers)
    return report_id


def test_the_patient_sees_what_to_take_where_and_how_to_prepare():
    headers, intake_id = seen()
    lab_id = save_lab()
    data = body("cbc", lab_id=lab_id, note=" Come back with the result. ")
    data["tests"].append({"name": "Fasting blood sugar", "prep": "Nothing to eat for 8 hours"})
    assert order(intake_id, data).status_code == 200
    (page,) = mine(headers)
    assert page["lab"] == {k: LAB[k] for k in ("name", "address", "phone", "hours")}
    assert [(t["name"], t["price"], t["prep"]) for t in page["tests"]] == [
        ("cbc", 300, ""), ("Fasting blood sugar", 100, "Nothing to eat for 8 hours")]
    assert page["due_day"] == (clinic_day() + timedelta(days=3)).isoformat()
    assert page["number"].startswith("TO-") and page["doctor"] == DETAILS
    assert page["status"] == "ordered" and page["note"] == "Come back with the result."


def test_a_lab_that_does_not_do_the_test_is_refused():
    headers, intake_id = seen()
    reply = order(intake_id, body("CBC", "MRI knee", lab_id=save_lab()))
    assert reply.status_code == 409 and "does not do: MRI knee" in reply.json()["detail"]
    assert mine(headers) == []
    assert order(intake_id, body("MRI knee")).status_code == 200  # any lab the patient likes


def test_a_closed_or_changed_lab_does_not_change_a_sent_order():
    headers, intake_id = seen()
    lab_id = save_lab()
    order(intake_id, body(lab_id=lab_id))
    save_lab(lab_id, name="doc_b", address="A new address", active=False)
    assert mine(headers)[0]["lab"]["address"] == LAB["address"]
    assert order(intake_id, body(lab_id=lab_id)).status_code == 409
    started = client.get(f"/review/intakes/{intake_id}/tests", headers=doctor()).json()
    assert started["labs"] == [] and len(started["orders"]) == 1
    assert started["last"] == {"name": "Asha Test", "sex": "female"}


def test_a_double_click_orders_only_once(db):
    _, intake_id = seen()
    data = body()
    assert order(intake_id, data).json() == order(intake_id, data).json()
    with db() as session:
        assert len(session.scalars(select(TestOrder)).all()) == 1
    assert order(intake_id, data, "doc_b").status_code == 404


def test_the_doctor_must_have_called_the_patient_in_and_saved_their_details():
    _, intake_id = submit()
    assert "registration" in order(intake_id, body()).json()["detail"]
    client.put("/review/prescriber", json=DETAILS, headers=doctor())
    reply = order(intake_id, body())
    assert reply.status_code == 409 and "Call in" in reply.json()["detail"]


def test_the_result_comes_back_to_the_doctor_who_ordered():
    headers, intake_id = seen()
    order_id = order(intake_id, body()).json()["id"]
    report_id = analyze(headers, order_id).json()["report_id"]
    assert doctors_list()[0]["status"] == "ordered"  # the patient has not confirmed it yet
    client.post(f"/reports/{report_id}/confirm", json={}, headers=headers)
    (row,) = doctors_list()
    assert row["status"] == "result_in" and row["username"] == "patient_a"
    assert [r["report_id"] for r in row["results"]] == [report_id]
    assert doctors_list("doc_b") == []
    client.post(f"/review/reports/{report_id}/decide", json={"status": "reviewed"},
                headers=doctor())
    assert mine(headers)[0]["status"] == "result_seen"
    assert step(order_id, "complete").json()["status"] == "complete"
    assert analyze(headers, order_id).status_code == 409
    assert step(order_id, "reopen").json()["status"] == "result_seen"


def test_a_second_result_opens_the_question_again():
    headers, intake_id = seen()
    order_id = order(intake_id, body("CBC", "TSH")).json()["id"]
    first = send_result(headers, order_id)
    client.post(f"/review/reports/{first}/decide", json={"status": "reviewed"}, headers=doctor())
    send_result(headers, order_id, "TSH: 2.5 mIU/L and nothing else")
    assert doctors_list()[0]["status"] == "result_in"


def test_a_patient_cannot_answer_the_order_of_someone_else():
    _, intake_id = seen()
    order_id = order(intake_id, body()).json()["id"]
    other, _ = submit("patient_b")
    assert analyze(other, order_id).status_code == 404
    assert mine(other) == [] and doctors_list()[0]["results"] == []


def test_cancel_needs_a_reason_and_no_result():
    headers, intake_id = seen()
    first, second = (order(intake_id, body()).json()["id"] for _ in range(2))
    assert step(first, "cancel").status_code == 422
    assert step(first, "cancel", "doc_b", "wrong test").status_code == 404
    step(first, "cancel", reason="Wrong test")
    page = next(p for p in mine(headers) if p["id"] == first)
    assert (page["status"], page["cancel_reason"]) == ("cancelled", "Wrong test")
    assert step(first, "complete").status_code == 409 and analyze(headers, first).status_code == 409
    send_result(headers, second)
    assert step(second, "cancel", reason="Wrong test").status_code == 409


def test_a_missed_day_is_shown_as_late(db):
    _, intake_id = seen()
    order(intake_id, body(within_days=0))
    assert not doctors_list()[0]["late"]
    with db.begin() as session:
        session.scalars(select(TestOrder)).one().due_day = clinic_day() - timedelta(days=1)
    assert doctors_list()[0]["late"]


def test_withdrawn_consent_hides_the_order_from_the_doctor_only():
    headers, intake_id = seen()
    order_id = order(intake_id, body()).json()["id"]
    client.post("/consent", json={"granted": False}, headers=headers)
    assert doctors_list() == [] and len(mine(headers)) == 1
    assert client.get(f"/review/intakes/{intake_id}/tests", headers=doctor()).status_code == 409
    assert order(intake_id, body()).status_code == 409
    assert step(order_id, "complete").status_code == 409


def test_an_x_ray_in_pregnancy_needs_the_doctors_tick(db):
    headers, intake_id = seen(pregnancy_status="pregnant")
    reply = order(intake_id, body("X-ray chest"))
    assert reply.status_code == 409 and "unborn baby" in reply.json()["detail"]
    warnings = check_tests(["X-ray chest"], age_years=30, pregnancy_status="pregnant")
    assert order(intake_id, body("X-ray chest", accepted=warnings)).status_code == 200
    with db() as session:
        assert session.scalars(select(TestOrder)).one().warnings == warnings


@pytest.mark.parametrize("name, warned", [
    ("X-Ray left wrist", True), ("xray chest", True), ("CT scan head", True), ("HRCT", True),
    ("CT head", True), ("Mammography", True), ("BT CT", False), ("MRI brain", False),
    ("Ultrasound abdomen", False), ("CBC", False), ("Direct Coombs test", False)])
def test_which_tests_use_radiation(name, warned):
    assert bool(check_tests([name], age_years=30, pregnancy_status="pregnant")) is warned


@pytest.mark.parametrize("age, status, warned", [
    (30, None, True), (30, "no", False), (30, "after_birth", False), (70, None, False),
    (5, None, False)])
def test_the_doctor_is_told_when_the_pregnancy_question_was_skipped(age, status, warned):
    assert bool(check_tests(["CT head"], age_years=age, pregnancy_status=status)) is warned


@pytest.mark.parametrize("changes", [
    {"tests": []}, {"tests": [{"name": "CBC"}, {"name": "cbc"}]}, {"name": ""},
    {"tests": [{"name": "CBC", "price": -1}]}])
def test_a_broken_lab_is_refused(changes):
    reply = client.put(f"/review/labs/{uuid.uuid4()}", json=LAB | changes, headers=doctor())
    assert reply.status_code == 422


def test_patients_cannot_open_the_clinic_pages_and_steps_are_logged(db):
    headers, intake_id = seen()
    lab_id = save_lab()
    assert client.get("/review/labs", headers=headers).status_code == 403
    assert client.get("/review/test-orders", headers=headers).status_code == 403
    assert client.put(f"/review/labs/{lab_id}", json=LAB, headers=headers).status_code == 403
    order(intake_id, body())
    with db() as session:
        actions = set(session.scalars(select(AuditEvent.action)))
    assert {"lab.save", "test_order.send"} <= actions
