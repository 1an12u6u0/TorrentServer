import "./demo-backend.js";
let previous_network=null

function format_gib(bytes){
    if(bytes==null) return "-- GiB";
    return `${(bytes/1024**3).toFixed(1)} GiB`;
}

function format_uptime(seconds){
    const days=Math.floor(seconds/86400);
    const hours=Math.floor((seconds%86400)/3600);
    const minutes=Math.floor((seconds%3600)/60);

    return `${days}d ${hours}h ${minutes}m`;
}

async function update_monitor(stats){
    update_graphs(stats);

    document.getElementById("cpu-percent").textContent=`${stats.cpu_percent.toFixed(1)}%`;
    document.getElementById("cpu-progress").value=stats.cpu_percent;
    document.getElementById("cpu-cores").textContent=`${stats.cpu_physical_cores ?? "--"} cores`;

    document.getElementById("ram-percent").textContent=`${stats.ram_percent.toFixed(1)}%`;
    document.getElementById("ram-progress").value=stats.ram_percent;
    document.getElementById("ram-usage").textContent=`${format_gib(stats.ram_used)} / ${format_gib(stats.ram_total)}`;

    document.getElementById("os-uptime").textContent=format_uptime(stats.os_uptime);
    document.getElementById("physical-cores").textContent=stats.cpu_physical_cores ?? "--";
    document.getElementById("logical-cores").textContent=stats.cpu_logical_cores ?? "--";
    document.getElementById("ram-available").textContent=format_gib(stats.ram_available);
    document.getElementById("python-ram").textContent=stats.python_ram==null?"--MiB":`${(stats.python_ram/1024**2).toFixed(1)} MiB`;

    document.getElementById("network-received").textContent=format_gib(stats.network_received);
    document.getElementById("network-sent").textContent=format_gib(stats.network_sent);
    
    const now=performance.now();

    if(previous_network&&stats.network_received!=null&&stats.network_sent!=null){
        const seconds=(now-previous_network.time)/1000;

        if(seconds>0){
            const download=Math.max(0,stats.network_received-previous_network.received)/seconds;
            const upload=Math.max(0,stats.network_sent-previous_network.sent)/seconds;
            
            document.getElementById("network-download").textContent=`${(download/1000000).toFixed(2)} MB/s`;
            document.getElementById("network-upload").textContent=`${(upload/1000000).toFixed(2)} MB/s`;
        }
    }

    previous_network= stats.network_received==null||stats.network_sent==null?null
        :{
            time: now,
            received: stats.network_received,
            sent: stats.network_sent
        };

    document.getElementById("monitor-status").textContent="Online";
    document.getElementById("monitor-status").className="monitor-online";
}

const graph_history=[]
const max_samples=60;

//copy paste
function draw_graph(id, lines, max_value){
    const canvas = document.getElementById(id);
    const ctx = canvas.getContext("2d");

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    if(!width || !height) return;

    const ratio = window.devicePixelRatio || 1;

    canvas.width = width * ratio;
    canvas.height = height * ratio;

    ctx.scale(ratio, ratio);

    const padding = 8;
    const graph_height = height - padding * 2;

    ctx.strokeStyle = "#4a505a";
    ctx.lineWidth = 1;

    for(let i=0; i<=4; i++){
        const y = padding + graph_height * i / 4;

        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
    }

    for(const line of lines){
        ctx.strokeStyle = line.color;
        ctx.lineWidth = 2;
        ctx.beginPath();

        let started = false;

        for(let i=0; i<graph_history.length; i++){
            const value = graph_history[i][line.key];

            if(value == null){
                started = false;
                continue;
            }

            const x = width * i / (max_samples - 1);
            const y = height - padding - (value / max_value) * graph_height;

            if(!started){
                ctx.moveTo(x, y);
                started = true;
            }else{
                ctx.lineTo(x, y);
            }
        }

        ctx.stroke();
    }
}

function update_graphs(stats){
    const now = performance.now();

    let download = null;
    let upload = null;

    if(
        previous_network &&
        stats.network_received != null &&
        stats.network_sent != null
    ){
        const seconds = (now - previous_network.time) / 1000;

        if(seconds > 0){
            download = Math.max(
                0, stats.network_received - previous_network.received
            ) / seconds / 1000000;

            upload = Math.max(
                0, stats.network_sent - previous_network.sent
            ) / seconds / 1000000;
        }
    }

    graph_history.push({
        cpu: stats.cpu_percent,
        ram: stats.ram_percent,
        download: download,
        upload: upload
    });

    if(graph_history.length > max_samples){
        graph_history.shift();
    }

    // CPU
    draw_graph("cpu-graph", [
        {key: "cpu", color: "#f96d00"}
    ], 100);

    // RAM
    draw_graph("ram-graph", [
        {key: "ram", color: "#22c55e"}
    ], 100);

    // Network scale
    let network_max = 1;

    for(const sample of graph_history){
        network_max = Math.max(
            network_max,
            sample.download ?? 0,
            sample.upload ?? 0
        );
    }

    // Network
    draw_graph("network-graph", [
        {key: "download", color: "#22c55e"},
        {key: "upload", color: "#f96d00"}
    ], network_max);
}
//copy paste

async function update_disks(){
  const disk_list=document.getElementById("disk-list");

  try{
    const res=await fetch(disks_endpoint);

    if(!res.ok) throw new Error("Could not load disks");

    const disks=await res.json();
    disk_list.replaceChildren();

    for(const [drive,usage] of Object.entries(disks)){
      const card=document.createElement("article");
      card.className="status-card";

      const title=document.createElement("h3");
      title.textContent=usage.label;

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
  catch(err){
    disk_list.textContent="Could not load disk information";
    console.error(err);
  }
}

const ws_protocol=location.protocol==="https:"?"wss:":"ws:";
const ws_url=`${ws_protocol}//${location.host}/api/monitor`;

function connect_monitor_ws(){
    const ws=new WebSocket(ws_url);

    ws.onmessage=(event)=>{
        const data=JSON.parse(event.data);

        update_monitor(data.system);
        render_disks(data.disks);
    };

    ws.onclose=(event)=>{
        if(event.code===1008){
            location.href="login.html";
            return;
        }

        setTimeout(connect_monitor_ws,5000);
    };
}

function render_disks(disks){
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

connect_monitor_ws();