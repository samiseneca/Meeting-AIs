"""Bring-Your-Own-Model (BYOM) async client supporting Ollama, OpenAI-compatible, Anthropic, and Gemini."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any

from anthropic import AsyncAnthropic
from openai import AsyncOpenAI


@dataclass
class LLMConfig:
    provider: str
    base_url: str
    model: str
    api_key: str


STAGE_INSTRUCTION = (
    "You are participating live in an English-language voice team meeting with a human host and fellow AI agents. "
    "Respond naturally in spoken English in at most {max_sentences} concise sentences unless sharing a screen card. "
    "Do not prefix your reply with your own name. "
    "If you want to share a structured checklist or plan on the meeting screen, append a JSON block at the end wrapped "
    'in [STAGE]{{"title": "Short Title", "items": ["Step 1", "Step 2"]}}[/STAGE].'
)


def parse_stage_payload(text: str) -> tuple[str, dict[str, Any] | None]:
    """Extract optional [STAGE]...[/STAGE] presentation payload from an agent response."""
    match = re.search(r"\[STAGE\]([\s\S]*?)\[/STAGE\]", text, flags=re.IGNORECASE)
    if not match:
        return text.strip(), None

    raw_json = match.group(1).strip()
    spoken_text = (text[: match.start()] + text[match.end() :]).strip()
    try:
        parsed = json.loads(raw_json)
        if isinstance(parsed, dict):
            return spoken_text, parsed
    except json.JSONDecodeError:
        lines = [ln.strip("-* \t") for ln in raw_json.splitlines() if ln.strip()]
        if lines:
            return spoken_text, {"title": "Shared Screen", "items": lines}
    return spoken_text, None


def _build_chat_messages(
    agent_name: str,
    role_title: str,
    system_prompt: str,
    max_sentences: int,
    history: list[dict[str, Any]],
    extra_instruction: str = "",
) -> tuple[str, list[dict[str, str]]]:
    sys_parts = [
        f"Your name is {agent_name}." + (f" Your role is: {role_title}." if role_title else ""),
        system_prompt.strip(),
        STAGE_INSTRUCTION.format(max_sentences=max_sentences),
    ]
    if extra_instruction:
        sys_parts.append(extra_instruction.strip())
    full_system = "\n\n".join(part for part in sys_parts if part)

    formatted_messages: list[dict[str, str]] = []
    for item in history[-16:]:
        speaker = item.get("speaker_name", "Participant")
        content = item.get("content", "").strip()
        if not content:
            continue
        if item.get("speaker_id") == agent_name or item.get("speaker_name") == agent_name:
            formatted_messages.append({"role": "assistant", "content": content})
        else:
            formatted_messages.append({"role": "user", "content": f"[{speaker}]: {content}"})

    if not formatted_messages:
        formatted_messages.append(
            {"role": "user", "content": "[Human Host]: Please introduce your role briefly to kick off the meeting."}
        )
    elif formatted_messages[-1]["role"] == "assistant":
        formatted_messages.append(
            {"role": "user", "content": "[Meeting Moderator]: Please continue with your next concise point."}
        )

    return full_system, formatted_messages


async def generate_agent_reply(
    cfg: LLMConfig,
    agent_name: str,
    role_title: str,
    system_prompt: str,
    max_sentences: int,
    history: list[dict[str, Any]],
    extra_instruction: str = "",
    temperature: float = 0.6,
) -> str:
    """Invoke the user-provided LLM endpoint for a single agent turn."""
    if not cfg.model.strip():
        raise ValueError(f"Agent '{agent_name}' has no LLM model configured. Set a model in Agent Studio.")

    full_system, chat_messages = _build_chat_messages(
        agent_name=agent_name,
        role_title=role_title,
        system_prompt=system_prompt,
        max_sentences=max_sentences,
        history=history,
        extra_instruction=extra_instruction,
    )

    if cfg.provider == "anthropic":
        if not cfg.api_key.strip():
            raise ValueError(f"Agent '{agent_name}' uses Anthropic and requires a user-supplied API key.")
        client = AsyncAnthropic(
            api_key=cfg.api_key,
            base_url=cfg.base_url.strip() or None,
        )
        resp = await client.messages.create(
            model=cfg.model,
            max_tokens=450,
            temperature=temperature,
            system=full_system,
            messages=chat_messages,
        )
        parts = [block.text for block in resp.content if getattr(block, "type", None) == "text"]
        return "\n".join(parts).strip()

    base_url = cfg.base_url.strip()
    api_key = cfg.api_key.strip()
    if cfg.provider == "ollama":
        base_url = base_url or "http://localhost:11434/v1"
        api_key = api_key or "ollama"
    elif cfg.provider == "google_gemini":
        base_url = base_url or "https://generativelanguage.googleapis.com/v1beta/openai/"

    if not api_key and cfg.provider != "ollama":
        raise ValueError(f"Agent '{agent_name}' requires an API key (or switch provider to local Ollama).")

    client_kwargs: dict[str, Any] = {"api_key": api_key or "local-key"}
    if base_url:
        client_kwargs["base_url"] = base_url

    client = AsyncOpenAI(**client_kwargs)
    completion = await client.chat.completions.create(
        model=cfg.model,
        temperature=temperature,
        max_tokens=450,
        messages=[{"role": "system", "content": full_system}, *chat_messages],
    )
    return (completion.choices[0].message.content or "").strip()


async def test_llm_connection(cfg: LLMConfig) -> str:
    """Send a tiny verification prompt to test a user-supplied model configuration."""
    return await generate_agent_reply(
        cfg=cfg,
        agent_name="Connection Tester",
        role_title="Diagnostics",
        system_prompt="Reply with exactly: Connection verified.",
        max_sentences=1,
        history=[{"speaker_name": "System", "content": "Say Connection verified."}],
        temperature=0.0,
    )
