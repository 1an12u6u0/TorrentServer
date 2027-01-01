// AI written

const torrents=[
    {
        hash:"a".repeat(40),
        name:"Ubuntu Desktop ISO",
        state:"downloading",
        progress:42.6,
        total_size:5*1024**3,
        download_speed:2450,
        upload_speed:120,
        paused:false,
        finished:false,
        eta:1200
    },
    {
        hash:"b".repeat(40),
        name:"Open Movie Collection",
        state:"seeding",
        progress:100,
        total_size:8*1024**3,
        download_speed:0,
        upload_speed:850,
        paused:false,
        finished:true,
        eta:0
    },
    {
        hash:"c".repeat(40),
        name:"Linux Mint ISO",
        state:"downloading",
        progress:18.3,
        total_size:3*1024**3,
        download_speed:0,
        upload_speed:0,
        paused:true,
        finished:false,
        eta:-1
    }
];

function format_bytes(bytes){
    if(bytes<1024) return `${bytes} B`;
    if(bytes<1024**2) return `${(bytes/1024).toFixed(1)} KB`;
    if(bytes<1024**3) return `${(bytes/1024**2).toFixed(1)} MB`;
    return `${(bytes/1024**3).toFixed(1)} GB`;
}

function format_speed(speed){
    if(speed>=1000) return `${(speed/1000).toFixed(2)} MB/s`;
    return `${speed.toFixed(1)} kB/s`;
}

function format_eta(seconds){
    if(seconds<0) return "ETA: --";
    if(seconds===0) return "ETA: Done";

    const minutes=Math.floor(seconds/60);
    const sec=Math.floor(seconds%60);

    return `ETA: ${minutes}m ${sec}s`;
}

function render_torrents(){
    const list=document.getElementById("torrent-list");
    const template=document.getElementById("torrent-row-template");

    list.replaceChildren();

    if(!torrents.length){
        list.textContent="No active torrents.";
    }

    for(const torrent of torrents){
        const clone=template.content.cloneNode(true);
        const row=clone.querySelector(".torrent-row");

        row.dataset.hash=torrent.hash;
        row.dataset.state=torrent.paused?"paused":torrent.state;

        clone.querySelector(".torrent-name").textContent=torrent.name;

        clone.querySelector(".state-label").textContent=
            torrent.paused?"Paused":torrent.state;

        clone.querySelector(".size_label").textContent=
            format_bytes(torrent.total_size);

        clone.querySelector("progress").value=torrent.progress;

        clone.querySelector(".progress-text").textContent=
            `${torrent.progress.toFixed(1)}%`;

        clone.querySelector(".download-speed").textContent=
            `↓ ${format_speed(torrent.download_speed)}`;

        clone.querySelector(".upload-speed").textContent=
            `↑ ${format_speed(torrent.upload_speed)}`;

        clone.querySelector(".eta-text").textContent=
            format_eta(torrent.eta);

        clone.querySelector('[data-action="toggle-pause"]').textContent=
            torrent.paused?"Resume":"Pause";

        list.appendChild(clone);
    }

    update_stats();
}

function update_stats(){
    const active=torrents.filter(t=>!t.paused&&!t.finished).length;
    const download=torrents.reduce((sum,t)=>sum+t.download_speed,0);
    const upload=torrents.reduce((sum,t)=>sum+t.upload_speed,0);

    document.getElementById("stat-count").textContent=active;
    document.getElementById("stat-download").textContent=format_speed(download);
    document.getElementById("stat-upload").textContent=format_speed(upload);
}

document.getElementById("torrent-list").addEventListener("click",(event)=>{
    const button=event.target.closest("[data-action]");
    if(!button) return;

    const row=button.closest(".torrent-row");
    if(!row) return;

    const torrent=torrents.find(t=>t.hash===row.dataset.hash);
    if(!torrent) return;

    switch(button.dataset.action){
        case "toggle-pause":
            torrent.paused=!torrent.paused;

            torrent.download_speed=
                torrent.paused||torrent.finished?0:1200;

            torrent.upload_speed=torrent.paused?0:100;
            break;

        case "delete":
            if(!confirm("Delete this demo torrent?")) return;
            torrents.splice(torrents.indexOf(torrent),1);
            break;

        case "recheck":
            document.getElementById("upload-status").textContent=
                `Recheck requested for ${torrent.name}`;
            break;

        case "reannounce":
            document.getElementById("upload-status").textContent=
                `Reannounce requested for ${torrent.name}`;
            break;

        case "details":
            document.getElementById("upload-status").textContent=
                `${torrent.name} — ${torrent.progress}%`;
            break;
    }

    render_torrents();
});

// Simulate uploads
document.getElementById("upload_form").addEventListener("submit",(event)=>{
    event.preventDefault();

    const input=event.currentTarget.querySelector('input[type="file"]');

    for(const file of input.files){
        torrents.push({
            hash:crypto.randomUUID(),
            name:file.name.replace(/\.torrent$/i,""),
            state:"downloading",
            progress:0,
            total_size:1024**3,
            download_speed:800,
            upload_speed:50,
            paused:false,
            finished:false,
            eta:3600
        });
    }

    document.getElementById("upload-status").textContent=
        "Demo torrents added";

    event.currentTarget.reset();
    render_torrents();
});

// Demo folders
const select=document.getElementById("save_path");

for(const folder of ["torrents","media","movies","shows"]){
    const option=document.createElement("option");
    option.value=folder;
    option.textContent=folder;
    select.appendChild(option);
}

// Simulate server monitoring
document.getElementById("cpu-percent").textContent="23.4%";
document.getElementById("cpu-progress").value=23.4;

document.getElementById("ram-percent").textContent="61.2%";
document.getElementById("ram-progress").value=61.2;

document.getElementById("disk-list").innerHTML=`
    <article class="status-card">
        <h3>Demo disk</h3>
        <strong>106.0 GiB free</strong>
        <progress value="68" max="100"></progress>
        <small>media movies shows</small>
    </article>
`;

// Hide logout in the demo
document.getElementById("logout-button").hidden=true;

// Simulate download progress
setInterval(()=>{
    for(const torrent of torrents){
        if(torrent.paused||torrent.finished) continue;

        torrent.progress=Math.min(100,torrent.progress+0.2);

        if(torrent.progress===100){
            torrent.finished=true;
            torrent.state="seeding";
            torrent.download_speed=0;
            torrent.eta=0;
        }
    }

    render_torrents();
},2000);

render_torrents();
