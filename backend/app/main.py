import os
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.agent import get_compiled_agent, get_voyage_client
from app.database import supabase_client

app = FastAPI(title="Journal AI Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)   

#pydantic data model
class JournalEntryPayload(BaseModel):
    user_id: str
    content: str

class ChatPayload(BaseModel):
    message: str
    user_id:str
    thread_id:str


#api endpoints
@app.post("/api/journal/entry")
async def save_journal_entry(payload: JournalEntryPayload):
  """"
  saves a raw journal entry to supabase while generating its voyage ai embedding vector in parallel for downstream rag"""
  if not payload.content.strip():
     raise HTTPException(status_code=400, detail="Journal content cannot be empty.")
  try:
     # 1. Generate standard document embedding using Voyage AI
        vo_res = get_voyage_client().embed(
            texts=[payload.content],
            model="voyage-3",
            input_type="document" # 'document' tag tells Voyage to optimize vectors for static storage matching
        )
        entry_vector = vo_res.embeddings[0]
        
        # 2. Package and save directly into your Supabase table
        db_res = supabase_client.table("journal_entries").insert({
            "user_id": payload.user_id,
            "content": payload.content,
            "embedding": entry_vector
        }).execute()
        
        return {"status": "success", "message": "Journal entry and structural vectors stored safely."}
  except Exception as e:
        raise HTTPException(status_code=500, detail=f"Database insertion crash: {str(e)}")  
@app.post("/api/chat")
async def chat_with_journal_agent(payload: ChatPayload):
    """
    Streams a dialogue turn into the stateful LangGraph processing pipeline,
    recovering context through Supabase and rendering responses via Groq.
    """
    try:
        # Initialize the stateful compiled agent
        agent = get_compiled_agent()

        # Configuration block linking the current conversation thread ID
        config = {"configurable": {"thread_id": payload.thread_id}}

        # Structure the entry frame inputs matching AgentState
        inputs = {
            "messages": [{"role": "user", "content": payload.message}],
            "user_id": payload.user_id,
            "context": []
        }

        # Invoke the graph execution flow asynchronously
        output = await agent.ainvoke(inputs, config=config)

        # Extract the last payload response emitted by the graph loop
        final_reply = output["messages"][-1].content

        return {"reply": final_reply}
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Agent runtime failure: {str(e)}")

@app.get("/api/journal/entries")
async def get_journal_entries():
    user_id = "test_user_123"
    try:
        res = supabase_client.table("journal_entries").select("id, content, created_at").eq("user_id", user_id).order("created_at", desc=True).execute()
        return res.data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# Root health-check endpoint
@app.get("/")
def read_root():
    return {"status": "online", "engine": "FastAPI + LangGraph + Voyage + Groq"}