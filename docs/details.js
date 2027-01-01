import "./demo-backend.js";
const params=new URLSearchParams(window.location.search)
const hash=params.get('hash')

const details_endpoint=`/api/torrents/${encodeURIComponent(hash)}`;
let is_paused=false;
let details_ws=null;
let deleting=false;

if(!hash){
    window.location.href='index.html';
}

function format_bytes(bytes){
  if(!bytes||bytes<=0) return '0 B';
  const units=['B','KB','MB','GB'];
  const i=Math.floor(Math.log(bytes)/Math.log(1024));
  return `${(bytes/Math.pow(1024,i)).toFixed(i==0?0:1)} ${units[i]}`;
}

function format_speed(kb_per_sec){
  if(!kb_per_sec||kb_per_sec<=0) return '0 kB/s';
  if (kb_per_sec>=1000){
    return `${(kb_per_sec/1000).toFixed(2)} MB/s`;
  }
  return `${kb_per_sec.toFixed(1)} kB/s`;
}

function format_eta(seconds){
  if(seconds==null||seconds<0) return 'ETA: --';
  if(seconds===0) return'ETA: done';
  const hours=Math.floor(seconds/3600);
  const minutes=Math.floor((seconds%3600)/60);
  const sec=Math.floor(seconds%60);

  if(hours>0) return `ETA: ${hours}h ${minutes}m`;
  if(minutes>0) return `ETA: ${minutes}m ${sec}s`;
  return `ETA: ${sec}s`;
}

function render_details(torrent){
    is_paused=torrent.paused;

    document.getElementById("detail-name").textContent=torrent.name;

    let pause_btn=document.querySelector('[data-action="toggle-pause"]');
    if(torrent.paused) pause_btn.textContent="Resume";
    else pause_btn.textContent="Pause";

    document.getElementById("detail-progress-bar").value=torrent.progress;
    document.getElementById("detail-progress-text").textContent=torrent.progress.toFixed(1)+"%";

    document.getElementById("details-hash").textContent=torrent.hash;
    document.getElementById("details-state").textContent=torrent.state;
    document.getElementById("details-save-path").textContent=torrent.save_path;
    document.getElementById("details-total-size").textContent=format_bytes(torrent.total_size);
    document.getElementById("details-downloaded").textContent=format_bytes(torrent.downloaded)
    document.getElementById("details-uploaded").textContent=format_bytes(torrent.uploaded)
    document.getElementById("details-download-speed").textContent=format_speed(torrent.download_speed)
    document.getElementById("details-upload-speed").textContent=format_speed(torrent.upload_speed)
    document.getElementById("details-peers-seeds").textContent=torrent.peers+" / "+torrent.seeds;

    if(torrent.finished) document.getElementById("details-eta").textContent="Finished";
    else document.getElementById("details-eta").textContent=format_eta(torrent.eta);

    const files_table=document.getElementById("details-files");
    files_table.innerHTML="";

    for(const file of torrent.files){
        const row=document.createElement("tr");

        const path_cell=document.createElement("td");
        path_cell.textContent=file.path;

        const size_cell=document.createElement("td");
        size_cell.textContent=format_bytes(file.size);

        const p_cell=document.createElement("td");
        p_cell.textContent=file.progress.toFixed(1)+"%";

        row.append(path_cell,size_cell,p_cell);
        files_table.appendChild(row);
    }

    const trackers_table=document.getElementById("details-trackers");
    trackers_table.innerHTML="";

    for(const tracker of torrent.trackers){
        const row=document.createElement("tr");

        const url_cell=document.createElement("td");
        url_cell.textContent=tracker.url;

        const status_cell=document.createElement("td");
        status_cell.textContent=tracker.status;

        const message_cell=document.createElement("td");
        message_cell.textContent=tracker.message;

        row.append(url_cell,status_cell,message_cell);
        trackers_table.appendChild(row);
    }
}

document.querySelector(".torrent-actions").addEventListener("click",async(event)=>{
    const button=event.target.closest("button[data-action]");
    if(!button) return;

    const action=button.dataset.action;

    switch(action){
        case 'toggle-pause':
            await fetch(details_endpoint, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: is_paused ? 'resume' : 'pause' })
            });
            break;
        case 'recheck':
            await fetch(`${details_endpoint}/recheck`, { method: 'POST' });
            break;
        case 'reannounce':
            await fetch(`${details_endpoint}/reannounce`, { method: 'POST' });
            break;
        case 'delete':{
            if(!confirm("Delete this torrent?")) return;
            const delete_files=confirm("Also delete downloaded files?");
            deleting=true;
            try{
                const res=await fetch(
                    `${details_endpoint}?delete_files=${delete_files}`,
                    {method:"DELETE"}
                );

                if(!res.ok) throw new Error("Delete failed");

                details_ws?.close();
                window.location.href="index.html";
                return;
            }
            catch(err){
                deleting=false;
                if(!details_ws||details_ws.readyState===WebSocket.CLOSED){
                    connect_details_ws();
                }
                document.getElementById("detail-name").textContent=
                    "Could not delete torrent";
                console.error(err);
            }
            break;
        }
    }
})

function connect_details_ws(){
    if(!hash||deleting) return;

    const ws_protocol=window.location.protocol === 'https:'? 'wss:':'ws:';
    const ws_url=`${ws_protocol}//${window.location.host}${details_endpoint}/ws`;
    details_ws=new WebSocket(ws_url);

    details_ws.onmessage=(event)=>{
        const torrent=JSON.parse(event.data);
        render_details(torrent);
    };

    details_ws.onclose=(event)=>{
        if(deleting) return;

        if(event.code===1008){
            document.getElementById("detail-name").textContent="Session expired or torrent not found";
            return;
        }

        setTimeout(connect_details_ws,1000);
    };
}

if(hash) connect_details_ws();