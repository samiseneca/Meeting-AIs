"""Pydantic schemas for Agents, Flows, Voices, and Meeting sessions."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field


LLMProvider = Literal["ollama", "openai_compatible", "anthropic", "google_gemini"]


class AgentBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    role_title: str = Field(default="", max_length=200)
    system_prompt: str = Field(min_length=1)
    avatar_color: str = Field(default="#10b981", max_length=20)
    avatar_icon: str = Field(default="sparkles", max_length=40)
    voice_id: str = Field(default="af_heart", max_length=60)
    voice_speed: float = Field(default=1.0, ge=0.5, le=2.0)
    llm_provider: LLMProvider = "ollama"
    llm_base_url: str = Field(default="http://localhost:11434/v1", max_length=500)
    llm_model: str = Field(default="", max_length=160)
    max_sentences: int = Field(default=4, ge=1, le=12)


class AgentCreate(AgentBase):
    llm_api_key: str = Field(default="")


class AgentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    role_title: str | None = Field(default=None, max_length=200)
    system_prompt: str | None = Field(default=None, min_length=1)
    avatar_color: str | None = Field(default=None, max_length=20)
    avatar_icon: str | None = Field(default=None, max_length=40)
    voice_id: str | None = Field(default=None, max_length=60)
    voice_speed: float | None = Field(default=None, ge=0.5, le=2.0)
    llm_provider: LLMProvider | None = None
    llm_base_url: str | None = Field(default=None, max_length=500)
    llm_model: str | None = Field(default=None, max_length=160)
    llm_api_key: str | None = None
    max_sentences: int | None = Field(default=None, ge=1, le=12)


class AgentRead(AgentBase):
    id: str
    has_api_key: bool
    api_key_preview: str
    created_at: datetime
    updated_at: datetime


class AgentTestConnectionRequest(BaseModel):
    llm_provider: LLMProvider
    llm_base_url: str = ""
    llm_model: str
    llm_api_key: str = ""
    agent_id: str | None = None


class FlowNode(BaseModel):
    id: str
    type: str
    position: dict[str, float]
    data: dict[str, Any] = Field(default_factory=dict)


class FlowEdge(BaseModel):
    id: str
    source: str
    target: str
    sourceHandle: str | None = None
    targetHandle: str | None = None
    label: str | None = None
    data: dict[str, Any] = Field(default_factory=dict)


class FlowCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str = ""
    nodes: list[FlowNode] = Field(default_factory=list)
    edges: list[FlowEdge] = Field(default_factory=list)
    max_turns_per_round: int = Field(default=6, ge=1, le=30)


class FlowUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = None
    nodes: list[FlowNode] | None = None
    edges: list[FlowEdge] | None = None
    max_turns_per_round: int | None = Field(default=None, ge=1, le=30)


class FlowRead(BaseModel):
    id: str
    name: str
    description: str
    nodes: list[dict[str, Any]]
    edges: list[dict[str, Any]]
    max_turns_per_round: int
    created_at: datetime
    updated_at: datetime


class VoiceInfo(BaseModel):
    id: str
    name: str
    accent: Literal["American English", "British English"]
    gender: Literal["Female", "Male"]


class VoicePreviewRequest(BaseModel):
    voice_id: str = "af_heart"
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    text: str = Field(default="Hello! I'm ready to join the AI team meeting.", min_length=1, max_length=400)


class MeetingSessionCreate(BaseModel):
    title: str = Field(default="AI Team Meeting", min_length=1, max_length=200)
    flow_id: str | None = None


class MeetingMessageRead(BaseModel):
    id: str
    speaker_type: str
    speaker_id: str
    speaker_name: str
    content: str
    stage: dict[str, Any] | None = None
    created_at: datetime


class MeetingSessionRead(BaseModel):
    id: str
    title: str
    flow_id: str | None
    created_at: datetime
    messages: list[MeetingMessageRead] = Field(default_factory=list)
