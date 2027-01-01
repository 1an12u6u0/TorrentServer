import "./demo-backend.js";
const config={
  get_status_interval: 1000,//ms
  save_folders: ['torrents','media','movies','shows'],//should be the same names as in api.py
  endpoints: {
    logout: '/auth/logout',
    server_status: '/api/system',
    monitor: '/api/monitor',
    disks: '/api/disks',
    paths: '/api/paths',
    list: '/api/torrents',
    upload: '/api/torrents',
    details: (hash) => `/api/torrents/${hash}`,
    update: (hash) => `/api/torrents/${hash}`,
    recheck: (hash) => `/api/torrents/${hash}/recheck`,
    reannounce: (hash) => `/api/torrents/${hash}/reannounce`,
    delete: (hash) => `/api/torrents/${hash}`,
  }
}

const elements={
  upload_form: document.getElementById('upload_form'),
  file_input: document.querySelector('#upload_form input[type="file"]'),
  save_path_select: document.getElementById('save_path'),
  stat_count: document.getElementById('stat-count'),
  stat_download: document.getElementById('stat-download'),
  stat_upload: document.getElementById('stat-upload'),
  torrent_list: document.getElementById('torrent-list'),
  row_template: document.getElementById('torrent-row-template')
};

//smart changing between B,KB,MB,GB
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

function format_state_label(torrent){
  if(torrent.paused) return 'Paused';

  const clean=torrent.state.replace(/^states\./i, '').replace(/_/g, ' ');
  return clean.charAt(0).toUpperCase()+clean.slice(1);
}

// async function fetch_torrents(){
//   const res=await fetch(config.endpoints.list);
//   if(!res.ok) throw new Error(`GET ${config.endpoints.list} failed (${res.status})`);
//   return await res.json();
// }

// async function refresh_ui() {
//   try{
//     const torrents=await fetch_torrents();
//     update_stats_bar(torrents);
//     render_torrent_list(torrents);
//   } catch(err){
//     console.error('Error syncing with FastAPI:', err);
//   }
// }

async function upload_torrent(file,save_path){
  const form_data=new FormData();
  form_data.append('file',file);
  form_data.append('save_path',save_path);

  const res=await fetch(config.endpoints.upload,{
    method: 'POST',
    body: form_data
  });

  if(!res.ok){
    let detail=`Upload failed (${res.status})`;
    try{
      const err_json=await res.json();
      if(err_json.detail) detail=JSON.stringify(err_json.detail);
    }catch(_){}
    throw new Error(detail);
  }

  const result=await res.json();
  // await refresh_ui();
  return result;
}

async function send_torrent_action(hash,action,is_paused){
  let res;

  switch(action){
    case 'toggle-pause':
      res=await fetch(config.endpoints.update(hash), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: is_paused ? 'resume' : 'pause' })
      });
      break;
    case 'recheck':
      res=await fetch(config.endpoints.recheck(hash), { method: 'POST' });
      break;
    case 'reannounce':
      res=await fetch(config.endpoints.reannounce(hash), { method: 'POST' });
      break;
    case 'delete':
      if(!confirm("Delete this torrent?")) return;
      const delete_files=confirm("Also delete downloaded files?");

      res=await fetch(`${config.endpoints.delete(hash)}?delete_files=${delete_files}`, {
         method:'DELETE' 
      });
      break;
    case 'details':{
      const res=await fetch(config.endpoints.details(hash));
      if(res.ok){
        window.location.href=`details.html?hash=${encodeURIComponent(hash)}`;
        return;
      }
      return;
    }
    default:
        return;
  }

    if(!res.ok) throw new Error(`Action "${action}" failed (${res.status})`);
    // await refresh_ui();
}

async function put_save_folders(){
  try{
    const res=await fetch(config.endpoints.paths);
    const folders = res.ok ? await res.json() : config.save_folders;
    elements.save_path_select.innerHTML = '';
    folders.forEach((folder) => {
      const option = document.createElement('option');
      option.value = folder;
      option.textContent = folder;
      elements.save_path_select.appendChild(option);
    });
  } catch (err) {
    console.error('Failed to load save paths:', err);
  }
}

function update_stats_bar(torrents){
  const active_count=torrents.filter((t)=>!t.paused&&!t.finished).length;
  const total_down=torrents.reduce((sum,t)=>sum+t.download_speed,0);
  const total_up=torrents.reduce((sum,t)=>sum+t.upload_speed,0);

  elements.stat_count.textContent=active_count;
  elements.stat_download.textContent=format_speed(total_down);
  elements.stat_upload.textContent=format_speed(total_up);
}

function render_torrent_list(torrents){
  elements.torrent_list.innerHTML='';

  if(!torrents||torrents.length===0){
    const empty=document.createElement('p');
    empty.className='empty-state';
    empty.textContent = 'No active torrents. Upload a .torrent';
    elements.torrent_list.appendChild(empty);
    return;
  }

  const fragment=document.createDocumentFragment();

  torrents.forEach((torrent)=>{
    const clone=elements.row_template.content.cloneNode(true);
    const article=clone.querySelector('.torrent-row')

    article.dataset.hash=torrent.hash;
    article.dataset.state=torrent.paused?'paused':torrent.state;
    article.dataset.finished=String(torrent.finished);

    const name_btn=clone.querySelector('.torrent-name');
    name_btn.textContent=torrent.name||'Loading metadata...';
    name_btn.title=torrent.name;

    const state_label=clone.querySelector('.state-label');
    state_label.textContent=format_state_label(torrent);

    const size_label=clone.querySelector('.size_label');
    size_label.textContent=format_bytes(torrent.total_size)

    const progress_elem=clone.querySelector('progress');
    const progress_text=clone.querySelector('.progress-text');
    progress_elem.value=torrent.progress;
    progress_text.textContent= `${Math.round(torrent.progress)}%`;

    const download_elem=clone.querySelector('.download-speed');
    const upload_elem=clone.querySelector('.upload-speed');
    const eta_elem=clone.querySelector('.eta-text');

    download_elem.textContent=`↓ ${format_speed(torrent.download_speed)}`;
    upload_elem.textContent=`↑ ${format_speed(torrent.upload_speed)}`;
    eta_elem.textContent=torrent.finished?'ETA: Done':format_eta(torrent.eta);

    const pause_btn = clone.querySelector('button[data-action="toggle-pause"]');
    pause_btn.textContent = torrent.paused ? 'Resume' : 'Pause';

    fragment.appendChild(clone);
  });

  elements.torrent_list.appendChild(fragment);
}

elements.upload_form.addEventListener("submit",async (e)=>{
  e.preventDefault();
  const files=elements.file_input.files;
  const save_path=elements.save_path_select.value;

  if(!files.length) return;

  const submit_btn=elements.upload_form.querySelector('button[type="submit"]');
  submit_btn.disabled=true;

  const upload_status=document.getElementById("upload-status");
  let done=0;
  const errors=[];

  for(let i=0;i<files.length;i++){
    const file=files[i];
    upload_status.textContent=`Adding ${i+1} of ${files.length}...`;

    try{
      await upload_torrent(file,elements.save_path_select.value);
      done++;
    }catch(err){
      errors.push(`${file.name}: ${err.message}`);
    }
  }

  upload_status.textContent=`Added ${done} torrents. Failed: ${errors.length}.`;

  if(errors.length){
      upload_status.textContent+="\n"+errors.join("\n");
  }

  elements.upload_form.reset();
  submit_btn.disabled=false;
});

elements.torrent_list.addEventListener("click",async (e)=>{
  const action_btn=e.target.closest('button[data-action]');
  if(!action_btn) return;

  const row=action_btn.closest('.torrent-row');
  if(!row) return;

  const is_paused=row.dataset.state==='paused';

  try{
    await send_torrent_action(row.dataset.hash,action_btn.dataset.action,is_paused);
  }catch(err){
    console.error(err);
    alert(err.message);
  }
});

const ws_protocol=window.location.protocol === 'https:'? 'wss:':'ws:';
const ws_url_torrent_status=`${ws_protocol}//${window.location.host}${config.endpoints.list}`;

function connect_torrents_ws(){
  const ws=new WebSocket(ws_url_torrent_status)

  ws.onmessage=(event)=>{
    const torrents=JSON.parse(event.data);
    update_stats_bar(torrents);
    render_torrent_list(torrents);
  }

  ws.onclose=()=>{
    setTimeout(connect_torrents_ws,1000);
  }
}

document.getElementById("logout-button").addEventListener("click", async ()=>{
  const error=document.getElementById("logout-error")
  error.textContent="";
  try{
    const res=await fetch(config.endpoints.logout,{
      method: "POST"
    });

    if(!res.ok){
      error.textContent="Logout failed"
      return;
    }

    window.location.href="login.html";
  }
  catch{
    error.textContent="Could not connect to server";
  }
})

// async function update_server_status(){
//   try{
//     const res=await fetch(config.endpoints.server_status);

//     if(!res.ok) return;

//     const stats=await res.json();

//     document.getElementById("cpu-percent").textContent=`${stats.cpu_percent.toFixed(1)}%`;
//     document.getElementById("cpu-progress").value=stats.cpu_percent;
//     document.getElementById("ram-percent").textContent=`${stats.ram_percent.toFixed(1)}%`;
//     document.getElementById("ram-progress").value=stats.ram_percent;
//   }
//   catch(err){
//     console.error("COuld not load server status",err);
//   }
// }

const ws_url_monitor=`${ws_protocol}//${window.location.host}${config.endpoints.monitor}`;

function connect_monitor_ws(){
  const ws=new WebSocket(ws_url_monitor);

  ws.onmessage=(event)=>{
    const data=JSON.parse(event.data);

        document.getElementById("cpu-percent").textContent=
            `${data.system.cpu_percent.toFixed(1)}%`;

        document.getElementById("cpu-progress").value=
            data.system.cpu_percent;

        document.getElementById("ram-percent").textContent=
            `${data.system.ram_percent.toFixed(1)}%`;

        document.getElementById("ram-progress").value=
            data.system.ram_percent;

        render_disks(data.disks);
  };

  ws.onclose=(event)=>{
        if(event.code===1008){
            window.location.href="login.html";
            return;
        }

        setTimeout(connect_monitor_ws,5000);
    };
}

async function render_disks(disks){
  const disk_list=document.getElementById("disk-list");
  disk_list.replaceChildren();
  
  for(const [drive,usage] of Object.entries(disks)){
    const card=document.createElement("article");
    card.className="status-card";

    const title=document.createElement("h3");
    title.textContent=usage.label??drive;

    const free=document.createElement("strong");
    free.textContent=`${(usage.free/1024**3).toFixed(1)} GiB free`;

    const progress=document.createElement("progress");
    progress.max=100;
    progress.value=usage.percent;

    const folders=document.createElement("small");
    folders.textContent=usage.folders.join(" ");

    card.append(title,free,progress,folders);
    disk_list.appendChild(card);
  }
}

put_save_folders();
connect_torrents_ws();
connect_monitor_ws();
// refresh_ui();