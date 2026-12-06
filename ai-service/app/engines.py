"""OCR and optional local speech engines (RapidOCR + faster-whisper, free)."""

import logging
import re
import tempfile
from functools import lru_cache
from typing import Optional

from .config import settings

log = logging.getLogger(__name__)


def groq_vision_ocr(image: bytes, mime: str, kind: str) -> Optional[dict]:
    """Returns {"text","title","strip_name"} using GROQ_VISION_MODEL, or None if no model is set."""
    model = settings().groq_vision_model
    if not model:
        return None
    import base64
    from .groq_client import groq_json
    from .prompts import OCR_SYSTEM

    url = f"data:{mime};base64,{base64.b64encode(image).decode()}"
    out = groq_json(
        model,
        OCR_SYSTEM + '\nReturn JSON: {"text": str, "title": str, "strip_name": str|null}',
        [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": f"Document type hint: {kind}"},
                    {"type": "image_url", "image_url": {"url": url}},
                ],
            }
        ],
        schema=None,
        timeout=25,
    )
    return {
        "text": str(out.get("text") or ""),
        "title": str(out.get("title") or ""),
        "strip_name": out.get("strip_name") or None,
    }


@lru_cache
def _rapid():
    try:
        from rapidocr_onnxruntime import RapidOCR  # type: ignore

        return RapidOCR()
    except Exception as e:
        log.warning("RapidOCR unavailable: %s", e)
        return None


def local_ocr(image: bytes) -> Optional[str]:
    """Free local OCR (pip only, CPU). Used when no Groq vision model is set or Groq fails."""
    engine = _rapid()
    if engine is None:
        return None
    result, _ = engine(image)
    return "\n".join(line[1] for line in (result or []))


def extract_strip_name(text: str) -> Optional[str]:
    """Longest line of 4+ letters containing a letter followed by a strength (5, 10, 500, mg)."""
    candidates = []
    for raw in text.splitlines():
        line = raw.strip()
        if sum(c.isalpha() for c in line) >= 4 and re.search(r"[a-zA-Z].*(?:\b(?:5|10|500)\b|\d+\s*mg\b|\d+)", line, re.I):
            candidates.append(line)
    return max(candidates, key=len) if candidates else None


@lru_cache
def _whisper():
    try:
        from faster_whisper import WhisperModel  # type: ignore

        return WhisperModel(settings().whisper_model, device="auto", compute_type="int8")
    except Exception as e:
        log.info("faster-whisper unavailable, using Groq for speech: %s", e)
        return None


WHISPER_LANG = {"en": "en", "kn": "kn", "hi": "hi", "te": "te", "ta": "ta"}


def whisper_transcribe(audio: bytes, lang: str) -> Optional[str]:
    model = _whisper()
    if model is None:
        return None
    with tempfile.NamedTemporaryFile(suffix=".m4a") as f:
        f.write(audio)
        f.flush()
        segments, _ = model.transcribe(f.name, language=WHISPER_LANG.get(lang), vad_filter=True)
        return " ".join(s.text.strip() for s in segments).strip()
