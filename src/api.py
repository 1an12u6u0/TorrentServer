from fastapi import APIRouter,FastAPI,File,HTTPException,UploadFile,Form,WebSocket,WebSocketDisconnect,Request
from contextlib import asynccontextmanager
from fastapi.staticfiles import StaticFiles
from TorrentEngine import TorrentManager,TorrentDetails
from auth import auth,valid_session
from fastapi.responses import RedirectResponse,JSONResponse
from monitoring import get_disk_stats,get_system_stats
from pathlib import Path
from typing import Literal
from pydantic import BaseModel
import os
from dotenv import load_dotenv
import tempfile
import time
import asyncio
import logging

log_dir=Path(__file__).resolve().parent.parent/"data"/"logs"
log_dir.mkdir(parents=True,exist_ok=True)

base_dir=Path(__file__).resolve().parent.parent
default_save_path=base_dir/"torrents"
max_torrent_bytes=1*1024*1024 #torrent file shouldnt be biiger than 1mb

sleep_times={
    "summary": 1,
    "monitoring": 5,
    "status": 1
}

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
    handlers=[
        logging.StreamHandler(),
        logging.FileHandler(
            log_dir/"server.log",
            encoding="utf-8"
        ),
    ],
)

logger=logging.getLogger("TorrentAPI")

load_dotenv()

save_paths={
    key.removeprefix("PATH_").lower(): Path(value)
    for key,value in os.environ.items()
    if key.startswith("PATH_") and value
}

public_paths={
    "/login.html",
    "/login.js",
    "/style.css",
    "/auth/login",
    "/favicon.ico"
}

for save_path in save_paths.values():
    save_path.mkdir(parents=True,exist_ok=True)

manager=TorrentManager(default_save_path=default_save_path)

async def auto_save(interval_sec: int=120):
    while True:
        await asyncio.sleep(interval_sec)
        try: 
            await asyncio.to_thread(manager.save_state)
        except Exception as e:
            logger.exception(f"Auto-save failed: {e}")

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("TorrentServer API starting up")
    save=asyncio.create_task(auto_save(120))
    yield
    logger.info("TorrentServer API shutting down")
    save.cancel()
    try:
        await save
    except asyncio.CancelledError:
        pass
    manager.shutdown()

app=FastAPI(lifespan=lifespan)
api=APIRouter(prefix="/api")

class TorrentPatch(BaseModel):
    action: Literal["pause","resume"]

@api.get("/paths")
def get_save_paths():
    return list(save_paths.keys())

# @api.get("/torrents",response_model=list[TorrentSummary])
# def list_torrents():
#     return manager.get_all_summaries()

@api.websocket("/torrents")
async def update_statuses(websocket: WebSocket):
    if not valid_session(websocket.cookies.get("session")):
        await websocket.close(code=1008)
        return

    await websocket.accept()
    logger.info("WebSocket torrents status connected")

    try:
        while True:
            if not valid_session(websocket.cookies.get("session")):
                await websocket.close(code=1008)
                return
            
            summaries=[s.model_dump() for s in manager.get_all_summaries()]
            await websocket.send_json(summaries)
            await asyncio.sleep(sleep_times["summary"])
    except WebSocketDisconnect:
        pass

@api.get("/torrents/{info_hash}",response_model=TorrentDetails)
def get_torrent(info_hash: str):
    details=manager.get_torrent_details(info_hash)
    if not details:
        raise HTTPException(404,"Torrent not found")
    return details

@api.post("/torrents",status_code=201)
def add_torrent(
    file: UploadFile=File(...),
    save_path: str=Form(...)
):
    if save_path not in save_paths:
        raise HTTPException(400,"Invalid save folder")
    
    data=file.file.read(max_torrent_bytes+1)

    if len(data)>max_torrent_bytes:
        raise HTTPException(413,"Torrent file too big")

    try:
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"upload.torrent"
            path.write_bytes(data)

            info_hash=manager.add_torrent(path,save_paths[save_path])

        return {"hash": info_hash}
    except ValueError as e:
        raise HTTPException(400,str(e))

    except Exception:
        logger.exception("Failed to add torrent")
        raise HTTPException(400,"Couldnt add torrent")

@api.patch("/torrents/{info_hash}")
def update_torrent(info_hash: str,body: TorrentPatch):
    if body.action=="pause":
        ok=manager.pause(info_hash)
        status="paused"
    elif body.action=="resume":
        ok=manager.resume(info_hash)
        status="resumed"
    else:
        raise HTTPException(400,"Provide an action")

    if not ok:
        raise HTTPException(404,"Torrent not found")
    return{"status":status}

@api.delete("/torrents/{info_hash}")
def delete_torrent(info_hash: str,delete_files: bool=False):
    if not manager.remove_torrent(info_hash,delete_files=delete_files):
        raise HTTPException(404,"Torrent not found")
    return {"status":"deleted","delete_files":delete_files}

@api.post("/torrents/{info_hash}/recheck")
def recheck_torrent(info_hash: str):
    if not manager.recheck(info_hash):
        raise HTTPException(404,"Torrent not found")
    return{"status":"rechecking"}

@api.post("/torrents/{info_hash}/reannounce")
def reannounce_torrent(info_hash: str):
    if not manager.reannounce(info_hash):
        raise HTTPException(404,"Torrent not found")
    return{"status":"reannounced"}


@app.middleware("http")
async def restrict_access(request: Request,next):
    path=request.url.path

    if path not in public_paths:
        if not valid_session(request.cookies.get("session")):
            if path.startswith("/api/"):
                return JSONResponse(
                    {"detail":"Login requierd"},
                    status_code=401
                )

            return RedirectResponse("/login.html",status_code=303)

    return await next(request)

@app.middleware("http")
async def log_requests(request: Request,next):
    start=time.perf_counter()
    client=request.client.host if request.client else "unknown"

    try:
        response=await next(request)
    except Exception:
        logger.exception(
            "%s | %s %s | 500",
            client, request.method, request.url.path
        )
        raise

    duration=(time.perf_counter()-start)*1000

    logger.info(
        "%s | %s %s | %s | %.1f ms",
        client,
        request.method,
        request.url.path,
        response.status_code,
        duration
    )

    return response

@api.get("/system")
def system_stats():
    return get_system_stats()

@api.get("/disks")
def disk_stats():
    return get_disk_stats(save_paths)

@api.websocket("/monitor")
async def monitor_updates(websocket: WebSocket):
    if not valid_session(websocket.cookies.get("session")):
        await websocket.close(code=1008)
        return

    await websocket.accept()
    logger.info("WebSocket monitor connected")

    try:
        while True:
            if not valid_session(websocket.cookies.get("session")):
                await websocket.close(code=1008)
                return
            
            system=await asyncio.to_thread(get_system_stats)
            disks=await asyncio.to_thread(get_disk_stats,save_paths)

            await websocket.send_json({
                "system": system,
                "disks": disks
            })
            
            await asyncio.sleep(sleep_times["monitoring"])
    except WebSocketDisconnect:
        pass

@api.websocket("/torrents/{info_hash}/ws")
async def get_torrent_ws(websocket: WebSocket,info_hash: str):
    if not valid_session(websocket.cookies.get("session")):
        await websocket.close(code=1008)
        return

    await websocket.accept()
    logger.info("WebSocket torreent status connected")

    try:
        while True:
            if not valid_session(websocket.cookies.get("session")):
                await websocket.close(code=1008)
                return
            
            torrent=manager.get_torrent_details(info_hash)

            if torrent is None:
                await websocket.close(code=1008)
                return

            await websocket.send_json(torrent.model_dump(mode="json"));
            await asyncio.sleep(sleep_times["status"])
    except WebSocketDisconnect:
        pass


app.include_router(api)
app.include_router(auth)
app.mount("/",StaticFiles(directory=base_dir/"web",html=True),name="web")
