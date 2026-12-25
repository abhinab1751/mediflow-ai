"""The clinician's note reaches the patient. The internal comment never does."""

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app
from backend.tests.test_review import doctor, make_draft
from backend.tests.tokens import auth

client = TestClient(app)
INTERNAL = "Internal: ask a colleague."
NOTE = "Please drink fluids and book a visit if this lasts a week."


def decide(draft_id, action="approve", **body):
    return client.post(f"/review/drafts/{draft_id}/{action}", json=body, headers=doctor())


def intake(headers, intake_id):
    return client.get(f"/intakes/{intake_id}", headers=headers)


@pytest.mark.parametrize("action", ["approve", "reject"])
def test_patient_sees_the_note_but_never_the_internal_comment(action):
    headers, intake_id, draft_id = make_draft()
    assert intake(headers, intake_id).json()["clinician_note"] is None
    assert decide(draft_id, action, comment=INTERNAL, patient_note=NOTE).status_code == 200

    one = intake(headers, intake_id)
    assert one.json()["clinician_note"]["text"] == NOTE
    assert one.json()["clinician_note"]["written_at"]
    everything = client.get("/intakes", headers=headers)
    assert everything.json()[0]["clinician_note"]["text"] == NOTE
    drafts = client.get(f"/intakes/{intake_id}/drafts", headers=headers)
    for response in (one, everything, drafts):
        assert INTERNAL not in response.text


def test_a_review_with_only_an_internal_comment_shows_the_patient_nothing():
    # Reviews saved before this feature look like this too.
    headers, intake_id, draft_id = make_draft()
    decide(draft_id, comment=INTERNAL)
    response = intake(headers, intake_id)
    assert response.json()["clinician_note"] is None and INTERNAL not in response.text


def test_a_blank_note_is_not_saved():
    headers, intake_id, draft_id = make_draft()
    decide(draft_id, patient_note="   ")
    assert intake(headers, intake_id).json()["clinician_note"] is None


def test_a_note_does_not_replace_the_reason_for_rejecting():
    _, _, draft_id = make_draft()
    assert decide(draft_id, "reject", patient_note=NOTE).status_code == 422


def test_a_note_that_is_too_long_is_refused():
    _, _, draft_id = make_draft()
    assert decide(draft_id, patient_note="x" * 1001).status_code == 422


def test_the_newest_note_is_shown():
    headers, intake_id, first = make_draft()
    decide(first, patient_note="First note.")
    second = client.post(f"/intakes/{intake_id}/draft", headers=headers).json()["draft_id"]
    decide(second, patient_note="Second note.")
    assert intake(headers, intake_id).json()["clinician_note"]["text"] == "Second note."


def test_notes_stay_with_their_own_patient_and_intake():
    headers_a, intake_a, draft_a = make_draft("patient_a")
    headers_b, intake_b, _ = make_draft("patient_b")
    decide(draft_a, patient_note=NOTE)
    assert intake(headers_b, intake_a).status_code == 404
    assert intake(headers_b, intake_b).json()["clinician_note"] is None
    assert NOTE not in client.get("/intakes", headers=headers_b).text


def test_clinicians_see_both_texts_in_the_history():
    _, _, draft_id = make_draft()
    decide(draft_id, comment=INTERNAL, patient_note=NOTE)
    row = client.get("/review/history", headers=doctor()).json()[0]
    past = client.get(f"/review/drafts/{draft_id}", headers=doctor()).json()["history"][0]
    for item in (row, past):
        assert item["comment"] == INTERNAL and item["patient_note"] == NOTE
    assert client.get("/review/history", headers=auth("patient_a")).status_code == 403
