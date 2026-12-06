"""Shared Pydantic output models for the AI service."""

from typing import Literal, Optional

from pydantic import BaseModel, Field


class Action(BaseModel):
    label: str
    action: Literal["book", "remind", "sos"]


class ChatResult(BaseModel):
    reply: str
    severity: Optional[Literal["NOT_SERIOUS", "SEE_DOCTOR", "EMERGENCY"]] = None
    actions: list[Action] = Field(default_factory=list)
    doctor_summary: list[str] = Field(default_factory=list)
    suggestion: Optional[str] = None
    risk: Optional[Literal["CRITICAL", "MODERATE", "LOW"]] = None


class OcrResult(BaseModel):
    text: str
    title: str = ""
    strip_name: Optional[str] = None
