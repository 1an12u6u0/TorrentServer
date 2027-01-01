import psutil
import time
import os
from pathlib import Path

def get_system_stats():
    ram=psutil.virtual_memory()
    network=psutil.net_io_counters()
    process=psutil.Process()

    return{
        "cpu_percent": psutil.cpu_percent(interval=0.1),
        "cpu_physical_cores": psutil.cpu_count(logical=False),
        "cpu_logical_cores": psutil.cpu_count(),
        "ram_percent": ram.percent,
        "ram_total": ram.total,
        "ram_used": ram.used,
        "ram_available": ram.available,
        "network_sent": network.bytes_sent if network else None,
        "network_received": network.bytes_recv if network else None,
        "os_uptime": int(time.time()-psutil.boot_time()),
        "python_ram": process.memory_info().rss
    }

def get_disk_stats(save_paths):
    disks={}

    for name,path in save_paths.items():
        try:
            drive=str(path.stat().st_dev)

            if drive not in disks:
                usage=psutil.disk_usage(str(path))

                disks[drive]={
                    "label": get_storage_label(path),
                    "free": usage.free,
                    "used": usage.used,
                    "total": usage.total,
                    "percent": usage.percent,
                    "folders": []
                }

            disks[drive]["folders"].append(name)
        except OSError:
            continue
    return disks

def get_storage_label(path: Path):
    path=path.resolve()

    # windows
    if os.name=="nt":
        return path.anchor

    # linux
    parts=path.parts

    if len(parts)>=3 and parts[1]=="mnt":
        return str(Path(*parts[:3]))

    mounts = []

    for part in psutil.disk_partitions(all=True):
        mount = Path(part.mountpoint)

        if path.is_relative_to(mount):
            mounts.append(mount)

    if mounts:
        return str(max(mounts, key=lambda p: len(p.parts)))

    return path.anchor