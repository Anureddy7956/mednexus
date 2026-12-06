"""MedNexus AI service.

Only the Node backend calls this service (shared secret). It holds the Gemini key,
and it never stores anything: requests in, structured answers out.
"""

import hmac
import logging
from typing import Literal

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .config import settings
from .engines import paddle_ocr, whisper_transcribe
from .groq_chat import groq_chat
from .groq_stt import GroqError, groq_configured, groq_transcribe
from .llm import Action, ChatResult, NotConfigured, get_llm

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("ai-service")

app = FastAPI(title="MedNexus AI", docs_url=None, redoc_url=None)

MAX_IMAGE = 10 * 1024 * 1024
MAX_AUDIO = 15 * 1024 * 1024


def internal_only(x_internal_secret: str = Header(default="")) -> None:
    expected = settings().internal_secret
    if not expected or not hmac.compare_digest(x_internal_secret, expected):
        raise HTTPException(status_code=401, detail="unauthorized")


def llm_or_503():
    try:
        return get_llm()
    except NotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))


@app.get("/health")
def health():
    return {"ok": True, "gemini": bool(settings().gemini_api_key), "groq": bool(settings().groq_api_key)}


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
    """Lets the backend confirm it reaches this service with the right secret, and that Google
    accepts the Gemini key and model (a metadata lookup: no tokens are used). Never returns the key."""
    try:
        llm = get_llm()
    except NotConfigured as e:
        return {"ok": True, "gemini": f"not configured: {e}"}
    results = {}
    for model in getattr(llm, "models", []):
        try:
            llm.client.models.get(model=model)
            results[model] = "ok"
        except Exception as e:  # report the reason Google gives (bad key, unknown model, region…)
            results[model] = f"{type(e).__name__}: {str(e)[:200]}"
    return {"ok": True, "gemini": results}


@app.post("/v1/chat", response_model=ChatResult, dependencies=[Depends(internal_only)])
def chat(body: ChatIn):
    history = [m.model_dump() for m in body.messages]
    result = None
    if groq_configured() and settings().groq_chat_model:
        try:
            result = groq_chat(body.lang, body.patient_context, history, body.input)
        except GroqError as e:
            log.warning("groq chat failed, trying Gemini: %s", e)
    if result is None:
        result = _gemini_chat(body, history)
    # Safety net: an EMERGENCY answer must always offer SOS.
    if result.severity == "EMERGENCY" and not any(a.action == "sos" for a in result.actions):
        result.actions.insert(0, Action(label="SOS now", action="sos"))
    return result


def _gemini_chat(body: ChatIn, history: list[dict]) -> ChatResult:
    llm = llm_or_503()
    try:
        return llm.chat(body.lang, body.patient_context, history, body.input)
    except Exception:
        log.exception("chat failed")
        raise HTTPException(status_code=502, detail="model error")


async def _read(upload: UploadFile, limit: int) -> bytes:
    data = await upload.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(status_code=413, detail="file too large")
    return data


@app.post("/v1/ocr", dependencies=[Depends(internal_only)])
async def ocr(file: UploadFile = File(...), kind: str = Form("REPORT")):
    image = await _read(file, MAX_IMAGE)
    mime = file.content_type or "image/jpeg"

    local = paddle_ocr(image)
    if local is not None and kind == "REPORT":
        return {"text": local, "title": "Medical report", "strip_name": None, "engine": "paddleocr"}

    llm = llm_or_503()
    try:
        r = llm.ocr(image, mime, kind)
    except Exception:
        log.exception("ocr failed")
        raise HTTPException(status_code=502, detail="model error")
    return {**r.model_dump(), "engine": "gemini"}


# Phones label recordings with types Gemini rejects (it accepts wav, mp3, aiff, aac, ogg, flac,
# and mp4/m4a only as audio/mp4). Map the common phone/browser labels to ones it takes.
GEMINI_AUDIO_MIME = {
    "audio/m4a": "audio/mp4",
    "audio/x-m4a": "audio/mp4",
    "audio/mp4a-latm": "audio/mp4",
    "audio/mpeg4": "audio/mp4",
    "video/mp4": "audio/mp4",
    "application/octet-stream": "audio/mp4",
    "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav",
    "audio/mpeg": "audio/mp3",
    "audio/x-aac": "audio/aac",
    "audio/3gpp": "audio/aac",
}


def gemini_audio_mime(content_type: str | None) -> str:
    base = (content_type or "").split(";")[0].strip().lower()
    return GEMINI_AUDIO_MIME.get(base, base or "audio/mp4")


@app.post("/v1/stt", dependencies=[Depends(internal_only)])
async def stt(file: UploadFile = File(...), lang: str = Form("en")):
    audio = await _read(file, MAX_AUDIO)
    text = whisper_transcribe(audio, lang)
    if text is not None:
        return {"text": text, "engine": "whisper"}
    if groq_configured():
        try:
            return {"text": groq_transcribe(audio, file.content_type, lang), "engine": "groq"}
        except GroqError as e:
            log.warning("groq stt failed, trying Gemini: %s", e)
    llm = llm_or_503()
    try:
        mime = gemini_audio_mime(file.content_type)
        return {"text": llm.transcribe(audio, mime, lang), "engine": "gemini"}
    except Exception:
        log.exception("stt failed (received %s, sent %s)", file.content_type, gemini_audio_mime(file.content_type))
        raise HTTPException(status_code=502, detail="model error")
