import io
import time
import uuid
from pathlib import PurePath
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from pypdf import PdfReader
from sqlalchemy.orm import Session, sessionmaker

from agents.report_summary.schemas import DocumentType
from backend.app.api.deps import current_clinician, current_patient, current_user
from backend.app.api.drafts import get_gateway
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services import limits
from backend.app.services.llm_gateway import GatewayError, LLMGateway
from backend.app.services.report_service import (
    analyze_report,
    attach_report_file,
    confirm_report,
    decide_report,
    get_report_file,
    list_clinic_reports,
    list_patient_reports,
)

router = APIRouter(tags=["reports"])


class AnalyzeReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    document_type: DocumentType = "lab_report"
    title: str = Field(min_length=2, max_length=160)
    filename: str | None = Field(default=None, max_length=200)
    report_date: str | None = Field(default=None, max_length=20)
    raw_text: str = Field(min_length=10, max_length=12000)
    order_id: uuid.UUID | None = None  # the test order that this report answers


class ConfirmReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    patient_note: str | None = Field(default=None, max_length=1000)


class DecideReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: Literal["reviewed", "needs_clarification"]
    comment: str | None = Field(default=None, max_length=1000)


def optional_gateway() -> LLMGateway | None:
    """The shared gateway, so reports count towards the daily limit. None if not configured."""
    try:
        return get_gateway()
    except GatewayError:
        return None


MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB cap for synthetic demo uploads
# The type is decided here, never by the uploader: a file sent as text/html could run scripts.
CONTENT_TYPES = {
    ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".webp": "image/webp", ".txt": "text/plain", ".md": "text/plain", ".csv": "text/plain",
    ".json": "text/plain",
}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}


def _read_upload(file: UploadFile, default_name: str) -> tuple[str, str, bytes]:
    """Returns (file name, extension, content), or refuses the file."""
    filename = (file.filename or default_name).strip()
    ext = PurePath(filename).suffix.lower()
    if ext not in CONTENT_TYPES:
        raise HTTPException(
            400,
            "Unsupported file type. Upload a PDF, PNG, JPG, WEBP, TXT, MD, CSV, or JSON file.",
        )
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File is too large (max 5 MB).")
    return filename, ext, data


MAX_TEXT = 12000  # characters
MAX_PDF_SECONDS = 8  # a small file can be made to unpack into a huge one


def _extract_pdf_text(data: bytes) -> str:
    end, pages = time.monotonic() + MAX_PDF_SECONDS, []
    try:
        for page in PdfReader(io.BytesIO(data)).pages[:20]:
            pages.append((page.extract_text() or "").strip())
            if time.monotonic() > end or sum(map(len, pages)) > MAX_TEXT:
                break
    except Exception as exc:  # pypdf raises many types for damaged or locked files
        raise HTTPException(
            422, "This PDF could not be read. It may be damaged or password-protected."
        ) from exc
    return "\n\n".join(p for p in pages if p).strip()


def _extract_image_text(data: bytes) -> str:
    try:
        import pytesseract
        from PIL import Image
    except ImportError:
        return ""
    try:
        image = Image.open(io.BytesIO(data))
        return (pytesseract.image_to_string(image) or "").strip()
    except Exception:
        return ""


@router.post("/reports/extract")
def extract_upload(
    file: UploadFile = File(...),
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    """Extracts text from an uploaded PDF, image, or text report for patient review."""
    limits.check(factory, user.id, "extract")
    filename, ext, data = _read_upload(file, "upload")

    extracted = ""
    notice = None
    kind = "text"

    if ext == ".pdf":
        kind = "pdf"
        extracted = _extract_pdf_text(data)
        if not extracted:
            notice = (
                "No selectable text was found in this PDF (it may be a scanned image). "
                "Please paste or summarize the key lines below before analyzing."
            )
    elif ext in IMAGE_EXTENSIONS:
        kind = "image"
        extracted = _extract_image_text(data)
        if not extracted:
            notice = (
                "Image attached! Automatic OCR is not enabled on this server yet — "
                "please type or paste the key lines from the prescription/report below before analyzing."
            )
    else:
        extracted = data.decode("utf-8", errors="replace").strip()

    return {
        "filename": filename,
        "kind": kind,
        "size_bytes": len(data),
        "extracted_text": extracted.replace("\x00", "")[:MAX_TEXT],
        "notice": notice,
    }


@router.post("/reports/analyze", status_code=201)
def analyze(
    body: AnalyzeReportRequest,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    gateway: LLMGateway | None = Depends(optional_gateway),
) -> dict:
    return analyze_report(
        factory,
        gateway,
        user,
        document_type=body.document_type,
        title=body.title,
        filename=body.filename,
        report_date=body.report_date,
        raw_text=body.raw_text,
        order_id=body.order_id,
    )


@router.post("/reports/{report_id}/confirm")
def confirm(
    report_id: uuid.UUID,
    body: ConfirmReportRequest,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return confirm_report(factory, user, report_id, body.patient_note)


@router.get("/reports")
def my_reports(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return list_patient_reports(factory, user)


@router.get("/review/reports")
def clinic_reports(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return list_clinic_reports(factory, clinician)


@router.post("/review/reports/{report_id}/decide")
def clinic_decide_report(
    report_id: uuid.UUID,
    body: DecideReportRequest,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return decide_report(factory, clinician, report_id, body.status, body.comment)


@router.post("/reports/{report_id}/file")
def upload_report_file(
    report_id: uuid.UUID,
    file: UploadFile = File(...),
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    filename, ext, data = _read_upload(file, "report")
    return attach_report_file(
        factory,
        user,
        report_id,
        filename=filename,
        content_type=CONTENT_TYPES[ext],
        data=data,
    )


@router.get("/reports/{report_id}/file")
def download_report_file(
    report_id: uuid.UUID,
    user: User = Depends(current_user),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> Response:
    data, content_type, filename = get_report_file(factory, user, report_id)
    return Response(
        content=data,
        media_type=content_type,
        headers={
            # RFC 5987 encoding: headers cannot carry names such as "रिपोर्ट.pdf" directly.
            "Content-Disposition": f"inline; filename*=UTF-8''{quote(filename, safe='')}",
            "X-Content-Type-Options": "nosniff",
        },
    )
