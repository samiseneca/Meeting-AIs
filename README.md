# Team AIs Open Studio

An open-source, free, English-only multi-agent AI voice meeting platform (CPU-ready) where **you bring your own agents and LLM models**.

## Open-Source Stack
- **Frontend & Meeting Room:** Next.js + Tailwind CSS + Lucide Icons (`MIT`)
- **Visual Flow Orchestrator:** React Flow / `@xyflow/react` (`MIT`)
- **Orchestration Engine:** FastAPI + WebSockets + LangGraph (`MIT`)
- **English Agent Voices (TTS):** Kokoro-82M ONNX via `kokoro-onnx` (`Apache-2.0` / `MIT`)
- **Human Mic Speech-to-Text (STT + VAD):** `faster-whisper` (`tiny.en` `int8`) + Silero VAD ONNX (`MIT`)
- **BYO Model Adapter:** Ollama, OpenAI-compatible (OpenRouter, Groq, LM Studio, vLLM, OpenAI), Anthropic Claude, Google Gemini
- **Local Storage:** SQLite (`aiosqlite` + `SQLAlchemy`)

## Setup & Run (Windows PowerShell)

### One-Click Launch (Recommended)
Double-click `launch_team_ais.bat` in the project root. It starts both the Backend (`:8000`) and Frontend (`:3000`) in separate windows (if not already running) and opens `http://localhost:3000` automatically. Use `stop_team_ais.bat` to stop both servers.

### 1. Download Local Voice Models (One-Time)
```powershell
backend\.venv\Scripts\python.exe scripts\setup_models.py
```

### 2. Start the Backend (`:8000`)
```powershell
cd backend
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 3. Start the Frontend (`:3000`)
```powershell
cd frontend
npm.cmd run dev
```

Open `http://localhost:3000`:
1. **Agent Studio (`/agents`)** — Create your agents, pick their Kokoro English voices, and attach your own LLM endpoints/models/keys.
2. **Flow Builder (`/flows`)** — Wire who speaks first, who replies, AI Moderator or Round-Robin routing, and Screen-Share triggers.
3. **Meeting Room (`/`)** — Join the call with webcam/mic/text, watch agents speak with live captions and Screen-Share cards, or click **Interrupt** anytime.
