"""Rules for every request: how big it may be, what browsers may keep, and what the log says."""

import logging

from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse

MAX_BODY = 1024 * 1024
MAX_UPLOAD = 6 * 1024 * 1024  # a 5 MB file and the few lines around it
TOO_LARGE = "This is too large to send."
HEADERS = [
    (b"cache-control", b"no-store"),  # no copy of a patient's data stays in a browser or a proxy
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
]
HTTPS_ONLY = (b"strict-transport-security", b"max-age=31536000")


def _limit(path: str) -> int:
    is_upload = path.startswith("/reports/") and path.endswith(("/file", "/extract"))
    return MAX_UPLOAD if is_upload else MAX_BODY


class BodyLimit:
    """Stops a request that is too large before all of it is read."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        limit, seen = _limit(scope["path"]), 0
        length = dict(scope["headers"]).get(b"content-length", b"0")
        if not length.isdigit() or int(length) > limit:
            return await JSONResponse({"detail": TOO_LARGE}, 413)(scope, receive, send)

        async def counted():  # the length can be left out, so the parts are counted too
            nonlocal seen
            message = await receive()
            seen += len(message.get("body", b""))
            if seen > limit:
                raise HTTPException(413, TOO_LARGE)
            return message

        await self.app(scope, counted, send)


class SafeHeaders:
    def __init__(self, app, online: bool = False):
        self.app = app
        self.headers = [*HEADERS, *([HTTPS_ONLY] if online else [])]

    async def __call__(self, scope, receive, send):
        async def with_headers(message):
            if message["type"] == "http.response.start":
                names = {name.lower() for name, _ in message["headers"]}
                message["headers"] = [*message["headers"], *(
                    header for header in self.headers if header[0] not in names)]
            await send(message)

        await self.app(scope, receive, with_headers if scope["type"] == "http" else send)


class NoSearchWords(logging.Filter):
    """The server's log has the address of each request. What comes after "?" can be a patient's
    name or a question about an illness, so it is taken out."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple) and len(record.args) == 5:  # uvicorn's access log
            client, method, path, *rest = record.args
            record.args = (client, method, str(path).split("?", 1)[0], *rest)
        return True


def hide_search_words() -> None:
    log = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, NoSearchWords) for f in log.filters):
        log.addFilter(NoSearchWords())
