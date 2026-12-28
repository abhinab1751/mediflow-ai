"""The website's access to Razorpay, in test mode only, so no real money can move.

Razorpay learns the amount and our own payment number. It is never told who the patient is or what
the payment is for.
"""

import hashlib
import hmac
import logging

import httpx
from fastapi import HTTPException

from backend.app.core.config import get_settings

API = "https://api.razorpay.com/v1"
NOT_SET_UP = (503, "Online payment is not set up. You can pay at the clinic.")
NO_ANSWER = (503, "The payment service did not answer. Please try again in a minute.")
REFUSED = (502, "The payment service refused this. You can pay at the clinic.")
log = logging.getLogger("uvicorn.error")


def _keys() -> tuple[str, str]:
    settings = get_settings()
    return (settings.razorpay_key_id.strip(),
            settings.razorpay_key_secret.get_secret_value().strip())


def payments_on() -> bool:
    """A live key (rzp_live_...) counts as no key: this is a demo and must never take real money."""
    key_id, secret = _keys()
    return key_id.startswith("rzp_test_") and bool(secret)


class Razorpay:
    def __init__(self):
        self.key_id, self.secret = _keys()

    def _call(self, method: str, path: str, **kwargs) -> dict:
        if not payments_on():
            raise HTTPException(*NOT_SET_UP)
        try:
            reply = httpx.request(method, f"{API}{path}", auth=(self.key_id, self.secret),
                                  timeout=10, **kwargs)
        except httpx.TransportError:
            raise HTTPException(*NO_ANSWER) from None
        if reply.status_code == 401:
            log.error("Razorpay does not accept RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env.")
            raise HTTPException(*NOT_SET_UP)
        if reply.status_code >= 500 or reply.status_code in (409, 429):
            raise HTTPException(*NO_ANSWER)
        if reply.is_error:
            log.error("Razorpay refused %s %s: %s", method, path, reply.text[:300])
            raise HTTPException(*REFUSED)
        return reply.json()

    def create_order(self, amount: int, receipt: str) -> str:
        """amount is in paise. One order can be paid only once."""
        return self._call("POST", "/orders", json={
            "amount": amount, "currency": "INR", "receipt": receipt})["id"]

    def order_payments(self, order_id: str) -> list[dict]:
        """Every attempt to pay this order, also the failed ones."""
        return self._call("GET", f"/orders/{order_id}/payments")["items"]

    def capture(self, payment_id: str, amount: int) -> None:
        """Takes the money that the bank has only set aside. Needed when auto-capture is off."""
        self._call("POST", f"/payments/{payment_id}/capture",
                   json={"amount": amount, "currency": "INR"})

    def refund(self, payment_id: str, key: str) -> dict:
        """The full amount. The same key sent twice never makes two refunds."""
        return self._call("POST", f"/payments/{payment_id}/refund", json={},
                          headers={"X-Refund-Idempotency": key})

    def signature_ok(self, order_id: str, payment_id: str, signature: str) -> bool:
        """Only Razorpay and this server know the secret, so nobody else can make this signature."""
        if not payments_on():
            raise HTTPException(*NOT_SET_UP)
        right = hmac.new(self.secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256)
        return hmac.compare_digest(right.hexdigest().encode(), signature.encode())


def get_razorpay() -> Razorpay:
    return Razorpay()
