"""All Groq calls go through here (OpenAI-compatible API, free key)."""
import json
import logging
import time
from typing import Optional

import httpx

from .config import settings

log = logging.getLogger(__name__)
BASE = "https://api.groq.com/openai/v1"


class GroqError(Exception):
    pass


class NotConfigured(Exception):
    pass


def _key() -> str:
    k = settings().groq_api_key
    if not k:
        raise NotConfigured("GROQ_API_KEY is not set")
    return k


def groq_json(
    model: str,
    system: str,
    messages: list[dict],
    schema: Optional[dict] = None,
    timeout: float = 20,
    max_tokens: int = 800,
) -> dict:
    """Chat completion that must return a JSON object. With `schema`, uses strict json_schema
    (gpt-oss models). Without it, uses json_object (for vision models)."""
    body: dict = {
        "model": model,
        "messages": [{"role": "system", "content": system}, *messages],
        "temperature": 0.2,
        "max_completion_tokens": max_tokens,
        "response_format": (
            {"type": "json_schema", "json_schema": {"name": "out", "strict": True, "schema": schema}}
            if schema
            else {"type": "json_object"}
        ),
    }
    if model.startswith("openai/gpt-oss"):
        body["reasoning_effort"] = settings().groq_reasoning_effort or "low"
    def _post(req_body: dict) -> httpx.Response:
        try:
            return httpx.post(
                f"{BASE}/chat/completions",
                headers={"Authorization": f"Bearer {_key()}"},
                json=req_body,
                timeout=timeout,
            )
        except httpx.HTTPError as e:
            raise GroqError(f"Groq unreachable: {e}") from e

    r = _post(body)
    if r.status_code == 429:
        time.sleep(2.0)
        r = _post(body)
    if r.status_code == 400 and schema and ("tool_use_failed" in r.text or "json_validate_failed" in r.text):
        fallback_body = {**body, "response_format": {"type": "json_object"}}
        r = _post(fallback_body)
    if r.status_code != 200:
        raise GroqError(f"Groq {r.status_code}: {r.text[:300]}")
    try:
        return json.loads(r.json()["choices"][0]["message"]["content"])
    except Exception as e:
        raise GroqError(f"Groq returned an unexpected reply: {e}") from e


def list_models() -> list[str]:
    try:
        r = httpx.get(f"{BASE}/models", headers={"Authorization": f"Bearer {_key()}"}, timeout=15)
    except httpx.HTTPError as e:
        raise GroqError(f"Groq unreachable: {e}") from e
    if r.status_code != 200:
        raise GroqError(f"Groq {r.status_code}: {r.text[:200]}")
    return [m["id"] for m in r.json().get("data", [])]
