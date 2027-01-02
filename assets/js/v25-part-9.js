"use strict";
/* Multiplayer P2P (WebRTC via PeerJS cloud signalling).
   Host tworzy pokój z kodem, goście dołączają kodem, host przekazuje ruch.
   Wymaga internetu do sygnalizacji (także w LAN). Bluetooth niedostępny w przeglądarkach. */
var mp={peer:null,conns:{},remotes:{},isHost:false,code:null,nick:"Gracz",sendTimer:0,loaded:false};
function mpStatus(msg){var el=document.getElementById("mpStatus");if(el)el.textContent=msg;}
function mpPlayerList(){
  var el=document.getElementById("mpPlayers");if(!el)return;
  var names=[mp.nick+" (Ty"+(mp.isHost?", host":"")+")"];
  for(var id in mp.remotes)names.push(String(mp.remotes[id].nick||"Gracz").slice(0,16));
  el.textContent=mp.code?("Pokój "+mp.code+" · gracze: "+names.join(", ")):"";
}
function mpLoadPeerJS(cb){
  if(window.Peer){cb();return;}
  mpStatus("Ładowanie PeerJS…");
  var s=document.createElement("script");
  s.src="https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js";
  s.onload=function(){mp.loaded=true;cb();};
  s.onerror=function(){mpStatus("❌ Nie udało się pobrać PeerJS (brak internetu?). Multiplayer niedostępny, solo działa.");};
  document.body.appendChild(s);
}
function mpMakeCode(){
  var chars="ABCDEFGHJKMNPQRSTUVWXYZ23456789",c="";
  for(var i=0;i<5;i++)c+=chars[(Math.random()*chars.length)|0];
  return c;
}
function mpNick(){
  var v=(document.getElementById("nickInput").value||"").trim();
  mp.nick=v||("Gracz"+((Math.random()*90+10)|0));
  return mp.nick;
}
function mpSetupConn(conn){
  mp.conns[conn.peer]=conn;
  conn.on("open",function(){
    mpStatus("✅ Połączono! Kod pokoju: "+mp.code+" — ziomki dołączają tym kodem.");
    conn.send({t:"hello",nick:mp.nick,color:carColorIdx,variant:carVariant});
    mpPlayerList();
  });
  conn.on("data",function(data){mpOnData(conn.peer,data);});
  conn.on("close",function(){
    delete mp.conns[conn.peer];
    mpRemoveRemote(conn.peer);
    mpStatus("Gracz wyszedł z pokoju "+mp.code);
    mpPlayerList();
  });
  conn.on("error",function(){mpStatus("⚠️ Błąd połączenia P2P.");});
}
function mpCreate(){
  mpNick();mpLoadPeerJS(function(){
    mp.code=mpMakeCode();mp.isHost=true;
    mpStatus("Tworzenie pokoju "+mp.code+"…");
    mp.peer=new Peer("e46drift-"+mp.code.toLowerCase(),{debug:0});
    mp.peer.on("open",function(){
      mpStatus("✅ Pokój "+mp.code+" gotowy! Podaj kod ziomkom, potem JEDZIEMY BOKIEM.");
      mpPlayerList();
    });
    mp.peer.on("connection",function(conn){mpSetupConn(conn);});
    mp.peer.on("error",function(err){
      if(err.type==="unavailable-id"){mp.code=mpMakeCode();mpCreateRetry();}
      else mpStatus("❌ Błąd PeerJS: "+err.type);
    });
  });
}
function mpCreateRetry(){
  if(mp.peer)mp.peer.destroy();
  mp.peer=new Peer("e46drift-"+mp.code.toLowerCase(),{debug:0});
  mp.peer.on("open",function(){mpStatus("✅ Pokój "+mp.code+" gotowy!");mpPlayerList();});
  mp.peer.on("connection",function(conn){mpSetupConn(conn);});
}
function mpJoin(){
  mpNick();
  var code=(document.getElementById("mpCode").value||"").trim().toUpperCase();
  if(code.length<4){mpStatus("Wpisz kod pokoju od hosta (5 znaków).");return;}
  mpLoadPeerJS(function(){
    mp.code=code;mp.isHost=false;
    mpStatus("Łączenie z pokojem "+code+"…");
    mp.peer=new Peer({debug:0});
    mp.peer.on("open",function(){
      var conn=mp.peer.connect("e46drift-"+code.toLowerCase(),{reliable:false});
      mpSetupConn(conn);
      setTimeout(function(){
        if(!conn.open)mpStatus("⚠️ Nie udało się połączyć — sprawdź kod i czy host ma otwartą grę.");
      },9000);
    });
    mp.peer.on("error",function(err){mpStatus("❌ Błąd PeerJS: "+err.type);});
  });
}
function mpRemoveRemote(id){
  var r=mp.remotes[id];
  if(r){scene.remove(r.mesh);delete mp.remotes[id];}
}
function mpEnsureRemote(id,nick,color,variant){
  var r=mp.remotes[id];
  if(!r){
    var mesh=buildE46(CAR_COLORS[clamp(color||0,0,CAR_COLORS.length-1)].hex,variant||"drift");
    scene.add(mesh);
    var label=textSprite(nick||"Gracz",{h:0.85,bg:"rgba(8,12,20,0.72)",border:"rgba(126,231,135,0.9)"});
    label.position.set(0,2.05,0);mesh.add(label);
    r={mesh:mesh,nick:String(nick||"Gracz").slice(0,16),x:player.x,z:player.z,ang:0,tx:player.x,tz:player.z,tang:0,vx:0,vz:0,drift:0,wheelSpin:0};
    mp.remotes[id]=r;
    toast("🎮 "+r.nick+" dołączył do pokoju!");
    mpPlayerList();
  }
  return r;
}
function mpOnData(fromId,data){
  if(!data||!data.t)return;
  if(data.t==="hello"){
    mpEnsureRemote(fromId,data.nick,data.color,data.variant);
    if(mp.isHost){
      /* tell newcomer about others + relay hello */
      for(var id in mp.conns){
        if(id!==fromId&&mp.conns[id].open)
          mp.conns[id].send({t:"hello",id:fromId,nick:data.nick,color:data.color,variant:data.variant});
      }
    }
  }else if(data.t==="state"){
    var rid=data.id||fromId;
    var r=mpEnsureRemote(rid,data.nick,data.color,data.variant);
    r.tx=data.x;r.tz=data.z;r.tang=data.ang;r.vx=data.vx;r.vz=data.vz;r.drift=data.drift||0;
    r.lights=!!data.lights;r.steer=data.steer||0;
    if(mp.isHost){
      for(var cid in mp.conns){
        if(cid!==fromId&&mp.conns[cid].open){
          var relay=Object.assign({},data);relay.id=fromId;
          mp.conns[cid].send(relay);
        }
      }
    }
  }else if(data.t==="horn"){
    honk(0.35,0.4);
    var hr=mp.remotes[data.id||fromId];
    if(hr)driftMsg("📣 "+hr.nick+" trąbi!");
    if(mp.isHost)for(var hid in mp.conns)
      if(hid!==fromId&&mp.conns[hid].open)mp.conns[hid].send({t:"horn",id:fromId});
  }
}
function mpSendHorn(){
  for(var id in mp.conns)if(mp.conns[id].open)mp.conns[id].send({t:"horn"});
}
function updateMultiplayer(dt){
  if(!mp.peer)return;
  mp.sendTimer-=dt;
  if(mp.sendTimer<=0){
    mp.sendTimer=1/12;
    var state={t:"state",nick:mp.nick,color:carColorIdx,variant:carVariant,
      x:player.x,z:player.z,ang:player.heading,vx:player.vx,vz:player.vz,
      drift:player.driftAngle,steer:player.steerVis,
      lights:player.lights||envState.night>0.25};
    for(var id in mp.conns)if(mp.conns[id].open)mp.conns[id].send(state);
  }
  for(var rid in mp.remotes){
    var r=mp.remotes[rid];
    /* dead reckoning + smoothing */
    r.tx+=r.vx*dt;r.tz+=r.vz*dt;
    r.x+=(r.tx-r.x)*Math.min(1,10*dt);
    r.z+=(r.tz-r.z)*Math.min(1,10*dt);
    r.ang+=wrapAngle(r.tang-r.ang)*Math.min(1,10*dt);
    placeOnGround(r.mesh,r.x,r.z,r.ang);
    var spd=Math.hypot(r.vx,r.vz);
    r.wheelSpin+=spd/0.335*dt;
    var u=r.mesh.userData;
    ["fl","fr","rl","rr"].forEach(function(k){
      var w=u.wheels[k];
      if(w.front)w.pivot.rotation.y=(r.steer||0)*0.92;
      w.spin.rotation.x=w.front?r.wheelSpin:r.wheelSpin*(1+Math.abs(r.drift||0)*0.8);
    });
    /* auto ziomka też jest twarde (lokalnie, bez synchronizacji odbicia) */
    if(Math.hypot(r.x-player.x,r.z-player.z)<7)
      collidePlayerWithVehicle(r.x,r.z,r.ang,1.38,0.95);
    u.glowMat.opacity=r.lights?0.75:0.06;
    u.tailGlowMat.opacity=r.lights?0.45:0.05;
    if(Math.abs(r.drift)>0.22&&spd>9&&Math.hypot(r.x-player.x,r.z-player.z)<150&&Math.random()<dt*26){
      var p=smokePool[smokeIdx++%smokePool.length];
      p.s.position.set(r.x-Math.sin(r.ang)*1.42,groundY(r.x,r.z)+0.32,r.z-Math.cos(r.ang)*1.42);
      p.vx=rand(-0.6,0.6);p.vz=rand(-0.6,0.6);p.vy=rand(0.8,1.7);
      p.life=0;p.max=rand(0.7,1.3);p.s.visible=true;p.s.material.color.setHex(0xececec);
    }
  }
}
(function wireMultiplayer(){
  var c=document.getElementById("mpCreate"),j=document.getElementById("mpJoin");
  if(c)c.addEventListener("click",mpCreate);
  if(j)j.addEventListener("click",mpJoin);
})();
