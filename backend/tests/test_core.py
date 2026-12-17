"""Unit and API tests for Team AIs backend (uses mocked LLM responses; no external keys required)."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.llm.client import parse_stage_payload
from app.main import app
from app.orchestration.compiler import compile_flow_to_langgraph


def test_parse_stage_payload_extracts_json() -> None:
    raw = 'Here is the plan.\n[STAGE]{"title": "Step 1: Brain", "items": ["Pick model", "Write prompt"]}[/STAGE]'
    spoken, stage = parse_stage_payload(raw)
    assert spoken == "Here is the plan."
    assert stage == {"title": "Step 1: Brain", "items": ["Pick model", "Write prompt"]}


def test_compile_flow_runs_sequential_agents() -> None:
    agents_by_id = {
        "a1": {
            "id": "a1",
            "name": "Project Manager",
            "role_title": "Lead",
            "system_prompt": "Coordinate team.",
            "avatar_color": "#10b981",
            "voice_id": "af_heart",
            "voice_speed": 1.0,
            "llm_provider": "ollama",
            "llm_base_url": "http://localhost:11434/v1",
            "llm_model": "llama3.2",
            "llm_api_key": "",
            "max_sentences": 3,
        },
        "a2": {
            "id": "a2",
            "name": "Voice Engineer",
            "role_title": "Audio",
            "system_prompt": "Handle voices.",
            "avatar_color": "#6366f1",
            "voice_id": "am_michael",
            "voice_speed": 1.0,
            "llm_provider": "ollama",
            "llm_base_url": "http://localhost:11434/v1",
            "llm_model": "llama3.2",
            "llm_api_key": "",
            "max_sentences": 3,
        },
    }
    nodes = [
        {"id": "n0", "type": "trigger", "position": {"x": 0, "y": 0}, "data": {"label": "Human"}},
        {"id": "n1", "type": "agent", "position": {"x": 200, "y": 0}, "data": {"agentId": "a1", "label": "PM"}},
        {"id": "n2", "type": "agent", "position": {"x": 400, "y": 0}, "data": {"agentId": "a2", "label": "Voice"}},
    ]
    edges = [
        {"id": "e1", "source": "n0", "target": "n1"},
        {"id": "e2", "source": "n1", "target": "n2"},
    ]

    compiled = compile_flow_to_langgraph(nodes, edges, agents_by_id, max_turns=4)
    mock_reply = AsyncMock(side_effect=["PM says hello.", 'Voice ready. [STAGE]{"title": "Voices", "items": ["Heart", "Michael"]}[/STAGE]'])

    async def _run():
        with patch("app.orchestration.compiler.generate_agent_reply", mock_reply):
            return await compiled.ainvoke(
                {
                    "messages": [{"speaker_type": "human", "speaker_id": "human", "speaker_name": "Host", "content": "Start"}],
                    "turns_taken": 0,
                    "max_turns": 4,
                    "last_speaker_id": None,
                    "last_speaker_name": None,
                    "next_route": None,
                    "rr_cursors": {},
                    "latest_turn": None,
                    "latest_stage": None,
                }
            )

    result = asyncio.run(_run())
    assert result["turns_taken"] == 2
    assert len(result["messages"]) == 3
    assert result["messages"][1]["speaker_name"] == "Project Manager"
    assert result["messages"][2]["stage"] == {"title": "Voices", "items": ["Heart", "Michael"]}


def test_rest_crud_agents_and_flows() -> None:
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"

        voices = client.get("/api/voices")
        assert voices.status_code == 200
        assert len(voices.json()) >= 20

        created = client.post(
            "/api/agents",
            json={
                "name": "Test Architect",
                "role_title": "Systems",
                "system_prompt": "Design clean systems.",
                "voice_id": "bm_george",
                "llm_provider": "ollama",
                "llm_base_url": "http://localhost:11434/v1",
                "llm_model": "llama3.2",
                "llm_api_key": "secret-12345678",
            },
        )
        assert created.status_code == 201
        agent = created.json()
        assert agent["has_api_key"] is True
        assert agent["api_key_preview"] == "secr...5678"

        flow_res = client.post(
            "/api/flows",
            json={
                "name": "Test Flow",
                "description": "Sequential test",
                "nodes": [{"id": "t1", "type": "trigger", "position": {"x": 0, "y": 0}, "data": {"label": "Start"}}],
                "edges": [],
                "max_turns_per_round": 4,
            },
        )
        assert flow_res.status_code == 201
        flow_id = flow_res.json()["id"]

        assert client.delete(f"/api/flows/{flow_id}").status_code == 204
        assert client.delete(f"/api/agents/{agent['id']}").status_code == 204
