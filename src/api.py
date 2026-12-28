from fastapi import APIRouter,FastAPI,File,HTTPException,UploadFile,Form,WebSocket,WebSocketDisconnect
from contextlib import asynccontextmanager
from fastapi.staticfiles import StaticFiles
from TorrentEngine import TorrentManager,TorrentSummary,TorrentDetails
from pathlib import Path
from typing import Literal
from pydantic import BaseModel
import tempfile
import shutil
import asyncio
import logging

log_dir=Path(__file__).resolve().parent.parent/"data"/"logs"
log_dir.mkdir(parents=True,exist_ok=True)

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

base_dir=Path(__file__).resolve().parent.parent
default_save_path=base_dir/"torrents"

save_paths={
    "torrents": base_dir/"torrents",
    "media": base_dir/"media",
    "movies": base_dir/"movies",
    "shows": base_dir/"shows"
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
    await websocket.accept()
    try:
        while True:
            summaries=[s.model_dump() for s in manager.get_all_summaries()]
            await websocket.send_json(summaries)
            await asyncio.sleep(1)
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
    save_path: Literal["torrents","media","movies","shows"]=Form("torrents")
):
    with tempfile.NamedTemporaryFile(delete=False,suffix=".torrent") as tmp:
        shutil.copyfileobj(file.file,tmp)
        tmp_path=Path(tmp.name)

    try:
        info_hash=manager.add_torrent(tmp_path,save_path=save_paths[save_path])
        return {"hash":info_hash}
    except Exception as e:
        logger.exception(f"Failed to add uploaded torrent '{file.filename}': {e}")
        raise HTTPException(400, "Invalid torrent file")
    finally:
        tmp_path.unlink(missing_ok=True)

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

app.include_router(api)
app.mount("/",StaticFiles(directory=base_dir/"web",html=True),name="web")
