"""Paying for a check-up online, and getting the money back when it is cancelled.

The web page is never believed: whether something was paid is always asked from Razorpay itself.
"""

import uuid
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import CheckupBooking, Payment, User
from backend.app.services.accounts import audit
from backend.app.services.appointment_links import as_utc
from backend.app.services.razorpay_service import NOT_SET_UP, Razorpay, payments_on

NOT_FOUND = (404, "Not found.")
TOO_LATE = (409, "This check-up can no longer be paid online.")
NOT_CONFIRMED = (400, "This payment could not be confirmed.")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _payment(session: Session, booking_id: uuid.UUID, lock: bool = False) -> Payment | None:
    query = select(Payment).where(Payment.booking_id == booking_id)
    return session.scalar(query.with_for_update() if lock else query)


def _can_pay(booking: CheckupBooking, payment: Payment | None) -> bool:
    return (booking.status == "booked" and as_utc(booking.starts_at) > _now()
            and (payment is None or payment.status == "started"))


def fields(session: Session, booking: CheckupBooking) -> dict:
    """The part of a booking that is about money. payment is None when nothing was paid online."""
    payment = _payment(session, booking.id)
    return {"payment": payment.status if payment else None,
            "can_pay": payments_on() and _can_pay(booking, payment)}


def after_cancel(session: Session, booking_id: uuid.UUID) -> None:
    """In the same step as the cancelling, so a refund that fails now is never forgotten."""
    payment = _payment(session, booking_id, lock=True)
    if payment and payment.status == "paid":
        payment.status = "refund_due"


def _own(session: Session, patient: User, booking_id: uuid.UUID) -> CheckupBooking:
    booking = session.scalar(
        select(CheckupBooking).where(CheckupBooking.id == booking_id).with_for_update())
    if booking is None or booking.patient_id != patient.id:
        raise HTTPException(*NOT_FOUND)
    return booking


def start(factory: sessionmaker[Session], razorpay: Razorpay, patient: User,
          booking_id: uuid.UUID) -> dict:
    """What the payment window needs. The amount comes from the booking, never from the page."""
    if not payments_on():
        raise HTTPException(*NOT_SET_UP)
    # First: was it paid already, in another tab or just before the connection was lost?
    settle(factory, razorpay, booking_id, patient)
    with factory.begin() as session:
        # The booking stays locked while Razorpay answers, so two clicks cannot make two orders.
        booking = _own(session, patient, booking_id)
        payment = _payment(session, booking_id)
        if payment and payment.status == "paid":
            return {"paid": True}
        if not _can_pay(booking, payment):
            raise HTTPException(*TOO_LATE)
        if payment is None:
            payment = Payment(id=uuid.uuid4(), booking_id=booking_id, status="started",
                              amount=booking.package["price"] * 100)
            payment.order_id = razorpay.create_order(payment.amount, str(payment.id))
            session.add(payment)
            audit(session, patient.id, "payment.start", booking_id)
        return {"paid": False, "key_id": razorpay.key_id, "order_id": payment.order_id,
                "amount": payment.amount, "currency": "INR"}


def confirm(factory: sessionmaker[Session], razorpay: Razorpay, patient: User,
            booking_id: uuid.UUID, payment_id: str, signature: str) -> dict:
    """After the payment window says that it worked."""
    with factory.begin() as session:
        _own(session, patient, booking_id)
        payment = _payment(session, booking_id)
        # The order number is our own saved one, so a payment for something else does not fit.
        ok = payment is not None and razorpay.signature_ok(payment.order_id, payment_id, signature)
        if not ok:
            audit(session, patient.id, "payment.confirm", booking_id, "denied")
    if not ok:
        raise HTTPException(*NOT_CONFIRMED)
    return settle(factory, razorpay, booking_id, patient)


def settle(factory: sessionmaker[Session], razorpay: Razorpay, booking_id: uuid.UUID,
           patient: User) -> dict:
    """Brings a payment up to date with Razorpay, and sends a refund that is due.

    It is safe to run at any time and any number of times.
    """
    with factory.begin() as session:
        _own(session, patient, booking_id)
    return _settle(factory, razorpay, booking_id, patient)


def settle_cancelled(factory: sessionmaker[Session], razorpay: Razorpay, booking_id: uuid.UUID,
                     user: User) -> dict:
    """After cancelling. The booking is cancelled even when Razorpay does not answer: the refund
    stays due, and it is tried again when the patient opens the page."""
    try:
        return _settle(factory, razorpay, booking_id, user)
    except HTTPException:
        with factory.begin() as session:
            return fields(session, session.get(CheckupBooking, booking_id))


def _settle(factory: sessionmaker[Session], razorpay: Razorpay, booking_id: uuid.UUID,
            user: User) -> dict:
    with factory(expire_on_commit=False) as session, session.begin():
        payment = _payment(session, booking_id)
    if payment and payment.status == "started":
        payment = _look_for_money(factory, razorpay, payment, user)
    if payment and payment.status == "refund_due":
        _refund(factory, razorpay, payment, user)
    with factory.begin() as session:
        return fields(session, session.get(CheckupBooking, booking_id))


def _successful(razorpay: Razorpay, payment: Payment) -> dict | None:
    """The attempt that took the money, or that the bank has said yes to. Failed ones do not count."""
    attempts = razorpay.order_payments(payment.order_id)
    return next((item for status in ("captured", "refunded", "authorized") for item in attempts
                 if item["status"] == status), None)


def _look_for_money(factory: sessionmaker[Session], razorpay: Razorpay, payment: Payment,
                    user: User) -> Payment:
    found = _successful(razorpay, payment)
    if found and found["status"] == "authorized":
        try:
            razorpay.capture(found["id"], payment.amount)
        except HTTPException:
            # Razorpay, or another tab, may have captured it just before us.
            found = _successful(razorpay, payment)
            if found and found["status"] == "authorized":
                raise
    if found is None:
        return payment
    with factory(expire_on_commit=False) as session, session.begin():
        # The booking first, then the payment: cancelling locks them in the same order.
        booking = session.scalar(select(CheckupBooking).where(
            CheckupBooking.id == payment.booking_id).with_for_update())
        row = _payment(session, payment.booking_id, lock=True)
        if row.status == "started":  # another tab may have been faster
            back = booking.status == "cancelled" or found["status"] == "refunded"
            row.status = "refund_due" if back else "paid"
            row.payment_id, row.paid_at = found["id"], _now()
            audit(session, user.id, "payment.paid", payment.booking_id)
        return row


def _refund(factory: sessionmaker[Session], razorpay: Razorpay, payment: Payment,
            user: User) -> None:
    now = next((item for item in razorpay.order_payments(payment.order_id)
                if item["id"] == payment.payment_id), {})
    refund_id = None
    if now.get("status") != "refunded":  # someone may have done it on Razorpay's own page
        refund = razorpay.refund(payment.payment_id, f"refund-{payment.id}")
        if refund["status"] == "failed":
            return  # still due
        refund_id = refund["id"]
    with factory.begin() as session:
        row = _payment(session, payment.booking_id, lock=True)
        if row.status == "refund_due":
            row.status, row.refund_id, row.refunded_at = "refunded", refund_id, _now()
            audit(session, user.id, "payment.refund", payment.booking_id)
