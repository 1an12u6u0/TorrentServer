import libtorrent as lt
import time
from pathlib import Path
from typing import Dict,Optional
from pydantic import BaseModel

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
        self.session=lt.session({"listen_interfaces": listen_interfaces})
        self.default_save_path=self.check_dir(default_save_path)
        self.torrents: dict[str,lt.torrent_handle]={}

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

        handle=self.session.add_torrent(atp)
        handle.unset_flags(lt.torrent_flags.auto_managed)
        handle.unset_flags(lt.torrent_flags.paused)
        handle.resume()

        info_hash=str(handle.info_hashes().get_best())
        self.torrents[info_hash]=handle
        return info_hash

    def remove_torrent(self,info_hash: str,delete_files: bool=False):
        handle=self.get_handle(info_hash)
        if not handle:
            return False

        options=lt.options_t.delete_files if delete_files else 0
        self.session.remove_torrent(handle,options)
        del self.torrents[info_hash]
        return True

    def pause(self,info_hash: str):
        handle=self.get_handle(info_hash)
        if not handle:
            return False

        handle.unset_flags(lt.torrent_flags.auto_managed)
        handle.pause()
        return True

    def resume(self,info_hash: str):
        handle=self.get_handle(info_hash)
        if not handle:
            return False

        handle.resume()
        return True

    def recheck(self,info_hash: str):
        handle=self.get_handle(info_hash)
        if not handle:
            return False

        handle.force_recheck()
        return True

    def reannounce(self, info_hash: str):
        handle=self.get_handle(info_hash)
        if not handle:
            return False

        handle.force_reannounce(0,-1,lt.reannounce_flags_t.ignore_min_interval)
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

