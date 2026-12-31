import psutil
import time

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
        drive=str(path.stat().st_dev)

        if drive not in disks:
            try:
                usage=psutil.disk_usage(str(path))
            except OSError:
                continue

            disks[drive]={
                "free": usage.free,
                "used": usage.used,
                "total": usage.total,
                "percent": usage.percent,
                "folders": []
            }

        disks[drive]["folders"].append(name)

    return disks