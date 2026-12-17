import type {
  Agent,
  AgentInput,
  FlowRecord,
  HealthStatus,
  LLMProvider,
  MeetingSession,
  VoiceInfo,
} from "./types";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE || "http://127.0.0.1:8000";

export const WS_BASE = API_BASE.replace(/^http/, "ws");

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const data = await res.json();
      if (data?.detail) detail = String(data.detail);
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => requestJson<HealthStatus>("/api/health"),
  listVoices: () => requestJson<VoiceInfo[]>("/api/voices"),
  previewVoice: async (voice_id: string, speed: number, text: string): Promise<Blob> => {
    const res = await fetch(`${API_BASE}/api/voices/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ voice_id, speed, text }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.detail || "Voice preview failed");
    }
    return res.blob();
  },

  listAgents: () => requestJson<Agent[]>("/api/agents"),
  createAgent: (body: AgentInput) =>
    requestJson<Agent>("/api/agents", { method: "POST", body: JSON.stringify(body) }),
  updateAgent: (id: string, body: Partial<AgentInput>) =>
    requestJson<Agent>(`/api/agents/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteAgent: (id: string) =>
    requestJson<void>(`/api/agents/${id}`, { method: "DELETE" }),
  testConnection: (payload: {
    llm_provider: LLMProvider;
    llm_base_url: string;
    llm_model: string;
    llm_api_key: string;
    agent_id?: string;
  }) =>
    requestJson<{ status: string; reply: string }>("/api/agents/test-connection", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listFlows: () => requestJson<FlowRecord[]>("/api/flows"),
  createFlow: (body: {
    name: string;
    description: string;
    nodes: FlowRecord["nodes"];
    edges: FlowRecord["edges"];
    max_turns_per_round: number;
  }) => requestJson<FlowRecord>("/api/flows", { method: "POST", body: JSON.stringify(body) }),
  updateFlow: (
    id: string,
    body: Partial<{
      name: string;
      description: string;
      nodes: FlowRecord["nodes"];
      edges: FlowRecord["edges"];
      max_turns_per_round: number;
    }>
  ) => requestJson<FlowRecord>(`/api/flows/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteFlow: (id: string) =>
    requestJson<void>(`/api/flows/${id}`, { method: "DELETE" }),

  listMeetings: () => requestJson<MeetingSession[]>("/api/meetings"),
  createMeeting: (title: string, flow_id: string | null) =>
    requestJson<MeetingSession>("/api/meetings", {
      method: "POST",
      body: JSON.stringify({ title, flow_id }),
    }),
  getMeeting: (id: string) => requestJson<MeetingSession>(`/api/meetings/${id}`),
  deleteMeeting: (id: string) =>
    requestJson<void>(`/api/meetings/${id}`, { method: "DELETE" }),
};
