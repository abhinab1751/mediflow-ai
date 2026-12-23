import io
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session, sessionmaker

from agents.report_summary.schemas import DocumentType
from backend.app.api.deps import current_clinician, current_patient, current_user
from backend.app.core.config import get_settings
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services.llm_gateway import LLMGateway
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


class ConfirmReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    patient_note: str | None = Field(default=None, max_length=1000)


class DecideReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: Literal["reviewed", "needs_clarification"]
    comment: str | None = Field(default=None, max_length=1000)


def _optional_gateway():
    settings = get_settings()
    if not settings.openrouter_api_key.get_secret_value() or not settings.openrouter_model:
        return None
    try:
        return LLMGateway(settings)
    except Exception:
        return None


MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB cap for synthetic demo uploads
ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".md", ".csv", ".json"}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}


def _extract_pdf_text(data: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError as exc:
        raise HTTPException(
            501, "PDF text extraction requires pypdf (pip install pypdf)."
        ) from exc
    reader = PdfReader(io.BytesIO(data))
    pages = [(page.extract_text() or "").strip() for page in reader.pages[:20]]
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
async def extract_upload(
    file: UploadFile = File(...),
    user: User = Depends(current_patient),
) -> dict:
    """Extracts text from an uploaded PDF, image, or text report for patient review."""
    filename = (file.filename or "upload").strip()
    lower = filename.lower()
    ext = "." + lower.rsplit(".", 1)[-1] if "." in lower else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            400,
            "Unsupported file type. Upload a PDF, PNG, JPG, WEBP, TXT, MD, CSV, or JSON file.",
        )

    data = await file.read()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File is too large (max 5 MB).")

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
        try:
            extracted = data.decode("utf-8", errors="replace").strip()
        except Exception as exc:
            raise HTTPException(400, "Could not read text file.") from exc

    return {
        "filename": filename,
        "kind": kind,
        "size_bytes": len(data),
        "extracted_text": extracted[:12000],
        "notice": notice,
    }


@router.post("/reports/analyze", status_code=201)
def analyze(
    body: AnalyzeReportRequest,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return analyze_report(
        factory,
        _optional_gateway(),
        user,
        document_type=body.document_type,
        title=body.title,
        filename=body.filename,
        report_date=body.report_date,
        raw_text=body.raw_text,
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
async def upload_report_file(
    report_id: uuid.UUID,
    file: UploadFile = File(...),
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    filename = (file.filename or "report").strip()
    lower = filename.lower()
    ext = "." + lower.rsplit(".", 1)[-1] if "." in lower else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(400, "Unsupported file type.")
    data = await file.read()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File is too large (max 5 MB).")
    return attach_report_file(
        factory,
        user,
        report_id,
        filename=filename,
        content_type=file.content_type or "application/octet-stream",
        data=data,
    )


@router.get("/reports/{report_id}/file")
def download_report_file(
    report_id: uuid.UUID,
    user: User = Depends(current_user),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> Response:
    data, content_type, filename = get_report_file(factory, user, report_id)
    safe_name = filename.replace('"', "").replace("\n", "").replace("\r", "")
    return Response(
        content=data,
        media_type=content_type,
        headers={"Content-Disposition": f'inline; filename="{safe_name}"'},
    )
