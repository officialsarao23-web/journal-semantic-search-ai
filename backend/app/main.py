import os
from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.agent import get_compiled_agent, get_voyage_client
from app.database import supabase_client
from app.auth import router as auth_router, get_current_user

app = FastAPI(title="Journal AI Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)

class JournalEntryPayload(BaseModel):
    content: str

class ChatPayload(BaseModel):
    message: str
    thread_id: str


@app.post("/api/journal/entry")
async def save_journal_entry(payload: JournalEntryPayload, user=Depends(get_current_user)):
    if not payload.content.strip():
        raise HTTPException(status_code=400, detail="Journal content cannot be empty.")
    try:
        vo_res = get_voyage_client().embed(
            texts=[payload.content],
            model="voyage-3",
            input_type="document"
        )
        entry_vector = vo_res.embeddings[0]

        db_res = supabase_client.table("journal_entries").insert({
            "user_id": user.id,
            "content": payload.content,
            "embedding": entry_vector
        }).execute()

        entry_data = db_res.data[0] if db_res.data else None
        return {"status": "success", "entry": entry_data}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Database insertion crash: {str(e)}")

@app.post("/api/chat")
async def chat_with_journal_agent(payload: ChatPayload, user=Depends(get_current_user)):
    try:
        agent = get_compiled_agent()
        config = {"configurable": {"thread_id": payload.thread_id}}
        inputs = {
            "messages": [{"role": "user", "content": payload.message}],
            "user_id": user.id,
            "context": []
        }
        output = await agent.ainvoke(inputs, config=config)
        final_reply = output["messages"][-1].content
        return {"reply": final_reply}
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Agent runtime failure: {str(e)}")

@app.get("/api/journal/entries")
async def get_journal_entries(user=Depends(get_current_user)):
    try:
        res = supabase_client.table("journal_entries").select("id, content, created_at").eq("user_id", user.id).order("created_at", desc=True).execute()
        return res.data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# Root health-check endpoint
@app.get("/")
def read_root():
    return {"status": "online", "engine": "FastAPI + LangGraph + Voyage + Groq"}