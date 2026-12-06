"""MedNexus AI service.

Only the Node backend calls this service (shared secret). It holds the Groq key,
and it never stores anything: requests in, structured answers out.
"""

import hmac
import logging
from typing import Literal

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .agents.common import TurnIn, TurnOut
from .agents.orchestrator import run_turn
from .config import settings
from .engines import extract_strip_name, groq_vision_ocr, local_ocr, whisper_transcribe
from .groq_chat import groq_chat
from .groq_client import GroqError, NotConfigured, list_models
from .groq_stt import groq_transcribe
from .llm import Action, ChatResult

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("ai-service")

app = FastAPI(title="MedNexus AI", docs_url=None, redoc_url=None)

MAX_IMAGE = 10 * 1024 * 1024
MAX_AUDIO = 15 * 1024 * 1024


def internal_only(x_internal_secret: str = Header(default="")) -> None:
    expected = settings().internal_secret
    if not expected or not hmac.compare_digest(x_internal_secret, expected):
        raise HTTPException(status_code=401, detail="unauthorized")


@app.get("/health")
def health():
    return {"ok": True, "groq": bool(settings().groq_api_key)}


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=4000)


class ChatIn(BaseModel):
    lang: str = "en"
    messages: list[Turn] = Field(default_factory=list, max_length=20)
    input: str = Field(min_length=1, max_length=2000)
    patient_context: str = Field(default="", max_length=4000)


@app.get("/v1/ping", dependencies=[Depends(internal_only)])
def ping():
    """Lets the backend confirm it reaches this service with the right secret, and that Groq
    accepts the key and configured models. Never returns the key."""
    try:
        available = set(list_models())
    except NotConfigured as e:
        return {"ok": True, "groq": f"not configured: {e}"}
    except GroqError as e:
        return {"ok": True, "groq": str(e)[:200]}
    s = settings()
    configured = [m for m in (s.groq_chat_model, s.groq_fast_model, s.groq_stt_model, s.groq_vision_model) if m]
    return {"ok": True, "groq": {m: ("ok" if m in available else "missing") for m in configured}}


@app.post("/v1/turn", response_model=TurnOut, dependencies=[Depends(internal_only)])
def turn(body: TurnIn):
    try:
        return run_turn(body)
    except NotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except GroqError as e:
        log.warning("groq turn failed: %s", e)
        raise HTTPException(status_code=502, detail="model error")


@app.post("/v1/chat", response_model=ChatResult, dependencies=[Depends(internal_only)])
def chat(body: ChatIn):
    history = [m.model_dump() for m in body.messages]
    try:
        result = groq_chat(body.lang, body.patient_context, history, body.input)
    except NotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except GroqError as e:
        log.warning("groq chat failed: %s", e)
        raise HTTPException(status_code=502, detail="model error")
    # Safety net: an EMERGENCY answer must always offer SOS.
    if result.severity == "EMERGENCY" and not any(a.action == "sos" for a in result.actions):
        result.actions.insert(0, Action(label="SOS now", action="sos"))
    return result


async def _read(upload: UploadFile, limit: int) -> bytes:
    data = await upload.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(status_code=413, detail="file too large")
    return data


def _groq_strip_name(ocr_text: str) -> str | None:
    if not ocr_text.strip():
        return None
    from .groq_client import groq_json

    schema = {
        "type": "object",
        "additionalProperties": False,
        "required": ["strip_name"],
        "properties": {"strip_name": {"anyOf": [{"type": "string"}, {"type": "null"}]}},
    }
    try:
        out = groq_json(
            settings().groq_fast_model,
            'From this noisy OCR text of an Indian medicine strip, extract ONLY the medicine brand or generic name and strength (e.g. "Dolo 650", "Paracetamol 500 mg", "Amlodipine 5 mg"). Ignore manufacturer, batch, MRP, expiry, and boilerplate like "Each film coated tablet". Return {"strip_name": str | null}.',
            [{"role": "user", "content": ocr_text[:1500]}],
            schema=schema,
            timeout=8,
            max_tokens=150,
        )
        name = str(out.get("strip_name") or "").strip()
        return name or None
    except Exception:
        return None


@app.post("/v1/ocr", dependencies=[Depends(internal_only)])
async def ocr(file: UploadFile = File(...), kind: str = Form("REPORT")):
    image = await _read(file, MAX_IMAGE)
    mime = file.content_type or "image/jpeg"

    try:
        vision = groq_vision_ocr(image, mime, kind)
        if vision is not None:
            return {**vision, "engine": "groq"}
    except NotConfigured:
        pass
    except GroqError as e:
        log.warning("groq vision ocr failed, falling back to local_ocr: %s", e)

    local = local_ocr(image)
    if local is not None:
        strip_name = (_groq_strip_name(local) or extract_strip_name(local)) if kind == "STRIP" else None
        if kind == "STRIP":
            log.info("ocr strip_name=%r", strip_name)
        title = "Medicine strip" if kind == "STRIP" else "Medical report"
        return {"text": local, "title": title, "strip_name": strip_name, "engine": "local"}

    raise HTTPException(status_code=502, detail="ocr unavailable")


@app.post("/v1/stt", dependencies=[Depends(internal_only)])
async def stt(file: UploadFile = File(...), lang: str = Form("en")):
    audio = await _read(file, MAX_AUDIO)
    text = whisper_transcribe(audio, lang)
    if text is not None:
        return {"text": text, "engine": "whisper"}
    try:
        return {"text": groq_transcribe(audio, file.content_type, lang), "engine": "groq"}
    except NotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except GroqError as e:
        log.warning("groq stt failed: %s", e)
        raise HTTPException(status_code=502, detail="model error")
