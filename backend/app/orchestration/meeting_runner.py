"""Real-time meeting runner streaming agent turns, Kokoro WAV audio, and Screen-Share stage events."""

from __future__ import annotations

import asyncio
import base64
import json
from typing import Any, Callable, Awaitable

from app.orchestration.compiler import compile_flow_to_langgraph
from app.voice.tts_kokoro import split_sentences, tts_service


EmitFn = Callable[[dict[str, Any]], Awaitable[None]]


async def run_meeting_round(
    flow: dict[str, Any],
    agents_by_id: dict[str, dict[str, Any]],
    history: list[dict[str, Any]],
    emit: EmitFn,
    cancel_event: asyncio.Event,
    persist_message: Callable[[dict[str, Any]], Awaitable[None]],
) -> list[dict[str, Any]]:
    """Execute one multi-agent round for the active flow and stream audio/events to the meeting client."""
    compiled = compile_flow_to_langgraph(
        nodes=flow["nodes"],
        edges=flow["edges"],
        agents_by_id=agents_by_id,
        max_turns=flow.get("max_turns_per_round", 6),
    )

    initial_state = {
        "messages": list(history),
        "turns_taken": 0,
        "max_turns": flow.get("max_turns_per_round", 6),
        "last_speaker_id": None,
        "last_speaker_name": None,
        "next_route": None,
        "rr_cursors": {},
        "latest_turn": None,
        "latest_stage": None,
    }

    new_messages: list[dict[str, Any]] = []
    # LangGraph recursion_limit guards against accidental cyclic flows.
    config = {"recursion_limit": max(25, flow.get("max_turns_per_round", 6) * 4 + 10)}

    async for event in compiled.astream(initial_state, config=config, stream_mode="updates"):
        if cancel_event.is_set():
            break

        for _node_name, update in event.items():
            if not isinstance(update, dict):
                continue
            turn = update.get("latest_turn")
            if not turn:
                continue

            new_messages.append(turn)
            await persist_message(turn)

            stage_payload = turn.get("stage")
            if stage_payload:
                await emit(
                    {
                        "type": "stage_share",
                        "speaker_id": turn["speaker_id"],
                        "speaker_name": turn["speaker_name"],
                        "stage": stage_payload,
                    }
                )

            await emit(
                {
                    "type": "agent_turn_start",
                    "speaker_id": turn["speaker_id"],
                    "speaker_name": turn["speaker_name"],
                    "avatar_color": turn.get("avatar_color", "#10b981"),
                    "text": turn["content"],
                    "stage": stage_payload,
                }
            )

            sentences = split_sentences(turn["content"])
            for idx, sentence in enumerate(sentences):
                if cancel_event.is_set():
                    break
                if tts_service.is_ready():
                    wav_bytes, duration = await tts_service.synthesize_wav(
                        sentence,
                        voice_id=turn.get("voice_id", "af_heart"),
                        speed=float(turn.get("voice_speed", 1.0)),
                    )
                    audio_b64 = base64.b64encode(wav_bytes).decode("ascii") if wav_bytes else ""
                else:
                    audio_b64 = ""
                    duration = max(1.2, len(sentence.split()) * 0.35)

                await emit(
                    {
                        "type": "agent_audio_chunk",
                        "speaker_id": turn["speaker_id"],
                        "speaker_name": turn["speaker_name"],
                        "chunk_index": idx,
                        "caption": sentence,
                        "audio_wav_base64": audio_b64,
                        "duration_sec": duration,
                    }
                )

            await emit(
                {
                    "type": "agent_turn_end",
                    "speaker_id": turn["speaker_id"],
                }
            )

    await emit({"type": "round_complete", "interrupted": cancel_event.is_set()})
    return new_messages


def parse_json_safe(raw: str, fallback: Any) -> Any:
    try:
        return json.loads(raw)
    except Exception:
        return fallback
