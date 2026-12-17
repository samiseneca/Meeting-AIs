"""SQLAlchemy ORM models for user-supplied agents, flows, and meeting transcripts."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> str:
    return str(uuid.uuid4())


class AgentModel(Base):
    __tablename__ = "agents"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    role_title: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    system_prompt: Mapped[str] = mapped_column(Text, nullable=False)
    avatar_color: Mapped[str] = mapped_column(String(20), nullable=False, default="#10b981")
    avatar_icon: Mapped[str] = mapped_column(String(40), nullable=False, default="sparkles")

    voice_id: Mapped[str] = mapped_column(String(60), nullable=False, default="af_heart")
    voice_speed: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)

    llm_provider: Mapped[str] = mapped_column(String(40), nullable=False, default="ollama")
    llm_base_url: Mapped[str] = mapped_column(String(500), nullable=False, default="http://localhost:11434/v1")
    llm_model: Mapped[str] = mapped_column(String(160), nullable=False, default="")
    llm_api_key: Mapped[str] = mapped_column(Text, nullable=False, default="")

    max_sentences: Mapped[int] = mapped_column(Integer, nullable=False, default=4)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)


class FlowModel(Base):
    __tablename__ = "flows"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    nodes_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    edges_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    max_turns_per_round: Mapped[int] = mapped_column(Integer, nullable=False, default=6)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)


class MeetingSessionModel(Base):
    __tablename__ = "meeting_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="AI Team Meeting")
    flow_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("flows.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    messages: Mapped[list[MeetingMessageModel]] = relationship(
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="MeetingMessageModel.created_at",
    )


class MeetingMessageModel(Base):
    __tablename__ = "meeting_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(String(36), ForeignKey("meeting_sessions.id", ondelete="CASCADE"))
    speaker_type: Mapped[str] = mapped_column(String(20), nullable=False)  # "human" | "agent" | "system"
    speaker_id: Mapped[str] = mapped_column(String(64), nullable=False)
    speaker_name: Mapped[str] = mapped_column(String(120), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    stage_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    session: Mapped[MeetingSessionModel] = relationship(back_populates="messages")
