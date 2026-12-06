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
    """Free local OCR (pip only, CPU). Fixes EXIF rotation and retries 90/270 if text is sparse."""
    engine = _rapid()
    if engine is None:
        return None
    import io
    from PIL import Image, ImageOps

    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(image)))
    except Exception:
        result, _ = engine(image)
        return "\n".join(line[1] for line in (result or []))

    def _run(im: Image.Image) -> str:
        buf = io.BytesIO()
        im.convert("RGB").save(buf, format="JPEG", quality=90)
        res, _ = engine(buf.getvalue())
        return "\n".join(line[1] for line in (res or []))

    best = _run(img)
    if len(best.strip()) < 15:
        for angle in (90, 270):
            cand = _run(img.rotate(angle, expand=True))
            if len(cand.strip()) > len(best.strip()):
                best = cand
    return best


_STRIP_SKIP = re.compile(r"\b(mfg|exp|batch|b\.no|mrp|ltd|pvt|india|store|keep|dosage|tablet|tablets|capsules|ip|bp|usp)\b", re.I)


def extract_strip_name(text: str) -> Optional[str]:
    """Longest line of 4+ letters containing a letter followed by a strength, or fallback to longest 4+ letter line."""
    candidates = []
    fallback = []
    for raw in text.splitlines():
        line = raw.strip()
        if sum(c.isalpha() for c in line) < 4:
            continue
        if re.search(r"[a-zA-Z].*(?:\b(?:5|10|500)\b|\d+\s*mg\b|\d+)", line, re.I):
            candidates.append(line)
        elif not _STRIP_SKIP.search(line):
            fallback.append(line)
    pool = candidates or fallback
    return max(pool, key=len) if pool else None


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
