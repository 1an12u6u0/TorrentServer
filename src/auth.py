import os
import secrets
import time
from fastapi import APIRouter,HTTPException,Request,Response
from pydantic import BaseModel
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent/".env")

auth=APIRouter(prefix="/auth")

Password=os.environ["server_password"]
session_sec=12*60*60

sessions: dict[str,float]={}

class LoginRequest(BaseModel):
    password: str


def valid_session(token: str|None):
    return bool(token and sessions.get(token,0)>time.time())

@auth.post("/login")
def login(body: LoginRequest,response: Response):
    if not secrets.compare_digest(body.password.encode(),Password.encode()):
        raise HTTPException(401,"Incorrect password")

    token=secrets.token_urlsafe(32)
    sessions[token]=time.time()+session_sec

    response.set_cookie(
        key="session",
        value=token,
        max_age=session_sec,
        httponly=True,
        samesite="strict",
        secure=os.getenv("cookie_secure")=="1"
    )

    return{"status":"logged in"}

@auth.post("/logout")
def logout(request: Request,response: Response):
    token=request.cookies.get("session")
    sessions.pop(token,None)
    response.delete_cookie("session")

    return{"status":"logged out"}