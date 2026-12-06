import re

BANNED = [
    "mg",
    "mmhg",
    "°",
    "celsius",
    "fahrenheit",
    "%",
    "diagnos",
    "hypertension",
    "diabetes mellitus",
    "orthopaedic",
    "orthopedic",
    "dermatolog",
    "cardiolog",
    "inflammation",
    "infection",
    "syndrome",
    "tablet strength",
    "dosage",
]


def has_numbers_or_jargon(text: str) -> bool:
    t = text.lower()
    if re.search(r"\d", t):  # any digit (Western digits)
        return True
    if re.search(r"[०-९೦-೯౦-౯௦-௯]", t):  # Devanagari/Kannada/Telugu/Tamil digits
        return True
    return any(b in t for b in BANNED)


def needs_rewrite(text: str) -> bool:
    return has_numbers_or_jargon(text) or len(text.split()) > 50
