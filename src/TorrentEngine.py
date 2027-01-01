import libtorrent as lt
import time
from pathlib import Path
from pydantic import BaseModel
import threading
import logging
import shutil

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

logger=logging.getLogger("TorrentEngine")

class TorrentSummary(BaseModel):
    hash: str
    name: str
    state: str
    progress: float
    download_speed: float
    upload_speed: float
    total_size: int
    paused: bool
    finished: bool
    eta: int

class TorrentFile(BaseModel):
    path: str
    size: int
    progress: float

class TorrentTracker(BaseModel):
    url: str
    status: str
    message: str=""

class TorrentDetails(TorrentSummary):
    downloaded: int
    uploaded: int

    peers: int
    seeds: int

    save_path: str

    files: list[TorrentFile]
    trackers: list[TorrentTracker]

class TorrentManager:
    def __init__(self,listen_interfaces: str="0.0.0.0:5555",default_save_path: str="."):
        self.default_save_path=self.check_dir(default_save_path)
        self.save_lock=threading.Lock()
        self.add_lock=threading.lock()

        default_data_dir=Path(__file__).resolve().parent.parent/"data"/"saves"
        self.state_dir=Path(self.check_dir(default_data_dir))
        self.states_dir=Path(self.check_dir(self.state_dir/"states"))
        self.session_file=self.states_dir/"session.state"
        self.session=lt.session({"listen_interfaces": listen_interfaces})
        
        if self.session_file.exists():
            try:
                state=lt.bdecode(self.session_file.read_bytes())
                if state:
                    self.session.load_state(state)
                    logger.info(f"Loaded session state from {self.session_file}")
            except Exception as e:
                logger.exception(f"Failed to load session state: {e}")


        self.session.set_alert_mask(
            lt.alert.category_t.status_notification
            | lt.alert.category_t.storage_notification
            | lt.alert.category_t.error_notification
        )

        self.torrents: dict[str,lt.torrent_handle]={}
        self.load_torrents()

    def load_torrents(self):
        loaded=0
        for resume_file in self.state_dir.glob("*.fastresume"):
            try:
                atp=lt.read_resume_data(resume_file.read_bytes())
                handle=self.session.add_torrent(atp)
                info_hash=str(handle.info_hashes().get_best())
                self.torrents[info_hash]=handle
                loaded+=1
            except Exception as e:
                logger.exception(f"Failed to load {resume_file.name}: {e}")
        logger.info(f"Loaded {loaded} torrent(s) from {self.state_dir}")

    def check_dir(self,path: str|Path):
        target=Path(path).expanduser().resolve()
        target.mkdir(parents=True,exist_ok=True)
        return str(target)

    def get_handle(self,info_hash: str):
        handle=self.torrents.get(info_hash)
        if handle and handle.is_valid():
            return handle
        return None

    def add_torrent(self,torrent_path: str|Path,save_path: str|Path=None):
        atp=lt.add_torrent_params()
        atp.ti=lt.torrent_info(str(torrent_path))

        if save_path:
            atp.save_path=self.check_dir(save_path)
        else:
            atp.save_path=self.check_dir(self.default_save_path)

        with self.add_lock:
            free_space=shutil.disk_usage(atp.save_path).free
            torrent_size=atp.ti.total_size()
            reserved_space=self.get_reserved_space(atp.save_path)

            available=free_space-reserved_space

            if torrent_size>available:
                raise ValueError("Not enough disk space")

            handle=self.session.add_torrent(atp)
            handle.unset_flags(lt.torrent_flags.auto_managed)
            handle.unset_flags(lt.torrent_flags.paused)
            handle.resume()

            info_hash=str(handle.info_hashes().get_best())
            self.torrents[info_hash]=handle
        
        logger.info(f"Added torrent '{atp.ti.name()}' ({info_hash}) -> {atp.save_path}")
        return info_hash

    def remove_torrent(self,info_hash: str,delete_files: bool=False):
        handle=self.get_handle(info_hash)
        if not handle:
            logger.warning(f"Not removed unknown torrent {info_hash}")
            return False

        name=handle.name()
        options=lt.options_t.delete_files if delete_files else 0
        self.session.remove_torrent(handle,options)
        del self.torrents[info_hash]

        resume_file=self.state_dir/f"{info_hash}.fastresume"
        if resume_file.exists():
            resume_file.unlink()

        logger.info(f"Removed torrent '{name}' ({info_hash}), delete_files={delete_files}")
        
        return True

    def pause(self,info_hash: str):
        handle=self.get_handle(info_hash)
        if not handle:
            return False

        handle.unset_flags(lt.torrent_flags.auto_managed)
        handle.pause()
        logger.info(f"Paused torrent {info_hash}")
        return True

    def resume(self,info_hash: str):
        handle=self.get_handle(info_hash)
        if not handle:
            return False

        handle.resume()
        logger.info(f"Resumed torrent {info_hash}")
        return True

    def recheck(self,info_hash: str):
        handle=self.get_handle(info_hash)
        if not handle:
            return False

        handle.force_recheck()
        logger.info(f"Rechecking torrent {info_hash}")
        return True

    def reannounce(self, info_hash: str):
        handle=self.get_handle(info_hash)
        if not handle:
            return False

        handle.force_reannounce(0,-1,lt.reannounce_flags_t.ignore_min_interval)
        logger.info(f"Reannouncing torrent {info_hash}")
        return True

    def get_torrent_summary(self,info_hash: str)->TorrentSummary|None:
        handle=self.get_handle(info_hash)
        if not handle:
            return None

        status=handle.status()

        remaining_bytes=status.total_wanted-status.total_wanted_done
        eta=int(remaining_bytes/status.download_rate) if status.download_rate>0 else -1


        return TorrentSummary(
            hash=info_hash,
            name=status.name,
            state=str(status.state),
            progress=round(status.progress*100,2),
            download_speed=round(status.download_rate/1000,1),
            upload_speed=round(status.upload_rate/1000,1),
            total_size=status.total_wanted,
            paused=bool(status.flags&lt.torrent_flags.paused),
            finished=status.is_seeding,
            eta=eta,
        )

    def get_all_summaries(self)->list[TorrentSummary]:
        summaries=[]

        for info_hash in list(self.torrents.keys()):
            summary=self.get_torrent_summary(info_hash)
            if summary:
                summaries.append(summary)
        return summaries

    def get_torrent_details(self,info_hash: str)->TorrentDetails|None:
        handle=self.get_handle(info_hash)
        summary=self.get_torrent_summary(info_hash)
        if not handle or not summary:
            return None

        status=handle.status()

        files=[]
        ti=handle.torrent_file()
        if ti:
            file_storage=ti.layout()
            file_progress=handle.file_progress()
            for i in range(file_storage.num_files()):
                size=file_storage.file_size(i)
                prog=round((file_progress[i]/size)*100,2) if size>0 else 100.0
                files.append(
                    TorrentFile(
                        path=file_storage.file_path(i),
                        size=size,
                        progress=prog,
                    )
                )

        trackers = []
        for t in handle.trackers():
            if isinstance(t, dict):
                url=t.get("url", "")
                verified=t.get("verified", False)
                message=t.get("message", "")
            else:
                url=t.url
                verified=t.verified
                message=getattr(t, "message", "")
            trackers.append(
                TorrentTracker(
                    url=url,
                    status="Working" if verified else "Active",
                    message=message,
                )
            )

        return TorrentDetails(
            **summary.model_dump(),
            downloaded=status.total_done,
            uploaded=status.total_upload,
            peers=status.num_peers,
            seeds=status.num_seeds,
            save_path=status.save_path,
            files=files,
            trackers=trackers,
        )

    def save_state(self):
        with self.save_lock:
            session_bytes=lt.bencode(self.session.save_state())
            self.session_file.write_bytes(session_bytes)

            are_valid=0
            for handle in list(self.torrents.values()):
                if handle.is_valid() and handle.need_save_resume_data():
                    handle.save_resume_data(lt.save_resume_flags_t.save_info_dict)
                    are_valid+=1

            save_count=0
            timeout=time.monotonic()+10

            while are_valid>0 and time.monotonic()<timeout:
                alerts=self.session.pop_alerts()
                if not alerts:
                    time.sleep(0.05)
                    continue

                for alert in alerts:
                    if isinstance(alert,lt.save_resume_data_alert):
                        info_hash=str(alert.handle.info_hashes().get_best())
                        resume_bytes=lt.write_resume_data_buf(alert.params)
                        (self.state_dir/f"{info_hash}.fastresume").write_bytes(resume_bytes)
                        are_valid-=1
                        save_count+=1
                    elif isinstance(alert,lt.save_resume_data_failed_alert):
                        logger.warning(f"Failed to save resume data: {alert.message()}")
                        are_valid-=1

            if are_valid>0:
                logger.warning(f"State save timed out with {are_valid} pending save(s)")

            logger.info(f"State saved {save_count} torrent(s) updated")

    def get_reserved_space(self,save_path: str):
        device=Path(save_path).stat().st_dev
        reserved=0

        for handle in list(self.torrents.values()):
            if not handle.is_valid():
                continue

            status=handle.status()

            try:
                if Path(status.save_path).stat().st_dev!=device:
                    continue
            except OSError:
                continue

            reserved+=max(0,status.total_wanted-status.total_wanted_done)

        return reserved

    def shutdown(self):
        logger.info("Shutting down TorrentManager...")
        self.session.pause()
        self.save_state()
        self.torrents.clear()
        logger.info("TorrentManager shutdown complete")

#only for testing
if __name__=="__main__":
    base_dir=Path(__file__).resolve().parent
    torrent_path=str(base_dir.parent/"test_torrents"/"ubuntu-26.04.1-desktop-amd64.iso.torrent")

    print(torrent_path)

    manager=TorrentManager(default_save_path=base_dir/"downloads")
    t_hash=manager.add_torrent(torrent_path)

    print("Added",t_hash)

    for _ in range(5):
        summary=manager.get_torrent_summary(t_hash)
        if summary:
            print(
                f"\r{summary.name} | {summary.progress}% | "
                f"Down: {summary.download_speed} kB/s | Up: {summary.upload_speed} kB/s | "
                f"ETA: {summary.eta}s",
                end="",
                flush=True,
            )
        time.sleep(1)

    print("\n\nDetailed data:")
    details=manager.get_torrent_details(t_hash)
    if details:
        print(details.model_dump_json(indent=2))

    manager.remove_torrent(t_hash,delete_files=False)

