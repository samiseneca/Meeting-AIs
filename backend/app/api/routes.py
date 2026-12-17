"""REST and WebSocket API routes for Agents, Voices, Flows, and Live Meetings."""

from __future__ import annotations

import asyncio
import base64
import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, WebSocket, WebSocketDisconnect
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.db.database import AsyncSessionLocal, get_db
from app.db.models import AgentModel, FlowModel, MeetingMessageModel, MeetingSessionModel
from app.db.schemas import (
    AgentCreate,
    AgentRead,
    AgentTestConnectionRequest,
    AgentUpdate,
    FlowCreate,
    FlowRead,
    FlowUpdate,
    MeetingMessageRead,
    MeetingSessionCreate,
    MeetingSessionRead,
    VoiceInfo,
    VoicePreviewRequest,
)
from app.llm.client import LLMConfig, test_llm_connection
from app.orchestration.meeting_runner import parse_json_safe, run_meeting_round
from app.voice.stt_whisper import stt_service
from app.voice.tts_kokoro import ENGLISH_VOICES, tts_service


router = APIRouter()


def _mask_key(key: str) -> str:
    if not key:
        return ""
    if len(key) <= 8:
        return "****"
    return f"{key[:4]}...{key[-4:]}"


def _agent_to_read(agent: AgentModel) -> AgentRead:
    return AgentRead(
        id=agent.id,
        name=agent.name,
        role_title=agent.role_title,
        system_prompt=agent.system_prompt,
        avatar_color=agent.avatar_color,
        avatar_icon=agent.avatar_icon,
        voice_id=agent.voice_id,
        voice_speed=agent.voice_speed,
        llm_provider=agent.llm_provider,  # type: ignore[arg-type]
        llm_base_url=agent.llm_base_url,
        llm_model=agent.llm_model,
        max_sentences=agent.max_sentences,
        has_api_key=bool(agent.llm_api_key),
        api_key_preview=_mask_key(agent.llm_api_key),
        created_at=agent.created_at,
        updated_at=agent.updated_at,
    )


def _agent_to_runtime_dict(agent: AgentModel) -> dict[str, Any]:
    return {
        "id": agent.id,
        "name": agent.name,
        "role_title": agent.role_title,
        "system_prompt": agent.system_prompt,
        "avatar_color": agent.avatar_color,
        "avatar_icon": agent.avatar_icon,
        "voice_id": agent.voice_id,
        "voice_speed": agent.voice_speed,
        "llm_provider": agent.llm_provider,
        "llm_base_url": agent.llm_base_url,
        "llm_model": agent.llm_model,
        "llm_api_key": agent.llm_api_key,
        "max_sentences": agent.max_sentences,
    }


def _flow_to_read(flow: FlowModel) -> FlowRead:
    return FlowRead(
        id=flow.id,
        name=flow.name,
        description=flow.description,
        nodes=parse_json_safe(flow.nodes_json, []),
        edges=parse_json_safe(flow.edges_json, []),
        max_turns_per_round=flow.max_turns_per_round,
        created_at=flow.created_at,
        updated_at=flow.updated_at,
    )


@router.get("/api/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "tts_ready": tts_service.is_ready(),
        "vad_ready": stt_service.is_vad_ready(),
        "whisper_model": settings.whisper_model_size,
        "compute": "cpu",
    }


@router.get("/api/voices", response_model=list[VoiceInfo])
async def list_voices() -> list[VoiceInfo]:
    return ENGLISH_VOICES


@router.post("/api/voices/preview")
async def preview_voice(body: VoicePreviewRequest) -> Response:
    if not tts_service.is_ready():
        raise HTTPException(
            status_code=503,
            detail="Kokoro-82M ONNX weights not found in backend/models. Run `python scripts/setup_models.py` first.",
        )
    wav_bytes, _duration = await tts_service.synthesize_wav(body.text, body.voice_id, body.speed)
    return Response(content=wav_bytes, media_type="audio/wav")


@router.get("/api/agents", response_model=list[AgentRead])
async def list_agents(db: AsyncSession = Depends(get_db)) -> list[AgentRead]:
    rows = (await db.execute(select(AgentModel).order_by(AgentModel.created_at.asc()))).scalars().all()
    return [_agent_to_read(r) for r in rows]


@router.post("/api/agents", response_model=AgentRead, status_code=201)
async def create_agent(body: AgentCreate, db: AsyncSession = Depends(get_db)) -> AgentRead:
    agent = AgentModel(**body.model_dump())
    db.add(agent)
    await db.commit()
    await db.refresh(agent)
    return _agent_to_read(agent)


@router.patch("/api/agents/{agent_id}", response_model=AgentRead)
async def update_agent(agent_id: str, body: AgentUpdate, db: AsyncSession = Depends(get_db)) -> AgentRead:
    agent = await db.get(AgentModel, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    updates = body.model_dump(exclude_unset=True)
    # Keep existing API key if UI sends empty string when not editing the secret.
    if updates.get("llm_api_key") is None:
        updates.pop("llm_api_key", None)
    for k, v in updates.items():
        setattr(agent, k, v)
    await db.commit()
    await db.refresh(agent)
    return _agent_to_read(agent)


@router.delete("/api/agents/{agent_id}", status_code=204)
async def delete_agent(agent_id: str, db: AsyncSession = Depends(get_db)) -> None:
    agent = await db.get(AgentModel, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    await db.delete(agent)
    await db.commit()


@router.post("/api/agents/test-connection")
async def test_agent_connection(
    body: AgentTestConnectionRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    api_key = body.llm_api_key
    if not api_key and body.agent_id:
        existing = await db.get(AgentModel, body.agent_id)
        if existing:
            api_key = existing.llm_api_key
    try:
        reply = await test_llm_connection(
            LLMConfig(
                provider=body.llm_provider,
                base_url=body.llm_base_url,
                model=body.llm_model,
                api_key=api_key,
            )
        )
        return {"status": "ok", "reply": reply}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/api/flows", response_model=list[FlowRead])
async def list_flows(db: AsyncSession = Depends(get_db)) -> list[FlowRead]:
    rows = (await db.execute(select(FlowModel).order_by(FlowModel.updated_at.desc()))).scalars().all()
    return [_flow_to_read(r) for r in rows]


@router.post("/api/flows", response_model=FlowRead, status_code=201)
async def create_flow(body: FlowCreate, db: AsyncSession = Depends(get_db)) -> FlowRead:
    flow = FlowModel(
        name=body.name,
        description=body.description,
        nodes_json=json.dumps([n.model_dump() for n in body.nodes]),
        edges_json=json.dumps([e.model_dump() for e in body.edges]),
        max_turns_per_round=body.max_turns_per_round,
    )
    db.add(flow)
    await db.commit()
    await db.refresh(flow)
    return _flow_to_read(flow)


@router.patch("/api/flows/{flow_id}", response_model=FlowRead)
async def update_flow(flow_id: str, body: FlowUpdate, db: AsyncSession = Depends(get_db)) -> FlowRead:
    flow = await db.get(FlowModel, flow_id)
    if not flow:
        raise HTTPException(status_code=404, detail="Flow not found")
    if body.name is not None:
        flow.name = body.name
    if body.description is not None:
        flow.description = body.description
    if body.nodes is not None:
        flow.nodes_json = json.dumps([n.model_dump() for n in body.nodes])
    if body.edges is not None:
        flow.edges_json = json.dumps([e.model_dump() for e in body.edges])
    if body.max_turns_per_round is not None:
        flow.max_turns_per_round = body.max_turns_per_round
    await db.commit()
    await db.refresh(flow)
    return _flow_to_read(flow)


@router.delete("/api/flows/{flow_id}", status_code=204)
async def delete_flow(flow_id: str, db: AsyncSession = Depends(get_db)) -> None:
    flow = await db.get(FlowModel, flow_id)
    if not flow:
        raise HTTPException(status_code=404, detail="Flow not found")
    await db.delete(flow)
    await db.commit()


@router.get("/api/meetings", response_model=list[MeetingSessionRead])
async def list_meetings(db: AsyncSession = Depends(get_db)) -> list[MeetingSessionRead]:
    rows = (
        await db.execute(
            select(MeetingSessionModel)
            .options(selectinload(MeetingSessionModel.messages))
            .order_by(MeetingSessionModel.created_at.desc())
        )
    ).scalars().all()
    return [_meeting_to_read(m) for m in rows]


@router.post("/api/meetings", response_model=MeetingSessionRead, status_code=201)
async def create_meeting(body: MeetingSessionCreate, db: AsyncSession = Depends(get_db)) -> MeetingSessionRead:
    session = MeetingSessionModel(title=body.title, flow_id=body.flow_id)
    db.add(session)
    await db.commit()
    await db.refresh(session)
    return MeetingSessionRead(
        id=session.id,
        title=session.title,
        flow_id=session.flow_id,
        created_at=session.created_at,
        messages=[],
    )


@router.get("/api/meetings/{session_id}", response_model=MeetingSessionRead)
async def get_meeting(session_id: str, db: AsyncSession = Depends(get_db)) -> MeetingSessionRead:
    row = (
        await db.execute(
            select(MeetingSessionModel)
            .where(MeetingSessionModel.id == session_id)
            .options(selectinload(MeetingSessionModel.messages))
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Meeting session not found")
    return _meeting_to_read(row)


@router.delete("/api/meetings/{session_id}", status_code=204)
async def delete_meeting(session_id: str, db: AsyncSession = Depends(get_db)) -> None:
    row = await db.get(MeetingSessionModel, session_id)
    if not row:
        raise HTTPException(status_code=404, detail="Meeting session not found")
    await db.delete(row)
    await db.commit()


def _meeting_to_read(row: MeetingSessionModel) -> MeetingSessionRead:
    return MeetingSessionRead(
        id=row.id,
        title=row.title,
        flow_id=row.flow_id,
        created_at=row.created_at,
        messages=[
            MeetingMessageRead(
                id=m.id,
                speaker_type=m.speaker_type,
                speaker_id=m.speaker_id,
                speaker_name=m.speaker_name,
                content=m.content,
                stage=parse_json_safe(m.stage_json, None) if m.stage_json else None,
                created_at=m.created_at,
            )
            for m in row.messages
        ],
    )


@router.websocket("/ws/meeting/{session_id}")
async def meeting_websocket(websocket: WebSocket, session_id: str) -> None:
    await websocket.accept()
    send_lock = asyncio.Lock()
    active_task: asyncio.Task[Any] | None = None
    cancel_event = asyncio.Event()

    async def emit(payload: dict[str, Any]) -> None:
        async with send_lock:
            await websocket.send_text(json.dumps(payload))

    async def cancel_active_round() -> None:
        nonlocal active_task
        cancel_event.set()
        if active_task and not active_task.done():
            active_task.cancel()
            try:
                await active_task
            except (asyncio.CancelledError, Exception):
                pass
        active_task = None

    async def load_context(flow_id: str | None) -> tuple[dict[str, Any], dict[str, dict[str, Any]], list[dict[str, Any]]]:
        async with AsyncSessionLocal() as db:
            session_obj = (
                await db.execute(
                    select(MeetingSessionModel)
                    .where(MeetingSessionModel.id == session_id)
                    .options(selectinload(MeetingSessionModel.messages))
                )
            ).scalar_one_or_none()
            if not session_obj:
                raise ValueError("Meeting session not found.")

            effective_flow_id = flow_id or session_obj.flow_id
            if not effective_flow_id:
                raise ValueError("No Flow selected for this meeting.")

            flow_obj = await db.get(FlowModel, effective_flow_id)
            if not flow_obj:
                raise ValueError("Selected Flow does not exist.")

            agents = (await db.execute(select(AgentModel))).scalars().all()
            agents_by_id = {a.id: _agent_to_runtime_dict(a) for a in agents}
            history = [
                {
                    "speaker_type": m.speaker_type,
                    "speaker_id": m.speaker_id,
                    "speaker_name": m.speaker_name,
                    "content": m.content,
                }
                for m in session_obj.messages
            ]
            flow_dict = {
                "id": flow_obj.id,
                "name": flow_obj.name,
                "nodes": parse_json_safe(flow_obj.nodes_json, []),
                "edges": parse_json_safe(flow_obj.edges_json, []),
                "max_turns_per_round": flow_obj.max_turns_per_round,
            }
            return flow_dict, agents_by_id, history

    async def save_message(msg: dict[str, Any]) -> None:
        async with AsyncSessionLocal() as db:
            row = MeetingMessageModel(
                session_id=session_id,
                speaker_type=msg["speaker_type"],
                speaker_id=msg["speaker_id"],
                speaker_name=msg["speaker_name"],
                content=msg["content"],
                stage_json=json.dumps(msg["stage"]) if msg.get("stage") else None,
            )
            db.add(row)
            await db.commit()

    async def launch_round(flow_id: str | None, human_text: str | None = None) -> None:
        nonlocal active_task, cancel_event
        await cancel_active_round()
        cancel_event = asyncio.Event()

        if human_text:
            human_msg = {
                "speaker_type": "human",
                "speaker_id": "human",
                "speaker_name": "You (Host)",
                "content": human_text,
                "stage": None,
            }
            await save_message(human_msg)

        async def _runner() -> None:
            try:
                flow_dict, agents_by_id, history = await load_context(flow_id)
                await run_meeting_round(
                    flow=flow_dict,
                    agents_by_id=agents_by_id,
                    history=history,
                    emit=emit,
                    cancel_event=cancel_event,
                    persist_message=save_message,
                )
            except asyncio.CancelledError:
                await emit({"type": "round_complete", "interrupted": True})
            except Exception as exc:
                await emit({"type": "error", "message": str(exc)})

        active_task = asyncio.create_task(_runner())

    try:
        while True:
            raw = await websocket.receive_text()
            data = json.loads(raw)
            msg_type = data.get("type")

            if msg_type == "interrupt":
                await cancel_active_round()
                await emit({"type": "interrupted"})
            elif msg_type == "start_meeting":
                await launch_round(data.get("flow_id"))
            elif msg_type == "human_text":
                text = (data.get("text") or "").strip()
                if text:
                    await launch_round(data.get("flow_id"), human_text=text)
            elif msg_type == "human_audio_wav":
                b64 = data.get("audio_wav_base64") or ""
                if not b64:
                    continue
                wav_bytes = base64.b64decode(b64)
                transcript = await stt_service.transcribe_wav(wav_bytes)
                if not transcript:
                    await emit({"type": "stt_empty"})
                    continue
                await emit({"type": "human_transcript", "text": transcript})
                await launch_round(data.get("flow_id"), human_text=transcript)
    except WebSocketDisconnect:
        await cancel_active_round()
