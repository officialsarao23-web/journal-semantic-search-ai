# Journal Agent App — Full Project Overview

A full-stack **AI-powered personal journaling application** with a split-panel UI: write entries on the left, chat with an AI memory agent on the right.

---

## Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Frontend | **React 19 + Vite 8** | UI framework and build tool |
| Backend | **FastAPI** | REST API server |
| AI Orchestration | **LangGraph** | Stateful multi-node agent pipeline |
| LLM Inference | **Groq (Llama 3.3 70B)** | Fast inference engine |
| Embeddings | **Voyage AI (voyage-3)** | 1024-dim text embeddings |
| Database | **Supabase (PostgreSQL + pgvector)** | Storage + vector similarity search |
| Tracing | **LangSmith** | LLM observability and monitoring |

---

## Architecture — How It Works

### Saving a Journal Entry

```
Frontend → POST /api/journal/entry
           → Voyage AI embeds content (document mode)
           → Stores {content + embedding} in Supabase journal_entries table
```

### Chatting with the AI Agent (RAG Pipeline)

```
Frontend → POST /api/chat
           → LangGraph StateGraph executes:

   Node 1 (retriever):
       User query → Voyage AI embed (query mode)
                 → Supabase RPC (hybrid_search_journal)
                 → Returns top 3 most similar past journal entries

   Node 2 (generator):
       System prompt + retrieved context → Groq Llama 3.3 70B
                 → AI response

   State is persisted via PostgresSaver checkpointer
   → Conversational memory across turns
```

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/` | Health check — returns `{"status": "online", "engine": "FastAPI + LangGraph + Voyage + Groq"}` |
| `POST` | `/api/journal/entry` | Save a journal entry with Voyage AI embedding to Supabase |
| `POST` | `/api/chat` | Send a message through the LangGraph RAG pipeline and get AI response |

---

## Database Schema

### `journal_entries` Table (PostgreSQL + pgvector)

| Column | Type | Description |
|--------|------|-------------|
| `id` | `BIGINT PK` | Auto-incrementing ID |
| `user_id` | `TEXT` | User identifier |
| `content` | `TEXT` | Journal entry text |
| `embedding` | `VECTOR(1024)` | Voyage AI embedding vector |
| `created_at` | `TIMESTAMPTZ` | Auto-generated timestamp |

### Indexes

- `ivfflat` index on `embedding` with `vector_cosine_ops` (100 lists)
- B-tree index on `user_id`

### `hybrid_search_journal` Function

Takes a query text + embedding vector, returns top-N entries ordered by cosine distance (`<=>` operator).

---

## Project Structure

```
journal-agent-app/
│
├── backend/
│   ├── app/
│   │   ├── agent.py           # LangGraph agent — retriever + generator nodes
│   │   ├── main.py            # FastAPI server — 3 API endpoints
│   │   ├── database.py        # Supabase client initialization
│   │   ├── __init__.py
│   │   └── sql/
│   │       └── migration.sql  # pgvector schema + hybrid search function
│   ├── .env                   # Environment variables (API keys, config)
│   ├── requirements.txt       # Python dependencies
│   └── venv/                  # Python virtual environment
│
├── frontend/
│   ├── src/
│   │   ├── App.jsx            # Split-panel UI — journal + chat
│   │   ├── App.css            # Component styles
│   │   ├── index.css          # Global styles
│   │   ├── main.jsx           # React entry point
│   │   └── assets/            # Static assets (logos, icons)
│   ├── index.html             # Vite entry HTML
│   ├── package.json           # npm dependencies
│   ├── vite.config.js         # Vite build configuration
│   └── eslint.config.js       # ESLint configuration
│
└── PROJECT_SUMMARY.md         # This file
```

---

## LangGraph Agent Flow

```
START → retriever → generator → END
```

- **State**: `AgentState(TypedDict)` with `messages` (accumulated via `add_messages` reducer), `context` (retrieved entries), and `user_id`
- **Checkpointing**: PostgresSaver persists conversation state to PostgreSQL for multi-turn conversations

---

## Frontend UI

Split-panel single-page application:

- **Left Panel**: Textarea for writing journal entries + "Save Journal Entry" button
- **Right Panel**: Chat interface with message history + input form for querying the AI agent

---

## Known Gaps / Next Steps

1. **`DATABASE_URL`** — Missing from `.env`. Needed by `PostgresSaver` in `agent.py` for LangGraph checkpointing.
2. **Supabase Migration** — `backend/app/sql/migration.sql` is written but not yet applied to the Supabase project.
3. **Authentication** — `USER_ID` and `THREAD_ID` are hardcoded. No login/auth system implemented yet.
4. **`TAVILY_API_KEY`** — Present in `.env` but not used in the codebase (leftover or future use).

---

## Running the App

```bash
# Backend
cd backend
uvicorn app.main:app --reload --port 8000

# Frontend (separate terminal)
cd frontend
npm run dev
```
