"""Optional local engines from the spec: PaddleOCR and Whisper.

They are heavy (hundreds of MB) and need no API key, so they are opt-in.
When they are not installed, OCR and speech fall back to Gemini.
"""

import io
import logging
import tempfile
from functools import lru_cache
from typing import Optional

from .config import settings

log = logging.getLogger(__name__)


@lru_cache
def _paddle():
    if not settings().use_paddleocr:
        return None
    try:
        from paddleocr import PaddleOCR  # type: ignore

        return PaddleOCR(use_angle_cls=True, lang="en")
    except Exception as e:  # not installed / failed to load
        log.warning("PaddleOCR unavailable: %s", e)
        return None


def paddle_ocr(image: bytes) -> Optional[str]:
    engine = _paddle()
    if engine is None:
        return None
    import numpy as np  # type: ignore
    from PIL import Image  # type: ignore

    img = np.array(Image.open(io.BytesIO(image)).convert("RGB"))
    result = engine.ocr(img)
    lines = []
    for page in result or []:
        for item in page or []:
            lines.append(item[1][0])
    return "\n".join(lines)


@lru_cache
def _whisper():
    try:
        from faster_whisper import WhisperModel  # type: ignore

        return WhisperModel(settings().whisper_model, device="auto", compute_type="int8")
    except Exception as e:
        log.info("faster-whisper unavailable, using Gemini for speech: %s", e)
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
