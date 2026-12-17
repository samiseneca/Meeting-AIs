"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bot,
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Volume2,
  Zap,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Agent, AgentInput, LLMProvider, VoiceInfo } from "@/lib/types";

const COLORS = ["#10b981", "#6366f1", "#f59e0b", "#ec4899", "#06b6d4", "#8b5cf6"];

const EMPTY_FORM: AgentInput = {
  name: "",
  role_title: "",
  system_prompt: "",
  avatar_color: "#10b981",
  avatar_icon: "sparkles",
  voice_id: "af_heart",
  voice_speed: 1.0,
  llm_provider: "ollama",
  llm_base_url: "http://localhost:11434/v1",
  llm_model: "",
  llm_api_key: "",
  max_sentences: 4,
};

const PROVIDER_PRESETS: Record<LLMProvider, { label: string; defaultUrl: string; placeholderModel: string }> = {
  ollama: {
    label: "Ollama (Local Free)",
    defaultUrl: "http://localhost:11434/v1",
    placeholderModel: "llama3.2",
  },
  openai_compatible: {
    label: "OpenAI-Compatible (OpenRouter / Groq / LM Studio / OpenAI)",
    defaultUrl: "https://openrouter.ai/api/v1",
    placeholderModel: "anthropic/claude-sonnet-4-5",
  },
  anthropic: {
    label: "Anthropic (Claude)",
    defaultUrl: "",
    placeholderModel: "claude-sonnet-4-5",
  },
  google_gemini: {
    label: "Google Gemini",
    defaultUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
    placeholderModel: "gemini-2.5-flash",
  },
};

export default function AgentStudioPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<AgentInput>(EMPTY_FORM);
  const [previewText, setPreviewText] = useState(
    "Hi team! I'm ready to collaborate and share updates in our English AI meeting."
  );

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [previewingVoice, setPreviewingVoice] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([api.listAgents(), api.listVoices()])
      .then(([agentList, voiceList]) => {
        if (!active) return;
        setAgents(agentList);
        setVoices(voiceList);
        if (agentList.length > 0) {
          selectAgent(agentList[0]);
        }
      })
      .catch((e) => {
        if (!active) return;
        setStatusMsg({
          kind: "err",
          text: e instanceof Error ? e.message : "Failed to load agents",
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function selectAgent(a: Agent) {
    setSelectedId(a.id);
    setStatusMsg(null);
    setForm({
      name: a.name,
      role_title: a.role_title,
      system_prompt: a.system_prompt,
      avatar_color: a.avatar_color,
      avatar_icon: a.avatar_icon,
      voice_id: a.voice_id,
      voice_speed: a.voice_speed,
      llm_provider: a.llm_provider,
      llm_base_url: a.llm_base_url,
      llm_model: a.llm_model,
      llm_api_key: "",
      max_sentences: a.max_sentences,
    });
  }

  function startNewAgent() {
    setSelectedId(null);
    setStatusMsg(null);
    setForm({
      ...EMPTY_FORM,
      avatar_color: COLORS[agents.length % COLORS.length],
      voice_id: voices[agents.length % Math.max(1, voices.length)]?.id || "af_heart",
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      if (selectedId) {
        const payload: Partial<AgentInput> = { ...form };
        if (!payload.llm_api_key) {
          delete payload.llm_api_key;
        }
        const updated = await api.updateAgent(selectedId, payload);
        setAgents((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        selectAgent(updated);
        setStatusMsg({ kind: "ok", text: `Saved changes to ${updated.name}.` });
      } else {
        const created = await api.createAgent(form);
        setAgents((prev) => [...prev, created]);
        selectAgent(created);
        setStatusMsg({ kind: "ok", text: `Created agent ${created.name}.` });
      }
    } catch (err) {
      setStatusMsg({ kind: "err", text: err instanceof Error ? err.message : "Save failed" });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!selectedId) return;
    try {
      await api.deleteAgent(selectedId);
      const next = agents.filter((a) => a.id !== selectedId);
      setAgents(next);
      if (next.length > 0) selectAgent(next[0]);
      else startNewAgent();
      setStatusMsg({ kind: "ok", text: "Agent removed." });
    } catch (err) {
      setStatusMsg({ kind: "err", text: err instanceof Error ? err.message : "Delete failed" });
    }
  }

  async function handleTestConnection() {
    setTestingConn(true);
    setStatusMsg(null);
    try {
      const res = await api.testConnection({
        llm_provider: form.llm_provider,
        llm_base_url: form.llm_base_url,
        llm_model: form.llm_model,
        llm_api_key: form.llm_api_key || "",
        agent_id: selectedId || undefined,
      });
      setStatusMsg({ kind: "ok", text: `Model reachable: "${res.reply}"` });
    } catch (err) {
      setStatusMsg({ kind: "err", text: err instanceof Error ? err.message : "Connection test failed" });
    } finally {
      setTestingConn(false);
    }
  }

  async function handlePreviewVoice() {
    setPreviewingVoice(true);
    setStatusMsg(null);
    try {
      const blob = await api.previewVoice(form.voice_id, form.voice_speed, previewText);
      const url = URL.createObjectURL(blob);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch (err) {
      setStatusMsg({ kind: "err", text: err instanceof Error ? err.message : "Voice preview failed" });
    } finally {
      setPreviewingVoice(false);
    }
  }

  async function createStarterTeam() {
    const templates: AgentInput[] = [
      {
        ...EMPTY_FORM,
        name: "Project Manager",
        role_title: "Meeting Moderator & Coordinator",
        system_prompt:
          "You coordinate the AI team, synthesize decisions, and keep discussions focused on actionable next steps.",
        avatar_color: "#10b981",
        voice_id: "af_heart",
      },
      {
        ...EMPTY_FORM,
        name: "Model Engineer",
        role_title: "Systems & LLM Architect",
        system_prompt:
          "You design technical architectures, choose tools, and evaluate tradeoffs concisely.",
        avatar_color: "#6366f1",
        voice_id: "am_michael",
      },
      {
        ...EMPTY_FORM,
        name: "Voice Designer",
        role_title: "UX & Audio Experience Lead",
        system_prompt:
          "You ensure the user experience, tone, and presentation clarity are sharp and human-friendly.",
        avatar_color: "#ec4899",
        voice_id: "bf_emma",
      },
      {
        ...EMPTY_FORM,
        name: "Data Analyst",
        role_title: "Metrics & Verification Specialist",
        system_prompt:
          "You challenge assumptions with metrics, edge cases, and concrete verification checklists.",
        avatar_color: "#f59e0b",
        voice_id: "bm_george",
      },
    ];
    try {
      const created: Agent[] = [];
      for (const t of templates) {
        created.push(await api.createAgent(t));
      }
      setAgents((prev) => [...prev, ...created]);
      if (created[0]) selectAgent(created[0]);
      setStatusMsg({
        kind: "ok",
        text: "Added 4 starter roles. Select each one and set your own LLM model/endpoint before starting a call.",
      });
    } catch (err) {
      setStatusMsg({ kind: "err", text: err instanceof Error ? err.message : "Template creation failed" });
    }
  }

  const selectedAgent = agents.find((a) => a.id === selectedId) || null;

  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
      {/* Left sidebar: user's agents */}
      <aside className="lg:col-span-4 xl:col-span-3 border-r border-slate-800 bg-slate-900/50 p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h1 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Bot className="w-4 h-4 text-emerald-400" />
            Your Team Agents ({agents.length})
          </h1>
          <button
            onClick={startNewAgent}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>

        <p className="text-xs text-slate-400">
          Bring your own agents and LLM models (Ollama, OpenAI-compatible, Claude, or Gemini). Voices run locally via Kokoro-82M.
        </p>

        {agents.length === 0 && !loading && (
          <div className="rounded-xl border border-dashed border-slate-700 p-4 bg-slate-950/60 space-y-3">
            <p className="text-xs text-slate-300">
              No agents yet. Create one from scratch or populate 4 starter roles and attach your own models.
            </p>
            <button
              onClick={createStarterTeam}
              className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-emerald-300 border border-slate-700 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Add 4 Starter Roles
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {agents.map((a) => {
            const active = a.id === selectedId;
            return (
              <button
                key={a.id}
                onClick={() => selectAgent(a)}
                className={`w-full text-left p-3 rounded-xl border transition flex items-start gap-3 cursor-pointer ${
                  active
                    ? "bg-slate-800/90 border-emerald-500/60"
                    : "bg-slate-950/50 border-slate-800 hover:border-slate-700"
                }`}
              >
                <span
                  className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-xs font-bold text-slate-950"
                  style={{ backgroundColor: a.avatar_color }}
                >
                  {a.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-slate-100 truncate">{a.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">{a.role_title || "No role title"}</div>
                  <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      {a.voice_id}
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border ${
                        a.llm_model
                          ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                          : "bg-amber-500/10 text-amber-300 border-amber-500/30"
                      }`}
                    >
                      {a.llm_model || "Model needed"}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main editor */}
      <section className="lg:col-span-8 xl:col-span-9 p-6 overflow-y-auto">
        <form onSubmit={handleSave} className="max-w-3xl mx-auto space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-white">
                {selectedAgent ? `Edit Agent: ${selectedAgent.name}` : "Create New Agent"}
              </h2>
              <p className="text-xs text-slate-400">
                Configure Step 1 (The Brain & Role) and Step 2 (The English Voice) for this meeting participant.
              </p>
            </div>
            {selectedAgent && (
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 text-xs cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}
          </div>

          {statusMsg && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                statusMsg.kind === "ok"
                  ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-300"
                  : "bg-rose-500/10 border-rose-500/40 text-rose-300"
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMsg.text}</span>
            </div>
          )}

          {/* Step 1: Persona / Brain */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              1. Identity & Role (The Brain)
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Agent Name *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Project Manager"
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Role Subtitle</label>
                <input
                  value={form.role_title}
                  onChange={(e) => setForm({ ...form, role_title: e.target.value })}
                  placeholder="e.g. Coordinates tasks & summarizes"
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                System Prompt * (Who is this agent and what is its job?)
              </label>
              <textarea
                required
                rows={3}
                value={form.system_prompt}
                onChange={(e) => setForm({ ...form, system_prompt: e.target.value })}
                placeholder="Write two clear sentences describing who this agent is and what it handles in the call."
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Tile Color</label>
                <div className="flex items-center gap-2">
                  {COLORS.map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => setForm({ ...form, avatar_color: c })}
                      className={`w-6 h-6 rounded-full cursor-pointer transition ${
                        form.avatar_color === c ? "ring-2 ring-white ring-offset-2 ring-offset-slate-900" : ""
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Max Sentences / Spoken Turn</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={form.max_sentences}
                  onChange={(e) => setForm({ ...form, max_sentences: Number(e.target.value) || 4 })}
                  className="w-24 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-sm text-white"
                />
              </div>
            </div>
          </div>

          {/* Step 2: BYO Model */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-sky-400">
              2. Bring-Your-Own LLM Model
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Provider</label>
                <select
                  value={form.llm_provider}
                  onChange={(e) => {
                    const provider = e.target.value as LLMProvider;
                    setForm({
                      ...form,
                      llm_provider: provider,
                      llm_base_url: PROVIDER_PRESETS[provider].defaultUrl,
                    });
                  }}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                >
                  {Object.entries(PROVIDER_PRESETS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Model Name *</label>
                <input
                  value={form.llm_model}
                  onChange={(e) => setForm({ ...form, llm_model: e.target.value })}
                  placeholder={PROVIDER_PRESETS[form.llm_provider].placeholderModel}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Base URL (if custom / local)</label>
                <input
                  value={form.llm_base_url}
                  onChange={(e) => setForm({ ...form, llm_base_url: e.target.value })}
                  placeholder="http://localhost:11434/v1"
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  API Key{" "}
                  {selectedAgent?.has_api_key
                    ? `(Saved: ${selectedAgent.api_key_preview} — leave blank to keep)`
                    : "(Not needed for local Ollama)"}
                </label>
                <input
                  type="password"
                  value={form.llm_api_key || ""}
                  onChange={(e) => setForm({ ...form, llm_api_key: e.target.value })}
                  placeholder={selectedAgent?.has_api_key ? "••••••••" : "Paste your key"}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={testingConn || !form.llm_model}
                onClick={handleTestConnection}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-sky-300 disabled:opacity-50 cursor-pointer"
              >
                {testingConn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                Test Model Connection
              </button>
            </div>
          </div>

          {/* Step 3: Voice (Kokoro-82M) */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-violet-400 flex items-center gap-1.5">
              <Volume2 className="w-4 h-4" />
              3. Open-Source English Voice (Kokoro-82M)
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-300 mb-1">Voice</label>
                <select
                  value={form.voice_id}
                  onChange={(e) => setForm({ ...form, voice_id: e.target.value })}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} — {v.accent} ({v.gender})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Speed ({form.voice_speed.toFixed(2)}x)</label>
                <input
                  type="range"
                  min={0.7}
                  max={1.4}
                  step={0.05}
                  value={form.voice_speed}
                  onChange={(e) => setForm({ ...form, voice_speed: Number(e.target.value) })}
                  className="w-full mt-2 accent-emerald-500"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={previewText}
                onChange={(e) => setPreviewText(e.target.value)}
                className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-200"
                placeholder="Type sample sentence to preview..."
              />
              <button
                type="button"
                disabled={previewingVoice}
                onClick={handlePreviewVoice}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-xs font-medium text-violet-200 cursor-pointer"
              >
                {previewingVoice ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                Preview Voice
              </button>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {selectedAgent ? "Save Agent" : "Create Agent"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
