"use client";

import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addEdge,
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  Bot,
  CheckCircle2,
  GitBranch,
  MonitorPlay,
  Play,
  Plus,
  Save,
  Shuffle,
  Trash2,
  Wand2,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Agent, FlowRecord } from "@/lib/types";

function TriggerNode({ data, selected }: NodeProps) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-emerald-950/90 border-2 text-emerald-100 min-w-[170px] shadow-lg ${
        selected ? "border-white" : "border-emerald-500"
      }`}
    >
      <div className="text-[10px] uppercase tracking-wider text-emerald-400 font-semibold flex items-center gap-1">
        <Play className="w-3 h-3" /> Entry Trigger
      </div>
      <div className="text-xs font-medium mt-0.5">{String(data?.label || "Human Host Input")}</div>
      <Handle type="source" position={Position.Right} className="!bg-emerald-400 !w-3 !h-3" />
    </div>
  );
}

function AgentFlowNode({ data, selected }: NodeProps) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-slate-900 border-2 text-slate-100 min-w-[190px] shadow-lg ${
        selected ? "border-white" : "border-sky-500/80"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-sky-400 !w-3 !h-3" />
      <div className="text-[10px] uppercase tracking-wider text-sky-400 font-semibold flex items-center gap-1">
        <Bot className="w-3 h-3" /> AI Agent
      </div>
      <div className="text-xs font-semibold mt-0.5">{String(data?.label || "Select Agent")}</div>
      {Boolean(data?.shareStage) && (
        <div className="mt-1 inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
          <MonitorPlay className="w-2.5 h-2.5" /> Shares Screen
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!bg-sky-400 !w-3 !h-3" />
    </div>
  );
}

function RouterNode({ data, selected }: NodeProps) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-violet-950/90 border-2 text-violet-100 min-w-[180px] shadow-lg ${
        selected ? "border-white" : "border-violet-500"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-violet-400 !w-3 !h-3" />
      <div className="text-[10px] uppercase tracking-wider text-violet-300 font-semibold flex items-center gap-1">
        <Shuffle className="w-3 h-3" /> Turn Router
      </div>
      <div className="text-xs font-medium mt-0.5">{String(data?.label || "Who Speaks Next?")}</div>
      <div className="text-[10px] text-violet-300/80 mt-0.5">
        Mode: {String(data?.mode || "round_robin")}
      </div>
      <Handle type="source" position={Position.Right} className="!bg-violet-400 !w-3 !h-3" />
    </div>
  );
}

function StageNode({ data, selected }: NodeProps) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-amber-950/90 border-2 text-amber-100 min-w-[180px] shadow-lg ${
        selected ? "border-white" : "border-amber-500"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-amber-400 !w-3 !h-3" />
      <div className="text-[10px] uppercase tracking-wider text-amber-300 font-semibold flex items-center gap-1">
        <MonitorPlay className="w-3 h-3" /> Screen Share Stage
      </div>
      <div className="text-xs font-medium mt-0.5">{String(data?.title || "Action Checklist")}</div>
      <Handle type="source" position={Position.Right} className="!bg-amber-400 !w-3 !h-3" />
    </div>
  );
}

function EndNode({ data, selected }: NodeProps) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-slate-800 border-2 text-slate-200 min-w-[150px] shadow-lg ${
        selected ? "border-white" : "border-slate-500"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-slate-400 !w-3 !h-3" />
      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">End Round</div>
      <div className="text-xs font-medium mt-0.5">{String(data?.label || "Hand Back to Human")}</div>
    </div>
  );
}

export default function FlowBuilderPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [flows, setFlows] = useState<FlowRecord[]>([]);
  const [activeFlowId, setActiveFlowId] = useState<string | null>(null);
  const [flowName, setFlowName] = useState("My AI Team Flow");
  const [flowDesc, setFlowDesc] = useState("Defines who speaks first, who replies, and when to share the screen.");
  const [maxTurns, setMaxTurns] = useState(6);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const nodeTypes = useMemo(
    () => ({
      trigger: TriggerNode,
      agent: AgentFlowNode,
      router: RouterNode,
      stage: StageNode,
      end: EndNode,
    }),
    []
  );

  function loadFlowIntoCanvas(f: FlowRecord) {
    setActiveFlowId(f.id);
    setFlowName(f.name);
    setFlowDesc(f.description);
    setMaxTurns(f.max_turns_per_round);
    setNodes(f.nodes as Node[]);
    setEdges(f.edges as Edge[]);
    setSelectedNodeId(null);
  }

  useEffect(() => {
    Promise.all([api.listAgents(), api.listFlows()]).then(([aList, fList]) => {
      setAgents(aList);
      setFlows(fList);
      if (fList.length > 0) {
        loadFlowIntoCanvas(fList[0]);
      } else {
        setNodes([
          {
            id: "trigger-1",
            type: "trigger",
            position: { x: 60, y: 160 },
            data: { label: "Human Host Speaks" },
          },
        ]);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            animated: true,
            style: { stroke: "#34d399", strokeWidth: 2 },
          },
          eds
        )
      );
    },
    [setEdges]
  );

  function addNode(type: "trigger" | "agent" | "router" | "stage" | "end") {
    const id = `${type}-${Date.now().toString(36)}`;
    const firstAgent = agents[0];
    const defaults: Record<string, Record<string, unknown>> = {
      trigger: { label: "Human Host Speaks" },
      agent: {
        agentId: firstAgent?.id || "",
        label: firstAgent?.name || "Select Agent",
        shareStage: false,
        instruction: "",
      },
      router: {
        label: "Moderator Router",
        mode: "round_robin",
        moderatorAgentId: firstAgent?.id || "",
      },
      stage: {
        label: "Screen Share",
        title: "Team Action Plan",
        agentId: firstAgent?.id || "",
      },
      end: { label: "Wait for Human" },
    };

    const newNode: Node = {
      id,
      type,
      position: { x: 160 + nodes.length * 40, y: 100 + (nodes.length % 4) * 70 },
      data: defaults[type],
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
  }

  function autoWireAgents() {
    if (agents.length === 0) {
      setStatus("Create at least one agent in Agent Studio first.");
      return;
    }
    const newNodes: Node[] = [
      {
        id: "t-start",
        type: "trigger",
        position: { x: 40, y: 180 },
        data: { label: "Human Host Input" },
      },
    ];
    const newEdges: Edge[] = [];
    let prevId = "t-start";

    agents.forEach((agent, idx) => {
      const nid = `a-${idx + 1}`;
      newNodes.push({
        id: nid,
        type: "agent",
        position: { x: 280 + idx * 240, y: 180 },
        data: {
          agentId: agent.id,
          label: agent.name,
          shareStage: idx === agents.length - 1,
          instruction: "",
        },
      });
      newEdges.push({
        id: `e-${prevId}-${nid}`,
        source: prevId,
        target: nid,
        animated: true,
        style: { stroke: "#34d399", strokeWidth: 2 },
      });
      prevId = nid;
    });

    newNodes.push({
      id: "end-1",
      type: "end",
      position: { x: 280 + agents.length * 240, y: 180 },
      data: { label: "Wait for Human" },
    });
    newEdges.push({
      id: `e-${prevId}-end`,
      source: prevId,
      target: "end-1",
      animated: true,
      style: { stroke: "#34d399", strokeWidth: 2 },
    });

    setNodes(newNodes);
    setEdges(newEdges);
    setMaxTurns(Math.max(4, agents.length + 1));
    setStatus("Auto-wired all configured agents sequentially.");
  }

  async function saveFlow() {
    const payload = {
      name: flowName,
      description: flowDesc,
      nodes: nodes.map((n) => ({
        id: n.id,
        type: n.type || "agent",
        position: n.position,
        data: n.data as Record<string, unknown>,
      })),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
        label: typeof e.label === "string" ? e.label : null,
        data: (e.data as Record<string, unknown>) || {},
      })),
      max_turns_per_round: maxTurns,
    };

    try {
      if (activeFlowId) {
        const updated = await api.updateFlow(activeFlowId, payload);
        setFlows((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
        setStatus(`Saved flow "${updated.name}".`);
      } else {
        const created = await api.createFlow(payload);
        setFlows((prev) => [created, ...prev]);
        setActiveFlowId(created.id);
        setStatus(`Created flow "${created.name}".`);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Failed to save flow");
    }
  }

  function startNewFlow() {
    setActiveFlowId(null);
    setFlowName("New Team Flow");
    setFlowDesc("Custom agent turn-taking workflow.");
    setNodes([
      {
        id: "t-start",
        type: "trigger",
        position: { x: 80, y: 180 },
        data: { label: "Human Host Input" },
      },
    ]);
    setEdges([]);
    setSelectedNodeId(null);
  }

  async function deleteActiveFlow() {
    if (!activeFlowId) return;
    await api.deleteFlow(activeFlowId);
    const remaining = flows.filter((f) => f.id !== activeFlowId);
    setFlows(remaining);
    if (remaining[0]) loadFlowIntoCanvas(remaining[0]);
    else startNewFlow();
  }

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;

  function updateSelectedNodeData(patch: Record<string, unknown>) {
    if (!selectedNodeId) return;
    setNodes((nds) =>
      nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, ...patch } } : n))
    );
  }

  function deleteSelectedNode() {
    if (!selectedNodeId) return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId));
    setSelectedNodeId(null);
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Top Toolbar */}
      <div className="border-b border-slate-800 bg-slate-900/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <GitBranch className="w-4 h-4 text-emerald-400" />
          <select
            value={activeFlowId || ""}
            onChange={(e) => {
              const found = flows.find((f) => f.id === e.target.value);
              if (found) loadFlowIntoCanvas(found);
            }}
            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="" disabled>
              Select saved flow...
            </option>
            {flows.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <input
            value={flowName}
            onChange={(e) => setFlowName(e.target.value)}
            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white w-48"
            placeholder="Flow Name"
          />

          <label className="text-xs text-slate-400 flex items-center gap-1.5">
            Max turns:
            <input
              type="number"
              min={1}
              max={30}
              value={maxTurns}
              onChange={(e) => setMaxTurns(Number(e.target.value) || 6)}
              className="w-14 rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 text-xs text-white"
            />
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={autoWireAgents}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-sky-300 cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5" />
            Auto-Wire My Agents
          </button>
          <button
            onClick={startNewFlow}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> New Flow
          </button>
          {activeFlowId && (
            <button
              onClick={deleteActiveFlow}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 text-xs cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={saveFlow}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> Save Flow
          </button>
        </div>
      </div>

      {status && (
        <div className="bg-emerald-500/10 border-b border-emerald-500/30 px-4 py-1.5 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{status}</span>
        </div>
      )}

      {/* Main Canvas + Sidebars */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
        {/* Palette */}
        <aside className="lg:col-span-2 border-r border-slate-800 bg-slate-900/40 p-3 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Add Flow Nodes
          </div>
          <button
            onClick={() => addNode("agent")}
            className="w-full text-left px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-sky-500/40 text-xs text-sky-200 flex items-center gap-2 cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5 text-sky-400" /> + Agent Turn
          </button>
          <button
            onClick={() => addNode("router")}
            className="w-full text-left px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-violet-500/40 text-xs text-violet-200 flex items-center gap-2 cursor-pointer"
          >
            <Shuffle className="w-3.5 h-3.5 text-violet-400" /> + Turn Router
          </button>
          <button
            onClick={() => addNode("stage")}
            className="w-full text-left px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-2 cursor-pointer"
          >
            <MonitorPlay className="w-3.5 h-3.5 text-amber-400" /> + Screen Share
          </button>
          <button
            onClick={() => addNode("end")}
            className="w-full text-left px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-600 text-xs text-slate-200 flex items-center gap-2 cursor-pointer"
          >
            + End Round
          </button>
          <p className="text-[11px] text-slate-500 pt-3 leading-relaxed">
            Drag from a node&apos;s right handle to another node&apos;s left handle to define who speaks and who replies next.
          </p>
        </aside>

        {/* React Flow Canvas */}
        <div className="lg:col-span-7 bg-slate-950 min-h-[460px]">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, node) => setSelectedNodeId(node.id)}
            nodeTypes={nodeTypes}
            fitView
          >
            <Background color="#1e293b" gap={20} />
            <Controls />
            <MiniMap />
          </ReactFlow>
        </div>

        {/* Node Inspector */}
        <aside className="lg:col-span-3 border-l border-slate-800 bg-slate-900/40 p-4 space-y-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Node Inspector
          </div>
          {!selectedNode ? (
            <p className="text-xs text-slate-500">Click any node on the canvas to configure its agent, routing mode, or screen-share behavior.</p>
          ) : (
            <div className="space-y-3">
              <div className="text-xs text-emerald-400 font-medium uppercase">
                Type: {selectedNode.type}
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Label</label>
                <input
                  value={String(selectedNode.data?.label || "")}
                  onChange={(e) => updateSelectedNodeData({ label: e.target.value })}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              {(selectedNode.type === "agent" || selectedNode.type === "stage") && (
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Assigned Agent</label>
                  <select
                    value={String(selectedNode.data?.agentId || "")}
                    onChange={(e) => {
                      const ag = agents.find((a) => a.id === e.target.value);
                      updateSelectedNodeData({
                        agentId: e.target.value,
                        label: ag ? ag.name : selectedNode.data?.label,
                      });
                    }}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="">-- Choose Agent --</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.llm_model || "no model"})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedNode.type === "agent" && (
                <>
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedNode.data?.shareStage)}
                      onChange={(e) => updateSelectedNodeData({ shareStage: e.target.checked })}
                      className="accent-emerald-500"
                    />
                    Auto-present Screen Share card
                  </label>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Turn Instruction (optional)</label>
                    <textarea
                      rows={3}
                      value={String(selectedNode.data?.instruction || "")}
                      onChange={(e) => updateSelectedNodeData({ instruction: e.target.value })}
                      placeholder="Specific task for this step in the flow..."
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                </>
              )}

              {selectedNode.type === "stage" && (
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Stage Card Title</label>
                  <input
                    value={String(selectedNode.data?.title || "")}
                    onChange={(e) => updateSelectedNodeData({ title: e.target.value })}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              )}

              {selectedNode.type === "router" && (
                <>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Routing Mode</label>
                    <select
                      value={String(selectedNode.data?.mode || "round_robin")}
                      onChange={(e) => updateSelectedNodeData({ mode: e.target.value })}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="round_robin">Round Robin (Deterministic)</option>
                      <option value="moderator">AI Moderator Chooses Next Speaker</option>
                    </select>
                  </div>
                  {selectedNode.data?.mode === "moderator" && (
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Moderator Agent</label>
                      <select
                        value={String(selectedNode.data?.moderatorAgentId || "")}
                        onChange={(e) => updateSelectedNodeData({ moderatorAgentId: e.target.value })}
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value="">-- Choose Moderator --</option>
                        {agents.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}

              <button
                onClick={deleteSelectedNode}
                className="w-full py-1.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 text-xs cursor-pointer"
              >
                Remove Node
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
