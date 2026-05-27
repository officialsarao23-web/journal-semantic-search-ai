import os
from typing import Annotated, TypedDict, List, Optional
from dotenv import load_dotenv
from langgraph.graph import StateGraph, START, END, add_messages
from langgraph.checkpoint.memory import MemorySaver
from groq import AsyncGroq
import voyageai
load_dotenv()

_groq_client: Optional[AsyncGroq] = None
_voyage_client: Optional[voyageai.Client] = None

def get_groq_client() -> AsyncGroq:
    global _groq_client
    if _groq_client is None:
        _groq_client = AsyncGroq(api_key=os.getenv("GROQ_API_KEY"))
    return _groq_client

def get_voyage_client() -> voyageai.Client:
    global _voyage_client
    if _voyage_client is None:
        _voyage_client = voyageai.Client(api_key=os.getenv("VOYAGE_API_KEY"))
    return _voyage_client



class AgentState(TypedDict):
    messages: Annotated[List, add_messages]
    context: List[str]
    user_id: str
from app.database import supabase_client
async def retrieve_journal_context(state: AgentState):
    user_query = state["messages"][-1].content
    try:
        vo_res = get_voyage_client().embed(
            texts=[user_query], 
            model="voyage-3",
            input_type="query"

        )
        query_embedding = vo_res.embeddings[0]
        db_res = supabase_client.rpc(
            'hybrid_search_journal',
            {
                "query_text": user_query,
                "query_embedding": query_embedding,
                "match_count": 3
            }
        ).execute()
        def fmt_date(iso_str):
            from datetime import datetime
            try:
                d = datetime.fromisoformat(iso_str.replace('Z', '+00:00'))
                return d.strftime('%A, %d %B %Y')
            except:
                return iso_str
        past_entries = [f"[{fmt_date(entry['created_at'])}]: {entry['content']}" for entry in db_res.data]
        return {"context": past_entries}
    except Exception as e:
        print(f"Error during Voyage AI retrieval: {str(e)}")
        return {"context": []}  
    # Node B : Groq core response loop
async def generate_response(state: AgentState):
    if state["context"]:
        context_str = "\n\n".join(state['context'])
    else:
        context_str = "No past journal entries found matching this topic."
    system_instruction = (
        "You are an empathetic, highly analytical personal journaling companion. \n"
        "Your goal is to help the users understand their thoughts and look back at memories,"
        "and track emotional patterns over time.\n\n"
        "Use the following highly relevant past journal entries to frame your response. "
        "Do not make up facts; rely strictly on what they wrote, or respond based on the "
        "chat conversation history if no entries apply.\n\n"
        f"[RELEVANT HISTORICAL JOURNAL ENTRIES]:\n{context_str}"
    )
    api_messages = [{"role":"system", "content": system_instruction}]
    for msg in state["messages"]:
        role = "user" if msg.type == "human" else "assistant"
        api_messages.append({"role":role, "content": msg.content})
    
    try:
        #blazing fast inference processing with Groq's API
        response = await get_groq_client().chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages = api_messages,
            max_tokens=1024,
            temperature=0.7
        )
        ai_message = {
            "role":"assistant",
            "content":response.choices[0].message.content
        }
        return {"messages":[ai_message]}
    except Exception as e:
        error_msg = {"role": "assistant", "content": f"Groq execution failed: {str(e)}"}
        return {"messages": [error_msg]}
# constructing workflow architecture with LangGraph
workflow = StateGraph(AgentState)
workflow.add_node("retriever", retrieve_journal_context)
workflow.add_node("generator",generate_response)

#edges
workflow.add_edge(START, "retriever")
workflow.add_edge("retriever", "generator")
workflow.add_edge("generator", END)

def get_compiled_agent():
    checkpointer = MemorySaver()
    return workflow.compile(checkpointer=checkpointer)
