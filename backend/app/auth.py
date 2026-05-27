from fastapi import APIRouter, HTTPException, Depends, Header
from pydantic import BaseModel
from app.database import supabase_client

router = APIRouter(prefix="/api/auth")

class AuthRequest(BaseModel):
    email: str
    password: str

async def get_current_user(authorization: str = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = authorization.split(" ")[1]
    res = supabase_client.auth.get_user(token)
    if not res.user:
        raise HTTPException(status_code=401, detail="Invalid token")
    return res.user

@router.post("/signup")
async def signup(req: AuthRequest):
    res = supabase_client.auth.sign_up({"email": req.email, "password": req.password})
    if not res.user:
        raise HTTPException(status_code=400, detail="Signup failed")
    return {"user": {"id": res.user.id, "email": res.user.email}}

@router.post("/login")
async def login(req: AuthRequest):
    res = supabase_client.auth.sign_in_with_password({"email": req.email, "password": req.password})
    if not res.user or not res.session:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    return {
        "user": {"id": res.user.id, "email": res.user.email},
        "access_token": res.session.access_token
    }

@router.post("/logout")
async def logout(user=Depends(get_current_user)):
    supabase_client.auth.sign_out()
    return {"status": "success"}

@router.get("/me")
async def me(user=Depends(get_current_user)):
    return {"user": {"id": user.id, "email": user.email}}
