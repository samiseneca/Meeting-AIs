export type LLMProvider = "ollama" | "openai_compatible" | "anthropic" | "google_gemini";

export interface Agent {
  id: string;
  name: string;
  role_title: string;
  system_prompt: string;
  avatar_color: string;
  avatar_icon: string;
  voice_id: string;
  voice_speed: number;
  llm_provider: LLMProvider;
  llm_base_url: string;
  llm_model: string;
  max_sentences: number;
  has_api_key: boolean;
  api_key_preview: string;
  created_at: string;
  updated_at: string;
}

export interface AgentInput {
  name: string;
  role_title: string;
  system_prompt: string;
  avatar_color: string;
  avatar_icon: string;
  voice_id: string;
  voice_speed: number;
  llm_provider: LLMProvider;
  llm_base_url: string;
  llm_model: string;
  llm_api_key?: string;
  max_sentences: number;
}

export interface VoiceInfo {
  id: string;
  name: string;
  accent: "American English" | "British English";
  gender: "Female" | "Male";
}

export interface FlowRecord {
  id: string;
  name: string;
  description: string;
  nodes: Array<{
    id: string;
    type: string;
    position: { x: number; y: number };
    data: Record<string, unknown>;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    label?: string | null;
    data?: Record<string, unknown>;
  }>;
  max_turns_per_round: number;
  created_at: string;
  updated_at: string;
}

export interface StagePayload {
  title?: string;
  items?: string[];
  [key: string]: unknown;
}

export interface MeetingMessage {
  id: string;
  speaker_type: "human" | "agent" | "system";
  speaker_id: string;
  speaker_name: string;
  content: string;
  stage?: StagePayload | null;
  created_at: string;
}

export interface MeetingSession {
  id: string;
  title: string;
  flow_id: string | null;
  created_at: string;
  messages: MeetingMessage[];
}

export interface HealthStatus {
  status: string;
  tts_ready: boolean;
  vad_ready: boolean;
  whisper_model: string;
  compute: string;
}
