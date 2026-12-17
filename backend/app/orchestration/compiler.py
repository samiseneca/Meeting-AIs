"""Compile React Flow JSON graphs into executable LangGraph multi-agent StateGraphs."""

from __future__ import annotations

from typing import Any, TypedDict
from langgraph.graph import END, START, StateGraph

from app.llm.client import LLMConfig, generate_agent_reply, parse_stage_payload


class MeetingGraphState(TypedDict):
    messages: list[dict[str, Any]]
    turns_taken: int
    max_turns: int
    last_speaker_id: str | None
    last_speaker_name: str | None
    next_route: str | None
    rr_cursors: dict[str, int]
    latest_turn: dict[str, Any] | None
    latest_stage: dict[str, Any] | None


def compile_flow_to_langgraph(
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    agents_by_id: dict[str, dict[str, Any]],
    max_turns: int = 6,
) -> Any:
    """Build and compile a LangGraph StateGraph from React Flow nodes and edges."""
    node_map = {n["id"]: n for n in nodes}
    outgoing: dict[str, list[dict[str, Any]]] = {n["id"]: [] for n in nodes}
    for edge in edges:
        src = edge.get("source")
        tgt = edge.get("target")
        if src in node_map and tgt in node_map:
            outgoing[src].append(edge)

    trigger_nodes = [n["id"] for n in nodes if n.get("type") == "trigger"]
    entry_node_id = trigger_nodes[0] if trigger_nodes else (nodes[0]["id"] if nodes else None)
    if entry_node_id is None:
        raise ValueError("Flow has no nodes. Add at least a Trigger node and an Agent node.")

    graph = StateGraph(MeetingGraphState)

    def _safe_node_name(nid: str) -> str:
        return f"node_{nid}"

    for nid, node in node_map.items():
        ntype = node.get("type", "agent")
        ndata = node.get("data", {})

        if ntype == "trigger":

            async def trigger_fn(state: MeetingGraphState, _nid: str = nid) -> dict[str, Any]:
                return {"latest_turn": None, "latest_stage": None}

            graph.add_node(_safe_node_name(nid), trigger_fn)

        elif ntype == "end":

            async def end_fn(state: MeetingGraphState, _nid: str = nid) -> dict[str, Any]:
                return {"latest_turn": None, "latest_stage": None, "next_route": "END"}

            graph.add_node(_safe_node_name(nid), end_fn)

        elif ntype == "agent":

            async def agent_fn(
                state: MeetingGraphState,
                _nid: str = nid,
                _ndata: dict[str, Any] = ndata,
            ) -> dict[str, Any]:
                if state["turns_taken"] >= state["max_turns"]:
                    return {"latest_turn": None, "latest_stage": None, "next_route": "END"}

                agent_id = _ndata.get("agentId")
                agent = agents_by_id.get(agent_id or "")
                if not agent:
                    raise ValueError(f"Flow node '{_ndata.get('label', _nid)}' references an unknown agent.")

                cfg = LLMConfig(
                    provider=agent["llm_provider"],
                    base_url=agent["llm_base_url"],
                    model=agent["llm_model"],
                    api_key=agent["llm_api_key"],
                )
                extra = _ndata.get("instruction", "")
                if _ndata.get("shareStage"):
                    extra = (
                        f"{extra}\nYou should also present your key steps visually using a [STAGE]{{\"title\": \"...\", \"items\": [\"...\"]}}[/STAGE] card."
                    ).strip()

                raw_reply = await generate_agent_reply(
                    cfg=cfg,
                    agent_name=agent["name"],
                    role_title=agent["role_title"],
                    system_prompt=agent["system_prompt"],
                    max_sentences=agent["max_sentences"],
                    history=state["messages"],
                    extra_instruction=extra,
                )
                spoken_text, stage_payload = parse_stage_payload(raw_reply)
                if not spoken_text and stage_payload:
                    spoken_text = f"I've put {stage_payload.get('title', 'my notes')} on the shared screen."

                turn_msg = {
                    "speaker_type": "agent",
                    "speaker_id": agent["id"],
                    "speaker_name": agent["name"],
                    "voice_id": agent["voice_id"],
                    "voice_speed": agent["voice_speed"],
                    "avatar_color": agent["avatar_color"],
                    "content": spoken_text,
                    "stage": stage_payload,
                }
                return {
                    "messages": [*state["messages"], turn_msg],
                    "turns_taken": state["turns_taken"] + 1,
                    "last_speaker_id": agent["id"],
                    "last_speaker_name": agent["name"],
                    "latest_turn": turn_msg,
                    "latest_stage": stage_payload,
                }

            graph.add_node(_safe_node_name(nid), agent_fn)

        elif ntype == "stage":

            async def stage_fn(
                state: MeetingGraphState,
                _nid: str = nid,
                _ndata: dict[str, Any] = ndata,
            ) -> dict[str, Any]:
                if state["turns_taken"] >= state["max_turns"]:
                    return {"latest_turn": None, "latest_stage": None, "next_route": "END"}

                agent_id = _ndata.get("agentId") or state.get("last_speaker_id")
                agent = agents_by_id.get(agent_id or "")
                if not agent:
                    return {"latest_turn": None, "latest_stage": None}

                cfg = LLMConfig(
                    provider=agent["llm_provider"],
                    base_url=agent["llm_base_url"],
                    model=agent["llm_model"],
                    api_key=agent["llm_api_key"],
                )
                title_hint = _ndata.get("title") or "Action Checklist"
                raw_reply = await generate_agent_reply(
                    cfg=cfg,
                    agent_name=agent["name"],
                    role_title=agent["role_title"],
                    system_prompt=agent["system_prompt"],
                    max_sentences=2,
                    history=state["messages"],
                    extra_instruction=(
                        f"Summarize the current meeting conclusions onto the shared screen as a checklist titled '{title_hint}' "
                        'using [STAGE]{"title": "...", "items": ["...", "..."]}[/STAGE] and briefly introduce it in 1 sentence.'
                    ),
                )
                spoken_text, stage_payload = parse_stage_payload(raw_reply)
                if not stage_payload:
                    stage_payload = {"title": title_hint, "items": [spoken_text]}
                turn_msg = {
                    "speaker_type": "agent",
                    "speaker_id": agent["id"],
                    "speaker_name": agent["name"],
                    "voice_id": agent["voice_id"],
                    "voice_speed": agent["voice_speed"],
                    "avatar_color": agent["avatar_color"],
                    "content": spoken_text or f"Here is {title_hint} on screen.",
                    "stage": stage_payload,
                }
                return {
                    "messages": [*state["messages"], turn_msg],
                    "turns_taken": state["turns_taken"] + 1,
                    "last_speaker_id": agent["id"],
                    "last_speaker_name": agent["name"],
                    "latest_turn": turn_msg,
                    "latest_stage": stage_payload,
                }

            graph.add_node(_safe_node_name(nid), stage_fn)

        elif ntype == "router":

            async def router_fn(
                state: MeetingGraphState,
                _nid: str = nid,
                _ndata: dict[str, Any] = ndata,
            ) -> dict[str, Any]:
                outs = outgoing.get(_nid, [])
                if not outs or state["turns_taken"] >= state["max_turns"]:
                    return {"latest_turn": None, "latest_stage": None, "next_route": "END"}

                mode = _ndata.get("mode", "round_robin")
                cursors = dict(state.get("rr_cursors", {}))
                if mode == "moderator":
                    mod_id = _ndata.get("moderatorAgentId")
                    mod_agent = agents_by_id.get(mod_id or "")
                    if mod_agent and mod_agent.get("llm_model"):
                        options_desc = []
                        for idx, edge in enumerate(outs):
                            tgt_node = node_map[edge["target"]]
                            tgt_label = tgt_node.get("data", {}).get("label", edge["target"])
                            edge_label = edge.get("label") or ""
                            options_desc.append(f"{idx}: {tgt_label}" + (f" ({edge_label})" if edge_label else ""))
                        prompt = (
                            "Choose the single best next speaker/step index from the list below based on the latest message, "
                            "or reply END if the team should pause for the human host.\n"
                            "Options:\n" + "\n".join(options_desc) + "\nReply with ONLY the index number or END."
                        )
                        try:
                            choice_raw = await generate_agent_reply(
                                cfg=LLMConfig(
                                    provider=mod_agent["llm_provider"],
                                    base_url=mod_agent["llm_base_url"],
                                    model=mod_agent["llm_model"],
                                    api_key=mod_agent["llm_api_key"],
                                ),
                                agent_name=mod_agent["name"],
                                role_title="Meeting Router",
                                system_prompt="You are a concise routing classifier.",
                                max_sentences=1,
                                history=state["messages"],
                                extra_instruction=prompt,
                                temperature=0.0,
                            )
                            cleaned = choice_raw.strip().upper()
                            if "END" in cleaned:
                                return {"latest_turn": None, "latest_stage": None, "next_route": "END"}
                            digits = "".join(ch for ch in cleaned if ch.isdigit())
                            if digits:
                                picked = int(digits)
                                if 0 <= picked < len(outs):
                                    return {
                                        "latest_turn": None,
                                        "latest_stage": None,
                                        "next_route": outs[picked]["target"],
                                    }
                        except Exception:
                            pass

                idx = cursors.get(_nid, 0) % len(outs)
                cursors[_nid] = idx + 1
                return {
                    "latest_turn": None,
                    "latest_stage": None,
                    "rr_cursors": cursors,
                    "next_route": outs[idx]["target"],
                }

            graph.add_node(_safe_node_name(nid), router_fn)

    graph.add_edge(START, _safe_node_name(entry_node_id))

    for nid, node in node_map.items():
        ntype = node.get("type", "agent")
        outs = outgoing.get(nid, [])
        src_name = _safe_node_name(nid)

        if ntype == "end" or not outs:
            graph.add_edge(src_name, END)
        elif ntype == "router":
            route_map: dict[str, str] = {"END": END}
            for edge in outs:
                tgt = edge["target"]
                route_map[tgt] = _safe_node_name(tgt)

            def _make_router_selector(valid_targets: dict[str, str]):
                def selector(state: MeetingGraphState) -> str:
                    if state["turns_taken"] >= state["max_turns"]:
                        return "END"
                    nxt = state.get("next_route") or "END"
                    return nxt if nxt in valid_targets else "END"

                return selector

            graph.add_conditional_edges(src_name, _make_router_selector(route_map), route_map)
        else:
            first_target = outs[0]["target"]

            def _make_turn_guard(target_id: str):
                def guard(state: MeetingGraphState) -> str:
                    if state.get("next_route") == "END" or state["turns_taken"] >= state["max_turns"]:
                        return "END"
                    return target_id

                return guard

            graph.add_conditional_edges(
                src_name,
                _make_turn_guard(first_target),
                {first_target: _safe_node_name(first_target), "END": END},
            )

    return graph.compile()
