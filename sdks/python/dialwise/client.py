"""Dialwise Python Backend SDK (v0.1.0 - Local Unpublished Package)."""

from __future__ import annotations

import hashlib
import hmac
import re
import time
from typing import Any, Dict, List, Optional
import httpx


class DialwiseError(Exception):
    def __init__(self, message: str, status_code: int = 500, code: str = "API_ERROR") -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code


def verify_webhook_signature(
    signing_secret: str, signature_header: str, raw_body: str, tolerance_sec: int = 300
) -> bool:
    match = re.match(r"^t=(\d+),v1=([a-f0-9]{64})$", signature_header.strip(), re.IGNORECASE)
    if not match:
        return False
    ts_str, provided = match.group(1), match.group(2).lower()
    if abs(int(time.time()) - int(ts_str)) > tolerance_sec:
        return False
    expected = hmac.new(
        signing_secret.encode("utf-8"),
        f"{ts_str}.{raw_body}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(provided, expected)


class DialwiseClient:
    """Server-side Dialwise REST API v1 client. Keep secret keys in server environment variables."""

    def __init__(self, api_key: str, base_url: str = "http://127.0.0.1:3000", timeout: float = 15.0) -> None:
        if not api_key.startswith("sk_"):
            raise DialwiseError("api_key must be a server-side secret key (sk_test_... or sk_live_...).", 400, "INVALID_KEY")
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._http = httpx.Client(timeout=timeout)

    def _request(
        self,
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        idempotency_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
            "X-Dialwise-SDK": "dialwise-python/0.1.0",
        }
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        resp = self._http.request(method, f"{self._base_url}{path}", json=payload, headers=headers)
        data = resp.json() if resp.content else {}
        if resp.status_code >= 400:
            err = data.get("error", {}) if isinstance(data, dict) else {}
            raise DialwiseError(
                str(err.get("message", f"HTTP {resp.status_code}")),
                status_code=resp.status_code,
                code=str(err.get("code", "API_ERROR")),
            )
        return data

    def create_agent(self, name: str, objective: str, greeting: str, instructions: str, **kwargs: Any) -> Dict[str, Any]:
        return self._request("POST", "/api/v1/agents", {"name": name, "objective": objective, "greeting": greeting, "instructions": instructions, **kwargs})

    def create_voice_session(self, agent_id: str, language: str = "en-IN", max_duration_sec: int = 300) -> Dict[str, Any]:
        return self._request("POST", "/api/v1/voice/sessions", {"agentId": agent_id, "language": language, "maxDurationSec": max_duration_sec})

    def start_call(self, to: str, agent_id: str, contact_name: str = "Registered Contact", mode: str = "demo", idempotency_key: Optional[str] = None) -> Dict[str, Any]:
        return self._request(
            "POST",
            "/api/v1/calls",
            {"to": to, "agentId": agent_id, "contactName": contact_name, "mode": mode, "provider": "demo" if mode == "demo" else "twilio"},
            idempotency_key=idempotency_key,
        )

    def register_webhook(self, url: str, events: List[str]) -> Dict[str, Any]:
        return self._request("POST", "/api/v1/webhooks", {"url": url, "events": events})
