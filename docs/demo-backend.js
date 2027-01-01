// Browser-only replacement for the production API. No torrent traffic is sent.
const storage=window.sessionStorage;
const seed=[
    {hash:"a".repeat(40),name:"Linux Desktop ISO",state:"downloading",progress:42.6,total_size:5*1024**3,download_speed:2450,upload_speed:120,paused:false,finished:false,eta:1200},
    {hash:"b".repeat(40),name:"Open Movie Collection",state:"seeding",progress:100,total_size:8*1024**3,download_speed:0,upload_speed:850,paused:false,finished:true,eta:0},
    {hash:"c".repeat(40),name:"Linux Mint ISO",state:"downloading",progress:18.3,total_size:3*1024**3,download_speed:0,upload_speed:0,paused:true,finished:false,eta:-1}
];
let torrents;
try{torrents=JSON.parse(storage.getItem("demo_torrents"))??structuredClone(seed);}
catch{torrents=structuredClone(seed);}
const save=()=>storage.setItem("demo_torrents",JSON.stringify(torrents));
const logged_in=()=>storage.getItem("demo_login")==="yes";
const page=location.pathname.split("/").pop();
if(page!=="login.html"&&!logged_in()) location.replace("login.html");

function details(t){
    return {...t,downloaded:Math.round(t.total_size*t.progress/100),
        uploaded:Math.round(t.total_size*t.progress/200),peers:3,seeds:2,
        save_path:"/downloads/media",
        files:[{path:t.name+"/data.bin",size:t.total_size,progress:t.progress}],
        trackers:[{url:"https://tracker.example/announce",status:"Working",message:"Simulated"}]};
}

function advance(){
    for(const t of torrents){
        if(t.paused||t.finished) continue;
        t.progress=Math.min(100,t.progress+0.1);
        if(t.progress===100){
            t.finished=true;
            t.state="seeding";
            t.download_speed=0;
            t.eta=0;
        }
    }
    save();
}
setInterval(advance,1000);

function system(){
    const now=Date.now()/1000;
    return {cpu_percent:Math.round((24+8*Math.sin(now/8))*10)/10,
        ram_percent:61.2,cpu_physical_cores:4,cpu_logical_cores:8,
        ram_total:16*1024**3,ram_used:16*1024**3*.612,ram_available:16*1024**3*.388,
        network_received:Math.floor(now*1800000),network_sent:Math.floor(now*300000),
        os_uptime:86400+Math.floor(now%86400),python_ram:180*1024**2};
}
const disks={"demo":{label:"/mnt/demo",free:106*1024**3,used:194*1024**3,total:300*1024**3,percent:64.7,folders:["media","movies","shows"]}};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});

const real_fetch=window.fetch.bind(window);
window.fetch=async (input,options={})=>{
    const url=new URL(typeof input==="string"?input:input.url,location.href);
    const path=url.pathname;
    if(!path.startsWith("/api/")&&!path.startsWith("/auth/")) return real_fetch(input,options);
    const method=(options.method??"GET").toUpperCase();
    if(path==="/auth/login"&&method==="POST"){
        const body=JSON.parse(options.body??"{}");
        if(body.password!=="demo") return json({detail:"Incorrect password"},401);
        storage.setItem("demo_login","yes");
        return json({status:"logged in"});
    }
    if(!logged_in()) return json({detail:"Login required"},401);
    if(path==="/auth/logout"&&method==="POST"){
        storage.removeItem("demo_login");
        return json({status:"logged out"});
    }
    if(path==="/api/paths") return json(["torrents","media","movies","shows"]);
    if(path==="/api/system") return json(system());
    if(path==="/api/disks") return json(disks);
    if(path==="/api/torrents"&&method==="POST"){
        const file=options.body?.get("file");
        if(!file) return json({detail:"Select a file"},400);
        const hash=crypto.randomUUID().replaceAll("-","").padEnd(40,"0");
        torrents.push({hash,name:file.name.replace(/\.torrent$/i,""),state:"downloading",
            progress:0,total_size:1024**3,download_speed:800,upload_speed:50,
            paused:false,finished:false,eta:3600});
        save();
        return json({hash},201);
    }
    const match=path.match(/^\/api\/torrents\/([^/]+)(?:\/(recheck|reannounce))?$/);
    if(match){
        const t=torrents.find(item=>item.hash===decodeURIComponent(match[1]));
        if(!t) return json({detail:"Torrent not found"},404);
        if(method==="GET") return json(details(t));
        if(method==="PATCH"){
            const action=JSON.parse(options.body??"{}").action;
            t.paused=action==="pause";
            t.download_speed=t.paused||t.finished?0:1200;
            t.upload_speed=t.paused?0:100;
        }else if(method==="DELETE"){
            torrents=torrents.filter(item=>item!==t);
        }else if(method!=="POST"||!match[2]){
            return json({detail:"Unsupported action"},400);
        }
        save();
        return json({status:"ok"});
    }
    return json({detail:"Not found"},404);
};

class DemoSocket extends EventTarget{
    constructor(url){
        super();
        this.url=String(url);
        this.readyState=0;
        this.onmessage=null;
        this.onclose=null;
        this.timer=null;
        setTimeout(()=>{
            if(this.readyState!==0) return;
            if(!logged_in()){this.close(1008);return;}
            this.readyState=1;
            this.send_update();
            if(this.readyState===1) this.timer=setInterval(()=>this.send_update(),this.url.includes("/monitor")?5000:1000);
        },0);
    }
    send_update(){
        if(!logged_in()){this.close(1008);return;}
        const path=new URL(this.url).pathname;
        let data;
        if(path==="/api/monitor") data={system:system(),disks};
        else if(path==="/api/torrents") data=torrents;
        else{
            const hash=path.split("/")[3];
            const t=torrents.find(item=>item.hash===hash);
            if(!t){this.close(1008);return;}
            data=details(t);
        }
        const event=new MessageEvent("message",{data:JSON.stringify(data)});
        this.onmessage?.(event);
        this.dispatchEvent(event);
    }
    close(code=1000){
        if(this.readyState===3) return;
        clearInterval(this.timer);
        this.readyState=3;
        const event=new CloseEvent("close",{code});
        this.onclose?.(event);
        this.dispatchEvent(event);
    }
}
window.WebSocket=DemoSocket;
