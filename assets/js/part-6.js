"use strict";
/* REJON REJSING — Jawor + Piotrowice + Chełmiec/Kolonia Chełmiec/Jerzyków
   z OpenStreetMap (assets/map-data.js,
   dane pobrane 2026-12-31): wszystkie ulice, budynki, sklepy, firmy, kościoły,
   rzeki, stawy, parki, parkingi, przejścia i pasy. Skala mapy 0,78.
   TEREN: prawdziwe wysokości DEM (assets/terrain.js) — dolina Nysy Szalonej,
   podjazd do Piotrowic (dom 222 m n.p.m.), wzgórza Pogórza Kaczawskiego.
   FIZYKA: silnik RWD (assets/physics.js) — napęd tylko na tył, dyferencjał
   z blokadą, opony z krzywą przyczepności, przeniesienie masy, kontra.
   SILNIK: three.js r186 (MIT, darmowy) — WebGL2, ACES, miękkie cienie,
   post-processing EffectComposer + UnrealBloom (nocne światła, neony),
   instancjonowanie modeli budynków Kenney City Kit (CC0), tekstury
   otoczenia PBR z ambientCG (CC0): asfalt, trawa, dachówka, kostka,
   beton, tynk, cegła, żwir (assets/tex). */
window.addEventListener("error",function(e){var d=document.getElementById("err");if(d){d.classList.remove("hidden");d.textContent="Błąd: "+(e.message||e.error);}});
var $=function(id){return document.getElementById(id);};
var clamp=function(v,a,b){return v<a?a:(v>b?b:v);};
var lerp=function(a,b,t){return a+(b-a)*t;};
/* Wygładzanie niezależne od FPS: ten sam czas = ten sam efekt przy 30/60/120 Hz.
   (min(1,k*dt) przy skaczącym dt dawało szarpanie kamery.) */
var dampF=function(rate,dt){return 1-Math.exp(-rate*Math.max(0,dt));};
var rand=function(a,b){return a+Math.random()*(b-a);};
var pick=function(arr){return arr[(Math.random()*arr.length)|0];};
function hash(n){var x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x);}

/* ---------- renderer / scene ---------- */
var canvas=$("game");
var renderer=new THREE.WebGLRenderer({canvas:canvas,antialias:true,powerPreference:"high-performance"});
renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.12;
renderer.shadowMap.enabled=true;
renderer.shadowMap.autoUpdate=false;
renderer.shadowMap.type=THREE.PCFSoftShadowMap;
var scene=new THREE.Scene();
scene.background=new THREE.Color(0x87b5d9);
scene.fog=new THREE.Fog(0x9fc0dc,220,1500);
var camera=new THREE.PerspectiveCamera(62,1,0.25,2800); /* near/far pod precyzję głębi (podjazd vs trawnik) */
var hemi=new THREE.HemisphereLight(0xcfe6ff,0x4a5a44,0.85);scene.add(hemi);
var sun=new THREE.DirectionalLight(0xfff2dd,2.4);
sun.castShadow=false; /* cienie włączane przy starcie jazdy — menu ładuje się lżej */
scene.add(sun);scene.add(sun.target);
/* Odbicia z nieba gry (gradient + słońce + ziemia), przebudowywane przy
   zmianie pory/pogody — wcześniej RoomEnvironment dawał studyjne
   odbicia na lakierze i wodzie, także w środku nocy. */

var QUALITY={low:{pr:0.55,shadow:1024,shadowExt:62,traffic:0.55},
  med:{pr:Math.min(devicePixelRatio||1,("ontouchstart" in window)?1.0:1.3),shadow:1536,shadowExt:88,traffic:1},
  high:{pr:Math.min(devicePixelRatio||1,2),shadow:2048,shadowExt:112,traffic:1.25}};
var quality="med";
/* kamera cieni dopasowana do jakości: mniejszy zasięg = gęstsze texele,
   normalBias przeciw trądzikowi cieni na terenie i wstęgach dróg */
function applyShadowQuality(){
  var q=QUALITY[quality]||QUALITY.med;
  sun.shadow.mapSize.set(q.shadow,q.shadow);
  var ext=q.shadowExt;
  sun.shadow.camera.left=-ext;sun.shadow.camera.right=ext;
  sun.shadow.camera.top=ext;sun.shadow.camera.bottom=-ext;
  sun.shadow.camera.near=70;sun.shadow.camera.far=620;
  sun.shadow.camera.updateProjectionMatrix();
  var texel=2*ext/q.shadow;
  sun.shadow.bias=-0.00012;
  sun.shadow.normalBias=clamp(texel*2.6,0.16,0.5);
  sun.shadow.radius=1.6;
  if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null;}
  sun.castShadow=(typeof gameState!=="undefined"&&gameState==="playing"&&
    quality!=="low"&&!window.__softwareGL);
  renderer.shadowMap.needsUpdate=true;
}
try{
  var glExt=renderer.getContext().getExtension("WEBGL_debug_renderer_info");
  var glName=glExt?String(renderer.getContext().getParameter(glExt.UNMASKED_RENDERER_WEBGL)):"";
  if(/swiftshader|llvmpipe|software|angle \(google/i.test(glName)){
    quality="low";sun.castShadow=false;window.__softwareGL=true;
    camera.far=1100;camera.updateProjectionMatrix();
  }
}catch(e){}
/* Rozmiar renderu = dokładnie widoczny obszar (visualViewport), a canvas
   dostaje ten sam rozmiar w px w CSS. Wcześniej setSize(innerWidth,
   innerHeight,false) + CSS width/height:100% rozjeżdżały się na iPhonie
   (pasek adresu Safari / Pages): bufor miał inną proporcję niż element
   na ekranie i obraz był rozciągany w poziomie, auto spłaszczone.
   Teraz proporcja bufora, CSS i kamery jest zawsze identyczna,
   w pionie i w poziomie, w artefakcie i na Pages. */
var viewW=0,viewH=0;
function viewportSize(){
  var vv=window.visualViewport;
  return{w:Math.round(vv?vv.width:window.innerWidth),
         h:Math.round(vv?vv.height:window.innerHeight)};
}
function resize(){
  var vs=viewportSize();
  if(!vs.w||!vs.h)return;
  viewW=vs.w;viewH=vs.h;
  /* menu: tańszy render (spawn w centrum Jawora = gęsta scena);
     pełna rozdzielczość wraca przy starcie jazdy */
  var pr=QUALITY[quality].pr;
  if(typeof gameState==="undefined"||gameState==="menu")pr=Math.min(pr,window.__softwareGL?0.5:0.65);
  renderer.setPixelRatio(pr);
  renderer.setSize(vs.w,vs.h,false);
  canvas.style.width=vs.w+"px";
  canvas.style.height=vs.h+"px";
  camera.aspect=vs.w/vs.h;camera.updateProjectionMatrix();
  if(composer){composer.setPixelRatio(pr);composer.setSize(vs.w,vs.h);}
}
/* iOS potrafi zmienić widoczny obszar bez zdarzenia resize (zwijany
   pasek adresu, obrót ekranu) — tania kontrola co klatkę łapie to od razu */
function ensureViewportSize(){
  var vs=viewportSize();
  if(vs.w!==viewW||vs.h!==viewH)resize();
}
/* Post-processing silnika: EffectComposer + UnrealBloom + OutputPass.
   Bloom tylko na jasnych źródłach (lampy, neony, słońce, światła aut),
   próg wysoki, siła rośnie nocą. Jakość low / software GL = render wprost. */
var composer=null,bloomPass=null,composerTried=false;
function setupComposer(){
  if(composer||composerTried)return;
  composerTried=true; /* jedna próba: błąd nie może zapętlić klatek */
  if(!THREE.EffectComposer||!THREE.UnrealBloomPass||!THREE.OutputPass)return;
  try{
    var rt=new THREE.WebGLRenderTarget(viewW||innerWidth,viewH||innerHeight,
      {samples:4,type:THREE.HalfFloatType});
    composer=new THREE.EffectComposer(renderer,rt);
    composer.addPass(new THREE.RenderPass(scene,camera));
    bloomPass=new THREE.UnrealBloomPass(
      new THREE.Vector2(viewW||innerWidth,viewH||innerHeight),0.32,0.55,0.82);
    composer.addPass(bloomPass);
    composer.addPass(new THREE.OutputPass());
    composer.setPixelRatio(QUALITY[quality].pr);
    composer.setSize(viewW||innerWidth,viewH||innerHeight);
  }catch(e){composer=null;bloomPass=null;}
}
var renderMsAcc=0,renderMsN=0;
function renderScene(){
  var t0=performance.now();
  if(quality!=="low"&&!window.__softwareGL&&gameState!=="menu"&&!window.__noBloom){
    if(!composer)setupComposer();
    if(composer){
      try{composer.render();}
      catch(e){composer=null;bloomPass=null;renderer.render(scene,camera);}
    }else renderer.render(scene,camera);
  }else renderer.render(scene,camera);
  /* wolny GPU (np. render programowy): zejdź do low, zanim menu zawiśnie */
  if(quality!=="low"&&initDone){
    renderMsAcc+=performance.now()-t0;renderMsN++;
    if(renderMsN>=12){
      if(renderMsAcc/renderMsN>70){
        quality="low";perfDropped=true;resize();applyShadowQuality();
      }
      renderMsAcc=0;renderMsN=0;
    }
  }
}
window.addEventListener("resize",resize);
window.addEventListener("orientationchange",function(){setTimeout(resize,60);setTimeout(resize,350);});
if(window.visualViewport)window.visualViewport.addEventListener("resize",resize);
resize();

/* ---------- canvas textures ---------- */
function makeTex(w,h,draw,rep){
  var c=document.createElement("canvas");c.width=w;c.height=h;draw(c.getContext("2d"),w,h);
  var t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  if(rep){t.wrapS=t.wrapT=THREE.RepeatWrapping;}
  t.anisotropy=4;return t;
}
var asphaltTex=makeTex(256,256,function(g,w,h){
  /* ciemny, prawie czarny asfalt — mocno odcina się od trawy i jasnego pobocza */
  g.fillStyle="#2c3037";g.fillRect(0,0,w,h);
  for(var i=0;i<5200;i++){var v=42+Math.random()*50;g.fillStyle="rgb("+v+","+(v+3)+","+(v+8)+")";g.fillRect(Math.random()*w,Math.random()*h,2,2);}
  for(var j=0;j<26;j++){g.fillStyle="rgba(0,0,0,0.16)";g.beginPath();g.ellipse(Math.random()*w,Math.random()*h,rand(14,52),rand(8,30),Math.random()*3,0,7);g.fill();}
},true);
asphaltTex.anisotropy=8;
var grassTex=makeTex(256,256,function(g,w,h){
  g.fillStyle="#3e5c2b";g.fillRect(0,0,w,h);
  for(var i=0;i<7000;i++){var v=rand(0,1);g.fillStyle=v<0.5?"#3f5c2a":(v<0.85?"#517239":"#628548");g.fillRect(Math.random()*w,Math.random()*h,2,3);}
},true);
/* UV terenu liczone w metrach (x/5) — repeat 1:1 dla tekstury PBR */
/* Fasady: kafel 12x12 m = 4 kondygnacje x 4 osie okien (siatka wspólna
   z teksturą świecących okien). Cztery typy: dom, kamienica, blok, hala. */
function facadeBase(g,bg,noise){
  g.fillStyle=bg;g.fillRect(0,0,256,256);
  for(var i=0;i<900;i++){g.fillStyle=noise;g.fillRect(Math.random()*256,Math.random()*256,3,3);}
}
function drawWindow(g,x,y,frame,glassTop,glassBot,style){
  g.fillStyle=frame;g.fillRect(x-3,y-3,38,42);
  var grd=g.createLinearGradient(x,y,x,y+36);grd.addColorStop(0,glassTop);grd.addColorStop(1,glassBot);
  g.fillStyle=grd;g.fillRect(x,y,32,36);
  g.fillStyle="rgba(255,255,255,0.30)";g.fillRect(x+3,y+3,9,30);
  g.fillStyle=frame;g.fillRect(x+14,y,3,36);g.fillRect(x,y+16,32,3);
  if(style==="tenement"){ /* nadproże + gzymsik */
    g.fillStyle="rgba(255,252,244,0.9)";g.fillRect(x-6,y-9,44,6);
    g.fillStyle="rgba(120,100,75,0.45)";g.fillRect(x-6,y-3,44,2);
  }
  if(style==="house"){ /* okiennice */
    g.fillStyle="rgba(74,92,66,0.85)";g.fillRect(x-13,y-2,8,48);g.fillRect(x+37,y-2,8,48);
    g.fillStyle="rgba(0,0,0,0.22)";
    for(var s=0;s<6;s++){g.fillRect(x-13,y+3+s*8,8,2);g.fillRect(x+37,y+3+s*8,8,2);}
  }
  g.fillStyle="rgba(210,200,180,0.95)";g.fillRect(x-5,y+39,42,5); /* parapet */
}
function drawDoor(g,x,y,leaf){
  g.fillStyle="#f5f0e4";g.fillRect(x-4,y-6,42,62);
  g.fillStyle=leaf;g.fillRect(x,y,34,56);
  g.fillStyle="rgba(190,220,240,0.55)";g.fillRect(x+5,y+6,10,22);g.fillRect(x+19,y+6,10,22);
  g.fillStyle="rgba(0,0,0,0.25)";g.fillRect(x+4,y+36,26,14);
  g.fillStyle="#c9a84c";g.beginPath();g.arc(x+28,y+32,3,0,7);g.fill();
  g.fillStyle="rgba(90,80,70,0.8)";g.fillRect(x-8,y+56,50,5); /* schodek */
}
var houseTex=makeTex(256,256,function(g){
  facadeBase(g,"#efe6d4","rgba(130,112,88,0.07)");
  for(var r=0;r<4;r++){
    g.fillStyle="rgba(150,128,96,0.28)";g.fillRect(0,r*64,256,2);
    for(var c=0;c<4;c++){
      var x=20+c*62,y=14+r*64;
      if(r===3&&c===1){drawDoor(g,x,y,"#5a3d26");continue;}
      if(r===3&&c===3){ /* garaż / duża brama na parterze części domów */
        g.fillStyle="#8a8f94";g.fillRect(x-8,y+2,50,54);
        g.fillStyle="rgba(0,0,0,0.28)";
        for(var s2=0;s2<5;s2++)g.fillRect(x-8,y+12+s2*10,50,2);
        continue;
      }
      drawWindow(g,x,y,"#f8f4ea","#7d95a8","#36485a","house");
    }
  }
  g.fillStyle="rgba(96,82,66,0.75)";g.fillRect(0,248,256,8);
},true);
var tenementTex=makeTex(256,256,function(g){
  facadeBase(g,"#e9dcc2","rgba(140,116,84,0.08)");
  for(var r=0;r<4;r++){
    g.fillStyle="rgba(255,250,238,0.85)";g.fillRect(0,r*64,256,5); /* gzyms międzypiętrowy */
    g.fillStyle="rgba(120,100,75,0.4)";g.fillRect(0,r*64+5,256,2);
    if(r===3){ /* boniowanie parteru */
      g.fillStyle="rgba(120,100,75,0.20)";
      for(var bx=0;bx<256;bx+=32)g.fillRect(bx,192,2,64);
      g.fillRect(0,222,256,2);
    }
    for(var c=0;c<4;c++){
      var x=20+c*62,y=14+r*64;
      if(r===3&&c===2){drawDoor(g,x,y,"#3e2c1e");continue;}
      drawWindow(g,x,y,"#f7f1e2","#849cae","#3a4a59","tenement");
      if(r<3&&(c===0||c===3)){ /* balustrada balkonu francuskiego */
        g.strokeStyle="rgba(40,42,48,0.85)";g.lineWidth=2;
        g.strokeRect(x-7,y+30,46,26);
        g.beginPath();
        for(var b2=0;b2<7;b2++){g.moveTo(x-2+b2*6,y+30);g.lineTo(x-2+b2*6,y+56);}
        g.stroke();
      }
    }
  }
  g.fillStyle="rgba(88,72,56,0.8)";g.fillRect(0,248,256,8);
},true);
var blockTex=makeTex(256,256,function(g){
  facadeBase(g,"#ddd8ce","rgba(110,108,100,0.08)");
  /* spoiny płyt */
  g.fillStyle="rgba(105,102,96,0.45)";
  for(var r=0;r<=4;r++)g.fillRect(0,r*64-1,256,2);
  for(var c2=0;c2<=4;c2++)g.fillRect(c2*64-1,0,2,256);
  for(var r2=0;r2<4;r2++){
    for(var c=0;c<4;c++){
      var x=20+c*62,y=14+r2*64;
      if(c===2){ /* klatka schodowa: wąskie okna + drzwi na parterze */
        if(r2===3){drawDoor(g,x,y,"#4c5258");continue;}
        g.fillStyle="#eef0ee";g.fillRect(x+6,y-3,20,50);
        var grd=g.createLinearGradient(x,y,x,y+44);grd.addColorStop(0,"#93a7b4");grd.addColorStop(1,"#46545e");
        g.fillStyle=grd;g.fillRect(x+9,y,14,44);
        g.fillStyle="#eef0ee";g.fillRect(x+9,y+14,14,3);g.fillRect(x+9,y+29,14,3);
        continue;
      }
      if(c===0||c===3){ /* drzwi balkonowe + balustrada (płyta balkonu = geometria) */
        g.fillStyle="#f2f2ee";g.fillRect(x-4,y-4,42,62);
        var grd2=g.createLinearGradient(x,y,x,y+56);grd2.addColorStop(0,"#7d95a8");grd2.addColorStop(1,"#36485a");
        g.fillStyle=grd2;g.fillRect(x,y,15,56);g.fillRect(x+18,y,16,34);
        g.fillStyle="#f2f2ee";g.fillRect(x+15,y,3,56);
        g.fillStyle="rgba(70,76,84,0.9)";g.fillRect(x-8,y+38,50,20);
        g.fillStyle="rgba(255,255,255,0.20)";g.fillRect(x-8,y+38,50,3);
        continue;
      }
      drawWindow(g,x,y,"#f2f2ee","#7d95a8","#36485a","block");
    }
  }
  g.fillStyle="rgba(90,88,84,0.8)";g.fillRect(0,248,256,8);
},true);
var indTex=makeTex(256,256,function(g){
  facadeBase(g,"#d8d2c6","rgba(120,112,96,0.09)");
  g.fillStyle="rgba(110,102,90,0.35)";
  for(var i=0;i<256;i+=32)g.fillRect(i,0,2,256); /* panele */
  for(var r=0;r<3;r++)for(var c=0;c<4;c++){
    var x=14+c*62,y=16+r*64;
    g.fillStyle="#5d6a72";g.fillRect(x,y,44,36);
    g.fillStyle="rgba(200,225,240,0.35)";g.fillRect(x+3,y+3,16,30);
    g.fillStyle="#d8d2c6";g.fillRect(x+21,y,3,36);g.fillRect(x,y+17,44,3);
  }
  g.fillStyle="#7c8288";g.fillRect(28,196,86,60); /* brama */
  g.fillStyle="rgba(0,0,0,0.3)";
  for(var s=0;s<5;s++)g.fillRect(28,206+s*11,86,2);
  drawDoor(g,168,200,"#4c5258");
  g.fillStyle="rgba(88,84,78,0.8)";g.fillRect(0,248,256,8);
},true);
var roofTileTex=makeTex(256,256,function(g){
  g.fillStyle="#8a8a8a";g.fillRect(0,0,256,256);
  for(var r=0;r<8;r++){
    var y=r*32;
    g.fillStyle="rgba(0,0,0,0.42)";g.fillRect(0,y+27,256,5);
    g.fillStyle="rgba(255,255,255,0.20)";g.fillRect(0,y,256,3);
    g.fillStyle="rgba(0,0,0,0.25)";
    for(var c=0;c<8;c++)g.fillRect(((c*32)+(r%2)*16)%256,y,3,32);
    for(var n=0;n<260;n++){var v=110+Math.random()*70;g.fillStyle="rgba("+v+","+v+","+v+",0.5)";g.fillRect(Math.random()*256,y+Math.random()*30,3,3);}
  }
},true);
var windowsGlowTex=makeTex(256,256,function(g,w,h){
  g.fillStyle="#000";g.fillRect(0,0,w,h);
  for(var r=0;r<3;r++)for(var c=0;c<4;c++){
    if(hash(r*7+c*13+3)<0.30){g.fillStyle=hash(r+c)<0.5?"#e8a34d":"#f2c979";g.fillRect(22+c*62,16+r*64,28,40);}
  }
},true);
var softTex=makeTex(64,64,function(g,w,h){
  var grd=g.createRadialGradient(32,32,2,32,32,30);
  grd.addColorStop(0,"rgba(255,255,255,0.9)");grd.addColorStop(0.55,"rgba(255,255,255,0.38)");grd.addColorStop(1,"rgba(255,255,255,0)");
  g.fillStyle=grd;g.fillRect(0,0,w,h);
});
/* ---------- tekstury otoczenia PBR (ambientCG, CC0) ----------
   Ładowane asynchronicznie z assets/tex (512 px): do czasu wczytania
   działają tekstury canvas, potem materiały dostają map/normal/rough
   z prawdziwych zdjęć. Rejestracja: pbrTex(plik, callback) albo
   applyPBR(material, {map,normal,rough,repeat,normalScale}). */
var PBR_CACHE={};
function pbrTex(file,srgb,cb){
  var key=file+(srgb?"|s":"|l");
  if(PBR_CACHE[key]){cb(PBR_CACHE[key]);return;}
  new THREE.TextureLoader().load("assets/tex/"+file,function(t){
    t.wrapS=t.wrapT=THREE.RepeatWrapping;
    t.anisotropy=8;
    if(srgb)t.colorSpace=THREE.SRGBColorSpace;
    PBR_CACHE[key]=t;cb(t);
  },undefined,function(){/* brak pliku = zostaje canvas, gra działa dalej */});
}
function applyPBR(mat,opt){
  if(!mat||window.__softwareGL||window.__noPBR)return;
  function set(slot,file,srgb){
    if(!file)return;
    pbrTex(file,srgb,function(t){
      var tx=t;
      if(opt.repeat&&(opt.repeat[0]!==1||opt.repeat[1]!==1)){
        tx=t.clone();tx.needsUpdate=true;
        tx.repeat.set(opt.repeat[0],opt.repeat[1]);
      }
      mat[slot]=tx;mat.needsUpdate=true;
    });
  }
  set("map",opt.map,true);
  set("normalMap",opt.normal,false);
  set("roughnessMap",opt.rough,false);
  if(opt.normalScale&&mat.normalScale)mat.normalScale.set(opt.normalScale,opt.normalScale);
}
function textSprite(text,opts){
  opts=opts||{};
  var fs=44,pad=18;
  var c=document.createElement("canvas");var g=c.getContext("2d");
  g.font="800 "+fs+"px 'Segoe UI',Arial,sans-serif";
  c.width=Math.ceil(g.measureText(text).width)+pad*2;c.height=fs+pad*2-8;
  g=c.getContext("2d");
  g.fillStyle=opts.bg||"rgba(10,14,22,0.78)";
  var r=16;g.beginPath();g.roundRect(2,2,c.width-4,c.height-4,r);g.fill();
  g.strokeStyle=opts.border||"rgba(255,210,63,0.85)";g.lineWidth=3;g.stroke();
  g.font="800 "+fs+"px 'Segoe UI',Arial,sans-serif";g.fillStyle=opts.fg||"#fff";
  g.textAlign="center";g.textBaseline="middle";g.fillText(text,c.width/2,c.height/2+2);
  var t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  var m=new THREE.SpriteMaterial({map:t,transparent:true,depthWrite:false});
  var s=new THREE.Sprite(m);
  var hgt=opts.h||3.2;s.scale.set(hgt*c.width/c.height,hgt,1);
  return s;
}

/* ---------- world from OSM ---------- */
var MAP=window.MAPDATA;
/* Szerokości zbliżone do realnych: szersze jezdnie wchodziły pod ściany
   budynków stojących przy drodze (budynki "na drodze"). */
var ROAD_W={motorway:11,motorway_link:6.5,trunk:10,primary:9,secondary:8,tertiary:7.2,unclassified:6,residential:5.8,living_street:4.8,service:3.6,pedestrian:5.5};
var SIDEWALK_W=1.4;
var WORLD={minX:-6400,maxX:2950,minZ:-5200,maxZ:2450}; /* + Kalwaria na Górzcu */ /* z DK3/S3 i Pieprzykiem */
/* ===== TEREN (DEM) — wysokość wszędzie, nie płaska mapa ===== */
function groundY(x,z){return Terrain.height(x,z);}
function groundElev(x,z){return Terrain.elevation(x,z);}
/* nachylenie w układzie pojazdu: pitch (nos w górę +), roll (lewa w górę +) */
function slopeAt(x,z,ang,yHint){
  var g=(yHint===undefined||typeof heightGradient!=="function")?Terrain.gradient(x,z):heightGradient(x,z,yHint);
  var fx=Math.sin(ang),fz=Math.cos(ang),lx=fz,lz=-fx;
  return{y:yHint===undefined?groundY(x,z):yHint,pitch:Math.atan(g.x*fx+g.z*fz),roll:Math.atan(g.x*lx+g.z*lz),
    gradX:g.x,gradZ:g.z,grade:g.x*fx+g.z*fz};
}
/* postaw obiekt na terenie albo na jezdni (exactY = wysokość nawierzchni,
   np. wiadukt S3) z pochyleniem zgodnym ze stokiem/nachyleniem drogi */
function placeOnGround(obj,x,z,ang,yOff,exactY){
  var sl=slopeAt(x,z,ang||0,exactY);
  obj.rotation.order="YXZ";
  obj.position.set(x,sl.y+(yOff||0),z);
  obj.rotation.y=ang||0;
  obj.rotation.x=-sl.pitch;
  obj.rotation.z=sl.roll;
  return sl;
}

var buildingColliders=[]; /* {minx,maxx,minz,maxz} */
var hashGrid={};
function gridAdd(cell,item){var k=cell[0]+","+cell[1];(hashGrid[k]=hashGrid[k]||[]).push(item);}
function gridQuery(x,z){
  var cx=Math.floor(x/40),cz=Math.floor(z/40),out=[];
  for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){var a=hashGrid[(cx+i)+","+(cz+j)];if(a)for(var q=0;q<a.length;q++)out.push(a[q]);}
  return out;
}
/* ---------- static colliders: budynki, płoty, drzewa, latarnie, zaparkowane auta ----------
   kind: "aabb" {minx..maxz} | "obb" {x,z,ang,hw,hd} | "seg" {ax,az,bx,bz,r} (płot/brama)
         | "circ" {x,z,r} (pień/latarnia)
   h = wysokość przeszkody (auto w skoku nad nią przelatuje, kamera nie wchodzi poniżej h);
   camR/camY0/camY1 = większa bryła tylko dla kamery (korona drzewa). */
var colliders=[];
function addCollider(c){
  colliders.push(c);
  var pad=(c.camR||c.r||0)+1.2,minx,maxx,minz,maxz;
  if(c.kind==="aabb"){minx=c.minx-pad;maxx=c.maxx+pad;minz=c.minz-pad;maxz=c.maxz+pad;}
  else if(c.kind==="seg"){minx=Math.min(c.ax,c.bx)-pad;maxx=Math.max(c.ax,c.bx)+pad;minz=Math.min(c.az,c.bz)-pad;maxz=Math.max(c.az,c.bz)+pad;}
  else if(c.kind==="obb"){var e=Math.hypot(c.hw,c.hd)+pad;minx=c.x-e;maxx=c.x+e;minz=c.z-e;maxz=c.z+e;}
  else{minx=c.x-pad;maxx=c.x+pad;minz=c.z-pad;maxz=c.z+pad;}
  var item={obs:c};if(c.kind==="aabb"||c.kind==="obb")item.col=c;
  for(var gx=Math.floor(minx/40);gx<=Math.floor(maxx/40);gx++)
    for(var gz=Math.floor(minz/40);gz<=Math.floor(maxz/40);gz++)gridAdd([gx,gz],item);
  return c;
}
function addBoxCollider(minx,maxx,minz,maxz,h,label){
  var c={kind:"aabb",minx:minx,maxx:maxx,minz:minz,maxz:maxz,h:h||8,label:label||"budynek",bld:true};
  buildingColliders.push(c);return addCollider(c);
}
function addObbCollider(x,z,ang,hw,hd,h,label){
  var c={kind:"obb",x:x,z:z,ang:ang,hw:hw,hd:hd,h:h||8,label:label||"budynek",bld:true,
    minx:x-Math.hypot(hw,hd),maxx:x+Math.hypot(hw,hd),minz:z-Math.hypot(hw,hd),maxz:z+Math.hypot(hw,hd)};
  buildingColliders.push(c);return addCollider(c);
}
function addSegCollider(ax,az,bx,bz,r,h,label){
  return addCollider({kind:"seg",ax:ax,az:az,bx:bx,bz:bz,r:r||0.16,h:h||1.4,label:label||"płot"});
}
/* przeszkoda na konkretnym poziomie (barierka wiaduktu, filar): y0..y1
   w bezwzględnych współrzędnych świata — auto pod wiaduktem jej nie widzi */
function addSegColliderY(ax,az,bx,bz,r,y0,y1,label){
  return addCollider({kind:"seg",ax:ax,az:az,bx:bx,bz:bz,r:r||0.16,h:99,y0:y0,y1:y1,label:label||"barierka"});
}
function addCircColliderY(x,z,r,y0,y1,label){
  return addCollider({kind:"circ",x:x,z:z,r:r,h:99,y0:y0,y1:y1,label:label||"filar"});
}
function addCircCollider(x,z,r,h,label,camR,camY0,camY1){
  return addCollider({kind:"circ",x:x,z:z,r:r,h:h||3,label:label||"przeszkoda",camR:camR,camY0:camY0,camY1:camY1});
}
/* zaparkowany pojazd = rząd kół wzdłuż osi auta */
function addStaticVehicle(x,z,ang,halfLen,radius,label){
  var fx=Math.sin(ang),fz=Math.cos(ang);
  var n=Math.max(2,Math.round(halfLen/1.15)+1);
  for(var i=0;i<n;i++){
    var off=n===1?0:-halfLen+2*halfLen*i/(n-1);
    addCircCollider(x+fx*off,z+fz*off,radius,1.7,label||"zaparkowane auto");
  }
}
var roadSegs=[]; /* {ax,az,bx,bz,name,w,surf,oneway} for street lookup + spawning */
var allRoadSegs=[]; /* także service/pedestrian: walidacja obiektów i nawierzchnia */
var graphNodes={},graphEdges=[]; /* traffic graph */
var roadProfileNodes=[]; /* węzły sieci dróg z ramionami (skrzyżowania) */
var junctionList=[],junctionGrid={}; /* {x,z,arms:[{ux,uz,hw,y,slope,road}]} */
/* siatka dróg co 40 m: segment wpisany we wszystkie komórki swojego bbox,
   żeby walidacja przy skrzyżowaniu widziała też drogę poprzeczną */
var roadGrid={};
function roadGridAdd(seg){
  seg._dx=seg.bx-seg.ax;seg._dz=seg.bz-seg.az;
  seg._len2=seg._dx*seg._dx+seg._dz*seg._dz||1;
  var pad=seg.w/2+9;
  var x0=Math.floor((Math.min(seg.ax,seg.bx)-pad)/40),x1=Math.floor((Math.max(seg.ax,seg.bx)+pad)/40);
  var z0=Math.floor((Math.min(seg.az,seg.bz)-pad)/40),z1=Math.floor((Math.max(seg.az,seg.bz)+pad)/40);
  for(var gx=x0;gx<=x1;gx++)for(var gz=z0;gz<=z1;gz++){
    var k=gx+","+gz;(roadGrid[k]=roadGrid[k]||[]).push(seg);
  }
}
function segDistInfo(seg,x,z){
  var dx=seg.bx-seg.ax,dz=seg.bz-seg.az,L=dx*dx+dz*dz||1;
  var t=clamp(((x-seg.ax)*dx+(z-seg.az)*dz)/L,0,1);
  var qx=seg.ax+dx*t,qz=seg.az+dz*t;
  return{d:Math.hypot(x-qx,z-qz),qx:qx,qz:qz,t:t};
}
/* ile metrów poza krawędzią najbliższej jezdni (ujemne = na jezdni) */
function segYAt(seg,t){return seg.yA+(seg.yB-seg.yA)*t;}
function roadClearanceInfo(x,z,includeElevated,yHint){
  /* segment jest wpisany we wszystkie komórki w promieniu hw+9 m od
     swojego bbox, więc komórka punktu zawiera każdą jezdnię, która
     może być bliżej niż ~9 m od krawędzi — sąsiednie komórki zbędne */
  var a=roadGrid[Math.floor(x/40)+","+Math.floor(z/40)];
  var best=null,bestScore=1e18;
  if(a)for(var q=0;q<a.length;q++){
    var seg=a[q];
    /* obiekty na ziemi nie widzą jezdni wiaduktu nad sobą */
    if(!includeElevated&&yHint===undefined&&(seg.off||0)>2.6)continue;
    var dx=seg._dx!==undefined?seg._dx:(seg.bx-seg.ax);
    var dz=seg._dz!==undefined?seg._dz:(seg.bz-seg.az);
    var L=seg._len2||(dx*dx+dz*dz)||1;
    var t=((x-seg.ax)*dx+(z-seg.az)*dz)/L;t=t<0?0:(t>1?1:t);
    var qx=seg.ax+dx*t,qz=seg.az+dz*t;
    var ddx=x-qx,ddz=z-qz,d=Math.sqrt(ddx*ddx+ddz*ddz);
    var clear=d-seg.w/2;
    var score=clear;
    if(yHint!==undefined)score=clear+Math.abs(segYAt(seg,t)-yHint)*1.35;
    if(score<bestScore){bestScore=score;
      best={clear:clear,d:d,qx:qx,qz:qz,t:t,seg:seg,y:segYAt(seg,t)};}
  }
  return best||{clear:999,d:999,qx:x,qz:z,t:0,seg:null,y:groundY(x,z)};
}
function roadClearance(x,z){return roadClearanceInfo(x,z).clear;}
/* wysokość nawierzchni pod punktem: jezdnia (też wiadukt/łącznica),
   poza jezdnią teren; yHint rozstrzyga S3 górą vs rondo pod spodem */
function roadHeightInfo(x,z,yHint){
  var info=roadClearanceInfo(x,z,true,yHint===undefined?groundY(x,z):yHint);
  return info;
}
function groundHeightAt(x,z,yHint){
  var info=roadHeightInfo(x,z,yHint);
  var ty=groundY(x,z);
  if(!info.seg||info.clear>17)return ty;
  if(info.clear<=0.55)return info.y; /* jezdnia + łata skrzyżowania */
  /* poza krawędzią wysokość rośnie/opada jak zbudowana skarpa pobocza:
     stromy stok nie wciąga auta pod trawnik od razu za linią, a nasyp
     nie kończy się urwiskiem — dalej niż ~9 m rządzi już sam teren */
  var c=info.clear,off=info.seg.off||0;
  var widen=1+Math.max(0,c-9)*0.85;
  var riseCap=(0.42*c+0.09*Math.pow(c,1.6)-0.08)*widen*(1+off*0.4);
  var dropCap=(0.34*c)*widen*(1+off*0.55);
  if(ty>info.y)return Math.min(ty,info.y+Math.max(0,riseCap));
  return Math.max(ty,info.y-dropCap);
}
function heightGradient(x,z,yHint){
  var e=3.2;
  return{x:(groundHeightAt(x+e,z,yHint)-groundHeightAt(x-e,z,yHint))/(2*e),
         z:(groundHeightAt(x,z+e,yHint)-groundHeightAt(x,z-e,yHint))/(2*e)};
}
/* nawierzchnia pod autem: asfalt / kostka / szuter / grunt / trawa */
function surfaceAt(x,z,yHint){
  var info=roadClearanceInfo(x,z,true,yHint);
  if(!info.seg||info.clear>1.0)return{kind:"grass",mu:0.66,off:1,wet:0.74,y:groundY(x,z)};
  var seg=info.seg,surf=seg.surf||"";
  if(surf==="gravel")return{kind:"gravel",mu:0.86,off:0.30,wet:0.82,seg:seg,y:info.y};
  if(surf==="dirt"||surf==="ground"||surf==="unpaved"||surf==="earth"||surf==="sand")
    return{kind:"dirt",mu:0.82,off:0.38,wet:0.78,seg:seg,y:info.y};
  if(surf==="cobblestone"||surf==="sett"||surf==="paving_stones"||surf==="sett;asphalt")
    return{kind:"cobble",mu:0.93,off:0.08,wet:0.64,seg:seg,y:info.y};
  if(seg.t==="pedestrian")return{kind:"paving",mu:0.91,off:0.10,wet:0.68,seg:seg,y:info.y};
  if(seg.t==="service")return{kind:"service",mu:0.97,off:0.04,wet:0.62,seg:seg,y:info.y};
  return{kind:"asphalt",mu:1.0,off:0,wet:0.60,seg:seg,y:info.y};
}

function ribbonArrays(){return{pos:[],uv:[],col:[],idx:[],n:0};}
function ribbonY(p){
  /* wierzchołek wstęgi nad najwyższym terenem w promieniu 3 m: trójkąt
     siatki terenu nie przebije wstęgi na wypukłości stoku; ale wstęga
     przecinająca jezdnię (ścieżka, tory, brzeg rzeki) chowa się POD
     asfalt — inaczej trawa/tory wystają nad drogę i auto jedzie pod nimi */
  if(p[1]<0)return p[1]+groundY(p[0],p[2]); /* woda poniżej terenu */
  var y=groundY(p[0],p[2]);
  y=Math.max(y,groundY(p[0]+3,p[2]),groundY(p[0]-3,p[2]),
               groundY(p[0],p[2]+3),groundY(p[0],p[2]-3));
  var out=p[1]+y;
  if(allRoadSegs.length){
    var ci=roadClearanceInfo(p[0],p[2]);
    if(ci.seg&&ci.clear<1.15){
      var cap=ci.y-0.035+Math.max(0,ci.clear)*0.14+Math.max(0,p[1]-0.09)*0.45;
      if(out>cap)out=cap;
    }
  }
  return out;
}
function pushQuadRaw(A,p1,p2,p3,p4,u1,u2,v,col){
  A.pos.push(p1[0],ribbonY(p1),p1[2],
             p2[0],ribbonY(p2),p2[2],
             p3[0],ribbonY(p3),p3[2],
             p4[0],ribbonY(p4),p4[2]);
  A.uv.push(u1,0,u1,v,u2,v,u2,0);
  for(var i=0;i<4;i++)A.col.push(col.r,col.g,col.b);
  A.idx.push(A.n,A.n+2,A.n+1,A.n,A.n+3,A.n+2);A.n+=4; /* normalne w górę — inaczej asfalt znika */
}
/* Quad drapowany na terenie; długie odcinki (drogi, rzeki, tory) dzielone
   co ~13 m, żeby asfalt trzymał się stoku zamiast ciąć przez wzgórze. */
function pushQuad(A,p1,p2,p3,p4,u1,u2,v,col){
  var len=Math.max(Math.hypot(p4[0]-p1[0],p4[2]-p1[2]),Math.hypot(p3[0]-p2[0],p3[2]-p2[2]));
  var n=Math.min(64,Math.max(1,Math.ceil(len/6.5)));
  if(n===1){pushQuadRaw(A,p1,p2,p3,p4,u1,u2,v,col);return;}
  function lp(a,b,t){return[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];}
  for(var i=0;i<n;i++){
    var t0=i/n,t1=(i+1)/n;
    pushQuadRaw(A,lp(p1,p4,t0),lp(p2,p3,t0),lp(p2,p3,t1),lp(p1,p4,t1),
      lerp(u1,u2,t0),lerp(u1,u2,t1),v,col);
  }
}
/* Quad o bezwzględnych wysokościach wierzchołków (jezdnia na profilu:
   rampa, wiadukt, nasyp, barierka) — dzielony co ~7 m wzdłuż. */
function pushQuadY(A,p1,p2,p3,p4,u1,u2,v,col){
  var len=Math.max(Math.hypot(p4[0]-p1[0],p4[2]-p1[2]),Math.hypot(p3[0]-p2[0],p3[2]-p2[2]));
  var n=Math.min(40,Math.max(1,Math.ceil(len/11)));
  function lp(a,b,t){return[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];}
  for(var i=0;i<n;i++){
    var t0=i/n,t1=(i+1)/n;
    var q1=lp(p1,p4,t0),q2=lp(p2,p3,t0),q3=lp(p2,p3,t1),q4=lp(p1,p4,t1);
    A.pos.push(q1[0],q1[1],q1[2],q2[0],q2[1],q2[2],q3[0],q3[1],q3[2],q4[0],q4[1],q4[2]);
    var uu1=lerp(u1,u2,t0),uu2=lerp(u1,u2,t1);
    A.uv.push(uu1,0,uu1,v,uu2,v,uu2,0);
    for(var k=0;k<4;k++)A.col.push(col.r,col.g,col.b);
    A.idx.push(A.n,A.n+2,A.n+1,A.n,A.n+3,A.n+2);A.n+=4;
  }
}
function pushTriY(A,p1,p2,p3,col){
  [p1,p2,p3].forEach(function(p){A.pos.push(p[0],p[1],p[2]);A.uv.push(p[0]/4.5,p[2]/4.5);A.col.push(col.r,col.g,col.b);});
  A.idx.push(A.n,A.n+2,A.n+1);A.n+=3;
}
var tileMeshes=[]; /* kafle mapy: widoczne tylko w promieniu ~1 km od gracza */
function arraysToMesh(A,mat,y){
  var g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(A.pos,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(A.uv,2));
  g.setAttribute("color",new THREE.Float32BufferAttribute(A.col,3));
  g.setIndex(A.idx);g.computeVertexNormals();g.computeBoundingSphere();
  var m=new THREE.Mesh(g,mat);m.position.y=y||0;m.receiveShadow=true;scene.add(m);
  var bs=g.boundingSphere;
  if(bs&&bs.radius>40&&bs.radius<1100)
    tileMeshes.push({mesh:m,x:bs.center.x,z:bs.center.z,r:bs.radius});
  return m;
}

var roadMat=new THREE.MeshStandardMaterial({map:asphaltTex,vertexColors:true,roughness:0.94,metalness:0,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4});
applyPBR(roadMat,{map:"asphalt.jpg",normal:"asphalt-normal.jpg",rough:"asphalt-rough.jpg",normalScale:0.55});
var walkMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
applyPBR(walkMat,{map:"paving.jpg",normal:"paving-normal.jpg",normalScale:0.5});
var dashMat=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-6,polygonOffsetUnits:-6});

function tileArr(map,x,z,size){
  size=size||600;
  var k=Math.floor(x/size)+","+Math.floor(z/size);
  if(!map[k])map[k]=ribbonArrays();
  return map[k];
}
/* Szerokość jezdni z danych OSM: tag width, pasy, klasa drogi.
   S3 = dwie jezdnie po 2–3 pasy z poboczem, łącznica 1 pas,
   DW320/365/382 szerokie, powiatowe średnie, osiedlowe wąskie. */
function roadWidthOf(r){
  var w=ROAD_W[r.t]||6;
  if(r.t==="motorway")w=(r.lanes>=3)?14.2:11.6;
  else if(r.t==="motorway_link")w=6.4;
  else if(r.ref&&r.t==="secondary")w=9.0;
  else if(r.t==="secondary")w=8.2;
  else if(r.t==="tertiary_link")w=6.0;
  if(r.lanes&&r.lanes>2)w=Math.max(w,r.lanes*3.05+0.8);
  if(r.width)w=Math.max(w,Math.min(16,r.width*0.98));
  if(r.junction==="roundabout")w=Math.max(w,8.6);
  return w;
}
/* Profile wysokościowe wszystkich dróg z OSM (layer/bridge):
   - baza = wygładzony teren w węzłach sieci (jezdnia nie faluje co metr
     i nie chowa się pod trawnik — pod nią jest nasyp/pobocze),
   - mosty/wiadukty (bridge, layer>0) = punkty stałe wyniesienia:
     S3 nad DW320 (starą DK3) +6,1 m, inne wiadukty +5,2, mosty rzeczne
     niżej; łącznice i dojazdy dostają gładkie rampy (relaksacja
     harmoniczna po grafie dróg, zakotwiczona na rondzie pod spodem
     i daleko od mostu), więc eska idzie górą, a krajówka dołem. */
function computeRoadProfiles(){
  /* zagęszczenie długich odcinków: profil trzyma się terenu */
  MAP.roads.forEach(function(r){
    var maxLen=(r.t==="motorway"||r.t==="motorway_link")?19:
      (r.t==="secondary"||r.t==="tertiary")?17:15;
    var pts=[r.p[0]];
    function subdivide(a,b,depth){
      var len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      var mx=(a[0]+b[0])/2,mz=(a[1]+b[1])/2;
      var dev=Math.abs(groundY(mx,mz)-(groundY(a[0],a[1])+groundY(b[0],b[1]))/2);
      if(depth<6&&len>7.5&&(dev>0.15||len>maxLen*2.2)){
        subdivide(a,[mx,mz],depth+1);subdivide([mx,mz],b,depth+1);
      }else pts.push(b);
    }
    for(var i=0;i<r.p.length-1;i++)subdivide(r.p[i],r.p[i+1],0);
    r.p=pts;r._w=roadWidthOf(r);
  });
  function key(p){return Math.round(p[0]*2)+","+Math.round(p[1]*2);}
  var nodes={},nodeGrid={};
  function node(p){
    var cx=Math.floor(p[0]/2),cz=Math.floor(p[1]/2),best=null,bd=1.21;
    for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
      var a=nodeGrid[(cx+i)+","+(cz+j)];if(!a)continue;
      for(var q=0;q<a.length;q++){
        var d=(a[q].x-p[0])*(a[q].x-p[0])+(a[q].z-p[1])*(a[q].z-p[1]);
        if(d<bd){bd=d;best=a[q];}
      }
    }
    if(best)return best;
    var nd={x:p[0],z:p[1],terrain:groundY(p[0],p[1]),y:0,off:0,
      adj:[],elev:false,fixed:-1,anchor:false,distBridge:1e9};
    nodes[key(p)]=nd;
    var k2=cx+","+cz;(nodeGrid[k2]=nodeGrid[k2]||[]).push(nd);
    return nd;
  }
  MAP.roads.forEach(function(r){r._nodes=r.p.map(node);});
  MAP.roads.forEach(function(r){
    for(var i=0;i<r._nodes.length-1;i++){
      var a=r._nodes[i],b=r._nodes[i+1];
      var len=Math.hypot(b.x-a.x,b.z-a.z)||1;
      a.adj.push({n:b,len:len,road:r});b.adj.push({n:a,len:len,road:r});
    }
  });
  var nodeList=[];
  Object.keys(nodeGrid).forEach(function(k){
    nodeGrid[k].forEach(function(nd){nodeList.push(nd);});
  });
  roadProfileNodes=nodeList; /* ramiona skrzyżowań dla łat asfaltu */
  nodeList.forEach(function(nd){nd.y=nd.terrain;});
  for(var it=0;it<18;it++){
    nodeList.forEach(function(nd){
      if(!nd.adj.length)return;
      var sw=0,sy=0;
      nd.adj.forEach(function(e){var w=1/(e.len+5);sw+=w;sy+=e.n.y*w;});
      nd.y=nd.terrain*0.60+(sy/sw)*0.40;
    });
  }
  /* które drogi mogą być wyniesione */
  var bridgeRefs={},bridgeEnds={};
  MAP.roads.forEach(function(r){
    if(r.bridge||(r.layer&&r.layer>0)){
      if(r.ref)bridgeRefs[r.ref]=1;
      bridgeEnds[key(r.p[0])]=1;bridgeEnds[key(r.p[r.p.length-1])]=1;
    }
  });
  function elevatable(r){
    if(r.t==="motorway"||r.t==="motorway_link")return true;
    if(r.bridge||(r.layer&&r.layer>0))return true;
    if(r.ref&&bridgeRefs[r.ref])return true;
    if((r.t==="secondary"||r.t==="tertiary")&&
       (bridgeEnds[key(r.p[0])]||bridgeEnds[key(r.p[r.p.length-1])]))return true;
    return false;
  }
  MAP.roads.forEach(function(r){
    r._elev=elevatable(r);
    if(r._elev)r._nodes.forEach(function(nd){nd.elev=true;});
  });
  MAP.roads.forEach(function(r){
    if(!(r.bridge||(r.layer&&r.layer>0)))return;
    var target;
    if(r.t==="motorway"||r.t==="motorway_link")target=6.1;
    else if(r.bridge==="viaduct")target=5.2;
    else if(r.t==="secondary"||r.t==="tertiary"||r.t==="unclassified")target=2.7;
    else target=1.7;
    r._nodes.forEach(function(nd){nd.fixed=Math.max(nd.fixed,target);nd.off=nd.fixed;});
  });
  /* kotwice zerowe: styk z drogą niewyniesioną (rondo pod S3) */
  MAP.roads.forEach(function(r){
    if(r._elev)return;
    r._nodes.forEach(function(nd){if(nd.elev&&nd.fixed<0)nd.anchor=true;});
  });
  /* odległość wzdłuż sieci wyniesionej od mostu (Dijkstra) */
  var pq=[],inQ=new Set();
  nodeList.forEach(function(nd){if(nd.fixed>=0){nd.distBridge=0;pq.push(nd);inQ.add(nd);}});
  while(pq.length){
    var cur=pq.shift();inQ.delete(cur);
    cur.adj.forEach(function(e){
      if(!e.road._elev||!e.n.elev)return;
      var d=cur.distBridge+e.len;
      if(d<e.n.distBridge-0.01){e.n.distBridge=d;
        if(!inQ.has(e.n)){pq.push(e.n);inQ.add(e.n);}}
    });
  }
  MAP.roads.forEach(function(r){
    if(r.junction==="roundabout")r._nodes.forEach(function(nd){
      if(nd.fixed<0)nd.anchor=true;
    });
    /* jezdnia pod wiaduktem (DW320) i dalekie dojazdy mostów: poziom 0 */
    if(r._elev&&r.t!=="motorway"&&r.t!=="motorway_link"&&!r.bridge)
      r._nodes.forEach(function(nd){
        if(nd.fixed<0&&nd.distBridge>150)nd.anchor=true;
      });
  });
  nodeList.forEach(function(nd){
    if(nd.elev&&nd.fixed<0&&nd.distBridge>1150)nd.anchor=true;
    if(nd.anchor)nd.off=0;
  });
  /* S3 na nasypie przez cały węzeł: profil głównej jezdni opada łagodnie
     od wiaduktu, łącznice rampują od tego poziomu do ronda na dole */
  MAP.roads.forEach(function(r){
    if(r.t!=="motorway")return;
    r._nodes.forEach(function(nd){
      if(nd.distBridge<920){
        var prior=0.8+5.3*Math.exp(-nd.distBridge/620);
        if(prior>nd.fixed){nd.fixed=prior;nd.off=prior;nd.anchor=false;}
      }
    });
  });
  /* rampy: relaksacja harmoniczna między mostem a kotwicami */
  var elevNodes=nodeList.filter(function(nd){return nd.elev;});
  for(var it2=0;it2<240;it2++){
    var maxDelta=0;
    elevNodes.forEach(function(nd){
      if(nd.fixed>=0||nd.anchor)return;
      var sw=0,so=0;
      nd.adj.forEach(function(e){
        if(!e.road._elev)return;
        var w=1/(e.len+2);sw+=w;so+=e.n.off*w;
      });
      if(!sw)return;
      var nv=so/sw;
      maxDelta=Math.max(maxDelta,Math.abs(nv-nd.off));
      nd.off=nv;
    });
    if(maxDelta<0.0004)break;
  }
  /* --- profil nigdy pod terenem --- */
  nodeList.forEach(function(nd){
    if(nd.y<nd.terrain-0.02)nd.y=nd.terrain-0.02;
  });
  for(var pass=0;pass<3;pass++){
    MAP.roads.forEach(function(r){
      if(r._elev)return; /* wiadukty/rampy mają własny poziom */
      var hw2=r._w/2;
      for(var i=0;i<r.p.length-1;i++){
        var a=r.p[i],b=r.p[i+1];
        var dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
        if(len<0.5)continue;
        var nx=-dz/len,nz=dx/len;
        var na=r._nodes[i],nb=r._nodes[i+1];
        [0.25,0.5,0.75].forEach(function(t){
          var x=a[0]+dx*t,z=a[1]+dz*t;
          var terr=Math.max(groundY(x,z),
            groundY(x+nx*hw2*0.45,z+nz*hw2*0.45),
            groundY(x-nx*hw2*0.45,z-nz*hw2*0.45));
          var profY=na.y+(nb.y-na.y)*t+0.16;
          var deficit=terr+0.13-profY;
          if(deficit>0){
            na.y+=deficit*(1-t)*0.92;
            nb.y+=deficit*t*0.92;
          }
        });
      }
    });
    /* miękkie domknięcie: sąsiedzi podniesionego garbu idą w górę,
       żeby nie było uskoku na styku odcinków (tylko w górę) */
    nodeList.forEach(function(nd){
      if(!nd.adj.length||nd.elev)return;
      var sw=0,sy=0;
      nd.adj.forEach(function(e){
        if(e.road._elev)return;
        var w=1/(e.len+5);sw+=w;sy+=e.n.y*w;
      });
      if(sw&&nd.y<sy/sw-0.42)nd.y=sy/sw-0.42;
    });
  }
  MAP.roads.forEach(function(r){
    r._off=r._nodes.map(function(nd){return r._elev?nd.off:0;});
    r._y=r._nodes.map(function(nd,i){return nd.y+(r._elev?nd.off:0)+0.16;});
  });
}
/* ===== SKRZYŻOWANIA: wszystkie wloty z OSM odzwierciedlone =====
   Ramiona zbierane z węzłów sieci (też środek drogi, nie tylko końce),
   skrzyżowania T (koniec drogi na środku/poprzecznie do drugiej),
   niedomknięte końce naprzeciw siebie i ostre zakręty dwóch dróg.
   Łata asfaltu = unia pasów ramion (klin w ostrym kącie nie pokazuje
   trawy), chodnik i oznakowanie przerywają się na wlocie poprzecznym. */
function junctionArm(ux,uz,hw,y,slope,road){
  return{ux:ux,uz:uz,hw:hw,y:y,slope:slope||0,road:road,
    t:road?road.t:"",surf:road?(road.surf||""):""};
}
function addJunction(x,z,arms){
  if(!arms||arms.length<2)return null;
  /* deduplikacja ramion o tym samym kierunku (dwie jezdnie, dubel OSM) */
  arms=arms.slice().sort(function(a,b){return b.hw-a.hw;});
  var kept=[];
  arms.forEach(function(a){
    for(var i=0;i<kept.length;i++){
      var d=a.ux*kept[i].ux+a.uz*kept[i].uz;
      if(d>0.978)return; /* ten sam kierunek <12° */
    }
    kept.push(a);
  });
  if(kept.length<2)return null;
  var ys=kept.map(function(a){return a.y;}).sort(function(a,b){return a-b;});
  if(ys[ys.length-1]-ys[0]>1.35)return null; /* bezkolizyjne: wiadukt nad drogą */
  /* scal z istniejącym skrzyżowaniem w promieniu 5 m */
  var cx=Math.floor(x/20),cz=Math.floor(z/20);
  for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
    var a2=junctionGrid[(cx+i)+","+(cz+j)];if(!a2)continue;
    for(var q=0;q<a2.length;q++){
      var e=a2[q];
      if(Math.hypot(e.x-x,e.z-z)<5){
        kept.forEach(function(arm){
          var dup=false;
          e.arms.forEach(function(ea){
            if(arm.ux*ea.ux+arm.uz*ea.uz>0.978)dup=true;
          });
          if(!dup)e.arms.push(arm);
        });
        return e;
      }
    }
  }
  var jn={x:x,z:z,arms:kept};
  junctionList.push(jn);
  var k=cx+","+cz;(junctionGrid[k]=junctionGrid[k]||[]).push(jn);
  return jn;
}
function collectJunctions(){
  junctionList=[];junctionGrid={};
  /* 1) węzły sieci: skrzyżowania +, T na wspólnym węźle, ronda, zakręty */
  roadProfileNodes.forEach(function(nd){
    if(nd.adj.length<2)return;
    var arms=nd.adj.map(function(e){
      var dx=e.n.x-nd.x,dz=e.n.z-nd.z,len=Math.hypot(dx,dz)||1;
      var y0=nd.y+(e.road._elev?nd.off:0)+0.16;
      var y1=e.n.y+(e.road._elev?e.n.off:0)+0.16;
      return junctionArm(dx/len,dz/len,e.road._w/2,y0,(y1-y0)/len,e.road);
    });
    if(arms.length===2){
      var dot=arms[0].ux*arms[1].ux+arms[0].uz*arms[1].uz;
      if(dot<-0.86)return; /* prosta kontynuacja drogi, nie skrzyżowanie */
    }
    if(arms.every(function(a){return a.t==="pedestrian";}))return;
    addJunction(nd.x,nd.z,arms);
  });
  /* siatka odcinków do wykrywania T (przed zbudowaniem wstęg) */
  var segGrid={};
  MAP.roads.forEach(function(r){
    for(var i=0;i<r.p.length-1;i++){
      var seg={ax:r.p[i][0],az:r.p[i][1],bx:r.p[i+1][0],bz:r.p[i+1][1],
        w:r._w,yA:r._y[i],yB:r._y[i+1],road:r,off:(r._off[i]+r._off[i+1])/2};
      var pad=seg.w/2+8;
      var x0=Math.floor((Math.min(seg.ax,seg.bx)-pad)/40),
          x1=Math.floor((Math.max(seg.ax,seg.bx)+pad)/40);
      var z0=Math.floor((Math.min(seg.az,seg.bz)-pad)/40),
          z1=Math.floor((Math.max(seg.az,seg.bz)+pad)/40);
      for(var gx=x0;gx<=x1;gx++)for(var gz=z0;gz<=z1;gz++){
        var k=gx+","+gz;(segGrid[k]=segGrid[k]||[]).push(seg);
      }
    }
  });
  function segsNear(x,z){
    return segGrid[Math.floor(x/40)+","+Math.floor(z/40)]||[];
  }
  /* 2) skrzyżowania T: koniec drogi przy środku drugiej (też dojazdy
        service do głównych dróg i wloty kończące się na krawędzi) */
  MAP.roads.forEach(function(r){
    [0,r.p.length-1].forEach(function(idx){
      var nd=r._nodes[idx];
      if(nd.adj.length>=3)return; /* już jest węzeł skrzyżowania */
      var p=r.p[idx],next=r.p[idx===0?1:r.p.length-2];
      var best=null,bd=1e9;
      segsNear(p[0],p[1]).forEach(function(seg){
        if(seg.road===r||seg.off>1.4)return;
        var dx=seg.bx-seg.ax,dz=seg.bz-seg.az,L=dx*dx+dz*dz||1;
        var t=clamp(((p[0]-seg.ax)*dx+(p[1]-seg.az)*dz)/L,0,1);
        var qx=seg.ax+dx*t,qz=seg.az+dz*t;
        var d=Math.hypot(p[0]-qx,p[1]-qz);
        if(d<bd){bd=d;best={seg:seg,t:t,qx:qx,qz:qz};}
      });
      if(!best||bd>best.seg.w/2+5.2)return;
      if(bd<0.9&&nd.adj.length>=2)return; /* wspólny węzeł, już obsłużony */
      var seg=best.seg;
      var sdx=seg.bx-seg.ax,sdz=seg.bz-seg.az,slen=Math.hypot(sdx,sdz)||1;
      var ux=sdx/slen,uz=sdz/slen;
      var yQ=seg.yA+(seg.yB-seg.yA)*best.t;
      var slope=(seg.yB-seg.yA)/slen;
      var stemDx=next[0]-best.qx,stemDz=next[1]-best.qz;
      var stemLen=Math.hypot(stemDx,stemDz)||1;
      var yNext=r._y[idx===0?1:r.p.length-2];
      var arms=[
        junctionArm(ux,uz,seg.w/2,yQ,slope,seg.road),
        junctionArm(-ux,-uz,seg.w/2,yQ,-slope,seg.road),
        junctionArm(stemDx/stemLen,stemDz/stemLen,r._w/2,yQ,
          (yNext-yQ)/stemLen,r)
      ];
      arms[2].cap=Math.max(8.5,bd+4.5);
      addJunction(best.qx,best.qz,arms);
    });
  });
  /* 3) niedomknięte końce naprzeciw siebie (luka w danych OSM < 5 m) */
  var ends=[];
  MAP.roads.forEach(function(r){
    [0,r.p.length-1].forEach(function(idx){
      if(r._nodes[idx].adj.length!==1)return;
      ends.push({r:r,idx:idx,p:r.p[idx],
        next:r.p[idx===0?1:r.p.length-2],
        y:r._y[idx],yNext:r._y[idx===0?1:r.p.length-2]});
    });
  });
  var endGrid={};
  ends.forEach(function(e){
    var k=Math.floor(e.p[0]/20)+","+Math.floor(e.p[1]/20);
    (endGrid[k]=endGrid[k]||[]).push(e);
  });
  ends.forEach(function(e){
    var cx=Math.floor(e.p[0]/20),cz=Math.floor(e.p[1]/20);
    for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
      var a=endGrid[(cx+i)+","+(cz+j)];if(!a)continue;
      a.forEach(function(o){
        if(o===e||o.r===e.r)return;
        var d=Math.hypot(o.p[0]-e.p[0],o.p[1]-e.p[1]);
        if(d<1.2||d>5)return;
        var mx=(e.p[0]+o.p[0])/2,mz=(e.p[1]+o.p[1])/2;
        function armOf(en){
          var dx=en.next[0]-mx,dz=en.next[1]-mz,len=Math.hypot(dx,dz)||1;
          var a2=junctionArm(dx/len,dz/len,en.r._w/2,(e.y+o.y)/2,
            (en.yNext-(e.y+o.y)/2)/len,en.r);
          a2.cap=d/2+5;return a2;
        }
        addJunction(mx,mz,[armOf(e),armOf(o)]);
      });
    }
  });
  window.__junctionStats={junctions:junctionList.length,
    arms:junctionList.reduce(function(s,j){return s+j.arms.length;},0)};
}
/* czy punkt leży w pasie poprzecznego wlotu skrzyżowania (chodnik /
   oznakowanie własnej drogi ma się tam przerwać) */
function junctionBlocks(x,z,road){
  var cx=Math.floor(x/20),cz=Math.floor(z/20);
  for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
    var a=junctionGrid[(cx+i)+","+(cz+j)];if(!a)continue;
    for(var q=0;q<a.length;q++){
      var jn=a[q],dx=x-jn.x,dz=z-jn.z;
      if(dx*dx+dz*dz>289)continue;
      for(var ai=0;ai<jn.arms.length;ai++){
        var arm=jn.arms[ai];
        if(arm.road===road)continue;
        var along=dx*arm.ux+dz*arm.uz;
        var lat=Math.abs(dx*arm.uz-dz*arm.ux);
        if(along>-1.3&&lat<arm.hw+0.22)return true;
      }
    }
  }
  return false;
}
/* łaty asfaltu na skrzyżowaniach: wachlarz o promieniu unii pasów */
function buildJunctionPatches(roadT,cAsphalt,cCobble,cDirt,cPed){
  junctionList.forEach(function(jn){
    var arms=jn.arms;
    var ys=arms.map(function(a){return a.y;}).sort(function(a,b){return a-b;});
    var cy=ys[Math.floor(ys.length/2)];
    var widest=arms[0];
    arms.forEach(function(a){if(a.hw>widest.hw)widest=a;});
    var col=widest.t==="pedestrian"?cPed:
      (widest.surf==="cobblestone"||widest.surf==="sett"||
       widest.surf==="paving_stones")?cCobble:
      (widest.surf==="gravel"||widest.surf==="dirt"||widest.surf==="ground"||
       widest.surf==="unpaved"||widest.surf==="earth")?cDirt:cAsphalt;
    var minHw=Math.min.apply(null,arms.map(function(a){return a.hw;}));
    var A=tileArr(roadT,jn.x,jn.z);
    var N=44,boundary=[];
    for(var i=0;i<N;i++){
      var th=i/N*Math.PI*2,ux=Math.cos(th),uz=Math.sin(th);
      var bestR=minHw*0.92,bestArm=null,bestAlong=0;
      arms.forEach(function(arm){
        var cosd=ux*arm.ux+uz*arm.uz;
        if(cosd<0.03)return;
        var sind=Math.abs(ux*arm.uz-uz*arm.ux);
        var cap=arm.cap||Math.max(8.5,arm.hw*2.4);
        var r=Math.min(arm.hw/Math.max(sind,0.055),cap);
        if(r>bestR){bestR=r;bestArm=arm;bestAlong=r*cosd;}
      });
      var y=bestArm?bestArm.y+bestArm.slope*bestAlong:cy;
      y=clamp(y,cy-0.30-0.16*bestR,cy+0.30+0.16*bestR)-0.012;
      boundary.push([jn.x+ux*bestR,y,jn.z+uz*bestR]);
    }
    for(var bi=0;bi<N;bi++){
      pushTriY(A,[jn.x,cy-0.012,jn.z],boundary[bi],boundary[(bi+1)%N],col);
    }
  });
}
/* ===== POBOCZA I SKARPY: korytarz wzdłuż każdej jezdni =====
   Pierścienie od krawędzi asfaltu do ~9 m: utwardzone pobocze, potem
   trawiasta skarpa domykająca się do terenu. To ona przykrywa trójkąty
   siatki terenu i łaty trawnika, które na nierównościach przebijały
   jezdnię — auto nie wjeżdża już pod trawnik. Przy skrzyżowaniu
   skarpa chowa się pod poprzeczny asfalt. */
function buildRoadAprons(apronT,shoulderT){
  var rings=[ /* [odległość od krawędzi, cap wzrostu, margines nad DEM, kolor] */
    [-0.15,-0.07,-0.07,new THREE.Color(0x8d9296)],
    [1.2,0.55,0.10,new THREE.Color(0x979da1)],
    [3.0,2.0,0.14,new THREE.Color(0x5d7a44)],
    [5.5,3.8,0.16,new THREE.Color(0x52703e)],
    [9.0,99,-0.14,new THREE.Color(0x4a6a3a)]
  ];
  var stations=0;
  MAP.roads.forEach(function(r){
    if(r.t==="pedestrian")return;
    var hw=r._w/2,pts=r.p;
    /* stacje wzdłuż drogi co ~7 m z uśrednioną normalną (mitra) */
    var st=[];
    for(var i=0;i<pts.length;i++){
      var pPrev=pts[Math.max(0,i-1)],pNext=pts[Math.min(pts.length-1,i+1)];
      var dx=pNext[0]-pPrev[0],dz=pNext[1]-pPrev[1],len=Math.hypot(dx,dz)||1;
      st.push({x:pts[i][0],z:pts[i][1],y:r._y[i],off:r._off[i],
        nx:-dz/len,nz:dx/len});
      if(i<pts.length-1){
        var segLen=Math.hypot(pts[i+1][0]-pts[i][0],pts[i+1][1]-pts[i][1]);
        var nSub=Math.floor(segLen/11);
        for(var si=1;si<=nSub;si++){
          var t=si/(nSub+1);
          st.push({x:lerp(pts[i][0],pts[i+1][0],t),
            z:lerp(pts[i][1],pts[i+1][1],t),
            y:lerp(r._y[i],r._y[i+1],t),off:lerp(r._off[i],r._off[i+1],t),
            nx:-dz/len,nz:dx/len});
        }
      }
    }
    [1,-1].forEach(function(side){
      /* wierzchołki pierścieni dla każdej stacji */
      var cols=st.map(function(s){
        if(s.off>0.55)return null; /* nasyp/wiadukt ma własną skarpę */
        return rings.map(function(ring,ri){
          var dist=hw+ring[0];
          var x=s.x+s.nx*side*dist,z=s.z+s.nz*side*dist;
          var capUp=ring[1];
          /* chodnik/ścieżka rowerowa: skarpa zaczyna się ZA nimi */
          if(r._hasWalk&&ring[0]===1.2)capUp=Math.min(capUp,0.10);
          if(r._hasWalk&&r.cycleway&&ring[0]===3.0)capUp=Math.min(capUp,0.55);
          var y;
          if(ri===0)y=s.y-0.07;
          else{
            var terr=groundY(x,z)+ring[2];
            var floorY=s.y-0.05-ring[0]*0.35;
            y=clamp(terr,floorY,s.y+capUp);
          }
          /* skrzyżowanie: nie przykrywaj poprzecznej jezdni trawą */
          if(ri>0){
            var ci=roadClearanceInfo(x,z);
            if(ci.seg&&ci.seg.road!==r&&ci.clear<1.7){
              var cap2=ci.y-0.04+Math.max(0,ci.clear)*0.20;
              if(y>cap2)y=cap2;
            }
          }
          return[x,y,z];
        });
      });
      for(var si2=0;si2<st.length-1;si2++){
        if(!cols[si2]||!cols[si2+1])continue;
        stations++;
        for(var ri2=0;ri2<rings.length-1;ri2++){
          var target=ri2===0?shoulderT:apronT;
          var A=tileArr(target,(st[si2].x+st[si2+1].x)/2,
            (st[si2].z+st[si2+1].z)/2);
          var a=cols[si2][ri2],b=cols[si2][ri2+1],
              c=cols[si2+1][ri2+1],d=cols[si2+1][ri2];
          /* dwa trójkąty z kolorami pierścieni (gradient pobocze->trawa) */
          var base=A.n;
          [[a,rings[ri2][3]],[b,rings[ri2+1][3]],[c,rings[ri2+1][3]],
           [a,rings[ri2][3]],[c,rings[ri2+1][3]],[d,rings[ri2][3]]]
          .forEach(function(vc){
            A.pos.push(vc[0][0],vc[0][1],vc[0][2]);
            A.uv.push(vc[0][0]/5,vc[0][2]/5);
            A.col.push(vc[1].r,vc[1].g,vc[1].b);
          });
          if(side>0)A.idx.push(base,base+1,base+2,base+3,base+4,base+5);
          else A.idx.push(base,base+2,base+1,base+3,base+5,base+4);
          A.n+=6;
        }
      }
    });
  });
  window.__apronStats={stations:stations};
}
function buildRoads(){
  computeRoadProfiles();
  collectJunctions();
  var roadT={},walkT={},dashT={},concT={},railT={},embT={},apronT={},shoulderT={};
  var cAsphalt=new THREE.Color(0xffffff),cWalk=new THREE.Color(0xb4b9bd),cDash=new THREE.Color(0xffffff),cEdge=new THREE.Color(0xf6f8f2);
  var cCobble=new THREE.Color(0xcbb9a0),cDirt=new THREE.Color(0xb08d5f),cPed=new THREE.Color(0xd8cfc0),cCurb=new THREE.Color(0xd6dade);
  var cConc=new THREE.Color(0x9aa0a4),cRail=new THREE.Color(0xc7ccd2),cEmb=new THREE.Color(0x5d7a44),
      cShoulder=new THREE.Color(0x8d9296),cCycle=new THREE.Color(0x9c4a3c),cIsland=new THREE.Color(0x4d7a3c);
  MAP.roads.forEach(function(r){
    var w=r._w,pts=r.p,hw=w/2;
    var main=(r.t==="motorway"||r.t==="motorway_link"||r.t==="primary"||r.t==="secondary"||r.t==="tertiary"||r.t==="tertiary_link");
    var surfC=r.t==="pedestrian"?cPed:(r.surf==="cobblestone"||r.surf==="sett"||r.surf==="paving_stones")?cCobble:
      (r.surf==="gravel"||r.surf==="dirt"||r.surf==="ground"||r.surf==="unpaved"||r.surf==="earth")?cDirt:cAsphalt;
    /* chodnik: z tagu sidewalk albo w zabudowie; poza miastem pobocze */
    var mid0=pts[(pts.length/2)|0];
    var urban=Math.hypot(mid0[0],mid0[1])<2100||Math.hypot(mid0[0]+3687,mid0[1]-310)<850;
    var hasWalk=r.t!=="service"&&r.t!=="motorway"&&r.t!=="motorway_link"&&
      (r.sidewalk==="both"||r.sidewalk==="left"||r.sidewalk==="right"||
       r.t==="residential"||r.t==="living_street"||r.t==="pedestrian"||urban);
    r._hasWalk=hasWalk;
    var dist=0;
    for(var i=0;i<pts.length-1;i++){
      var ax=pts[i][0],az=pts[i][1],bx=pts[i+1][0],bz=pts[i+1][1];
      var yA=r._y[i],yB=r._y[i+1],offA=r._off[i],offB=r._off[i+1],off=(offA+offB)/2;
      var dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz);
      if(len<0.4)continue;
      var nx=-dz/len,nz=dx/len;
      var road=tileArr(roadT,(ax+bx)/2,(az+bz)/2);
      var walk=tileArr(walkT,(ax+bx)/2,(az+bz)/2);
      var dash=tileArr(dashT,(ax+bx)/2,(az+bz)/2);
      var conc=tileArr(concT,(ax+bx)/2,(az+bz)/2);
      var railA=tileArr(railT,(ax+bx)/2,(az+bz)/2);
      var emb=tileArr(embT,(ax+bx)/2,(az+bz)/2);
      /* pas wzdłuż drogi dzielony co ~4 m i przerywany na wlocie
         poprzecznego skrzyżowania (chodnik nie przecina jezdni) */
      var subStrip=function(A,o1,o2,yo1,yo2,col){
        var nSub=Math.max(1,Math.ceil(len/7));
        for(var k2=0;k2<nSub;k2++){
          var t0=k2/nSub,t1=(k2+1)/nSub,tm=(t0+t1)/2;
          var lat=(o1+o2)/2;
          if(junctionBlocks(ax+dx*tm+nx*lat,az+dz*tm+nz*lat,r))continue;
          pushQuadY(A,
            [ax+dx*t0+nx*o1,lerp(yA,yB,t0)+yo1,az+dz*t0+nz*o1],
            [ax+dx*t0+nx*o2,lerp(yA,yB,t0)+yo2,az+dz*t0+nz*o2],
            [ax+dx*t1+nx*o2,lerp(yA,yB,t1)+yo2,az+dz*t1+nz*o2],
            [ax+dx*t1+nx*o1,lerp(yA,yB,t1)+yo1,az+dz*t1+nz*o1],
            0,len/4,1,col);
        }
      };
      if(hasWalk&&off<0.4){
        var sw2=SIDEWALK_W;
        [1,-1].forEach(function(side){
          subStrip(walk,side*(hw+sw2),side*hw,0.055,0.055,cWalk);
          subStrip(walk,side*(hw+0.22),side*hw,0.085,0.085,cCurb);
        });
        if(r.cycleway)subStrip(walk,hw+sw2+1.7,hw+sw2,0.05,0.05,cCycle);
      }else if(main&&off<0.4){
        /* pobocze utwardzone poza miastem */
        [1,-1].forEach(function(side){
          subStrip(walk,side*(hw+1.05),side*hw,-0.045,-0.01,cShoulder);
        });
      }
      /* nasyp / skarpa: jezdnia wyniesiona nie wisi w powietrzu */
      if(off>0.32&&off<3.7&&!r.bridge){
        [1,-1].forEach(function(side){
          var toeA=hw+0.5+offA*1.25,toeB=hw+0.5+offB*1.25;
          pushQuadY(emb,[ax+nx*side*toeA,groundY(ax+nx*side*toeA,az+nz*side*toeA)+0.02,az+nz*side*toeA],
            [ax+nx*side*(hw+0.35),yA-0.04,az+nz*side*(hw+0.35)],
            [bx+nx*side*(hw+0.35),yB-0.04,bz+nz*side*(hw+0.35)],
            [bx+nx*side*toeB,groundY(bx+nx*side*toeB,bz+nz*side*toeB)+0.02,bz+nz*side*toeB],
            0,len/5,1,cEmb);
        });
      }
      /* płyta wiaduktu: boczna belka (fascia) pod krawędzią */
      if(off>=1.9||r.bridge){
        [1,-1].forEach(function(side){
          pushQuadY(conc,[ax+nx*side*(hw+0.28),yA-1.05,az+nz*side*(hw+0.28)],
            [ax+nx*side*(hw+0.28),yA+0.02,az+nz*side*(hw+0.28)],
            [bx+nx*side*(hw+0.28),yB+0.02,bz+nz*side*(hw+0.28)],
            [bx+nx*side*(hw+0.28),yB-1.05,bz+nz*side*(hw+0.28)],0,len/4,1,cConc);
        });
      }
      pushQuadY(road,[ax+nx*hw,yA,az+nz*hw],[ax-nx*hw,yA,az-nz*hw],
        [bx-nx*hw,yB,bz-nz*hw],[bx+nx*hw,yB,bz+nz*hw],dist/4.5,(dist+len)/4.5,w/4.5,surfC);
      /* linie krawędziowe + środkowa/pasów wg lanes i oneway */
      if(r.t!=="pedestrian"&&r.t!=="service"){
        var e1=hw-0.26,ew=main?0.20:0.15;
        [1,-1].forEach(function(side){
          subStrip(dash,side*e1,side*(e1-ew),0.045,0.045,cEdge);
        });
      }
      var laneCount=r.lanes||(r.oneway?1:2);
      if(r.t!=="service"&&r.t!=="pedestrian"&&r.t!=="living_street"&&laneCount>=2){
        var dividers=[];
        if(r.oneway){for(var li=1;li<laneCount;li++)dividers.push(-hw+li*(w/laneCount));}
        else{
          dividers.push(0);
          for(var li2=1;li2<laneCount;li2++){
            var oo=-hw+li2*(w/laneCount);
            if(Math.abs(oo)>0.5)dividers.push(oo);
          }
        }
        dividers.forEach(function(offL){
          var solid=!r.oneway&&offL===0&&(r.t==="secondary")&&r.ref;
          var step=solid?4:6,d0=solid?dist:Math.ceil(dist/step)*step;
          for(var d=d0;d<dist+len-(solid?0.1:2.6);d+=step){
            var t0=(d-dist)/len,t1=Math.min(1,(d+(solid?4.05:3)-dist)/len);
            var cx0=ax+dx*t0,cz0=az+dz*t0,cx1=ax+dx*t1,cz1=az+dz*t1;
            if(junctionBlocks((cx0+cx1)/2+nx*offL,(cz0+cz1)/2+nz*offL,r))continue;
            var yy0=yA+(yB-yA)*t0+0.045,yy1=yA+(yB-yA)*t1+0.045;
            pushQuadY(dash,[cx0+nx*(offL+0.10),yy0,cz0+nz*(offL+0.10)],
              [cx0+nx*(offL-0.10),yy0,cz0+nz*(offL-0.10)],
              [cx1+nx*(offL-0.10),yy1,cz1+nz*(offL-0.10)],
              [cx1+nx*(offL+0.10),yy1,cz1+nz*(offL+0.10)],0,1,1,cDash);
          }
        });
      }
      /* strzałki kierunku: jednokierunkowe, łącznice, ronda */
      if((r.oneway&&main)||r.junction==="roundabout"){
        var st3=40,d03=Math.ceil(dist/st3)*st3;
        for(var d3=d03;d3<dist+len-2;d3+=st3){
          var uu=(d3-dist)/len,cx3=ax+dx*uu,cz3=az+dz*uu,ux3=dx/len,uz3=dz/len;
          var yy3=yA+(yB-yA)*uu+0.05;
          var laneOff=r.junction==="roundabout"?0:(r.t==="motorway"?1.7:0.3);
          var px3=cx3-uz3*laneOff,pz3=cz3+ux3*laneOff;
          if(junctionBlocks(px3,pz3,r))continue;
          pushQuadY(dash,[px3+nx*0.55,yy3,pz3+nz*0.55],[px3-nx*0.55,yy3,pz3-nz*0.55],
            [px3+ux3*1.7,yy3,pz3+uz3*1.7],[px3+ux3*1.7,yy3,pz3+uz3*1.7],0,1,1,cDash);
          pushQuadY(dash,[px3-ux3*1.5+nx*0.16,yy3,pz3-uz3*1.5+nz*0.16],
            [px3-ux3*1.5-nx*0.16,yy3,pz3-uz3*1.5-nz*0.16],
            [px3+ux3*0.4-nx*0.16,yy3,pz3+uz3*0.4-nz*0.16],
            [px3+ux3*0.4+nx*0.16,yy3,pz3+uz3*0.4+nz*0.16],0,1,1,cDash);
        }
      }
      /* barierki: parapet betonowy + poręcz na wiadukcie/rampie S3,
         stalowa barierka na pozostałych mostach */
      var needRail=(r.t==="motorway"||r.t==="motorway_link")?(off>0.65||r.bridge):!!r.bridge;
      if(needRail){
        [1,-1].forEach(function(side){
          var ex1=ax+nx*side*(hw+0.22),ez1=az+nz*side*(hw+0.22);
          var ex2=bx+nx*side*(hw+0.22),ez2=bz+nz*side*(hw+0.22);
          if(r.t==="motorway"||r.t==="motorway_link"){
            pushQuadY(conc,[ex1,yA+0.02,ez1],[ex1,yA+0.82,ez1],[ex2,yB+0.82,ez2],[ex2,yB+0.02,ez2],0,len/3,1,cConc);
            pushQuadY(railA,[ex1-nx*side*0.14,yA+0.98,ez1-nz*side*0.14],
              [ex1+nx*side*0.14,yA+0.98,ez1+nz*side*0.14],
              [ex2+nx*side*0.14,yB+0.98,ez2+nz*side*0.14],
              [ex2-nx*side*0.14,yB+0.98,ez2-nz*side*0.14],0,len/3,1,cRail);
          }else{
            pushQuadY(railA,[ex1,yA+0.25,ez1],[ex1,yA+1.02,ez1],[ex2,yB+1.02,ez2],[ex2,yB+0.25,ez2],0,len/3,1,cRail);
          }
          addSegColliderY(ex1,ez1,ex2,ez2,0.20,Math.min(yA,yB)-0.3,Math.max(yA,yB)+1.05,
            r.t==="motorway"?"barierka S3":"barierka mostu");
        });
      }
      dist+=len;
      var seg={ax:ax,az:az,bx:bx,bz:bz,name:r.n||"",w:w,t:r.t,
        surf:r.surf||"",oneway:!!r.oneway,ref:r.ref||"",oldRef:r.oldRef||"",
        yA:yA,yB:yB,off:off,bridge:!!r.bridge,layer:r.layer||0,
        lanes:r.lanes||0,maxspeed:r.maxspeed||0,junction:r.junction||"",
        dest:r.dest||"",road:r,_id:allRoadSegs.length};
      allRoadSegs.push(seg);roadGridAdd(seg);
      if(r.t!=="service"&&r.t!=="pedestrian"){
        roadSegs.push(seg);
        gridAdd([Math.floor((ax+bx)/2/40),Math.floor((az+bz)/2/40)],{seg:seg});
      }
    }
    /* traffic graph edge (whole way, z wysokościami profilu) */
    if(r.t!=="service"&&r.t!=="pedestrian"&&pts.length>=2){
      var key2=function(p){return Math.round(p[0]*2)+","+Math.round(p[1]*2);};
      var ka=key2(pts[0]),kb=key2(pts[pts.length-1]);
      graphNodes[ka]=graphNodes[ka]||{x:pts[0][0],z:pts[0][1],y:r._y[0],edges:[]};
      graphNodes[kb]=graphNodes[kb]||{x:pts[pts.length-1][0],z:pts[pts.length-1][1],y:r._y[r._y.length-1],edges:[]};
      var pts3=pts.map(function(p,pi){return[p[0],p[1],r._y[pi]];});
      var edge={pts:pts3,w:w,t:r.t,name:r.n||"",a:ka,b:kb,oneway:!!r.oneway,
        surf:r.surf||"",ref:r.ref||"",oldRef:r.oldRef||"",lanes:r.lanes||0,
        maxspeed:r.maxspeed||0,junction:r.junction||"",dest:r.dest||"",
        bridge:!!r.bridge,layer:r.layer||0};
      graphEdges.push(edge);
      graphNodes[ka].edges.push(edge);graphNodes[kb].edges.push(edge);
    }
  });
  splitGraphAtJunctions();
  /* łaty asfaltu na WSZYSTKICH skrzyżowaniach (unia pasów ramion)
     + pobocza/skarpy wzdłuż jezdni (trawnik nie przebija asfaltu) */
  buildJunctionPatches(roadT,cAsphalt,cCobble,cDirt,cPed);
  buildRoadAprons(apronT,shoulderT);
  /* wyspy rond (też rondo pod wiaduktem S3 na DW320/starej DK3) */
  MAP.roads.forEach(function(r){
    if(r.junction!=="roundabout"||r.p.length<9)return;
    var f=r.p[0],l=r.p[r.p.length-1];
    if(Math.hypot(f[0]-l[0],f[1]-l[1])>2.5)return;
    var cx=0,cz=0;r.p.forEach(function(p){cx+=p[0];cz+=p[1];});
    cx/=r.p.length;cz/=r.p.length;
    var avgR=0;r.p.forEach(function(p){avgR+=Math.hypot(p[0]-cx,p[1]-cz);});
    avgR/=r.p.length;
    var islandR=avgR-r._w/2+0.55;
    if(islandR<1.8)return;
    var iy=r._y.reduce(function(a,b){return a+b;},0)/r._y.length+0.26;
    var A=tileArr(embT,cx,cz),C=tileArr(concT,cx,cz);
    var nSeg=22;
    for(var si=0;si<nSeg;si++){
      var a1=si/nSeg*Math.PI*2,a2=(si+1)/nSeg*Math.PI*2;
      var p1=[cx+Math.cos(a1)*islandR,iy,cz+Math.sin(a1)*islandR];
      var p2=[cx+Math.cos(a2)*islandR,iy,cz+Math.sin(a2)*islandR];
      pushTriY(A,[cx,iy+0.05,cz],p1,p2,cIsland);
      pushQuadY(C,[p1[0],iy-0.30,p1[2]],[p1[0],iy,p1[2]],[p2[0],iy,p2[2]],[p2[0],iy-0.30,p2[2]],0,1,1,cCurb);
    }
    addCircCollider(cx,cz,Math.max(1.2,islandR-0.4),0.55,"wyspa ronda");
  });
  /* filary wiaduktów: ramy portalowe poza jezdnią pod spodem */
  var pierMat=new THREE.MeshStandardMaterial({color:0x8f959a,roughness:0.85});
  MAP.roads.forEach(function(r){
    if(!r.bridge||(r.t!=="motorway"&&r.t!=="secondary"&&r.t!=="tertiary"))return;
    var total=0;
    for(var i=0;i<r.p.length-1;i++)total+=Math.hypot(r.p[i+1][0]-r.p[i][0],r.p[i+1][1]-r.p[i][1]);
    if(total<20)return;
    var nPiers=Math.max(1,Math.round(total/34));
    for(var pi=1;pi<=nPiers;pi++){
      var target=total*pi/(nPiers+1),acc=0,px=0,pz=0,py=0,ang=0;
      for(var j=0;j<r.p.length-1;j++){
        var a=r.p[j],b=r.p[j+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
        if(acc+len>=target){
          var t=(target-acc)/(len||1);
          px=a[0]+(b[0]-a[0])*t;pz=a[1]+(b[1]-a[1])*t;
          py=r._y[j]+(r._y[j+1]-r._y[j])*t;
          ang=Math.atan2(b[0]-a[0],b[1]-a[1]);break;
        }
        acc+=len;
      }
      var nx2=Math.cos(ang),nz2=-Math.sin(ang);
      var span=r._w/2+1.7,gy=groundY(px,pz);
      var beam=new THREE.Mesh(new THREE.BoxGeometry(span*2,0.85,1.15),pierMat);
      beam.position.set(px,py-1.45,pz);beam.rotation.y=ang;
      beam.castShadow=true;beam.receiveShadow=true;scene.add(beam);
      [-1,1].forEach(function(side){
        var cxp=px+nx2*side*span,czp=pz+nz2*side*span;
        var cgy=groundY(cxp,czp),hgt=Math.max(1,py-1.85-cgy);
        var col=new THREE.Mesh(new THREE.CylinderGeometry(0.62,0.72,hgt,12),pierMat);
        col.position.set(cxp,cgy+hgt/2,czp);col.castShadow=true;col.receiveShadow=true;
        scene.add(col);
        var foot=new THREE.Mesh(new THREE.BoxGeometry(2.0,0.55,2.0),pierMat);
        foot.position.set(cxp,cgy+0.24,czp);foot.rotation.y=ang;scene.add(foot);
        addCircColliderY(cxp,czp,0.78,cgy-0.2,py-0.6,"filar wiaduktu");
      });
      labelLOD.push({obj:beam,x:px,z:pz,maxD:900});
    }
  });
  /* przejścia dla pieszych (zebra) z OSM, na wysokości jezdni */
  (MAP.crossings||[]).forEach(function(c){
    var seg=nearestRoadSeg(c[0],c[1],26);if(!seg||seg.t==="motorway")return;
    var dx2=seg.bx-seg.ax,dz2=seg.bz-seg.az,len2=Math.hypot(dx2,dz2)||1;
    var ux=dx2/len2,uz=dz2/len2,nx=-uz,nz=ux,hw2=seg.w/2-0.35;
    var cy=(seg.y!==undefined?seg.y:groundY(c[0],c[1])+0.16)+0.05;
    var dash=tileArr(dashT,c[0],c[1]);
    for(var si=-2;si<=2;si++){
      var ox=c[0]+ux*si*0.85,oz=c[1]+uz*si*0.85;
      pushQuadY(dash,[ox+nx*hw2+ux*0.28,cy,oz+nz*hw2+uz*0.28],[ox-nx*hw2+ux*0.28,cy,oz-nz*hw2+uz*0.28],
        [ox-nx*hw2-ux*0.28,cy,oz-nz*hw2-uz*0.28],[ox+nx*hw2-ux*0.28,cy,oz+nz*hw2-uz*0.28],0,1,1,cEdge);
    }
  });
  var concMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.9,side:THREE.DoubleSide});
  applyPBR(concMat,{map:"concrete.jpg",normal:"concrete-normal.jpg",normalScale:0.4});
  var railMat2=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.38,metalness:0.75,side:THREE.DoubleSide});
  var embMat=new THREE.MeshStandardMaterial({map:grassTex,vertexColors:true,roughness:1,side:THREE.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
  applyPBR(embMat,{map:"grass.jpg",normal:"grass-normal.jpg",normalScale:0.35});
  var apronMat=new THREE.MeshStandardMaterial({map:grassTex,vertexColors:true,roughness:1,side:THREE.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  applyPBR(apronMat,{map:"grass.jpg",normal:"grass-normal.jpg",normalScale:0.35});
  var shoulderMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.97,side:THREE.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
  applyPBR(shoulderMat,{map:"gravel.jpg",normal:"gravel-normal.jpg",normalScale:0.55});
  Object.keys(apronT).forEach(function(k){arraysToMesh(apronT[k],apronMat,0).renderOrder=0;});
  Object.keys(shoulderT).forEach(function(k){arraysToMesh(shoulderT[k],shoulderMat,0).renderOrder=1;});
  Object.keys(embT).forEach(function(k){arraysToMesh(embT[k],embMat,0).renderOrder=0;});
  Object.keys(walkT).forEach(function(k){arraysToMesh(walkT[k],walkMat,0).renderOrder=1;});
  Object.keys(roadT).forEach(function(k){arraysToMesh(roadT[k],roadMat,0).renderOrder=3;});
  Object.keys(concT).forEach(function(k){var cm=arraysToMesh(concT[k],concMat,0);cm.castShadow=true;cm.renderOrder=3;});
  Object.keys(railT).forEach(function(k){arraysToMesh(railT[k],railMat2,0).renderOrder=4;});
  Object.keys(dashT).forEach(function(k){var dm=arraysToMesh(dashT[k],dashMat,0);dm.receiveShadow=false;dm.renderOrder=4;});
}

/* Skrzyżowania T: koniec jednej drogi leży na środku drugiej (OSM tak
   rysuje dojazdy do DW365 w Piotrowicach). Bez podziału graf ruchu i
   nawigacja nie widzą połączenia — dzielimy drogę w punkcie styku. */
function splitGraphAtJunctions(){
  /* jeden przebieg: siatka krawędzi, kandydaci na podział, przebudowa */
  var grid={};
  graphEdges.forEach(function(e,ei){
    var xs=e.pts.map(function(q){return q[0];}),zs=e.pts.map(function(q){return q[1];});
    var x0=Math.floor((Math.min.apply(null,xs)-8)/40),x1=Math.floor((Math.max.apply(null,xs)+8)/40);
    var z0=Math.floor((Math.min.apply(null,zs)-8)/40),z1=Math.floor((Math.max.apply(null,zs)+8)/40);
    for(var gx=x0;gx<=x1;gx++)for(var gz=z0;gz<=z1;gz++){
      var k=gx+","+gz;(grid[k]=grid[k]||[]).push(ei);
    }
  });
  var splitsByEdge={};
  Object.keys(graphNodes).forEach(function(nk){
    var node=graphNodes[nk];
    var cand=grid[Math.floor(node.x/40)+","+Math.floor(node.z/40)]||[];
    var seen={};
    cand.forEach(function(ei){
      if(seen[ei])return;seen[ei]=1;
      var e=graphEdges[ei];
      if(e.a===nk||e.b===nk)return;
      var acc=0,total=edgeLength(e);
      for(var i=0;i<e.pts.length-1;i++){
        var a=e.pts[i],b=e.pts[i+1];
        var dx=b[0]-a[0],dz=b[1]-a[1],L=dx*dx+dz*dz||1,len=Math.sqrt(L);
        var t=clamp(((node.x-a[0])*dx+(node.z-a[1])*dz)/L,0,1);
        var qx=a[0]+dx*t,qz=a[1]+dz*t;
        var d=Math.hypot(node.x-qx,node.z-qz),along=acc+len*t;
        if(d<6&&along>9&&along<total-9){
          (splitsByEdge[ei]=splitsByEdge[ei]||[]).push(
            {nodeKey:nk,along:along,proj:[qx,qz,(a[2]||0)+((b[2]||0)-(a[2]||0))*t]});
          break;
        }
        acc+=len;
      }
    });
  });
  var newEdges=[];
  graphEdges.forEach(function(e,ei){
    var splits=splitsByEdge[ei];
    if(!splits||!splits.length){newEdges.push(e);return;}
    splits.sort(function(a,b){return a.along-b.along;});
    /* punkty łamanej z wstawionymi punktami podziału */
    var pts=[],acc=0,si=0;
    pts.push(e.pts[0]);
    for(var i=0;i<e.pts.length-1;i++){
      var a=e.pts[i],b=e.pts[i+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      while(si<splits.length&&splits[si].along<=acc+len){
        splits[si].ptIndex=pts.length;
        pts.push(splits[si].proj);si++;
      }
      pts.push(b);acc+=len;
    }
    var prevKey=e.a,prevIdx=0;
    splits.forEach(function(sp){
      if(sp.ptIndex===undefined||sp.ptIndex<=prevIdx)return;
      newEdges.push(Object.assign({},e,{pts:pts.slice(prevIdx,sp.ptIndex+1),
        a:prevKey,b:sp.nodeKey}));
      prevKey=sp.nodeKey;prevIdx=sp.ptIndex;
    });
    newEdges.push(Object.assign({},e,{pts:pts.slice(prevIdx),a:prevKey}));
  });
  graphEdges=newEdges;
  Object.keys(graphNodes).forEach(function(k){graphNodes[k].edges=[];});
  graphEdges.forEach(function(e){
    graphNodes[e.a].edges.push(e);graphNodes[e.b].edges.push(e);
  });
}
function nearestRoadSeg(x,z,maxD,yHint){
  var best=null,bd=(maxD||1e9)*(maxD||1e9);
  var cand=[];
  gridQuery(x,z).forEach(function(it){if(it.seg)cand.push(it.seg);});
  if(!cand.length)cand=roadSegs;
  for(var i=0;i<cand.length;i++){
    var s=cand[i];
    if(yHint===undefined&&(s.off||0)>2.6)continue;
    var dx=s.bx-s.ax,dz=s.bz-s.az,L=dx*dx+dz*dz||1;
    var t=clamp(((x-s.ax)*dx+(z-s.az)*dz)/L,0,1);
    var qx=s.ax+dx*t,qz=s.az+dz*t,d=(x-qx)*(x-qx)+(z-qz)*(z-qz);
    if(yHint!==undefined)d+=Math.pow(Math.abs(segYAt(s,t)-yHint)*2.2,2);
    if(d<bd){bd=d;best={seg:s,qx:qx,qz:qz,d:Math.sqrt(d),t:t};}
  }
  if(!best)return null;
  return Object.assign({},best.seg,{qx:best.qx,qz:best.qz,d:best.d,t:best.t,
    y:segYAt(best.seg,best.t)});
}
/* ścieżki, chodniki, drogi gruntowe, parkingi z obrysów OSM */
function buildPathsAndParking(){
  var pathT={},trackT={},parkT={},lineT={};
  var cFoot=new THREE.Color(0x9aa0a3),cCycle=new THREE.Color(0x9c4a3c),cTrack=new THREE.Color(0x8a7350),
      cPark=new THREE.Color(0x565b61),cLine=new THREE.Color(0xe8ecee);
  (MAP.paths||[]).forEach(function(r){
    var w=r.t==="cycleway"?2.2:r.t==="track"?3.0:r.t==="steps"?1.6:r.t==="platform"?2.6:1.8;
    var col=r.t==="cycleway"?cCycle:r.t==="track"?cTrack:cFoot;
    if(r.surf==="asphalt"||r.surf==="paving_stones")col=cFoot;
    if(r.surf==="gravel"||r.surf==="dirt"||r.surf==="ground")col=cTrack;
    for(var i=0;i<r.p.length-1;i++){
      var a=r.p[i],b=r.p[i+1],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      if(len<0.4)continue;
      var nx=-dz/len,nz=dx/len,hw=w/2;
      var isTrack=(r.t==="track"||r.t==="path")&&r.surf!=="asphalt"&&r.surf!=="paving_stones";
      var A=tileArr(isTrack?trackT:pathT,(a[0]+b[0])/2,(a[1]+b[1])/2);
      var py=r.bridge?0.55:0.09;
      pushQuad(A,[a[0]+nx*hw,py,a[1]+nz*hw],[a[0]-nx*hw,py,a[1]-nz*hw],
        [b[0]-nx*hw,py,b[1]-nz*hw],[b[0]+nx*hw,py,b[1]+nz*hw],0,len/3,1,col);
    }
  });
  (MAP.parking||[]).forEach(function(pts){
    if(pts.length<3)return;
    var cx=0,cz=0;pts.forEach(function(p){cx+=p[0];cz+=p[1];});cx/=pts.length;cz/=pts.length;
    var A=tileArr(parkT,cx,cz,600),L=tileArr(lineT,cx,cz,600);
    triangulateInto(A,pts,0.13,cPark,undefined,16,0.5,0.06);
    /* linie miejsc postojowych wzdłuż najdłuższej krawędzi */
    var best=null,bl=0;
    for(var i=0;i<pts.length;i++){
      var a=pts[i],b=pts[(i+1)%pts.length],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(l>bl){bl=l;best=[a,b];}
    }
    if(best&&bl>14){
      var dx=best[1][0]-best[0][0],dz=best[1][1]-best[0][1],ux=dx/bl,uz=dz/bl;
      var nx=-uz,nz=ux;
      if((cx-best[0][0])*nx+(cz-best[0][1])*nz<0){nx=-nx;nz=-nz;}
      var nBays=Math.min(40,Math.floor(bl/2.6));
      for(var bi=0;bi<=nBays;bi++){
        var px=best[0][0]+ux*bi*2.6,pz=best[0][1]+uz*bi*2.6;
        pushQuad(L,[px+nx*0.4+ux*0.07,0.175,pz+nz*0.4+uz*0.07],[px+nx*0.4-ux*0.07,0.175,pz+nz*0.4-uz*0.07],
          [px+nx*5.2-ux*0.07,0.175,pz+nz*5.2-uz*0.07],[px+nx*5.2+ux*0.07,0.175,pz+nz*5.2+uz*0.07],0,1,1,cLine);
      }
      /* linia zamykająca rząd miejsc + obwód parkingu */
      pushQuad(L,[best[0][0]+nx*5.2,0.175,best[0][1]+nz*5.2],
        [best[0][0]+nx*5.35,0.175,best[0][1]+nz*5.35],
        [best[0][0]+ux*nBays*2.6+nx*5.35,0.175,best[0][1]+uz*nBays*2.6+nz*5.35],
        [best[0][0]+ux*nBays*2.6+nx*5.2,0.175,best[0][1]+uz*nBays*2.6+nz*5.2],0,1,1,cLine);
    }
  });
  Object.keys(pathT).forEach(function(k){arraysToMesh(pathT[k],walkMat,0).renderOrder=1;});
  /* drogi polne i leśne: ubity grunt/żwir, koleiny w kolorze ziemi */
  var dirtMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,side:THREE.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  applyPBR(dirtMat,{map:"gravel.jpg",normal:"gravel-normal.jpg",normalScale:0.7});
  Object.keys(trackT).forEach(function(k){arraysToMesh(trackT[k],dirtMat,0).renderOrder=1;});
  var parkMat=new THREE.MeshStandardMaterial({map:asphaltTex,vertexColors:true,roughness:0.96,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3});
  applyPBR(parkMat,{map:"asphalt.jpg",normal:"asphalt-normal.jpg",rough:"asphalt-rough.jpg",normalScale:0.5});
  Object.keys(parkT).forEach(function(k){arraysToMesh(parkT[k],parkMat,0).renderOrder=2;});
  Object.keys(lineT).forEach(function(k){var m=arraysToMesh(lineT[k],dashMat,0);m.receiveShadow=false;m.renderOrder=4;});
}
/* triangulacja wielokąta (też wklęsłego) do tablicy wierzchołków */
function triangulateInto(A,pts,y,col,flatY,maxE,capClear,capDrop){
  /* flatY podane = powierzchnia płaska (woda w stawie/zalewie);
     bez = drapowanie na terenie z podziałem dużych trójkątów.
     Przy jezdni łata (trawnik, pole, parking) chowa się POD asfalt —
     wielokąty OSM zachodzą na drogi i na nierównościach ich trójkąty
     przykrywały jezdnię razem z autem. */
  var yCache={};
  function Y(x,z){
    if(flatY!==undefined)return flatY+y;
    var ck=Math.round(x*50)+","+Math.round(z*50);
    if(yCache[ck]!==undefined)return yCache[ck];
    var out=groundY(x,z)+y+0.05;
    if(allRoadSegs.length&&capClear!==undefined){
      var ci=roadClearanceInfo(x,z);
      if(ci.seg&&ci.clear<capClear){
        var cap=ci.y-capDrop+Math.max(0,ci.clear)*0.10;
        if(out>cap)out=cap;
      }
    }
    yCache[ck]=out;
    return out;
  }
  function tri(a,b,c,depth){
    var maxEdge=Math.max(Math.hypot(a[0]-b[0],a[1]-b[1]),
      Math.hypot(b[0]-c[0],b[1]-c[1]),Math.hypot(c[0]-a[0],c[1]-a[1]));
    if(flatY===undefined&&maxEdge>(maxE||120)&&depth<6){
      var ab=[(a[0]+b[0])/2,(a[1]+b[1])/2],bc=[(b[0]+c[0])/2,(b[1]+c[1])/2],
          ca=[(c[0]+a[0])/2,(c[1]+a[1])/2];
      tri(a,ab,ca,depth+1);tri(ab,b,bc,depth+1);tri(ca,bc,c,depth+1);tri(ab,bc,ca,depth+1);
      return;
    }
    var base=A.n;
    [a,b,c].forEach(function(p){
      A.pos.push(p[0],Y(p[0],p[1]),p[1]);A.uv.push(p[0]/6,p[1]/6);A.col.push(col.r,col.g,col.b);
    });
    A.idx.push(base,base+2,base+1);A.n+=3;
  }
  var contour=pts.map(function(p){return new THREE.Vector2(p[0],p[1]);});
  var faces;
  try{faces=THREE.ShapeUtils.triangulateShape(contour,[]);}catch(e){faces=[];}
  if(!faces||!faces.length){
    var cx=0,cz=0;pts.forEach(function(p){cx+=p[0];cz+=p[1];});cx/=pts.length;cz/=pts.length;
    for(var i=0;i<pts.length;i++)tri(pts[i],pts[(i+1)%pts.length],[cx,cz],0);
    return;
  }
  faces.forEach(function(f){tri(pts[f[0]],pts[f[1]],pts[f[2]],0);});
}

var WALL_COLORS={
  house:[0xf4ead6,0xefe0c2,0xf7f0e0,0xe8d3ae,0xf0dcc0,0xe6e2d4,0xf2e2c8,0xe9d8c8,0xdfe4d8,0xf6e8d2],
  tenement:[0xeed9ae,0xe6cfa4,0xf0e0c0,0xdfc09a,0xe8d2b2,0xd9bfa4,0xeadfc6,0xe2cbb0,0xdcc7a8,0xe9d3ac],
  block:[0xe3ded2,0xd9d5c8,0xcfd8da,0xd8d2c2,0xe6d8c4,0xd2dcd2,0xe8dcc8,0xdcd0c4,0xc9d4dc,0xe2d6c6],
  ind:[0xd8d2c4,0xcfc8ba,0xdcd6ca,0xc4beb2,0xd2c6b4,0xc9cdd0]
};
var ROOF_COLORS=[0x8a4632,0x75402f,0x93503a,0x5c4a42,0x6d352b,0x4c4c52,0x7c4a34,0x3f4248];
var FLAT_ROOF_COLORS=[0x4a4d50,0x55524c,0x42464a,0x5d5850];
function facadeMat(tex){
  return new THREE.MeshStandardMaterial({map:tex,emissiveMap:windowsGlowTex,emissive:0xffc37a,emissiveIntensity:0,vertexColors:true,roughness:0.92,metalness:0});
}
var buildingMats={house:facadeMat(houseTex),tenement:facadeMat(tenementTex),block:facadeMat(blockTex),ind:facadeMat(indTex)};
applyPBR(buildingMats.house,{normal:"plaster-normal.jpg",repeat:[5,5],normalScale:0.35});
applyPBR(buildingMats.tenement,{normal:"brick-normal.jpg",repeat:[6,6],normalScale:0.45});
applyPBR(buildingMats.block,{normal:"concrete-normal.jpg",repeat:[4,4],normalScale:0.35});
applyPBR(buildingMats.ind,{normal:"concrete-normal.jpg",repeat:[5,5],normalScale:0.4});
var buildingMat=buildingMats.tenement; /* zgodność: nocne świecenie okien ustawia wszystkie */

/* --- geometria budynków: obrys OSM odsunięty od jezdni i chodnika --- */
function segSegClosest(a,b,c,d){
  /* zwraca {d, px,pz (punkt na ab), qx,qz (punkt na cd)} */
  function ptSeg(px,pz,x1,z1,x2,z2){
    var dx=x2-x1,dz=z2-z1,L=dx*dx+dz*dz||1;
    var t=clamp(((px-x1)*dx+(pz-z1)*dz)/L,0,1);
    var qx=x1+dx*t,qz=z1+dz*t;
    return{d:Math.hypot(px-qx,pz-qz),qx:qx,qz:qz};
  }
  var best=null;
  var cand=[
    (function(){var r=ptSeg(a[0],a[1],c[0],c[1],d[0],d[1]);return{d:r.d,px:a[0],pz:a[1],qx:r.qx,qz:r.qz};})(),
    (function(){var r=ptSeg(b[0],b[1],c[0],c[1],d[0],d[1]);return{d:r.d,px:b[0],pz:b[1],qx:r.qx,qz:r.qz};})(),
    (function(){var r=ptSeg(c[0],c[1],a[0],a[1],b[0],b[1]);return{d:r.d,px:r.qx,pz:r.qz,qx:c[0],qz:c[1]};})(),
    (function(){var r=ptSeg(d[0],d[1],a[0],a[1],b[0],b[1]);return{d:r.d,px:r.qx,pz:r.qz,qx:d[0],qz:d[1]};})()
  ];
  for(var i=0;i<4;i++)if(!best||cand[i].d<best.d)best=cand[i];
  /* przecięcie odcinków = odległość 0 */
  var r1x=b[0]-a[0],r1z=b[1]-a[1],r2x=d[0]-c[0],r2z=d[1]-c[1];
  var den=r1x*r2z-r1z*r2x;
  if(Math.abs(den)>1e-9){
    var t=((c[0]-a[0])*r2z-(c[1]-a[1])*r2x)/den;
    var u=((c[0]-a[0])*r1z-(c[1]-a[1])*r1x)/den;
    if(t>=0&&t<=1&&u>=0&&u<=1){
      var ix=a[0]+r1x*t,iz=a[1]+r1z*t;
      return{d:0,px:ix,pz:iz,qx:ix,qz:iz};
    }
  }
  return best;
}
var roadClearGrid=null;
function buildRoadClearGrid(){
  roadClearGrid={};
  roadSegs.forEach(function(s){
    if((s.off||0)>2.6)return; /* wiadukt nad budynkiem go nie spycha */
    var pad=s.w/2+SIDEWALK_W+9;
    var minx=Math.min(s.ax,s.bx)-pad,maxx=Math.max(s.ax,s.bx)+pad;
    var minz=Math.min(s.az,s.bz)-pad,maxz=Math.max(s.az,s.bz)+pad;
    for(var gx=Math.floor(minx/40);gx<=Math.floor(maxx/40);gx++)
      for(var gz=Math.floor(minz/40);gz<=Math.floor(maxz/40);gz++){
        var k=gx+","+gz;(roadClearGrid[k]=roadClearGrid[k]||[]).push(s);
      }
  });
}
/* Najmniejszy luz między obrysem a krawędzią chodnika (ujemny = budynek
   stoi na chodniku/jezdni) + kierunek odsunięcia. Drogi i budynki mają tę
   samą transformację OSM; kolizje biorą się z szerokości jezdni i obrysów
   przy samej drodze, więc budynek odsuwamy prostopadle od osi drogi. */
var clearStamp=0;
function buildingRoadClearance(pts,cx,cz){
  clearStamp++;
  var list=[];
  var gx0=Math.floor(cx/40),gz0=Math.floor(cz/40);
  for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
    var a=roadClearGrid[(gx0+i)+","+(gz0+j)];
    if(a)for(var q=0;q<a.length;q++)if(a[q]._cs!==clearStamp){a[q]._cs=clearStamp;list.push(a[q]);}
  }
  var minx=1e9,maxx=-1e9,minz=1e9,maxz=-1e9;
  pts.forEach(function(p){minx=Math.min(minx,p[0]);maxx=Math.max(maxx,p[0]);minz=Math.min(minz,p[1]);maxz=Math.max(maxz,p[1]);});
  var best=null;
  for(var s=0;s<list.length;s++){
    var seg=list[s],need=seg.w/2+SIDEWALK_W+0.25;
    /* szybkie odrzucenie po bboxach */
    var bdx=Math.max(Math.min(seg.ax,seg.bx)-maxx,minx-Math.max(seg.ax,seg.bx),0);
    var bdz=Math.max(Math.min(seg.az,seg.bz)-maxz,minz-Math.max(seg.az,seg.bz),0);
    if(bdx*bdx+bdz*bdz>need*need)continue;
    for(var e=0;e<pts.length;e++){
      var r=segSegClosest(pts[e],pts[(e+1)%pts.length],[seg.ax,seg.az],[seg.bx,seg.bz]);
      var clear=r.d-need;
      if(!best||clear<best.clear)best={clear:clear,r:r,seg:seg};
    }
    if(best&&best.clear<-5)break; /* krok i tak ograniczony, kierunek znany */
  }
  return best;
}
function pushBuildingOffRoad(pts,area){
  var maxShift=area>1600?2.2:22,shifted=0;
  for(var iter=0;iter<8;iter++){
    var cx=0,cz=0;
    pts.forEach(function(p){cx+=p[0];cz+=p[1];});
    cx/=pts.length;cz/=pts.length;
    var hit=buildingRoadClearance(pts,cx,cz);
    if(!hit||hit.clear>=-0.02)return{pts:pts,shifted:shifted,clear:hit?hit.clear:99};
    var dx=hit.r.px-hit.r.qx,dz=hit.r.pz-hit.r.qz,d=Math.hypot(dx,dz);
    if(hit.r.d<0.3){
      /* droga przecina obrys: odsuwaj prostopadle do osi drogi,
         na stronę środka budynku (inaczej budynek "jedzie" wzdłuż drogi) */
      var sx=hit.seg.bx-hit.seg.ax,sz=hit.seg.bz-hit.seg.az,sl=Math.hypot(sx,sz)||1;
      dx=-sz/sl;dz=sx/sl;d=1;
      if((cx-hit.r.qx)*dx+(cz-hit.r.qz)*dz<0){dx=-dx;dz=-dz;}
    }else if(d<0.05){dx=cx-hit.r.qx;dz=cz-hit.r.qz;d=Math.hypot(dx,dz);}
    if(d<0.05){dx=1;dz=0;d=1;}
    var step=Math.min(-hit.clear+0.05,3.2,maxShift-shifted);
    if(step<=0.01)return{pts:pts,shifted:shifted,clear:hit.clear};
    dx=dx/d*step;dz=dz/d*step;
    pts=pts.map(function(p){return[p[0]+dx,p[1]+dz];});
    shifted+=step;
  }
  var cx2=0,cz2=0;
  pts.forEach(function(p){cx2+=p[0];cz2+=p[1];});
  cx2/=pts.length;cz2/=pts.length;
  var hit2=buildingRoadClearance(pts,cx2,cz2);
  /* ostateczność (budynek między dwiema drogami / droga przez obrys):
     lekko zwęź obrys ku środkowi, aż zejdzie z jezdni */
  for(var shrink=0;hit2&&hit2.clear<-(SIDEWALK_W+0.25)&&shrink<7&&area<1200;shrink++){
    pts=pts.map(function(p){return[cx2+(p[0]-cx2)*0.86,cz2+(p[1]-cz2)*0.86];});
    hit2=buildingRoadClearance(pts,cx2,cz2);
  }
  return{pts:pts,shifted:shifted,clear:hit2?hit2.clear:99};
}

var modelPlacements=[]; /* domy/sklepy zastępowane modelami Kenney (CC0) */
var modelFallbackMeshes={house:[],ind:[]};
function buildBuildings(){
  if(!roadClearGrid)buildRoadClearGrid();
  var wallsT={house:{},tenement:{},block:{},ind:{}},roofsT={},trimT={};
  /* bryły OSM dla budynków z modelem: widoczne tylko do czasu wczytania
     GLB (albo na stałe, gdyby model się nie pobrał) */
  var fbT={house:{walls:{},roofs:{},trim:{}},ind:{walls:{},roofs:{},trim:{}}};
  var stats={total:0,shifted:0,skipped:0,onRoad:0,balconies:0,byStyle:{}};
  window.__bldStats=stats;
  MAP.buildings.forEach(function(b,bi){
    var pts=b.p;
    if(pts.length<3)return;
    var cx=0,cz=0;
    pts.forEach(function(p){cx+=p[0];cz+=p[1];});
    cx/=pts.length;cz/=pts.length;
    /* własne budynki (dom, Andora, szkoła, kościół) zastępują bryły z OSM */
    var customSpots=[[-3687,310,20],[-2817,-518,13],[-3407,113,17],[-2734,-459,13]];
    for(var cs=0;cs<customSpots.length;cs++)
      if(Math.hypot(cx-customSpots[cs][0],cz-customSpots[cs][1])<customSpots[cs][2])return;
    var polyArea=0;
    for(var pa=0;pa<pts.length;pa++){var pq=pts[(pa+1)%pts.length];polyArea+=pts[pa][0]*pq[1]-pq[0]*pts[pa][1];}
    var area=Math.abs(polyArea)/2;
    if(area<8)return;
    stats.total++;
    /* --- odsunięcie od jezdni i chodnika --- */
    var pushed=pushBuildingOffRoad(pts,area);
    pts=pushed.pts;
    if(pushed.shifted>0.05)stats.shifted++;
    if(pushed.clear<-0.02){
      /* dalej na jezdni albo chodniku po odsunięciu i zwężeniu: budynek
         znika z gry — żaden nie stoi na asfalcie ani na chodniku */
      stats.skipped++;return;
    }
    cx=0;cz=0;
    var minx=1e9,maxx=-1e9,minz=1e9,maxz=-1e9;
    pts.forEach(function(p){cx+=p[0];cz+=p[1];minx=Math.min(minx,p[0]);maxx=Math.max(maxx,p[0]);minz=Math.min(minz,p[1]);maxz=Math.max(maxz,p[1]);});
    cx/=pts.length;cz/=pts.length;
    var piotr=cx<-2050;
    var rnd=hash(bi*3.7+11),rnd2=hash(bi*7.3+5),rnd3=hash(bi*13.1+2);
    /* --- typ budynku --- */
    var k=b.k||"yes",style;
    if(k==="house"||k==="detached"||k==="semidetached_house"||k==="terrace"||k==="farm_auxiliary"||k==="presbytery")style="house";
    else if(k==="apartments"||k==="residential")style="block";
    else if(k==="industrial"||k==="warehouse"||k==="commercial"||k==="retail"||k==="supermarket"||k==="garages"||k==="garage"||k==="service"||k==="kiosk"||k==="greenhouse"||k==="shed"||k==="outbuilding"||k==="sty"||k==="construction"||k==="roof"||k==="transformer_tower"||k==="tower")style="ind";
    else if(k==="school"||k==="kindergarten"||k==="hospital"||k==="public"||k==="office"||k==="train_station")style="tenement";
    else if(k==="church"||k==="chapel")style="church";
    else if(area<34)style="ind";                       /* szopa/garaż */
    else if(piotr&&area<380)style="house";             /* Piotrowice: domy */
    else if(area<150)style=piotr?"house":"tenement";
    else if(area<460)style="tenement";                 /* kamienice Jawora */
    else style="block";
    if(style==="church")style="tenement";
    stats.byStyle[style]=(stats.byStyle[style]||0)+1;
    /* --- wysokość ścian (bez dachu) --- */
    var h=b.h>0?b.h:0;
    if(!h){
      if(k==="church")h=12+rnd*3;
      else if(style==="block")h=11.2+rnd*4.6;                       /* 4-5 pięter */
      else if(style==="tenement")h=area<150?6.8+rnd*2.6:9.6+rnd*4.8;
      else if(style==="house")h=area<60?4.4+rnd*1.2:5.6+rnd*1.9;   /* parter + poddasze */
      else h=area<34?2.7+rnd*0.8:(area<160?3.6+rnd*1.6:5.2+rnd*3.4);
    }
    h=clamp(h,2.5,26);
    var BY=groundY(cx,cz); /* budynek stoi na terenie, fundament 1,4 m pod ziemię */
    /* --- lokalny układ obrysu (najdłuższa krawędź) --- */
    var ang=0,bestLen=0,bestEdge=null;
    for(var i3=0;i3<pts.length;i3++){
      var a3=pts[i3],c3=pts[(i3+1)%pts.length];
      var l3=Math.hypot(c3[0]-a3[0],c3[1]-a3[1]);
      if(l3>bestLen){bestLen=l3;ang=Math.atan2(c3[1]-a3[1],c3[0]-a3[0]);bestEdge=[a3,c3];}
    }
    var ca=Math.cos(-ang),sa=Math.sin(-ang);
    var lx0=1e9,lx1=-1e9,lz0=1e9,lz1=-1e9;
    pts.forEach(function(p){
      var rx=p[0]-cx,rz=p[1]-cz,tx=rx*ca-rz*sa,tz=rx*sa+rz*ca;
      lx0=Math.min(lx0,tx);lx1=Math.max(lx1,tx);lz0=Math.min(lz0,tz);lz1=Math.max(lz1,tz);
    });
    var rectW=lx1-lx0,rectD=lz1-lz0,rectArea=rectW*rectD;
    var rectish=rectArea>0&&area/rectArea>0.62&&Math.min(rectW,rectD)>3.4;
    var longSide=Math.max(rectW,rectD),shortSide0=Math.min(rectW,rectD);
    /* --- model Kenney zamiast bryły: domy jednorodzinne i małe sklepy --- */
    var useModel=null;
    if(rectish&&!b.n&&hash(bi*1.37+4)<0.74){
      if(style==="house"&&area>=55&&area<=270&&longSide>=7&&longSide<=18.5&&
         shortSide0>=5.5&&shortSide0<=14.5&&longSide/shortSide0<2.2)useModel="sub";
      else if(style==="ind"&&(k==="retail"||k==="commercial")&&area>=90&&area<=460&&
         longSide>=9&&longSide<=24&&shortSide0>=7&&longSide/shortSide0<2.4)useModel="com";
    }
    if(useModel){
      var longAng=rectW>=rectD?ang:ang+Math.PI/2;
      var segNear=roadClearanceInfo(cx,cz);
      var flip=false;
      if(segNear&&segNear.seg&&segNear.d<130){
        var fx=-Math.sin(longAng),fz=Math.cos(longAng);
        if(fx*(segNear.qx-cx)+fz*(segNear.qz-cz)<0)flip=true; /* front do drogi */
      }
      modelPlacements.push({kind:useModel,x:cx,z:cz,y:BY,ang:longAng,flip:flip,
        w:longSide,d:shortSide0,seed:bi});
      stats.models=(stats.models||0)+1;
    }
    var walls=useModel?tileArr(fbT[style].walls,cx,cz,1200):tileArr(wallsT[style],cx,cz,1200);
    var roofs=useModel?tileArr(fbT[style].roofs,cx,cz,1200):tileArr(roofsT,cx,cz,1200);
    var trim=useModel?tileArr(fbT[style].trim,cx,cz,1200):tileArr(trimT,cx,cz,1200);
    var palette=WALL_COLORS[style];
    var wallC=new THREE.Color(palette[Math.floor(rnd2*palette.length)]).offsetHSL(0,0,(rnd3-0.5)*0.045);
    if(b.col){try{wallC=new THREE.Color(b.col);}catch(e){}}
    if(b.n==="Kościół Pokoju")wallC=new THREE.Color(0xf3ead8); /* szachulec: biel + ciemny dach */
    if(b.n&&/Ratusz/.test(b.n))wallC=new THREE.Color(0xe8d9b8);
    var flatRoof=b.roof==="flat"||(b.roof!=="gabled"&&b.roof!=="hipped"&&b.roof!=="half-hipped"&&
      (style==="block"||(style==="tenement"&&rnd<0.42)||(style==="ind"&&area>220&&rnd<0.6)));
    var roofC=new THREE.Color(flatRoof?FLAT_ROOF_COLORS[Math.floor(rnd3*FLAT_ROOF_COLORS.length)]
                                        :ROOF_COLORS[Math.floor(rnd2*ROOF_COLORS.length)]);
    if(b.rcol){try{roofC=new THREE.Color(b.rcol);}catch(e){}}
    if(b.n==="Kościół Pokoju")roofC=new THREE.Color(0x4a3a30);
    /* --- ściany --- */
    var per=rnd*12;
    for(var i=0;i<pts.length;i++){
      var a=pts[i],c=pts[(i+1)%pts.length];
      var len=Math.hypot(c[0]-a[0],c[1]-a[1]);
      if(len<0.3)continue;
      var base=walls.n;
      walls.pos.push(a[0],BY-1.4,a[1],c[0],BY-1.4,c[1],c[0],BY+h,c[1],a[0],BY+h,a[1]);
      walls.uv.push(per/12,0,(per+len)/12,0,(per+len)/12,h/12,per/12,h/12);
      for(var q=0;q<4;q++)walls.col.push(wallC.r,wallC.g,wallC.b);
      walls.idx.push(base,base+2,base+1,base,base+3,base+2);walls.n+=4;
      per+=len;
    }
    /* --- cokół i gzyms wieńczący (paski wokół obrysu) --- */
    function strip(y0,y1,out,col){
      for(var i2=0;i2<pts.length;i2++){
        var a2=pts[i2],c2=pts[(i2+1)%pts.length];
        var dx=c2[0]-a2[0],dz=c2[1]-a2[1],len2=Math.hypot(dx,dz);
        if(len2<0.3)continue;
        var nx=-dz/len2,nz=dx/len2;
        var mx=(a2[0]+c2[0])/2-cx,mz=(a2[1]+c2[1])/2-cz;
        if(mx*nx+mz*nz<0){nx=-nx;nz=-nz;}
        var tb=trim.n;
        trim.pos.push(a2[0]+nx*out,BY+y0,a2[1]+nz*out,c2[0]+nx*out,BY+y0,c2[1]+nz*out,
                      c2[0]+nx*out,BY+y1,c2[1]+nz*out,a2[0]+nx*out,BY+y1,a2[1]+nz*out);
        trim.uv.push(0,0,1,0,1,1,0,1);
        for(var q2=0;q2<4;q2++)trim.col.push(col.r,col.g,col.b);
        trim.idx.push(tb,tb+2,tb+1,tb,tb+3,tb+2);trim.n+=4;
      }
    }
    if(area>60&&style!=="ind")strip(0,0.55,0.05,new THREE.Color(0x6b5f52));
    /* witryny i wejścia parteru: ciemny pas szkła na kamienicach i handlu */
    if((style==="tenement"&&area>90)||(style==="ind"&&(k==="retail"||k==="commercial"||k==="supermarket")))
      strip(0.55,2.7,0.07,new THREE.Color(0x27333f));
    if(style==="block"&&area>200)
      strip(0.55,2.5,0.06,new THREE.Color(0x3a4149)); /* wejścia do klatek */
    if(style==="tenement"||style==="block")
      strip(h-0.42,h-0.04,0.1,wallC.clone().offsetHSL(0,0,0.09));
    var cb=Math.cos(ang),sb=Math.sin(ang);
    function W(tx,tz,y){return[cx+tx*cb-tz*sb,BY+y,cz+tx*sb+tz*cb];}
    function tri(p1,p2,p3,col,uvs){
      var rb=roofs.n;
      roofs.pos.push(p1[0],p1[1],p1[2],p2[0],p2[1],p2[2],p3[0],p3[1],p3[2]);
      if(uvs)roofs.uv.push(uvs[0],uvs[1],uvs[2],uvs[3],uvs[4],uvs[5]);
      else roofs.uv.push(p1[0]/2.6,p1[2]/2.6,p2[0]/2.6,p2[2]/2.6,p3[0]/2.6,p3[2]/2.6);
      for(var q3=0;q3<3;q3++)roofs.col.push(col.r,col.g,col.b);
      roofs.idx.push(rb,rb+1,rb+2);roofs.n+=3;
    }
    function box(bx,by,bz,ux,uz,vx,vz,hw2,hd2,hh,col){
      /* zorientowany prostopadłościan w tablicy trim (balkony, kominy) */
      var corners=[];
      for(var sy=0;sy<2;sy++)for(var sv=0;sv<2;sv++)for(var su=0;su<2;su++){
        var du=su?hw2:-hw2,dv=sv?hd2:-hd2;
        corners.push([bx+ux*du+vx*dv,by+(sy?hh:-hh),bz+uz*du+vz*dv]);
      }
      var faces=[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]];
      faces.forEach(function(f){
        var tb=trim.n;
        f.forEach(function(ci){trim.pos.push(corners[ci][0],corners[ci][1],corners[ci][2]);trim.uv.push(0,0);trim.col.push(col.r,col.g,col.b);});
        trim.idx.push(tb,tb+1,tb+2,tb,tb+2,tb+3);trim.n+=4;
      });
    }
    var peak=h;
    if(flatRoof){
      /* płaski dach z attyką: pas ściany nad stropem + ciemna płyta */
      strip(h-0.02,h+0.55,0.04,wallC.clone().offsetHSL(0,0,0.03));
      peak=h+0.55;
      if(rectish){
        var ins=0.28;
        var A=W(lx0+ins,lz0+ins,h+0.12),B=W(lx1-ins,lz0+ins,h+0.12),
            C=W(lx1-ins,lz1-ins,h+0.12),D=W(lx0+ins,lz1-ins,h+0.12);
        tri(A,B,C,roofC);tri(A,C,D,roofC);
      }else{
        for(var i4=0;i4<pts.length;i4++){
          var a4=pts[i4],c4=pts[(i4+1)%pts.length];
          tri([a4[0],BY+h+0.1,a4[1]],[c4[0],BY+h+0.1,c4[1]],[cx,BY+h+0.16,cz],roofC);
        }
      }
    }else if(rectish){
      /* dwuspadowy: domy stromo, kamienice łagodniej, okap z wysunięciem */
      var alongX=rectW>=rectD;
      var shortSide=alongX?rectD:rectW;
      var slope=style==="house"?0.40:(style==="tenement"?0.21:0.26);
      var rise=clamp(shortSide*slope,style==="house"?1.7:0.9,style==="house"?4.1:2.9);
      peak=h+rise;
      var ov=style==="house"?0.5:0.34,eave=h-0.06;
      var gableC=wallC.clone().offsetHSL(0,0,-0.02);
      if(alongX){
        var zm=(lz0+lz1)/2;
        var A2=W(lx0-ov,lz0-ov,eave),B2=W(lx1+ov,lz0-ov,eave),C2=W(lx1+ov,lz1+ov,eave),D2=W(lx0-ov,lz1+ov,eave);
        var R1=W(lx0-ov,zm,peak),R2=W(lx1+ov,zm,peak);
        tri(A2,B2,R2,roofC,[lx0/2.6,lz0/2.6,lx1/2.6,lz0/2.6,lx1/2.6,zm/2.6]);
        tri(A2,R2,R1,roofC,[lx0/2.6,lz0/2.6,lx1/2.6,zm/2.6,lx0/2.6,zm/2.6]);
        tri(C2,D2,R1,roofC,[lx1/2.6,lz1/2.6,lx0/2.6,lz1/2.6,lx0/2.6,zm/2.6]);
        tri(C2,R1,R2,roofC,[lx1/2.6,lz1/2.6,lx0/2.6,zm/2.6,lx1/2.6,zm/2.6]);
        tri(D2,A2,R1,gableC);tri(B2,C2,R2,gableC);
        if(rnd2<0.75){ /* komin na kalenicy */
          var chx=lx0+rectW*(0.25+rnd3*0.5),chp=W(chx,zm,peak+0.42);
          box(chp[0],chp[1],chp[2],cb,sb,-sb,cb,0.36,0.36,0.62,new THREE.Color(0x8a5a48));
        }
      }else{
        var xm=(lx0+lx1)/2;
        var A3=W(lx0-ov,lz0-ov,eave),B3=W(lx1+ov,lz0-ov,eave),C3=W(lx1+ov,lz1+ov,eave),D3=W(lx0-ov,lz1+ov,eave);
        var R3=W(xm,lz0-ov,peak),R4=W(xm,lz1+ov,peak);
        tri(D3,A3,R3,roofC,[lz0/2.6,lx0/2.6,lz0/2.6,lx1/2.6,lz0/2.6,xm/2.6]);
        tri(D3,R3,R4,roofC,[lz0/2.6,lx0/2.6,lz0/2.6,xm/2.6,lz1/2.6,xm/2.6]);
        tri(B3,C3,R4,roofC,[lz1/2.6,lx1/2.6,lz1/2.6,lx0/2.6,lz1/2.6,xm/2.6]);
        tri(B3,R4,R3,roofC,[lz1/2.6,lx1/2.6,lz1/2.6,xm/2.6,lz0/2.6,xm/2.6]);
        tri(A3,B3,R3,gableC);tri(C3,D3,R4,gableC);
        if(rnd2<0.75){
          var chz=lz0+rectD*(0.25+rnd3*0.5),chp2=W(xm,chz,peak+0.42);
          box(chp2[0],chp2[1],chp2[2],cb,sb,-sb,cb,0.36,0.36,0.62,new THREE.Color(0x8a5a48));
        }
      }
    }else{
      /* nieregularny obrys: dach kopertowy wachlarzem do środka */
      var rise2=clamp(Math.min(rectW,rectD)*(style==="house"?0.34:0.18),0.8,3.4);
      peak=h+rise2;
      for(var i5=0;i5<pts.length;i5++){
        var a5=pts[i5],c5=pts[(i5+1)%pts.length];
        tri([a5[0],BY+h-0.04,a5[1]],[c5[0],BY+h-0.04,c5[1]],[cx,BY+peak,cz],roofC);
      }
    }
    /* --- balkony: bloki (front+tył) i kamienice (front) --- */
    if(style==="block"&&h>=8.6&&bestLen>=11){
      var slabC=new THREE.Color(0xb9b4a8),railC=new THREE.Color(rnd3<0.5?0x4a5058:0x8a8f94);
      var facades=[bestEdge];
      if(style==="block"){
        for(var i6=0;i6<pts.length;i6++){
          var a6=pts[i6],c6=pts[(i6+1)%pts.length];
          var l6=Math.hypot(c6[0]-a6[0],c6[1]-a6[1]);
          if(l6>bestLen*0.8&&a6!==bestEdge[0]){
            var mx6=(a6[0]+c6[0])/2-cx,mz6=(a6[1]+c6[1])/2-cz;
            var bx6=(bestEdge[0][0]+bestEdge[1][0])/2-cx,bz6=(bestEdge[0][1]+bestEdge[1][1])/2-cz;
            if(mx6*bx6+mz6*bz6<0){facades.push([a6,c6]);break;}
          }
        }
      }
      facades.forEach(function(edge){
        var ex=edge[1][0]-edge[0][0],ez=edge[1][1]-edge[0][1],el=Math.hypot(ex,ez);
        if(el<11)return;
        var ux=ex/el,uz=ez/el,nx=-uz,nz=ux;
        var emx=(edge[0][0]+edge[1][0])/2,emz=(edge[0][1]+edge[1][1])/2;
        if((emx-cx)*nx+(emz-cz)*nz<0){nx=-nx;nz=-nz;}
        var cols=Math.min(6,Math.floor(el/3.7));
        for(var f=0;f<cols;f++){
          var off=cols===1?0:-((cols-1)*3.7)/2+f*3.7;
          var px=emx+ux*off,pz=emz+uz*off;
          for(var fy=3.05;fy<h-1.1;fy+=3.0){
            if(hash(bi+f*17+fy)<0.14)continue; /* nie każdy balkon istnieje */
            box(px+nx*0.72,BY+fy,pz+nz*0.72,ux,uz,nx,nz,1.32,0.72,0.09,slabC);
            box(px+nx*1.42,BY+fy+0.30,pz+nz*1.42,ux,uz,nx,nz,1.32,0.04,0.30,railC);
            stats.balconies++;
          }
        }
      });
    }
    /* --- kolizja: OBB wzdłuż obrysu (nie AABB wystające na jezdnię);
       dla mocno nieregularnych obrysów ściany odcinkami --- */
    if(rectish||area/rectArea>0.5){
      var oc=W((lx0+lx1)/2,(lz0+lz1)/2,0);
      addObbCollider(oc[0],oc[2],-ang,Math.max(0.4,rectW/2-0.12),Math.max(0.4,rectD/2-0.12),peak,"budynek");
    }else{
      for(var i7=0;i7<pts.length;i7++){
        var a7=pts[i7],c7=pts[(i7+1)%pts.length];
        if(Math.hypot(c7[0]-a7[0],c7[1]-a7[1])>0.8)
          addSegCollider(a7[0],a7[1],c7[0],c7[1],0.22,peak,"budynek");
      }
      buildingColliders.push({kind:"aabb",minx:minx,maxx:maxx,minz:minz,maxz:maxz,h:peak,label:"budynek",bld:true});
    }
    /* ślad dla drzew/rekwizytów (nie przeszkoda) */
    var foot={kind:"aabb",minx:minx,maxx:maxx,minz:minz,maxz:maxz,h:peak,label:"budynek",bld:true};
    for(var gx=Math.floor(minx/40);gx<=Math.floor(maxx/40);gx++)
      for(var gz=Math.floor(minz/40);gz<=Math.floor(maxz/40);gz++)
        gridAdd([gx,gz],{col:foot});
    if(k==="church"||k==="chapel"){
      var towerH=k==="church"?Math.max(h+4,13):h+2.5;
      var tower=new THREE.Mesh(new THREE.BoxGeometry(3.4,towerH,3.4),
        new THREE.MeshStandardMaterial({color:b.n==="Kościół Pokoju"?0xe9dfca:0xd9cdb4,roughness:0.9}));
      tower.position.set(cx,BY+towerH/2-0.6,cz);tower.castShadow=true;scene.add(tower);
      var spire=new THREE.Mesh(new THREE.ConeGeometry(2.7,k==="church"?9:5,4),
        new THREE.MeshStandardMaterial({color:0x3f4a44,roughness:0.8}));
      spire.position.set(cx,BY+towerH+(k==="church"?4.5:2.5)-0.6,cz);spire.rotation.y=Math.PI/4;spire.castShadow=true;scene.add(spire);
      var crossM=new THREE.MeshStandardMaterial({color:0xd9c98a,roughness:0.35,metalness:0.8});
      var cv=new THREE.Mesh(new THREE.BoxGeometry(0.09,1.5,0.09),crossM);
      cv.position.set(cx,BY+towerH+(k==="church"?9.6:5.4)-0.6,cz);scene.add(cv);
      var ch2=new THREE.Mesh(new THREE.BoxGeometry(0.85,0.09,0.09),crossM);
      ch2.position.set(cx,BY+towerH+(k==="church"?9.85:5.65)-0.6,cz);scene.add(ch2);
    }
  });
  var roofMatB=new THREE.MeshStandardMaterial({map:roofTileTex,vertexColors:true,roughness:0.95,side:THREE.DoubleSide});
  applyPBR(roofMatB,{map:"roof.jpg",normal:"roof-normal.jpg",normalScale:0.8});
  var trimMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.9,side:THREE.DoubleSide});
  Object.keys(wallsT).forEach(function(style){
    Object.keys(wallsT[style]).forEach(function(k){
      var wm=arraysToMesh(wallsT[style][k],buildingMats[style],0);wm.castShadow=true;
    });
  });
  Object.keys(roofsT).forEach(function(k){
    var rm=arraysToMesh(roofsT[k],roofMatB,0);rm.castShadow=true;
  });
  Object.keys(trimT).forEach(function(k){
    var tm=arraysToMesh(trimT[k],trimMat,0);tm.castShadow=false; /* balkony/cokoły bez cienia = szybciej na telefonie */
  });
  ["house","ind"].forEach(function(st){
    Object.keys(fbT[st].walls).forEach(function(k){
      var wm=arraysToMesh(fbT[st].walls[k],buildingMats[st],0);wm.castShadow=true;
      modelFallbackMeshes[st].push(wm);
    });
    Object.keys(fbT[st].roofs).forEach(function(k){
      var rm=arraysToMesh(fbT[st].roofs[k],roofMatB,0);rm.castShadow=true;
      modelFallbackMeshes[st].push(rm);
    });
    Object.keys(fbT[st].trim).forEach(function(k){
      modelFallbackMeshes[st].push(arraysToMesh(fbT[st].trim[k],trimMat,0));
    });
  });
}

/* ---------- modele budynków Kenney City Kit (CC0) ----------
   Domy (Suburban) i małe budynki handlowe (Commercial) jako
   InstancedMesh na prawdziwych obrysach OSM: skala dopasowana do
   obrysu, front do drogi, dach w polskiej palecie (przefarbowany
   atlas colormap: terakota/grafit/brąz/zieleń). Kafle co 1000 m
   chowają się jak reszta mapy (tileMeshes). */
var KENNEY_MODELS={
  sub:["a","c","g","h","i","j","k","r"].map(function(t){
    return "assets/models/suburban/building-type-"+t+".glb";}),
  com:["a","b","c","e"].map(function(t){
    return "assets/models/commercial/building-"+t+".glb";})
};
function loadKenneyBuildings(){if(window.__noKenney)return;
  if(!THREE.GLTFLoader||!modelPlacements.length)return;
  var loader=new THREE.GLTFLoader();
  var atlasTex={sub:[],com:[]};
  ["sub","com"].forEach(function(kind){
    for(var v=0;v<4;v++){
      (function(kind,v){
        new THREE.TextureLoader().load(
          "assets/models/"+(kind==="sub"?"suburban":"commercial")+"/Textures/colormap-"+v+".png",
          function(t){
            t.flipY=false;t.colorSpace=THREE.SRGBColorSpace;
            t.magFilter=THREE.NearestFilter;t.anisotropy=4;
            atlasTex[kind][v]=t;
          });
      })(kind,v);
    }
  });
  var loaded={sub:0,com:0},failed={sub:0,com:0};
  var templates={sub:{},com:{}};
  function maybeFinish(kind){
    if(loaded[kind]+failed[kind]<KENNEY_MODELS[kind].length)return;
    if(!loaded[kind])return; /* wszystkie padły: bryły OSM zostają */
    instanceKenney(kind,templates[kind],atlasTex[kind]);
    var st=kind==="sub"?"house":"ind";
    modelFallbackMeshes[st].forEach(function(m){m.visible=false;});
  }
  ["sub","com"].forEach(function(kind){
    KENNEY_MODELS[kind].forEach(function(url,mi){
      loader.load(url,function(gltf){
        var mesh=null;
        gltf.scene.traverse(function(o){if(o.isMesh&&!mesh)mesh=o;});
        if(mesh){
          mesh.geometry.computeBoundingBox();
          var bb=mesh.geometry.boundingBox;
          templates[kind][mi]={geo:mesh.geometry,
            size:new THREE.Vector3(bb.max.x-bb.min.x,bb.max.y-bb.min.y,bb.max.z-bb.min.z),
            minY:bb.min.y};
          loaded[kind]++;
        }else failed[kind]++;
        maybeFinish(kind);
      },undefined,function(){failed[kind]++;maybeFinish(kind);});
    });
  });
}
function instanceKenney(kind,templates,atlas){
  var list=modelPlacements.filter(function(p){return p.kind===kind;});
  var modelIdx=Object.keys(templates).map(Number);
  if(!list.length||!modelIdx.length)return;
  var groups={};
  list.forEach(function(p){
    var mi=modelIdx[Math.floor(hash(p.seed*2.91+7)*modelIdx.length)];
    var variant=Math.floor(hash(p.seed*5.13+3)*4);
    var tile=Math.floor(p.x/1000)+","+Math.floor(p.z/1000);
    var key=tile+"|"+mi+"|"+variant;
    (groups[key]=groups[key]||{mi:mi,variant:variant,items:[]}).items.push(p);
  });
  var dummy=new THREE.Object3D(),count=0;
  Object.keys(groups).forEach(function(key){
    var g=groups[key],tpl=templates[g.mi];
    var mat=new THREE.MeshStandardMaterial({roughness:0.86,metalness:0});
    if(atlas[g.variant])mat.map=atlas[g.variant];
    else{ /* atlas jeszcze się ładuje: podepnij, jak dojdzie */
      var tries=0,iv=setInterval(function(){
        if(atlas[g.variant]){mat.map=atlas[g.variant];mat.needsUpdate=true;clearInterval(iv);}
        else if(++tries>40)clearInterval(iv);
      },250);
    }
    var im=new THREE.InstancedMesh(tpl.geo,mat,g.items.length);
    im.castShadow=!window.__softwareGL;im.receiveShadow=true;
    var cx=0,cz=0;
    g.items.forEach(function(p,i){
      var sx=Math.max(2,(p.w-0.4))/tpl.size.x;
      var sz=Math.max(2,(p.d-0.4))/tpl.size.z;
      var sy=(sx+sz)/2*(0.94+hash(p.seed*7.7)*0.14);
      if(kind==="com")sy*=1.12;
      dummy.position.set(p.x,p.y-0.25-tpl.minY*sy,p.z);
      dummy.rotation.set(0,-p.ang+(p.flip?Math.PI:0),0);
      dummy.scale.set(sx,sy,sz);
      dummy.updateMatrix();
      im.setMatrixAt(i,dummy.matrix);
      cx+=p.x;cz+=p.z;count++;
    });
    im.instanceMatrix.needsUpdate=true;
    im.computeBoundingSphere();
    scene.add(im);
    tileMeshes.push({mesh:im,x:cx/g.items.length,z:cz/g.items.length,r:760});
  });
  window.__kenneyStats=window.__kenneyStats||{};
  window.__kenneyStats[kind]=count;
}

/* Siatka terenu z DEM: kafle 1200 m (frustum culling), kolor wierzchołków
   wg wysokości i nachylenia (łąka -> pole -> las na wzgórzach -> skała),
   dalekie tło z grubszej siatki DEM aż po horyzont. */
function buildTerrainMesh(){
  window.__groundMat=new THREE.MeshStandardMaterial({map:grassTex,vertexColors:true,roughness:1,
    polygonOffset:true,polygonOffsetFactor:3,polygonOffsetUnits:3});
  applyPBR(window.__groundMat,{map:"grass.jpg",normal:"grass-normal.jpg",normalScale:0.4});
  var cLow=new THREE.Color(0x55763c),cMid=new THREE.Color(0x4a6e38),
      cHigh=new THREE.Color(0x3c5c30),cRock=new THREE.Color(0x7a7264),
      cField=new THREE.Color(0x8a7a4a),tmpC=new THREE.Color();
  function chunk(x0,z0,x1,z1,step,far){
    var nx=Math.round((x1-x0)/step),nz=Math.round((z1-z0)/step);
    var pos=[],col=[],uv=[],idx=[];
    for(var j=0;j<=nz;j++)for(var i=0;i<=nx;i++){
      var x=x0+i*step,z=z0+j*step;
      var y=far?Terrain.farHeight(x,z)-1.6:groundY(x,z)-0.05;
      if(!far&&allRoadSegs.length){
        /* wyrównanie terenu pod drogami: wierzchołek siatki przy jezdni
           schodzi pod poziom osi drogi, pobocze wraca do DEM w ~11 m.
           (Drogi budują się PRZED terenem — wcześniej allRoadSegs było
           puste i wycinanie w ogóle nie działało: trawnik przykrywał
           jezdnię na każdym garbie.) */
        var ci=roadClearanceInfo(x,z);
        if(ci.seg&&ci.clear<11){
          var roadY=(ci.y!==undefined?ci.y:groundY(ci.qx,ci.qz)+0.16)-0.50;
          var blend=ci.clear<2.2?1:1-(ci.clear-2.2)/8.8;
          blend=blend*blend*(3-2*blend);
          y=y*(1-blend)+Math.min(y,roadY)*blend;
        }
      }
      var elev=far?Terrain.farHeight(x,z)/Terrain.SCALE_Y+Terrain.REF:groundElev(x,z);
      var g=Terrain.gradient(x,z),slope=Math.hypot(g.x,g.z);
      tmpC.copy(cLow).lerp(cMid,clamp((elev-185)/45,0,1)).lerp(cHigh,clamp((elev-245)/70,0,1));
      var fieldN=hash(Math.floor(x/260)*7.1+Math.floor(z/260)*3.7);
      if(elev<235&&slope<0.10&&fieldN>0.72)tmpC.lerp(cField,0.55);
      if(slope>0.34)tmpC.lerp(cRock,clamp((slope-0.34)*1.6,0,0.75));
      var shade=0.92+hash(x*0.37+z*0.91)*0.16;
      pos.push(x,y,z);col.push(tmpC.r*shade,tmpC.g*shade,tmpC.b*shade);
      uv.push(x/5,z/5);
    }
    for(var j2=0;j2<nz;j2++)for(var i2=0;i2<nx;i2++){
      var a=j2*(nx+1)+i2,b=a+1,c=a+nx+1,d=c+1;
      idx.push(a,c,b,b,c,d);
    }
    var geo=new THREE.BufferGeometry();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute("color",new THREE.Float32BufferAttribute(col,3));
    geo.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
    geo.setIndex(idx);geo.computeVertexNormals();geo.computeBoundingSphere();
    var m=new THREE.Mesh(geo,window.__groundMat);
    m.receiveShadow=!far;m.renderOrder=-2;scene.add(m);
    if(!far)tileMeshes.push({mesh:m,x:(x0+x1)/2,z:(z0+z1)/2,r:Math.hypot(x1-x0,z1-z0)/2});
    return m;
  }
  for(var cx=-6100;cx<3100;cx+=1150)
    for(var cz=-4900;cz<2700;cz+=1150)
      chunk(cx,cz,Math.min(cx+1150,3100),Math.min(cz+1150,2700),24,false);
  chunk(-6550,-1700,-6100,1700,24,false); /* dojazd pod Kalwarię na Górzcu */
  chunk(-8200,-7400,-6100,4400,210,true); /* horyzont: prawdziwe wzgórza */
  chunk(3100,-7400,5200,4400,210,true);
  chunk(-6100,-7400,3100,-4900,210,true);
  chunk(-6100,2700,3100,4400,210,true);
}
function buildGround(){
  buildTerrainMesh();
  /* obszary z OSM wg typu: pola, lasy, parki, boiska, cmentarze, przemysł... */
  var AREA_C={grass:0x4a7038,forest:0x2e4d26,wood:0x2e4d26,scrub:0x55663c,grassland:0x5d7a40,
    meadow:0x5d7a40,farmland:0x8a7a4a,orchard:0x4d6b34,allotments:0x5a7040,park:0x3f6b30,
    garden:0x47753a,recreation_ground:0x4a7038,pitch:0x3d7a34,playground:0x7a9a52,
    cemetery:0x3a5a34,residential:0x66704e,industrial:0x7a7a72,commercial:0x8a867c,retail:0x8a867c,
    construction:0x9a8a6e,brownfield:0x7a6e52,quarry:0x8d8578,landfill:0x6e6a5a,education:0x5a7a48,
    religious:0x4a6b3c,flowerbed:0x6b7a44,greenhouse_horticulture:0x9ab8a8,swimming_pool:0x2e7a9e,
    sports_centre:0x4a7a44,stadium:0x3d7a34,track:0x9c5a44,nature_reserve:0x35592c,camp_site:0x4a7038};
  var areaT={},farmT={},quarryT={};
  /* uprawy: pszenica, zielone zboże, zaorane, rzepak, młode zasiewy */
  var CROP_C=[0xc9a44e,0x5d7a3a,0x6b4a30,0x7a9a4a,0xb08d4a,0x4d6b34,0xd8c84a,0x8a6a3c];
  (MAP.areas||[]).forEach(function(a,ai){
    if(a.p.length<3)return;
    var cx=0,cz=0;a.p.forEach(function(p){cx+=p[0];cz+=p[1];});cx/=a.p.length;cz/=a.p.length;
    var col=new THREE.Color(AREA_C[a.k]||0x4a7038);
    var target=areaT;
    if(a.k==="farmland"){
      col=new THREE.Color(CROP_C[Math.floor(hash(ai*3.1+1)*CROP_C.length)]);
      col.offsetHSL((hash(ai*7.7)-0.5)*0.03,0,(hash(ai*9.3)-0.5)*0.06);
      target=farmT;
    }else if(a.k==="quarry"){
      col=new THREE.Color(0x77706a).offsetHSL(0,0,(hash(ai*5.3)-0.5)*0.05);
      target=quarryT;
    }else col.offsetHSL(0,0,(hash(ai*5.3)-0.5)*0.035);
    triangulateInto(tileArr(target,cx,cz,900),a.p,a.k==="pitch"||a.k==="track"?0.03:0.02,col,undefined,55,3.2,0.30);
  });
  var areaMat=new THREE.MeshStandardMaterial({map:grassTex,vertexColors:true,roughness:1,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:2,polygonOffsetUnits:2});
  applyPBR(areaMat,{map:"grass.jpg",normal:"grass-normal.jpg",normalScale:0.3});
  Object.keys(areaT).forEach(function(k){var m=arraysToMesh(areaT[k],areaMat,0);m.renderOrder=-1;});
  /* bruzdy: pasy jasne/ciemne co ~1 m + bump, kolor uprawy z wierzchołków */
  var furrowTex=makeTex(256,256,function(g,w,h){
    for(var x=0;x<w;x++){
      var v=0.72+0.28*Math.sin(x/w*Math.PI*2*4);
      var c=Math.round(235*v);
      g.fillStyle="rgb("+c+","+Math.round(c*0.97)+","+Math.round(c*0.90)+")";
      g.fillRect(x,0,1,h);
    }
    for(var i=0;i<2600;i++){
      var n=150+Math.random()*90;
      g.fillStyle="rgba("+n+","+n+","+n+",0.35)";
      g.fillRect(Math.random()*w,Math.random()*h,2,5);
    }
  },true);
  var farmMat=new THREE.MeshStandardMaterial({map:furrowTex,bumpMap:furrowTex,bumpScale:0.6,
    vertexColors:true,roughness:1,side:THREE.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:2,polygonOffsetUnits:2});
  Object.keys(farmT).forEach(function(k){var m=arraysToMesh(farmT[k],farmMat,0);m.renderOrder=-1;});
  /* kamieniołomy (Winna Góra, Męcinka): bazaltowy żwir/skala PBR */
  var quarryMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,side:THREE.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:2,polygonOffsetUnits:2});
  applyPBR(quarryMat,{map:"gravel.jpg",normal:"gravel-normal.jpg",normalScale:0.9});
  Object.keys(quarryT).forEach(function(k){var m=arraysToMesh(quarryT[k],quarryMat,0);m.renderOrder=-1;});
  /* stawy, zalewy, baseny */
  var waterT={};
  var cWater=new THREE.Color(0x2e5a72);
  (MAP.water||[]).forEach(function(pts){
    if(pts.length<3)return;
    var cx=0,cz=0;pts.forEach(function(p){cx+=p[0];cz+=p[1];});cx/=pts.length;cz/=pts.length;
    var lvl=1e9;pts.forEach(function(p){lvl=Math.min(lvl,groundY(p[0],p[1]));});
    triangulateInto(tileArr(waterT,cx,cz,900),pts,-0.22,cWater,lvl);
  });
  window.__waterMat=new THREE.MeshPhysicalMaterial({vertexColors:true,roughness:0.06,metalness:0.1,
    clearcoat:1,envMapIntensity:1.9,side:THREE.DoubleSide,transparent:true,opacity:0.94});
  Object.keys(waterT).forEach(function(k){
    var m=arraysToMesh(waterT[k],window.__waterMat,0);
    m.renderOrder=1;
  });
  /* rzeki i potoki: wstęga wody + piaszczysty brzeg */
  var riverT={},bankT={};
  var cRiver=new THREE.Color(0x2e5f7a),cBank=new THREE.Color(0x9a8a6a);
  (MAP.rivers||[]).forEach(function(r){
    var w=r.t==="river"?13:r.t==="stream"?3.2:r.t==="canal"?6:1.4;
    for(var i=0;i<r.p.length-1;i++){
      var a=r.p[i],b=r.p[i+1],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      if(len<0.5)continue;
      var nx=-dz/len,nz=dx/len,hw=w/2;
      var A=tileArr(riverT,(a[0]+b[0])/2,(a[1]+b[1])/2,900);
      var B=tileArr(bankT,(a[0]+b[0])/2,(a[1]+b[1])/2,900);
      pushQuad(B,[a[0]+nx*(hw+1.6),0.02,a[1]+nz*(hw+1.6)],[a[0]-nx*(hw+1.6),0.02,a[1]-nz*(hw+1.6)],
        [b[0]-nx*(hw+1.6),0.02,b[1]-nz*(hw+1.6)],[b[0]+nx*(hw+1.6),0.02,b[1]+nz*(hw+1.6)],0,len/6,1,cBank);
      pushQuad(A,[a[0]+nx*hw,-0.30,a[1]+nz*hw],[a[0]-nx*hw,-0.30,a[1]-nz*hw],
        [b[0]-nx*hw,-0.30,b[1]-nz*hw],[b[0]+nx*hw,-0.30,b[1]+nz*hw],0,len/6,1,cRiver);
    }
  });
  Object.keys(bankT).forEach(function(k){arraysToMesh(bankT[k],areaMat,0);});
  Object.keys(riverT).forEach(function(k){
    var m=arraysToMesh(riverT[k],window.__waterMat,0);
    m.renderOrder=1;
  });
  /* mosty: barierki tam, gdzie główna droga przecina rzekę/potok */
  buildBridges();
  /* płoty, mury, żywopłoty z OSM */
  buildBarriers();
  /* wzgórza Pogórza Kaczawskiego: prawdziwy DEM w siatce tła (buildTerrainMesh) */
  window.__clouds=new THREE.Group();
  var cloudMat=new THREE.SpriteMaterial({map:softTex,color:0xffffff,transparent:true,opacity:0.55,depthWrite:false});
  for(var ci=0;ci<26;ci++){
    var sp=new THREE.Sprite(cloudMat);
    sp.position.set(rand(-5200,2200),rand(300,430),rand(-4200,1900));
    var sc=rand(300,640);sp.scale.set(sc,sc*0.36,1);
    window.__clouds.add(sp);
  }
  scene.add(window.__clouds);
}
function buildBridges(){
  var railMat=new THREE.MeshStandardMaterial({color:0x8a929c,roughness:0.4,metalness:0.8});
  var deckMat=new THREE.MeshStandardMaterial({color:0x6a6e72,roughness:0.9});
  var count=0;
  (MAP.rivers||[]).forEach(function(r){
    if(r.t!=="river"&&r.t!=="stream")return;
    for(var i=0;i<r.p.length-1&&count<60;i++){
      var a=r.p[i],b=r.p[i+1];
      var cand=[];
      gridQuery((a[0]+b[0])/2,(a[1]+b[1])/2).forEach(function(it){if(it.seg)cand.push(it.seg);});
      for(var j=0;j<cand.length;j++){
        var s=cand[j];
        if(s.t==="service"||s.t==="pedestrian"||s.t==="living_street")continue;
        if(s.bridge||(s.off||0)>0.8)continue; /* wiadukt ma własną płytę i barierki */
        var hit=segIntersect(a,b,[s.ax,s.az],[s.bx,s.bz]);
        if(!hit)continue;
        count++;
        var dx=s.bx-s.ax,dz=s.bz-s.az,len=Math.hypot(dx,dz)||1,ux=dx/len,uz=dz/len,nx=-uz,nz=ux;
        var span=r.t==="river"?24:11;
        var gyB=groundY(hit[0],hit[1]);
        /* pomost na poziomie asfaltu (0,16) — przejezdny bez progu,
           rzeka płynie pod spodem, przyczółki na brzegach */
        var deck=new THREE.Mesh(new THREE.BoxGeometry(s.w+1.8,0.4,span),deckMat);
        deck.position.set(hit[0],gyB-0.04,hit[1]);deck.rotation.y=Math.atan2(ux,uz);
        deck.receiveShadow=true;scene.add(deck);
        [-1,1].forEach(function(end){
          var ab=new THREE.Mesh(new THREE.BoxGeometry(s.w+2.2,1.6,1.4),
            new THREE.MeshStandardMaterial({color:0x8a8578,roughness:0.95}));
          ab.position.set(hit[0]+ux*end*(span/2-0.7),gyB-0.7,hit[1]+uz*end*(span/2-0.7));
          ab.rotation.y=Math.atan2(ux,uz);scene.add(ab);
        });
        [-1,1].forEach(function(side){
          var rail=new THREE.Mesh(new THREE.BoxGeometry(0.12,0.75,span+7),railMat);
          rail.position.set(hit[0]+nx*side*(s.w/2+0.55),gyB+0.72,hit[1]+nz*side*(s.w/2+0.55));
          rail.rotation.y=Math.atan2(ux,uz);rail.castShadow=true;scene.add(rail);
          var railTop=new THREE.Mesh(new THREE.BoxGeometry(0.16,0.09,span+7),railMat);
          railTop.position.set(hit[0]+nx*side*(s.w/2+0.55),gyB+1.12,hit[1]+nz*side*(s.w/2+0.55));
          railTop.rotation.y=Math.atan2(ux,uz);scene.add(railTop);
          for(var post=-3;post<=3;post++){
            var pm=new THREE.Mesh(new THREE.BoxGeometry(0.14,1.05,0.14),railMat);
            pm.position.set(hit[0]+nx*side*(s.w/2+0.55)+ux*post*(span/6),
              gyB+0.55,hit[1]+nz*side*(s.w/2+0.55)+uz*post*(span/6));
            scene.add(pm);
          }
          addSegCollider(hit[0]+nx*side*(s.w/2+0.55)-ux*(span/2+3.5),hit[1]+nz*side*(s.w/2+0.55)-uz*(span/2+3.5),
            hit[0]+nx*side*(s.w/2+0.55)+ux*(span/2+3.5),hit[1]+nz*side*(s.w/2+0.55)+uz*(span/2+3.5),0.16,1.15,"barierka mostu");
        });
        break;
      }
    }
  });
}
function segIntersect(a,b,c,d){
  var r1x=b[0]-a[0],r1z=b[1]-a[1],r2x=d[0]-c[0],r2z=d[1]-c[1];
  var den=r1x*r2z-r1z*r2x;
  if(Math.abs(den)<1e-9)return null;
  var t=((c[0]-a[0])*r2z-(c[1]-a[1])*r2x)/den;
  var u=((c[0]-a[0])*r1z-(c[1]-a[1])*r1x)/den;
  if(t<0||t>1||u<0||u>1)return null;
  return[a[0]+r1x*t,a[1]+r1z*t];
}
function buildBarriers(){
  var fenceT={},hedgeT={},guardT={};
  var cFence=new THREE.Color(0x7a7264),cWall=new THREE.Color(0x9a8a76),cHedge=new THREE.Color(0x2e5226),
      cGuard=new THREE.Color(0xc7ccd2),cKerb=new THREE.Color(0xb9bec2);
  (MAP.barriers||[]).forEach(function(bar){
    var h=bar.t==="hedge"?1.15:bar.t==="wall"?1.5:bar.t==="guard_rail"?0.78:bar.t==="kerb"?0.16:1.05;
    var col=bar.t==="hedge"?cHedge:bar.t==="wall"?cWall:bar.t==="guard_rail"?cGuard:bar.t==="kerb"?cKerb:cFence;
    for(var i=0;i<bar.p.length-1;i++){
      var a=bar.p[i],b=bar.p[i+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(len<0.5||len>90)continue;
      var A=tileArr(bar.t==="hedge"?hedgeT:bar.t==="guard_rail"?guardT:fenceT,(a[0]+b[0])/2,(a[1]+b[1])/2,600);
      var base=A.n;
      A.pos.push(a[0],groundY(a[0],a[1])-0.15,a[1],b[0],groundY(b[0],b[1])-0.15,b[1],b[0],groundY(b[0],b[1])+h,b[1],a[0],groundY(a[0],a[1])+h,a[1]);
      A.uv.push(0,0,len/2,0,len/2,h/2,0,h/2);
      for(var q=0;q<4;q++)A.col.push(col.r,col.g,col.b);
      A.idx.push(base,base+2,base+1,base,base+3,base+2);A.n+=4;
      if(len>1.2&&bar.t!=="kerb")addSegCollider(a[0],a[1],b[0],b[1],0.14,h,
        bar.t==="guard_rail"?"barierka drogowa":"płot");
    }
  });
  var m1=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.9,side:THREE.DoubleSide});
  Object.keys(fenceT).forEach(function(k){arraysToMesh(fenceT[k],m1,0);});
  Object.keys(hedgeT).forEach(function(k){var m=arraysToMesh(hedgeT[k],m1,0);m.castShadow=true;});
  var gm=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.38,metalness:0.75,side:THREE.DoubleSide});
  Object.keys(guardT).forEach(function(k){arraysToMesh(guardT[k],gm,0);});
}

function pointInPoly(x,z,pts){
  var inside=false;
  for(var i=0,j=pts.length-1;i<pts.length;j=i++){
    var xi=pts[i][0],zi=pts[i][1],xj=pts[j][0],zj=pts[j][1];
    if(((zi>z)!==(zj>z))&&(x<(xj-xi)*(z-zi)/(zj-zi)+xi))inside=!inside;
  }
  return inside;
}
/* trees + lamps (instanced) */
var lampHeads=[],lampGlowMat,lampPoolMat;
function buildVegetationAndLamps(){
  var trunkG=new THREE.CylinderGeometry(0.13,0.24,2.1,7);
  var crownG=new THREE.IcosahedronGeometry(1.7,2); /* detail 2 = 4x trójkątów, różnicy nie widać */
  (function(){ /* irregular smooth canopy, not a green polyhedron */
    var p=crownG.attributes.position,v=new THREE.Vector3();
    for(var i=0;i<p.count;i++){v.fromBufferAttribute(p,i);
      var n=1+0.13*Math.sin(v.x*3.1+v.y*2.3)+0.10*Math.cos(v.z*3.7+v.x*1.9)+0.06*Math.sin(v.y*5.1);
      v.multiplyScalar(n);p.setXYZ(i,v.x,v.y*1.12,v.z);}
    crownG.computeVertexNormals();
  })();
  var trunkM=new THREE.MeshStandardMaterial({color:0x5a4230,roughness:1});
  var crownM=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.95,flatShading:false});
  var spots=[];
  MAP.roads.forEach(function(r){
    if(r.t==="service"||r.t==="motorway"||r.t==="motorway_link")return;
    var rw=r._w||ROAD_W[r.t]||6;
    var w=rw/2+2.6;
    for(var i=0;i<r.p.length-1;i++){
      var a=r.p[i],b=r.p[i+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      var steps=Math.floor(len/26);
      for(var s=0;s<steps;s++){
        if(hash(a[0]*3+s*17+a[1])<0.42)continue;
        var t=(s+0.5)/Math.max(steps,1);
        var nx=-(b[1]-a[1])/(len||1),nz=(b[0]-a[0])/(len||1);
        var side=hash(s*31+a[0])<0.5?1:-1;
        spots.push([a[0]+(b[0]-a[0])*t+nx*w*side,a[1]+(b[1]-a[1])*t+nz*w*side]);
      }
    }
  });
  /* avoid trees inside buildings */
  /* drzewa z OSM + lasy/parki/cmentarze: rozsiew w obrysach obszarów */
  (MAP.trees||[]).forEach(function(p){spots.push(p);});
  (MAP.areas||[]).forEach(function(a,ai){
    if(["forest","wood","park","cemetery","scrub","orchard","garden","recreation_ground"].indexOf(a.k)<0)return;
    var mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9;
    a.p.forEach(function(q){mnx=Math.min(mnx,q[0]);mxx=Math.max(mxx,q[0]);mnz=Math.min(mnz,q[1]);mxz=Math.max(mxz,q[1]);});
    var areaM=(mxx-mnx)*(mxz-mnz);
    var n=Math.min(a.k==="forest"||a.k==="wood"?260:90,Math.floor(areaM/(a.k==="park"?260:420)));
    for(var ti=0;ti<n;ti++){
      var x=mnx+hash(ai*131+ti*7.3)*(mxx-mnx),z=mnz+hash(ai*57+ti*11.1)*(mxz-mnz);
      if(pointInPoly(x,z,a.p))spots.push([x,z]);
    }
  });
  spots=spots.filter(function(p){
    if(roadClearance(p[0],p[1])<1.3)return false; /* drzewo nie na jezdni */
    var near=gridQuery(p[0],p[1]);
    for(var i=0;i<near.length;i++){var c=near[i].col;if(c&&p[0]>c.minx-1&&p[0]<c.maxx+1&&p[1]>c.minz-1&&p[1]<c.maxz+1)return false;}
    return true;
  }).slice(0,3400);
  /* drzewa w kaflach 600 m: frustum culling odcina większość mapy */
  var m4=new THREE.Matrix4(),q=new THREE.Quaternion(),e=new THREE.Euler(),v=new THREE.Vector3(),sc=new THREE.Vector3(),col=new THREE.Color();
  var treeCells={};
  spots.forEach(function(p,i){
    var k=Math.floor(p[0]/600)+","+Math.floor(p[1]/600);
    (treeCells[k]=treeCells[k]||[]).push([p,i]);
  });
  Object.keys(treeCells).forEach(function(k){
    var cell=treeCells[k];
    var trunks=new THREE.InstancedMesh(trunkG,trunkM,cell.length);
    var crowns=new THREE.InstancedMesh(crownG,crownM,cell.length);
    var crowns2=new THREE.InstancedMesh(crownG,crownM,cell.length);
    cell.forEach(function(entry,ci){
      var p=entry[0],i=entry[1];
      var s=rand(0.8,1.7);
      e.set(0,hash(i)*6.28,0);q.setFromEuler(e);
      var gy=groundY(p[0],p[1]);
      m4.compose(v.set(p[0],gy+0.8*s,p[1]),q,sc.set(s,s,s));trunks.setMatrixAt(ci,m4);
      addCircCollider(p[0],p[1],0.30*s+0.06,3.2,"drzewo",2.05*s,1.5*s,5.4*s);
      m4.compose(v.set(p[0],gy+(1.6+1.35)*s,p[1]),q,sc.set(s,s*rand(1,1.35),s));crowns.setMatrixAt(ci,m4);
      crowns.setColorAt(ci,col.setHSL(0.29+hash(i*3)*0.06,0.48,0.19+hash(i*7)*0.09));
      var s2=rand(0.45,0.85);
      e.set(0,hash(i*11)*6.28,0);q.setFromEuler(e);
      m4.compose(v.set(p[0]+rand(-0.7,0.7),gy+rand(3.6,4.6),p[1]+rand(-0.7,0.7)),q,sc.set(s2,s2,s2));
      crowns2.setMatrixAt(ci,m4);
      crowns2.setColorAt(ci,col.setHSL(0.27+hash(i*5)*0.07,0.5,0.24+hash(i*9)*0.10));
    });
    trunks.castShadow=true;crowns.castShadow=true;crowns2.castShadow=true;
    scene.add(trunks);scene.add(crowns);scene.add(crowns2);
  });

  /* street lamps along main roads */
  var lampSpots=[];
  MAP.roads.forEach(function(r){
    if(r.t!=="primary"&&r.t!=="secondary"&&r.t!=="tertiary"&&r.t!=="residential")return;
    var rw2=r._w||ROAD_W[r.t]||6;
    var w=rw2/2+1.15,acc=rand(0,20);
    for(var i=0;i<r.p.length-1;i++){
      var a=r.p[i],b=r.p[i+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      acc+=len;
      if(acc>34&&len>2){
        acc=0;
        var nx=-(b[1]-a[1])/len,nz=(b[0]-a[0])/len,side=(lampSpots.length%2)?1:-1;
        lampSpots.push([a[0]+nx*w*side,a[1]+nz*w*side,-nx*side,-nz*side,w]);
      }
    }
  });
  /* walidacja: latarnia odsunięta od swojej drogi potrafi stać na środku
     drogi poprzecznej na skrzyżowaniu — próbuj drugiej strony albo pomiń */
  (MAP.lamps||[]).forEach(function(p){
    var seg=nearestRoadSeg(p[0],p[1],30);
    if(!seg)return;
    var dx=seg.qx-p[0],dz=seg.qz-p[1],d=Math.hypot(dx,dz)||1;
    lampSpots.push([p[0],p[1],dx/d,dz/d,seg.w/2+1.15]);
  });
  lampSpots=lampSpots.filter(function(p){
    if(roadClearance(p[0],p[1])>=0.75)return true;
    var ox=p[0]+p[2]*2*p[4],oz=p[1]+p[3]*2*p[4];
    if(roadClearance(ox,oz)>=0.75){p[0]=ox;p[1]=oz;p[2]=-p[2];p[3]=-p[3];return true;}
    return false;
  }).slice(0,900);
  var poleG=new THREE.CylinderGeometry(0.07,0.1,6.4,6);
  var poleM=new THREE.MeshStandardMaterial({color:0x3c4248,roughness:0.6,metalness:0.6});
  var headG=new THREE.SphereGeometry(0.24,8,6);
  lampGlowMat=new THREE.MeshStandardMaterial({color:0x888888,emissive:0xffc37a,emissiveIntensity:0});
  lampPoolMat=new THREE.MeshBasicMaterial({map:softTex,color:0xffb45e,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  var poolG=new THREE.PlaneGeometry(15,15);
  var qFlat=new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI/2,0,0));
  var lampCells={};
  lampSpots.forEach(function(p){
    var k=Math.floor(p[0]/600)+","+Math.floor(p[1]/600);
    (lampCells[k]=lampCells[k]||[]).push(p);
  });
  Object.keys(lampCells).forEach(function(k){
    var cell=lampCells[k];
    var poles=new THREE.InstancedMesh(poleG,poleM,cell.length);
    var heads=new THREE.InstancedMesh(headG,lampGlowMat,cell.length);
    var pools=new THREE.InstancedMesh(poolG,lampPoolMat,cell.length);
    cell.forEach(function(p,i){
      var gy2=groundY(p[0],p[1]);
      m4.compose(v.set(p[0],gy2+3.2,p[1]),q.identity(),sc.set(1,1,1));poles.setMatrixAt(i,m4);
      var hx=p[0]+p[2]*1.6,hz=p[1]+p[3]*1.6;
      m4.compose(v.set(hx,gy2+6.45,hz),q,sc.set(1,0.7,1));heads.setMatrixAt(i,m4);
      m4.compose(v.set(hx,groundY(hx,hz)+0.09,hz),qFlat,sc.set(1,1,1));pools.setMatrixAt(i,m4);
      lampHeads.push([hx,hz]);
      addCircCollider(p[0],p[1],0.17,6.4,"latarnia",0.3,0,6.4);
    });
    pools.renderOrder=3;
    scene.add(poles);scene.add(heads);scene.add(pools);
  });
}

/* POI: szyldy sklepów/firm/kościołów + etykiety z LOD wg odległości */
var labelGroup=new THREE.Group();
var labelLOD=[]; /* {obj,x,z,maxD} */
var BRAND={
  "Biedronka":["#e2001a","#ffd200"],"Lidl":["#0050aa","#fff200"],"Dino":["#007a33","#ffffff"],
  "Netto":["#ffd200","#111111"],"Aldi":["#00005f","#ffffff"],"Intermarché":["#e2001a","#ffffff"],
  "POLOmarket":["#007a33","#ffd200"],"Żabka":["#006b2f","#ffffff"],"PSB Mrówka":["#f39200","#ffffff"],
  "Rossmann":["#c8102e","#ffffff"],"Hebe":["#e5007d","#ffffff"],"Action":["#003da5","#ffffff"],
  "Pepco":["#003da5","#ffd200"],"Media Expert":["#111111","#ffd200"],"Empik":["#111111","#ffffff"],
  "Orlen":["#e2001a","#ffffff"],"Eurocash":["#0050aa","#ffffff"],"Lewiatan":["#0050aa","#ffffff"],
  "Delikatesy Centrum":["#c8102e","#ffffff"],"Martes Sport":["#111111","#ffffff"],"Sinsay":["#111111","#ffffff"],
  "KiK":["#c8102e","#ffffff"],"Neonet":["#003da5","#ffffff"],"Duży Ben":["#111111","#ffd200"],
  "Mercedes Benz Manufacturing Poland Sp. z o.o.":["#111111","#ffffff"]
};
function poiPriority(p){
  if(p.k==="supermarket"||p.k==="doityourself")return 0;
  if(p.k==="place_of_worship"||p.k==="townhall"||p.k==="hospital"||p.k==="fuel")return 1;
  if(p.c==="shop"||p.k==="industrial"||p.k==="company"||p.k==="school"||p.k==="park"||p.k==="water")return 2;
  if(p.c==="amenity"||p.c==="office"||p.c==="tourism"||p.c==="healthcare")return 3;
  return 4;
}
function signTexture(text,bg,fg){
  var c=document.createElement("canvas");c.width=512;c.height=128;
  var g=c.getContext("2d");
  g.fillStyle=bg;g.fillRect(0,0,512,128);
  g.strokeStyle="rgba(255,255,255,0.85)";g.lineWidth=6;g.strokeRect(5,5,502,118);
  g.fillStyle=fg;g.textAlign="center";g.textBaseline="middle";
  var fs=64;g.font="900 "+fs+"px Arial";
  while(g.measureText(text).width>470&&fs>22){fs-=4;g.font="900 "+fs+"px Arial";}
  g.fillText(text,256,68);
  var t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  return t;
}

/* ---------- stacje benzynowe Jawora i okolicy ----------
   Kolory, szyldy i układ jak w rzeczywistości (sprawdzone 2026-12-31):
   ORLEN Kuziennicza 2 + MOP przy S3 (biel/czerwień, Stop Cafe),
   OMEGA Kuziennicza 17, MULLER Wyszyńskiego 14C (czerwień/grafit),
   AVIA Szpitalna 7 (czerwień/granat), PIEPRZYK Małuszów 67
   (czerwień/niebieski/żółty). Logo rysowane na canvas, nie kopiowane. */
function stationSignTexture(st,w,h,prices){
  var c=document.createElement("canvas");c.width=w;c.height=h;
  var g=c.getContext("2d");
  var acc="#"+st.accent.toString(16).padStart(6,"0");
  var dark="#"+st.dark.toString(16).padStart(6,"0");
  g.fillStyle=st.signBg||"#ffffff";g.fillRect(0,0,w,h);
  if(st.brand==="PIEPRZYK"){
    g.fillStyle="#c8102e";g.fillRect(0,0,w,h*0.30);
    g.fillStyle="#ffd700";g.fillRect(0,h*0.30,w,h*0.10);
    g.fillStyle="#0047bb";g.fillRect(0,h*0.40,w,h*0.14);
  }else if(st.brand==="AVIA"){
    g.fillStyle="#0a1e5a";g.fillRect(0,h*0.72,w,h*0.28);
    g.fillStyle="#e2001a";g.fillRect(0,h*0.64,w,h*0.08);
  }else if(st.brand==="MULLER"){
    g.fillStyle="#1e262e";g.fillRect(0,0,w,h);
    g.fillStyle="#e30017";g.fillRect(0,h*0.80,w,h*0.20);
  }else{
    g.fillStyle=acc;g.fillRect(0,h*0.78,w,h*0.22);
  }
  g.fillStyle=st.brand==="MULLER"?"#ffffff":dark;
  g.font="900 "+Math.round(h*(prices?0.30:0.52))+"px Arial, sans-serif";
  g.textAlign="center";g.textBaseline="middle";
  var label=st.brand==="OMEGA"?"Ω OMEGA":st.brand;
  g.fillText(label,w/2,h*(prices?0.20:0.42),w*0.94);
  if(prices){
    g.font="700 "+Math.round(h*0.115)+"px Arial, sans-serif";
    g.fillStyle=dark;
    g.fillText("95    6,19",w/2,h*0.47);
    g.fillText("ON    6,39",w/2,h*0.61);
    g.fillText("LPG  3,09",w/2,h*0.75);
  }else if(st.shop&&st.shop!==st.brand){
    g.font="700 "+Math.round(h*0.20)+"px Arial, sans-serif";
    g.fillStyle=acc;
    g.fillText(st.shop,w/2,h*0.68,w*0.9);
  }
  var t=new THREE.CanvasTexture(c);
  t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  return t;
}
function buildFuelStations(){
  var STATIONS=[
    {brand:"ORLEN",x:1162.6,z:-309.9,accent:0xe2001a,dark:0x1a1a1e,shop:"Stop Cafe"},
    {brand:"ORLEN",x:1243.8,z:-1788.4,accent:0xe2001a,dark:0x1a1a1e,shop:"Stop Cafe"},
    {brand:"OMEGA",x:146.7,z:-704.4,accent:0x14509e,dark:0x22303c,shop:"Sklep"},
    {brand:"MULLER",x:86,z:-243,accent:0xe30017,dark:0x1e262e,shop:"MULLER"},
    {brand:"AVIA",x:658,z:629,accent:0xe2001a,dark:0x0a1e5a,shop:"AVIA"},
    {brand:"PIEPRZYK",x:-777.9,z:-4196.7,accent:0xc8102e,dark:0x0047bb,shop:"PIEPRZYK"}
  ];
  STATIONS.forEach(function(st){
    var seg=roadClearanceInfo(st.x,st.z);
    var toRoadX=0,toRoadZ=1;
    if(seg&&seg.seg){
      var dx=seg.qx-st.x,dz=seg.qz-st.z,d=Math.hypot(dx,dz)||1;
      toRoadX=dx/d;toRoadZ=dz/d;
    }
    var g=new THREE.Group();
    var gy=groundY(st.x,st.z);
    g.position.set(st.x,gy,st.z);
    g.rotation.y=Math.atan2(toRoadX,toRoadZ); /* front (+Z) do drogi */
    scene.add(g);
    var white=new THREE.MeshStandardMaterial({color:0xf4f6f8,roughness:0.45,metalness:0.08});
    var accMat=new THREE.MeshStandardMaterial({color:st.accent,roughness:0.4,metalness:0.08,
      emissive:st.accent,emissiveIntensity:0.12});
    var darkMat=new THREE.MeshStandardMaterial({color:st.dark,roughness:0.55,metalness:0.15});
    var glassMat=new THREE.MeshStandardMaterial({color:0x18242e,roughness:0.12,metalness:0.6,
      emissive:0xffd9a0,emissiveIntensity:0.18});
    function box(w,h,d,mat,x,y,z,parent){
      var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
      m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;
      (parent||g).add(m);return m;
    }
    /* plac manewrowy */
    var slab=new THREE.Mesh(new THREE.BoxGeometry(26,0.14,20),
      new THREE.MeshStandardMaterial({color:0x9aa0a4,roughness:0.95}));
    slab.position.set(0,0.05,-1);slab.receiveShadow=true;g.add(slab);
    /* wiata */
    box(17,0.55,9.5,white,0,5.35,1.5);
    box(17.15,0.85,0.28,accMat,0,5.1,6.32);            /* pas frontowy */
    box(0.28,0.85,9.5,accMat,-8.55,5.1,1.5);
    box(0.28,0.85,9.5,accMat,8.55,5.1,1.5);
    if(st.brand==="PIEPRZYK")box(17.15,0.22,0.3,
      new THREE.MeshStandardMaterial({color:0xffd700,roughness:0.4}),0,4.55,6.32);
    if(st.brand==="AVIA")box(17.15,0.3,0.3,darkMat,0,4.5,6.32);
    var signMat=new THREE.MeshStandardMaterial({
      map:stationSignTexture(st,1024,256,false),
      emissive:0xffffff,emissiveMap:stationSignTexture(st,1024,256,false),
      emissiveIntensity:0.38,roughness:0.4});
    var sign=new THREE.Mesh(new THREE.PlaneGeometry(9.5,1.55),signMat);
    sign.position.set(0,5.12,6.48);g.add(sign);
    /* oświetlenie pod wiatą */
    var lampMat=new THREE.MeshStandardMaterial({color:0xffffff,
      emissive:0xfff2d8,emissiveIntensity:1.6});
    [-6,-2,2,6].forEach(function(lx){
      var lamp=new THREE.Mesh(new THREE.BoxGeometry(2.6,0.08,1.1),lampMat);
      lamp.position.set(lx,5.05,1.5);g.add(lamp);
    });
    /* słupy wiaty */
    [[-7.6,-2.4],[7.6,-2.4],[-7.6,5.4],[7.6,5.4]].forEach(function(c){
      var col=new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.17,5.1,10),white);
      col.position.set(c[0],2.55,c[1]);col.castShadow=true;g.add(col);
      var wp=localToWorld(st,g.rotation.y,c[0],c[1]);
      addCircCollider(wp[0],wp[1],0.34,5.1,"słup wiaty "+st.brand);
    });
    /* dystrybutory: 3 wyspy */
    [-4.6,0,4.6].forEach(function(px){
      box(2.4,0.18,1.3,darkMat,px,0.16,1.5);
      [-0.55,0.55].forEach(function(off){
        var pump=box(0.85,1.5,0.55,white,px+off,0.95,1.5);
        box(0.87,0.34,0.57,accMat,px+off,1.52,1.5);
        var scr=new THREE.Mesh(new THREE.PlaneGeometry(0.55,0.4),
          new THREE.MeshStandardMaterial({color:0x0c141c,emissive:0x9fd8ff,emissiveIntensity:0.7}));
        scr.position.set(px+off,1.18,1.79);g.add(scr);
        var scr2=scr.clone();scr2.position.z=1.21;scr2.rotation.y=Math.PI;g.add(scr2);
      });
      var wp2=localToWorld(st,g.rotation.y,px,1.5);
      addCircCollider(wp2[0],wp2[1],0.95,1.7,"dystrybutor "+st.brand);
    });
    /* sklep — tylko gdy w pobliżu nie stoi bryła OSM (np. budynek Orlenu) */
    var nearBuilding=false;
    (MAP.buildings||[]).forEach(function(b){
      if(nearBuilding||!b.p||!b.p.length)return;
      var bx=0,bz=0;b.p.forEach(function(p){bx+=p[0];bz+=p[1];});
      bx/=b.p.length;bz/=b.p.length;
      if(Math.hypot(bx-st.x,bz-st.z)<17)nearBuilding=true;
    });
    if(!nearBuilding){
      box(13,3.7,7,white,0,1.85,-8.6);
      box(13.4,0.4,7.4,darkMat,0,3.9,-8.6);
      box(12.2,2.1,0.18,glassMat,0,1.35,-5.02);
      box(13.1,0.95,0.24,accMat,0,3.15,-5.0);
      var shopSign=new THREE.Mesh(new THREE.PlaneGeometry(8.5,0.9),
        new THREE.MeshStandardMaterial({map:stationSignTexture(st,1024,128,false),
          emissive:0xffffff,emissiveMap:stationSignTexture(st,1024,128,false),
          emissiveIntensity:0.4,roughness:0.4}));
      shopSign.position.set(0,3.15,-4.86);g.add(shopSign);
      var wp3=localToWorld(st,g.rotation.y,0,-8.6);
      addObbCollider(wp3[0],wp3[1],-g.rotation.y,6.6,3.6,3.9,"sklep "+st.brand);
    }
    /* totem cenowy przy drodze */
    var tx=10.5,tz=7.5;
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.14,0.18,6.8,10),darkMat);
    pole.position.set(tx,3.4,tz);pole.castShadow=true;g.add(pole);
    var totemMat=new THREE.MeshStandardMaterial({
      map:stationSignTexture(st,512,1024,true),
      emissive:0xffffff,emissiveMap:stationSignTexture(st,512,1024,true),
      emissiveIntensity:0.5,roughness:0.35,side:THREE.DoubleSide});
    var totem=new THREE.Mesh(new THREE.BoxGeometry(1.9,3.6,0.22),
      [darkMat,darkMat,darkMat,darkMat,totemMat,totemMat]);
    totem.position.set(tx,5.1,tz);totem.castShadow=true;g.add(totem);
    var wp4=localToWorld(st,g.rotation.y,tx,tz);
    addCircCollider(wp4[0],wp4[1],0.4,6.8,"totem "+st.brand);
    /* etykieta */
    var sp=textSprite("⛽ "+st.brand,{h:2.3,bg:"rgba(10,14,20,0.82)",
      border:"#"+st.accent.toString(16).padStart(6,"0")});
    sp.position.set(st.x,gy+9.5,st.z);labelGroup.add(sp);
    labelLOD.push({obj:sp,x:st.x,z:st.z,maxD:520});
  });
  function localToWorld(st,rotY,lx,lz){
    var c=Math.cos(rotY),s=Math.sin(rotY);
    return [st.x+lx*c+lz*s,st.z-lx*s+lz*c];
  }
}

function buildLabels(){
  scene.add(labelGroup);
  var sorted=MAP.pois.slice().sort(function(a,b){return poiPriority(a)-poiPriority(b);});
  var poleMat=new THREE.MeshStandardMaterial({color:0x4a5058,roughness:0.5,metalness:0.7});
  sorted.forEach(function(p){
    if(!p.n||p.n.length<2)return;
    var pr=poiPriority(p);
    if(pr>=4&&!/kościół|kaplica|ratusz|zamek|muzeum/i.test(p.n))return;
    /* szyld przy drodze: słup z tablicą w kolorach marki, zwrócony do jezdni */
    var seg=nearestRoadSeg(p.p[0],p.p[1],90);
    if(seg&&p.k!=="fuel"&&(p.c==="shop"||p.k==="industrial"||p.k==="company"||p.k==="place_of_worship"||p.k==="school"||p.k==="hospital"||p.k==="townhall")){
      var dx=p.p[0]-seg.qx,dz=p.p[1]-seg.qz,d=Math.hypot(dx,dz)||1;
      var off=Math.min(d,seg.w/2+2.2);
      var sx=seg.qx+dx/d*off,sz=seg.qz+dz/d*off;
      for(var push=0;push<7&&roadClearance(sx,sz)<0.8;push++){
        off+=1;sx=seg.qx+dx/d*off;sz=seg.qz+dz/d*off;
      }
      var brand=BRAND[p.n]||(p.k==="place_of_worship"?["#2c2c34","#f2e6c8"]:
        p.k==="industrial"||p.k==="company"?["#1d3a5f","#ffffff"]:
        p.k==="fuel"?["#c8102e","#ffffff"]:["#173a5e","#ffffff"]);
      if(roadClearance(sx,sz)<0.8){ /* słup wypadłby na jezdnię — sam sprite */ }
      else{
      var big=pr===0;
      var bw=big?7.5:5.2,bh=big?1.9:1.35,ph=big?5.6:4.2;
      var grp=new THREE.Group();grp.position.set(sx,groundY(sx,sz),sz);
      grp.rotation.y=Math.atan2(seg.qx-sx,seg.qz-sz);
      var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.11,ph,8),poleMat);
      pole.position.y=ph/2;pole.castShadow=true;grp.add(pole);
      var boardMat=new THREE.MeshStandardMaterial({map:signTexture(p.n,brand[0],brand[1]),roughness:0.45,
        emissive:0xffffff,emissiveIntensity:0.06,emissiveMap:null});
      var board=new THREE.Mesh(new THREE.BoxGeometry(bw,bh,0.16),
        [poleMat,poleMat,poleMat,poleMat,boardMat,boardMat]);
      board.position.y=ph+bh/2-0.2;board.castShadow=true;grp.add(board);
      labelGroup.add(grp);
      labelLOD.push({obj:grp,x:sx,z:sz,maxD:big?620:420});
      addCircCollider(sx,sz,0.22,ph,"słup szyldu",0.3,0,ph);
      }
    }
    /* etykieta nad miejscem (widoczna z daleka, LOD) */
    var sp=textSprite(p.n,{h:pr===0?3.4:2.6,bg:"rgba(8,12,20,0.72)",border:"rgba(255,255,255,0.35)"});
    sp.position.set(p.p[0],groundY(p.p[0],p.p[1])+(pr<=1?15:11.5),p.p[1]);
    sp.userData.isLabel=true;
    labelGroup.add(sp);
    labelLOD.push({obj:sp,x:p.p[0],z:p.p[1],maxD:pr===0?900:pr===1?750:pr===2?520:380});
  });
  function townSign(text,x,z,ry){
    var g=new THREE.Group();
    var board=new THREE.Mesh(new THREE.BoxGeometry(4.6,1.15,0.12),new THREE.MeshStandardMaterial({color:0x14632e,roughness:0.55}));
    board.position.y=2.5;board.castShadow=true;g.add(board);
    var label=textSprite(text,{h:1.05,bg:"rgba(20,99,46,0)",border:"rgba(0,0,0,0)"});
    label.position.set(0,2.5,0.1);g.add(label);
    [-1.7,1.7].forEach(function(dx){
      var post=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,2.5,6),new THREE.MeshStandardMaterial({color:0x777777,metalness:0.7,roughness:0.4}));
      post.position.set(dx,1.25,0);g.add(post);
    });
    g.position.set(x,groundY(x,z),z);g.rotation.y=ry;scene.add(g);
  }
  townSign("JAWOR",-1612,-428,Math.PI/2);
  townSign("PIOTROWICE",-2062,-448,-Math.PI/2);
  townSign("CHEŁMIEC",-4206,735,0.3);
  townSign("KOLONIA CHEŁMIEC",-4884,660,1.2);
  townSign("JERZYKÓW",-4982,1034,2.1);
  [["CHEŁMIEC",-4200,742,3.8,1200],["KOLONIA CHEŁMIEC",-4902,696,3.2,1000],
   ["JERZYKÓW · KOLONIA JEŻYKÓW",-4991,1038,3.2,1000],
   ["WINNA GÓRA · KOPALNIA BAZALTU",-3703,-684,3.4,1300],
   ["KALWARIA · GÓRZEC 445 m",-6216,-376,3.8,1600]].forEach(function(cfg){
    var sp3=textSprite(cfg[0],{h:cfg[3],bg:"rgba(8,12,20,0.72)",border:"rgba(255,255,255,0.35)"});
    sp3.position.set(cfg[1],groundY(cfg[1],cfg[2])+18,cfg[2]);labelGroup.add(sp3);
    labelLOD.push({obj:sp3,x:cfg[1],z:cfg[2],maxD:cfg[4]});
  });
  var rynek=textSprite("RYNEK · JAWOR",{h:3.6});
  rynek.position.set(232,groundY(232,151)+19,151);labelGroup.add(rynek);
  labelLOD.push({obj:rynek,x:232,z:151,maxD:1100});
  var piotro=textSprite("PIOTROWICE",{h:3.6});
  piotro.position.set(-2900,groundY(-2900,-380)+17,-380);labelGroup.add(piotro);
  labelLOD.push({obj:piotro,x:-2900,z:-380,maxD:1100});
  var jawor=textSprite("JAWOR",{h:4.2});
  jawor.position.set(0,groundY(0,-300)+24,-300);labelGroup.add(jawor);
  labelLOD.push({obj:jawor,x:0,z:-300,maxD:1600});
  /* nazwy rzek i zalewów */
  [["Nysa Szalona",-420,420],["Zalew Jawornik",-584,689],["Park Miejski",297,823],["Park Pokoju",-19,-166]]
  .forEach(function(cfg){
    var sp2=textSprite(cfg[0],{h:2.8,bg:"rgba(10,40,60,0.75)",border:"rgba(140,200,240,0.8)"});
    sp2.position.set(cfg[1],groundY(cfg[1],cfg[2])+9,cfg[2]);labelGroup.add(sp2);
    labelLOD.push({obj:sp2,x:cfg[1],z:cfg[2],maxD:700});
  });
}
var labelLODTimer=0;
function updateLabelLOD(dt){
  labelLODTimer-=dt;if(labelLODTimer>0)return;
  labelLODTimer=0.45;
  for(var i=0;i<labelLOD.length;i++){
    var L=labelLOD[i];
    var dx=L.x-player.x,dz=L.z-player.z;
    var md=Math.min(L.maxD,gameState==="menu"?430:720);L.obj.visible=(dx*dx+dz*dz)<md*md;
  }
  for(var ti=0;ti<tileMeshes.length;ti++){
    var T=tileMeshes[ti];
    var tdx=T.x-player.x,tdz=T.z-player.z,lim=(gameState==="menu"?390:620)+T.r;
    T.mesh.visible=(tdx*tdx+tdz*tdz)<lim*lim;
  }
}
/* oznakowanie hierarchii: tarcze DK3/S3 i DW320/365/382 co ~450 m,
   drogowskazy na fabrykę Mercedesa, Pieprzyk i Jawor */
function buildRoadSigns(){
  var poleMat=new THREE.MeshStandardMaterial({color:0x4a5058,roughness:0.5,metalness:0.7});
  function signBoard(x,z,ang,text,bg,fg,w,h,poleH,exactY){
    if(exactY===undefined&&roadClearance(x,z)<0.6)return;
    var g=new THREE.Group();g.position.set(x,exactY===undefined?groundY(x,z):exactY,z);g.rotation.y=ang;
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.06,poleH,7),poleMat);
    pole.position.y=poleH/2;pole.castShadow=true;g.add(pole);
    var mat=new THREE.MeshStandardMaterial({map:signTexture(text,bg,fg),roughness:0.45,
      emissive:0xffffff,emissiveIntensity:0.05});
    var board=new THREE.Mesh(new THREE.BoxGeometry(w,h,0.07),
      [poleMat,poleMat,poleMat,poleMat,mat,mat]);
    board.position.y=poleH+h/2-0.1;board.castShadow=true;g.add(board);
    scene.add(g);
    labelLOD.push({obj:g,x:x,z:z,maxD:520});
    if(exactY===undefined)addCircCollider(x,z,0.14,poleH,"znak drogowy",0.25,0,poleH);
    else addCircColliderY(x,z,0.14,exactY,exactY+poleH,"znak drogowy");
  }
  var accByRef={};
  roadSegs.forEach(function(seg){
    if(!seg.ref)return;
    var len=Math.hypot(seg.bx-seg.ax,seg.bz-seg.az);
    accByRef[seg.ref]=(accByRef[seg.ref]||0)+len;
    if(accByRef[seg.ref]<450)return;
    accByRef[seg.ref]=0;
    var dx=(seg.bx-seg.ax)/len,dz=(seg.bz-seg.az)/len;
    var nx=-dz,nz=dx; /* prawa strona kierunku segmentu */
    var x=(seg.ax+seg.bx)/2+nx*(seg.w/2+1.0);
    var z=(seg.az+seg.bz)/2+nz*(seg.w/2+1.0);
    var ang=Math.atan2(-dx,-dz); /* tarcza do nadjeżdżających */
    if(seg.ref==="S3")signBoard(x,z,ang,"S3 · DK3","#0b4ea2","#ffffff",2.2,0.85,2.6);
    else signBoard(x,z,ang,"DW"+seg.ref.split(";")[0],"#f7c948","#111111",2.0,0.8,2.5);
  });
  /* drogowskazy (zielone tablice jak w PL) */
  signBoard(-660,-3885,Math.PI,"DK3 · Pieprzyk →","#14632e","#ffffff",4.6,1.0,3.0);
  signBoard(-1290,-2985,0,"← Jawor · DW320","#14632e","#ffffff",4.6,1.0,3.0);
  signBoard(-1088,-3345,Math.PI/2,"Mercedes-Benz →","#111111","#ffffff",4.8,1.05,3.2);
  signBoard(-760,-4175,Math.PI,"Pieprzyk · DK3","#14632e","#ffffff",4.4,1.0,3.0);
  signBoard(-1612,-428,Math.PI/2,"JAWOR · DK3","#14632e","#ffffff",4.4,1.0,3.0);
  /* tablice kierunkowe łącznic z OSM (destination) + węzły S3 */
  MAP.roads.forEach(function(r){
    if(!r.dest||r.t!=="motorway_link")return;
    var pts=r.p,acc=0,total=0,i;
    for(i=0;i<pts.length-1;i++)total+=Math.hypot(pts[i+1][0]-pts[i][0],pts[i+1][1]-pts[i][1]);
    var target=Math.min(total*0.30,55);
    for(i=0;i<pts.length-1;i++){
      var a=pts[i],b=pts[i+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(acc+len>=target){
        var t=(target-acc)/(len||1),ux=(b[0]-a[0])/(len||1),uz=(b[1]-a[1])/(len||1);
        var nx=-uz,nz=ux; /* prawa strona */
        var sx=a[0]+(b[0]-a[0])*t+nx*(r._w/2+1.1);
        var sz=a[1]+(b[1]-a[1])*t+nz*(r._w/2+1.1);
        var sy=r._y[i]+(r._y[i+1]-r._y[i])*t;
        var label=(r.destRef?r.destRef+" · ":"")+r.dest.split(";")[0]+" →";
        signBoard(sx,sz,Math.atan2(-ux,-uz),label,"#0b4ea2","#ffffff",4.6,0.95,2.7,sy);
        break;
      }
      acc+=len;
    }
  });
  (MAP.junctions||[]).forEach(function(jn){
    signBoard(jn.p[0]+9,jn.p[1]+7,Math.PI*0.75,
      "S3 · węzeł "+(jn.ref||"")+" "+jn.n,"#0b4ea2","#ffffff",5.2,1.0,3.1);
  });
  /* węzeł Jawor Północ: S3 wiaduktem nad DW320 (starą DK3) i rondem */
  signBoard(-238,-3018,Math.PI,"DW320 · stara DK3 · Jawor","#14632e","#ffffff",5.6,1.0,3.0);
  signBoard(-322,-3172,0,"DW320 · stara DK3 · Legnica","#14632e","#ffffff",5.6,1.0,3.0);
  signBoard(-196,-3062,Math.PI/2,"S3 ↑ Legnica","#0b4ea2","#ffffff",4.4,0.95,2.8);
  signBoard(-356,-3122,-Math.PI/2,"S3 ↑ Jelenia Góra","#0b4ea2","#ffffff",4.8,0.95,2.8);
  /* żart Patryka: neon przy Komendzie Powiatowej Policji w Jaworze */
  var police=MAP.pois.filter(function(p){return p.k==="police";})[0];
  if(police){
    var seg=nearestRoadSeg(police.p[0],police.p[1],90);
    var nx2=police.p[0],nz2=police.p[1],nang=0;
    if(seg){
      var ddx=police.p[0]-seg.qx,ddz=police.p[1]-seg.qz,dd=Math.hypot(ddx,ddz)||1;
      var off=Math.min(dd,seg.w/2+2.6);
      nx2=seg.qx+ddx/dd*off;nz2=seg.qz+ddz/dd*off;
      nang=Math.atan2(seg.qx-nx2,seg.qz-nz2);
      for(var push=0;push<6&&roadClearance(nx2,nz2)<0.8;push++){
        off+=1;nx2=seg.qx+ddx/dd*off;nz2=seg.qz+ddz/dd*off;
      }
    }
    var c=document.createElement("canvas");c.width=1024;c.height=320;
    var g2=c.getContext("2d");
    g2.fillStyle="#12060f";g2.fillRect(0,0,1024,320);
    g2.textAlign="center";g2.shadowColor="#ff2e9a";g2.shadowBlur=34;
    g2.fillStyle="#ffd7ef";g2.font="900 118px Arial";
    g2.fillText("BURDEL",512,128);
    g2.shadowColor="#22d3ee";g2.fillStyle="#d9f7ff";g2.font="900 92px Arial";
    g2.fillText("STRIP CLUB POLICE",512,248);
    var tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
    window.__neonMat=new THREE.MeshStandardMaterial({map:tex,roughness:0.4,
      emissive:0xffffff,emissiveMap:tex,emissiveIntensity:0.55});
    var grp=new THREE.Group();grp.position.set(nx2,groundY(nx2,nz2),nz2);
    grp.rotation.y=nang;
    [-2.6,2.6].forEach(function(px){
      var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.08,4.6,8),poleMat);
      pole.position.set(px,2.3,0);pole.castShadow=true;grp.add(pole);
    });
    var board=new THREE.Mesh(new THREE.BoxGeometry(7.2,2.25,0.16),
      [poleMat,poleMat,poleMat,poleMat,window.__neonMat,window.__neonMat]);
    board.position.y=5.4;board.castShadow=true;grp.add(board);
    var glow=new THREE.Sprite(new THREE.SpriteMaterial({map:softTex,color:0xff2e9a,
      transparent:true,opacity:0.35,depthWrite:false,blending:THREE.AdditiveBlending}));
    glow.scale.set(11,4.5,1);glow.position.y=5.4;grp.add(glow);
    window.__neonGlow=glow;
    scene.add(grp);
    labelLOD.push({obj:grp,x:nx2,z:nz2,maxD:700});
    addCircCollider(nx2,nz2,0.3,4.6,"neon",0.4,0,4.6);
  }
}
/* sygnalizacja, przystanki, znaki P */
function buildStreetFurniture(){
  var poleMat=new THREE.MeshStandardMaterial({color:0x3c4248,roughness:0.5,metalness:0.7});
  function edgeSpot(x,z,extra){
    var seg=nearestRoadSeg(x,z,40);
    if(!seg)return roadClearance(x,z)>=0.5?{x:x,z:z,ang:0}:null;
    var dx=seg.bx-seg.ax,dz=seg.bz-seg.az,len=Math.hypot(dx,dz)||1;
    var nx=-dz/len,nz=dx/len,best=null;
    [1,-1].forEach(function(side){
      var px=seg.qx+nx*(seg.w/2+extra)*side,pz=seg.qz+nz*(seg.w/2+extra)*side;
      var cl=roadClearance(px,pz);
      if(!best||cl>best.cl)best={x:px,z:pz,cl:cl,ang:Math.atan2(seg.qx-px,seg.qz-pz)};
    });
    return best&&best.cl>=0.45?best:null;
  }
  (MAP.signals||[]).forEach(function(p){
    var spot=edgeSpot(p[0],p[1],0.95);if(!spot)return; /* punkt OSM bywa środkiem skrzyżowania */
    var g=new THREE.Group();g.position.set(spot.x,groundY(spot.x,spot.z),spot.z);
    g.rotation.y=spot.ang;scene.add(g);
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.08,4.6,8),poleMat);
    pole.position.y=2.3;pole.castShadow=true;g.add(pole);
    var box=new THREE.Mesh(new THREE.BoxGeometry(0.34,0.95,0.28),new THREE.MeshStandardMaterial({color:0x1a1c20,roughness:0.5}));
    box.position.y=4.15;g.add(box);
    [[0xff2222,4.45],[0xffaa00,4.15],[0x22cc44,3.85]].forEach(function(cfg,ci){
      var lamp=new THREE.Mesh(new THREE.SphereGeometry(0.105,12,10),
        new THREE.MeshStandardMaterial({color:cfg[0],emissive:cfg[0],emissiveIntensity:ci===2?1.6:0.12}));
      lamp.position.set(0,cfg[1],0.16);g.add(lamp);
      var lamp2=lamp.clone();lamp2.position.z=-0.16;g.add(lamp2);
    });
    addCircCollider(spot.x,spot.z,0.16,4.6,"sygnalizator",0.3,0,4.6);
  });
  (MAP.busStops||[]).forEach(function(bs){
    var bspot=edgeSpot(bs.p[0],bs.p[1],0.85);
    if(!bspot)return;
    var g=new THREE.Group();g.position.set(bspot.x,groundY(bspot.x,bspot.z),bspot.z);
    g.rotation.y=bspot.ang;scene.add(g);
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.09,3.1,8),poleMat);
    pole.position.y=1.55;g.add(pole);
    var board=new THREE.Mesh(new THREE.BoxGeometry(0.62,0.62,0.05),
      new THREE.MeshStandardMaterial({map:signTexture("BUS","#0050aa","#ffffff"),roughness:0.5}));
    board.position.y=2.85;board.castShadow=true;g.add(board);
    if(bs.n){
      var sp=textSprite(bs.n,{h:1.5,bg:"rgba(0,60,130,0.85)",border:"rgba(255,255,255,0.7)"});
      sp.position.set(bs.p[0],groundY(bs.p[0],bs.p[1])+4.1,bs.p[1]);labelGroup.add(sp);
      labelLOD.push({obj:sp,x:bs.p[0],z:bs.p[1],maxD:260});
    }
  });
}

/* puddles (reflective) */
var puddleMat=new THREE.MeshStandardMaterial({color:0x8fb6cc,roughness:0.05,metalness:0.92,transparent:true,opacity:0});
var puddles=[];
function buildPuddles(){
  var geo=new THREE.CircleGeometry(1,20);
  for(var i=0;i<130;i++){
    var seg=pick(roadSegs);if(!seg)break;
    var t=Math.random();
    var x=lerp(seg.ax,seg.bx,t)+rand(-1.6,1.6),z=lerp(seg.az,seg.bz,t)+rand(-1.6,1.6);
    var m=new THREE.Mesh(geo,puddleMat);
    m.rotation.order="YXZ";m.rotation.x=-Math.PI/2-slopeAt(x,z,0,seg.yA).pitch;
    m.position.set(x,groundHeightAt(x,z,seg.yA)+0.035,z);
    m.scale.set(rand(1.4,3.6),rand(0.9,2.2),1);m.rotation.z=rand(0,6.28);
    m.renderOrder=5;scene.add(m);puddles.push(m);
  }
}

/* ---------- rounded helpers (no kanciaki) ---------- */
var __rboxCache={};
function roundedBoxGeo(w,h,d,r){
  r=Math.min(r,Math.min(w,h,d)/2.05);
  var key=[w,h,d,r].map(function(v){return v.toFixed(3);}).join(",");
  if(__rboxCache[key])return __rboxCache[key];
  var g=new THREE.BoxGeometry(w,h,d,4,4,4);
  var pos=g.attributes.position,inner=new THREE.Vector3(w/2-r,h/2-r,d/2-r),v=new THREE.Vector3(),c=new THREE.Vector3();
  for(var i=0;i<pos.count;i++){
    v.fromBufferAttribute(pos,i);
    c.set(clamp(v.x,-inner.x,inner.x),clamp(v.y,-inner.y,inner.y),clamp(v.z,-inner.z,inner.z));
    var dir=v.clone().sub(c);
    if(dir.lengthSq()>1e-9)v.copy(c).add(dir.normalize().multiplyScalar(r));
    pos.setXYZ(i,v.x,v.y,v.z);
  }
  g.computeVertexNormals(); /* smooth shading, żadnych kanciaków */
  __rboxCache[key]=g;return g;
}
function rbox(w,h,d,r,mat){
  var m=new THREE.Mesh(roundedBoxGeo(w,h,d,r),mat);m.castShadow=true;m.receiveShadow=true;return m;
}
/* Lofted smooth body: sections along +Z(front=-Z?) -> car forward is -Z local? We use forward +X? Keep: forward = -Z is three convention; but physics heading uses dir (sin,cos). Model built facing +Z? Decide: model nose at -Z, group.rotation.y=heading where heading dir=(sin h, cos h) in xz... verify: rotation.y=h maps local -Z to (-sin h, -cos h). So set rotation.y = h+PI. Simpler: build nose at +Z, rotation.y=h maps +Z to (sin h, cos h). Nose +Z. */
function loft(sections,mat){
  /* sections: [{z, w(half width), y0(bottom), y1(top), r(roundness 0..1)}] profile around: sampled rounded rectangle-ish cross-section, top narrower */
  var ringPts=14,pos=[],idx=[],uvs=[];
  sections.forEach(function(s,si){
    for(var i=0;i<ringPts;i++){
      var t=i/ringPts*Math.PI*2;
      var cx=Math.cos(t),cy=Math.sin(t);
      var topNarrow=cy>0?1-0.16*cy:1;
      var x=cx*s.w*topNarrow;
      var y=(s.y0+s.y1)/2+cy*(s.y1-s.y0)/2;
      /* flatten bottom */
      if(cy<-0.55)y=s.y0+(y-s.y0)*0.35;
      pos.push(x,y,s.z);uvs.push(i/ringPts,si/(sections.length-1));
    }
  });
  for(var s2=0;s2<sections.length-1;s2++)for(var i2=0;i2<ringPts;i2++){
    var a=s2*ringPts+i2,b=s2*ringPts+(i2+1)%ringPts,c=(s2+1)*ringPts+i2,d=(s2+1)*ringPts+(i2+1)%ringPts;
    idx.push(a,c,b,b,c,d);
  }
  /* caps */
  function cap(si,flip){
    var s=sections[si],ci=pos.length/3;
    pos.push(0,(s.y0+s.y1)/2,s.z);uvs.push(0.5,0.5);
    for(var i=0;i<ringPts;i++){var a=si*ringPts+i,b=si*ringPts+(i+1)%ringPts;if(flip)idx.push(ci,a,b);else idx.push(ci,b,a);}
  }
  cap(0,true);cap(sections.length-1,false);
  var g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
  g.setIndex(idx);g.computeVertexNormals();
  var m=new THREE.Mesh(g,mat);m.castShadow=true;m.receiveShadow=true;return m;
}
var MATS={
  black:new THREE.MeshStandardMaterial({color:0x14161a,roughness:0.62,metalness:0.25}),
  trim:new THREE.MeshStandardMaterial({color:0x1d2026,roughness:0.45,metalness:0.35}),
  chrome:new THREE.MeshStandardMaterial({color:0xd9dee6,roughness:0.16,metalness:1}),
  glass:new THREE.MeshPhysicalMaterial({color:0x0a141e,roughness:0.08,metalness:0.15,transparent:true,opacity:0.96,envMapIntensity:0.6,clearcoat:1}),
  tire:new THREE.MeshStandardMaterial({color:0x151515,roughness:0.92,metalness:0}),
  rim:new THREE.MeshStandardMaterial({color:0xc8ccd4,roughness:0.28,metalness:0.95,envMapIntensity:1.3}),
  rimDark:new THREE.MeshStandardMaterial({color:0x2c2f36,roughness:0.35,metalness:0.9}),
  disc:new THREE.MeshStandardMaterial({color:0x9aa0a8,roughness:0.38,metalness:0.95}),
  caliper:new THREE.MeshStandardMaterial({color:0xc02020,roughness:0.4,metalness:0.3}),
  interior:new THREE.MeshStandardMaterial({color:0x17191e,roughness:0.92}),
  seat:new THREE.MeshStandardMaterial({color:0x24262c,roughness:0.88}),
  amber:new THREE.MeshStandardMaterial({color:0xd97c16,roughness:0.3,emissive:0x7a3d00,emissiveIntensity:0.35}),
  redLens:new THREE.MeshStandardMaterial({color:0x8f1016,roughness:0.22,emissive:0x550000,emissiveIntensity:0.7,envMapIntensity:1.2}),
  clearLens:new THREE.MeshPhysicalMaterial({color:0xcfe0ea,roughness:0.05,metalness:0.1,transparent:true,opacity:0.26,envMapIntensity:1.4,clearcoat:1})
};
var tireTex=makeTex(256,64,function(g,w,h){
  g.fillStyle="#161616";g.fillRect(0,0,w,h);
  g.fillStyle="#222";for(var x=0;x<w;x+=16){g.save();g.translate(x,0);g.rotate(0.5);g.fillRect(0,-10,7,h+20);g.restore();}
  g.fillStyle="#0c0c0c";g.fillRect(0,26,w,4);g.fillRect(0,38,w,4);
},true);
MATS.tire.map=tireTex;
function plateTex(text){
  return makeTex(256,56,function(g,w,h){
    g.fillStyle="#f4f6f8";g.fillRect(0,0,w,h);
    g.fillStyle="#1c3f94";g.fillRect(0,0,30,h);
    g.fillStyle="#ffd23f";for(var i=0;i<8;i++){g.beginPath();g.arc(15,12+i*0,2,0,7);g.fill();}
    g.fillStyle="#fff";g.font="bold 15px Arial";g.textAlign="center";g.fillText("PL",15,44);
    g.fillStyle="#111";g.font="900 38px Arial";g.fillText(text,142,42);
    g.strokeStyle="#111";g.lineWidth=4;g.strokeRect(2,2,w-4,h-4);
  });
}
/* Profilowane nadwozie: sekcje wzdłuż +Z (nos), przekrój supereliptyczny
   z tumblehome (taper), wgłębieniem środka maski (dip) i garbem błotników (peak). */
function loft2(sections,mat){
  var ring=40,pos=[],idx=[],uvs=[];
  sections.forEach(function(s,si){
    var mid=(s.y0+s.y1)/2,half=(s.y1-s.y0)/2,taper=s.taper||0.10;
    for(var i=0;i<ring;i++){
      var t=i/ring*Math.PI*2,cx=Math.cos(t),cy=Math.sin(t);
      var sx=(cx<0?-1:1)*Math.pow(Math.abs(cx),0.66);
      var sy=(cy<0?-1:1)*Math.pow(Math.abs(cy),0.78);
      var x=sx*s.w;
      if(cy>0)x*=1-taper*cy*cy;
      var y=mid+sy*half;
      if(cy<-0.62)y=s.y0+(y-s.y0)*0.38; /* płaska podłoga */
      if(cy>0.5){
        var k=(cy-0.5)/0.5,rel=Math.min(1,Math.abs(x)/(s.w*0.92));
        y-=(s.dip||0)*(1-rel*rel)*k; /* środek maski niżej niż błotniki */
        y+=(s.peak||0)*Math.exp(-Math.pow((Math.abs(x)-0.60)/0.17,2))*k;
      }
      pos.push(x,y,s.z);uvs.push(i/ring,si/(sections.length-1));
    }
  });
  for(var a=0;a<sections.length-1;a++)for(var b=0;b<ring;b++){
    var p=a*ring+b,q=a*ring+(b+1)%ring,r=(a+1)*ring+b,d=(a+1)*ring+(b+1)%ring;
    idx.push(p,r,q,q,r,d);
  }
  function cap(si,flip){
    var s=sections[si],ci=pos.length/3;
    pos.push(0,(s.y0+s.y1)/2,s.z);uvs.push(0.5,0.5);
    for(var i=0;i<ring;i++){var p=si*ring+i,q=si*ring+(i+1)%ring;if(flip)idx.push(ci,p,q);else idx.push(ci,q,p);}
  }
  cap(0,true);cap(sections.length-1,false);
  var g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
  g.setIndex(idx);g.computeVertexNormals();
  var m=new THREE.Mesh(g,mat);m.castShadow=true;m.receiveShadow=true;return m;
}
function shapeMesh(pts,depth,mat,bevel){
  var sh=new THREE.Shape();
  pts.forEach(function(p,i){if(i===0)sh.moveTo(p[0],p[1]);else sh.lineTo(p[0],p[1]);});
  sh.closePath();
  var g=new THREE.ExtrudeGeometry(sh,{depth:depth,bevelEnabled:bevel>0,bevelThickness:bevel,bevelSize:bevel,bevelSegments:2,curveSegments:12});
  var m=new THREE.Mesh(g,mat);m.castShadow=true;return m;
}

/* Koło: spin obraca się wokół osi X auta (toczenie), felga lokalnie +Z na zewnątrz. */
function makeWheel(radius,width,style,side){
  var spin=new THREE.Group();
  var g=new THREE.Group();
  g.rotation.y=(side<0?-Math.PI/2:Math.PI/2);
  spin.add(g);
  var rimMat=style==="dark"?MATS.rimDark:style==="yellow"?
    new THREE.MeshStandardMaterial({color:0xffcc00,roughness:0.35,metalness:0.5}):MATS.rim;
  /* opona: profil toczony — ścianka boczna, ramię, bieżnik */
  var prof=[[0.60,-0.50],[0.80,-0.50],[0.93,-0.44],[0.995,-0.30],[1.0,-0.12],[1.0,0.12],[0.995,0.30],[0.93,0.44],[0.80,0.50],[0.60,0.50]]
    .map(function(p){return new THREE.Vector2(radius*p[0],width*p[1]);});
  var tire=new THREE.Mesh(new THREE.LatheGeometry(prof,40),MATS.tire);
  tire.rotation.x=Math.PI/2;tire.castShadow=true;g.add(tire);
  var barrel=new THREE.Mesh(new THREE.CylinderGeometry(radius*0.605,radius*0.605,width*0.86,28,1,true),rimMat);
  barrel.rotation.x=Math.PI/2;g.add(barrel);
  var lip=new THREE.Mesh(new THREE.TorusGeometry(radius*0.60,0.016,8,36),rimMat);
  lip.position.z=width*0.47;g.add(lip);
  var disc=new THREE.Mesh(new THREE.CylinderGeometry(radius*0.47,radius*0.47,0.032,28),MATS.disc);
  disc.rotation.x=Math.PI/2;disc.position.z=width*0.16;g.add(disc);
  var cal=rbox(0.06,0.13,0.16,0.025,MATS.caliper);cal.position.set(radius*0.30,0.04,width*0.14);g.add(cal);
  /* felga: 5 podwójnych ramion (M) albo gęsta siatka */
  var spokes=style==="mesh"?10:5;
  for(var i=0;i<spokes;i++){
    var base=i/spokes*Math.PI*2;
    var offs=style==="mesh"?[0]:[-0.115,0.115];
    offs.forEach(function(off){
      var a=base+off;
      var sp=rbox(style==="mesh"?0.04:0.052,radius*0.54,0.05,0.018,rimMat);
      sp.position.set(Math.sin(a)*radius*0.335,Math.cos(a)*radius*0.335,width*0.40);
      sp.rotation.z=-a;g.add(sp);
    });
  }
  var hub=new THREE.Mesh(new THREE.CylinderGeometry(radius*0.20,radius*0.20,0.07,20),rimMat);
  hub.rotation.x=Math.PI/2;hub.position.z=width*0.40;g.add(hub);
  var cap=new THREE.Mesh(new THREE.CylinderGeometry(radius*0.095,radius*0.095,0.02,20),
    new THREE.MeshStandardMaterial({color:0x2456a8,roughness:0.3,metalness:0.4}));
  cap.rotation.x=Math.PI/2;cap.position.z=width*0.45;g.add(cap);
  for(var n=0;n<5;n++){
    var na=n/5*Math.PI*2+0.3;
    var nut=new THREE.Mesh(new THREE.CylinderGeometry(0.013,0.013,0.025,6),MATS.trim);
    nut.rotation.x=Math.PI/2;
    nut.position.set(Math.sin(na)*radius*0.145,Math.cos(na)*radius*0.145,width*0.44);g.add(nut);
  }
  var ring=new THREE.Mesh(new THREE.TorusGeometry(radius*0.82,0.008,6,40),
    new THREE.MeshStandardMaterial({color:0x333333,roughness:0.9}));
  ring.position.z=width*0.495;g.add(ring);
  return spin;
}

/* ===== BMW E46 COUPÉ (4,49 × 1,76 × 1,37 m, rozstaw osi 2,73 m, nos +Z) ===== */
var CAR_COLORS=[
  {name:"Estoril Blau",hex:0x1d4e89},{name:"Imola Rot",hex:0xa5121d},{name:"Titan Silber",hex:0xb9bec6},
  {name:"Schwarz",hex:0x101114},{name:"Alpinweiß",hex:0xe8eaec},{name:"Phoenix Gelb",hex:0xd9a40a},
  {name:"Laguna Seca",hex:0x3f8f96},{name:"Violett",hex:0x4b2a63}
];
/* ===== BMW E46 COUPÉ — jeden spójny model, części dopasowane bez przenikania =====
   Karoseria = jedna powłoka (sekcje wzdłuż auta) z prawdziwymi wycięciami
   nadkoli; koła siedzą w nadkolach z tubami, szyby w otworach kabiny z
   słupkami i chromowaną ramą, lampy i nerki licują z przodem, zderzaki są
   częścią powłoki (szew + wloty), lusterka/klamki/wydech na swoich miejscach.
   Wymiary: 4,49 × 1,79 × 1,37 m, rozstaw osi 2,726 m, nos +Z. */
function gridPatch(rows,mat,flip){
  var pos=[],idx=[],uvs=[];
  rows.forEach(function(row,ri){
    row.forEach(function(p,ci){
      pos.push(p[0],p[1],p[2]);uvs.push(ci/(row.length-1),ri/(rows.length-1));
    });
  });
  var cols=rows[0].length;
  for(var r=0;r<rows.length-1;r++)for(var c=0;c<cols-1;c++){
    var a=r*cols+c,b=a+1,d=a+cols,e=d+1;
    if(flip)idx.push(a,b,d,b,e,d);else idx.push(a,d,b,b,d,e);
  }
  var g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
  g.setIndex(idx);g.computeVertexNormals();
  var m=new THREE.Mesh(g,mat);m.castShadow=true;m.receiveShadow=true;return m;
}
function tubeAlong(pts,radius,mat,closed){
  var curve=new THREE.CatmullRomCurve3(pts.map(function(p){return new THREE.Vector3(p[0],p[1],p[2]);}),!!closed);
  var m=new THREE.Mesh(new THREE.TubeGeometry(curve,Math.max(12,pts.length*4),radius,8,!!closed),mat);
  m.castShadow=true;return m;
}
function buildE46Procedural(colorHex,variant){
  var car=new THREE.Group();
  var paint=new THREE.MeshPhysicalMaterial({color:colorHex,roughness:0.34,metalness:0.08,clearcoat:1,clearcoatRoughness:0.12,envMapIntensity:1.15,side:THREE.DoubleSide});
  var bodyG=new THREE.Group();car.add(bodyG);
  var lower=variant==="drift"?-0.02:(variant==="mpakiet"?-0.008:0);
  bodyG.position.y=lower;
  var AXLE=1.363,WHEEL_Y=0.328,ARCH_R=0.378;
  /* profil nadwozia: [z, półszerokość, linia górna] */
  var PROF=[[2.245,0.62,0.745],[2.20,0.75,0.758],[2.05,0.84,0.792],[1.85,0.868,0.828],
    [1.55,0.882,0.868],[1.20,0.882,0.898],[0.90,0.88,0.92],[0.40,0.878,0.93],
    [-0.20,0.88,0.938],[-0.80,0.89,0.958],[-1.36,0.895,0.975],[-1.80,0.885,0.982],
    [-2.10,0.85,0.968],[-2.245,0.72,0.905]];
  function profAt(z){
    for(var i=0;i<PROF.length-1;i++){
      var a=PROF[i],b=PROF[i+1];
      if(z<=a[0]&&z>=b[0]){
        var t=(a[0]-z)/(a[0]-b[0]);
        return{w:lerp(a[1],b[1],t),top:lerp(a[2],b[2],t)};
      }
    }
    var e=z>0?PROF[0]:PROF[PROF.length-1];return{w:e[1],top:e[2]};
  }
  function archY(z){
    var y=0;
    [AXLE,-AXLE].forEach(function(za){
      var dz=z-za;
      if(Math.abs(dz)<ARCH_R)y=Math.max(y,WHEEL_Y+Math.sqrt(ARCH_R*ARCH_R-dz*dz));
    });
    return y;
  }
  function ringPoints(z,scaleX,shrinkY){
    var pr=profAt(z),w=pr.w*(scaleX||1),top=pr.top;
    var ay=archY(z);
    var endRise=z>2.02?(z-2.02)*0.85:(z<-2.02?(-z-2.02)*0.75:0);
    var lowY=Math.max(0.155+endRise,ay);
    var midY=lerp(top,0.16,0.55);
    var half=[
      [0,top-0.006],[0.36,top-0.010],[0.66,top-0.032],[0.87,top-0.072],
      [0.965,top-0.155],[1.0,midY],[0.995,Math.max(0.43,ay+0.015)],
      [0.965,Math.max(0.285+endRise*0.5,ay+0.004)],[0.905,lowY],
      [0.79,Math.max(0.135+endRise,ay-0.055)],[0.55,0.125+endRise*0.7],[0,0.12+endRise*0.7]
    ];
    var pts=[];
    half.forEach(function(p){pts.push([p[0]*w,p[1],z]);});
    for(var i=half.length-2;i>=1;i--)pts.push([-half[i][0]*w,half[i][1],z]);
    if(shrinkY){
      pts=pts.map(function(p){return[p[0],0.46+(p[1]-0.46)*shrinkY,p[2]];});
    }
    return pts;
  }
  /* sekcje: gęściej przy nadkolach, żeby łuk był gładki */
  var zList=[];
  for(var z=2.245;z>=-2.245;z-=0.055)zList.push(+z.toFixed(3));
  [AXLE,-AXLE].forEach(function(za){
    for(var dz=-0.44;dz<=0.44;dz+=0.035)zList.push(+(za+dz).toFixed(3));
  });
  zList=zList.filter(function(v,i,a){return a.indexOf(v)===i;}).sort(function(a,b){return b-a;});
  var rows=zList.map(function(z){return ringPoints(z);});
  /* zaokrąglone końce: zwężone pierścienie + zamknięcie wachlarzem */
  rows.unshift(ringPoints(2.245,0.80,0.78).map(function(p){return[p[0],p[1],2.272];}));
  rows.push(ringPoints(-2.245,0.82,0.80).map(function(p){return[p[0],p[1],-2.27];}));
  var shell=gridPatch(rows,paint,false);
  /* wygładź normalne wzdłuż nadwozia — bez prążków na błotnikach */
  (function(){
    var nrm=shell.geometry.attributes.normal,cols=rows[0].length,src=nrm.array.slice();
    for(var r=0;r<rows.length;r++)for(var c=0;c<cols;c++){
      var i=(r*cols+c)*3,x=0,y=0,z=0,wsum=0;
      for(var dr=-2;dr<=2;dr++){
        var rr=Math.max(0,Math.min(rows.length-1,r+dr)),w=dr===0?3:(Math.abs(dr)===1?2:1);
        var j=(rr*cols+c)*3;x+=src[j]*w;y+=src[j+1]*w;z+=src[j+2]*w;wsum+=w;
      }
      var len=Math.hypot(x,y,z)||1;
      nrm.array[i]=x/len;nrm.array[i+1]=y/len;nrm.array[i+2]=z/len;
    }
    nrm.needsUpdate=true;
  })();
  bodyG.add(shell);
  function capFan(row,cz,flip){
    var cx=0,cy=0;row.forEach(function(p){cx+=p[0];cy+=p[1];});cx/=row.length;cy/=row.length;
    var pos=[cx,cy,cz],idx=[],uvs=[0.5,0.5];
    row.forEach(function(p){pos.push(p[0],p[1],p[2]);uvs.push(p[0]+0.5,p[1]);});
    for(var i=0;i<row.length;i++){
      var a=1+i,b=1+(i+1)%row.length;
      if(flip)idx.push(0,b,a);else idx.push(0,a,b);
    }
    var g=new THREE.BufferGeometry();
    g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
    g.setIndex(idx);g.computeVertexNormals();
    var m=new THREE.Mesh(g,paint);m.castShadow=true;return m;
  }
  bodyG.add(capFan(rows[0],2.285,false));
  bodyG.add(capFan(rows[rows.length-1],-2.283,true));
  /* tuby nadkoli + rant łuku */
  [-1,1].forEach(function(s){
    [AXLE,-AXLE].forEach(function(za){
      var tubRows=[];
      for(var ai=0;ai<=12;ai++){
        var ang=ai/12*Math.PI;
        var yy=WHEEL_Y+Math.sin(ang)*ARCH_R,zz=za+Math.cos(ang)*ARCH_R;
        tubRows.push([[s*0.885,yy,zz],[s*0.60,yy,zz]]);
      }
      var tub=gridPatch(tubRows,new THREE.MeshStandardMaterial({color:0x101114,roughness:0.95,side:THREE.DoubleSide}),s<0);
      tub.castShadow=false;bodyG.add(tub);
      var lipPts=[];
      for(var li=0;li<=16;li++){
        var la=li/16*Math.PI;
        lipPts.push([s*0.888,WHEEL_Y+Math.sin(la)*(ARCH_R+0.004),za+Math.cos(la)*(ARCH_R+0.004)]);
      }
      bodyG.add(tubeAlong(lipPts,0.012,paint,false));
    });
    /* próg między nadkolami */
    var skirt=rbox(0.045,0.11,1.86,0.03,variant==="seria"?paint:MATS.trim);
    skirt.position.set(s*0.838,0.20,0);bodyG.add(skirt);
  });
  /* ===== kabina: szyby w otworze, słupki, dach ===== */
  var CAB=[[0.78,0.565,0.925],[0.60,0.635,1.045],[0.36,0.67,1.19],[0.12,0.685,1.315],
    [-0.16,0.69,1.345],[-0.56,0.685,1.348],[-0.90,0.67,1.305],[-1.22,0.64,1.205],
    [-1.50,0.59,1.05],[-1.66,0.535,0.972]];
  function cabAt(z){
    for(var i=0;i<CAB.length-1;i++){
      var a=CAB[i],b=CAB[i+1];
      if(z<=a[0]&&z>=b[0]){var t=(a[0]-z)/(a[0]-b[0]);return{w:lerp(a[1],b[1],t),top:lerp(a[2],b[2],t)};}
    }
    var e=z>0?CAB[0]:CAB[CAB.length-1];return{w:e[1],top:e[2]};
  }
  function beltY(z){return profAt(z).top-0.015;}
  var cabRows=[];
  for(var cz=0.78;cz>=-1.66;cz-=0.06){
    var cp=cabAt(cz),by=beltY(cz)-0.02;
    var half2=[[0,cp.top],[0.42,cp.top-0.008],[0.72,cp.top-0.038],[0.90,cp.top-0.11],
      [0.985,lerp(cp.top,by,0.62)],[1.0,by]];
    var row=[];
    half2.forEach(function(p){row.push([p[0]*cp.w,p[1],cz]);});
    for(var hi=half2.length-2;hi>=1;hi--)row.push([-half2[hi][0]*cp.w,half2[hi][1],cz]);
    cabRows.push(row);
  }
  var cabinGlass=gridPatch(cabRows,MATS.glass,false);
  cabinGlass.castShadow=false;bodyG.add(cabinGlass);
  /* panel dachu liczony z tej samej powierzchni kabiny (+4 mm) */
  var roofRows=[];
  for(var rz=0.10;rz>=-0.96;rz-=0.08){
    var rp=cabAt(rz),rrow=[];
    for(var rx=-0.55;rx<=0.551;rx+=0.11){
      var xf=Math.abs(rx)/rp.w;
      rrow.push([rx,rp.top+0.006-0.055*xf*xf,rz]);
    }
    roofRows.push(rrow);
  }
  var roofPanel=gridPatch(roofRows,paint,false);
  bodyG.add(roofPanel);
  [-1,1].forEach(function(s){
    /* relingi dachu */
    var railPts=[];
    for(var gz=0.18;gz>=-1.02;gz-=0.14){
      var gp=cabAt(gz);
      railPts.push([s*0.575,gp.top-0.020,gz]);
    }
    bodyG.add(tubeAlong(railPts,0.014,paint,false));
    /* słupek A wzdłuż krawędzi szyby czołowej */
    var aPts=[];
    for(var az2=0.74;az2>=0.14;az2-=0.10){
      var ap=cabAt(az2);
      aPts.push([s*(ap.w*0.94+0.004),ap.top-0.085,az2]);
    }
    bodyG.add(tubeAlong(aPts,0.013,paint,false));
    /* słupek B */
    var bP=rbox(0.02,0.40,0.038,0.008,MATS.trim);
    bP.position.set(s*(cabAt(-0.42).w+0.002),1.13,-0.42);bP.rotation.z=s*0.05;bodyG.add(bP);
    /* słupek C: panel w lakierze na tylnej części szyby bocznej + Hofmeister kink */
    var cRows=[];
    for(var czz=-0.98;czz>=-1.62;czz-=0.08){
      var ccp=cabAt(czz),crow=[];
      for(var cv=0;cv<=3;cv++){
        var yy2=lerp(beltY(czz)+0.01,ccp.top-0.09,cv/3);
        var xf2=yy2>ccp.top-0.14?0.95:1.006;
        crow.push([s*(ccp.w*xf2+0.020),yy2,czz]);
      }
      cRows.push(crow);
    }
    bodyG.add(gridPatch(cRows,paint,s<0));
    var kinkPts=[];
    for(var kz=-0.94;kz>=-1.44;kz-=0.10){
      kinkPts.push([s*(cabAt(kz).w+0.008),beltY(kz)+0.05+(kz+0.94)*-0.16,kz]);
    }
    bodyG.add(tubeAlong(kinkPts,0.011,MATS.chrome,false));
    /* chromowana rama szyby bocznej + listwa progowa szyby */
    var sillPts=[];
    for(var sz=0.66;sz>=-1.06;sz-=0.16)sillPts.push([s*(cabAt(sz).w+0.005),beltY(sz)+0.012,sz]);
    bodyG.add(tubeAlong(sillPts,0.012,MATS.chrome,false));
    var topPts=[];
    for(var tz=0.60;tz>=-1.00;tz-=0.16){
      var tp=cabAt(tz);
      topPts.push([s*(tp.w*0.925+0.004),tp.top-0.105,tz]);
    }
    bodyG.add(tubeAlong(topPts,0.010,MATS.chrome,false));
  });
  /* sunstrip + wycieraczki */
  var stripRows=[];
  [0.14,0.26].forEach(function(zz){
    var sp2=cabAt(zz),srow=[];
    for(var sx2=-0.52;sx2<=0.521;sx2+=0.13){
      var xf3=Math.abs(sx2)/sp2.w;
      srow.push([sx2,sp2.top+0.003-0.05*xf3*xf3,zz]);
    }
    stripRows.push(srow);
  });
  bodyG.add(gridPatch(stripRows,MATS.trim,false));
  [-0.30,0.28].forEach(function(x){
    var wiper=rbox(0.018,0.010,0.46,0.004,MATS.black);
    wiper.position.set(x,0.965,0.80);wiper.rotation.x=0.62;wiper.rotation.y=x<0?0.30:-0.26;
    bodyG.add(wiper);
  });
  /* antena-płetwa na dachu */
  var fin=shapeMesh([[-0.09,0],[0.10,0],[0.02,0.085],[-0.05,0.07]],0.028,paint,0.008);
  fin.rotation.y=Math.PI/2;fin.position.set(0.014,1.305,-0.98);bodyG.add(fin);
  /* wnętrze dopasowane do kabiny (nic nie wystaje przez szyby) */
  var interior=new THREE.Group();bodyG.add(interior);
  var dash=rbox(1.14,0.13,0.32,0.06,MATS.interior);dash.position.set(0,0.82,0.36);interior.add(dash);
  var console_=rbox(0.26,0.17,0.88,0.05,MATS.interior);console_.position.set(0,0.64,-0.18);interior.add(console_);
  var shifter=new THREE.Mesh(new THREE.CylinderGeometry(0.015,0.021,0.15,8),MATS.trim);
  shifter.position.set(0,0.79,0.0);shifter.rotation.x=-0.2;interior.add(shifter);
  var knob=new THREE.Mesh(new THREE.SphereGeometry(0.036,12,10),MATS.black);knob.position.set(0,0.88,-0.02);interior.add(knob);
  [-0.33,0.33].forEach(function(x){
    var seatBase=rbox(0.46,0.14,0.50,0.06,MATS.seat);seatBase.position.set(x,0.52,-0.38);interior.add(seatBase);
    var seatBack=rbox(0.46,0.62,0.14,0.06,MATS.seat);seatBack.position.set(x,0.86,-0.66);seatBack.rotation.x=-0.22;interior.add(seatBack);
    var head=rbox(0.24,0.15,0.10,0.05,MATS.seat);head.position.set(x,1.19,-0.75);interior.add(head);
  });
  var bench=rbox(1.10,0.42,0.34,0.07,MATS.seat);bench.position.set(0,0.68,-1.18);interior.add(bench);
  [-1,1].forEach(function(s){
    var card=rbox(0.04,0.42,1.55,0.02,MATS.interior);
    card.position.set(s*0.615,0.64,-0.20);interior.add(card);
  });
  var steerWheel=new THREE.Group();steerWheel.position.set(-0.33,0.94,0.20);steerWheel.rotation.x=-0.42;
  var wheelT=new THREE.Mesh(new THREE.TorusGeometry(0.165,0.024,10,28),MATS.black);steerWheel.add(wheelT);
  var wheelHub=rbox(0.14,0.11,0.05,0.03,MATS.interior);steerWheel.add(wheelHub);
  [-0.11,0.11].forEach(function(dx){var spoke=rbox(0.10,0.035,0.03,0.01,MATS.interior);spoke.position.set(dx,0,0);steerWheel.add(spoke);});
  interior.add(steerWheel);
  /* ===== detale boków: szczeliny drzwi, klamki, listwa, kierunkowskaz, wlew ===== */
  function sideX(z,y){
    var pr=profAt(z);
    var f=y>pr.top-0.18?0.96:(y>0.45?1.0:0.97);
    return pr.w*f;
  }
  [-1,1].forEach(function(s){
    [0.44,-0.88].forEach(function(z){
      var pts=[];
      for(var y=0.30;y<=0.86;y+=0.09)pts.push([s*(sideX(z,y)+0.003),y,z]);
      bodyG.add(tubeAlong(pts,0.0045,MATS.trim,false));
    });
    var sillLine=[];
    for(var z2=0.44;z2>=-0.88;z2-=0.18)sillLine.push([s*(sideX(z2,0.30)+0.003),0.30,z2]);
    bodyG.add(tubeAlong(sillLine,0.0045,MATS.trim,false));
    var handle=rbox(0.026,0.034,0.19,0.015,paint);
    handle.position.set(s*(sideX(-0.68,0.84)+0.006),0.84,-0.68);bodyG.add(handle);
    [[1.72,1.86],[0.92,-0.92],[-1.86,-1.78]].forEach(function(range){
      var mouldPts=[];
      var zFrom=Math.max(range[0],range[1]),zTo=Math.min(range[0],range[1]);
      if(range[0]===1.72){zFrom=1.86;zTo=1.72;}
      if(range[0]===-1.86){zFrom=-1.78;zTo=-1.86;}
      for(var mz=zFrom;mz>=zTo;mz-=0.11){
        mouldPts.push([s*(sideX(mz,0.575)+0.004),0.575,mz]);
      }
      if(mouldPts.length>1)bodyG.add(tubeAlong(mouldPts,0.015,variant==="seria"?paint:MATS.trim,false));
    });
    var ind=rbox(0.02,0.04,0.13,0.008,MATS.amber);
    ind.position.set(s*(sideX(0.98,0.72)+0.004),0.72,0.98);bodyG.add(ind);
    /* lusterko: baza na drzwiach przy słupku A, ramię, obudowa, wkład */
    var base=rbox(0.045,0.09,0.14,0.02,MATS.trim);
    base.position.set(s*0.862,0.98,0.46);bodyG.add(base);
    var stalk=rbox(0.16,0.03,0.04,0.012,paint);
    stalk.position.set(s*0.92,1.01,0.44);bodyG.add(stalk);
    var mir=rbox(0.06,0.11,0.20,0.04,paint);
    mir.position.set(s*0.972,1.03,0.43);bodyG.add(mir);
    var mirGlass=rbox(0.048,0.09,0.012,0.006,MATS.chrome);
    mirGlass.position.set(s*0.972,1.03,0.328);bodyG.add(mirGlass);
  });
  var flap=new THREE.Mesh(new THREE.CircleGeometry(0.075,20),paint);
  flap.position.set(sideX(-1.72,0.82)+0.004,0.82,-1.72);flap.rotation.y=Math.PI/2;bodyG.add(flap);
  var flapRing=new THREE.Mesh(new THREE.TorusGeometry(0.075,0.005,6,24),MATS.trim);
  flapRing.position.copy(flap.position);flapRing.rotation.y=Math.PI/2;bodyG.add(flapRing);
  /* przetłoczenia maski */
  [-1,1].forEach(function(s){
    var pts=[];
    for(var z3=2.02;z3>=0.95;z3-=0.18){
      var pr2=profAt(z3);
      pts.push([s*0.30,pr2.top-0.014,z3]);
    }
    bodyG.add(tubeAlong(pts,0.007,paint,false));
  });
  /* ===== przód: szew zderzaka, wloty, nerki, reflektory ===== */
  var seamPts=[];
  for(var sx3=-0.78;sx3<=0.781;sx3+=0.13){
    seamPts.push([sx3,0.545,2.262-0.14*Math.pow(Math.abs(sx3)/0.82,3)]);
  }
  bodyG.add(tubeAlong(seamPts,0.005,MATS.trim,false));
  var intakeFrame=shapeMesh([[-0.50,0.082],[0.50,0.082],[0.44,-0.082],[-0.44,-0.082]],0.03,paint,0.012);
  intakeFrame.position.set(0,0.325,2.238);bodyG.add(intakeFrame);
  var intake=shapeMesh([[-0.46,0.068],[0.46,0.068],[0.41,-0.068],[-0.41,-0.068]],0.035,MATS.black,0.010);
  intake.position.set(0,0.325,2.242);bodyG.add(intake);
  for(var fi=0;fi<9;fi++){
    var fin2=rbox(0.026,0.12,0.02,0.008,MATS.trim);
    fin2.position.set(-0.40+fi*0.10,0.325,2.282);bodyG.add(fin2);
  }
  var lip=rbox(1.14,0.05,0.12,0.022,MATS.trim);lip.position.set(0,0.14,2.15);bodyG.add(lip);
  var angelEyes=[];
  [-1,1].forEach(function(s){
    var sideFrame=shapeMesh([[-0.19,0.09],[0.19,0.09],[0.16,-0.09],[-0.16,-0.09]],0.03,paint,0.012);
    sideFrame.position.set(s*0.615,0.335,2.175);sideFrame.rotation.y=s*0.30;bodyG.add(sideFrame);
    var sideIntake=shapeMesh([[-0.165,0.072],[0.165,0.072],[0.14,-0.072],[-0.14,-0.072]],0.035,MATS.black,0.010);
    sideIntake.position.set(s*0.615,0.335,2.182);sideIntake.rotation.y=s*0.30;bodyG.add(sideIntake);
    var fogRing=new THREE.Mesh(new THREE.TorusGeometry(0.056,0.009,8,20),MATS.trim);
    fogRing.position.set(s*0.615,0.335,2.222);fogRing.rotation.y=s*0.30;bodyG.add(fogRing);
    var fog=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,0.04,16),
      new THREE.MeshStandardMaterial({color:0xdfeaf2,roughness:0.15,emissive:0x8899aa,emissiveIntensity:0.25}));
    fog.rotation.x=Math.PI/2;fog.rotation.y=s*0.30;fog.position.set(s*0.615,0.335,2.212);bodyG.add(fog);
    /* nerka licująca z nosem */
    var kidney=new THREE.Group();kidney.position.set(s*0.105,0.645,2.262);kidney.rotation.x=-0.10;bodyG.add(kidney);
    var kPts=[[-0.068,0.098],[0.068,0.098],[0.086,0.048],[0.079,-0.040],[0.050,-0.098],[-0.050,-0.098],[-0.079,-0.040],[-0.086,0.048]];
    kidney.add(shapeMesh(kPts,0.022,MATS.chrome,0.009));
    var kBack=shapeMesh(kPts.map(function(p){return[p[0]*0.79,p[1]*0.83];}),0.016,MATS.black,0.005);
    kBack.position.z=0.012;kidney.add(kBack);
    for(var ki=-3;ki<=3;ki++){
      var slat=rbox(0.012,0.165,0.014,0.004,MATS.black);
      slat.position.set(ki*0.019,0,0.032);kidney.add(slat);
    }
    /* reflektor w obrysie karoserii: obudowa, projektory, angel eyes, klosz */
    var hl=new THREE.Group();hl.position.set(s*0.535,0.655,2.175);hl.rotation.y=s*0.24;hl.rotation.x=-0.05;bodyG.add(hl);
    var hPts=[[-0.27,-0.060],[0.16,-0.076],[0.285,-0.026],[0.27,0.050],[0.10,0.080],[-0.20,0.076],[-0.285,0.024]]
      .map(function(p){return[p[0]*s,p[1]];});
    if(s<0)hPts.reverse();
    var housing=shapeMesh(hPts,0.07,MATS.black,0.016);housing.position.z=-0.045;hl.add(housing);
    [[-0.14,0.062],[0.07,0.054]].forEach(function(cfg){
      var dx=cfg[0]*s,r=cfg[1];
      var proj=new THREE.Mesh(new THREE.CylinderGeometry(r+0.013,r+0.013,0.055,18),MATS.chrome);
      proj.rotation.x=Math.PI/2;proj.position.set(dx,0.002,0.028);hl.add(proj);
      var lens=new THREE.Mesh(new THREE.SphereGeometry(r,16,12),
        new THREE.MeshPhysicalMaterial({color:0xbdd8ee,roughness:0.05,metalness:0.2,clearcoat:1,emissive:0x99bbdd,emissiveIntensity:0.15,envMapIntensity:2}));
      lens.scale.z=0.5;lens.position.set(dx,0.002,0.058);hl.add(lens);
      var angel=new THREE.Mesh(new THREE.TorusGeometry(r+0.016,0.006,8,28),
        new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xcfe6ff,emissiveIntensity:0.5}));
      angel.position.set(dx,0.002,0.052);angel.name="angelEye";hl.add(angel);angelEyes.push(angel);
    });
    var indicator=rbox(0.07,0.09,0.035,0.02,MATS.amber);
    indicator.position.set(s*0.235,0.004,0.035);hl.add(indicator);
    var cover=shapeMesh(hPts,0.012,MATS.clearLens,0.007);
    cover.position.z=0.052;cover.castShadow=false;hl.add(cover);
  });
  var roundel=new THREE.Mesh(new THREE.CylinderGeometry(0.040,0.040,0.014,20),
    new THREE.MeshStandardMaterial({color:0x2456a8,roughness:0.25,metalness:0.5}));
  roundel.rotation.x=Math.PI/2-0.35;roundel.position.set(0,0.768,2.215);bodyG.add(roundel);
  /* ===== tył: szew, dyfuzor, lampy, wydech, tablice ===== */
  var seamR=[];
  for(var sx4=-0.76;sx4<=0.761;sx4+=0.13)seamR.push([sx4,0.60,-2.258+0.13*Math.pow(Math.abs(sx4)/0.82,3)]);
  bodyG.add(tubeAlong(seamR,0.005,MATS.trim,false));
  var diffuser=shapeMesh([[-0.55,0.085],[0.55,0.085],[0.48,-0.085],[-0.48,-0.085]],0.03,MATS.black,0.012);
  diffuser.position.set(0,0.235,-2.238);diffuser.rotation.y=Math.PI;bodyG.add(diffuser);
  for(var di=0;di<5;di++){
    var dfin=rbox(0.026,0.115,0.10,0.01,MATS.trim);
    dfin.position.set(-0.34+di*0.17,0.235,-2.262);bodyG.add(dfin);
  }
  var tailLights=[];
  [-1,1].forEach(function(s){
    var tl=new THREE.Group();tl.position.set(s*0.50,0.80,-2.205);tl.rotation.y=-s*0.16;bodyG.add(tl);
    var tPts=[[-0.27,-0.068],[0.20,-0.080],[0.29,-0.018],[0.26,0.060],[-0.05,0.080],[-0.27,0.044]]
      .map(function(p){return[p[0]*s,p[1]];});
    if(s<0)tPts.reverse();
    var housing2=shapeMesh(tPts,0.055,MATS.black,0.014);housing2.position.z=-0.055;tl.add(housing2);
    for(var ri=0;ri<4;ri++){
      var led=rbox(0.46,0.023,0.02,0.008,MATS.redLens.clone());
      led.position.set(s*-0.01,0.046-ri*0.031,-0.062);tl.add(led);tailLights.push(led.material);
    }
    var rev=rbox(0.12,0.055,0.02,0.01,new THREE.MeshStandardMaterial({color:0xe8f0f4,roughness:0.2,emissive:0x666666,emissiveIntensity:0.2}));
    rev.position.set(s*-0.17,-0.034,-0.062);tl.add(rev);
    var amb=rbox(0.10,0.055,0.02,0.01,MATS.amber);
    amb.position.set(s*0.19,0.034,-0.062);tl.add(amb);
    var cover2=shapeMesh(tPts,0.010,MATS.clearLens,0.006);
    cover2.position.z=-0.072;cover2.rotation.y=Math.PI;cover2.castShadow=false;tl.add(cover2);
  });
  var plateMat=new THREE.MeshStandardMaterial({map:plateTex("DJA 46E46"),roughness:0.5});
  var plateFrameF=rbox(0.55,0.145,0.02,0.01,MATS.trim);plateFrameF.position.set(0,0.462,2.272);bodyG.add(plateFrameF);
  var plateF=new THREE.Mesh(new THREE.BoxGeometry(0.52,0.115,0.012),plateMat);
  plateF.position.set(0,0.462,2.284);bodyG.add(plateF);
  var plateFrameR=rbox(0.55,0.145,0.02,0.01,MATS.trim);plateFrameR.position.set(0,0.685,-2.262);bodyG.add(plateFrameR);
  var plateR=new THREE.Mesh(new THREE.BoxGeometry(0.52,0.115,0.012),plateMat);
  plateR.position.set(0,0.685,-2.274);plateR.rotation.y=Math.PI;bodyG.add(plateR);
  var roundelR=roundel.clone();roundelR.position.set(0,0.905,-2.225);roundelR.rotation.x=Math.PI/2+0.3;bodyG.add(roundelR);
  /* wydech: podwójna końcówka w wycięciu dyfuzora */
  [-0.095,0.095].forEach(function(dx){
    var ring2=new THREE.Mesh(new THREE.TorusGeometry(0.045,0.010,8,20),MATS.trim);
    ring2.position.set(-0.50+dx,0.245,-2.272);bodyG.add(ring2);
    var tip=new THREE.Mesh(new THREE.CylinderGeometry(0.037,0.041,0.16,16),MATS.chrome);
    tip.rotation.x=Math.PI/2;tip.position.set(-0.50+dx,0.245,-2.285);tip.castShadow=true;bodyG.add(tip);
    var hole=new THREE.Mesh(new THREE.CircleGeometry(0.029,16),MATS.black);
    hole.position.set(-0.50+dx,0.245,-2.367);hole.rotation.y=Math.PI;bodyG.add(hole);
  });
  if(variant==="drift"){
    [-0.52,0.52].forEach(function(x){
      var pad=rbox(0.15,0.022,0.26,0.01,MATS.trim);pad.position.set(x,0.972,-2.00);pad.rotation.x=0.06;bodyG.add(pad);
      var stand=rbox(0.04,0.16,0.13,0.014,MATS.trim);stand.position.set(x,1.05,-2.02);stand.rotation.x=0.18;bodyG.add(stand);
    });
    var wing=rbox(1.34,0.032,0.24,0.015,MATS.trim);wing.position.set(0,1.145,-2.07);wing.rotation.x=0.13;bodyG.add(wing);
    [-0.67,0.67].forEach(function(x){
      var end=rbox(0.022,0.10,0.26,0.012,MATS.trim);end.position.set(x,1.145,-2.07);end.rotation.x=0.13;bodyG.add(end);
    });
  }else{
    var lipSpoiler=rbox(1.16,0.038,0.14,0.017,paint);
    lipSpoiler.position.set(0,0.972,-2.13);lipSpoiler.rotation.x=0.08;bodyG.add(lipSpoiler);
  }
  /* koła w nadkolach: zewnętrzna ścianka opony licuje z błotnikiem */
  var wheels={};
  var wheelStyle=variant==="mpakiet"?"mesh":"silver";
  [["fl",-0.765,AXLE,true,0.235],["fr",0.765,AXLE,true,0.235],
   ["rl",-0.755,-AXLE,false,0.255],["rr",0.755,-AXLE,false,0.255]].forEach(function(cfg){
    var pivot=new THREE.Group();pivot.position.set(cfg[1],WHEEL_Y+lower,cfg[2]);car.add(pivot);
    var camberG=new THREE.Group();pivot.add(camberG);
    if(variant==="drift")camberG.rotation.z=(cfg[1]<0?1:-1)*0.03;
    var w=makeWheel(0.328,cfg[4],wheelStyle,cfg[1]<0?-1:1);
    camberG.add(w);
    wheels[cfg[0]]={pivot:pivot,spin:w,front:cfg[3]};
  });
  var beam=new THREE.SpotLight(0xd8ecff,0,55,0.46,0.55,1.1);
  beam.position.set(0,0.68,2.15);car.add(beam);
  beam.target.position.set(0,0.1,26);car.add(beam.target);
  var glowMat=new THREE.SpriteMaterial({map:softTex,color:0xcfe6ff,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.53,0.53].forEach(function(x){var sp=new THREE.Sprite(glowMat);sp.scale.set(0.8,0.42,1);sp.position.set(x,0.64,2.30);car.add(sp);});
  var tailGlowMat=new THREE.SpriteMaterial({map:softTex,color:0xff2222,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.50,0.50].forEach(function(x){var sp2=new THREE.Sprite(tailGlowMat);sp2.scale.set(0.75,0.30,1);sp2.position.set(x,0.80,-2.32);car.add(sp2);});
  car.userData={paint:paint,wheels:wheels,bodyG:bodyG,beam:beam,glowMat:glowMat,
    tailGlowMat:tailGlowMat,tailLights:tailLights,steerWheel:steerWheel,angelEyes:angelEyes,
    cabinGlass:cabinGlass,roofPanel:roofPanel,bodyBaseY:lower};
  return car;
}

/* ===== BMW M3 E46 COUPÉ 1:1 — zewnętrzna siatka GLB =====
   Model: „2005 BMW M3 E46 Coupe" autorstwa OUTPISTON (Sketchfab),
   licencja CC BY-NC-SA 4.0. Wymiary prawdziwego M3: 4,47 × 1,78 × 1,38 m,
   rozstaw osi 2,73 m. Koła podzielone na 4 pivoty (wheel_fl/fr/rl/rr),
   kierownica osobno (steering_wheel), siatka uproszczona pod telefon.
   Podmiana na własny plik: wgraj GLB przyciskiem w menu albo podmień
   assets/e46-m3-coupe.glb — nos +Z, metry, koła jako węzły wheel_fl/fr/rl/rr
   z osią obrotu w środku koła, lakier jako materiał o nazwie „body". */
var E46_TEMPLATE=null,E46_GROUND_Y=0.234;
function validateE46Template(scene){
  var names={};
  scene.traverse(function(o){if(o.name)names[o.name]=1;});
  var missing=["wheel_fl","wheel_fr","wheel_rl","wheel_rr"].filter(function(n){return !names[n];});
  if(missing.length)return"brakuje węzłów kół: "+missing.join(", ");
  var box=new THREE.Box3().setFromObject(scene),size=new THREE.Vector3();
  box.getSize(size);
  if(size.z<3.4||size.z>5.6||size.x<1.3||size.x>2.4||size.y<0.9||size.y>1.9)
    return"złe wymiary ("+size.x.toFixed(2)+"×"+size.y.toFixed(2)+"×"+size.z.toFixed(2)+
      " m) — model ma być w metrach, nos +Z";
  return null;
}
function prepareE46Template(scene){
  var problem=validateE46Template(scene);
  if(problem)return problem;
  E46_TEMPLATE=scene;
  var box=new THREE.Box3().setFromObject(scene);
  E46_GROUND_Y=-box.min.y;
  scene.traverse(function(o){
    if(o.isMesh){
      o.castShadow=true;o.receiveShadow=false;
      var mats=Array.isArray(o.material)?o.material:[o.material];
      mats.forEach(function(m){
        if(!m||m.userData.e46prep)return;m.userData.e46prep=true;
        if(m.name==="window"||m.name==="glass"){
          m.transmission=0;m.transparent=true;m.opacity=0.52;m.roughness=0.08;
          m.metalness=0.1;m.color=new THREE.Color(0x101c26);m.depthWrite=false;
          m.envMapIntensity=1.2;
        }else if(m.name==="detail_glass_clear"||m.name==="detail_glass_red"){
          m.transmission=0;m.transparent=true;m.opacity=0.92;m.depthWrite=false;
        }else if(m.name==="body"){
          m.roughness=0.32;m.metalness=0.10;m.envMapIntensity=1.15;
        }
      });
    }
  });
  if(typeof carMesh!=="undefined"&&carMesh&&typeof rebuildCar==="function")rebuildCar();
  return null;
}
(function loadE46Model(){
  if(!THREE.GLTFLoader)return;
  new THREE.GLTFLoader().load("assets/e46-m3-coupe.glb",function(gltf){
    prepareE46Template(gltf.scene);
  },undefined,function(err){console.warn("E46 GLB nie wczytany, zostaje model proceduralny",err);});
})();
function loadUserE46Model(file){
  if(!file||!THREE.GLTFLoader)return;
  file.arrayBuffer().then(function(buf){
    new THREE.GLTFLoader().parse(buf,"",function(gltf){
      var problem=prepareE46Template(gltf.scene);
      if(problem){
        toast("Model odrzucony: "+problem+". Zostaje poprzednie auto.");
        return;
      }
      toast("Wczytano własny model E46: "+file.name);
    },function(){toast("Nie udało się wczytać modelu GLB — zostaje poprzednie auto");});
  }).catch(function(){toast("Nie udało się odczytać pliku modelu");});
}
function buildE46(colorHex,variant){
  if(!E46_TEMPLATE)return buildE46Procedural(colorHex,variant);
  var car=new THREE.Group();
  var lower=variant==="drift"?-0.025:(variant==="mpakiet"?-0.008:0.012);
  var bodyG=new THREE.Group();bodyG.position.y=lower;car.add(bodyG);
  var model=E46_TEMPLATE.clone(true);
  model.position.y=E46_GROUND_Y;
  bodyG.add(model);
  var paint=null,tailLights=[],angelEyes=[],cabinGlass=[],steerWheel=null;
  var wheelNodes={};
  model.traverse(function(o){
    if(o.name&&o.name.indexOf("wheel_")===0&&o.name.length===8)wheelNodes[o.name.slice(6)]=o;
    if(o.name==="steering_wheel")steerWheel=o;
    if(o.name==="lip_spoiler")o.visible=(variant!=="drift");
    if(o.isMesh){
      var mats=Array.isArray(o.material)?o.material:[o.material];
      var cloned=mats.map(function(m){
        if(m.name==="body"){
          if(!paint){paint=m.clone();paint.color=new THREE.Color(colorHex);}
          return paint;
        }
        if(m.name==="detail_glass_red"){
          var tm=m.clone();tm.emissive=new THREE.Color(0xff1a1a);tm.emissiveIntensity=0.55;
          tailLights.push(tm);return tm;
        }
        if(m.name==="head_light"){
          var hm=m.clone();hm.emissive=new THREE.Color(0xcfe6ff);hm.emissiveIntensity=0.35;
          angelEyes.push({material:hm});return hm;
        }
        if(variant==="drift"&&(m.name==="material"||m.name==="outer_rim"||m.name==="inner_rim")){
          var dm=m.clone();dm.color=new THREE.Color(0x2a2d33);return dm;
        }
        return m;
      });
      o.material=Array.isArray(o.material)?cloned:cloned[0];
      if(mats.some(function(m){return m.name==="window"||m.name==="black_glass";}))cabinGlass.push(o);
    }
  });
  if(!paint)paint=new THREE.MeshStandardMaterial({color:colorHex});
  /* koła: pivot (skręt) -> camber -> spin (obrót), poza bodyG */
  var wheels={};
  [["fl",true],["fr",true],["rl",false],["rr",false]].forEach(function(cfg){
    var node=wheelNodes[cfg[0]];
    var pivot=new THREE.Group();
    if(node){
      pivot.position.set(node.position.x,node.position.y+E46_GROUND_Y,node.position.z);
      var camberG=new THREE.Group();
      if(variant==="drift")camberG.rotation.z=(node.position.x>0?-1:1)*0.035;
      var spin=new THREE.Group();
      var parts=node.children.slice();
      parts.forEach(function(p){spin.add(p);});
      camberG.add(spin);pivot.add(camberG);car.add(pivot);
      wheels[cfg[0]]={pivot:pivot,spin:spin,front:cfg[1]};
    }
  });
  if(Object.keys(wheels).length<4)return buildE46Procedural(colorHex,variant);
  /* kierownica: obrót wokół osi kolumny */
  if(steerWheel){
    var wrap=new THREE.Group();
    wrap.position.copy(steerWheel.position);wrap.rotation.x=-0.52;
    steerWheel.parent.add(wrap);wrap.add(steerWheel);
    steerWheel.position.set(0,0,0);steerWheel=wrap;
  }
  /* tablice DJA 46E46 na prawdziwych miejscach M3 */
  var plateMat=new THREE.MeshStandardMaterial({map:plateTex("DJA 46E46"),roughness:0.5});
  var plateF=new THREE.Mesh(new THREE.BoxGeometry(0.52,0.115,0.012),plateMat);
  plateF.position.set(0,0.44,2.232);plateF.rotation.x=0.10;bodyG.add(plateF);
  var plateR=new THREE.Mesh(new THREE.BoxGeometry(0.52,0.115,0.012),plateMat);
  plateR.position.set(0,0.82,-2.205);plateR.rotation.y=Math.PI;plateR.rotation.x=0.06;bodyG.add(plateR);
  if(variant==="drift"){
    [-0.52,0.52].forEach(function(x){
      var pad=rbox(0.15,0.022,0.26,0.01,MATS.trim);pad.position.set(x,1.005,-2.00);pad.rotation.x=0.06;bodyG.add(pad);
      var stand=rbox(0.04,0.17,0.13,0.014,MATS.trim);stand.position.set(x,1.09,-2.02);stand.rotation.x=0.18;bodyG.add(stand);
    });
    var wing=rbox(1.34,0.032,0.24,0.015,MATS.trim);wing.position.set(0,1.19,-2.07);wing.rotation.x=0.13;bodyG.add(wing);
    [-0.67,0.67].forEach(function(x){
      var end=rbox(0.022,0.10,0.26,0.012,MATS.trim);end.position.set(x,1.19,-2.07);end.rotation.x=0.13;bodyG.add(end);
    });
  }
  var beam=new THREE.SpotLight(0xd8ecff,0,55,0.46,0.55,1.1);
  beam.position.set(0,0.64,2.05);car.add(beam);
  beam.target.position.set(0,0.1,26);car.add(beam.target);
  var glowMat=new THREE.SpriteMaterial({map:softTex,color:0xcfe6ff,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.47,0.47].forEach(function(x){var sp=new THREE.Sprite(glowMat);sp.scale.set(0.8,0.42,1);sp.position.set(x,0.64,2.24);car.add(sp);});
  var tailGlowMat=new THREE.SpriteMaterial({map:softTex,color:0xff2222,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.60,0.60].forEach(function(x){var sp2=new THREE.Sprite(tailGlowMat);sp2.scale.set(0.7,0.28,1);sp2.position.set(x,0.77,-2.28);car.add(sp2);});
  car.userData={paint:paint,wheels:wheels,bodyG:bodyG,beam:beam,glowMat:glowMat,
    tailGlowMat:tailGlowMat,tailLights:tailLights,steerWheel:steerWheel,angelEyes:angelEyes,
    cabinGlass:cabinGlass,roofPanel:null,bodyBaseY:lower,realInterior:true,povEyeX:0.36};
  return car;
}

/* ===== auta gracza i ruchu: wspólny detaliczny builder =====
   Sylwetka wg modelu (coupé/sedan/hatch/kombi/SUV/van), profilowane
   nadwozie loft2, kabina ze słupkami i dachem, lampy z DRL, grille
   wg marki (nerki BMW, listwa VW/Škody/Opla/Toyoty), lusterka, klamki,
   listwy, nadkola, wydech, tablice, antena. Koła na pivotach. */
var PLAYER_MODELS={
  e46:{label:"BMW E46 M3 coupé"},
  e36:{label:"BMW E36 coupé",l:4.43,w:0.85,h:1.36,type:"coupe",brand:"bmw",wb:2.70,wr:0.315},
  e90:{label:"BMW E90 sedan",l:4.53,w:0.90,h:1.42,type:"sedan",brand:"bmw",wb:2.76,wr:0.33},
  golf:{label:"VW Golf VII",l:4.26,w:0.89,h:1.45,type:"hatch",brand:"vw",wb:2.64,wr:0.325},
  octavia:{label:"Škoda Octavia",l:4.66,w:0.90,h:1.47,type:"sedan",brand:"skoda",wb:2.69,wr:0.33},
  passat:{label:"VW Passat B8",l:4.77,w:0.91,h:1.46,type:"sedan",brand:"vw",wb:2.79,wr:0.335},
  astra:{label:"Opel Astra",l:4.37,w:0.89,h:1.49,type:"hatch",brand:"opel",wb:2.66,wr:0.325},
  corolla:{label:"Toyota Corolla",l:4.63,w:0.89,h:1.44,type:"sedan",brand:"toyota",wb:2.70,wr:0.33},
  suv:{label:"SUV",l:4.60,w:0.96,h:1.68,type:"suv",brand:"generic",wb:2.72,wr:0.36},
  van:{label:"Van",l:4.90,w:0.98,h:1.95,type:"van",brand:"generic",wb:2.95,wr:0.35},
  taxi:{label:"Taxi",l:4.55,w:0.91,h:1.48,type:"sedan",brand:"generic",wb:2.70,wr:0.33},
  police:{label:"Radiowóz",l:4.55,w:0.92,h:1.48,type:"sedan",brand:"generic",wb:2.70,wr:0.33},
  delivery:{label:"Dostawczak",l:5.40,w:1.00,h:2.50,type:"van",brand:"generic",wb:3.30,wr:0.36},
  truck:{label:"Ciężarówka",l:5.60,w:1.03,h:2.30,type:"van",brand:"generic",wb:3.40,wr:0.42},
  ambulance:{label:"Karetka",l:5.60,w:1.03,h:2.55,type:"van",brand:"generic",wb:3.40,wr:0.38},
  deere:{label:"Traktor",l:3.90,w:1.00,h:2.55,type:"van",brand:"generic",wb:2.40,wr:0.55}
};
var carModel="e46";
/* ---------- prawdziwe modele 3D aut (darmowe paczki CC0) ----------
   Quaternius Cars Pack: sedan/hatchback/sports/suv/taxi/police
   (nazwane materiały lakieru, szyb i lamp).
   Kenney Car Kit 3.1: van/delivery/truck/ambulance/tractor
   (paleta colormap). Modele ładują się w tle; do czasu wczytania
   gra używa dotychczasowych nadwozi proceduralnych, a po wczytaniu
   auto gracza i nowe auta ruchu dostają prawdziwe siatki. */
var CAR_PACK={
  sedan:{file:"sedan.glb",paint:["Blue"]},
  hatchback:{file:"hatchback.glb",paint:["LightBlue"]},
  sports:{file:"sports.glb",paint:["White"]},
  sports2:{file:"sports2.glb",paint:["Orange","DarkOrange"]},
  suv:{file:"suv.glb",paint:["White"]},
  taxi:{file:"taxi.glb",paint:["Yellow"],fixed:true},
  police:{file:"police.glb",paint:[],fixed:true},
  van:{file:"van.glb",paint:[],kenney:true},
  delivery:{file:"delivery.glb",paint:[],kenney:true},
  truck:{file:"truck.glb",paint:[],kenney:true},
  ambulance:{file:"ambulance.glb",paint:[],kenney:true,fixed:true},
  tractor:{file:"tractor.glb",paint:[],kenney:true}
};
var PLAYER_PACK={e36:"sports",e90:"sedan",golf:"hatchback",octavia:"sedan",
  passat:"sedan",astra:"hatchback",corolla:"sedan",suv:"suv",van:"van",
  taxi:"taxi",police:"police",delivery:"delivery",truck:"truck",
  ambulance:"ambulance",deere:"tractor"};
var carTemplates={};
function prepareCarTemplate(key,root){
  root.updateMatrixWorld(true);
  var box=new THREE.Box3().setFromObject(root);
  var size=box.getSize(new THREE.Vector3());
  var center=box.getCenter(new THREE.Vector3());
  var wheelMeshes=[];
  root.traverse(function(o){
    if(o.isMesh&&/wheel/i.test(o.name))wheelMeshes.push(o);
  });
  wheelMeshes.forEach(function(mesh){
    mesh.geometry=mesh.geometry.clone();
    mesh.geometry.computeBoundingBox();
    var c=mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
    mesh.updateMatrix();
    var axle=c.clone().applyMatrix4(mesh.matrix);
    mesh.geometry.translate(-c.x,-c.y,-c.z);
    var pivot=new THREE.Group();
    pivot.name="wheelPivot_"+mesh.name;
    pivot.userData.front=/front/i.test(mesh.name);
    pivot.userData.side=axle.x<0?-1:1;
    pivot.userData.combined=/backwheels/i.test(mesh.name);
    var spin=new THREE.Group();
    spin.name="wheelSpin_"+mesh.name;
    var parent=mesh.parent||root;
    parent.add(pivot);
    pivot.position.copy(axle);
    pivot.add(spin);spin.add(mesh);
    mesh.position.set(0,0,0);mesh.rotation.set(0,0,0);mesh.scale.set(1,1,1);
  });
  return{root:root,size:size,center:center,minY:box.min.y};
}
function loadCarPack(){
  if(!THREE.GLTFLoader)return;
  var loader=new THREE.GLTFLoader();
  Object.keys(CAR_PACK).forEach(function(key){
    loader.load("assets/models/cars/"+CAR_PACK[key].file,function(gltf){
      try{
        carTemplates[key]=prepareCarTemplate(key,gltf.scene);
        window.__carPackLoaded=Object.keys(carTemplates).length;
        if(typeof carMesh!=="undefined"&&carMesh&&
           PLAYER_PACK[carModel]===key&&typeof rebuildCar==="function")
          rebuildCar();
      }catch(e){/* uszkodzony model = zostaje proceduralny */}
    },undefined,function(){/* brak pliku = fallback proceduralny */});
  });
}
/* Klon modelu z paczki przeskalowany do specyfikacji (l, w=połowa
   szerokości, h). Lakier podmieniany na kolor gracza/ruchu (poza
   pojazdami służbowymi), szyby i lampy dostają materiały gry. */
function buildPackCar(key,colorHex,spec){
  var tpl=carTemplates[key];if(!tpl)return null;
  var def=CAR_PACK[key];
  var root=tpl.root.clone(true);
  var paintMat=new THREE.MeshPhysicalMaterial({
    color:def.fixed?0xffffff:colorHex,roughness:0.30,metalness:0.08,
    clearcoat:1,clearcoatRoughness:0.12,envMapIntensity:1.2});
  var glassMat=new THREE.MeshPhysicalMaterial({color:0x101c26,roughness:0.06,
    metalness:0.10,clearcoat:1,envMapIntensity:1.6,transparent:true,opacity:0.94});
  var headMat=new THREE.MeshStandardMaterial({color:0xdfeaf2,
    emissive:0xcfe6ff,emissiveIntensity:0.35,roughness:0.18,envMapIntensity:1.3});
  var tailMat=new THREE.MeshStandardMaterial({color:0x8f1016,
    emissive:0xff1a1a,emissiveIntensity:0.55,roughness:0.22,envMapIntensity:1.2});
  var usedPaint=false;
  root.traverse(function(o){
    if(!o.isMesh)return;
    o.castShadow=true;o.receiveShadow=false;
    var mats=Array.isArray(o.material)?o.material:[o.material];
    var out=mats.map(function(m){
      if(!m)return m;
      var name=m.name||"";
      if(def.paint.indexOf(name)>=0&&!def.fixed){usedPaint=true;return paintMat;}
      if(name==="Windows")return glassMat;
      if(name==="Headlights")return headMat;
      if(name==="TailLights")return tailMat;
      var c=m.clone();
      if(def.kenney){c.roughness=0.55;c.metalness=0.05;c.envMapIntensity=0.9;}
      else{
        if(c.roughness!==undefined)c.roughness=Math.min(c.roughness,0.72);
        if(c.metalness!==undefined)c.metalness=0.06;
        c.envMapIntensity=0.85;
        if(def.fixed&&def.paint.indexOf(name)>=0){
          c.roughness=0.30;c.metalness=0.08;c.envMapIntensity=1.2;
        }
      }
      return c;
    });
    o.material=Array.isArray(o.material)?out:out[0];
  });
  var sz=spec.l/tpl.size.z;
  var sx=(spec.w*2)/tpl.size.x;
  var sy=clamp(Math.sqrt(sz*(spec.h/tpl.size.y)),sz*0.82,sz*1.28);
  root.scale.set(sx,sy,sz);
  root.position.set(-tpl.center.x*sx,-tpl.minY*sy,-tpl.center.z*sz);
  var car=new THREE.Group();
  car.add(root);
  /* koła wyjęte spod skalowanego nadwozia: osobne pivots skrętu i
     obrotu, skala Y=Z, więc koło nie robi się elipsą przy toczeniu */
  var pivots=[];
  root.traverse(function(o){
    if(o.name&&o.name.indexOf("wheelPivot_")===0)pivots.push(o);
  });
  var wheels={},wheelList=[];
  pivots.forEach(function(pivot){
    var pos=pivot.position.clone();
    pos.set(pos.x*sx+root.position.x,pos.y*sy+root.position.y,
            pos.z*sz+root.position.z);
    car.add(pivot); /* odłącza od root */
    pivot.position.copy(pos);
    pivot.scale.set(sx,sz,sz);
    var spin=pivot.children[0];
    wheelList.push(spin);
    var k=pivot.userData.combined?"rl":
      (pivot.userData.front?(pivot.userData.side>0?"fl":"fr"):
                            (pivot.userData.side>0?"rl":"rr"));
    wheels[k]={pivot:pivot,spin:spin,front:!!pivot.userData.front};
    if(pivot.userData.combined)wheels.rr=wheels.rl;
  });
  return{group:car,bodyRoot:root,wheels:wheels,wheelList:wheelList,
    paint:usedPaint?paintMat:null,headMat:headMat,tailMat:tailMat};
}
function buildPackPlayer(modelKey,colorHex){
  var key=PLAYER_PACK[modelKey];
  var spec=PLAYER_MODELS[modelKey]||PLAYER_MODELS.e90;
  var built=key?buildPackCar(key,colorHex,spec):null;
  if(!built)return null;
  var car=new THREE.Group(),bodyG=new THREE.Group();
  bodyG.add(built.bodyRoot);car.add(bodyG);
  Object.keys(built.wheels).forEach(function(k){
    var w=built.wheels[k];
    if(w.pivot.parent!==car)car.add(w.pivot);
  });
  var hl=spec.l/2;
  var beam=new THREE.SpotLight(0xd8ecff,0,55,0.46,0.55,1.1);
  beam.position.set(0,Math.min(1.1,spec.h*0.55),hl-0.1);car.add(beam);
  beam.target.position.set(0,0.1,26);car.add(beam.target);
  var glowMat=new THREE.SpriteMaterial({map:softTex,color:0xcfe6ff,
    transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.55,0.55].forEach(function(x){
    var sp=new THREE.Sprite(glowMat);sp.scale.set(0.85,0.45,1);
    sp.position.set(x,spec.h*0.52,hl+0.05);car.add(sp);
  });
  var tailGlowMat=new THREE.SpriteMaterial({map:softTex,color:0xff2222,
    transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.55,0.55].forEach(function(x){
    var sp=new THREE.Sprite(tailGlowMat);sp.scale.set(0.8,0.32,1);
    sp.position.set(x,spec.h*0.55,-hl-0.05);car.add(sp);
  });
  car.userData={paint:built.paint,wheels:built.wheels,bodyG:bodyG,beam:beam,
    glowMat:glowMat,tailGlowMat:tailGlowMat,tailLights:[built.tailMat],
    steerWheel:null,angelEyes:[{material:built.headMat}],cabinGlass:[],
    roofPanel:null,bodyBaseY:0,realInterior:false,
    povEyeX:spec.type==="van"||spec.h>1.8?-0.34:-0.37};
  return car;
}
function trafficSpec(model,kind){
  var name=model?model[0]:"";
  var brand=/Golf|Passat|Polo/.test(name)?"vw":/Octavia|Fabia|Superb|Kodiaq/.test(name)?"skoda":
    /Astra|Corsa|Insignia/.test(name)?"opel":/Corolla|Yaris|Auris|Avensis/.test(name)?"toyota":
    /E90/.test(name)?"bmw":/Focus|Mondeo/.test(name)?"ford":/308|508/.test(name)?"peugeot":
    /Megane|Clio/.test(name)?"renault":"generic";
  var type=kind==="wagon"?"wagon":kind==="suv"?"suv":kind==="van"?"van":
    kind==="hatch"?"hatch":"sedan";
  var l=model?model[2]:kind==="van"?4.7:kind==="suv"?4.5:kind==="hatch"?4.1:4.55;
  var w=model?model[3]:kind==="van"?0.94:kind==="suv"?0.92:0.89;
  var h=model?model[4]:kind==="van"?1.85:kind==="suv"?1.62:1.45;
  return{label:name||kind,l:l,w:w,h:h,type:type,brand:brand,
    wb:l*0.585,wr:type==="suv"?0.36:type==="van"?0.34:0.325};
}
function buildCarBody(spec,colorHex,detail){
  var car=new THREE.Group();
  var paint=new THREE.MeshPhysicalMaterial({color:colorHex,roughness:0.32,
    metalness:0.08,clearcoat:1,clearcoatRoughness:0.12,envMapIntensity:1.2});
  var hl=spec.l/2,w=spec.w,h=spec.h;
  var belt=h*(spec.type==="suv"?0.66:spec.type==="van"?0.62:0.615);
  var body=loft2([
    {z:hl,w:w*0.66,y0:0.36,y1:belt*0.82,taper:0.30,dip:0.015},
    {z:hl-0.16,w:w*0.90,y0:0.24,y1:belt*0.92,taper:0.18,dip:0.03,peak:0.018},
    {z:hl-0.55,w:w*0.985,y0:0.18,y1:belt*0.985,taper:0.10,dip:0.035,peak:0.022},
    {z:hl-1.10,w:w,y0:0.16,y1:belt,taper:0.09,dip:0.02,peak:0.012},
    {z:0.25,w:w,y0:0.16,y1:belt,taper:0.08},
    {z:-hl+1.05,w:w,y0:0.16,y1:belt,taper:0.09,peak:0.010},
    {z:-hl+0.42,w:w*0.985,y0:0.19,y1:belt*0.99,taper:0.11},
    {z:-hl+0.14,w:w*0.92,y0:0.26,y1:belt*0.94,taper:0.18},
    {z:-hl,w:w*0.72,y0:0.38,y1:belt*0.86,taper:0.28}
  ],paint);
  car.add(body);
  var tailLights=[],angelEyes=[],cabin=null,roof=null;
  if(spec.type!=="van"){
    var cabF=hl-(spec.type==="coupe"?1.28:spec.type==="hatch"?0.92:1.08);
    var roofF=hl-(spec.type==="coupe"?1.78:spec.type==="hatch"?1.42:1.62);
    var roofR=spec.type==="hatch"?-hl+0.95:spec.type==="wagon"?-hl+0.72:
      spec.type==="suv"?-hl+0.85:spec.type==="coupe"?-hl+1.55:-hl+1.62;
    var cabR=spec.type==="hatch"?-hl+0.42:spec.type==="wagon"?-hl+0.34:
      spec.type==="suv"?-hl+0.40:spec.type==="coupe"?-hl+0.78:-hl+0.92;
    cabin=loft2([
      {z:cabF,w:w*0.74,y0:belt-0.03,y1:belt+0.10,taper:0.30},
      {z:roofF+0.22,w:w*0.82,y0:belt-0.03,y1:h*0.94,taper:0.24},
      {z:roofF,w:w*0.83,y0:belt-0.03,y1:h*0.995,taper:0.23},
      {z:(roofF+roofR)/2,w:w*0.84,y0:belt-0.03,y1:h,taper:0.23},
      {z:roofR,w:w*0.83,y0:belt-0.03,y1:h*0.985,taper:0.24},
      {z:cabR,w:w*0.76,y0:belt-0.03,y1:belt+0.12,taper:0.30}
    ],MATS.glass);
    cabin.castShadow=false;car.add(cabin);
    roof=loft2([
      {z:roofF+0.06,w:w*0.60,y0:h*0.968,y1:h*1.002,taper:0.34},
      {z:(roofF+roofR)/2,w:w*0.62,y0:h*0.975,y1:h*1.008,taper:0.34},
      {z:roofR-0.04,w:w*0.59,y0:h*0.960,y1:h*0.992,taper:0.34}
    ],paint);
    car.add(roof);
    /* słupki A/B/C + chromowana rama szyb */
    [-1,1].forEach(function(side){
      var bP=rbox(0.035,h-belt-0.04,0.06,0.012,MATS.black);
      bP.position.set(side*w*0.825,(belt+h)/2-0.02,(roofF+roofR)/2+0.18);car.add(bP);
      var trim=rbox(0.025,0.035,Math.abs(roofF-roofR)+0.55,0.01,MATS.chrome);
      trim.position.set(side*w*0.855,belt+0.035,(roofF+roofR)/2);car.add(trim);
    });
    if(spec.type==="wagon"||spec.type==="suv"){
      [-1,1].forEach(function(side){
        var rail=rbox(0.045,0.045,Math.abs(roofF-roofR)*0.92,0.02,MATS.chrome);
        rail.position.set(side*w*0.58,h*1.025,(roofF+roofR)/2);car.add(rail);
      });
    }
    var fin=rbox(0.025,0.055,0.14,0.01,paint);
    fin.position.set(0,h*1.005,roofR+0.14);fin.rotation.x=-0.25;car.add(fin);
  }else{
    var shield=rbox(w*1.52,0.72,0.06,0.05,MATS.glass);
    shield.position.set(0,h*0.76,hl-0.78);shield.rotation.x=0.34;car.add(shield);
    var cargo=loft2([
      {z:hl-0.95,w:w*0.97,y0:belt-0.05,y1:h*0.97,taper:0.10},
      {z:0,w:w,y0:belt-0.05,y1:h,taper:0.08},
      {z:-hl+0.25,w:w*0.97,y0:belt-0.05,y1:h*0.98,taper:0.10},
      {z:-hl,w:w*0.88,y0:belt,y1:h*0.92,taper:0.16}
    ],paint);
    car.add(cargo);
    [-1,1].forEach(function(side){
      var sideGlass=rbox(0.04,0.52,1.05,0.03,MATS.glass);
      sideGlass.position.set(side*w*0.99,h*0.78,hl-1.35);car.add(sideGlass);
      var slide=rbox(0.02,0.03,1.7,0.01,MATS.trim);
      slide.position.set(side*(w+0.005),belt+0.12,-0.25);car.add(slide);
    });
  }
  /* zderzaki + dolne wloty */
  var bumperF=rbox(w*1.86,0.30,0.22,0.09,paint);
  bumperF.position.set(0,0.40,hl-0.10);car.add(bumperF);
  var intake=rbox(w*1.30,0.17,0.08,0.04,MATS.black);
  intake.position.set(0,0.32,hl+0.005);car.add(intake);
  var bumperR=rbox(w*1.86,0.32,0.22,0.09,paint);
  bumperR.position.set(0,0.44,-hl+0.10);car.add(bumperR);
  var diffuser=rbox(w*1.25,0.15,0.07,0.03,MATS.black);
  diffuser.position.set(0,0.30,-hl-0.005);car.add(diffuser);
  /* grille wg marki */
  if(spec.brand==="bmw"){
    [-1,1].forEach(function(side){
      var frame=rbox(0.30,0.24,0.05,0.09,MATS.chrome);
      frame.position.set(side*0.175,belt*0.86,hl-0.015);frame.rotation.x=-0.10;car.add(frame);
      var kidney=rbox(0.24,0.185,0.055,0.07,MATS.black);
      kidney.position.set(side*0.175,belt*0.86,hl+0.002);kidney.rotation.x=-0.10;car.add(kidney);
      for(var ks=-2;ks<=2;ks++){
        var slat=rbox(0.022,0.16,0.02,0.008,MATS.chrome);
        slat.position.set(side*0.175+ks*0.045,belt*0.86,hl+0.032);car.add(slat);
      }
    });
  }else{
    var grille=rbox(w*0.92,0.20,0.06,0.05,MATS.black);
    grille.position.set(0,belt*0.85,hl-0.01);grille.rotation.x=-0.08;car.add(grille);
    for(var gs=0;gs<3;gs++){
      var bar=rbox(w*0.86,0.028,0.025,0.01,MATS.chrome);
      bar.position.set(0,belt*0.85-0.055+gs*0.055,hl+0.022);car.add(bar);
    }
    var badge=new THREE.Mesh(new THREE.CylinderGeometry(0.075,0.075,0.025,20),MATS.chrome);
    badge.rotation.x=Math.PI/2-0.08;badge.position.set(0,belt*0.85,hl+0.035);car.add(badge);
  }
  /* lampy przednie z DRL + kierunkowskaz, tylne z listwą */
  [-1,1].forEach(function(side){
    var hlm=new THREE.MeshStandardMaterial({color:0xdcebf4,roughness:0.16,
      emissive:0xaac4d8,emissiveIntensity:0.45,envMapIntensity:1.3});
    var hl2=rbox(0.46,0.165,0.10,0.055,hlm);
    hl2.position.set(side*w*0.60,belt*0.90,hl-0.055);
    hl2.rotation.y=side*-0.16;hl2.rotation.x=-0.06;car.add(hl2);
    angelEyes.push({material:hlm});
    var drl=rbox(0.38,0.032,0.03,0.012,new THREE.MeshStandardMaterial({
      color:0xeaf6ff,emissive:0xcfe9ff,emissiveIntensity:1.5,roughness:0.2}));
    drl.position.set(side*w*0.60,belt*0.90+0.045,hl+0.005);drl.rotation.y=side*-0.16;car.add(drl);
    var ind=rbox(0.10,0.05,0.03,0.015,MATS.amber);
    ind.position.set(side*w*0.86,belt*0.90,hl-0.10);car.add(ind);
    if(detail){
      var fog=rbox(0.20,0.09,0.05,0.03,hlm);
      fog.position.set(side*w*0.68,0.34,hl+0.01);car.add(fog);
    }
    var tlm=new THREE.MeshStandardMaterial({color:0x8a1420,roughness:0.22,
      emissive:0xff1a1a,emissiveIntensity:0.55,envMapIntensity:1.2});
    var tl=rbox(0.48,0.155,0.09,0.05,tlm);
    tl.position.set(side*w*0.58,belt*0.94,-hl+0.045);
    tl.rotation.y=side*0.14;car.add(tl);
    tailLights.push(tlm);
    if(detail){
      var rev=rbox(0.16,0.045,0.03,0.015,new THREE.MeshStandardMaterial({
        color:0xe8f0f4,emissive:0x9ab4c4,emissiveIntensity:0.35,roughness:0.25}));
      rev.position.set(side*w*0.58,belt*0.94-0.01,-hl-0.005);car.add(rev);
    }
    /* lusterko na nóżce */
    var stalk=rbox(0.10,0.035,0.05,0.015,paint);
    stalk.position.set(side*(w+0.03),belt+0.10,hl-1.28);car.add(stalk);
    var mir=rbox(0.07,0.145,0.24,0.045,paint);
    mir.position.set(side*(w+0.10),belt+0.13,hl-1.30);car.add(mir);
    var mirGlass=rbox(0.015,0.115,0.20,0.01,new THREE.MeshStandardMaterial({
      color:0x9fc4d8,roughness:0.05,metalness:0.9,envMapIntensity:1.8}));
    mirGlass.position.set(side*(w+0.10),belt+0.13,hl-1.43);car.add(mirGlass);
    /* klamki, listwa boczna, próg */
    if(detail)[0.18,-0.72].forEach(function(hz){
      if(spec.type==="coupe"&&hz<-0.5)return;
      var handle=rbox(0.025,0.035,0.19,0.012,MATS.chrome);
      handle.position.set(side*(w+0.008),belt-0.13,hz);car.add(handle);
    });
    if(detail){
      var crease=rbox(0.018,0.028,spec.l*0.62,0.008,paint);
      crease.position.set(side*(w+0.004),belt-0.24,-0.05);car.add(crease);
    }
    var skirt=rbox(0.05,0.13,spec.wb*0.82,0.03,MATS.trim);
    skirt.position.set(side*(w-0.02),0.20,0);car.add(skirt);
    /* wydech */
    var exh=new THREE.Mesh(new THREE.CylinderGeometry(0.042,0.046,0.16,14),MATS.chrome);
    exh.rotation.x=Math.PI/2;exh.position.set(side*w*0.55,0.27,-hl-0.04);car.add(exh);
    if(detail){
      var exhHole=new THREE.Mesh(new THREE.CylinderGeometry(0.032,0.032,0.02,14),MATS.black);
      exhHole.rotation.x=Math.PI/2;exhHole.position.set(side*w*0.55,0.27,-hl-0.115);car.add(exhHole);
    }
  });
  if(spec.brand==="vw"||spec.brand==="skoda"||spec.type==="suv"){
    var strip=rbox(w*0.72,0.045,0.03,0.015,tailLights[0]);
    strip.position.set(0,belt*0.94,-hl-0.002);car.add(strip);
  }
  if(spec.type==="coupe"||spec.type==="hatch"){
    var lip=rbox(w*1.25,0.045,0.20,0.02,paint);
    lip.position.set(0,spec.type==="coupe"?belt+0.06:h*0.985,
      spec.type==="coupe"?-hl+0.16:-hl+0.55);
    lip.rotation.x=spec.type==="coupe"?0.10:-0.28;car.add(lip);
  }
  /* tablice */
  var plate=detail?"DJA 46E46":("DJA "+(100+Math.floor(hash(spec.l*37+colorHex)*899))+"X");
  var plateMat=new THREE.MeshStandardMaterial({map:plateTex(plate),roughness:0.5});
  var plateF=new THREE.Mesh(new THREE.BoxGeometry(0.52,0.115,0.012),plateMat);
  plateF.position.set(0,0.46,hl+0.045);car.add(plateF);
  var plateR=new THREE.Mesh(new THREE.BoxGeometry(0.52,0.115,0.012),plateMat);
  plateR.position.set(0,belt*0.78,-hl-0.035);plateR.rotation.y=Math.PI;car.add(plateR);
  /* nadkola + ciemne wnętrze błotnika */
  var axleF=spec.wb/2,axleR=-spec.wb/2;
  [[w-0.015,axleF],[-w+0.015,axleF],[w-0.015,axleR],[-w+0.015,axleR]].forEach(function(cfg){
    var arch=new THREE.Mesh(new THREE.TorusGeometry(spec.wr+0.065,0.038,8,22,Math.PI),MATS.trim);
    arch.rotation.y=Math.PI/2;
    arch.position.set(cfg[0],spec.wr+0.01,cfg[1]);arch.castShadow=true;car.add(arch);
    var well=new THREE.Mesh(new THREE.CircleGeometry(spec.wr+0.055,22),
      new THREE.MeshStandardMaterial({color:0x0c0d0f,roughness:1,side:THREE.DoubleSide}));
    well.rotation.y=Math.PI/2;
    well.position.set(cfg[0]*0.94,spec.wr+0.01,cfg[1]);car.add(well);
  });
  car.traverse(function(o){if(o.isMesh)o.castShadow=true;});
  return{group:car,paint:paint,tailLights:tailLights,angelEyes:angelEyes,
    cabin:cabin,roof:roof,axleF:axleF,axleR:axleR};
}
function buildPlayerAlt(modelKey,colorHex){
  var packCar=buildPackPlayer(modelKey,colorHex);
  if(packCar)return packCar;
  if(modelKey==="deere"){
    var tr=buildTractor(false,true);
    var car=new THREE.Group(),bodyG=new THREE.Group();car.add(bodyG);
    var tw=tr.userData.wheels;
    var wheels={};
    [["fl",0,true],["fr",1,true],["rl",2,false],["rr",3,false]].forEach(function(cfg){
      var w=tw[cfg[1]],pivot=new THREE.Group();
      pivot.position.copy(w.position);
      tr.remove(w);w.position.set(0,0,0);pivot.add(w);car.add(pivot);
      wheels[cfg[0]]={pivot:pivot,spin:w,front:cfg[2]};
    });
    bodyG.add(tr);
    var beam=new THREE.SpotLight(0xd8ecff,0,55,0.46,0.55,1.1);
    beam.position.set(0,1.3,2.0);car.add(beam);
    beam.target.position.set(0,0.1,26);car.add(beam.target);
    car.userData={paint:null,wheels:wheels,bodyG:bodyG,beam:beam,
      glowMat:tr.userData.glowMat,
      tailGlowMat:new THREE.SpriteMaterial({transparent:true,opacity:0}),
      tailLights:[],steerWheel:null,angelEyes:[],cabinGlass:[],
      roofPanel:null,bodyBaseY:0,realInterior:false,povEyeX:-0.3};
    return car;
  }
  var spec=PLAYER_MODELS[modelKey]||PLAYER_MODELS.e90;
  var built=buildCarBody(spec,colorHex,true);
  var car2=new THREE.Group(),bodyG2=new THREE.Group();
  bodyG2.add(built.group);car2.add(bodyG2);
  var hl=spec.l/2,wheels2={};
  [["fl",spec.w-0.10,built.axleF,true],["fr",-spec.w+0.10,built.axleF,true],
   ["rl",spec.w-0.10,built.axleR,false],["rr",-spec.w+0.10,built.axleR,false]].forEach(function(cfg){
    var pivot=new THREE.Group();
    pivot.position.set(cfg[1],spec.wr,cfg[2]);
    var spin=makeWheel(spec.wr,0.24,spec.brand==="bmw"?"mesh":"silver",cfg[1]<0?-1:1);
    pivot.add(spin);car2.add(pivot);
    wheels2[cfg[0]]={pivot:pivot,spin:spin,front:cfg[3]};
  });
  var beam2=new THREE.SpotLight(0xd8ecff,0,55,0.46,0.55,1.1);
  beam2.position.set(0,0.68,hl-0.1);car2.add(beam2);
  beam2.target.position.set(0,0.1,26);car2.add(beam2.target);
  var glowMat=new THREE.SpriteMaterial({map:softTex,color:0xcfe6ff,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.5,0.5].forEach(function(x){var sp=new THREE.Sprite(glowMat);sp.scale.set(0.8,0.42,1);sp.position.set(x,spec.h*0.55,hl+0.06);car2.add(sp);});
  var tailGlowMat=new THREE.SpriteMaterial({map:softTex,color:0xff2222,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.5,0.5].forEach(function(x){var sp2=new THREE.Sprite(tailGlowMat);sp2.scale.set(0.75,0.3,1);sp2.position.set(x,spec.h*0.58,-hl-0.06);car2.add(sp2);});
  car2.userData={paint:built.paint,wheels:wheels2,bodyG:bodyG2,beam:beam2,glowMat:glowMat,
    tailGlowMat:tailGlowMat,tailLights:built.tailLights,steerWheel:null,
    angelEyes:built.angelEyes,cabinGlass:built.cabin?[built.cabin]:[],roofPanel:built.roof,
    bodyBaseY:0,realInterior:false,povEyeX:-0.37};
  return car2;
}
function buildPlayerCar(colorHex,variant){
  if(carModel==="e46")return buildE46(colorHex,variant);
  return buildPlayerAlt(carModel,colorHex);
}
/* ruch uliczny: te same detaliczne nadwozia, modele PL wg wymiarów */
function buildTrafficCar(kind,colorHex,model){
  var spec=trafficSpec(model,kind);
  var packKey=kind==="hatch"?"hatchback":kind==="suv"?"suv":
    kind==="van"?(Math.random()<0.45?"delivery":"van"):"sedan";
  var roll=Math.random();
  if(kind==="sedan"&&roll<0.035)packKey="taxi";
  else if(kind==="sedan"&&roll<0.055)packKey="sports2";
  else if(kind==="van"&&roll<0.03)packKey="ambulance";
  if(packKey==="delivery")spec={l:5.4,w:1.0,h:2.5};
  if(packKey==="ambulance")spec={l:5.6,w:1.03,h:2.55};
  var packBuilt=buildPackCar(packKey,colorHex,spec);
  if(packBuilt){
    var pcar=packBuilt.group;
    var pglow=new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,
      transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
    [-0.55,0.55].forEach(function(x){
      var sp=new THREE.Sprite(pglow);sp.scale.set(0.8,0.45,1);
      sp.position.set(x,spec.h*0.52,spec.l/2+0.08);pcar.add(sp);
    });
    pcar.userData={wheels:packBuilt.wheelList,glowMat:pglow,len:spec.l,
      tailLights:[packBuilt.tailMat],paint:packBuilt.paint};
    return pcar;
  }
  var built=buildCarBody(spec,colorHex,false);
  var car=built.group;
  var wheels=[];
  [[-spec.w+0.10,built.axleF],[spec.w-0.10,built.axleF],
   [-spec.w+0.10,built.axleR],[spec.w-0.10,built.axleR]].forEach(function(p){
    var w=makeWheel(spec.wr,0.23,hash(p[0]*13+spec.l)>0.72?"dark":"silver",p[0]<0?-1:1);
    w.position.set(p[0],spec.wr,p[1]);car.add(w);wheels.push(w);
  });
  var glowMat=new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.55,0.55].forEach(function(x){var s=new THREE.Sprite(glowMat);s.scale.set(0.8,0.45,1);s.position.set(x,spec.h*0.55,spec.l/2+0.1);car.add(s);});
  car.userData={wheels:wheels,glowMat:glowMat,len:spec.l,
    tailLights:built.tailLights,paint:built.paint};
  return car;
}

/* ---------- dynamic props (fizyka przedmiotów) ---------- */
var props=[];
function addProp(mesh,x,z,radius,mass){
  mesh.position.set(x,groundY(x,z)+(mesh.position.y||0),z);scene.add(mesh);
  var p={mesh:mesh,x:x,z:z,vx:0,vz:0,ang:rand(0,6.28),va:0,r:radius,mass:mass||1,tip:0,tipV:0,baseY:groundY(x,z)};
  mesh.rotation.y=p.ang;props.push(p);return p;
}
function buildProps(){
  var coneMat=new THREE.MeshStandardMaterial({color:0xe85d10,roughness:0.6});
  var whiteMat=new THREE.MeshStandardMaterial({color:0xf2f2f2,roughness:0.5});
  function cone(){var g=new THREE.Group();
    var c=new THREE.Mesh(new THREE.ConeGeometry(0.19,0.55,16),coneMat);c.position.y=0.30;c.castShadow=true;g.add(c);
    var band=new THREE.Mesh(new THREE.CylinderGeometry(0.115,0.145,0.13,16,1,true),whiteMat);band.position.y=0.32;g.add(band);
    var base=rbox(0.4,0.09,0.4,0.02,coneMat);base.position.y=0.025;g.add(base);return g;}
  function bin(){var g=new THREE.Group();
    var b=new THREE.Mesh(new THREE.CylinderGeometry(0.30,0.25,0.85,16),new THREE.MeshStandardMaterial({color:0x2e6b34,roughness:0.55,metalness:0.3}));
    b.position.y=0.44;b.castShadow=true;g.add(b);
    var lid=new THREE.Mesh(new THREE.CylinderGeometry(0.33,0.33,0.09,16),MATS.trim);lid.position.y=0.90;g.add(lid);return g;}
  function crate(){var g=new THREE.Group();
    var wood=new THREE.MeshStandardMaterial({color:0xa97c4c,roughness:0.9});
    var b=rbox(0.62,0.62,0.62,0.03,wood);b.position.y=0.32;g.add(b);
    [-0.28,0.28].forEach(function(y){var slat=rbox(0.66,0.09,0.66,0.02,wood);slat.position.y=0.32+y;g.add(slat);});return g;}
  function barrel(){var g=new THREE.Group();
    var b=new THREE.Mesh(new THREE.CylinderGeometry(0.30,0.30,0.9,18),new THREE.MeshStandardMaterial({color:pick([0x2456a8,0xb03a2a,0x3c4248]),roughness:0.45,metalness:0.55}));
    b.position.y=0.46;b.castShadow=true;g.add(b);
    [0.2,0.46,0.72].forEach(function(y){var rib=new THREE.Mesh(new THREE.TorusGeometry(0.305,0.018,8,22),MATS.trim);rib.rotation.x=Math.PI/2;rib.position.y=y;g.add(rib);});return g;}
  function sign(){var g=new THREE.Group();
    var post=new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,2.4,8),MATS.chrome);post.position.y=1.2;g.add(post);
    var board=new THREE.Mesh(new THREE.CylinderGeometry(0.36,0.36,0.04,24),new THREE.MeshStandardMaterial({color:0xc02020,roughness:0.4}));
    board.rotation.x=Math.PI/2;board.position.y=2.35;board.castShadow=true;g.add(board);
    var inner=new THREE.Mesh(new THREE.CylinderGeometry(0.27,0.27,0.09,24),whiteMat);inner.rotation.x=Math.PI/2;inner.position.y=2.35;g.add(inner);return g;}
  var makers=[cone,cone,bin,crate,barrel,sign];
  for(var i=0;i<130;i++){
    var seg=pick(roadSegs);if(!seg)break;
    var t=Math.random(),len=Math.hypot(seg.bx-seg.ax,seg.bz-seg.az)||1;
    var nx=-(seg.bz-seg.az)/len,nz=(seg.bx-seg.ax)/len,side=Math.random()<0.5?1:-1;
    var off=seg.w/2+rand(0.7,1.8);
    var x=lerp(seg.ax,seg.bx,t)+nx*off*side,z=lerp(seg.az,seg.bz,t)+nz*off*side;
    if(roadClearance(x,z)<0.65)continue; /* rekwizyt nie na jezdni */
    var near=gridQuery(x,z),bad=false;
    for(var j=0;j<near.length;j++){var c=near[j].col;if(c&&x>c.minx-0.6&&x<c.maxx+0.6&&z>c.minz-0.6&&z<c.maxz+0.6){bad=true;break;}}
    if(bad)continue;
    var mk=pick(makers);
    addProp(mk(),x,z,mk===cone?0.24:0.36,mk===barrel?2.2:1);
  }
  /* pachołki przy krawędzi Placu Wolności, poza jezdnią */
  for(var k=0;k<8;k++){
    var cx2=26+k*9,cz2=6+(k%2?3.4:-3.4);
    if(roadClearance(cx2,cz2)>=0.65)addProp(cone(),cx2,cz2,0.24,0.7);
  }
  /* parked cars */
  var parkedColors=[0x8a8f96,0x30343c,0x6b1f24,0x24425e,0xd8d8d8,0x3d4a3a];
  for(var pc=0;pc<20;pc++){
    var seg2=pick(roadSegs);if(!seg2||seg2.t==="secondary")continue;
    var t2=Math.random(),len2=Math.hypot(seg2.bx-seg2.ax,seg2.bz-seg2.az)||1;
    if(len2<14)continue;
    var nx2=-(seg2.bz-seg2.az)/len2,nz2=(seg2.bx-seg2.ax)/len2,side2=Math.random()<0.5?1:-1;
    var x2=lerp(seg2.ax,seg2.bx,t2)+nx2*(seg2.w/2-1.15)*side2;
    var z2=lerp(seg2.az,seg2.bz,t2)+nz2*(seg2.w/2-1.15)*side2;
    var near2=gridQuery(x2,z2),bad2=false;
    for(var j2=0;j2<near2.length;j2++){var c2=near2[j2].col;if(c2&&x2>c2.minx-1&&x2<c2.maxx+1&&z2>c2.minz-1&&z2<c2.maxz+1){bad2=true;break;}}
    if(bad2)continue;
    var carMesh=buildTrafficCar(pick(["hatch","sedan","suv"]),pick(parkedColors));
    carMesh.position.y=0;
    var pp=addProp(carMesh,x2,z2,2.05,14);
    pp.ang=Math.atan2(seg2.bx-seg2.ax,seg2.bz-seg2.az)+(side2>0?0:Math.PI);
    placeOnGround(pp.mesh,x2,z2,pp.ang);pp.isCar=true;
  }
  /* auta na parkingach OSM (sklepy, bloki, firmy): rząd wzdłuż dłuższej osi */
  var lotCars=0;
  (MAP.parking||[]).forEach(function(pts){
    if(lotCars>=46||pts.length<3)return;
    var cx=0,cz=0;pts.forEach(function(q){cx+=q[0];cz+=q[1];});
    cx/=pts.length;cz/=pts.length;
    if(roadClearance(cx,cz)<0.4)return; /* nie na jezdni */
    var bestE=null,bl2=0;
    for(var i=0;i<pts.length;i++){
      var a=pts[i],b=pts[(i+1)%pts.length],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(l>bl2){bl2=l;bestE=[a,b];}
    }
    if(!bestE||bl2<16)return;
    var ux=(bestE[1][0]-bestE[0][0])/bl2,uz=(bestE[1][1]-bestE[0][1])/bl2;
    var nx=-uz,nz=ux;
    if((cx-bestE[0][0])*nx+(cz-bestE[0][1])*nz<0){nx=-nx;nz=-nz;}
    var nCars=Math.min(5,Math.floor(bl2/7));
    for(var ci2=0;ci2<nCars&&lotCars<46;ci2++){
      if(hash(cx*3.1+ci2*17.7)<0.35)continue;
      var px=bestE[0][0]+ux*(3.5+ci2*7)+nx*2.9;
      var pz=bestE[0][1]+uz*(3.5+ci2*7)+nz*2.9;
      if(roadClearance(px,pz)<0.3)continue;
      var cm=buildTrafficCar(pick(["hatch","sedan","suv"]),pick(parkedColors));
      cm.position.y=0;
      var pp2=addProp(cm,px,pz,2.05,14);
      pp2.ang=Math.atan2(nx,nz); /* nosem do środka parkingu */
      placeOnGround(pp2.mesh,px,pz,pp2.ang);pp2.isCar=true;lotCars++;
    }
  });
  props.forEach(function(p){p.mesh.traverse(function(o){if(o.isMesh)o.castShadow=false;});});
}
function updateProps(dt){
  for(var i=0;i<props.length;i++){
    var p=props[i];
    var dx=p.x-player.x,dz=p.z-player.z;
    if(dx*dx+dz*dz>160*160)continue;
    /* collide with player (circle approx, 2 circles for car body) */
    var hit=false;
    [[0,0],[Math.sin(player.heading)*1.35,Math.cos(player.heading)*1.35],[-Math.sin(player.heading)*1.35,-Math.cos(player.heading)*1.35]].forEach(function(off){
      var cx=player.x+off[0],cz=player.z+off[1];
      var ddx=p.x-cx,ddz=p.z-cz,d=Math.hypot(ddx,ddz),min=p.r+0.92;
      if(d<min&&d>0.001){
        hit=true;
        var push=(min-d);
        p.x+=ddx/d*push;p.z+=ddz/d*push;
        var relV=(player.vx-p.vx)*(ddx/d)+(player.vz-p.vz)*(ddz/d);
        if(relV>0){
          var imp=relV*(p.isCar?0.16:0.92);
          p.vx+=ddx/d*imp;p.vz+=ddz/d*imp;
          p.va+=rand(-1,1)*relV*0.55/(p.mass);
          if(!p.isCar)p.tipV+=relV*0.55;
          if(relV>3.5){shake=Math.min(0.5,relV*0.045);thud(Math.min(1,relV/12));if(!p.isCar&&relV>5)addChain(45,"Zniszczenie");}
          if(p.isCar){player.vx*=0.86;player.vz*=0.86;}
          else{player.vx*=0.995;player.vz*=0.995;}
        }
      }
    });
    if(Math.abs(p.vx)>0.01||Math.abs(p.vz)>0.01||Math.abs(p.va)>0.01||p.tip>0.01){
      p.x+=p.vx*dt;p.z+=p.vz*dt;p.ang+=p.va*dt;
      var fr=Math.pow(p.isCar?0.25:0.12,dt);
      p.vx*=fr;p.vz*=fr;p.va*=Math.pow(0.08,dt);
      p.tipV+=(-p.tip*9-p.tipV*3.2)*dt;p.tip=clamp(p.tip+p.tipV*dt,0,1.45);
      p.baseY=groundY(p.x,p.z);
      p.mesh.position.set(p.x,p.baseY+Math.sin(p.tip)*p.r*0.55,p.z);
      p.mesh.rotation.set(p.tip*0.85,p.ang,p.tip*0.4);
    }
  }
}

/* ---------- player ---------- */
var player={
  x:6,z:6,heading:Math.PI/2,vx:0,vz:0,steer:0,steerVis:0,rpm:900,gear:1,
  drifting:false,driftAngle:0,speedKmh:0,wheelSpin:0,lights:false
};
var input={gas:0,brake:0,steer:0,hand:false};
var shake=0,score=0,combo=1,comboTimer=0,driftPoints=0,driftTime=0,nearMissCd=0;
var carMesh=null,carVariant="mpakiet",carColorIdx=0;
/* Pozycja do RENDERU interpolowana między krokami fizyki (120 Hz).
   Bez tego przy zmiennym czasie klatki auto i kamera posuwały się
   nierówno (0/1/2/3 kroki na klatkę) = widoczne drganie obrazu. */
var prevPose={x:player.x,z:player.z,heading:player.heading,vx:0,vz:0,steerVis:0,wheelSpin:0,driftAngle:0};
var renderPose={x:player.x,z:player.z,heading:player.heading,vx:0,vz:0,steerVis:0,wheelSpin:0,driftAngle:0};
function snapshotPrevPose(){
  prevPose.x=player.x;prevPose.z=player.z;prevPose.heading=player.heading;
  prevPose.vx=player.vx;prevPose.vz=player.vz;prevPose.steerVis=player.steerVis;
  prevPose.wheelSpin=player.wheelSpin;prevPose.driftAngle=player.driftAngle;
}
function snapRenderPose(){
  snapshotPrevPose();
  renderPose.x=prevPose.x;renderPose.z=prevPose.z;renderPose.heading=prevPose.heading;
  renderPose.vx=prevPose.vx;renderPose.vz=prevPose.vz;renderPose.steerVis=prevPose.steerVis;
  renderPose.wheelSpin=prevPose.wheelSpin;renderPose.driftAngle=prevPose.driftAngle;
}
function computeRenderPose(alpha){
  /* teleport (reset/spawn) nie ma się interpolować przez pół mapy */
  if(Math.hypot(player.x-prevPose.x,player.z-prevPose.z)>4||
     Math.abs(wrapAngle(player.heading-prevPose.heading))>1.2)snapshotPrevPose();
  renderPose.x=lerp(prevPose.x,player.x,alpha);
  renderPose.z=lerp(prevPose.z,player.z,alpha);
  renderPose.heading=prevPose.heading+wrapAngle(player.heading-prevPose.heading)*alpha;
  renderPose.vx=lerp(prevPose.vx,player.vx,alpha);
  renderPose.vz=lerp(prevPose.vz,player.vz,alpha);
  renderPose.steerVis=lerp(prevPose.steerVis,player.steerVis,alpha);
  renderPose.wheelSpin=lerp(prevPose.wheelSpin,player.wheelSpin,alpha);
  renderPose.driftAngle=lerp(prevPose.driftAngle,player.driftAngle,alpha);
}
function spawnPlayer(){
  if(startChoice==="chelmiec"){
    /* główna droga przez Chełmiec, przodem na północny wschód do Jawora */
    player.x=-4214;player.z=747;player.heading=0.3;
  }else if(startChoice==="wezel"){
    /* DW320 (stara DK3) przed rondem pod wiaduktem S3, przodem na północ */
    player.x=-264.5;player.z=-3005;player.heading=Math.PI;
  }else if(startChoice==="mercedes"){
    /* ul. Gottlieba Daimlera przy fabryce, przodem na południe do DK3/Pieprzyka */
    player.x=-1103;player.z=-3325;player.heading=Math.PI;
  }else{
    player.x=6;player.z=4;player.heading=Math.PI/2; /* Plac Wolności, Jawor */
  }
  player.vx=0;player.vz=0;player.steer=0;player.wheelSpin=0;player.y=0;player.vy=0;
  player.baseY=groundHeightAt(player.x,player.z);player.baseVy=0;
  player.phys=CarPhysics.createState(player.x,player.z,player.heading);
  camHeading=player.heading;snapRenderPose();snapCamera();
}
function resetToRoad(){
  var best=null,bd=1e12;
  roadSegs.forEach(function(s){
    var mx=(s.ax+s.bx)/2,mz=(s.az+s.bz)/2;
    var d=(mx-player.x)*(mx-player.x)+(mz-player.z)*(mz-player.z)+
      Math.pow(Math.abs(((s.yA+s.yB)/2)-(player.baseY||0))*3,2);
    if(d<bd){bd=d;best=s;}
  });
  if(best){
    player.x=(best.ax+best.bx)/2;player.z=(best.az+best.bz)/2;
    player.heading=Math.atan2(best.bx-best.ax,best.bz-best.az);
    player.baseY=(best.yA+best.yB)/2;
  }
  player.vx=0;player.vz=0;player.y=0;player.vy=0;player.baseVy=0;
  if(player.baseY===undefined)player.baseY=groundHeightAt(player.x,player.z);
  player.phys=CarPhysics.createState(player.x,player.z,player.heading);
  snapRenderPose();snapCamera();
  toast("Auto postawione na drodze");
}
var wetness=0; /* 0 dry .. 1 soaked */
/* ===== FIZYKA RWD (assets/physics.js) + teren =====
   Napęd tylko na tył przez koło przyczepności, dyferencjał z blokadą,
   przeniesienie masy, ręczny blokujący tył, kontra, grawitacja na stoku,
   odciążenie na garbach. Tu: silnik/skrzynia/hamulce -> siły dla silnika. */
var DRIVE_FORCE=[0,8200,5900,4500,3500,2900,2350]; /* N na tylnych kołach, biegi 1-6 */
function ensurePhys(){
  if(!player.phys)player.phys=CarPhysics.createState(player.x,player.z,player.heading);
  var p=player.phys;
  p.x=player.x;p.z=player.z;p.heading=player.heading;p.vx=player.vx;p.vz=player.vz;
  return p;
}
function stepPlayer(dt){
  var phys=ensurePhys();
  var fx=Math.sin(player.heading),fz=Math.cos(player.heading);
  var vF=player.vx*fx+player.vz*fz;
  var speed=Math.hypot(player.vx,player.vz);
  player.speedKmh=speed*3.6;
  /* wejścia z czasem narastania: cyfrowy przycisk to nie teleport.
     Kierownica dochodzi do pełnego skrętu w ~0,35 s i wraca szybciej,
     gaz narasta łagodnie, hamulec od razu mocno. */
  player.pedal=(player.pedal||0)+(input.gas-(player.pedal||0))*dampF(input.gas>(player.pedal||0)?5.2:9,dt);
  player.brakePedal=(player.brakePedal||0)+(input.brake-(player.brakePedal||0))*dampF(16,dt);
  var steerIn=player.steerIn||0;
  var steerRateIn=Math.abs(input.steer)>Math.abs(steerIn)?3.1:5.6;
  steerIn+=clamp(input.steer-steerIn,-steerRateIn*dt,steerRateIn*dt);
  player.steerIn=steerIn;
  var physInput={steer:steerIn,gas:player.pedal,brake:player.brakePedal,hand:input.hand};
  player.shiftTimer=Math.max(0,(player.shiftTimer||0)-dt);
  var driveCut=player.shiftTimer>0?0:1;
  var driveForce=0,brakeForce=0,engineBrake=0;
  if(gearMode==="manual"){
    var mg=player.mGear;
    if(player.pedal>0.01&&mg!==0){
      if(mg>0){
        var revFrac=clamp(Math.abs(vF)/GEAR_TOPS[mg],0,1);
        if(revFrac<0.985)driveForce=player.pedal*DRIVE_FORCE[mg]*driveCut*(input.hand?0.25:1);
      }else if(vF>-9)driveForce=-player.pedal*5600*driveCut;
    }
    if(mg>0&&input.gas<0.08&&vF>1.5)engineBrake=380+(6-mg)*90;
    brakeForce=player.brakePedal*15200;
  }else{
    player.kickdown=input.gas>0.92&&vF>6&&vF<40?1:Math.max(0,(player.kickdown||0)-dt*2);
    var gearSpeeds=[0,13,22,33,45,60];
    var gear=1;
    for(var gi=1;gi<gearSpeeds.length;gi++)if(Math.abs(vF)>gearSpeeds[gi])gear=gi+1;
    if(player.kickdown>0&&gear>1)gear-=1;
    player.gear=vF<-0.5?0:clamp(gear,1,6);
    /* hamulec trzyma auto (też na stoku), dłuższe przytrzymanie = wsteczny */
    if(input.brake>0&&Math.abs(vF)<0.85)player.brakeHold=(player.brakeHold||0)+dt;
    else player.brakeHold=0;
    if(input.brake>0&&(vF<-0.5||player.brakeHold>0.38)){
      if(vF>-9)driveForce=-player.brakePedal*5600;
    }else{
      if(player.pedal>0.01)driveForce=player.pedal*DRIVE_FORCE[clamp(gear,1,6)]*
        (player.kickdown>0?1.18:1)*(input.hand?0.25:1);
      brakeForce=player.brakePedal*15200;
    }
    if(input.gas<0.08&&vF>2)engineBrake=430;
  }
  /* cyfrowy gaz + pełny skręt nie ma od razu obracać auta: napęd
     lekko odpuszcza przy dużym skręcie, drift dalej robi ręczny/kontra */
  if(driveForce>0&&speed>8)driveForce*=1-0.30*Math.abs(steerIn)*player.pedal;
  /* nawierzchnia + stok + garb: szuter i drogi dojazdowe to nie trawa */
  var surf=surfaceAt(player.x,player.z,player.baseY);
  player.surface=surf.kind;
  var mu=surf.mu*lerp(1,surf.wet,wetness);
  if((player.y||0)>0.18)mu=0.02; /* w powietrzu opony nie trzymają */
  var grad=heightGradient(player.x,player.z,player.baseY);
  var loadFactor=1;
  if(speed>6){
    var ux=player.vx/speed,uz=player.vz/speed,d=7;
    var hC=player.baseY||groundY(player.x,player.z);
    var curv=(groundHeightAt(player.x+ux*d,player.z+uz*d,hC)+groundHeightAt(player.x-ux*d,player.z-uz*d,hC)-2*hC)/(d*d);
    loadFactor=clamp(1+curv*speed*speed/9.81,0.25,1.3); /* garb odciąża, dół dociska */
  }
  player.loadFactor=loadFactor;
  CarPhysics.step(phys,physInput,dt,{
    mu:mu,gradX:grad.x,gradZ:grad.z,gradeFactor:0.72,load:loadFactor,
    offRoad:surf.off,driveForce:driveForce,brakeForce:brakeForce,engineBrake:engineBrake
  });
  player.x=clamp(phys.x,WORLD.minX,WORLD.maxX);
  player.z=clamp(phys.z,WORLD.minZ,WORLD.maxZ);
  player.heading=wrapAngle(phys.heading);
  player.vx=phys.vx;player.vz=phys.vz;
  player.steer=phys.steer;player.steerVis=phys.steer;
  player.driftAngle=phys.slipAngle;
  player.wheelSpin=phys.wheelSpinR;
  player.rearSlip=phys.rearSlip;
  player.diffLock=phys.diffLock;
  collideWorld(dt);
  /* pion: auto trzyma się profilu jezdni (rampa/wiadukt), z krawędzi spada */
  if(player.baseY===undefined)player.baseY=groundHeightAt(player.x,player.z);
  var targetY=groundHeightAt(player.x,player.z,player.baseY);
  if(player.y>0.02){
    /* skok z rampy: baza podąża za nawierzchnią pod autem */
    player.baseY+=(targetY-player.baseY)*Math.min(1,dt*10);
    player.baseVy=0;
  }else if(targetY>=player.baseY-0.28){
    player.baseY+=(targetY-player.baseY)*Math.min(1,dt*22);
    if(Math.abs(targetY-player.baseY)<0.01)player.baseY=targetY;
    player.baseVy=0;
  }else{
    player.baseVy=(player.baseVy||0)-21*dt;
    player.baseY+=player.baseVy*dt;
    if(player.baseY<=targetY){
      if(player.baseVy<-6){shake=Math.max(shake,0.4);thud(0.7);driftMsg("AUĆ! Lądowanie z wiaduktu");}
      player.baseY=targetY;player.baseVy=0;
    }
  }
  /* rpm / gear */
  var targetRpm,slipFlare=(phys.rearSlip||0)*1500*(input.gas>0.2?1:0);
  if(gearMode==="manual"){
    var mg2=player.mGear;
    if(mg2===0)targetRpm=900+input.gas*5200;
    else if(mg2===-1)targetRpm=1300+clamp(Math.abs(vF)/11,0,1)*4200+input.gas*500;
    else{
      var fracM=clamp(Math.abs(vF)/GEAR_TOPS[mg2],0,1.04);
      targetRpm=1150+fracM*5900+(input.hand?700:0)+slipFlare;
      if(fracM>=0.985&&input.gas>0.5)targetRpm=7050+Math.sin(performance.now()*0.09)*180;
    }
    player.gear=mg2;
  }else{
    var gs2=[0,13,22,33,45,60];
    var gLo=gs2[Math.max(0,player.gear-1)]||0,gHi=gs2[player.gear]||60;
    var frac=clamp((Math.abs(vF)-gLo)/Math.max(1,gHi-gLo),0,1);
    targetRpm=player.gear===0?1600+input.brake*2200:1250+frac*5600+input.gas*450+(input.hand?900:0)+slipFlare;
  }
  player.rpm+=(clamp(targetRpm,850,7200)-player.rpm)*Math.min(1,gearMode==="manual"?13*dt:9*dt);
  /* drift scoring + dym z tylnych kół (też burnout przy ruszaniu) */
  var slip=phys.slipAngle;
  player.drifting=Math.abs(slip)>0.17&&speed>8;
  if(player.drifting){
    driftTime+=dt;
    var pts=Math.abs(slip)*speed*dt*9*combo;
    driftPoints+=pts;chain.points+=pts*chain.mult;chain.timer=4.2;chain.mult=Math.min(5,chain.mult+dt*0.05);
    comboTimer=2.6;combo=Math.min(5,combo+dt*0.22);
    emitSmoke(dt,speed);
    layTireMarks();
  }else{
    if(driftPoints>120)driftMsg("DRIFT +"+Math.round(driftPoints)+(combo>1.4?"  ×"+combo.toFixed(1):""));
    driftPoints=0;driftTime=0;
    comboTimer-=dt;if(comboTimer<=0)combo=1;
    if((input.hand&&speed>8)||(phys.rearSlip>0.30&&input.gas>0.5)){emitSmoke(dt,speed*0.7+4);layTireMarks();}
  }
  nearMissCd-=dt;
}
function wrapAngle(a){
  if(!isFinite(a))return 0;
  a=a%(Math.PI*2);
  if(a>Math.PI)a-=Math.PI*2;else if(a<-Math.PI)a+=Math.PI*2;
  return a;
}
function isOnRoad(x,z){return surfaceAt(x,z).kind!=="grass";}
/* wypchnięcie koła (px,pz,r) z przeszkody: {nx,nz,depth} albo null.
   Normalna wskazuje od przeszkody w stronę środka koła. */
function pushOutCircle(px,pz,r,c){
  if(c.kind==="circ"){
    var dx=px-c.x,dz=pz-c.z,d=Math.hypot(dx,dz),rr=r+c.r;
    if(d>=rr)return null;
    if(d<0.0001)return{nx:1,nz:0,depth:rr};
    return{nx:dx/d,nz:dz/d,depth:rr-d};
  }
  if(c.kind==="seg"){
    var sx=c.bx-c.ax,sz=c.bz-c.az,len2=sx*sx+sz*sz||1;
    var t=clamp(((px-c.ax)*sx+(pz-c.az)*sz)/len2,0,1);
    var qx=c.ax+sx*t,qz=c.az+sz*t;
    var dx2=px-qx,dz2=pz-qz,d2=Math.hypot(dx2,dz2),rr2=r+c.r;
    if(d2>=rr2)return null;
    if(d2<0.0001){var il=1/Math.sqrt(len2);return{nx:-sz*il,nz:sx*il,depth:rr2};}
    return{nx:dx2/d2,nz:dz2/d2,depth:rr2-d2};
  }
  if(c.kind==="obb"){
    var ca=Math.cos(c.ang),sa=Math.sin(c.ang);
    var rx=px-c.x,rz=pz-c.z;
    /* świat -> lokalny układ bryły (oś auta: przód +Z) */
    var lx=rx*ca-rz*sa,lz=rx*sa+rz*ca;
    var qx2=clamp(lx,-c.hw,c.hw),qz2=clamp(lz,-c.hd,c.hd);
    var lnx,lnz,depth;
    if(qx2===lx&&qz2===lz){ /* środek koła wewnątrz bryły: najbliższa ściana */
      var dl=lx+c.hw,dr=c.hw-lx,dn=lz+c.hd,ds=c.hd-lz;
      var m=Math.min(dl,dr,dn,ds);
      if(m===dl){lnx=-1;lnz=0;}else if(m===dr){lnx=1;lnz=0;}
      else if(m===dn){lnx=0;lnz=-1;}else{lnx=0;lnz=1;}
      depth=m+r;
    }else{
      var ddx=lx-qx2,ddz=lz-qz2,dd=Math.hypot(ddx,ddz);
      if(dd>=r)return null;
      lnx=ddx/dd;lnz=ddz/dd;depth=r-dd;
    }
    /* lokalna normalna -> świat */
    return{nx:lnx*ca+lnz*sa,nz:-lnx*sa+lnz*ca,depth:depth};
  }
  /* aabb */
  var cx=clamp(px,c.minx,c.maxx),cz=clamp(pz,c.minz,c.maxz);
  if(cx===px&&cz===pz){
    var dl2=px-c.minx,dr2=c.maxx-px,dn2=pz-c.minz,ds2=c.maxz-pz;
    var m2=Math.min(dl2,dr2,dn2,ds2);
    if(m2===dl2)return{nx:-1,nz:0,depth:m2+r};
    if(m2===dr2)return{nx:1,nz:0,depth:m2+r};
    if(m2===dn2)return{nx:0,nz:-1,depth:m2+r};
    return{nx:0,nz:1,depth:m2+r};
  }
  var ax2=px-cx,az2=pz-cz,ad=Math.hypot(ax2,az2);
  if(ad>=r)return null;
  return{nx:ax2/ad,nz:az2/ad,depth:r-ad};
}
var HIT_MSGS={
  "płot":"AUĆ! Płot nie driftuje","brama":"AUĆ! Brama zamknięta dla driftu",
  "drzewo":"AUĆ! Drzewo wygrywa","latarnia":"AUĆ! Latarnia!",
  "budynek":"AUĆ! Ściana nie driftuje","zaparkowane auto":"Stłuczka z zaparkowanym autem!",
  "krzew":"Krzewy to nie tor","fontanna":"Fontanna to nie myjnia"
};
/* Auto = kapsuła z 3 kół wzdłuż nadwozia. Wypychamy z przeszkód i kasujemy
   składową prędkości w ścianę (mały odrzut przy mocnym uderzeniu), więc auto
   ślizga się wzdłuż płotu/ściany zamiast przez nie przenikać. */
function collideWorld(dt){
  player.hitCd=Math.max(0,(player.hitCd||0)-dt);
  player.carHitCd=Math.max(0,(player.carHitCd||0)-dt);
  var near=gridQuery(player.x,player.z),obs=[];
  for(var i=0;i<near.length;i++){
    var o=near[i].obs;
    if(o&&obs.indexOf(o)<0)obs.push(o);
  }
  if(!obs.length)return;
  var fx=Math.sin(player.heading),fz=Math.cos(player.heading);
  var centers=[[1.38,0.92],[0,0.95],[-1.38,0.92]];
  var strongest=0,hitLabel="";
  for(var iter=0;iter<3;iter++){
    var moved=false;
    for(var ci=0;ci<centers.length;ci++){
      var px=player.x+fx*centers[ci][0],pz=player.z+fz*centers[ci][0],r=centers[ci][1];
      for(var oi=0;oi<obs.length;oi++){
        var c=obs[oi];
        if(c.y1!==undefined){
          var pb=(player.baseY||0)+(player.y||0);
          if(pb>c.y1||pb+1.45<c.y0)continue; /* inny poziom: pod/nad wiaduktem */
        }else if((player.y||0)>(c.h||3))continue; /* skok nad płotem/drzewem */
        var push=pushOutCircle(px,pz,r,c);
        if(!push)continue;
        player.x+=push.nx*push.depth;player.z+=push.nz*push.depth;
        px+=push.nx*push.depth;pz+=push.nz*push.depth;
        moved=true;
        var vn=player.vx*push.nx+player.vz*push.nz;
        if(vn<0){
          var bounce=(-vn>6)?0.16:0;
          player.vx-=(1+bounce)*vn*push.nx;
          player.vz-=(1+bounce)*vn*push.nz;
          var scrub=1-clamp(-vn*0.014,0,0.25);
          player.vx*=scrub;player.vz*=scrub;
          if(-vn>strongest){strongest=-vn;hitLabel=c.label||"przeszkoda";}
        }
      }
    }
    if(!moved)break;
  }
  if(strongest>3.2&&player.hitCd<=0){
    player.hitCd=0.8;
    shake=Math.min(0.65,strongest*0.05);
    thud(Math.min(1,strongest/11));
    driftMsg(HIT_MSGS[hitLabel]||"AUĆ!");
    if(hitLabel==="budynek"||hitLabel==="zaparkowane auto")heatAdd(0.28,"uderzenie: "+hitLabel);
    if(strongest>8)chainCrash();
  }
}
/* Kolizja z innym pojazdem (ruch, policja, bejca, zaparkowane na spocie):
   kapsuła gracza kontra rząd kół tamtego auta. Zwraca prędkość uderzenia. */
function collidePlayerWithVehicle(x,z,ang,halfLen,radius){
  var fx=Math.sin(ang),fz=Math.cos(ang);
  var pfx=Math.sin(player.heading),pfz=Math.cos(player.heading);
  var pCenters=[[1.38,0.92],[0,0.95],[-1.38,0.92]];
  var n=Math.max(2,Math.round(halfLen/1.15)+1);
  var impact=0;
  for(var iter=0;iter<2;iter++){
    var moved=false;
    for(var ci=0;ci<pCenters.length;ci++){
      var px=player.x+pfx*pCenters[ci][0],pz=player.z+pfz*pCenters[ci][0],r=pCenters[ci][1];
      for(var i=0;i<n;i++){
        var off=-halfLen+2*halfLen*i/(n-1);
        var push=pushOutCircle(px,pz,r,{kind:"circ",x:x+fx*off,z:z+fz*off,r:radius});
        if(!push)continue;
        player.x+=push.nx*push.depth;player.z+=push.nz*push.depth;
        px+=push.nx*push.depth;pz+=push.nz*push.depth;
        moved=true;
        var vn=player.vx*push.nx+player.vz*push.nz;
        if(vn<0){
          impact=Math.max(impact,-vn);
          player.vx-=1.14*vn*push.nx;player.vz-=1.14*vn*push.nz;
          player.vx*=0.82;player.vz*=0.82;
        }
      }
    }
    if(!moved)break;
  }
  return impact;
}
function syncCarMesh(dt){
  if(!carMesh)return;
  var pose=gameState==="playing"?renderPose:player;
  var sl=slopeAt(pose.x,pose.z,pose.heading,
    player.baseY===undefined?undefined:player.baseY);
  carMesh.rotation.order="YXZ";
  carMesh.position.set(pose.x,sl.y+(player.y||0),pose.z);
  carMesh.rotation.y=pose.heading;
  carMesh.rotation.x=-sl.pitch;
  carMesh.rotation.z=sl.roll;
  var u=carMesh.userData;
  var speed=Math.hypot(pose.vx,pose.vz);
  /* zawieszenie + przeniesienie masy: przechył w zakręcie, nurkowanie
     przy hamowaniu, przysiad przy gazie (z fizyki, nie z przycisków) */
  var phys=player.phys||{};
  var roll=clamp((phys.ay||0)*0.0115,-0.095,0.095);
  var pitch=clamp(-(phys.ax||0)*0.0085,-0.045,0.05);
  u.bodyG.rotation.z+=(roll-u.bodyG.rotation.z)*dampF(6.5,dt);
  u.bodyG.rotation.x+=(pitch-u.bodyG.rotation.x)*dampF(6.5,dt);
  var bob=Math.sin(performance.now()*0.03)*0.0035*clamp(speed/25,0,1)
    +clamp(((player.loadFactor||1)-1)*0.06,-0.03,0.03);
  u.bodyG.position.y=(u.bodyBaseY||0)+bob;
  var fx=Math.sin(pose.heading),fz=Math.cos(pose.heading),lx=fz,lz=-fx;
  [["fl",0.737,1.475],["fr",-0.737,1.475],["rl",0.742,-1.256],["rr",-0.742,-1.256]].forEach(function(cfg){
    var k=cfg[0],w=u.wheels[k];
    if(w.pivot.userData.baseY===undefined)w.pivot.userData.baseY=w.pivot.position.y;
    /* koło podąża za terenem w swoim narożniku (zawieszenie pracuje) */
    var wx=pose.x+lx*cfg[1]+fx*cfg[2],wz=pose.z+lz*cfg[1]+fz*cfg[2];
    var dy=clamp(groundHeightAt(wx,wz,sl.y)-sl.y,-0.11,0.11);
    w.pivot.position.y+=(w.pivot.userData.baseY+dy*0.72-w.pivot.position.y)*dampF(14,dt);
    if(w.front){
      var inner=(pose.steerVis>0)===(w.pivot.position.x>0);
      w.pivot.rotation.y=pose.steerVis*(inner?1.0:0.86);
    }
    /* przód toczy się z prędkością auta, tył kręci szybciej przy wheelspin */
    w.spin.rotation.x=w.front?(phys.wheelSpinF||pose.wheelSpin):(phys.wheelSpinR||pose.wheelSpin);
  });
  if(u.steerWheel)u.steerWheel.rotation.z=-pose.steerVis*2.4;
  var nightF=envState.night;
  var lightsOn=player.lights||nightF>0.25||weather.rain>0.3;
  u.beam.intensity=lightsOn?260:0;
  u.glowMat.opacity=lightsOn?0.75:0.06;
  u.tailGlowMat.opacity=input.brake>0?0.95:(lightsOn?0.45:0.05);
  u.tailLights.forEach(function(m){m.emissiveIntensity=input.brake>0?2.6:(lightsOn?1.1:0.55);});
  if(u.angelEyes)u.angelEyes.forEach(function(o){o.material.emissiveIntensity=lightsOn?2.4:0.5;});
}

/* ---------- smoke + tire marks ---------- */
var smokePool=[],smokeIdx=0;
function initSmoke(){
  for(var i=0;i<150;i++){
    var m=new THREE.SpriteMaterial({map:softTex,color:0xe8e8e8,transparent:true,opacity:0,depthWrite:false});
    var s=new THREE.Sprite(m);s.visible=false;s.renderOrder=6;scene.add(s);
    smokePool.push({s:s,life:0,max:1,vx:0,vy:0,vz:0});
  }
}
var smokeAcc=0;
function emitSmoke(dt,speed){
  smokeAcc+=dt*clamp(speed*1.5,10,46);
  var fx=Math.sin(player.heading),fz=Math.cos(player.heading);
  while(smokeAcc>1){
    smokeAcc-=1;
    var p=smokePool[smokeIdx++%smokePool.length];
    var side=Math.random()<0.5?-0.8:0.8;
    var smx=player.x-fx*1.42+fz*side,smz=player.z-fz*1.42-fx*side;
    p.s.position.set(smx,groundY(smx,smz)+0.32,smz);
    p.vx=-player.vx*0.14+rand(-0.7,0.7);p.vz=-player.vz*0.14+rand(-0.7,0.7);p.vy=rand(0.8,1.9);
    p.life=0;p.max=rand(0.7,1.5);p.s.visible=true;
    p.s.material.color.setHex(wetness>0.5?0xcdd6dd:0xececec);
  }
}
function updateSmoke(dt){
  smokePool.forEach(function(p){
    if(!p.s.visible)return;
    p.life+=dt;
    if(p.life>=p.max){p.s.visible=false;p.s.material.opacity=0;return;}
    var t=p.life/p.max;
    p.s.position.x+=p.vx*dt;p.s.position.y+=p.vy*dt;p.s.position.z+=p.vz*dt;
    p.vy*=Math.pow(0.4,dt);
    var sc=0.7+t*2.6;p.s.scale.set(sc,sc*0.75,1);
    p.s.material.opacity=0.34*(1-t)*(wetness>0.5?0.55:1);
  });
}
var MARK_MAX=2600,markGeo,markPos,markAlpha,markCount=0,markHead=0,lastMarkL=null,lastMarkR=null;
function initTireMarks(){
  markPos=new Float32Array(MARK_MAX*6*3);
  markAlpha=new Float32Array(MARK_MAX*6);
  markGeo=new THREE.BufferGeometry();
  markGeo.setAttribute("position",new THREE.BufferAttribute(markPos,3));
  markGeo.setAttribute("aAlpha",new THREE.BufferAttribute(markAlpha,1));
  var mat=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:"attribute float aAlpha;varying float vA;void main(){vA=aAlpha;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
    fragmentShader:"varying float vA;void main(){gl_FragColor=vec4(0.03,0.03,0.035,vA);}"
  });
  var mesh=new THREE.Mesh(markGeo,mat);mesh.renderOrder=4;mesh.frustumCulled=false;scene.add(mesh);
}
function addMarkQuad(a,b,c,d){
  var i=markHead;markHead=(markHead+1)%MARK_MAX;markCount=Math.min(markCount+1,MARK_MAX);
  var pts=[a,b,c,a,c,d],base=i*18;
  for(var k=0;k<6;k++){
    markPos[base+k*3]=pts[k][0];markPos[base+k*3+1]=groundY(pts[k][0],pts[k][1])+0.21;markPos[base+k*3+2]=pts[k][1];
    markAlpha[i*6+k]=0.62;
  }
  markGeo.attributes.position.needsUpdate=true;
  markGeo.attributes.aAlpha.needsUpdate=true;
  markGeo.setDrawRange(0,MARK_MAX*6);
}
function layTireMarks(){
  var fx=Math.sin(player.heading),fz=Math.cos(player.heading);
  function wheelPos(side){return[player.x-fx*1.42+fz*side,player.z-fz*1.42-fx*side];}
  var L=wheelPos(-0.8),R=wheelPos(0.8);
  if(lastMarkL){
    var d=Math.hypot(L[0]-lastMarkL[0],L[1]-lastMarkL[1]);
    if(d>0.55&&d<6){
      var wdt=0.13;
      function quad(prev,cur){
        var dx=cur[0]-prev[0],dz=cur[1]-prev[1],len=Math.hypot(dx,dz)||1;
        var nx=-dz/len*wdt,nz=dx/len*wdt;
        addMarkQuad([prev[0]+nx,prev[1]+nz],[prev[0]-nx,prev[1]-nz],[cur[0]-nx,cur[1]-nz],[cur[0]+nx,cur[1]+nz]);
      }
      quad(lastMarkL,L);quad(lastMarkR,R);
      lastMarkL=L;lastMarkR=R;
    }else if(d>=6){lastMarkL=L;lastMarkR=R;}
  }else{lastMarkL=L;lastMarkR=R;}
}
function fadeMarks(dt){
  var changed=false;
  for(var i=0;i<MARK_MAX*6;i++){if(markAlpha[i]>0){markAlpha[i]=Math.max(0,markAlpha[i]-dt*0.006);changed=true;}}
  if(changed)markGeo.attributes.aAlpha.needsUpdate=true;
}

/* ---------- traffic: hourly intensity profile ---------- */
/* Typical Polish urban hourly distribution (share of daily traffic):
   night lull, morning peak 7-9, midday plateau, afternoon peak 15-17. */
var HOURLY=[0.16,0.10,0.07,0.06,0.08,0.22,0.55,0.95,1.0,0.78,0.62,0.60,0.64,0.66,0.72,0.92,1.0,0.88,0.66,0.50,0.40,0.32,0.26,0.20];
function trafficIntensity(hour){
  var h0=Math.floor(hour)%24,h1=(h0+1)%24,f=hour-Math.floor(hour);
  return lerp(HOURLY[h0],HOURLY[h1],f);
}
var trafficSetting=1,trafficCars=[];
var TRAFFIC_COLORS=[0xc0c4ca,0x2c3038,0x7a1f24,0x24425e,0xe2e2e2,0x3d4a3a,0x5a4a72,0x9a6a2a,0x46647a];
function roadRank(e){
  if(e.t==="motorway"||e.ref==="S3"||e.ref==="3")return 0; /* krajowa DK3/S3 */
  if(e.ref)return 1; /* wojewódzka DW320/365/382 */
  if(e.t==="tertiary"||e.t==="motorway_link")return 2; /* powiatowa/łącznica */
  return 3; /* gminna/osiedlowa */
}
function roadSpeedLimit(e){
  var r=roadRank(e);
  var base=r===0?30:r===1?17.5:r===2?13:e.t==="living_street"?6:9.5;
  if(e.t==="motorway_link")base=13.5;
  if(e.junction==="roundabout")base=7.5;
  if(e.maxspeed)base=Math.min(base+2.5,Math.max(5,e.maxspeed/3.6*0.96));
  return base;
}
function legalDir(edge,nodeKey){
  /* jednokierunkowa: tylko zgodnie z kierunkiem linii OSM (ronda też) */
  if(edge.oneway)return 1;
  if(nodeKey)return edge.a===nodeKey?1:-1;
  return Math.random()<0.5?1:-1;
}
function edgeOutAng(edge,nodeKey){
  var pts=edge.pts;
  if(edge.a===nodeKey)return Math.atan2(pts[1][0]-pts[0][0],pts[1][1]-pts[0][1]);
  var n=pts.length;
  return Math.atan2(pts[n-2][0]-pts[n-1][0],pts[n-2][1]-pts[n-1][1]);
}
/* wybór drogi na skrzyżowaniu: legalnie (nie pod prąd jednokierunkowej),
   z wagami jak w ruchu prawostronnym — prosto i w prawo częściej niż
   w lewo, zawracanie prawie nigdy */
function pickNextEdge(curEdge,nodeKey,inAng,avoidResidential){
  var node=graphNodes[nodeKey];if(!node)return null;
  var opts=[];
  node.edges.forEach(function(e){
    if(e===curEdge)return;
    if(e.oneway&&e.a!==nodeKey)return; /* wjazd pod prąd */
    if(avoidResidential&&e.t==="residential")return;
    var diff=wrapAngle(edgeOutAng(e,nodeKey)-inAng);
    var w=Math.abs(diff)<0.45?3.2:(diff>0.45&&diff<2.4)?2.2:
          (diff<-0.45&&diff>-2.4)?1.1:0.15;
    opts.push({e:e,w:w});
  });
  if(!opts.length&&avoidResidential)return pickNextEdge(curEdge,nodeKey,inAng,false);
  if(!opts.length)return null;
  var total=0;opts.forEach(function(o){total+=o.w;});
  var roll=Math.random()*total;
  for(var i=0;i<opts.length;i++){roll-=opts[i].w;if(roll<=0)return opts[i].e;}
  return opts[opts.length-1].e;
}
function edgePoint(edge,dist,dir){
  /* prawy pas: kierunek jazdy u=(ux,uz), prawa strona to (-uz,ux) */
  var pts=edge.pts,acc=0;
  var lane=edge.junction==="roundabout"?clamp(edge.w/4,1.2,2.2):
    edge.t==="motorway"?1.78:
    (edge.oneway&&(edge.lanes||1)<=1)?0.28:clamp(edge.w/4,0.85,2.05);
  var n=pts.length;
  for(var i=0;i<n-1;i++){
    var a=dir>0?pts[i]:pts[n-1-i],b=dir>0?pts[i+1]:pts[n-2-i];
    var dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    if(acc+len>=dist){
      var t=len?(dist-acc)/len:0;
      var ux=dx/(len||1),uz=dz/(len||1);
      return{x:a[0]+dx*t-uz*lane,z:a[1]+dz*t+ux*lane,
        y:(a[2]||0)+((b[2]||0)-(a[2]||0))*t,ang:Math.atan2(ux,uz),done:false};
    }
    acc+=len;
  }
  var last=dir>0?pts[n-1]:pts[0],prev=dir>0?pts[n-2]:pts[1];
  return{x:last[0],z:last[1],y:last[2]||0,ang:Math.atan2(last[0]-prev[0],last[1]-prev[1]),done:true};
}
function edgeLength(edge){
  if(edge._len)return edge._len;
  var L=0;for(var i=0;i<edge.pts.length-1;i++)L+=Math.hypot(edge.pts[i+1][0]-edge.pts[i][0],edge.pts[i+1][1]-edge.pts[i][1]);
  edge._len=L;return L;
}
var shopPois=null;
function edgeShopWeight(edge){
  if(!edge)return 1;
  if(edge._shopW!==undefined)return edge._shopW;
  if(!shopPois)shopPois=MAP.pois.filter(function(p){
    return p.c==="shop"||p.k==="supermarket";});
  var mid=edge.pts[(edge.pts.length/2)|0],best=1e9;
  shopPois.forEach(function(p){
    var d=Math.hypot(p.p[0]-mid[0],p.p[1]-mid[1]);if(d<best)best=d;});
  edge._shopW=1+3.2*Math.exp(-best/170); /* przy sklepach ruch gęstszy */
  return edge._shopW;
}
function nearestShopDist(x,z){
  if(!shopPois){
    if(graphEdges.length)edgeShopWeight(graphEdges[0]);
    else shopPois=MAP.pois.filter(function(p){return p.c==="shop"||p.k==="supermarket";});
  }
  var best=1e9;
  shopPois.forEach(function(p){
    var d=Math.hypot(p.p[0]-x,p.p[1]-z);if(d<best)best=d;});
  return best;
}
function pickTrafficEdge(){
  var best=null,bestScore=-1;
  for(var i=0;i<14;i++){
    var e=pick(graphEdges);if(!e||edgeLength(e)<16)continue;
    var mid=e.pts[(e.pts.length/2)|0];
    var d=Math.hypot(mid[0]-player.x,mid[1]-player.z);
    if(d<60||d>460)continue;
    var score=edgeShopWeight(e)*(0.55+Math.random())*(d<300?1.25:0.8)*
      (roadRank(e)===0?1.7:roadRank(e)===1?1.45:roadRank(e)===2?1.15:0.8);
    if(score>bestScore){bestScore=score;best=e;}
  }
  return best||pick(graphEdges);
}
function spawnTrafficCar(nearPlayer){
  for(var tries=0;tries<24;tries++){
    var edge=nearPlayer?pickTrafficEdge():pick(graphEdges);
    if(!edge||edgeLength(edge)<16)continue;
    var mid=edge.pts[(edge.pts.length/2)|0];
    var d=Math.hypot(mid[0]-player.x,mid[1]-player.z);
    if(nearPlayer&&d>420)continue;
    if(d<55)continue;
    var dir=legalDir(edge);
    var dist=rand(0,edgeLength(edge)*0.85);
    var pt=edgePoint(edge,dist,dir);
    if(Math.hypot(pt.x-player.x,pt.z-player.z)<48)continue;
    var rural=edge.t==="tertiary"||edge.t==="unclassified"||edge.t==="residential";
    var harvestSeason=new Date().getMonth()>=5&&new Date().getMonth()<=8;
    var isCombine=rural&&Math.random()<(harvestSeason?0.07:0.015);
    var isTractor=!isCombine&&rural&&Math.random()<0.13;
    var isTruck=!isTractor&&!isCombine&&(roadRank(edge)<=2)&&Math.random()<
      (roadRank(edge)===0?0.42:0.30)*truckIntensity(clock.hour);
    var model=pickTrafficModel();
    var kind=isTruck?"truck":(Math.random()<0.06?"van":model[1]);
    var isSemi=false,mesh;
    if(isCombine){mesh=buildCombine();}
    else if(isTractor){
      var tbuilt=buildPackCar("tractor",0x3a7a2a,{l:3.9,w:1.0,h:2.55});
      if(tbuilt){
        mesh=tbuilt.group;
        var tglow=new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,
          transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
        [-0.5,0.5].forEach(function(x){
          var sp=new THREE.Sprite(tglow);sp.scale.set(0.7,0.4,1);
          sp.position.set(x,1.15,2.0);mesh.add(sp);
        });
        mesh.userData={wheels:tbuilt.wheelList,glowMat:tglow,len:3.9,
          tailLights:[tbuilt.tailMat],paint:null};
      }else mesh=buildTractor(Math.random()<0.65);
    }
    else if(isTruck){
      var kbuilt=Math.random()<0.24?
        buildPackCar(Math.random()<0.5?"truck":"delivery",pick(TRAFFIC_COLORS),
          {l:5.6,w:1.03,h:2.4}):null;
      if(kbuilt){
        mesh=kbuilt.group;
        var kglow=new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,
          transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
        [-0.6,0.6].forEach(function(x){
          var sp=new THREE.Sprite(kglow);sp.scale.set(0.85,0.5,1);
          sp.position.set(x,0.95,2.88);mesh.add(sp);
        });
        mesh.userData={wheels:kbuilt.wheelList,glowMat:kglow,len:5.6,
          tailLights:[kbuilt.tailMat],paint:null};
      }else{
      var roll=Math.random();
      if(roll<0.34){isSemi=true;mesh=buildAnkusScania();}          /* ANKUS wanna */
      else if(roll<0.58){mesh=buildDumpTruck(Math.random()<0.55);}  /* wywrotka, też czteroosiowa Ankus */
      else{isSemi=Math.random()<0.72;mesh=buildBrandTruck(pick(TRUCK_BRANDS),isSemi);}
      }
    }else{
      mesh=buildTrafficCar(kind,pick(TRAFFIC_COLORS),model);
    }
    scene.add(mesh);
    var limit=roadSpeedLimit(edge);
    if(isTruck)limit*=0.72;
    if(isTractor||isCombine)limit=Math.min(limit,isCombine?4.6:5.6); /* wolny ruch rolniczy */
    var car={mesh:mesh,edge:edge,dir:dir,dist:dist,speed:rand(4,limit),limit:limit*rand(0.85,1.05),x:pt.x,z:pt.z,y:pt.y,ang:pt.ang,honkCd:0,brakeGlow:0,isTruck:isTruck,isSemi:isSemi,radius:isSemi?5.6:isCombine?5.2:isTractor?4.4:isTruck?4.6:3.4,
      isTractor:isTractor,isCombine:isCombine};
    placeOnGround(mesh,pt.x,pt.z,pt.ang,0,pt.y);
    trafficCars.push(car);return car;
  }
  return null;
}
function updateTraffic(dt){
  if(!graphEdges.length)return;
  var shopBoost=nearestShopDist(player.x,player.z)<280?1.4:1;
  var target=Math.round(trafficIntensity(clock.hour)*34*trafficSetting*
    QUALITY[quality].traffic*shopBoost);
  if(trafficSetting===0)target=0;
  if(trafficCars.length<target&&Math.random()<dt*3.4)spawnTrafficCar(true);
  for(var i=trafficCars.length-1;i>=0;i--){
    var c=trafficCars[i];
    var dPlayer=Math.hypot(c.x-player.x,c.z-player.z);
    if(dPlayer>560){scene.remove(c.mesh);trafficCars.splice(i,1);continue;}
    /* obstacle ahead: player or another car */
    var fx=Math.sin(c.ang),fz=Math.cos(c.ang);
    var desired=c.limit;
    var relx=player.x-c.x,relz=player.z-c.z;
    var ahead=relx*fx+relz*fz,side=Math.abs(relx*fz-relz*fx);
    if(ahead>0&&ahead<17&&side<2.3)desired=Math.min(desired,Math.max(0,(ahead-6.5)*0.85));
    for(var j=0;j<trafficCars.length;j++){
      if(j===i)continue;var o=trafficCars[j];
      var ox=o.x-c.x,oz=o.z-c.z,oa=ox*fx+oz*fz,os=Math.abs(ox*fz-oz*fx);
      if(oa>0&&oa<13&&os<2.2)desired=Math.min(desired,Math.max(0,o.speed+(oa-8)*0.7));
    }
    if(crossingBlocking(c.x,c.z,c.ang))desired=0; /* stop przed rogatką */
    for(var wi2=0;wi2<roadworks.length;wi2++){
      var wk=roadworks[wi2];
      var wdx=c.x-wk.x,wdz=c.z-wk.z;
      if(wdx*wdx+wdz*wdz<wk.r*wk.r){
        desired=Math.min(desired,3.2); /* zwężenie: wolno */
        /* ruch wahadłowy: auto z naprzeciwka w strefie = czekaj */
        for(var oj=0;oj<trafficCars.length;oj++){
          if(oj===i)continue;var oc=trafficCars[oj];
          var odx=oc.x-wk.x,odz=oc.z-wk.z;
          if(odx*odx+odz*odz<wk.r*wk.r&&
             Math.sin(oc.ang)*fx+Math.cos(oc.ang)*fz<-0.6){desired=0;break;}
        }
        break;
      }
    }
    for(var pj=0;pj<peds.length;pj++){
      var pd=peds[pj];if(!pd.cross)continue;
      var px2=pd.x-c.x,pz2=pd.z-c.z,pa=px2*fx+pz2*fz,ps=Math.abs(px2*fz-pz2*fx);
      if(pa>0&&pa<11&&ps<2.4){desired=0;break;} /* pieszy na pasach */
    }
    var accel=desired>c.speed?(c.isTruck?1.5:2.6):7.5;
    c.speed+=(clamp(desired-c.speed,-accel*dt,accel*dt));
    c.brakeGlow=desired<c.speed-0.4?1:Math.max(0,c.brakeGlow-dt*3);
    c.dist+=c.speed*dt;
    var pt=edgePoint(c.edge,c.dist,c.dir);
    if(pt.done){
      var nodeKey=c.dir>0?c.edge.b:c.edge.a;
      var next=pickNextEdge(c.edge,nodeKey,c.ang,false);
      if(!next){scene.remove(c.mesh);trafficCars.splice(i,1);continue;}
      c.dir=legalDir(next,nodeKey);
      c.edge=next;c.dist=0;
      c.limit=roadSpeedLimit(next)*(c.isTruck?0.72:1)*rand(0.85,1.05);
      if(c.isTractor||c.isCombine)c.limit=Math.min(c.limit,c.isCombine?4.6:5.6);
      pt=edgePoint(c.edge,0,c.dir);
    }
    c.x=pt.x;c.z=pt.z;c.y=pt.y;
    var da=wrapAngle(pt.ang-c.ang);
    c.ang+=da*Math.min(1,5*dt);
    placeOnGround(c.mesh,c.x,c.z,c.ang,0,c.y);
    c.mesh.userData.wheels.forEach(function(w){w.rotateX(c.speed/0.32*dt);});
    c.mesh.userData.glowMat.opacity=(envState.night>0.25||weather.rain>0.3)?0.65:0.05;
    /* dust from dump truck wheels */
    if(c.isTruck&&c.speed>5&&dPlayer<90&&Math.random()<dt*14){
      var dp=smokePool[smokeIdx++%smokePool.length];
      dp.s.position.set(c.x-Math.sin(c.ang)*2.6+rand(-0.8,0.8),groundY(c.x,c.z)+0.5,c.z-Math.cos(c.ang)*2.6+rand(-0.8,0.8));
      dp.vx=rand(-0.5,0.5);dp.vz=rand(-0.5,0.5);dp.vy=rand(0.5,1.1);
      dp.life=0;dp.max=rand(0.8,1.6);dp.s.visible=true;dp.s.material.color.setHex(0xb8a888);
    }
    /* collision with player: kapsuła kontra kapsuła, near-miss bonus */
    var vehHalf=c.isSemi?6.8:c.isTruck?3.0:1.35;
    var vehR=c.isTruck?1.28:0.95;
    var vehOff=c.isSemi?-0.8:0;
    var impact=(dPlayer<vehHalf+5&&Math.abs((c.y||0)-(player.baseY||0))<2.6)?
      collidePlayerWithVehicle(c.x+Math.sin(c.ang)*vehOff,c.z+Math.cos(c.ang)*vehOff,c.ang,vehHalf,vehR):0;
    if(impact>0){
      if(impact>3.5&&(player.carHitCd||0)<=0){
        player.carHitCd=0.9;
        shake=Math.min(0.7,c.isTruck?0.55:0.32);thud(c.isTruck?1:0.7);
        driftMsg(c.isTruck?"Wywrotka waży 20 ton!":"Stłuczka! Uważaj na ludzi");
        heatAdd(0.55,"stłuczka");if(impact>9)chainCrash();
      }
      c.speed*=c.isTruck?0.85:0.4;
    }else if(dPlayer<6.2&&player.speedKmh>55&&nearMissCd<=0){
      nearMissCd=2.5;addChain(150,"BLISKO!");
    }
    c.honkCd-=dt;
    if(ahead>0&&ahead<11&&side<2.4&&player.speedKmh<8&&c.honkCd<=0){c.honkCd=rand(3,7);honk(0.25,0.5);}
  }
}

/* ---------- pedestrians ---------- */
var peds=[];
function makePed(){
  var g=new THREE.Group();
  var skin=new THREE.MeshStandardMaterial({color:pick([0xe8bfa0,0xd9a878,0xc98e64]),roughness:0.7});
  var coat=new THREE.MeshStandardMaterial({color:pick([0x7a2a2a,0x2a4a7a,0x3a5a3a,0x555560,0x8a6a2a,0x6a2a5a,0x222831]),roughness:0.85});
  var pants=new THREE.MeshStandardMaterial({color:pick([0x2c3242,0x3c3c3c,0x5a4a3a]),roughness:0.9});
  var torso=rbox(0.40,0.62,0.24,0.10,coat);torso.position.y=1.08;g.add(torso);
  var head=new THREE.Mesh(new THREE.SphereGeometry(0.135,16,12),skin);head.position.y=1.62;head.castShadow=true;g.add(head);
  var hair=new THREE.Mesh(new THREE.SphereGeometry(0.14,16,10,0,Math.PI*2,0,1.5),new THREE.MeshStandardMaterial({color:pick([0x2a2018,0x5a4028,0xb89a68,0x777777]),roughness:0.95}));
  hair.position.y=1.65;g.add(hair);
  var limbs={};
  [["legL",-0.11,0.78,pants,0.72],["legR",0.11,0.78,pants,0.72],["armL",-0.27,1.32,coat,0.58],["armR",0.27,1.32,coat,0.58]].forEach(function(cfg){
    var pivot=new THREE.Group();pivot.position.set(cfg[1],cfg[2],0);g.add(pivot);
    var limb=rbox(cfg[0].indexOf("leg")===0?0.15:0.11,cfg[4],cfg[0].indexOf("leg")===0?0.17:0.13,0.05,cfg[3]);
    limb.position.y=-cfg[4]/2;pivot.add(limb);limbs[cfg[0]]=pivot;
  });
  g.userData.limbs=limbs;
  return g;
}
function spawnPed(){
  var x,z,ang,cross=null;
  var roll=Math.random();
  if(roll<0.45&&(MAP.crossings||[]).length){
    /* pieszy na przejściu: start na chodniku, idzie przez zebrę */
    for(var tries=0;tries<24&&cross===null;tries++){
      var c=pick(MAP.crossings);
      var d0=Math.hypot(c[0]-player.x,c[1]-player.z);
      if(d0<30||d0>320)continue;
      var seg=nearestRoadSeg(c[0],c[1],26);if(!seg)continue;
      var dx=seg.bx-seg.ax,dz=seg.bz-seg.az,len=Math.hypot(dx,dz)||1;
      var nx=-dz/len,nz=dx/len,side=Math.random()<0.5?1:-1;
      var off=seg.w/2+1.25;
      x=c[0]+nx*off*side;z=c[1]+nz*off*side;
      cross={tx:c[0]-nx*off*side,tz:c[1]-nz*off*side,
        roadAng:Math.atan2(dx,dz)};
      ang=Math.atan2(cross.tx-x,cross.tz-z);
    }
  }
  if(cross===null&&roll<0.8){
    /* przy sklepach/supermarketach ludzi najwięcej */
    if(!shopPois&&graphEdges.length)edgeShopWeight(graphEdges[0]);
    for(var t2=0;t2<20&&x===undefined;t2++){
      var poi=pick(shopPois||[]);if(!poi)break;
      var dp=Math.hypot(poi.p[0]-player.x,poi.p[1]-player.z);
      if(dp>340)continue;
      var seg2=nearestRoadSeg(poi.p[0],poi.p[1],70);if(!seg2)continue;
      var dx2=seg2.bx-seg2.ax,dz2=seg2.bz-seg2.az,len2=Math.hypot(dx2,dz2)||1;
      var nx2=-dz2/len2,nz2=dx2/len2,side2=Math.random()<0.5?1:-1;
      var along=rand(-16,16);
      x=seg2.qx+dx2/len2*along+nx2*(seg2.w/2+1.15)*side2;
      z=seg2.qz+dz2/len2*along+nz2*(seg2.w/2+1.15)*side2;
      ang=Math.atan2(dx2,dz2)+(Math.random()<0.5?0:Math.PI);
      if(Math.hypot(x-player.x,z-player.z)<26)x=undefined;
    }
  }
  if(x===undefined){
    for(var t3=0;t3<20&&x===undefined;t3++){
      var seg3=pick(roadSegs);if(!seg3)break;
      var tt=Math.random(),len3=Math.hypot(seg3.bx-seg3.ax,seg3.bz-seg3.az)||1;
      var nx3=-(seg3.bz-seg3.az)/len3,nz3=(seg3.bx-seg3.ax)/len3;
      var side3=Math.random()<0.5?1:-1;
      x=lerp(seg3.ax,seg3.bx,tt)+nx3*(seg3.w/2+1.15)*side3;
      z=lerp(seg3.az,seg3.bz,tt)+nz3*(seg3.w/2+1.15)*side3;
      ang=Math.atan2(seg3.bx-seg3.ax,seg3.bz-seg3.az)+(side3>0?0:Math.PI);
      var dd=Math.hypot(x-player.x,z-player.z);
      if(dd<26||dd>320)x=undefined;
    }
  }
  if(x===undefined)return null;
  var mesh=makePed();scene.add(mesh);
  var ped={mesh:mesh,x:x,z:z,ang:ang,speed:rand(1.1,1.7),phase:rand(0,6.28),
    dodge:0,dvx:0,dvz:0,fallen:0,cross:cross};
  mesh.position.set(x,groundY(x,z),z);mesh.rotation.y=ang;
  peds.push(ped);return ped;
}
function updatePeds(dt){
  if(!roadSegs.length)return;
  var pedBoost=nearestShopDist(player.x,player.z)<280?10:0;
  var target=trafficSetting===0?8:
    Math.round(14+trafficIntensity(clock.hour)*30+pedBoost);
  if(peds.length<target&&Math.random()<dt*3.0)spawnPed();
  for(var i=peds.length-1;i>=0;i--){
    var p=peds[i];
    var d=Math.hypot(p.x-player.x,p.z-player.z);
    if(d>340){scene.remove(p.mesh);peds.splice(i,1);continue;}
    if(p.fallen>0){p.fallen-=dt;p.mesh.rotation.x=lerp(p.mesh.rotation.x,-Math.PI/2+0.15,dt*7);continue;}
    /* dodge the car like a sensible human */
    var relx=p.x-player.x,relz=p.z-player.z;
    var carSpeed=Math.hypot(player.vx,player.vz);
    if(d<9&&carSpeed>4){
      var away=Math.atan2(relx,relz);
      p.dvx=Math.sin(away)*4.6;p.dvz=Math.cos(away)*4.6;p.dodge=0.55;
      if(d<4.5&&Math.random()<dt*2)honk(0.15,0.25);
    }
    if(p.dodge>0){
      p.dodge-=dt;p.x+=p.dvx*dt;p.z+=p.dvz*dt;
      p.mesh.rotation.y=Math.atan2(p.dvx,p.dvz);
      p.phase+=dt*13;
    }else if(crossingBlocking(p.x,p.z,p.ang)){
      p.phase+=dt*1.2; /* czeka przed przejazdem */
    }else if(p.cross){
      var cdx=p.cross.tx-p.x,cdz=p.cross.tz-p.z,cd=Math.hypot(cdx,cdz);
      if(cd<0.7){
        p.ang=p.cross.roadAng+(Math.random()<0.5?0:Math.PI);
        p.cross=null;
      }else{
        p.ang=Math.atan2(cdx,cdz);
        p.x+=cdx/cd*p.speed*dt;p.z+=cdz/cd*p.speed*dt;
        p.mesh.rotation.y=p.ang;p.phase+=dt*7.5;
      }
    }else{
      p.x+=Math.sin(p.ang)*p.speed*dt;p.z+=Math.cos(p.ang)*p.speed*dt;
      p.mesh.rotation.y=p.ang;p.phase+=dt*7.5;
      if(Math.random()<dt*0.008)p.ang+=rand(-0.35,0.35);
      /* chodnik, nie jezdnia: wypchnij z powrotem na pobocze */
      var ci=roadClearanceInfo(p.x,p.z);
      if(ci.seg&&ci.clear<0.25){
        var ax2=p.x-ci.qx,az2=p.z-ci.qz,ad=Math.hypot(ax2,az2)||1;
        p.x=ci.qx+ax2/ad*(ci.seg.w/2+1.05);
        p.z=ci.qz+az2/ad*(ci.seg.w/2+1.05);
      }
    }
    if(d<1.35&&carSpeed>2.5){ /* clipped: falls, gets up, shakes fist */
      p.fallen=2.6;shake=Math.max(shake,0.25);thud(0.5);
      driftMsg("Ej! Pieszy ma pierwszeństwo");heatAdd(0.9,"potrącenie pieszego");
      score=Math.max(0,score-200);
    }
    var sw=Math.sin(p.phase)*0.55;
    var L=p.mesh.userData.limbs;
    L.legL.rotation.x=sw;L.legR.rotation.x=-sw;L.armL.rotation.x=-sw*0.8;L.armR.rotation.x=sw*0.8;
    p.mesh.position.set(p.x,groundY(p.x,p.z)+Math.abs(Math.sin(p.phase))*0.045,p.z);
  }
}

/* ---------- time, weather, sky ---------- */
var clock={hour:16.6,mode:"auto",speed:24/480}; /* full day = 8 min real */
var weather={kind:"clear",rain:0,fog:0,cloud:0.25,timer:50,targetRain:0,targetFog:0,targetCloud:0.25};
var envState={night:0,sunElev:0.6};
var skyDome,sunSprite,moonSprite,rainPoints,rainGeo;
function buildSky(){
  var skyMat=new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,fog:false,
    uniforms:{top:{value:new THREE.Color(0x3d7ac2)},mid:{value:new THREE.Color(0x9fc8e8)},bot:{value:new THREE.Color(0xe8f0f2)},sunDir:{value:new THREE.Vector3(0,1,0)},sunCol:{value:new THREE.Color(0xfff0d0)}},
    vertexShader:"varying vec3 vW;void main(){vW=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
    fragmentShader:"uniform vec3 top;uniform vec3 mid;uniform vec3 bot;uniform vec3 sunDir;uniform vec3 sunCol;varying vec3 vW;"+
      "void main(){float h=clamp(vW.y,-0.08,1.0);vec3 c=h<0.18?mix(bot,mid,smoothstep(-0.08,0.18,h)):mix(mid,top,smoothstep(0.18,0.75,h));"+
      "float s=max(dot(normalize(vW),normalize(sunDir)),0.0);c+=sunCol*(pow(s,240.0)*1.6+pow(s,10.0)*0.28);"+
      "gl_FragColor=vec4(c,1.0);}"
  });
  skyDome=new THREE.Mesh(new THREE.SphereGeometry(2600,28,16),skyMat);
  skyDome.frustumCulled=false;skyDome.renderOrder=-10;skyMat.depthTest=false;scene.add(skyDome);
  sunSprite=new THREE.Sprite(new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,transparent:true,opacity:0.95,depthWrite:false,fog:false}));
  sunSprite.scale.set(340,340,1);scene.add(sunSprite);
  moonSprite=new THREE.Sprite(new THREE.SpriteMaterial({map:softTex,color:0xdfe9f5,transparent:true,opacity:0,depthWrite:false,fog:false}));
  moonSprite.scale.set(130,130,1);scene.add(moonSprite);
  /* rain */
  var N=1400;rainGeo=new THREE.BufferGeometry();
  var pos=new Float32Array(N*3);
  for(var i=0;i<N;i++){pos[i*3]=rand(-45,45);pos[i*3+1]=rand(0,42);pos[i*3+2]=rand(-45,45);}
  rainGeo.setAttribute("position",new THREE.BufferAttribute(pos,3));
  rainPoints=new THREE.Points(rainGeo,new THREE.PointsMaterial({color:0xbdd2e2,size:0.14,transparent:true,opacity:0,depthWrite:false}));
  rainPoints.frustumCulled=false;scene.add(rainPoints);
  /* gwiazdy na nocne niebo */
  var SN=900,starPos=new Float32Array(SN*3);
  for(var si=0;si<SN;si++){
    var th=rand(0,Math.PI*2),ph=Math.acos(rand(0.06,1));
    starPos[si*3]=Math.cos(th)*Math.sin(ph)*2400;
    starPos[si*3+1]=Math.cos(ph)*2400;
    starPos[si*3+2]=Math.sin(th)*Math.sin(ph)*2400;
  }
  var starGeo=new THREE.BufferGeometry();
  starGeo.setAttribute("position",new THREE.BufferAttribute(starPos,3));
  window.__stars=new THREE.Points(starGeo,new THREE.PointsMaterial({color:0xdfe9ff,size:2.6,
    sizeAttenuation:false,transparent:true,opacity:0,depthWrite:false,fog:false}));
  window.__stars.frustumCulled=false;scene.add(window.__stars);
}
function setWeatherMode(mode){
  clock.mode=mode;
  if(mode==="day"){clock.hour=11.2;weather.targetRain=0;weather.targetFog=0;weather.targetCloud=0.2;}
  else if(mode==="dusk"){clock.hour=19.55;weather.targetRain=0.25;weather.targetFog=0.1;weather.targetCloud=0.45;}
  else if(mode==="night"){clock.hour=23.4;weather.targetRain=0;weather.targetFog=0.15;weather.targetCloud=0.3;}
  else if(mode==="rain"){clock.hour=16.8;weather.targetRain=1;weather.targetFog=0.35;weather.targetCloud=0.95;}
  else if(mode==="fog"){clock.hour=6.4;weather.targetRain=0;weather.targetFog=1;weather.targetCloud=0.7;}
}
var _sunFwd=new THREE.Vector3(),_sunRight=new THREE.Vector3(),
    _sunUp=new THREE.Vector3(),_sunCenter=new THREE.Vector3();
var _pmrem=null,_envTex=null,_envTimer=0,_envKey="";
/* mapa odbić z aktualnego nieba: gradient zenit/horyzont, tarcza słońca
   (albo księżyca), ciemna ziemia pod horyzontem. Equirect 512x256 ->
   PMREM; przebudowa tylko przy realnej zmianie pory/pogody. */
function rebuildSkyEnv(top,mid,bot,sunDir,sunCol,night,overcast){
  if(window.__softwareGL)return;
  try{
    if(!_pmrem)_pmrem=new THREE.PMREMGenerator(renderer);
    var c=document.createElement("canvas");c.width=512;c.height=256;
    var g=c.getContext("2d");
    function css(col,scale){
      var r=Math.min(255,Math.round(col.r*255*(scale||1))),
          gg=Math.min(255,Math.round(col.g*255*(scale||1))),
          b=Math.min(255,Math.round(col.b*255*(scale||1)));
      return "rgb("+r+","+gg+","+b+")";
    }
    var grd=g.createLinearGradient(0,0,0,256);
    grd.addColorStop(0,css(top));
    grd.addColorStop(0.42,css(mid));
    grd.addColorStop(0.52,css(bot));
    grd.addColorStop(0.56,css(bot,0.42)); /* ziemia */
    grd.addColorStop(1,css(bot,0.16));
    g.fillStyle=grd;g.fillRect(0,0,512,256);
    /* słońce/księżyc w miejscu zgodnym z kierunkiem światła */
    var az=Math.atan2(sunDir.x,sunDir.z);
    var sx=((az/(Math.PI*2))+0.5)*512;
    var sy=(0.5-Math.asin(clamp(sunDir.y,-1,1))/Math.PI)*256;
    var glow=g.createRadialGradient(sx,sy,2,sx,sy,90);
    var sunCss=css(sunCol);
    glow.addColorStop(0,"rgba(255,255,255,"+(0.95*(1-overcast*0.85))+")");
    glow.addColorStop(0.12,sunCss);
    glow.addColorStop(1,"rgba(0,0,0,0)");
    g.globalCompositeOperation="lighter";
    g.fillStyle=glow;g.fillRect(0,0,512,256);
    /* odbicie tarczy po drugiej stronie szwu equirect */
    if(sx<90||sx>422){
      var sx2=sx<90?sx+512:sx-512;
      var glow2=g.createRadialGradient(sx2,sy,2,sx2,sy,90);
      glow2.addColorStop(0,"rgba(255,255,255,"+(0.95*(1-overcast*0.85))+")");
      glow2.addColorStop(0.12,sunCss);
      glow2.addColorStop(1,"rgba(0,0,0,0)");
      g.fillStyle=glow2;g.fillRect(0,0,512,256);
    }
    g.globalCompositeOperation="source-over";
    var tex=new THREE.CanvasTexture(c);
    tex.mapping=THREE.EquirectangularReflectionMapping;
    tex.colorSpace=THREE.SRGBColorSpace;
    var rt=_pmrem.fromEquirectangular(tex);
    tex.dispose();
    if(_envTex)_envTex.dispose();
    _envTex=rt.texture;
    scene.environment=_envTex;
  }catch(e){/* bez odbić gra działa dalej */}
}
function updateEnvironment(dt){
  if(!skyDome||!sunSprite||!moonSprite||!rainPoints)return;
  if(clock.mode==="auto"){
    clock.hour=(clock.hour+clock.speed*dt)%24;
    weather.timer-=dt;
    if(weather.timer<=0){
      weather.timer=rand(45,110);
      var roll=Math.random();
      if(roll<0.42){weather.targetRain=0;weather.targetFog=0;weather.targetCloud=rand(0.1,0.45);}
      else if(roll<0.66){weather.targetRain=rand(0.55,1);weather.targetFog=0.3;weather.targetCloud=0.95;}
      else if(roll<0.82){weather.targetRain=0.15;weather.targetFog=rand(0.55,1);weather.targetCloud=0.7;}
      else{weather.targetRain=0;weather.targetFog=0.08;weather.targetCloud=rand(0.5,0.85);}
    }
  }
  var k=Math.min(1,dt*0.14);
  weather.rain+=(weather.targetRain-weather.rain)*k;
  weather.fog+=(weather.targetFog-weather.fog)*k;
  weather.cloud+=(weather.targetCloud-weather.cloud)*k;
  wetness=clamp(wetness+(weather.rain>0.25?dt*0.05:-dt*0.008),0,1);
  /* sun path */
  var sunAng=(clock.hour-6)/12*Math.PI; /* 6h sunrise, 18h sunset approx */
  var elev=Math.sin(sunAng);
  envState.sunElev=elev;
  var azimuth=Math.cos(sunAng);
  var sunDir=new THREE.Vector3(azimuth*0.85,Math.max(elev,-0.4),0.42).normalize();
  var day=clamp(elev*2.4,0,1);
  var dusk=clamp(1-Math.abs(elev)*3.2,0,1)*(elev>-0.16?1:0);
  envState.night=clamp(-elev*3.2+0.12,0,1);
  var overcast=weather.cloud*0.75+weather.rain*0.25;
  var top=new THREE.Color(0x2f6cb8).lerp(new THREE.Color(0x060b18),envState.night).lerp(new THREE.Color(0x5a6a7a),overcast*0.75);
  var mid=new THREE.Color(0x9fc8e8).lerp(new THREE.Color(0x101c30),envState.night).lerp(new THREE.Color(0x8a97a3),overcast*0.7);
  var bot=new THREE.Color(0xe8f0f2).lerp(new THREE.Color(0x1a2436),envState.night);
  if(dusk>0){mid.lerp(new THREE.Color(0xf28c4a),dusk*0.75);bot.lerp(new THREE.Color(0xffc98a),dusk*0.8);top.lerp(new THREE.Color(0x3a4a7a),dusk*0.5);}
  var u=skyDome.material.uniforms;
  u.top.value.copy(top);u.mid.value.copy(mid);u.bot.value.copy(bot);
  u.sunDir.value.copy(sunDir);
  u.sunCol.value.setHex(0xfff0d0).lerp(new THREE.Color(0xff7a30),dusk);
  skyDome.position.set(camera.position.x,camera.position.y-40,camera.position.z);
  if(window.__stars)window.__stars.position.set(camera.position.x,camera.position.y-40,camera.position.z);
  sunSprite.position.copy(camera.position).addScaledVector(sunDir,2200);
  sunSprite.material.opacity=clamp(elev*3,0,1)*(1-overcast*0.85);
  moonSprite.position.copy(camera.position).add(new THREE.Vector3(-sunDir.x,Math.max(-elev,0.15),-0.4).normalize().multiplyScalar(2200));
  moonSprite.material.opacity=envState.night*0.9*(1-overcast*0.7);
  if(window.__clouds){
    window.__clouds.children.forEach(function(c){c.material.opacity=0.18+weather.cloud*0.5;});
    window.__clouds.position.x=Math.sin(performance.now()*0.000004)*160;
  }
  /* lights: środek kamery cieni snapowany do siatki texeli w przestrzeni
     światła — bez tego cienie pływały/migotały przy każdej jeździe */
  var pyGround=player.baseY!==undefined?player.baseY:groundY(player.x,player.z);
  (function(){
    var q=QUALITY[quality]||QUALITY.med;
    var texel=2*q.shadowExt/q.shadow;
    var fwd=_sunFwd.copy(sunDir).negate();
    var right=_sunRight.set(0,1,0).cross(fwd);
    if(right.lengthSq()<0.001)right.set(1,0,0);else right.normalize();
    var up2=_sunUp.copy(fwd).cross(right).normalize();
    var center=_sunCenter.set(player.x,pyGround,player.z);
    var rx=Math.round(center.dot(right)/texel)*texel-center.dot(right);
    var ry=Math.round(center.dot(up2)/texel)*texel-center.dot(up2);
    center.addScaledVector(right,rx).addScaledVector(up2,ry);
    sun.target.position.copy(center);
    sun.position.copy(center).addScaledVector(sunDir,330);
  })();
  _envTimer-=dt;
  var envKey2=Math.round(clock.hour*4)+"|"+Math.round(overcast*5)+"|"+
    Math.round(envState.night*5);
  if(_envTimer<=0||envKey2!==_envKey){
    _envKey=envKey2;_envTimer=6;
    var envSunDir=envState.night>0.6?
      new THREE.Vector3(-sunDir.x,Math.max(-elev,0.2),-0.4).normalize():sunDir;
    rebuildSkyEnv(top,mid,bot,envSunDir,
      new THREE.Color(0xfff0d0).lerp(new THREE.Color(0xff7a30),dusk),
      envState.night,overcast);
  }
  if("environmentIntensity" in scene)
    scene.environmentIntensity=0.22+day*0.78-overcast*0.18;
  sun.intensity=(0.38+day*2.35)*(1-overcast*0.62);
  sun.color.setHex(0xfff2dd).lerp(new THREE.Color(0xff8c42),dusk*0.85);
  if(envState.night>0.6){sun.intensity=0.22;sun.color.setHex(0x9db8dd);}
  hemi.intensity=0.34+day*0.72-overcast*0.15;
  hemi.color.copy(mid);hemi.groundColor.setHex(0x4a5a44).lerp(new THREE.Color(0x141a20),envState.night);
  renderer.toneMappingExposure=1.24-envState.night*0.16;
  if(bloomPass)bloomPass.strength=0.16+envState.night*0.5+dusk*0.12;
  /* fog */
  var fogNear=lerp(240,26,weather.fog),fogFar=lerp(1280,240,weather.fog);
  if(envState.night>0.5)fogFar*=0.75;
  if(window.__softwareGL)fogFar=Math.min(fogFar,850);
  scene.fog.near=fogNear;scene.fog.far=fogFar;
  scene.fog.color.copy(mid).lerp(bot,0.4);
  scene.background.copy(mid);
  /* lamps + windows at night */
  if(lampGlowMat)lampGlowMat.emissiveIntensity=envState.night*2.6;
  if(window.__neonMat){
    var flick=(Math.sin(performance.now()*0.02)>0.96)?0.25:1;
    window.__neonMat.emissiveIntensity=(0.35+envState.night*1.5)*flick;
    if(window.__neonGlow)window.__neonGlow.material.opacity=envState.night*0.4*flick;
  }
  if(lampPoolMat)lampPoolMat.opacity=envState.night*(0.27+wetness*0.22);
  for(var bm in buildingMats)buildingMats[bm].emissiveIntensity=envState.night*0.8;
  if(window.__groundMat)window.__groundMat.color.setScalar(lerp(1,0.34,envState.night));
  /* wet asphalt + puddle reflections */
  roadMat.roughness=lerp(0.94,0.44,wetness);
  roadMat.metalness=wetness*0.10;
  roadMat.envMapIntensity=0.28+wetness*0.95;
  roadMat.color.setScalar(lerp(1,0.62,wetness));
  puddleMat.opacity=wetness*0.88;
  puddleMat.color.copy(mid).lerp(new THREE.Color(0xffffff),0.25);
  puddleMat.envMapIntensity=1.0+envState.night*0.7;
  if(window.__waterMat){
    window.__waterMat.roughness=0.07+wetness*0.04+weather.rain*0.05;
    window.__waterMat.envMapIntensity=1.15+envState.night*0.5;
  }
  if(window.__stars)window.__stars.material.opacity=envState.night*(1-overcast*0.85)*0.9;
  /* rain particles around camera */
  rainPoints.material.opacity=weather.rain*0.75;
  rainPoints.visible=weather.rain>0.04;
  if(rainPoints.visible){
    var pos=rainGeo.attributes.position.array;
    for(var i=0;i<pos.length;i+=3){
      pos[i+1]-=dt*34;pos[i]+=dt*4.5;
      if(pos[i+1]<0){pos[i+1]=42;pos[i]=rand(-45,45);pos[i+2]=rand(-45,45);}
    }
    rainGeo.attributes.position.needsUpdate=true;
    rainPoints.position.set(camera.position.x,camera.position.y-6,camera.position.z);
  }
}

/* ---------- audio: prawdziwe sample (Freesound, kredyty w menu) ----------
   Silnik: trzy zapętlone nagrania R6 (wolne obroty BMW 320, środek
   z hamowni, góra BMW M3) miksowane wg obrotów, pitch z playbackRate,
   głośność i filtr wg obciążenia. Rozruch, pisk opon, strzały z wydechu
   i klakson też z nagrań — bez generatora tonów. */
var audioCtx=null,soundOn=true,masterGain=null,volumeLevel=0.8;
var eng={},noiseGain=null,rainGain=null,windGain=null,prevGas=0,popCooldown=0;
var audioBuffers={},engineStarted=false;
/* Sample osadzone w tym pliku (base64), dekodowane bez sieci. Wcześniej
   leżały w assets/audio/ i były pobierane fetchem — eksport na GitHub
   Pages gubił podfolder, fetch dostawał 404 i gra była niema. Teraz
   dźwięk jedzie razem z game.js, więc działa w artefakcie, na Pages
   i z pliku. */
var AUDIO_DATA={
  start:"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OjSdWIKB89BghnIPZh7EMdbj7o2IhK7k91a4upGj7hFxTp+MZdsiTY1be5dWJKKIGbyS9UXaCpQsluWikuWRaPJK2KTGUzcuKCo+jbGA6hi6I9oykKMdADJxYwIPMIETMQIwIRRXMJDlhh4CSUQmGHhxjhuYEBgUJFkRiRBE6MuWIqBtSBrlBiSIIemcUmOhmDLGCBmIOiygdBgYkViERHSIQcZdFFQVEL//+5LE1gPVAZM0DRhcQqqxJgGsIXnfJnTOl+0UbdZApT6ufXzG3WjTOWcqedZnX0KnStyY0boXwoKP4y6v/Q0AlSciTQCZEIkLkk+n0u8mRpIk//+9yHvSSQpIXIf0hN3PRPSRP/d/0XTSBEQInohdEhchEqYhBEEUKFNIRp9yaQiegBIRAi7/gkIUD+5Ek9JLou96aH9//6T2QOt5Ch+HBUxQLQsIQEwwDaoiC/QFDhYWSFdBrzOhgea52ZkYYUAwddBj0BmzBq3xwUQUenDkC1YyyEMOtiAIgWFFsRUMma7S7ouX1MIBR9gVpMNsRjjWmvPS8knpJ26TxE0iEI2BkAosi2RUESbZKs5/USIEiZNChQpMxizLbjloRSZpaf6sL5YEjXlaHKWtlMlIXe1WZb1UOaqz/G3Iry3LNRg1UooaRJNK57Qwal6FTX9ina3FpLSCRXXdG0xBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSxPMDm7GdJA3p"+
    "L8L5ryMJvSV5VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ9NXI1M+kyNXwaMzB7MKw8ZMHAWAgtBICLNLvNXS9dxnT3ISUQlFlE0lEi0IUJTpsFH0fCvXC7YGNkVSGsMJQluJibiFsi+kU4q0adRym8dpnGwc6AQpWwpYTbDiRqnXldtlvmycVef/ycUfC5qTiy4uLRO0i6JyyLVpEtVbMEi86J1o02kS1JPlOzuz5RqAUCgZBNSUs7U8bm4SEgZAcRZI3CTLnKtE698nFoJTINFFUXO7+tFMFg2//wUCFFUUKYJlN/9kkxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7ksScA9jBiuguvNMIAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=",
  idle:"SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYzLjE2LjEwMAAAAAAAAAAAAAAA//uQxAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAEIAAGwpgADBggLDhATFhgbHR8iJCcqLC8yNDc5Oz5BQ0ZIS05QU1VXWl1fYmRnamxvcXN2eXt+gYOGiIuOj5KVl5qdn6Kkp6qrrrGztrm7vsHDxsfKzc/S1dfa3d/i4+bp6+7x8/b5+/4AAAAATGF2YzYzLjI0AAAAAAAAAAAAAAAAJAW7AAAAAAABsKZvjoMcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//uQxAAAEzE5QBT3gANysepnNZAA2wFsFsE0IQhFU+XA0EMThyE4FsEIFwDVg2wHcAjAIwMYsbMNwBbAhhhlzQ9D0PLePWEgDUC4FwUE0NXq9DEMUCseave/9KUpSlH8e+//d+8ePHlKQIlL3hv3973vSlKUpSn/+b3ve9KUpr/0ve973vff9KUpSlL7//ve7x48iUpSlH7+OD4Ph9QIAgCFYPnygPn/y4IOy4Ph+oAAAAACBZISEJHocyzwOlBy0IDK5QeMWBGQLOyy5jCTAzDjiJQDlKhagowgRkHCGWaJwiQgoHkBKuYwYhWFrhAeDgXZY4prOhDKPJeRqgkKuZqMae2PuJA1I7Ulhhf73wbK2vU8LmKPkMzNHN1HVxmqksfy3T/Rd1OS+/T3YGsVcqlDfq0UBWs45anKvb/NTm8Mv/HPdNrmf6qbwq8pct6rWbue8LWFml33GZtYTFnHLDHeOOWdNZ7lcr0tLanvnrF2n+n5lf+3j9+Mff7zuG8cbu7dDq9exEZf//QqMvIHsAGcfHZKXGBxTRyaMlfAi6B7//uSxAqBmAmHSB2cAAsBsmkVrCV5SCAFUheMsHzK5yqMzHByzwITOXqTXMiVtId0NHbL3IYwI5yXCu4dbgq1ebHGQRlWF+HWVIztoGL9N3d2TRORRGJ5x50pDQVtPBfykdTfN44SPd6hls3r7eGOO9Zc/e9289Z54f/M/zx72zX725+dm3ves89/j/ec1rlrWfPm87VSxnzG5at7538alTCtnT2fu43rNWvZrdyrU3OSfspm+cy7f1+s+/q+b22GkAmEup7q5EIAv4VBifRaECBV7FmEMAcAhEDoqCA4yCMv6gAECxp5OdPUxGDpiXhG8IbRiWiEKZaNauF/rsUHZMsO1ZLlvGauooG1N85qMLQT0krO1qOBMiOBQMI22ERAJE3piu15MHgODB7I9VYmQkDG+e+ke9IgJ6Xm6VwSkgchlBuezmrDw7NF0asG0hVCLWyyaoo+nW8Q7A5CSKq5c2vdRRydCC7lBw04HoRskIFEqIy+CdvNev49R1bBgQA/PVgAAoSJ5ZZFMDmJllyhZwAKClJ/lQQiaI0FmlHU+yL4Hv/7ksQQgJhFm0zMPTaLCDMpZaYnQIFLBU4OO14geU0Ec1ChGRWMhEahpArfSsW+PJZm5JVlEIeTckwhqckL8YpMDsVitbRiEjK8ghNi2kiYltdba1JtlIiImIk8VGQRJYooMDUBAp0EZJylG0SBpQmSpoqe35exz9Ni0PaXYzwayDXnWeGep/znO6liSMVRvKOuzCJJuUMqeXqKiFiJWBOOElGkKMkJi+pnFGDcLQJ5cvK5N8FGgoQAyRjqQJDhQKZMKpiDBwCFg4II"+
    "gK5wYKMcFL7CQpYNcohEKPRBtRQgWQQzNAWBAUBBYaUgiQvBsENKGJJMub6LvpIV1OOjyquzdoMNwwyqH568rey95F+A8Gz4tVKVzKNbXRaCqJtHMLMpNqpUy/lUcESVyUcu5aT9iG4yT0Poz82lGIVavKrxVtZO0mlbi/F1PNqTBBq6OL8Qy1lBlbD7PIekdQysltolmBAUTmKA8hmXUEMhChPylbOMtethk+0qJBAAAFWCDgLBioiUCFsiLqoUjDGjA48WVULyNUGakIUWIFLviDgSlRL/+5LEFIGY0ZdNLCWdC0Ey6MGspfluiCBQ8ziNrQCEoUmOxpnTNFh1gi18TkrSSIbt2kh2/f6QLbXs0lxnNnEP3lY1HIu/zsSyxBtTl+WMLyi7aEJFYoEaNp6y7wUEN0xpdI8We1kySaK0bFTSvfTGb5pSUJ9WjSHeueMrrZCl2jy3RJ0eNQS69YTBeJE0kucxzDSFDuHmSQaHdWtNeTzhwsIYln0Jeqxj6fKlRvtyG+Lw81NsEg0JxUBoIAKKEkCHAHPgIFGihkAqIgsHBoYwgMQlTJFS2xwPKSTVKwiBQ9SguISQCI00ATlEBqx1gHSM4yHwQEIyi4SBEDIrmZmmKUAIgl8oeZPEWbYphF2kwx4JQ6mflMVYtO6NJALlQHi/rrTuF2X5M7dSzGpZTWCFo4mwBCK1Mw8v4oY960VHJLNUzSapLWzlLonirbuCedqG+vFp00Wygq0x+hnIqGYsTuHJZJN5GaKTna9IClzOC5kaBlIgFyqsp/JfWHwTQrVJTooQAACMR4mOMDRgyYAHNCFQBQpe4yYBiVZ0HBkEQLmk//uSxA+BmFmRSMzhLcsVMmkVl6cIoJk01UpSxBYtIEREKS5wKgkkCyvQHAIl1TAEv85ZfBXLzlUKVLNGpMlqMughrMQcuXSmXzznShy41DkZdCAIbqzj/1ICH22fJJMUnnzYU8ELuubNypXKWpldybDHSvWoOPpSczDVLQO6c76lnb1elGeygXkl0aCE4ZjdrOlBQkivF7FlJxTSzTbsFBYF2ZjYeXkJlrWKpLMCFjMXLolHwWwBHiHIDOiZJYCAyIc0h0ADBIyKwgEIsyI0h1cUGZCrwCHBRUYBMxQqgny6FSRCWFwBoxFQQEqTj5EorhNFVNKJAQzBULFwgiZsoz5xQ7EwnTvD8qM0OpUq9bIWrGQhCjLYwCEKxVpNUjNSMkgVOCppdE13qkLayMFjiiTRKybggJlTVD6mI88IOuUrlJC8Q0nyr1TZrqTo/m7NVapKeiH3kVSloERx1vQqOb8WG0Kd+CxFNQqHxE2J6W84MzSQIYrrwKSnUa7C7iAAABygiQ1lCBYADoThJ10QwcEimEqhE9ag4iHBQgQwmkMlif/7ksQSABbVh0isvNoKljFqZYYamTIGDFIj3BBTJhAkiSB6DokQTPjRL4MGBxSqDU1qMeYEXocxjCRDoN+zh+G2feMMqWCaQ7kUVj1fmKdjV0cuB5sMocOxtMFhYOeIMw4JAzSBKQROM45azlRjlZU7cVUn4xn5jUUmhEV61FLt/9to+5B2MCHNhZYbTz0cKOSa9rASECkk1baVLk5J4unydauoiclc2K6oAE1WALrCkIE2US0lWqqoBc4UEMHgtg8sHQW21TeazDMDqKlqlPo1JOrBomvq9cTC3wLLE5FVrCcVwcC8/J9x9NCsYOEVYXqEA1oOxSaWGyg847Hl5WnFGFymxeXKZNEB30qMRY0OmnGvRDGZvBclt9mJK6OQ5ms9qrn91M3PclGUhqqMbLNv08qP13y/CEaP6YTSCoHxiTyXlRmnqKVhgCfvU9UgAAxsOWAIRjBrFC4IJAW0NGmCWGLhASbohgBVwsiFTg58AjGiiuk2S0GUaAIKSkJ5CoIQSXtGjhZlZSt6gjAUtoQ6LzMnn2QOmptAMWaAzB8YYf//+5LEKgGWzZNKrKUaQtewqNWmG0iILleZINmUYPcA"+
    "shu7IT5rl0QwIhHQ2v2F3YkphkwVkrBJVxakHFvyl0rHLEpVkm86jYi4l3U3q72jQPpU41iWsYOlVlLHxD2haCNniIPWRZnFQ7B8ciQkFFqU5QtK/MjCsyIAq5ioHFEhAFSEZETBwCDdwuIYhaJICygEGAwMYkaIApIaYCY8CEPVMwNNQmGJAr+RLMIbUuWYkWxxQUlADQMvssC87IGCJzuMlgwB+2sRtcMZceLx5uspqPIScJASv3CUyUicWoWlp7JLPH3VbrsUXZFN69FTes041lTfv7O7bH/f/dKTfkEEs+UxeuZHQRC6DvuWixRmJF3SBTEi0naPL4fVDmEFhXYx8LNLf69J9DvPYJiyVZ5AAAFQhQrZmXEIC+C7lxohL8VSYIpusEuxLUiOkUs0lErGoi3IZWkPFVK2JqLJeMMTsZw0yvSuUzWDo+z2JxGnzlx4RSRowTJNJwBnAQQz1hzK72BQVBMgQtTLpKAhDtKVMuCiuKe1tndhQX5p4qPLrZ4n//uSxDoBlCF9USwlGIpuM6q1hKLYvbuYahu/Mt9W1RGPsZMzjERKvnFCNJTr0iA0HDDxdca6NbiMOVKFw+f3SXR6EBYSTgJa+qJKDLO1bk+lrKnYzKEAzqMRaim6pkhUwpQBfYcBC9ZrxvJBLTIfp1UKWHl+uq9FEXaVCgoDQ62FTCFAEy5Di0KidT3MytxIzc5b3oWGer1NxDHlpFKejVzZsxeME81tXXNcjk14WB/K8PbXDTNcXDntrXJR1kq8yNij/uzkNNPcTgWIhKE6XIjbiIOtDHrkS8pN+o1VOAwDZJjA41X4iIMcooBGTC4SXAsGJMNBEhC2AdKlanIWxM8QCAo+AwQMJAwZM2teCkMFVUMMYpR0DBL4W9GlCEGHkICgIRrKFSqBLj3DWVpLikO043SefwWSCpGzSGyRQzklDiCCEtKjXGnq9HszQVSiGKvW7s1w2tm5rP83Ye85Ln1rRVpzhWE4y5N17MnWuL7aUWj/d+D7dwfvVbj0XrNUU/xTJmscBEhRihLbFDk7yUjYkQHGcgt8jww5QAMIvlAAsP/7ksRiAZUJg0gMvNTKkLDplYeamSjmDkQAD9g57QBpy/IeQMdxsQgIMES74vZdiEI5QmKaR/OikU7AbpxIlxVY4C9pIwi+MisZTnlszw3THO3spkmcc6gTMcv0Qq/ZaF/62wtnuOue6GnnWXa0sr5E/3LYf397lFP2zTqc7FW+5XSlf+/OhmpAe78e1Hk8UmeIdi86SZ6CShxERb9KEAACpE9k8JMq1P4dEX9TCa6xuDC8ypWILHCg4LMsBEdoZQ43maeMgcWHYNFQgoiE5NoBHEgnOZDx+pHJGzAWDv02KI/kWwPElc6EvSAw2Q5lds14T3WBJCzpNCTUof0lT1SZFCUS+0XuN6ZCTsbvZjai7Pl7hM6t5bZ9Op767vEFooH991tXGZX7dnfPb55bAkkZT2rTU8NQOnIOfn0z7loHBk5VqAABJtKlwWSq5UVJDNERpLtrySSVhfVpb3O+/S7sF125mUCCiAkiHlGnOAeAkIykml9fA4rHqFzVhESexQIh6ix42DitxaKQi912Ta8RY3SoIqWW6Ta5eS7PjWZP6uz/+5LEggAUfZFMzDzUyk4yqumGGhnx9jy7/G3O0Xn/zXzLSyvf3sfv/dod6aWn9rlv7bGAnHjKGQ9hqkYjT25ZcYyU3RWFHkt1U1DxUSCBwC9gCK7aNKN4YMYmmsm+DDEmkUxlQ6VAsveH/NS2RENwzI0ImmDDoRM/TYL9IQJzuU05ma1aCINehprLjOg0l4o88DgNSkz8RspkhdqZcQ8F5YKJbH1EqrDZOoTKldumX+opRrVlNufOzLqYdv/kV1Qdc/Jmpn5rlzrauU8dtUYhW6804pvjSlE1DTNvRaaLp6uNBSqkzH+KXJ1yV7YGUQAAdCEfJwIGt8tKgUpW/S9n5MTy1qjykmlqANhZuw2SL0DAlzYw"+
    "n8p5ApdKwL6r7XLC2PssiLaRmQYh6VT9oxodjAwOidAuHpWhoV0jbDlkbbdT1ldVmHEbz146srWFd3mrUi/abeDmEohHalUmHMyF7k3061Os9EdGYUJkstWSJur6k1QiTCwQIJC4gPO9qZkUmf+fWdKDAAAC+YFRWSrwLpLzuGrlCUxdkANC7afEeT+U//uSxKyAFIlxSgww2kphraolhhbhk8CrWrpuIMAgRUM6SRTFE1nHllhk9trryQu+wQerFQPfM9pHjZ8yJY7HnNHpm+fq/c2td5e+p2PLmRybosdpBQ635jsp5zTU7X3aaCx5trlsSL2tvlNpCO/Nuy2wvsaz/54Yvnzp2ZtoO2RrMSZq73B++nWblGlBDNa0opbduStypt9pAEGbisrUpDCBELKgsmQmGNip4RDwxQYUKLDAwumcAQQqxC4UHJjMjQQOMKZASlgb7CTgeCCgNFZgyhoYkRZYYvFNxn7UWAxtbCCWFtu+TWlLYLfSJ34FYysNHQMk9YXm6lQ+PD94uq2154hOrzBsqupF32TmCY0XOrKSv/C5y+GqsxjHicd7RIoR+iRTjvip5yqUU2GrKsgjBzHGdjEGag6MlISfkdEtNOMR0EaPmMFpwJIidRjn8575F9xsf/d5eRZIAABlwjBO4VGsRHwxpDErUCEIGHMqckqGSISWVAojtpaiVkTwSBMUuSUcJUlGF0SxWMLHRQUTX67iTTsRR9Zc58NxigUi8//7ksTUgRP1h1EsMNcDBTPo1aYbULpNjeyO0zDpx4YOlsMSV94xffWQyyxVpXRAjgMs8iDHGL5BK88k4zUh1C918lkqpoPUblHiaYr0xKC8bQwb6T2FQ9wtskrF3rz7I9Vo56pBiNBJxptI5cjpZoUChCcWaIyIjexGS8sL7F7+50EaqgCBwYGgEIyghsELCI0vsEogQIwhjUfWGA2KggAKNJg3DASqrQzEwwgzwmOMs46hQ2MYFLTMEh1XSmhNCjmNLOirtxY0wliLvLxXs4jMa6Mq5nRae7dtzIBOQgIwhgyBiUhJGpSbmmlgbmSMuHIqLK8vpXuXUXwlhBa06WFwH1aqFtgx05NGVFvcGYB99PiieqYINHuUsgrtmYzL0QXJ5w6oY4YI1CuNzoBIObs3A20VWQrzzxkKJlyMUxTNjiIMqJyD6mNPZR5vbnjS25iiAE/xB7BkwCJTWCyZvBltRU0rJMBMeOMMJXgR8PdsNJFB6M30xcQGDIwByqK6yEji3glaFGUui2ycRmMDRIWHdpL0dDVGoAmHMQRWcJVNRyP/+5LE6oCW1Y1LLBk9Czgy6JWWJ1CNPWknlWRsQSsJXK87BW6yuYmWlQqaoD7kFs5LSkfwwVVZrlvbMKLW3nObSaqzDBB0KmX0vVnyPpoHuJWC0v0y3VZT9dHq6FLHy6e0hVKo0llQ8SvewjYbWSXQeO/oUsG3IFUwuiJVz0BTUV5NMIkaReOI/qupOE0UI2MRpw1kgAYYJoETAgoOsSDDIwwc02xkN7WdAwQo5TE/jGrIXgIxdgRoOKC7hDBRYSUAQJxuxGhAFL0lDHmPqULTUHbGjyxx/XKcptp6SKJIwvZDb8y5vWcvSwduedO/GMacA8YFHOaKCMFAAM6XbPJyPKSoVZZKYNppS8sCjB/u/nk8pn/nyTwR47uPTYmrfYSirSMyxVeGMvP/zSaJ3+fmvJJeVEnfrKwGRltCQSWpEtNWLe0idsGISUWt6C4Yif0FAEzESj8LpHGiI30EoidUqNFVAcYkKHhwnIGg74MdMtQxa07A8IxlzP+BAZmFmSQMukgIXJGhzlMMRULKDRb9qJPqPFLRRFTDh1Ytx/rRbxeq//uSxO6BmNmVRCyxPAMTs6jlnCW4vLiUCPCcrQWJqYOgaBoKyauCYLzsKC0XC0BvhwXJC+TSYhlo2Ws+QmolRnZS1QvhVeGNrbNSGJOQPgqs9lC5LzQoUMI6yqNxwP9y8JaUyKi/bXFM"+
    "tuayEsh3HrElFl4rKIRTBsg6goAcBgKPkAWFQoZeOVpqA0fP4KTyBCXwvWEvLGoIkSRIsYMwFxLTwguRHlFxgcjwChyPxcR2SEkj6JTMQDAg2kBgzQYMmh8ZiMNcp/i65gOIAp9F7Q5UBRptJJwMuvaWNVgW1AzVLrQH6hSolhWtRt3I2zaBV+34EgWWW5uME7KQmTS6JWKmqWuWbX1b/c5zYQpJJO1P39//6U9d3ov8/+Yn/fS3pOdaPpIf0/2H9NJC9DiJZ/5DT3Ju//BY6QNoEL0JYqHkDkPc9lvv+et6f6T1gABpoCARMw7DaUOAQVZIuwoUbzA+WEUGAgaxgVRLEoALEMx0pGecTLhUoChqaAsczugVoDRSocEMBzigwONMpIQEIQrRUyZQZI9IpanyoWt9CpR5Yf/7ksTvAZpdj0QssTpK1rLpZawluFlcUT1T7LuMLfhfbYGKUCuGyxVt5VSR+PUhYHMtHKori88JCpTGvXuedjuObt25XS6vfV/C8tWBOgxtRrV+t9AqgcQqUL3e1iqNiKKDjEyVcsyeNmkJLNpefQx/t8AMHkcdLr4cRzRLu6B7YpG0QQIDwOZNggAwjzCRco0qT0Nro82k3peq6JKVBAAABORuGPax9nQjMHTC44VBaCJCLDgoJPmAi8KfLW29U1eZQxHVNBqsSc5Xa58XEEdlgUE0sRCAfLhsJMExETESIXeQIzqZUULoiMVmko1a8tLEFJGz6ci5Dp+9Ydh85uzSd7807STRp7737/U7I88DEyv/U12V6pT+j2y/uN7mTin1oQFVlsi2tCoOrnZbuNiy3F4WTCqx6cOnlb3ZvnCCnYoVCAAACB+oclQZqQaF+BAYBPiAMYQie06Dn5hk5kBZVMJgl1QAXMO0OKgMswHSBpVIhdrMM4UNJVMqbAB1FwTI0wNWimRpYTfAAzcMOWgPCEkUGYLfYmm6p22JJFKB3n3/+5LE8QAbiZ9CrLE8gpgxqvWWJknUBTwTAAg1QJwOMsdlqQ22awQ5aqE+3F/X09vvgaGXhh5jjL6ZyosjfgKsVgNj3AvKpqvLTJafwTgSojH4+hKCK/D7Nh7kGpWEFCLMsnLh1HAUCudsUMTyXj0vF1INbr7RiZLClKnSTda7Dp8aqGBGcIy6pKIKwgmB2DUfR1EJO6aGSw1Jq84+DtzG45bhWLoOmKL4ZgjCE1NjEEDMjKREaAkaQsAgMAjkSxiMjhyihk0qUBkAGsEZJommkCLAgG0z2AkkzdAVwZag4p0sCuQMCCAE4GW2ywaLz2l7wEJBxI9qVJOr8jc0no0t/iYcAJ8qnW2/TKH4txmUtUjEBPxPs2lLy/E6aMKYrSWnJHVvxZNYbEAGRdwkF0uQqI+hRdCIXvf0CaSTugQ/oXiLoHI0HEaBNyF6LvTTmmgek5dEkjQOR9NEFd6n6RERuTJX8oitJPoTgJitEyGHqI1ECA2ITkeQve5rpIE3Jve79JUZAAAAkYTEiIgJS8IQ4ITEFlDFyCwUWS8QyFdCPlpK//uSxPYBHqmhPQ1hk0NcM6jFnCZopEFFUdoFgAcVMBFq2CGhFIIUYyQiAbC7IG0ipJweCEmoqyhUioVMi8p1UsQy/IdOhrQ8VUj+aXr79em8sss3kmfSySzRjwfPXzyfv/L/Ep/eOj2juIXn6t6My263b1cg8bHB4uNDo+N8OB4eN4dHDiBQABNpgMNBBMNA3Glgsp6caGBqMJihZpCiKAjKiAjcByQHKDGgkzTEnxIWIUQcNT7MaDKAhCZM+dS6qDA0QBDdnhCLeUlRgpMTGENExDFigSCTOBIUmFv80IGglqo8MkTMZIFiJiSZoXZVj6JOV4ZLQDCQ5YXCyuevIcvL/dKxXulY4ujiNw4HRxKxr7tqLJWtbt1M6V6vZpv+i6XOJJdJN6L9F3ve86K/zop4r544eO/85+ePHOd5w//z5/nAL/dxQfOmz3OnTpw4cFYp4oFH589wEAQ9xXzp"+
    "07z5w6pIAAAppb4QtATUTQq0m2l2hxTKRuROCED0jFFkhE0OEDnjSECDT1VLLmDcGVmwWIojMRDN2MoxgA4xShaF8v/7ksTWARQVbVEsPLODMzBohaenGF3J6MDS0VwuxIdUjLlDWf5OejLInCQnIhrNeBpcFPq2jV3UZLLIbadG6IMGA2a+iQAoExAYVCzso+SAk2qLNYhQ1csdpxby1L3BPOkjRQg1GyrmzLOTXb+s0hgriBReSUZ3GB+RB5owaXrL2kJKKnSglCbWmZhQLqMONtxDYZKqE001ZxybHvMbnbRQABisgKhQsNYkhOFRLmqDl128Y3MsUm0nobbEgAkwA2ZIqxJ0CO7XlAKdMVPVOddKkBGGAou4ajN1NUDDQrhxpcjcGSXaSmuypwYvEH+EgfGhK9BxGhcjQJOd3dF+i7kKLu6Saf6Dp9NLoun0/00ndJNB3oO9En3SQ/yMyzd/jKr2On6rPaSPv70PEz+h7xZEiQ9D+/okfPTGrYqUtzxMnysqIgtbtgQACFkpgAIJIGcTBV4mKMHRw6ZMqZRiZGKVbBgBwNAQ0dcIYxcaZguc4hQxCg2Ls3dc07gyR43B81hPoA3I4pCEsBCJhUK4kOI/YwBC4RvY0IIAhcuFyVG3IWn/+5LE5YGZGY1IrGUvgpwuaa2sJXjBoBCVZJCLxVjdtbGM0DGGImQ1SYTBHnWGoGIvtJptKG8YBohq0M6Gf9qdNbc7VivVjU67tq7tf680dD0M//681d12t27anSs/7v9qa3fdqzq9WdX/tf7o4z77X+1Kx13X/a1e1q5rVzo31f+1q/rzS0rxImgTYkiGNH6HtLS0tLR0OaF5oQ9o/aP15oNDP9TnBSg4OGAKYgwsQEjAI4EOniyIANQZZsXiWmjkPBAIkLrmtGVUzIAHkn4L+p1GQeleW5QQmICXIC4DMZYswiQQWChMAIlRiAtuI/DF5RQ35oOmZCW18jmdiNJWvGBNn4hSFSPpmJzfTvX0Nm/Y8WMEv5+Dtr/ob23dzf3w5vtc0MQX8xAPO4/nG1F3/psfHL1GDuftp6xW3LN/eSZaR9LSIrsqyJgDB/KU8kdjqgQPAmNikCr4qqzSDS6pWlMEkChchLAk0xmzNAAg5EYjIY4p1QBwRcMRaFiA4ADhLOr855gIOl8MqEqAUbAiCpwIW/bVA5ZKMDGoCW5GOiEA//uSxPQBHNGXQK1h8sLELimVl5sROWXZZx8EoAmUwWfLMowNQTxEzvJzSNI0pp+iUWbUk/RqKRcj5HvEVKcDt2O9WNSuV3599qVitavO9lmePO0/yP5FUp5ZJ3svevnvnU7H3z2V9P5GJ6wyMrtqdyM6PRneTyvZp2ORjmes8kzFNOr5mViVssp/TsLL0f5pGdhZGCV5/M+8sk003/fy/zEQEMEKSRQ2CDK7C51AxABRRKxuA1wSEyUekFlBkCN6ZcIYKmexkoqOiZazJgEjBTC4aVQEAx1t3bWI/rNWqyNd0hcuQyCGcobwaM3OOty4UKGC5cuYnKZ40KA3eJzQeGeO6jdsLPVVVH+p1qFz0SXc9Lp//o3pIeiO5r9VabuEtJat+e0+4pBgjCuPMdxoxrzl5LKSYRJsRRGsLrx6CcRlgRNp1vJVgAAAIDrx81oKMgIDEBgxkBBoSLBoIDAqFGKGRsawZ4PhQCMATKAXJGxSqhimZgAJvDxizwR6MWAMqVCAZqFKjRnu5qBYQVGipiygUADQFVcIKDIAYOGBFKxKNP/7ksTugZt1mUItZenClzCqMYSjWKqKqqclYEIJKrKNuQqsVgVYvgwZx1GaIyCfjPEaHWGkHSM0RsZx1EbyIRiKMKR49CoexYWFpYWZZLCwepaRCKRf/I3x6Svx6SwtysepWWlce5ZLCse5WWFcrKh6lRYVj0LR6ZZlo9CsXS0esqi6VlhYVj1lZZlY9Soe/yuWlnysHDgDexAxIwkonLyU8eOBSoGqb9LUxgVzITVjpdgV"+
    "lPZNJH0VBT5BAKFiFzYF6CxjKngcR/UCK1os1VrC7giB4VlkRoh9WDsDZpYvHM9AWfmbI7JFlkNM1RMYFym0M70SEsztqtAO1q0zO168/WrDse4zs5H8mTWTX2rfjMOFCMutgp98a0LLee1d0iBKXdEw5K9kg1f5ijDEpwkkcQAY4kIXhJKwgRHzDw8ji9IvHQSaGjhhoBeYyamPDBCDmPgxhhGChsWaARMpJGJA4oXCqOaJoYeObtEcE6FyZh0ZhgBjRgIamoDGHAhYuZJQFoJnUYoXMgNNeWFXZWvDBiCUw4AFDCEsLAhQKYsCRAT/+5LE9AGbWY9DDemrwrwpqaWWGuFUAmKvh8UjlEEPQwqmOACwNCOiViwwQiUXTdB1Y2mkj8mi6w3AMpNQexpNauCHB+hMn8rB+ujvXlOqilfKppQ5+hr14fc3VJhPETNJLI0SSSvfJMvqlokaJH0j1DnilaF6SVUPGhUPUPaVM9eyP0OeKRDl94+kO08ztmXidF/mek5PB8qlQh7Sq1SqXy8q3x5r68ePUipeKWYMxD37yZpfTKo+i/TKuSdfllkev/5JyAbABRlaSJiRgYMLxlzQwM3hgQ6CZCAtcwpIwx0gUamKVmEaCbrOhUZW0EDCg4KDZ0karpTpWxnSCsYV0mOgnTGXym+rtnMadCMPl9A67OYxG3RECJIPfi4kRIUw+5D0CXTT6JD+/ok3JJcW/Qfpv6PpO/Rf9zv3P6Tun/0+9NJz//3d/6PvTeh6NH3/oul0Tun0KT3v6X7/zcTJ+43L0eoLyB1mlw8CAAAABgDMspDDKM0Ys5ONRQBMbuMVGBrQZcguI1iNZKNRNdrLhkQOIZlCRVUziMxCLUEglpBU//uSxPWB4amfPg3p7cKbLemVrKV4JuVNmkiA1BgCTPlU0FjVb18+eGzIPQOQNQWJSG2+eKZ40PF551IrFZ2rulYrVe7V7tr7v/taFzPfJ37+Tyv42Mx8cO40fxw8aMDg0P8aNq+nd9CLdN8IA5FPvVluiNqd0rqFgGYLcIM+bsA5w7oGnIOIjmYTkAQsDUBgUFiYEDjjWkzJMjWrDdnhEtN2LNO6CoQCpz+pjF6QODOMzPRHOMzEoTYFMrg2ETlKA+JsFqcpMgREus2yziFEDKl2QglCpCkgFWT6dUaUboE5kVo0XVRWoS6oQLGHxonWoqOhdR1o1RupGYy6MaoaB03U+iof90o174UcbjDpRr4x/nRT/z586mk5J7nOcjd0H4H8D0+mmiRPS6aNA5yLpPcmJUKFG9MXRCEPiwnRpvRJB5AiSESYgRdIPCUSuRoXuTBJ4lFhC5AkiDyMPu6NPu6aEAAJsIxpxQcMbVBsvEKAix4YKiaAqQw00ByYxE0xywAiAXgAUMoA2IHLssJKhLgaOT5ASxYKYQpmPSbAkpihVP/7ksTiARRVd09sPLVDhDIoQaymcEPMccwmYCeKF4YzxDGloHKhxh8xDGQ58hypmUj8sHQ1TyKad5O979STd++/nfTtHfeaWTzzSSfyvfLNJ/5/55Hz2byyyS9697+RmYfN9Z1f9raqX9cYanWa2bXD6ba/OPrKtUNsY9aUsqVU9VPfef9TTr52Tyvnr/vpJfLL/P3qALgCwL0r8JAkCBawvqSMjSphxDGJv1g8cRqoNGrWF+DRmPBALDHEoeLICUALJqhGPOaAyrQYUY6IOrLmt6yxdzdXaXkh2AIbd26pUP4wiK07/r3StAx7TFNpPFom0+JrvaQ3jTHwcB8okeEr5TqVUToe+X2mdUnlO976Z+UaqXlXL3rxfklcIxd3Rpu/e5yJMiOgcSnkf6I4SOTT6DbMBMzsLhDJ/yznyp/MuObOOmTZrOciKTRXcmVOHslMdHxSOVZ6h8MG7KZ+YP5p2F56P+kLCoDjGdBgiJxplF1gOkPpHisp9ZAUfRUM59IAxBS04FFMXA+Th4ovcBnl6lpxwRTpMZ/EgkgUgX/HiZP/+5LE5oGX"+
    "9ZVIrWXlwzuxKNWXp4kkAvBNheCn3/f9eT/ryf5e8lXq/7/ydknF+Hg8LB4PCwsLh9yNwcSQogP7gORo03vTcjSS//TQuc/v7um/9NB3d/7kL0//H/GRgfx2O+Gw3DA2GfwoM+FjBo8Px44O8eOGxo8PDMcOEI9DdHEZPmeGrSMMHMGGLoAAiFhBhxgNKAgQFw4jIkgkygMxggSGpVjJ8BKTkDAhECkIVJrVCFiMgAijcASN0LfspGRMoRLTbBUiycBLtWW3rkF/oDgdTqDy/kqWpKDwT1p+fnSwTx0BrHEvOjNGuPD0eDozQ0M5kejpGozk9cvXJSouMYV8S8+XTAugmFDPT2FdBCdHbbNbm5dZ/Njhe++vQsXdt9Mce3ttBBeW6rO+DVp1iaCD1NUxZK8ZWLa0rBUVRKjhjWrICmviLBYQIIl6yGCYZmKOYQkAAACZwCgt5DEsFFnQUuYwxjnigwKcT6Oc9urQBq7PgV8vQ10LKDqBigcBgJmUtEsGXwj8HAaAiiArA5EbYKzVjb7LnROns4OjG3rj//uQxOWDlKGFSgykusNkM+jJrDJYD0tXZk5cMuC9lZPDhoLhSMjxQ8U0xZq/LDuzkJBWTkiMUoUSFyXTR8jc7oEKVevd+N1P1/aByfSS6FJJxM/u6f7+9NAncy+/ayB4wWFeQqFlYRNlCoq8SFIgJUkaBCRA2SER1JxChJEQAgXcRI3EPd0/3/pEiAkoBk6RrAxp15kABsxYwKU2Bw0zwoKFDo9gikFRYQBMoACoEwIsIpFfgr9VRRoZqa6n8IyFVUJSpyYAhFgqE1BCAKwqxqNqxqwGBRWBFWD4N9nT4vg+DO0QnwZ0zhAuSSWS+u9/PfySv4/7/P7J5NJn/9p0Zo41Q/QRgUCk6f4c//Td0aHp84KPzvPc/+cPH/zxwUCr/87///xWd4oOc+K+kn3HBQeOHj35znzn586d58+eFR7nT4oSQJ8OJJvchd0Tk0Xf/0oKAAAFncxsVFRGSgWaI6BRhnlyAqUCQ0OhhDNLS5LjpeCB4OEBTylghCHAnDfxAggekkFRorcQQvOyZk7gPguoZPVCoUhfvLKq15eezKRS//uSxOyBGC2fTyzhK8MhsGklrCX4zylGaSM8zzpt4iHk7w8CAsjeJxGJ0YjQCBCJumkiQOe/u5EeQOTR59WQQqd/Z1Byb2o4nw+miFkzvRI0RAkSoj3STRJI00SFD+hemjQoEDncjRpnUCEj7kfc8UAQ4UoUCafFAocgciOIOjRAQge/9JB3If/3FqABc4Ouj8WGPqWFJUrXHQDp1+ll0mFpCNAAODm0xgG/hfohQkKhG8pa5rCujGZ7WNprLUQEFDodX5BaGIZeE18kmQFlmD8PJEHUdT0wJwWxoJyYtIzxhCPi6ZMmZJwTikfLRWtGfqwGkfsrO8Kjv2YIok3oT3e5yaFJ6JJ6I+minkcjCUY2pFRaW7X/v9aU45rEEn+WsLNLTisst/JpNOY/lioVHjcC2zK3gJS9aGhVD0bjLTVpAzMLAgWYkJAQGTYEYwJGYVMiwFiI6Kx4IFwMFJKGIAhhaCFAUuoYUFmWE5gqAZdhvFpylgsDLBJKzwMWBGS0holNqFRVGk2FkpykWaTAiRK0QhZtG4RtsydScraIT1nkQv/7ksTuARiFn08svTaC0jBqJYYm0fl1Bzq0nQvXTUcauOHk4N9WO+1q1Wn2R3Vx8NbU7alcfavdOle1d266Zddqa/1a7dNSZ/72eZN+V70zJJ5f372SWT96+mfzv3iomlfPHykVMj58/Ur2ZSvn08rx69maH756/keSP52R8i5Fd5mOV4+ZXTW9keSP5ZppJX/n//85qlmMEGiK2rWTcC6RmmggYzUwuOYAwqwbgwWHIdDASIBiBwL0mCCglMFI4qDMiFHAudXMbMLTCdfxFgMAmIQBTaZwYAigY1QK5Vwkgvx0GdOqvhMcUUXgFVqJvg+b4K4UXjVE+Lo0cYZw"+
    "+NAzSgfdyH6feioIMfeMv0Kj54+KxUjAAl0k3oEaN3d+kgRueH0bugcm9N6X/TE6H973PQpo0AjS6F/ek5JCiSQ9J/SE3RvTSRvQJvQIHJCzxYEBIjE7nJCN6fEj3IhIjEbv+mge56ff3uSVBA99fsukDhofpGoBmrIZs6QOQMG3q3KDOiKOTSEJj6syAC7g4ZeFcqixdwkCqUaFGU2k37r7vzD/+5LE+APcVZtCDeXxA1KzaMGcJmgC/33RiURdFQFgTOo26D67emC35mnzYcUGywJDgV5YZKm6NXRSN7HD9c+bTcj51GQof0kSJG5H55uGmXWluL+qmmmTZd6mJHMwxCz23Ud9Ox0TZyC83FVwQ9VM21lOQDwhJLD2FR2POpLLwGC81JLPsfGAA0WMOGLBExJBKwtcYIGVgiYIlaakANKgguZQUZ5m5JnhRsgBij5xipsxZWzGRYwLgxyjAE6LU4RVRUCBOSqsEpctyzWoKgCi1VFOEVIPcpyXKVhU4UaVjg9yl3Nkacu5d/rsaV8mk8n/5N8kf36D419A2jaoRCIHOFxEgEibkkuk5P//nfzoq/OCoVHDpw5xWePc9zh/nDnOnQ6f/PHP03dN7k//0nIv00aBD0SJEgDjnh1G8sGthR+zcxUcq6MYXNXA9Zs+zhs4ugwaEzRI34pACPVyAgcQ0at2El0vhtQBoRgmgVNAbGZEOdQuY0agUmCgibzglgBfYzURMnFwqIAUGMaFiERMRRAMgmDHxgAAXWLACEASBSX6//uSxOKDlOl9TiwlGoMvMOiBrCZpsIGD0l0v37ZoQgxdugVgCoAjMYADrdfpVRrB8ypgHKKU/DnBzjYmlTJLjQNswDYJSbCKI9Hmkj0a9RasTaJZy9Gixv5HzpXSMsr1+9fdTPu8fKSWSWZ+vmEj530s8yqVEsj18frIfqaNJ9O+lndvJX8yJfyvVe/ZOzu5nrW1MRpKx9M9Z2ZhLSZ+7NibUyebVYhqQcpYyfmjrY3WQYAhA/3FEvFcn3GaHH33LU4SEAgXwDgS5EcSEz5oKrVNZl2AIoY1VqmS0Uxww6rgscxnT0gMSaYjqoopGMD2BvCZIggYxQbKMElHuKCYRh8T5VmIqHpjvZTDVSkekDNpefr8s6kUjx+v9TfvZnkkv72d5J1UvtM73qXyTv5+8l77/HjuNH+PGB0fh0PjMeieXPrYqopigksptmTIyEIypGhwYPHRg0Pj40dDwwYHA8PD41UQAAAAABq4MzAyN6VSmD1QWxoSLBrfp9zL/rXZUmI5DKlNUG4OchTdAOldSLXZfA7kwY2dlv08HoUQmSESJP/7ksTvgZ/dl0ANbe9KhbCp5YeWcAkIkQmRowTEKAEHpkLiRzkDkCSaNGiP96Hof3OcmjRn8jCG896iXn6SQjdk8ldX/Hjfd6tsnRvSnsujkK6EMljoFmcIMEmnmVXg4AFD/qEuf8EgAWSGvRoxQCQGxVAqmZI8ATBkbgl6MXCNz9Ad4GhmHGbLxhxGF6Y3JvVAEc0YzYQC6JuenG6AIjw5AdQlwc6Ij4EoDYnPUKBjGKgVlhKOYYb+ITy47SwcK3sWYrFDDCSpSdL4LyiA9aGjmfE8LAQ5D3osR9iunETI+xAefp/H8aSZTSua/1a1mirXRRoieabmmjf5lcrGt2Tp12pW927VrUfR/n6rmrpqRoezPn6GPXimnfnw9VR4KdTHf1I+ePfps27w5udmtuL8QY4qUbmzq3Fz1pRxc+jHxtGOj3kppo2V4ijDRMhpoowEWEETb99JN5Z55Xz95NPPOjcZDRgQozM+AFTy/lOgQYN+k1XjBePMEaULAIyWNAhQE/QDBACj5qPhUEaXNXMKFqxGUCo2NBOUMljQI0uFQfX/+5LE5YESAX9VjCS3C+q0KFmsvXhWUbNACbE9GyASGnzRE8TfTAn5oAEybGymEwaaaTJpJv9Mc0TTN1WO3StdtbUr2tr7WrlYr+67qaWZ/PLP"+
    "L+98872X+Sb/+d7N3n8jtr7V+1tX//7X3Sua3famv926av+re6VrU7dtbp27a+76t/V371HIl4+8rz+dFfzTeXvfPN/KEIdmeDGiDkzY0RJwTFCwASNcWHkhhwRjiworMk6M0WNUaJHQLCAINfCpsyZMXLG2fBC0kJBzxdo6uLKkQRlv0Di0bQy3CjSphZ6ZJb1RF/39ZJcpGRuGuhFWTKXM6VLEltrfS8fGni0WcR8aenaRJWdRWluxJ2IEf+Kwe/jwIdyA8iJALFZ8FUaSZOSEBA91/S+lOKI0WrJGCk8n6mHxgpkMLFBSPyMc0YuUzUcPFIedHNHcqwCA+ajAMCuQfGip2jHRI00kkT0B9AAxCKuTOSQc6khQEp//9B3d1QBNq1U1Mi1LkhYamiHRFEMqAPspLpsKXaARMuT6JRDAzEJTzK2Wg4qmSetIDjkz//uSxOaDmD2LRg1l58NuM6jFrCZoFrAGQoEcMEYhsGMq35PVKQ0xFSJkvzDqU7Q0qowjaHpMV7Kqf2h++69NM8a3vkeSPnz+Z9HZFQzr2ZUGB0dHxo2Pjo2PjA9DgwZw4OGjqZndltOc6y850I6JR2U6KUoIZTuGBhGCBTg5SPrSEXaXcJGU4/QMCDoM25lhOHBBJOZIyWnNQeAjMDM0B4FDLlMGDJhpiWrLNAQIhChQGUOZExRQKyZUhlilgtCYioWmLAqyU6SstJrysROchKTqQqIBVmNwXa3GNttQRhuCbEaSbTlW0l/fg5WCDoPZU3e7TNnTEgkQCVCJxdyAQCVG7kKFJIkQPRoknpHESEje9NNIQIHvQIXOeiST6T0+/o3iEWchc5A9JND0nkqSF3ITpKmSuTQpPchQpPPvQkrkDkv0biEkITqFA7pIxQkk9AkmjehcmjRv6SBL9yoQAMnHQDojQVBVwMHDKAQMbIwMZOsYuiDqhlUsiAsgBUcw4CXNlE60RvI+JmLgFkyigFGDoTDKJZzdHLA5KwFlTVQXYf/7ksTeAZRdjU4sPLUbUTKo4ayluH6LJryg5TVhamcQRQacOjNNR2Xuu5K5IIxhwKcXxHN34GkIuYptKc75CdrymL89O8+1W+QxVqY7jykQ98qmjki6HPH075VqUwfLO0zoZOrkXJN3k07IxOu8YJ379YtXj6jQjkTztYlQ530KkpEpma22aVtKVP8/xgp3VSuVOkoOk//2jSJoGUxkhf6iwFVKYwShOUzSwfjImmyEjR29NuSgAgEMVFZQOPUxU0TgNIcEDIpiRqr2FjCEHN3U8XNZYgFNQNE0v0IwxIUGhsJCqTYNowDQJcY6blIGYZYVUOpVNCrU7S8UhtIY/mVZAUNneySvpGlflfvkNldq5q7tr7U1O2pWumuZ//K9efyTSyST/lSsrlShbLlJfyxcaZfGpXR01VjNGfdTtJhimUc80WHsiuz3G43iEsIY3LDQqWG0pK8oXlS2XlYQAIFXsaPM0cDcFpQhkOFAoSqapEZzHHLtsCEIxjGGMOs9GUKhgSow0DQgfgYRNscaMGAWrICSIBmDVH4ctZzkjAzkqxP/+5LE6IMclZFGrL2aypyyacmXnnAEYAjR9BGVmLKfdFdgCbDMXJco0xto5NPE0mpkfO8TCIleeSWc0Hj99M8etfV5vtTUrFe6ampqa+1NfTTSQdPu7/3fppAg5N6FH/3IDnSIO5NER9M+ff+lzx5yfRoUkbn/uR/kCNNJ6N7knJJoUSaNLp/vJ0CFJAg6TiNG7pvS/Scdsam4PhEjV2wOSICQwmsiYG8iN8H0qaBlC7TeRJHzKYC4RKUAQwsgbgSmJohkgxlBBcM6kFMYGJlgFihAY7jdoCCw8SQrac0lpi94vEWyL0XiOBInN2VTf4wSeKggD1DyxFhEmI+V49maH7xenkmO6Z4+nRI0Ys/iITJu/Ro0v0+Jv+k/pOTQpJuSciQoHppIEaXRiv6clPZYKazIzO7Kzt3yoyKbn952BecoHzJkqK6O"+
    "SFfLFLw5VHjgrltYVs5yoMKQ1TiAjOhkCghA+I0IGhxkRggQgZeaA0quo0gILAIZrA1yzytExxzNbgwwzCMAzESvFMAhXEA6pVVUw2Ds0YMkqXaaugJfYu2R//uSxOkBmMWXSKy9OoMQL2jBl6dJBIqUMaVUfdRtmipI05bAXJfWAWhNWg9lreUzLf+n/poQ50Lk3poXJAqH0g6Qkj0+5NF0jiPoOl0f70KT/+iR9NJGkmIXJpcQCJznIUk+mmhIXnk+hSIESXRIkR/okaB6TyRE8iRIUB9JEf70kKR/o0LnJ9H3ue8lcmkhSf/3INdYINELQ9oaKIyEBLAo+EtBHwQsZYhFKb2RA+YiBiIFbIVLMUQRCmKyFejeFLrhLZwKhS3M4YU4jJqwEVXeuwiuu4JiFVGsiFKK6zV2UFA2ZtG4oqJNLtSYjZMDAHoUkINgwhQB1yNAjekCiJNwMpdAhRI0w+kkkk5MQCbpfvcSnkD/vmZvftXpwUQh0kv0000D0DnO6LpoCTv5EhQu/S7kTxMhQ9NP9NPpCFyJGjRPJDpMSI0gPTTQcgIDyJEmTkj0KXTe5P9JP9MQAAGdPAZ4ZIkadMYMMRLE7jFhhKYZNafDGYVOECDFCgMiXeFBRpgphQgGEiM8a2MXYIhJixSE5CY2UyIQ2QsKBV2gUP/7ksTqA5ilj0gNZS3DK7OoxZwmWKXUSWLsrNbgYQKhTGl2NxRXbMXYbYcI9BstbUXQep0XpWn0fJunA6N1WOmo+DGkmkfSSol88/eoorALgYjccyUDCSVbRwUHfz3FDnfvQIP0P73O/6N4L9yXT6aNGL9Lo0aT3973PSTTRokkb0+mjEDndF3IXIXkyNJ70kxUgRE6b+5CmhTca6iZQGDFQCHL2YChmikAn7KAbCUyABgmemUBLXQiNWCMUYMERU0EgxgxZh0YOGrsRMRRGg4iBFk4FLXU19K5E9PZRhC8MDsJb+LrtJ8WEwhFCxCLhXqdDFNIYqGEcWBeXninQ9D/N3io707y/oeq1VK/fpIhOLJvRiV6XEKLp/vEqaIgcgT6JB/3Oc5NIkQI+9Eccjd/mXGfK4Kp5HOKhfxjO4xlG5nTscy4xOlfOdwjyvlO9yB2X3z8z9QeZ0Gf7SoARtI53icZAMWAxJQxqwyEGlCIs1agwwTwMMYxixmZVM5pgsCERgBMDPyiuMh1QbC5hPQmDIBiQEIjAYUMOYNOLVYpkqz/+5LE6IHZPYNErT04gwUwKMGnpxFBpeSViJyE1Q1vKWQjh1DlUgCSbQiz0K1eHpEmMERlU+R8/fNJ3qhDUNlVKrfSId3j+Uvsj+eZ7NId0z7vWiWTvXssz6WeSaV4+fvH797M1K2ZmfS94rkKl81carjNqtdPu1a9txavtp3qtbq1O6s5V9lbSji1VeSKqdpnO9DJlO9UiHGWpVPJ553r3+Tqryvf5DLQjBlQENSuU7TcJkBfQyLErDhj1KhayXcHADBiGnwhGJOLnEzgdUSeMCAJ2WgEQMOSHWiXObtBrluQpou5pKAWTsLp0qohEKf2yxJpK7EgKde7SaWl+K3/iL+v9ei/7kab0L0KJN3QoEKJ6b0nfpIg+k//+Bfw3JV/cjP269uen0nPSRuf51RfmPd2bv1OU/mmMhPKnDPM/PYbOMPulZerMcQgYjaV6THXGoDMCMxAtOaI4HUWUZo4gWYGayxothU0zEDXGGtwOEs0Qtm0Ya2hrdm00cExgAB4ZEABoQqCERorhJZomkV5CYjWqYZHGDGCkCKAkiAWeD8H//uSxOkDmuGZRizp7wKgLSlBrCW48foPofqYFJGwaYH0H+A4pgOABYMWc0ke8eIrvkZ5Z3xsj0I6VGTTh1CgTQCUEEAfTdw8CKJwnQoUDkSByaSNJyNGiQOR9Ck5GJhZEI0hI9Ggf0n/onh1J6BPkxMkeAdJzk0+gSQI0kZG9yE+h5P0IMHgZSSQnAYRgeDSMnQCh58jQnkSZxGj"+
    "6NAn0/+mkpk51T3GnJ6LtIDKRXilUXSLnsoMR3JIBgwQ1MFGO0RHQMyABjRmLiIoygYRGS0IClSgqTcUumEvr5DFYSiYuyFGk7JSrU27P1jQlCjHVyIfvnkzyd6zK1qdqJL5JZMDAJAtXKJrT8+NnZZwE/3/lkf1lqK5RfL6+ovt/vh9qq/f5/lNW5bVcJLeXyM7xmbVl/5FDd3a2K0ds1v+PY0EoaPO1z0AQoUMqLMMKQSmNXJtmNMEBgxpwyrIYFGePjAEYUGpPnRPGKADJ8KqTUvDAiywyGChqWRiypgorEWAmBRrBBwVAiu5DkQaNCMKlOVVUVnKVhVUGVqwqN+5bkweNP/7ksTwAZwVn0QMvTiCiS/p1Yea0Dg5Tl0VbVOnz9csYjLMnUdZ04w+f0FHRRihfqgfmMf4pOAWeFB8D0wOQuTTBV6TkT0aJ7iRJNC7pJnugOOOoBSKPxSAI5zxzio6c/PCk4eRpIekgTTcnwVc56aFMD/0CN6Dpgs56SMVAiY3igYKlSxXSpS8i04IZ7UOEY9RflTo0QwdEp2ImRGoZSg0qpkdbB6BjKhlxmpgAHjwVbIaoUMwzslTaGBIMbwEMFAAcBhREwmuhhczAYRkQwetItQqk2ctW3UmHKaoBGmqSbMpnFn9L3NNKwyVyY7ZV4tOkzexekRPYuiPEoq/0Rp4tef+nvuK4T/UlLT0gj/D6aIP8RppIkbkkknJPe4mc7pO7k+5AfOioVvQoEu9yaJClE5OubuMNrzkW2e5AKCspe3p0eOR9Ru5bXORjKxUaMTFE5zPmRQZOzKm6NVP39/KKjRpgM8IjAcHNCWCwRTgCEywpDBIYfNSEMePQKMeFKwgGemEUGoCBi01Ck4RcvYbiDyh/gEIWHhn0dzc8DILTJj/+5LE9QPa9XVCDWEzS0YyqMGdJfilpV5P4/gEuGJTFSA+Sr3SDSDk0mf1TtTpqip1SP8qR/GRSR/PkslZL8kAHAADDAYFw4EB8A8gpRS+smUUpfWS6w//DflFf9fK/Wosj+B/hwIP/+HD8B8DDADgQfh/w4GBgANwwDAXA+G4bhuBh/wAGAylKILWvklFkVEOSK/5ZH8owAaCNbWdBwBjjBYwGjAJkFDkBw0gYYxatHswQwS2CrokjQREIZCCAlVIEQIxGiytAmCGGYjQw5a8FCHJno37G2WlsoymwsaGl2fDDtTTLJlpkFqi7Dknn8aKgkkFQTIaKhJgIHJg5AALWBh1llk1LunGiXA/8aWzqLIBBaygMPyiyJEiosoiH9azkXjTop5d87aidWlujVwUcYiEBAQIxF2qSKIRNw1eQKBAAHDhUgQFuDw9AVAQKZZMfxQEAFDDGZCADOxqCYoYFrxhmoYkFFIquBY0WHmSaioAwy4ErzXNRY2aOmGJATwMmNDLiCgsDMYpVwYwYLRTDhjglgQjBRhW4FD1EExUkTFh//uSxOaBGDmJRg1g0ULxL+mZnBm5lbQuBTEVwFgKY6nlb2cM6VuLpeKBHUHg7ajiajiJ01q1X9Wyqp+dqqfvkOfngvz9+0vmlfeP5HnfzvF5oeqp8ick9//cd6XQ9Ghck5C96aBNz0kLsrKusuo1eGrS6YiSe5whejTQ9NNF+4Po0hKiQI4bhwsb01EMm6DRiXr/DdTSaxY2YF5mNAVMgYSEPhgGYwEXaICJniScoUjmSCozKmDgqnIEThGdOs4fjYmAJkZFJzF20VS6raNmbZCpOpuTc6ADKSVoi6qzI3G0C6Dq1WC8NkuxsOjaa3TW7N5rPg+jfa2pWtT9HTTSz/vvK+meyPZ5Fe/88k0s8rPM/7V+1Nf/8vkklkmm/fyf911erGpXNX7r/u1b1e77v9Wq/u1a1O+bisVrW1fqx21n01q39qdK5rY3fZWOSV93zVNNO9fTsX87rzf///z1EAANRCE8BAGEkj2Fx5GGOSAMDLyQ6NQI/jgBXAOBBcpq6iKGhcIDgKlDMRACIQQUOmIq"+
    "dGZacGAggOEYIjYwOCGxzf/7ksTuARpdg0YtPTqLFjMpFaw94Com3X87Kp20nX9mo0/amlDHV+IKi6IpIjIhiSOxcUFIxkS2PLBbBATy0V2FsQ4Rp0ZINf5Fygl6lulKS9ctOFsysRTBMcKGZHEIeQoOkeJ0Lkkyc/PPKQr9XC7zyaqME6tKCNGom+4SRrdPbpyDflisxG44chA+U/LjOl/43UeXWCAw+9RVkWnIgQsOGGAlJXDIwdmLTeGTq3mMAbBoswZlIXTBaJ0gCt5uDhZME9CwYrMLAIDhc4qE4NNgTYFXJABf6Cy+wUx8FbYyKgdB8XxjCt0aZ0zt1XTo1b0xV+r9dSjo41QPjRRl0aGMUcZjMajMYg+ioqKgFAqOikCSRN/QpI0+mmn+c5z///njh/njgq4CCo9+fFHFYqPnuKP+fFXS73/pp/9JLvTe5N70knIUn9F0039JAH3d4s9GiQpPSRdN///6T/+kIAAACBtaWSGRpd8LgwaYTQLhS8HGwAHWmJDm4KjRMGsJKDRMMqGDEIk8BzFPc05USHoRqZlrAcOUYuLsYQteB0+0xC//+5LE6AEYeZFMzLE6yyCyqRWcJmi4jBl73+irZW9U0psm0pTDLCWITt8YZAJFU0yL6HGW+UxfWVnR07JLOr5ZVexu5ZWX2S6vu7o6de7a1e/IlcssotXDECiyPLXwJZIogQKDlk1k2bz52hehgMN2ETxLeZbd2BGzxIHLbc1tDRwBCTATUqtI5Bnd7hHYdzHN2c/ikDhmK0TSmCjIgaM8cRimLMfa4FHVgOsMQhBNREKcxgyuRXHriVrmNWgIA8YeEcGhDCbQwVqGwDwmCGDCcz7AzysDVwgUHswTBjDloD0li7RFdUhdsOC5apUChg6AgIbykTQWkPhMmKaRhmMm02vyFifqpDl+RVIemjqNA6ur+rhYSdHwPJr6ta1ehTtWd/L53qqmmfzzzTvVV5JJZeil+aVoUsitfySd55JZp/5Gud69dO2tkknmnR75+xd7JPNJNI1vpX0srDL0eyTtck6uVpemNgev3bCrHzLPOre+/kYpf5o2aDiGBgbfF0hEgmMm8j+HQImJXD0Sk0fgcmDSVGUeDJQDzjIQOeYeyNFF//uSxOiBmFWJSQ082MuMsyiVnD6QAIgGZJJkeUArVQaRJGTg0hRIsgFcAXLwiy8vFkSUkq80FiX19DDaLEhptochjQvk/Qxf/QwfDw6Pjh46NjIfZ3DX0CjOGEuckxylIRX0lcxifDArDfwr4wdjsdDmMhwbDmNHjBg8YMGx4xVPZzEKZLhR1u6deUJvPqDIYzJRZhyhh2gOQABUDSAXIg0McdOZEGDgqWwMDm1IFacm4BcyZAiZRMcI4cogZkUoytIzRMVCUQaOmWkh2DHLtRRupUoppimpcTYXJG63m8Xi3qFaAdMe6p0wpKhdt+kaZ8Wp/k30n3H8+kp4nfcCku0kSe8TJ9G8QAg9JyBJ6b/3J9yNGg70/3OJECA+TpkZ9JJI4TPdEVhOUoS0VnYSusFj1Go+q+bG/7sbOUYNG729FJ0dClj8rFcedwU1p+p7A4KD1nxQXeLj1TmhTQljQjjLlgMILAozzAMhm6LmfLFguBj6O4FCmXPAdUGPTHKB7EFgpnj5sfwFYoFhcsmyGLiscVhTUDwsXOGoDHyQK80dAv/7ksTcA5QpdUoMvLaLN7GohawmaeEKyoFjhQN5NiSDy1OkxV4ekAPbXiPYZMyB/GqMmQLZAyZIFkrIlSqmZMyAkRJkPQ9e6GklJCSFeaf/+vocvob+0tP/7v913bUrmt07//7U1ulare1u+7/VzX/+6a/3bV1a1fule6azhdtXdtSuVvdtTtr7rq126dnycLU7dNcj98vvTJaH75VTdUzP5n0kk83k/fPpns3kk84EECm90NJgJEavEnQYAm+lUp8BRJUKGMtSuJhG3LIIMIoJXJ5giI14QAYjYl2JIt+gAQ+W/IME"+
    "XzKiw1bESgYppGEJ+QBrJURzMQ9NmgO80SPdvGZgkY2Z88evGeRzdN9JNa3RatA/kVL58+fPVI9mfKl/J55v9j73yczLQ59xnN3PzW/f7m8rPEY07YADVeRWeRXwCAGy3AFCf8q09BAsGB6CIEG/rc+Y1uob8uQCDRXARiXphlga8KzGmWZc4VTMVMxHiBJZBz2m+8JYlpDQQSUN4oIwOxktKVoBSQIhNmVZSctEZYqyzKtCtNlsinCE0Sv/+5LE6oGcPZ1CDWH2grguqaWXmqmZYiVl3F2kK2yRhty6zc1kNxWVGW1bcFAUAAgDoMAwmAMDg6kDYHJIOjAAmgAA9B0XTQORIEfemJEbkInSQAmh4mFum//vTRJo0X7hG/9NAiRpoP+m9yNC9P/9Lonpd3TQJud39MX7hKl0/+l/yhetNz5QUGymHImMLmDeWbmTVXSb1iDRZkQZpwwOLrQBpRvy6YWRHZKhnEBYGMOShp8GEOY5RhYstAVACiEYQlEXNNVUMpbwBKmUMTZDUIOFbJBgYOigtMvypghOXokCu1ViqLeN7J6W9F6dQ2LLgiXLiyWxKXxlmGAfh8WLoFp8dLzkoStQly8ztSylNnfaftNrz1E1crXa5P7XaMfZaughOUOOFHL/f2blsnMm35f5TyrMcMf//Q90naiQt7UPfTpNM8Mak2vhNdNt92eTWBvsTTiDMaAjBgEFExgAqYAPDAipuNWo0LGFLZlAqEAGCqb6pgqm9kNBGBQZfo18NVnmWNBjIA2iEAmW+MKwaZRYQrBhWqMgFYCsaKysIQoE//uSxOkDmMWJRizhNIL6MCjBrLF4LlgBWCD1Y+mk0aaZFLE8E9TQK0UlNJsT00+mE3zRNHml+mP00ml9f/Qxfd9XdW9267WrP/+6alf3avdfumpr/dO1a7aururmvtTWfh/K/tXav1a6/7qfvf2p1+1uur2pW/tTUr3XVjp2rWp12v+V+0PX8vfKVDn8jx7LPK+llknef9//J5mGN/IEnteN0E1jwSAYpaCwAAJlQsqdqi+iLUx1wwJRQk9GRjQHFVwG8IPCLs4hQ8M6APZHnLnoQsyPgBC0BnLVgNjookhaDrsyB1FbY0TtCkkkDdFiBPnKaoWY7QkBuiPjQQ5QK9qIyhxPLq3V90IMJuIyQrTdlZVZsOpE0fzqZnaldIxOvO9U0nXlI0/zPpV5/Kq1TI+R5jKdnp/FjQU9fyapm7yldWngzWti+qXam1QN91A12SY4E3pPFuaHNqq1K5Q7mfIWyP2NWi/Y0LQhqYWVEu+/nZWt0wdllfd4+evZ5vOqIAABlpG8kIR0a1KleURjjhRltStkI/Q70jQ05AoKYpQELP/7ksTtA5pZl0IN5euDkbPoyZw+UICzeENAUDsCSrbBGaFajRadTiNNyjBdouzGEmW50CzEmWztr7c43GIzQxujU5jbZW1TljLrOk6lDGqCjjFFQfoX/pOA/uS/BE6Tnnon/onuTRnHI+DwfwAABY8YA+DA4+MNj8bGx44KBgo8YDjR44D+CAAMcDHjAxwIFARuNwHxgmk43RIqFjAOCJWlzxGRbKAQ4MBCIMDgpMFLVCRUsFC1JfgLLGBBqQBAx4AMQstuq7UqAZhPlKtT6e6AdhaqKmN2mbOFhrxXuvZ/n+ac30WvxWJJB+k7FItJF2RD4tSxCkcW9SyW7Fr3s8cClp7t2Jow/0knIekjRJIE00aT0CSDvckkg//I00H6aBJLnEBM9Gf+79uO4cu5beCksfO5O+L5KZ3S5fTmZzlHT3NIeLJpPTEYnEgIOSQdNAgekHnI0fRvem9HGQAAAwyIBZAo4MlNjceDMd4FHlc5fg1RoAAEZhxGG8DZguoGqiVICPN9k3qivA5wwFiGCMsDIwYGY4YjDAWB+hA7kZKNEML/+5DE14GUSYtKrKRcUxayqMWsJfjltMQDpXqtC4Sk38UyXc0tHQeGbsgEL2yZIBTZszSl3qpLvXi3"+
    "kRuxemfxil+/TXn+i0TcW/SfTUzkk+hTRCJLiyJEhTcJukk9IVdPov0yFEcSc7kwDEzv0n8+hM7ebKB6q4qK0eTcIUkKaBMSvRoek9JEJk3Oe4SpuEqDEEsK0tSLBLFxUjFsaAVgqKwkxTJWKayGFcumCOZhIAiZHAyWRHly0TyIZmg8GreLHg4ZyCINfaC6VUCQEjwZKAODEIBWigHHQA4FH0eDR6ZE/pZklLVe5Il8kBIEOX0MQ5fQ1DmlDUNQ5D2hDWhDGloX2lDF5f6+vd0+ln8vZp2V5P+OARDkQq5HciJT2daL3Tb+MHDR+M48bGcP5EV6LVqmY9Xqx885TuGODbhLQ9iG9CokAAAQOHsIgCqRlPHAgIQlVQgcC4gY0ZhObo4KhqADGn2MBZjgmNZoDWGMuBjTrGK1jAmMZErhMcwhMGgAqgBgEvDAHftVRUyYYyCWlIB1mJgsxYCqRqqqrNUZyAD/+5LE6YGcIZ1HDKWewlCr6eGXlqAxgEwUZ1YUyU6MTKIMUwyUD1mPOaBoJmRMyTv0QjRjmg/TSZdHErziVqvOM4FerFYrlb2pWtf6Qs5NJNB/0CbhYRvR9B0IJ9GhS6NCQEhO9JPkR4lQ/uQEaEjT7n9JIUOIRUKD3Qk6fJ3ECJAhJj6SIFDp1G9AkKHO6NG9MkTRdA5N5H/+mQA1t8aDgooAg5giBgwZgi5llYcbAgwKDTdMBCbGhpEOIBhq0A1CRqWaFXZxDYEVmaDEIdGUzQFJsy9UrdBU2MDCIaBgCqlCNGQmQKID8PgXYABAKw+h9j5E3VonwYQYZoEyYhSx8hbIpFPw4hPBkvkUikYHFOinnmTL0xUemET+53R9yF4fe5Em/9NP96JEk/9z00hEjd3dH3h7i/QdChSP/96afemn0kIpTehIk3ojqFyTjpC5yMiejQd6BEhTcAFyHoHvIj6B6H9J3STckkm7u//6dTiCjKigaYACcBKAcNVaTDgc8Jh5a8aGquGRZagkKNEIYDGSzYHUYDDjGGNQI0YhKCDa//uSxPUBnFWZRQy9OoNTM6iVp6baZTxhjhYZBhlrK2VsrT6L9DxwWDXgkAprcU2UYXswinbKk+gGbpEYm01/qZpDd6dsknafSU9I5wlD6FD0KLv6BMQInJI0CfRP6af703OSRO7kSFB+hRoHIv/3JP4pIk0v/UalcZ3CvOEpGK2JWB+VGoxgNwhKHsxWSnzEzwqiWuH5SdVz6JAyrAaKiMEZQUSC0GhJWYYgZQWABRmBRsERMzEkJlT4XFGejGRImGKgJ+DTxmBQMFkwwyINvy1wkGT1EkRikSJpnSqEaVimK0hgE3VTAmCo6xRTCKGyOsno9RYx0hXNBABymy9llVL6Yx1U/Uq9Khx4KlD55p5+plTL5ny8hj96/k76ebzzPpVcgtXKIEi+sl+QLUWomURXwNZIE63/8/Hl93zUtgju+hgIWKrLbxWVPn6BjJAdgAdldwHAfB2CzRy2CzrlPFkMFMqI2CjVVLnDRhcwZCMeIbiDaAEeuwlUAXoAZASwCENgc3ngdWn2WCjHKZQAAwY4nywlyDCHU1T5LUt1L7owdf/7ksTfg9cBb0gNZS3DDi6pAaebGALwsZjCsMITMdJgmKWAjx7gtVLMYCofPn7Qhz+YcymQx89VCkXpJXzSvIdLM9/eySPF6d5J555pnk/5Dr6ii1LLKX+SX1q5RAmFBwGHLDlXt7vd//du1bLh4AHHho+3EWLkC2nzh5H64BAmf93nJnw3kTfdqI2aieBipCgRVAoUwpIw44KkxCGCpcRJwIFEmYGLJNicgoUClA1zIQiSIyCJSzyuIkhTmgLqCVlkpKJ1ESVmxluTbIFp1JsNybk2ydUZjMbbX1lp1xuNtwXZQfRRl8YzQUFF/g2C4Lh39NNCl003ponkYqJEaXRoickckQCgUc5+f/chc9NCl+g6Do3poU0nv6Tv3of+Tpkzu9wpFX/FJ787+cOHOc57"+
    "85z5/nEyJEKkk0SSEiJkKSBAm9Ine96ab+9J/6XTRpoFBMImxAKaImJijCjI8SBRAAihoKDXIWBp8g1oZ8OZhUMmTlkDTVTBlTTxzTKjOlDjHTBNBoocWgMDSuLA5uaneoFpzrQJRwFGtZaBlhAEJCb/+5LE6AGW+YFGDLzXAx80KRWsJbg/pjhxFvn/SCaYBh4oIgwKMlWmyJPITlDwsNE16ySLxSJrxf14S97iP84VLFKaSxRL5x6R5vPR3aO01TRErQ5MrGuSJS9cVl5xGugXwnaKZkeAPHx6vXzCtPYka9bEvoqR07h1T4jzEObdikzUIleaJpINroRK1JJdQPrnoVS8pRiXREisGQ2SK6h8ZoKn5Qqoku909qnpyZoj8ICIrAMYBBIZKplwOCLvLWJbp8hhsiAqeX+FzAIArouSGOOQSPApMiCRMM4VcIJHQX8XJVsX0+CtsZTFdV0QSAiZG3TX8oj7OHRjD4uizhW9f7rpjxlndC6VH9DQfGY3QDIx8HwwJwe4nGwRjUbDUpxsUKlxuXKjQa5XKy5SW/jQtysoNCnlOUlBpl+Nyg3KDflZWV8vGxQuULS4rF6MjRMYLRgPEitPSiEAAAAq9lpR+IvkQDMHLrjBhoQETIERIDVyoEWRKxAc0xhzGMSXZuc64REgJGgjGAEAAhNRXVWVhZi/CXiM5ddZKp0BabEaYEjN//uSxO6BnVGhQg1lk0KgramhrB24BzlvzGGYMEo0BCjTlKkRURhTI4OAehNI6aSVMo2Q00ciE3NI96LJQmnz16aPiASPTf0AkFk03v/6B36D//9JB0kCSaAPpIEIlTRO6BC5z0CSSSE6/uQHTqN7+hTPE/Ro3J96M8TpJ9G9AgTcKEZO9NG9woPJOe9yaf/ekj/RvOHkMHJmBJAYLf1AOIhicddyHYxmAd6u0BCmGiN8mUObDJllGEiD4ACszqPIgw4OofcCI4N4X7GTsuQCqYmMyjD/t3EZkxhIiQTSqVRlK1Tu62Slb4CmQnMUuxGKyWIyZdzFrkXi0SvfSfEZJFoi4tPeeC95Ogi2Dpg99ypTM3KkfR9H00PTSf03IuiTQcgS5D0SM/yAjPbU4fTh8rKMfkY2Wh6K3KUNjvo0NG7uJcqeMDx+/5iqzx6A8WL3CeGSIRNF9VUhAAAnPC443kmBL0wx2eGGGY6IBDZIADwQELDl/hxIuSKLLYACZrFmsWCjTbbMOImcEC7iJ5RcWkQ5KXF/H/UaiSwawKpCQZXrQv/7ksTrgdkZkUkMvTpDDa/owZwmMHnkrgjLQwk07S09oG88VaGoYqmhoMt6qnjSqXBxNyN6aN6NJP9z0SNCTo+i6BA96FyXQppfzq6vfdf76klxdyIWEyZMm5JNJA9JD3oEjvQI0bnPIk3EDkSBM8jccejQIk0kBGhRCohf39CS84jQJET000kaXRJv/6X/STMdwOtCr5vMAbkwx1YTRnLTjtJtzn6gbwgZemOZBOYQ0YSmDZJmzRYeHSkGaTm9Ng6aDCBYCmmCPmLHCwFFhRYCA4UgGFQj5JoprJqKJe+YsITXTloy7adaFSyy0iy20TmJKSJDC0LIkLTxNyToYDDMA00e8fPDRJWaAe3veSTzPFN1Mq0MVc0kn/l7tWd2rFa6d995fJL500+eI9/NLN30s0r6aTvH00j+aaX+Xu1Y67X2tWNTp21ftTUfLV3ZwK9WNbU1H0xzs7+ZiZ2t4rJnnk7yZjmknevX0s72XzySTAgAAAGgTadMFYIEFLwOStBMUcsqdaKri+8UgRQZO0qIYMCQo/jhRqCKQjOh0BpC+qj/+5LE64EYsZlJDL04Q4GzKIGdPbBLRC0StygTIotADSWwIYIDGcWXZdtr4ECLUDronjyrGnKXrRZ3Hrc1KrDhYXSBYWmjad6XwYl1lq5MiTXyfIcgUor14jtnAmrjnny0XqaDYvO3pSLN7vn2v2liu17e9yBmX9vM/mFlv8arNLPfoeXz"+
    "/Yf3QgAHAfgAWACpqj4OQEgsMGAoGYYMYIEoyok3gCKA0GYMwDuYYPJDmJS1ytbCSXDeKvBoxgYWqcFJ6pijAoPZWqwvyizAY8YGDUZU0f5pzCm6t40pTRuqURe9pntIbrFbl9dzZ16yeIv7Sv7Fae7ev0jVrt2n+9fe5MWS6T0XQJOcgd0D0kiVB0SbnI00kbkSDkjnIkbyEkInn0rjnu8jAuawtdUGfHC4p8ykzdZPDn5vajK4lTsbLSKbZY2cjkq+VuneOvN2n1IgAAGBgGnTAV2ZJYXfX0JnDJwBMAFYJ92Z40xhRZknZhJxkTJhLRrT5i5xrDIFCnuMkcZdhu94GeITRGfNkYAgozy06p4RVQNKCBIkWWeZCAQq//uSxN8BFI1xUSww2EsdsGjVrCX5dKFQUKnII4oUNqspCmMJMrNCWtxEYkmFeNsnBxh0m6To3TjF3dhRK83Tcdk4Vgao4R7tRvNStaz76uV3a3Ttq6t7Wfh/92r3fdmi6/8n77//949ml8s8z15PPN5/M8lknevf+8lnfyIbNKYBgj0zSqiTyvl9TTeSSVUGW/m6mkVZDTsU0ykfSPVVI0SqqeeZemf+fyd9LN/5hMGHoNUGOOGUJVqYERyRoOMCwZawaiSvbxDqy4Gjoslqi6RhoGiMTnFzxsYHLMKVaqmtVRJPtu7K6RylotkVQae/7TG6JiqfRCN4sg4iQIhGk5ALIRM5wnRIxPyN5CkkkRIE/0bwFDkxynZtWQnHjBgwb/j/Hj4cxg4Pj+c7+10JuslCOZzsdzoh1Ux0IxztKEwCAy9aOnlaAgy3EVDmHjghSYc+KDTAgQuYM6iIjYJdBZELMFcmARhjkwxI1AYyZwVMGAGmSOgo0YeAZNoCrwoYNMv1nQaNBVRB12cpt0an0xy5SYyCRnTpvg6FC6MbjBZ8Av/7ksTvgZ1pn0CtYfZCYSvplZSXEFjKJqKArh8cS5xuzdVhOzfOAnBMD5G+rj8azTH2haFtbtXtbWaTUfvZUxJ/KiH73yd11YrFf1Z/2tXu1crle19WIW7ez+d8qn71/NK/fSSPppOqZO8VEiGySzzeR+9Uyk74v53zLzSZD2SV6+aZVKpl5pVb9Soeeb97JM/fyvO8f+R5/NL55n87w0QggKVOoFGSuQ0UPU7LnL1Y4GnDgv+IQJ/tFXuIz0LYUUgscOikqoMign8XCaWj+gKokN2mIBmAsyZKwVkkbZo2Geoi+YIY4F8vmqVQIoXIxJ5XXMqh6hGBle8/y1aVWddggXe//dtZmdm+XKq5ZGtWwQzBMcEMa6BeewQN/+MFp5+Zvi7leeR0WKjl5JWBorXM1Tbq0VNyIu4NkhgnJKKwr3UNKit1M6ogc3mBBJiwkYgIAwJMGAExjLxgwg3Mm4HuAEpTASEO4APdDsAdmHmCAk2QRCCH3mgCewANABwRkEmAAVgqGMgR9UNDgmrqMA7EHIKkVIHAyZqoQxDxWIcIqPX/+5LE9AGckZdCLWHywput6iWGIyEANoeIwhoioV6GtBtIevE9XjYQ9De0Ie0NPUBd+Xbq9q6tTZ/K526lkmmfz+VHyyNMszXJ5WaZ+wy97K9lnkmndftXV6sdK79W/9q/du38s8snlnmlnRk780fImp3nfPXneyzTvpXi0vNu+5teb6b/vPy5ZU+Au1wYmNceFmJklJQTR+ITwIXiw4zBkw4wMTmSAFyjaLjM3y5AJGm0GgpIXJC404BME9z4wTdozdBOIwUSDAAuYFogQgYFAZwY5YXHTeQSCgIsa6ZWIQAM5VyzhTxctEtTpN9nKtpa5NFRR0RUVEp0EDGdtVoKJRg4zddpvn4fppgZEKEhTbUmWpCXR+taNRBpyzpg0DTkeIh/Oj0Yj3kvmlkfP5FJM0/+VSl+Pp9N15UqZUIY9fvJp1J5ZV95LM9mVZlSfvepFSfUiHryplOx4/enYpD6kfzr06nQw8H/VB9SvA1BOUP6oQ8v68qJ+0Ie"+
    "9XpZpJ5O//klIAAJvxoLxtBdPVPRAkzdFJVJMchGNI1XKtiuU30x//uSxPSD2n15Qg3l6cPcs6gBrL5gV9m4MCjjXNMwF0gUEv0EGq4MFEigLlKeFjqFW51nUSOXw+EbX66rr0L40FBGPjLrUFFQIRChQifi/E4l6IVHec546eFJ84dPHk0QrKnT1Cr7RSVShtppnM5EdhJmdm4wYPjY+NTTbummNGjcPB4ZxkcM44O/OQNCyEUFcNAJigoZVeoO1DbEHDkA4iKIdQcyEmQyLEQYyAIZFCIU/iEbBKYz4taI0gMwDEZQSHjURTIwYcBIkrkAkBA4cieq5DpA0GqpopEganAAYLi1UGnyRQ4TExn6rNpeVYkzSQ5VKZDuvqhDhyqtSPniqfSSeSad8ZS/LP55Z1SqOpGjzTyPO9XpeWWstXLV+v8iUQ/UUDLLJEwwciEkvj632qvw/gQNurgc91tAY3HwbgcDApFjgE1DQIVOjt1g+MJcwSWB7NqVBAAwEwaIxp0QilskIcyI0QAg5AWEAQvN0mMgNMgGOCCAo0DdDaJwhcNTAKrCX77gYwgLMAhWY1Uw5ADDDYlzAMBoyksswwIcQjA4BP/7ksTVgZRdd06spLqC7q6owaebGBxhgysCzVY3Kg1WNLx+GBJKqwJNo1vumkcUKNfoolaLJfzEfIlHSP38syaRSNezSTu+rlabxwK9ra+1d01tX6BChekkl39P/vRppIXpvchTRJIP0KLnujR/nHof0D0yAlJyBxzoSF7yMVdAl3khMifxWfPkhEKXuehI+B6ZAKECNIkFCNzkkPf0X6f/7kHkwOogqtcMMqglcX3RQSsAAkI0UVUETy1rFS14PGGjROOokIVqA47Zho11VExDQCKvYrAMHN3bq3yYiVFxv4k3sTiUQksWiMRiLfN2puIQTEySYjRh8SiByFNA57k0kCSH/vQOv1U82d+vPf+gQd6NyNyTnvTcmk//Gh8dyqejyEZTvZUXe9rboUjmQqnOpJQurpKUGKnWtG3qNwzRkdEKoYaiGTgxiBWZgQgaKNLMDMQcQJxiIYIQIxFyMgEDJyY+RuCoYbcQGQDRoq+Y0BGGNxohMZWlGllSMwcGMtDRpm9jRwcCRhkQYUQMwcOCMdAuoaDYQAWmWWHvhVqNCGv/+5LE7IObIZ1GLT06gmwt6cWEl1gyxjkHICi6yAo0CxoICoB0IiRBZZsiMtphgRdieDK1YAGUCmECDsGWYIFwBaNqQ2jQNNNmgxIUXcvIR4W0eklUw/lY/V6NVpMkPU07wsy+yHk+Jy9QyQsJlKdVqmd6aR0zChfKQ0VUxPH5DhSWRgeM6InNIvKuCOi5MyZRJMmElbWikLR7KfwvkWjTRJXMhZeRdRNQ3mE/j9JcPWXkel2HCfgm4vSYCbj0FKjWcvbWxdhNBWGm1zzsD97Ixv2uaSb99KAgMaDQxgIgHCgQRGWDQqYBRzDWNBArDYMEDgYwIENcI2mzQDGrs3MPFGlhkCAwRCoFFQrDgUaNAwoQRmLrlpH2WWgOQG0KnL8MycqMvvG1GozGWYUTMX3o2BA0AIO9JMFkXRJpoUKYhEL0f6SBE/9z0nvST/Rd3T6af6HiX9Pv/6X/6aLu/e79A/9/SRfu/6HppfvTSekcd03JP70knO6SSafR9EmmhSQPTcl0Sf7003IETiAiYIYBkZlhoFBDIwiHDJFFcK4FYa5k//uSxPkBpNWfPg3l8wLIMCohnSXovnCViEARztCAIDRGGE5RzNl1QhoaCfUDBAQ0iNZoBQFYUaGARtgjBn2QHQczRgTlwYKQGA8AICAWAx4BT5IDSFJJEmDSYKuc5J7ug6fd+jemjS/c793Q9N6SD/uT9V7/8M3PcZOei7kaJL9D//0P6PpJokkaPo3d3cgR96Dv6aDvTRIHpc8hTekjTd+kg7///0umK1pMkARrrKIhwzBy6oQOBhXJKzSANGtJqDQNEisYYQyiY642cFRz"+
    "rNAiKq6q7BH7AwCpAgxmiAxgD6MCZg5Q0YwGDmCPy/KZNE0z/ay1NAsy1KcpHw+EYjJpHjxGyoxGIt88k7+c0DEnlfv3puTf0CNN3QI/0fSE/T73f/9/ekl+96L93ekk7/u7+m9D/0v0Kf7nd5/oHfisn6NMnP/v/5xI+eQokZ96XP9NL9Gm//9PpRAAASx1/g0cYJSqBQyb4MHLug6ILIGNqaiIZEAjwFEgTvGMGIhwAgYyph+GWUF3DccMcNTEABlziuMAuMXAJaDYiLRQL9EvBv/7ksTTA9V9hUwNZSnCyDGpQZenEMA9VWYQLENS0A3eQIO5TmCJiFSpBGR7BXGM/neSKaYezxDxQDT0zz+SJHyY6hPHRSKAh5Hbn/UY80dQohfoHpInpoukdBg+iRpkh0lcjc95MjcSnZR9HcuOX5+zV+sLH6lLylW3cjR0vCdDGyPj8NsKh8EBTpUyXuHmcP1H+YVgaCZewinKUGfNLvMUDC4oMKBg4w5kaLgwEAU4CwOSv2BgcXNyKYomMSCRbB6CwY1qE8tmYSIxsvvMWgMGGg6AEUhIzZi16VJe9KtpzCG/adFr0Tk67SwJTFTZKCJt9SyZp12JP/TX3BiUmpKa//37955b8TuXBdCk5AkHkaXRpo0nJ9Ek9NGh/7kD+jd0b+hSRuS6MWRf9CgT73fpo3poEaZ4d2R6MJT0zZqeTs5UfXhIrQeEImTchehSF0/0abnI39NLp///p93eQABBqxCzAhBNgAgTMcYAlCSwK4DMRaUUZDAAQOYJoJvPt0iMC47ODouSTMcEF1mt0YwJj0noMQ3Hdom2dzkJjMZ1wyj/+5LE6oOZgY1IzL02ixOzqQWsJfiSRAYVOmOrkFBSPV26rOF9pjJIr/fNN1fxWouimOmOp90kxHXVJRRihjdE1uz9VrU1Ompr5NUKTDtSTqV+ZCqX1TN3vaJu+fTvu+Vrvsk/leSyzsnmmlfzNMzyd/K8knlePP5v375/K/k/fTNM0v86HTKidoevnz9ToYqOpJ5v5vNJK9OxfeSLyrQx+0v5pP3j953knmklCEgdYaTCXxWgnazorbQCJGvGaZaE4aOAwyM4pObaJW0LnHiIDtE1zFEQCGIIVis78WiNo8WdQDAwVNFNRnaaiAUVFUTTSTWUZZw+B9hnH3z6JwTo+UymEajn780ZEzJPJ0aGBkAQBDcKDQoAwBhYaAMKAANhnDOFRwfx0fjRw/jx3GfjBkbGfjRwzx2Mxo0Zjo0YMxgwfxo+PHRo8KAIZDg0Ch7HDI0dG4weMhAAAcymY4WHCIHQ4GbDK+LzJ2goMCAxmy4KTmCFChIwa9ka6biZLhmMxyednmr4v9FZM1O8FGDmhW7xvmiqpwuRI1S1kD5uK/zJ//uSxOiBm2GTRqzh9MKvMelhl5cI3HQ4vPdeRxHkWAXI1RYBnzjvPEmRP/Emqs+i1K8gICyB6FE5MEAAIEhGJUJ5JH0BI4lQE6SNPoXpOQIN9/1Xz3krnkLnt8eP0ej/kpDp+Yrw/RbKNFcjE9twnPCxbnTZ8eLnTQ8KJGho8KtHhWXkbo7C8ooKMsxRWOHsw8VKUAG4wKoOcatn5wCsXnBzwAUOcDSFzw0SbIWMYGlRjQjKxDuY4g4uOyArUehL9J7tNSRDmRZcRnjgiWaAxdb2sdbrVd9LVJJaPHvl71PPAzU2yT7eNrWlDa0EJcuBYIfmDaSfuFR0+XNGZB82bK6XkLdEKXIiFxK5JGfQdJyISvEKDpokKJG7o0b0hKLIkR6HlZWqhca5o5PCsZ7mG6dWMI5zVl9Sn0l5NOyFNT8YnHISFAK0xW9AfIiQiREwEge5F0J08l3uRIoRdh6gakcY6EtsvQkqBRZkIfvKNiVh5Q64M8BHJBm64FuFiyVMQvaOXTFApAxCY5lIfyFpS+IYhHUvg/oG+h49iPAnB1NARf/7ksTrgRjpiUatYS+DIjJp5Yyl8IE4EIQ0IQGqaA1Q5SRB"+
    "bFohpJ2gky8vr6GEn7Qhvajga3SuVxuNfdtTpq/a+rer3bV+r/+7////8kvm/k8v883l80jz95P3/8zySbz/v/3Xdqzq9WOmtWOmt32t21NSvV7trV3Vp9tT2RWTsDAr/M+neySP5v5/P+8m73+UsUQAGSpIhok3ZYYYgZgEIwQkHMUHMWnVSMMiNUKWgMjgNBkBNJaFqDHA1mBkBGaBww4iyh3Bz1oDEAERFllKESklGV5InRIuMwmIyalSvvKYr2U2bovZujdYq/kUf2JsJbrT37slRhwlFQqIAAIUILvQoCVB1L3TESsR/MlPRW94gDb3Iemn0v0kPSRIRQk/kCImRO6DlbyQHaeuXqUss9UKs9gqzcK7kZTPGuWM8f5+vy5w5AUHzH08dLnrM6eo3M7r0Ye/dSAAebL5foBMAq0HGrWQjBpAkyZAR/tquLXqJsJEYRxBnQSCQjtMAFAVpfdAAFwkuowtAhCfURoGSgaIVNSxpOgvMwxEahLOLsb/+5LE6gPYeZNGDWHnwxqw6MGsJbkBHjBV5/CTOh4mwY8qINt+8Z0fPPPLOrUfceQc4j5AS8gchcvKccnCOTicNfiFF+he5N6fSRdJN3RIU+hekhRJuJXQkann/uF+ylXuSlh40Vjvutncz56E6Lzo14GtOnhWKc0U89M7HKK1A1mtH04HPTAZMEjTQFw4IRWBJKa2OXbMlxoWzruCEJpzJ1SAVMhQycE8ZkgbM8EYGw+b5QSSaL4jYChZvCpNgcsRlor0YkqhPElS7QEZCgrZk6kJzZ3Zdi6G0bZdg51eDlNg2DdJzzeG2bovz7VqvdNSua3atanatazc7W1KxMptGKpoQ+eV/NK9aVM/VUzpWptC1a1d338388kne969f+WTzIx5LLO8mln/nkeTvFJLO9nn80kjydfU/lnVb14fXfTyqqWV5Ii2t2xyvmNqeTPZnkjJ5JHjDM1vZn7LNNJL5p0ATVMBWBYZFGDQHT2ERbCk4TMSMbQXRNIwUdN10VNNkE3XRccUTFTD6cNjD6c2BDWJxBgEFFPJGGABC1OJXZYC//uSxOsBlsV9Sqy9Not+sygBrL4Y+TOFcr9VsMBEjHwddfqnbO1b1/q5Fluizgugh8gYrZRM5oHydFnLpM4dB1XWovjVHRP2qRmdDQRuiFZwVgeAx9E4Opd/Sekm96NyX73/9NNGhf3JIBB+h6H8SIUabnOTTRPTc8QPehEiP9JIRpponPEqYj6JEI3oECFAifGxYU3IydocjhvDhQqKxWUibrxFUTLh0ae6p7oRJWpdJWoMNmLXg4wlYYUMiVQBxgudlSBIRLQgB1y+4OopiJFBxmULSCw0rHJb1TBKpa6mKmynpOvRszdl2yVp8QU7aTFJI2ZvW9iLSIk/tPTv/d+K3ZLE7sR+n+59PS0snu//ggQGAjQQHjAsYHj4If42NjQEEOPwQKAjMavdr0mL6tKy61JR2K0hlSTT7000SYf6XSe9Nz0nfpPf///01QApU4DNQFN0MGoEwQFGQIgCg1MKBDCoiQ2FwK1S+oYMBsAIU2wcMAkU+nCQnMnC8q6mgsGLOrlQaeJQNrBdxWlPRUrkl0FzNTag5VC5SiTXXQdBrf/7ksTmg9qNjUYs4TGCj7NpgYEn2K6HWV7DDa7ouSCcmYaymqIMDRg8aLUHjlbszYEELkaFGi6FIGTpO9ESECSFEiRHjJU/huj2RjctiZLZApIUQL+pXZ2f+ZzB45I4erz8hwzh7/JeF5fL3Ctib0uVmbNSowUMYGzf/qhQKDHr1E/gIRmeBnwpsAQ1OLC0CkzCEwKSGSCNJWeNmLNPVOeeMxBNkENmQMI6MzHEi5uyAQVMimAnwCGTP2i0oScEbgi4iI8BEpnxRxjxkRZkRYiMhFwoohJGS0wiU3KhAioyRGSZoKEJAa1rNK7lhSzXSFRIguspcsmMOm6DO1Yb7X+K+7HcLGrR5Hx2s4z7PjnyfCsazhd8/f2t"+
    "WK9qa1c7QpNK6VGzSEqRKORr54mUwje9nnk6PfPH8qNfzqiRVPPMpCfIa/eydolkfSSzqnzKTqtSzzP3y/LMvHwq1+Qy1MIuZKkFcMkRoRgCMLChoTgnQsY5iBPjKMg7wbMz17LOqFUhrQ+eKgINGY5ghEGDlkUm+WqjytNf5jRoN0K1k9ExgCH/+5LE8IOYPY9ITWEtzAkzKAmsPtAlSYcYaKIhlMIPBoRosNnStT2EaCHQGhJViQsCpXKZKpNNRSXi/qmL+Lub5DCAG0T5Dniq6pQ9SSyr0zS+lQ5/OqpVU+fy/qRDnskksmOHBwcHI0Z/HYcDoweMGeHw4ODo0cPxwch0dGR482bb1S+ZtcvdK6qcAnsjopUKzhZQUk+VjmtaVMh3QmJhhxgKGDJkgoMWWYs/QGegJ0tkCBZn2YFWCIyZFmbIWJFEJ4ECoUnGMEAQSKrtTmXaRCSIQk2o2gUstFSiSVLSgUhQIqJ1LvoV2rMU4jDZm1jUZWe2hhJmHAfGQdATG0mUh2jMkOTAwmUZmjkz6SJCk5JB3o+5L9/PHT//T700v/00fRv7un39JAl3IHIEHf/0aaPo3/pJJdz0Xel00aNzkaPuQpdN6B6MToUDv+5ND3f9JA5LoHf9OkTwGMTfAP4HDiMMMiNScNXPgsHxHMONeiKIGKA4Q0WTmZQ7GTDJiJMcqBg0LEhQwoRLAMDTkwcZCxgNKlwwYZAJMDjkucMiKBOD//uSxNSDlDlvSiy8uIrzMqiBpidIQECIERIWStQrk7dEUS+SVjdkowwGMHAkqgMDL3XYDgFeyYqhy7n/b1E1wHGf1eLOJK+EVeNxolSRG7feWKxlISVq4rCUujKy5dFK6BfHEUzqMdY1szBKyOKOFFEvPV65auiOoYVsI61MVKZWDaS7XbVTWqhK1Ho57Kz9OmUNPtUK+FNCJYxUpeNENSUkP6p/VF3aahSmRl79V5+TqXhQyiAAApNKBSJfaoTDJGjZAlqpmgESto0YFpNmbmotDDkQ4UGTTAVATVDms2yfGw0Gkf7YcyWP5NqEqE+hyy2pdxSetWrdD21zV7Mzu5mV89evVbPMMAAwWDGA442Ci9CoiNomOOBj/wQEDjDAUcDgQ0aDx+yyTF1bO1CkrdGv6uU5Cy4MAGgY4w3gQw44FBAwQ48ECBQYONUATHpx6AKqDPIjfABAJB10HTCICQIzUgTKRgMtNijOSXAxE5LEy70DERQQYhEKMDxIzYSDxFitEiAa675IFlpywQcRBaVNgtMLIPkiAWkAhCIgGSRDfP/7ksTrgB0Vl0IM7Y/KXzNqqZeKKD2cs5fMtKiEBkEQxZBnZOQkhOD6PknZ8HwfH5OBGB6zbX+vqN21NTW1q79qa1e7VqYeph/JN+8mRcj5SNLI/efscnln7ybv/P+1/uv1Y6d/9rdtTprd9/5Zf/2r//tfddqa3bU6anRx9qVjpXPEdLKmH3TM5oGgY8/ePnj1GS+ed/PLJ///5/KSAA0AGXGucClMuSqLzgoFAijBAJviFcha1EMYEWsmmZBLYgSsDiAakZZgkcjamtUL5jpSHViKBoAJXo4zPVXQC2JSTQGh2qeHxUO1cSITCM9HdABl6JGi7rbyZcJUKyCCKVhTijgksrVixbFHEhRRLolsrl1Yvuns3mRVbeklTzOSrlsbU816RAQIcqrGwgXJgRopxUVkM02N4KauIuGJmtItqgiPUgNimILQGZF5jHky6xnhQEMmZPASeJdFOSxmbLIURCtjZyss2CwModjAFmEixGwJYkRIGXNkQjyLqpLmiKIi42uwDEITIwRQIUpzIF0CdTWHKNgvIcReS9tRdBtm2rj/+5DE8YEbxaFCLWXywowt6iWWDxnjdny6N52rWtq5O3TU6Vzs+FarDhOFWu1Y+V8r6dWyMitkYnj+R5PM9eSqd/I9/lk8ylVb+R53/ke+aZ7PL3z5nfS+afzfvH7+fu+6Vis7vuv+1dXu1Z1f"+
    "z47W6auweeXq9nkmkmVvmfzzPXjyeaSXzy9/P5Jf/OY/oAA5qwQNYmHRIESQ8ZgoWqGq4jjmnRGjVG0qophj8wxE7CI0Sc0TwGGD+fCwdOW5Nq5JihMI3oNVK1SaE53DiCN1ELjoEZODAqQmUXcpkDB15pRqfaaigqmTDEpYiKaelEOAAhhGAD0ABj2VXNoSUO4nYaZ8BpHivPzKPgEONwWs8ZVQh7xSjiL4hs6+0GWpl9StE79TL6JRqnfNSuYWuZn7LPOiH7xnZZ3TO8lnkVj9Wqxqv9OVGzBvKxy1ZtT1Wtvc3Nvs6W3WVHZrMwe7UrLnEsq5cNrRuzb61J2b9HJacXfL+tKyrtt91ZVso7tjH+LelGxAAMleS/CKEYARSUaeDKF9KnVTUxX6opBjCS5pfpv/+5LE9oMbDaFCLWXrg9qzqAGsvljEInLDViIYjGpgtBMQSIqgXSDDInKbKZN0gRd7eQdJb7CmlN3uxeI0kkuXX8pZI3dyEEg8LPSSRi7g+hQH0abnJIiZPvegIjlyo5ty9Su9lg4LHjcBAYwLBj8bgI2In2VaBqVCZ7BcSvjgYGJDp08yBgvoWJCxsrpihaMhoQQEIgYaJJBJgWDKdIFfN4VChCgSyA0IR83EutGF3m+II5xGK3EIIIC052yITG5JzrKoU5U605y7SE5OotKQipMNyUaai9jbLq6GwHEFGC0NsvQTLo3z7Pt0bpvny1nE7VzpWtStOM3u1u/zjeyvehr1Tvnj5VvJe9neTMj5/nPrfG3PC/S99OGdO1f/1e6Vrp06ddW/tfdO+1tSvV6ta+fbX1a6dOmrtbW7VjUr+7a+rP2trRksk759MwMs0zuWZ48YHn/k83/76pAAwASjtmEIYQoNMgU0wzRgM2kY2ioVmwajSQjDDQGiDjS7BaU2kTrGNAYK4nOMBQUwgiE9QTmmZuNwphPyrAYJpAONBGMY//uSxNWAkjUFTqwkWoNHsijVrL04ssYAU5fuNPsE0NomvE1TCEoQBrC9REiOHpNKRFmg8Rz80e/R7zol7O9klkeolXNTt2rXXOJ06dm+rGt0rFceP8+dPHzyX6SbkSLpJ/oXf9F0+9LoH9yNA8hOgyjRHUnkKFLpJIyIkel/3pp9zidAQnCRC5GQuIUT3JkqAmRJoX/uRJuRu7kv/3uEASzi6oFIKlZ8hxFi7OmqJtGeFhBciYITCIWECgMVRUIDAGZRsRESt0iuiqZgU3AKBQMJNYFIAqE0SENnRWUabcOUFgPUXRWOlfxdxdFarFYry7m21cy2g85lKh7yRpQ9VTIqSX+foid9/L5ZnjJLPPO88/fyeWcFwdET/mZQYGA+Nx4KAgwYLHA43BQYMcaBjghoLAYIYA9VnUBCEDFOtVMLtZEIC70jLVAAAixY7g8OaAwwFcZmjUXYM4YFLh0RwLB1iFgBXItkBoUWK5xo8ItPqY6kBqAOYMY0tIrGBQOSRCMMQgSnKyggI05qrNkBD9qlZoqswAm6sNFqJghBNx9n+v/7ksTqAZoJm0isvTjCpbEpVaeK4WyZyo6Q0ZiWifmIi5yUIxHoqR+9NM03yN/RiMna1dKzMheGPvZn7U7eqzv2N66iU01tbW7tltaKNbm6d3ff/tPeyvlY1q5qY+zsDGf88r2R6i538sskkkss0sjyV68alaiJVfLJM/TD1XSMTUaDKrDamfvXrpkkfvH00zx4hbt687qeRgehN/8uWEMG46IURgMw1grAeA5aU0TCsxFUIaOEIIaGWzCNYOMhBAhtjAcQIAxgQIQCRqZuFTZEtS9KzbNDAgGbUBEDTATDWYzZmMGPu5EHMEYE/SzYMCBzlLM+BoFuUzZbjdXJuLtU4gBACwNo0gVQIE3pPeHe5AkgeTInJfoUf6f6BJA7v7v+mkkh/f0fT6BJ6SBD+jS6FMiFT3PTcgQoX9N3ROQov0ifuSTJUXeh5Eh5GiQnULug7yNNyFNAiIUnnHvcn+7ou9U8"+
    "NDVGBowZ6ZYa7GKhdAAoFgJE01ByyRMchADhwwRE4siNZCWRa8LBCN0SGDRSYZVMxh1MHKg6B0UUTmXrRZT/+5LE84Gb7ZlGzOHygx+zKQWdJigmM3inTfhYJpsRBbBWmyYb4wxFlIbKoNsh49KHryrHKWJpVD94hLOwI9+rv3sk3klkfyvpZ5p5Jp5VVLP3n5P/8h1kFFAAsv/kCZMkRLJF8mojgF5bIcVuTcMLmp7C2sD/tpa2AfwDzRFiNsC32I9i4u+L6qSG7dECpAVg2BhGWZYTkJcIsBmAOhMLABUGWgmOJZBsAkIDlSQcwxzVfJA4AK3jLjMocBLAwYHZt3bOgHEh2VKYN3Wu5ZYjZAXGgdZPDbCIfqpVoahwN0dZYRJnqGKgw0MeryGD1vp1Qp+/aF8nZkqaaaeeWZUfio+e6H/gcm5NAk5JJMOOTSck7v/RPD/STD36aSSX4kQ/9EiQJPED+jRoEBn8plf17kUh7iVHBiOSlnFIcTcDCMFQaRgDS6F6X6FJEhA5N6b+5yo79UKGQSXMUOWEKBJYCgV0BqRl4QF/lpy04XCgRSFjwZjNQOCxcwoUy5cx10DlDLqDChX8Ao4dLjz8MPmEcgZYYUemKXyU+mw/o8IL2oFF//uSxOYBlt13SAy82MsVMekZl6bY8hwK/j+r2TEf5ei9PL4v5JUdkNJKh7Q0NKHNLSWhIy0/6HklaUNXmlDF7oavH31ernTru1a1q39W/87znOHf3d3TTRIkTndNJNNL9yFyJ/eif+l+kn+i50+cOin///n/+dP8UCrnucOo3IECN3F0bkaL9JNCmiRp9E96ff03pCHSdoQiJSDrCHYYEl+UEpjASi4ADgwiimlQ3pnxBCDRQMMCCwYwwcgDGTLmEGDBtljal/ysINSmXweAjCCZWJl7ePxRBUGplGmzp00q7rj7xl9mXPw2sHUYKHQZBYVgIdA9GK3AoAjxWkdAgUIAaRdyZ9AdFYHed1PBRm0UyIHgv9n+bDyw1dsi0XD3hS+hjQcjadRGQykjCaag6DE+YSUmWQQE2TMpFgRD2cQGnlIVKy61B5hlYlQ1Sh2B2ckdAAAElYdmLRgpwskGgL0QEGhAhzCJwUccR66Qo8YxxKMWfH1TDDFhwpWd/YQqYbRzPREkUAbFhxWpI4zCBPzeYrU46GZ9jdaSck4MheQ07//7ksTuAdm9l0QNPTqC+C/o1aSbUS/ElHG0hrAD9+hhIgfUpKyWGMmnqIJSmDYMNDzxePl8vy8S2dTNL57IcSsVytVztqOE3nf5otTWmkKnUqnaP55JlXJL5FRI0ocYarlmfSvZlVO9/8k76Z/O1n8/fd73z1WtTHNP5JppZ5mo/2pjRKvakLZGSWV8/fq9FEvRrF0b1czs7LO7Z0ROfk7+Z6/Vj9++7x0+l84QAAm28AxBgdlaRwKDVEicYYQkITeDRj8KugJCIHYrvSvRTXcWtT1DOINU0RbJhErkCLKQcLBqAVTJvkrCAAGInb5DWlUFjeKowFJIWNVEDVZgk+keqVf/Vb2fqV/LNP5pH6rfTfvoyPDg0YH+OGx8fHh8OjB/+Nxgex+OjPpZdDJdfkYjUuzMmVbIZ2V1ZwiipOGOuY7gEzufyZdMBAEppuK+S8I0MBhgAigSZC4cwBMMNGNACqMGEAExQZFEStj4go2LARYCbQYcjGFgXkFmr+DApIJHM6U8rmiVvTfdZnSnYIOrsuQ+dC65cp83UdB8F+ESFPL/+5LE7oEc3Z1JLOHyQnQvqaGXltn8dY3jhNw4xY3TUcJvuzfN84zePxrQpWq4fR+Oler2tC3XVvapX088kjx5PI/nnUj6aXv5fLNL3zqb+d+xO007dule1901Ou6a+19r6smfI5716aed53s0ilk/U8k8r1US9ffqd+/VSmQwvjxoVflevpV9TyzzqRSPlI88jyeTqueX+SQwxwNEhcX/M00IEUbCg5hBF5wM2qUK6GE2bQ5A2ZgZ"+
    "joDCxmQGMuBEQ4wQVjUBowEQZwmAZg60Rk1AUBBjgBSVYCktGUvQqAMguSWkYEjUF8PxMOyZGgJ+aCECeCbmgUJLZHxjySI1EptFI1GTv5XnRPmkmf/v6SD9B0KSNAjT6aJ6LpP6Tkv0Xe/p/vETkXSRc8/9NJNCjSQkr0v3nSVD0L+8UonppvSTTTRJkXPoUBO4mIiMlPEz3IBT0aM49Ehd+n3dJNB3v/7nVRAAOYKMX3WgrUmWVQS6GuBiCBhEHT1AQ0uatVaLCgwsSgkq2+DAo0ELpiQdaJamA2FN+lSFgaVKV0BQM5aL//uSxPMBG6GbRq1h8QMos6kBl6cQJ8IypF6Z+qlI0SqWd8p+8eIlWsHamfvmOWVjIYYDd86URepJNeQZtbn9ZBT/+/rX//9r3rbRBXLUTWRL/f54+fz2Z67DPrebdvbZ7h4b+LmVnnlKYw45khQt17LE96NdxhhY5jAxnmiCpkiboghQYEkRgHVNGjP6jQSFyTOADRdzAhjdGDULha6LADJWDLXgQMOaNBJcwMcMcGWDlgACl6C5E8EnNsVO0xlbAQAzGNQTIoMEKASOKwJwK4VvdAueLXTFRTdV1UxlPJpvgqdmKAdUKajOKEb7UfXdOlcJpzTdK5Mk3PxqTat/TPkknnMZ55u7ONrN43lb3XVjW65vD+6tVyEIShatVjU1plMoWrUKTDpWn+mT+PxXmimD/TU0yMRRfi0Mj9SqlUPnrzv3y9Kpl5fUh8Kgv6HPninPlUqVTl8KSSd92h+9UipJ3J5Z+q5z4evppnvX2lUPHiogAIGrgtVYOYcgFBw6WCISMzBw8KYJnONYVhRWCDG0aKzloDgoxUyA5WMKMA9lVP/7ksTlgZPRcU6tPNaL8rOoBaw+mD1dmocIQHEDSJogM+iNTlpkAnABonzotEwWQ+3RNT9QomYvSYlqPx6Wkk0kps99J3nXp5VU+6mk/7/tfa2vunbvu1a1q1W/+Xvf//5f/M9n//n/n80vl838kvYmWVlm/eSSPZZZf5/LNN5P5/P3r15NM/dSeeVlmfSfvPK988r2b+Z8977z+YBpDIkDDhgdWTFBQdMcYDg0oyxlQYUBw1K1TQahKxwccu4RlJXmoEJHgxUxmBicaVSpZSnop03RK5l7eEwqrE+kOJjjBYJTNd0TUiwpT7CLkliy9ZK3klaU/165F7jZmlP9EXkiAu8QCJyb0Yle9JMRbAd6zD1Yqrvdd+abkRIm9Gmg7v0ZAmg/Sf0kSDoUkv5b41MuUKZCMvOAtOBq/kJXV1scO5KJrxNUfpuSs7Vq1WnI1GNlDzXZ1atbdSAA4Z8ysJYMChprhIFmYEWEQ4QIsCITHmfUzGz7CMwwxhwKYFDDgDMJtMM+jRA0HNkQIEmg80ZwM0MogZo2hn3TDWU5JZBgBLD/+5LE3gGWyZFKrWHnwvCwqQGspblPE0f4UZNSaNRak3HyP0JYP4fLPJzSTSONOQ23yIlNORF988fmgY5pvJJ5XiuPhqV7UfDprVzW1O3as/V5/8+e/O/vS/d+B6J6SfS7kX6D/iL9z0LndNz0KJEjIydG5JCDJFyZEkj70CEmJ+mjc4iRvTRI0CAgICQlRJn0CBIgcSE6X/6P//9J5KAq4FMF4ET1AkTS6CNqNhdMhpGjE9Uc1QKKFkkOqiNCpuAkTSNL6FgIAhLYZQnSjYmIS4lQe0SQ0vTGiT8EmMKZMyiZF2YkKYZWGdWyFkVlAYKWspRDrLWsiQJB1qLJFEXzS7YrezIfufZLkOV1KWUr8skQ61KKL/KJEi1ApC3zxltGb9r274Myc8bvnQ+dqqX0W+ud8ada4q26OUVzCRJPPxYcUQAkE538IGiCUHIg4oKFzVl6MwRshLmDalpDBhg42gPAw80IMIXmgYGGGAZsaaIZBAl4QuwiqiuIDF1AoGDxg5nuiuECIQDAS6qpSwZZSNIydThmL8pgo00caYA5EaYG//uSxOsBmi2fSKy9"+
    "NwKVsOnJl5qRgIKRGFmaSPNGVEGGY6PJWYZjpvvnk0xoIyV/PITtWtZvOj5dNbU7ViuP9NqxWKxqVzUhDU1K6R95EY9RBtpmWU00RNL30ryR4x/zeZ93k6ueP3zxldSTsEr+T+fsb3yTtaKeNTEaDK8dys6vfMiYlP9+zzSSuppkImVrEwTv5ExN5P/NNLJO+8xDVEN8pGcDRmEGIB1VAOEswxRC6pzlF2TLg/lQpOJRMBaQ4YOBDjgyfLtGvBkWkyIln7CzU6BGsDICZoqCIiExuajSBTc12pNF1F3my7LwLo7HqAc1abY2TYNsGYbqtVzpXc4CdG6r/3TpXK4nRxK//9DkJ7zzd4iJ+/fM3nmk880k//mkfyzyzvpVTLL3f/V3a//+bzWrnbU7/dq3+Wbyd7//JPK9efvVV5JPM98szWy9qfvfLLM1PpJn3nZn08z7/+aeZ8oQAEGM0Eo1KwtGX6MaRUAXitISHGHGgJGnom4voYMImMXEaExCtNMJhfoJKpqJZODQqIBGQWWknWngkOqou//7ksT2A5z9nURNYfLDFjKpBZw9cBykIUulut45Q0V+myPzG43cgN+m5KawAwJgkBwFA8YgKkgCNUkYcjPOSRgyTuFf6aI+iO+GeBe8v3Dx70hIjeg/e5J70Hf+kh3Z316z1tyQVH5m/+dXVo59iGfax0Zw7LfXjiVSRryx1xkO54Pg+4GJyviPtLukCqzBzQwwgQGDyehILcgYHGUUCYWKEoVU4HAQzZBrAvzTEpRoKBpphsmMWGCFkBEWX0Xclau8BfAzEuMcxhWKQnyHGyYQ9RiqRDVWpHs5PRMzBCrLCOqZSPyx+RSSP3ndyTv2R/Kr3T+WR9MhKu7UmmV/O8eTPJH71Eo921u1c1/906dqxqaj+6uVis/fIY/VUsyllfd4976aebqlpeKhUzPZZO/Tfllnezfzyfyzy98/ned+ZCmJ2ecz94p1VISRSjfnVD8y5OZbxVyPJpH/lfPJZ5IEDaxzFhUmSKCHBi7IFNKmTlAzIyZkSFl2EKgIKAxcKLQIFMIZMUeCERmE4VPITAoFAhEyCVuQFgCQszAsIfFpkVz/+5LE5YGWgXVIrWEty1MzaaWsvLiEKEFVmrNbdJou1G0mEVl2NxXbRLKom1CAy7o2isrDZN04Req9rVp8HwbivRSKTKMnllTRtSSzzPziPjq5WdWuj6V6vdOmpWd33/v6fROScjSQon9N37v0SNP/onJ/9JJNJF+hQ/9E9Ckl0nuSRO/f/3fpCFF0D000LknkKFCmhQvTQkKAVdD0/0IgD+IMlYGhKop9ApFHhQEhGGhSwgq9PgsklQIg0FVXBddFMzSCJoxDEhEuCyJdFEgue3CNvB7mAS0HMfhsA1w7A8DzNGdMptgfn6jUdJMPA/GOZqkQl8j0wrGudXBy1F8ioiSIBZZa1rDZfn7Ovct7aHbPrZ/HEekIjv8n0WvYZuUrWj7MYm0Fn1m4nlw8a05LXtH6zJ0fbGz/jXpgt76Oh4RxInHDajY5DPADUmAy6CEYKGBxM2yA4xUrKDogxLcwJQxZU1DwyjMKRzeqTUlDnKDKTzs4zFdjZHkVDKPAoKNQLOepMUBGn4yUNQAGiqKpgQIVAhUAQAaCdQjQ3Ig9RtWF//uSxOeBmX2PRi09OoKZr2lVl5qYFdVdWIwIViGyGEARCDkVlVYPRXViRUVjLpl01puVB7trViEq80xAx+K5CUJV6vTDtrQroSrfNOac08r7yvfKiUZIp5u8nke+R9I+PsyUN7WrXfdtSvala6a+XpWq5rVnNhrdumvtSNeTP553/e+fvEXNNNM+fSJslppTP3n2rC7l8aXBPHDToe3WqcebNiuy44pht8iZQiI29CA1KBkBKrLgsdPoArUwJDFhaLLdGUotnU4bFMQugMmDQCRW6iagE9E1DuGNARUqS/AZYMcp1ALT1WMUaSijEV6qaN0bo/kSiNJEou/0Qk4eF0bh"+
    "KJEIleCCJNNx4kRp9N6X7nIkZup5c9jDnNKbuNGjON8YPj4zjRmHON7o9mrRuquk7oyu7MnqzHOqpIhAcFQickzWgc1bf/o33UwyEEABAHCo1ZZpwwgGgZYl4wEKoMHA1hoaBGjNiKEC4G2iaxgGNIdTRNA+pt/GiAqYZGGjQNaIRmbID2BwYgJasmENNGOCBgkmkBqzTRJmmh/miARq0f/7ksT0g55pjUANYfaCcy0phYSXUUsDXJqaZQJh/KiiVIid8/RL9FP5O+HoNryoqWY2pka9VUrx4qEMfvVPM+fTed7NO/fz+TyTvWhVeaTqR49ey+aeVreSPpZezySP3j2Z2xzSM6OetXfMr1qlfssj5hmY3T11KjXTW1sLK8V7WxsbM1PZEQ7evpn8s7A/77unskn/8/lIiBRQ0iUyMwLQDL5DIynaKJIZNqjNOGC4otUZ4yYYMZ8WYZGDDI1MMOwBsNMc+iNfBGNdjeKbKYHQ4BEIzg4iBNE5iq8oFfxv4s2ZJ9vWnNmXddaVFWFRZi8TiVNJae/JIvEaaJxVwTYiG2RFx6WH9b1NQeiOuaKKmg8j4qoPZsr/6ppqaq3mvrahqaG+utqmuam2tVcFVfL3WzvqntsyZVjuq39FVF0vZbXybqqLY/D8Pqo/iXXIhqaKr5or66i/r/6mtQgAAAEGahpSAUwYVBJgw4caDjRUMGA4KYoWNPm7hYUtEaHMsISiU6JEACoDhi5qLRIGYcaKS1CY9FNVISGZSX5Q6omhcNn/+5LE8wGbaZlEDWXpwxGz6VWsLih90AhjobZ13rwXep201/ohFV3rtvU8WkkTbO/7+UsXit2LPLTLGn+aCkPfmpoqaG3rreRFVdRU2N82W1lFlDb1VtbzZX1V1V/VN1lfZd9Rtvu5dJgOyK7vZLY5nstbXVPnaxhBDuMCkoq7Kn1Fl+V8U7otIdmEYY2yraNIjFBjGGDMARYeQgAsGIAwo4abpggmkYekZusm7oCsAvcKgAtIuQCNTH7IACKZ0S5BjIAoI1kBQAwBgUC6JlgJxJxBccxwRaAEghctWxXBxk7N9XtYa5vHELGDfFcajjFfFfONrN4mY4yckzG+7/TAm4fgrB/lq6V6Ed0rEIdKx1N5XnnR72ed4b59Hx1crGp0190fLtWnCmDRdn4EbVrUr3fV7pCnfdtSuaz8d9NoUhJpPZ015nirevZFIved+qZXy80SPD6mL4eCllnUj1VIapvKp0P6rllfvuh7+SWWWVTquad//L3/eBgAiZcaAcrKg5D1uZYGMcAMPBTIwUYaEGqeElUTQw4SiGjk+jDVMYY2//uSxOmBl2mLSQ1lbcu6suhVrL04VRKkZDRQL8kgaJhMuFynILnosoMopLTMAdY5UMJ6PQWJ8T2R+pCHr5iNComHVOJKWH/yvTtQ2R88888k55KqZ5/1c6Qhra3X8k3l/nl/x3jowaO46Nw9w4MHerdW1MabqxvUuQwRoc7UUaMjBocHY8ZD40cMHxg0YODwzHJOU6NSeERYeGgkOWsBIYYBoQCSAHBBqUZEMh+YwEm8Qko3jJJfqWDWwWIDQQUMgDGoAAYneMhvzG4Fb5TJv0Fi+4KKERKK6jamcDQMu2mS1Wk2VuJf5FhIpMSAVY7kYo6aMuTeomZQaiOCkgTTIwISSQ/9JEnCchjC0ageuEqRoegTSS/SI+mgFCFG5700GSWsedJivnd6hCLppMt9RBS85rY2jagqlkjrVrMVb9hotooFYrmfFcpDhw3cNOZDlxyDbpMKBE08iJUzQ30ITTDGHBkLzFYXeI5gIKhUYjAVLNlASzOdEiUEzDZZAqASaBBTRFCqBsMEZZdkyxSwgFFLNMsSJaS6yG5rOToSVRXQnv/7ksTbAZS1jUysvLcDD7AoxayludwEkUCBZAJZ6nC7Qi6jScoRVdzbLLdIuxRvg6nurG6N01Kw4O7Vg7GtXnC6a+rDdVzW1tTUcLt2bp9tZoNaEdqd"+
    "O3TUr+1ySSyTPZXk0077ovvXk/883lfSzv5Jp55V6Z+qpXz2R68fTTef98qZJpHr7vFR5TseyMzIf7IxpuVFK1HITJKfjG1zoydGMrEx9+/YnT51PM9OMdOByEFYwg0u8GBqgVAGGhkxgAq4DABUwxwBZouQYCbriphYXFrz1NC44JM6rO03kFgwJhYzsFDFDK5dZfC/GcOsrcv90XwomdOg6Ctz5xl13XDhiGYYgIjvMsdvmebZFNF1TUPSut5lmeYGRqarKG3my/q6uovr6qn+obetmqqy36prreqot/qGy6nqKGxv5uv6qqin+bLr/mprdd9cyXZVZa1YG4ku/KoAFCNhFBBUvwFiIMIAEZApc1G9ioJGGMEQICQ5dAxAwyKKBy5QyIAHIxIMBRDCQQRVUyCQbS5WagkRwfthSqxFFMYv65DdE4VqLKb/+5LE7IOcaZlGLOH0wqguqUGcLlnVZL6MoW4phGl9pzwe+tNcfagb+/KJc/UpvUj0KSMlFAoJCM6hQkp8T8POECNEgejegTeLJPRoHHHPQihNyJx0FkKYrIyMkdt7S6Tl4tyrCCKemVyPcRVVJYxrysEq+V8jOTdEklMZkVBFG5N4k6BEkJxcXSd3PQCBAIHJvd0ZgXg0+MgBNAgBJJnQ8zBzBBOCnZYnA1EahZgFmCoe4pXKciqiYMjLBxYjNtoA7m1uWQADYC2ADYAbALRnHAw5RgrNBhqAVUwcWIRVS+1VqzVlYvVhRUVVVhNIGDkVoMFaBmQ0KsKwsSGliHqNo2EN6aTCZ6ZNM0Rgoav9fXlc1K527Vksrx75ZPN5HTUrD7dK7/9ranfVztrdK5Wq3//tfa1b+1O1a1umr9q7pq/Vv7W1//tX6uVrV+1NSva+1q1r7X3sqKTD7yyzzyyPp/3vefz+Seb/yeQQAAIEI9iIgFBAwhFhfiJiAIttEnKL1l4WDroYtSJ9LodZNxDskYWcMQwOMUZUUdZ1HXfJfK5o//uSxOwDmTWPSE1hL4NdsyiBrL140+rN34dFQZr0Kclo7pBwMByMLIuEYmISgvl70xhcnqEydGxbmzFhOydQMLzhh183CD5cmYacf8azT0eNt5WI0MuFP67FqJ5FCJutyEhHupetEIRKmT+WGZ97EUwqlCOlmHn0s3xckVlgyG9KTwGZa0CQiDBY0rLAI3BQaKjURs6miVojPjTMAihIaAQ5sUYiIAxgWBRhiJkY4CViTkGggYmZUGIDVEDIFDDAiYMYcOAQ67S1LerTQCIUGCDIBi4d8eowiejpIGOsFkYoatSobNI0Trz96pF9D1OeaHKad7Md0zTMvv5+4SoxA4TokSLoExAjQ/oBd5ESJJdz3cjTRI0u9yAhcn0jyaSN12YLF7hyhfPtn51IscM5uRMGJygWvb2MjUChkN1k5nDgqc0FE8Qc95c5jm4z9EIVBhUzxUSJLDgwOlcZwmYA4buaLajAgTFKTZHzLFwKWMsiLBGgWYsenRK4GYxUWFAkDcBacVCC0iIflpTIiMwgIZwBAlnSIRWEojPg+aBbOERECv/7ksTiAZSRgU7MsRhLJSyowaenEXxZyWkQLfFNhENApNiDnK9yYMVUcpMdyIOclTu5JqV4aWS07xye5S0t65xUKRScPoE0aT+9ND0PSBT/vRoX9yXchd3v5w8fOHxX//+fFB89z/P9/Rp/nDnO/8UnTx7nT3FJznBQc4rPH5mYwkKZeFS+lTB6ZmA+YNSo2NCbSobM0IwprBYCKqXAAeOkyE+FAgQtGpwFCCM+XYNHMWLFoXxBvoqgYjYPNNAUGog4oxBU0TEPTUZwmmKiKJIB001EmcJqvgDRXzTSQDJqrw9IKTSdeq9WRqmavfYLfgWlg2ALtLAUD3ETk3OBhwKdCh6EG0wX6aSDoECT+jTRu6XSc79N3eJg+m9yPoEHTd+5A5B+l0SF7kHDyBPu/QdJJ6af4kf0u/vQI0uiT6JNMkQniUmBh70hWgRk"+
    "KFAmTokaJNxKgQo3vd+mlQBAKgl4DGxEgDqQc2ArF3GuGZppEiCvwAOFwhNg6LAywHwGGYmJEF+DiPgAaBSMAljCKEuDBBFmJviMkAkgwlEYNAGvoKj/+5LE8YOaMYVEDW0vyyyzKMWspbg1G26L4paEmJF91tLbWnG1Opa3Qt+vt+UxFVGzLEol3stl8Dy9skGtzgZuL7fGPgBZKYTqvPKqekM4UMiXQy5fPuoy6Eh4Zk2fMumu9VTpdpC8w3B5fyc34ttdfbvjhUpjM9dtA/Dxy5lvfY1zKswQS23QzYvq59iwzGxnQZpg/29Vdy8a8rEj6JzAv5Ke7ywZhMpE42VURUYiOROQYT0GBmWJx0iV4YMtZE1lxdMAoKdDLBllmoyWpWqSRhgpaq6aIyDLL2+LnLSYq3zlSiNGCq1SESPSpEPmaWksSkFG+CtVcjQqjb6mXpF9VTvn3m/nnnlf+Tz927Vrp1/L5ZpJ5Z/Dw/HfGw6OH8aHA942N9S82mhK1dG07XNcjEo6MV2AKcIlgEGlvhiXNCQ67SoNAAAYOxVMMNEAciMjAx96ArBo0AauFU5hgQgDGMIl2zBoDiEX0LtqnCAxkGgQZItJy0BoDRsAdjh4jjYu2MmjAEOMGVULskTEBzNiECXiXsHuQ1dVQOAEAVIrA5Tl//uSxOmBmw2JRizpj8pwMKmVl5bgKcKxq8JwpkYM1+8eSv0WaUqN6I758bD5+ac7xGG8bitdq92rDgVjW1K1r6Edrd/q506a3c03mmfmh+88sz2fvHhyyupf5Xj1+zTv5ZGCVWPO1KzunzU98jyV7I/mmmletTFNK/amuREK1qZGN48fzsKukZGRgmmY3kzx73/7yeeSTyymHUcahlKlrmVFaCjIkMDvy1QkqZYyLCrRIwAPGMWYxQjqGFAA8DFD0VNlkMVMtA0VQ1QwxwzsGznWwFqzHQb9TNaK1CyACNHAkq1JKGt3Ssb9/W6oTW9QpSoJh2lKbtOXlE4pE6WnuxS9EL8Winya5FXCee/SUn+5NPoHiJCmkhRJOTEaTno+9D0SL9CgROc9GeT5CSIiZJJNH0nQvl/K/EvGRstzJ/5KzZmM9jZmPqGnLLnMmXKaGEyKpSKaiwek7MuY9209Mqpb5R9Qt2oCAAAJBMArGFYdBKqiFgy1kUSACChhd9PgwABNwLjVdAhpCxOE2BIsFgyn0E4sEEBTaQVFgvkvx0AUJP/7kMT1gZwtm0UNYfLDN7HowZSz2RZ1kkHVdVIxnScDrur6/YwvhTt8HzjTrOgzp1KN0qKNulRUMboI374ByZHlESYESK/LWSKQlnptZ9/38kvl8kVy1fldayS+V1lE+rkCXU+9sh9/7f5+pSlrLX+UQV+X1l/8tXUAhXAhGXL/4w4Auo92/nRDUxVFlJozIWRg4KFg4MMN6pqIxaVTZhLAGMG8gbHgO/OuMTMMZgRoAGtVxhhkqBZJi4DgRQAAa1yyBoFDQkBoRoBS148MXML2tNSrQLiK7Li71PJiKHoptnTEuvFI8flgHoLAYZfJVRIfRO+1c/Vcr1caCsdK9Wq8/h+Oz+Px5O/mmkRSNe/vJ+0+fyyyTPpVayTvVfOzsD6eeaRpleIep/KqpfIp5H7xVvHs0tba3uzVul9b9nV9tit24KzPcmp2dj5SoaeZ8NEsssryVUebzeZ/Oh6r77+X+fyVAw1413kxgKREZJakSXLmgKgGhGOqFhy/AWKT6UZDFAYVA5oh05sanoGAjErmXLXpQaGahQOiTHVcDhVMFP/7ksTjgRWxc00NYM3Lb7No1ay9eO1oiSmOAYmEOUxVXIPWvPyfSmybRhjpX50NaFUqVQbKlkaFSvPnz6SWWWSWVVfyrZIu6S3kXl5P/J8iWWskWpRZSvyRAkURLUX+TUUUoip88AVb/Xec7/96/yG/E6/+Tmt47twZ8mdN1tnaZeHVPqEaNf+jqWjQsAqZN0SCLSKxFMLSAZmBTxATLBku"+
    "sFBQEFAYsDeefVoGWTYMssDmBREuoaJaSiFAjLQmhBRllpLNyLqLLApbcy7IGWSZQmCMts6zkKF30KKnoTF3xluTZGyxpZ0YZ3Q0dC6lHQRo6KDp09xSKD4pPHDor/TQdJH+9JwjRoUH73CR/7kknpI+gQvSTehA5G79Ammmh6ff03JonI0ndGhQdNEjRuTFukgeh6TkbnppcSPBMSCRwhcJ0CLvRPf39yNJ/RO70P/d/+mqAJQZQg2SoBoqAYBYFaokuc7IPHMZRKo4gznfN4oLPHUGGGGEyDQxEgZl4DQZgoQCUCSMYDEgo0xQHIDKqzMnUUoOMECJA6JyLCkjDiz/+5LE5QOWEYFMLLzWyy6zqIGspbiQM3ZTakRMSobuu1d7CVNqVVqmUkbI3i9ZJdidJeuSaTuJT3LtPffF83Hi//91N4fEAnQI00aB7nIHp970kbu7oEnclTOuQI0CSHp9J5MiRoP46elhiZyJ0p9OmzN5zUYHDlm5GD8YHQzPd/GDJ6FGi5o0FDB7c9QgWuNzOWtzP3YqnJRgAO3QBTQcUAIILlCsGiYYIiZHoJFhIeWuB1YRiwE9AQYxgzLYMsM0Hz4KARg1CAQgCiYwQPOBoYMKJozGHKymLjQ0TTEbulcvZpTfl7i41O/9JFV4tJb9SFM0xuqkYhT0sW9ptJTxNhN29cufS/Jovev0kWpyKiBZEl1KI9RL/lkSHKWpRX/X+S/LJgRX6uSUpSu38bW27zOVteP+81MWJmXrRVX8jjQ1bQ3foCkTIE68JuUmycb+qQQPJFIoIwrM4HIBgQOMGNDjQGMkRggDICEv3INCbGkQ0MMaXEA0sAiIOHN0VTDoRkAFQKXiK5jQyNAchQFKrsBCgYKDUmEvmrhCEaAKNEQy//uSxO0D2eWDRgzpMYrrrijBrJn5iWaF8hZMxstQX4GuKWKWDkNB8/fI40EVNIiJu+RZhzv3iIJQjOj/LL+7VrU1nw1//n4rGt0rHJo00aaJN6XRvQCMRo0aaNyTk/xdC5yEnInPc53SJECRCjPkhITIXPJ0BIiehcfQIXHxWieRo3vTFAoI0SBEgejQgSmjOvRkiXQO//7+kkg//7zDUJqwFCAhC10MImhkQOVC4QwUbDKV6fIDOBxgjLAEwCXT5ALJqDGMqyoYcb5AiX4MssHVgwclCLmiR0Ahcdd8TaWu9/1IJjqZyZfJ8Yo9UpDRFB63gmbAUpTEsD2yo1jlRBd2IvszTIpe+JMhqGvfLMFBK2wRvAXeL7v3qYAw3psmfjF/nEaAyyRXBQCV1dvsPM/5xtP6H+Y0U/95gCvdAnn5XcNcnMNyTnbAU4nVMT/NWWipKqoxvKA2IY+KGPFBWMCEQMIATGQEwEQDgA2IIA1aDRgHGJhICzszxWAwmgUasemkGBhJGZ4LmRHhpBGBkQtMWlAkaIosi+RrkCyBaU1iRf/7ksTug5sZn0QtPTjC2jApQZebEFZEYySDJILTpsGSQzhnfviiG+T4ASFnbOnzAyQEJSTZykYkmzpnb5Pm+D4s7URfF8vfF8nzSQSR98P98wGiGHw8PEIgDsBweIIgAb+H4hwHCDxOD4ZB8D/GImicYGPE0TRMMYziHgMAZiCIeH4dAfgNiEoCoAQ3KjUCIMBktlCmWKFy8sXLFS5eVKgD92y25KOgPEIIIHqP4CQEXCURGyFhhDGCyDFF2AoNJE6yumMi9oO0LgtaR5SSQvC4AOJVvT7jipUQ1jsiLwpaP81tm7LFzpJtwbRIto7EYDWFM0Vw3DANCjEyOTJAVyK3rwJ6LiuAybpoodE0UMUBiMHaJNTY6imNo1p4guc4Hy+2jpdC21JBBGhIKap7KVUyhpy+MuRoEaasF5oFEST2m+pjDKsITlAqwhhJgYgdLrl119JD0YtTkubgWiDI5+E9ey+ZFCs8wh2TAQIOMRVDhgIIby4FPHFyxiYqwZaeFI88BDh6wCUHKHhccPCx48PHzCljLywK"+
    "OAxwMFjwoDLSwFH/+5LE7QPa9ZU+DeTzQwEwqUGXp0HAiO6QUlR0THf0vaXyXqFhqOinvTGTFf0OEv6yYDWCFkkA/EnaUOaUOQxfQxWNXdK506djydumvq/yv5JXj6d9PPNJL55nbX+rVb2v97PN/3z2bvkS9me+eR7N5pvJN/5f30s37t3+7Vyvddr/dq112rtTWrnX/Vzvq112snLU1ibHE191/+rerv/3ZvpwQyAwUDDGzkRYIELtS8UQRXLAUKBE60JwiFEIsRhS7ZmBYiMgYSQOwoKLTpyrMEYVOdZLaCRdFVJtCtJeNUSdZEUSYRXXcu340py3ON0DZow2sbbO3Fsz4LOdSNRl86OgjPwuFhgUFQwAeFeOGR40ZjeHAzAP8dxw7xo/GAACMN4OB8EAAx+NwPGGwQLHjAMBBjAY4McAAwIEAjjgYEDGBDj+CAAEeCUgAAokLqH8En0TCwYzmPHmzN0OkTMI8HB65jVBsZ84XDVKNGZvACgSDGxwpoAjgwc3Zyc0HHHwoDqDGLNFVu7fpVKpCMJesAl7G+VRiC9lXNPUTU7SCJlV//uSxOeD2a2LRgzp8QKksWkBoouQXAwMHDxN+JOQ82UPHqDUCSHkOlDFShqlQ+cvk55jMQ9ULz9DTvkfn0pFVIUamkedTNJ2KefqWVTpqRnld/zSzSsLA9YJ2JEr8kileKmVfXlT2hVql4pVI9kQ7yPjzU6ecXDbUo7O169cuLVrXvtD3BrVrk5q1tVSqVSlQ4cZfFRIpD7VSqVb1VSTPVSeUhkn3+0SqSbzT/zyHSiIAy7ZjGtSXITDl5kV1TNUTMTCYIEHoqIzEAY0ORCiAYDXAQczAEwkBKKqK7NEVSwYrGqRyXJYKwB+kaH7Zq+yXzlOSm1afisV4+Rek0HwmUUaTycw/I8eo2STy9/PNLO/ln88072WWaR5L/3kvmkljAuCggf4ODBggMD4MHx/BDDAwYKOP8AAh/gxoEONgwY8cBGAhgMeAAxgYEBDQcBjDggUYcHHEAAFBHCToogAyYoH0gDg4opuAgowQBIBgicD7tLJQZa4vwARSe67iYaIzCrxhOAgyiTCxECSpYulWpu3jClqCIGJ0pBJTAMEG0bCHP/7ksTygR4loUTMZevCn7GpgZeLGD0iYmO0L5hL6qJ+vKdpeGApl58T1VvTJfoRIkgTS6JN7000wPSOnS9HsuBmRzyiZTFxOiISUnSIUSZMgFL3OSdyN7nov0SSJG3e7R2OxhVlJfy5z3WxM/NN1CG/zM1KUoggbjz87M0W06bD47O7hAoeOlyW0Dn6M2qM6GChMxawKAzGEQxYZccBkJgi4GpmfPiQgyREyMACnzLqDHyx48VljHhB8oF8AsKbxwGeMQ4rEN8RegHwHnys4vajoFhEgJKYgg8SOCrxXmjsp6SKfLTjgi815pAtVQKf6hbOzj/dF1ozQUFC+QAkaB/SSTRgAA5EkjehSFZKmhRIEYpS6SfSRPTQuRdybuk93dxZ70B8Uf85zn/OCv8/xQeO8U/ig6Kee/4oFIp/PHBRzvOf85+fOHj6fBV6IjQH0aaSFCdSckjRIHPf0Kb39/eqMLkB2Qy58AFjBlQsJbdBlagOIFrAzMpgWBKCV9zPJQaQQ9BNEFwDo0wGthCyKIjabIolmLaYwVEIhERpWXONo2L/+5LE7IGYYYVKzT02i1CzaMGspijt2clIZd9FdQacmBaOB4AgNt1M1qL4XdKaBu7KqB9W3ppbfl58lIw4mQkAMEx48iIUu4OFz/vx9RhP57nf//31lfd3d3oZyq6uoVeZK1F7qf2EYRWlspQ74Wyxk5qqNNoEzp6kowNPVapxdlSksp1RZRStOVbSJZG4hlPr5BdqQEzGowujNGfFgQs7MYiFSQqcDGYsPBQIxhkWYGZUlyDJgAQMdMFy1Phg8wJIVGIxy5IXGDLXXOIAFGr7VtU6VyCgE4guMogLFr4SQNw43ZHm4GsCcVpx"+
    "A3x7A3FaO0WB0rzeJ2Tt2OA4DfOM/nTtMCaD8NB3/3aEOjQQhXd5PJImJXveSKRVzqt4ySyz9rkeMKsmklfss6s7vtSZa1cr/+6dtTt2rOhckiOfv19V9UzKt/M/feR7K8k8/U6rll6rlVJlqlVPkMneTPFLPLNK/XnneTP/JO/7x9/NPRgAABk0yVJIMImpWJbl4bsDKgTEBQyXIMNQ8ROJTS8KLIiDGDTwlbigyX4L6Rpd4iMQ//uSxOcDlzmNRg1hL4OHsuiFrL5QJJ0lyl/Jiv1KEIXiKVysNEJAri8IpWv2YujI7Zi6NRhl5RCbfvu/dNbxmdM3l83VzM7fdmezdDPP3k03717NLNLH4+HI6OGxg0YPGB6MNa9VN26iRqzKzzSsZct1ERVHoLCzD3GlwQxDO7FKtUYNb8HjX5VKCsdnwlWMGlrFoA0kSFYICBy+w0aDq20DGtxZQMGBphJyESVoPmwsLQNZ0xWFhdaVABNArfDJ2XXqday0lNS/TZpLFLzZ70QvxC7EUxL6m0UAQjTBUUcmI0CZADKNyT/0xQiIzyJAhVgRInRRvraOKQViskk5zu/uT6SAg6FJF03k6X6RGif+R7t1CuX2ET8su8PbR2VXP3s50UlcPc57R+ZU3K5xwY7AediGiS3XH58VcAANTi1waIFozBTMaIUBBKZgJJaExoISMAcVcMBIUHDAT6ANIw2Y1bDYiBUhWsQGla4qAGigkFXQKYTdIWi4yIZcgMeRNdFfxFcWaLITeTfZwkmCQoeJtoJGdJIK3vmrsWAV43TfJ//7ksTfgZTNe08MvLcKw62pmZwleQ1HyrlerVf2tWHCr3StalcIA6P50r3TU1c/SbKxMop9+Yzzpp8mnZxKztfa2tWdXNbUfDtra3aFtbU1n47anSEKxCHfdqztSuVis6tdoqXzv3z2V8/6bfpuf+fpk0vPM/mfP3j+aVFj1BwPTARhod4YZsDJNt7yXo00zTkJUmZkcje9Rs/nRk/m84EIB3ettDdA5gSAlWByHDDnm86ebOH/TKQRi9BCJnZvUl6FDF6kWh55ZEUWt5cyZaFgQYECV9EGdRFDwvZhxB6eoe9aVU9X+qlUhy9PLM9enjIpVTJPIvFKpnMjACrIZkGGKJvFNzlm6qeVmdkdiKW7tKVistHdS+rGfasj52Kk3PM/zIdCGKpGORlDAipB2IL8qhAACdU+mABI4bg4BDiIyY3DhIeXhwvHl4GmDEoA7cZAibciHAB86ZkAa4Qjwb9CDiBtlx1ZgdvOO+BpEO/A5ADiQhEiAQj2YASqUOQGAIDyNHkcMBwErEmIAo8v+KxDBNTYaUOQ0sAVYAyWMK8VpYD/+5LE+gEeJaFIzOH0gkkuKdGHltGxlhHoXhFDbaV8mxuq0mauVnTKZdqx21O1efx+E0/R7/yySeX+Xu1erFe7V7U1tbW76tQvtTWf5oH4rVY6TLpCELP5WfqztbpqVivP8tZ3qbevXqZfSyyGnPJLN50b+9eP5UVKi3pjItNn2LoHSbysVqvNw+T6dNbtXq/q1X90r1e7dq/90b/wscPamesWrdMwjjDHBCxZEx3zj2S/NIMQHGe+SlE9pgn5kkRjo5hrQAfmGLEwdYIIPgo+hxCGg9GNkOCH5khSjaBO4LDAUORVFj4IDIIVTJHtVXOmC4a6Ewy5UUUQuReIOO1dNpx1INVZ+uaIrzijfSa7EHheV/2Ut7Jv/0HehcdJUR8nIUj6aaaT0T+3k7r5PZRzAR2ZcteXMtKuVqW86dFNmbvZ4Hz/2fwYF43HPIVlpGTOxiWLxjR1xCjIRS8B0J8hcKHJp8lQoXIiNNJD3/oOn+4KxjRADJowUDBSlEpmypzGE1+ukaMwLDwuHBQELzIQBcxyMGBMDTZ02dFmqdGc5ct0//uSxP6B3rWPPq3p6cNZs+jBnSX4zBYEsIgpjlYEE6+nVX4+bOV+K2uqreztBRBRnFEvmMxl8l+um6sZZ3QU"+
    "LqUXxv3UdB1VrIfk1hYUDFkOsovlEOrkVf/r5av1kyyv/+Wr9X6iJZJXLK//5Ar/9fWXyuWpXIKIfrLJlcgWspRIgQKKIFctxfd7qgIM+qBT5po2tUQBVgYRlQAVBgsZDmHDjSIvsnoIhZg0aEYWIAAMGDQCHAJlK0LJwchJkamgwILmLIA5qmI0aBAGATC3wldMdVyViLcXBojGNplJEaaKtJUNXnJF5t1ki8n+LcJTCANYweLS9auEocx7WLztZCdwrTtfCcyYGY7yiWxLVo9wLpWL4YI1q2CCCKKCCGY1sEUwxoz09RTDHMMxZTk1c7rqqX/9M02f9t5DtfLX/59WhepnlXmK+JcW1gkCwsFgsyvmSsUoV8S2NBXxzBMrJmM52RIouSFTgOcQshCglIPFGJ2eKxWsBiwtSfS4WYgQsZeUGCTHHy9pl3AZwLAQdhDz8MEGfCFY8wp4M5mwHnSCgf/7ksTfA5YFbUgNYM3DM7LpBawyIEcBj0kL3pjoFF8B0I//qdr1f1MZ/S9yn15oFNUZOPCyzJISJDiTIeSItWheaSyJN2n9pXkOQ1eX17tKvOJqVv6sVrV3fVivVrW1yyS+b+T+XvZH08z3zy//uv+1u2prav3fdf/9rdNbX3fddXNbtrd/ulYrWv9018+Wp2rWl7JK9VD+VofzvHqk8j15NNK+fPv/5/ME3FIrNiNaIgQjECRMEgU4zBhlomGWgJYGGg00xiTNRIr1MAagtaNDbBWKcoRZ01xE5CYpBOgCSITnIhpcg2pstBtm+DC43fgNuC1o0278t6ymMe2zF42To0bgIJwPSJQJREyEhe5NJ4EpkybnoHoGj84bGeyjP2a9Su57m+zHqEI+MPVdaqQKMNbLJzz1CcqmT1HPjnUpBX10tktLbSiuWuG0bFcymWaO8WdAVSNcY3fV6ggCKRlkBlhoQHMMQChEaXByEwQYgYCBqRTjBkUBQ2UCLAjU9OjD0AiJdk8Zz7RMOY0GjXBCDRCgMAKkfguwYABdVqo0GNP/+5LE5wOapZVEDOntgsutaQWspXkFYyyWaGMOXWCA42BowPJMEIP8/iailn6rgCAmxSFEUqMR/eP0YY048ycK831e1E5BHgIBO1afCvOHkoUs71o//fzKR++eP158vPXir80sz6ad49lQyVeUk87S/VTxpVR/PHryVllfNTJOwzSdjfMLMjWR8+PxlZ3r995nysZfM+dPH75hdIl8/ePGpqTDA1yImaaWeR86nneSyPZZfI88j2TylABABn1JacIRBAdgZgg6RoUBjIMuwBAoWPhYevAxwVMQcHlguvULD1OjLwh7GGLgIFMeETFCwQtOGCV4v4XvSCTHR0SAfz1PKdJjrwf5ey9l5yX5Op5/ZPJn9DdDdDZBOSLyMKhEDaDiLp+Xjx8ZJ44enJUVBax7yotHplovj2LS2VnTsvn6X9a28vF49OHDuePfy/OnDk9O57/O+XJ+f54sjwIgtRIsEWSJqUUogR/KLUX11T0fbKMDpaPwGIll2bF9C0BAGGGN4RIFqTLRAJSmgCVLpqdnUUTVEobfXVN4CTEVSVRZZA8B//uSxOmBHSWbRC1l7ULQMalZpptosqbOq2BV3DwzTF2oFrvU8WKUTBDpFWT8jiHlhRRozoS8fysrI1tcyPk756/ds6vZ5++ZCuuwm4YhtRrQxtwXB938dXkRj6zWXe5tn6Zn8dLx7LWecT5MgZamsx3RsuLutR/U9X0Ux5yJOUi5EbPtOJt9PiDx9HDX5lSAFfYF8hcL0AMSw8ArOLUwRaxIGBSZxf012eEKiLfoqlnBU5rUW8HiCByKoqcdcnYIHAJqX6HJn7VE20N6SIs6V4kZF4ikZEVzqNMmaGulwWSM7VKqVflfDjQxoeHxJOv9TH2qD4mlXxyr05ooYq3qkYU2+Z52aR5K1Ilmn75NTyvJXqHSKR9Nz56pUyHvlI9XkNVpxc4f1acTpXq5Xfm61Kzunaua"+
    "le6dSSvpHzG6nfPXr16/Ye8Y2uTyvZHsrB5DwlfnYX07uhyle87l98pVUpZOhr15O/8kj2bzqgBMfQ5hguGGRsLGQwU0v5yVnGVii2piASwYwyow1WWBcIxiwagi2bAzLAEMD+hoVPRugbUyl//7ksThARW9hUoMvNiLdTMppYw9eClqstGAm+ZWtEGBqtSsYo/qVqrXgog1cwiq+piwqdTlhU75VPVK+nlUiGngq3s3mn8qGqR/J5pZVU/mn7175JJHs0j7rLIFqV1LKIl/ll/8pZFYMWXyyf+t/3hv48tlv6aKjznzsP7TLRbiLHANmGw43ZoaJGjA2TYuAJ517aEgIYrqmmWjC4cwjBTozJgiKs/QJDhYy5c4RBkSxoDtSCXsDSmWINimumqokDlimyxA4lLGywX0x0gE2F6L0U8mommLeTWZw+bOVGf/011GU1/FCNag3ocWZJyRIahiHr6GIYSAkC92hfaCRoeh7SvdD196xqxHsMjHPM1v5JXj5k/7Umla1tUv8/klmlkeSmgjF5p/Q9eaUNaV7tPXmjm2hyGIY0r6GtCGd07aj4Vna2tX/unX/dNfdfuu7dK9lP5rfNTI+kZu9fzv38/88iseT//v/5fL5wlAAAFgC8aa6YQOECgJqgEDQy0DwIgFmhJTWg54sNPgEgd9PmEgc4kARlHQqtSca6hgyRiCUQ7/+5LE4YGWkYFILLzYy14z6KGsPXidPiBBkL3LxcBeDQ4S3Zw84Il81Ab2whYtp+bduBpuMU/KGYdWayxKn8KmLMFrMnfMa95VGBVpw9dYh/pN6BO828+fzo7CW2aEobmqFVEnUQJARwLnctRZxNrtIRrCNmeobKtVwomBDcLiR2AILM/L8xAANl8A0cyik3oEIejSgLBxVGIDINACi4uMX2T3BwgQsEUDSoFWF+CuIUXFxGdnGQKxAa8DiipIteBSBZIrJLSvm+BaZEBEEySURi06bKIDOicHyfINMnXPknYNPmkJ+muNtNGmmOaBo90bhwK5X9XqxXNXdtfdKxqV7r+SR7N3nlk/VjV/+19rdd32vqz9qddrd9qdKx21fuu6aurf3f8s83a1f3X/6v/dNbU6dO+77o4+r+rZpJnz1VND+WTzyySebvevvvO983n889VgAEiQ4OMZgYAIYeI0EI0EoJJDLAAYaL6OQADNV+VkspM2QDkzS+xGaeIYXDAIYZtAYAELlmiiaK5oipFr7ThZUu1iDkE/E9R4mDtWPk0M//uSxOIBFQFlUSwkfIswsuiVrL04hhIAXsYRdWEe7IhCskY5HjCjXSvakZLJPPMmXcrHNKxvyiahfvZD8ZonA9aQVw5D/r5aiBRLqLJlgUee0u073SoiX+nlPTSblyrZT1Czisbd3TUkIMEIxQGAYwDFADL42JadjdyBgcDUvW6aS3mGjpEnhzsRIRkJMZCGKkCBowMWMCpysnMhFhCLGBgQ0vMgWCDJgxpjCxq4ohdHvQmwaAUsZA2FC7lDIAIMBwEKgTGGwNBDgIGAJfpfo0IDmavqzMQB6KD2DlgCwVRt+2AvxBrVIPgVyICpHLpoHgFu1I5YMAshDjkQHuAEAIDwO6BCm5EmiTEqJyBJEiEz0w85Cm93/703Jd/7kIlRJondEjScn0kfSd+95xE559Ehd0npkpEm9xEiTTTQ96I6hROJUAEpuJEQFkJAKSJJF0LujQkruhcie5yHp//9NQJP4MEhBYgbKbom8imgnBQwyHAQOiRxQSBgpmLpXtnAIbep3F+xkkanCCy5AJIQ7jSIKZS2L7Iq/B7aIRLQRWJhAv/7ksTuAZdFhUqsvNbLfbPoQb0luOG3Bv33fh2bAcivVhKFayEvMBC5WNHSSq+d+zSotnTDqZ+9YEInnePGSVSnj92GY2W1/FlkiAOWWXyBPkAAS5ZRaiCNt+mzZ/bACHKaD5shcbCed2+nqbA+1MWXcZJKXxx8t5Eho9aBaHmye9sDPK4mH0BU"+
    "WZlMBn4iPEIoRhTMkwqSM8YMJaEScKmQJuA2QCizdkQJACh9OsyDICETWwStaZEIIhRkSJioJxwphNBuFpkwFYgZa7DIsJAhPSYICGUiEwioioJLLt+3NtkCiFRaUxjQrEirLFrRpNhnL5OpGHUdJ1VbURnWdF0fdVW5JMrAgtQ0EZoXSu5vtatPo3nbU1nw7TbW1O00TV2fqtVzUzSTPX3nMZHphHzTzEvll71NvES88k3n7yd9Iqp5HrycnyqU3eqaZeQ2dpmk58IbLMpZlXOvzTPUNMtDH6naHhfV5UNKoUk6qfTyvH0vnlfySvZfPJ5pJgBNsIHUKhIhkTE8C5jF0OhdAlCQYKy0xFPl+xhAGBrSN9AHDGH/+5LE54OWTXlILLzYi96zqAGsPqDUZY6r2Fg4xd94mVQZARqMBvJsxB6xMDBHqXpVOpJnpsKlDJJUMQ5eLCWJ+8mU7+ZoneSyLzFIzvvJ5WOTyeUOh0VRoWqFa1lJJeyupUPls6IMD3GR44bZHd1aqW/qWmd9sqVKr1ZiSleUJBkqxxI7EnpGajGDA7eGRIGHBgAOZQEYMwDkAY+MOmEmaJ6fKYoARAJSYsgtUw4IRGTlozjEaoS8RNARUTlWCJamCDRZNKpBkvslQoelWp2IqKaqGqtSuiUlf+nf9e48ZIJejCyfCt6Hoe0tKoQxpnPuSR4p17yNJTyIY9X5HyGTyyPfN55199M+eyyvHs0r/vpu7YJXrN5p55WpEMnfMD2V55rbx95ca5V7vumrcs72SdTNMynlfzPlXKh8qpaJZ3r1/K+O9eVCHv1O9U8rydVoevnep2l55Jp38ikVHmf+WWaFBAABFkj9iBw4OUL6p9Al6hLAJkIGRCPAIBQckYLIODBiI5ADEAYwVoGyijyDwTngKwVTmwCPAsmECBoImQQ///uSxNkDkultTCy8tQNrMujFrD4ggNJVO/orBNwBtDOWS+WZIw7hFhGkMXwrQqgrhWCNG0hgjKHL5tob2lpaENQ1o7QhiiNlq/VzW6a2pq7tqme/yyeWfyPZ3nkZnk/7yR/53vneyyiKjgvxeOxd4v47+Xy5eWLhSy5YqPZQpl8fFcsIuODovF4iR0XAFYvHRdEWOR0RAi4iRB4GAYXKEotEsFAw4LmFkQYhNqDMwKGiye4kMMonAQ4ukTjJwNlBzTgINSFhJUFrguMAVDGonqdl97jlExExWmLvYUvNi6iSmzSby812SZvadTNpL/N5Fm600UTHuRH70ScG6/MslEA3qb7stoJbTXKVa2iQwAAMbb9szEmeJlo7NNmTTuTW5ZP9ZZMpS9Ztydto7i9+YIEO976E8Xr/bmPnZ9FnC0zySV3Guds0mrAdnjdMgiryNGCJQ0EAtQRBBdUtWQumMkQpgtIVYMYYwBjBpBA53XBjYKMMF0VdOPs6UzSjBbhB07AC4Rd4IiXLBN0k2cHYxnikmXLBJyA4soiQzmNxtNpnC//7ksTmgJiJhUkMvVdC0a9owawZ+O1OnyLBS6aYjrL5Vw6Ku41G11PhGXXZ26Zau+6a+PtN9CHasdqyfv50PnmfyvO9Qx4/fvJZ+m376SXvZns75pm6HtL54+88sskz548mezzPGlol8r6eR4pJVXN5OhiGPFM8/ez+eQ+n/VMr9fetCtcXSscEPc1f+35z6KzHr2923tTgkPYN4QgRoYaKZdARAy7ixAENckSrMIJTKDY2KykHHBdhPQwmQxU1GSVU9BzrDL7CJVTcxhwEMaqBlolkVqNnGSnIboxRhbvN42ds7/qasUiFPJH9irSECn/TFvKD6RQ8D0RweACAZNFsfjVdcfl8eVs2zU3XNPN82Nl11PXWU//W11f9VQ2VVWzY3XNtY181Wbsnl7f+Z3XX0/l267hzjNrTLfPJcPQ9mw/mg8qiUjj6ubraxsarmq+qqtrKKayn/rUAT6gNdYK2CKcIEJlANegKMq1FdAszAvXKIRhGRuQUWF3gdhkI"+
    "WnN/kgwzpafzcQcIGfQKTFfxeqBckXqvYykAhVOlOlPF7pP/+5LE8IGbVYlEDOHzCvg0KVmsrXgXs9/vU6k6n39aq/r/KmksnksmZFJn9knyV7nCfuQoEQfRuRpC70J/v6BCi55Loug6DpXvyvDKKZXn5xeiDiXcjT6P9yXQInJJ9J3cgRIXozhKk7uRoE0Sf55Ei6R9CiSOEn/TIE+HUJ9PpJIndGQI0aSaFP9P96FAJeRYfgyEEA7KzTNBRhkID4AagCGEfzYmBjKAYQXDkI+CaLJosHcQdxINJBkIPOK4KnVOYfqSDoGnIfN/VSg4bIAaEQhaoDgslZGOgk48JqzSF3yVK5py7GkNMUhJmlyf2kP6/rZff8XEIlcjTEaQmBBNAjQogXIQlkC8ik5RMjdaXQoXCnpO/SO96Xen0kxQ/oukid00XuNWY/mKchWl0T+m5yJ6MEUXd+96JEmmj/RvEReqFOTDEcsVxryPVHDkIaYdZKW4DM65keUmURGwIGRBiQcHMhpmq4waYz8MBKBowwlGKhZQ0JznYETJojjQ5jqH4OfqAOjDDwaMASyYUNFAAwZEMhKbrXgQtaAhC6L+jg7F//uSxOqDmAGbSCzhLcMbsOkFnCZhG6N3R3J+JgFAHtOJ1IJLIWMdQ9RPieE/eoeh7x9OZLW7dqx21q0/U0mU0rVZ1Y6dula7l72XyTyvURMqJJJJ5v/JJJL5n0s0s0r+d9M1+aSSf/Xzqzht3qtnfVL5Tdfer8imeqmaeRVTzSdVP376WeVTKl5yRtCqUzTM0TqZokk77vOqF6ST/99//MeXZhDjJAiHQjZcgHUwTES1T1GrQEISjFrEqn7biX3KwhIUEtGE8l0GSFvkuyQKVvusoI+aA2BlC+DfEyTZog4EabQXTUwCZGyaKsLoiD8Pw01e1sqENTyZ2ysjIyTvZ3794yIhWTTPOzkyWAVj8rPbC9zvYh6F3v2O7iLvu8Sd6nYpK9h+pOvJdUbFlghjIv0kDEdeWLZ4iCO50JPdRcC0hEGy7r97vY/Uh0nulpgARKphwG6EAB0Oo60pQaIYQKk2gOQ0Dtxw4rHM4JwzGGFCwosIQhZc91wh4IONeMFLAJdA9cogGL1F6QCkHCItqVoZlv1eotMjcNFpbD+mUNxUlP/7kMTtgxstm0QtZeuCtbApQZeaoYhx5GWZB5GQNkOIHKL4HKbrUcLp2fPX5JkOUsyHGkvmiqeq5lYr3btWtbWrGs4lcrmvtSta0Kbum/h7oOn3Pehck9NEl00xIiSe5Pnkibpo0JChRkqJJDyL8UvIkuh6ZCSAUmiQpoemkSkKaZKmk5AmDB4jIELyDpEyNCml+ki6XST/eYfsGUTJhAIKXaZgUYsWIyQUDAYYBlyLNGgIHMIcLipsBd4cONc4fzHBANcGPHiIXvLSGucXuR2HiFOl6hcRNgdPXgp0kEZwj+P4/z+pjjqQ/r68R46AiQPiGIc0cs2le6GNC/15DmheaOhy+vry+vftLU1K04GpXq121tSu/a+7/a3X/dO/NN/5ZfN/3neP/J5JvJNNJ+/neS+WfyyS/z//zPPJ30/k/8008sr+Z88eP3sryV2+fzSvv5JHj2XyeX+SIgAABHpCn4aBWxkafq0hCteaexUAXeQahws67oWUIBTEgZKIQhgBKIdFsAYBQgeA0sSe5SbitLZm3bDydkT/M1hTTJE7zv/7ksTwARr1mUrMvTjDCLIoway9OMx2OP5H23bSDs42TnkILkZ8FSdPowYsv6/gMo4vUuMW1KXaYRzzIb4qYmCCBGgFCZAkmjJECZ5x5AgefOEncmeQo3+8zmdjAvzp3NLAIbv0DE68O3gAbo9rD3LveqJGW0BBBBUDIBwGdNRjYeEtoy015WA9O3sKhmkKBljeFMsoOVcIRChQoyg1SjQ5jNjK4VEAhRzMpKmyUEEHbYB1KEwKhI2JCjFpBEfNKYITxELApESKlpS7TZ0m12JztunK"+
    "kynMk0uxtU5aJTlOldqSokFbOZGYcB0BJDkPkSMxMjFDM0IPTFCDkPESIxMZkyQ0RkiRmRjKEiKEzMzFFDEtLC5dCtkrxoEzHMMUo5RmUoZkjmTGZQkczMoaKUcxwwRwQrClHK+KYoF0rYVpWimCV4UnR/HAdrl5zEDU5WQIzmFfEvPZMoDuGOOOGKKZmYo41w04IGEQcUbwarKar1JQwCUg4sGDxIqgyZAUDioCQN6apiZ4gYYGYIUtcZFGKMkgoaCA5EDBSAdl5aoslBr/+5LE6YEXAYVRLCTbC28z6NWdMiBftDuikxYSGsJDA68GkNJ8n6qMUTJ89EyLCTw25CwzNJiqZfftL6XqR/PK/kklmQxDpXnUTUQJrWUtXIkyyKyH5f/V1lcvkyvyX5XLL5YOFrWUjtbcUAJAbOPZ9wYBxN1/GaMyoHjMnaz3YA4FD0IEYwFl5228ec33KSQBaXA0wHYFFx48UUeIRMG8UugyikwzOiCoaAMQpBSdDQELmkeApwSehzMK4mcJnw40I3QJF5lymXGCr4utxDirwtGXLZ6uZoKYTyxV8GfOKyalizhrYXSziLPuqenctsrLmUJyU9K5EBvndid+SX4u5Dd6aT0l2+IjpMiFALAQ5xGTIiBGRPRciSFKOfLcoKbjEUnJnBWbFkno3cPJvSen0kSIgdzqBLpvcBSaJGfekjRJ/kjyR3cmSE6aJyNJAf7plfFmPUL1qfspL2FXq5kfPXjWxPkJMJNT+R8/nmfyTzdqUdQxeOKSsGFAyM40MHRbODBA2bl1owkuBRxjy5hQgYeQLM85A5UMUvYykXkOfDPh//uSxOYBFxFvRg082IuFs2lllL/Ych/IvBIJMdT3l8V5F7wuWTJjlpvU7Xi/68pMvVTtAtIGSqlkknfyTSaT/JJI/rVpI/wfEHEIcHB3AdLDYqUlChcuXly8oXxMJhn/5aVKSxXlCnlpcoNS5eWLeJ+D7Gf/GBNE2MxMNi5Yaliw2KDWXGsbDYqWKFpSVKcbHufgAqAGoCeInFzVRjQ0RMDDmTDgwEpWkIyi71XgK5KIzmP9GUmJYZU1nAMSQwiog0Y6pVExkCKrS6KngE5Dopqp1FQsILiUiJFSsTERTVau5dsnSCvqHNPf9K5vr1x/FMqR/oq8r4JCBE9E4XEYkBFMRJJIBSUMGz84XCcCkS9Sd0iHvSQn0BGk469P9EKT6RN3oUQMoULeCuBwI2ES1nqKmo1AVCrLkMzNWawWNWLSnIvh2J0aw5PcNGMjL6V9z2f/rmhhI3oCDR0BwwiVDFxKkLhk2QiVYuYSAmqSoIknGSD9TrGEqAHGb0UAhhp4QbNOOLABgzBQ0YMwxlvhgEFypmTBNNNWVMMCpQsDGAYwCf/7ksTfg9Wlj0gNYPFDHzBogawluUyMUYRNYq09K8SCrviTerxuv4ic/yJ9M/7SGzSZ/mktKp78npHgpZNf/5Jdeekpb1NdvpokCMSu6AX4ef3Akn3oUR0k6STuhTJSZNG5yaElS/edQ9G5B7+m7zBSZiZuB4/KUNvnzga2RmdXpY5nn/Cd7kD8MiG7LHTXL7DDdlahysslH/nxAGhoGwDAl2LMgwCvlG9uIjBBgcEmQVpV2glQVIABQEWZIARYAzQTNcK3RcUEGkCQY0gkMdY+zDBGTHDUUkV+RswAQUqraRKqdKdUL5Oq6acVDQUb40LqL9VtdVMWiXxGXR90qCho6Pnuf4pOikUio/zh5NNGj6Tu9NyXRI+gTd00bk3dPppv6B36aXQpdJGhchd//+7uRvf/3fuS6aEQpoX8Ppo0/0g8n0hIieg6JEiej7kkQieLuciSQoHJOf/3/p0wAGmYwr5Bg1PUaBJ7BYEtEGAwxQDRpjA5gxoADgAQTDC15atyCEMGETGKCQaYkYW5DCJYIAIOgwuwBCE3QUHlCsLKCIL/+5LE64GZ8ZdGLOkvwwiyqNWspbqiA4TADVTgY0QzsjGzH4jDQJQP"+
    "dNotXI4mDxHotlPxqRjKiEIeM8r7n+TscZxu5pZydJswUh7L6MHjnjKCaFCRdGjRdyaJxw+SEPS6JC7kaMjJUCG2sNnTeRFJcMR5yU12k1YLxlcZvwtBBi0O9WEd5U8KIQLBUtEufC8YmqOZtznxRLDGD6qEBnHTmzTGxCGFUAat4GFCIyYoWhUZIyadkIj5ik5kBRhQhpjBnzycpnhQFTBN8gdmQTGyP0FAa1mXwRURkEkiSE2W5NxQnrMU5WY2sZWUnShNbeMNvRUSciFbZkVF3AP4gARwcpaWFksCJEpEmHoJUWlZZKxKSwqx7Tgxzwwh08ckScPz0uysYLKi0rn88eODJni6XS8Xy9P/Gf/PzpzOniosLZWWC+PYe0e0tlvlke5ZHoPYtKyuLke5UPcewlI9B7lhUPbHuPYqKuVlnleWKgZMtMBQ8u6CiaOKCkPLVQiRyRzEg9GX1EjuQRPpowMICRgAZoGE0fQZKFRk0BHMuWytfici//uSxOkBmXmNSK09NsNBs2jhrDZYHspbejZWXIg1LdG2mfmlbPG34lzZJWtJVS9A4rAtwFAKm8ByU8RoxQg7+9NARu/6SXOxjZsciV+ZQrhJyP9H39/6XRPf+khSzz2mMlVyvYRnPffnOvU7j92obLPPw82Nbld355lUWl7P+RXSgANZliiZABlYySwVYEQBQ0t2FSi6xjIDI6NJrNGdWPngkcKnkzUvx74KuCTCAR+GtsxWBFizhmcHmBTCbhf5kJf9n8lLeMnXW46XrVS0TjPjJkk2qFu4k4LOECKGaeSZw4S+F/G+GGvE4Qw+VJKqHkzxFv0zOmTCRD1MPH6sVisVxv9WHCb3a1crXSv6vlVD5STqiaabvVRLOhz16/neSSIfMpH0ikPx7JJMxSMPTck6NnmkVsrG6mVr1iQhWMDK/7tqmQtWPe8fMT10/mVpkPENVaoUj1eVCnPtSIa+eNKkeKVVPZj7aJ//3j/vP/PVCE350A7fDQ8ArSbq+4YcJLEo/t4xUkHLVMqGBgcqGRHEEWRLUKYKoFqhGMFh3IAQ5P/7ksThARS5cUwtYSvDqbQpJZw9sIoGZl+ho5TQump3OGrJ+OkUKGmMhynMZD1Sh8hPphGRyhUzTqqfyvnz+VfOH+cP8+KQA/nw5+hT70SSJC/uQof+l+hchd0+/oumm7/u6L9E96TkPr/fV+U7v/59/3but+eV/MrbqMCzniJ7ukjcIkYeRpPS7uh/Td+n/0z6BzGjDFgjIikrTPigUxLBNaaLBmXRkwxgRpnCQXDGwwaTIKOBR4saCjyGIwIjA0STDdQxsFWK7BTKcQJGCwKcLovi+SblAvpOBfNGv9MSNpioJkx1dL4SPdN8Iw6dC+dE61C6DpUEadKhEjkHROE7kQhQPSEUUQlxhO11mUNZAZLWmg7nJdN6D/oE3pv6aJGk7/ud/0kkKNNGgcg7kaB4kc56aBG56aJCiRo+mHkXR//iHzD9GIUcFB2NlDVVe7GGTmfmMbaTQgA3xmXDPRkwysGsSKKGmUKLQhE9AEmDFNaBig82jIQSYPrU6DwIZmwDD0jF5i0REhQVDgAkWHPZQ7qQD1LrZ1bV0uiKVoVNPK7/+5LE3wMVmZVMLL02gx0xKIGspbi7DmuM0XdAdR8V3VmcM/faypm5cbmPBmDD54ppBl3qlViSCB0UkyQLABROeQIHoHoDyMnQoaKnpbRa/MtV1vCki0Zcr9uEYGt8hc8KTJW4F/qHV880CqSccqGQ+zc9W/FQDyQiQpEXAlyIheeFPJEaF6F7kZKDSBNN/Qk7wIAAAE68D6EOA4tMPXGJQzMw1w2ACCBc41jwywLCF7xxcLPhZ8MfGeChcId0KGPx0KOnjYhU2QMfLTDoQsHwMtAoRHVAscCqeTGAg8Cj1O3/QLXu/5e9T7+yeTKfSDf5UzIWQshfx/n/ZPJ2RyeTP8/4wwqDDSOMMMMRiMMIMNkflovD2LR7j3Kh6SrL"+
    "Cotlg9SotK508X5dO/l8rHpy2WFpZyvLB6lhVy0tlXKyuVSqV+WlRUVZbLfKxJSwe0exZ/HtHoVlXy3/LDSdVSkKY06YuMCAosJTXQHGbNiFMMliKYZogEDzBDQoMAzQgGEBoxisDLgOM2RItjTTuFZSsRm25apgoFmb9s0LTiALM2Bi//uSxOuAGMmZTswxPAMnNCihnTXwEyyWbMzfZZiMkbclyGq0MZUbVIs5WGmbsyq9BtPebMy3wTekHhZGIxGkjE/cgEDkaZwCU0REkgek5Lpo0B1I3KMI1VzjL3+exGhEqXE6H9C7uO9NyEjeSECb0iN7kD0REgRCtC5IiRdJCfPuQnUJ1NJTewSKMbJDCC+kGRuS6T+QYkfeoyoQWbAEEYMGFBZKTK2DlDQ8QlhroISJlgQUGm0NsAM2bM1BMOMMMnGgx2S4gHGzAhkQAFY5jmCBsQznNgcKAVrNpYiCUaWaRBoDA48iYWUzeNqxMDZtG1VFYmDNUflmy22qsE+9ccmBINgCBoOg16bwVBj94MP6T3I+9EmiRIEX6bkaHpu6FD///+if0T3dEJuiekjQJJIkv3oEKHpIzyByF55/c9Cl0ZMhR9B+fc96FEKEQLClzkSSFECx86gRESF6E4QoUkBKicTO/6FyPvTVMtqFA4WRKfMgZSrbQtELGjAkjJxguHZyCQ4WAgo0LDkRxjAGCaZhgINPTtfILHBKyu1+lYwJHf/7ksTqA9lxhUYNYTFLQzLowaymKE+LHAoF8S5KuXQU86QKPVtoKCiVvXxRurRe+UbjD5RlnH+zt8YzRxt1o1GqABBgwHw/AYYOAeAAy1KJcoh+V1rIq/5XVyv//yyCv1l//kCuTWr9ZXUr9ZSuTJ9ZZRRXJr6+vll8rkyBH8h1leZFuKen0ZzfPlFP9aU2fwEYY8wWmT4NF8REhdUyUTMVEly6AiDON++b6JoxG8UYegOMMdUBYHDoNGJNGMjEV2CT1URjpriATl9lOkGyUSHINASjpQKNeK9Wlrsf9eSmamZIJChpSARFBha939izZn/pG6yVe92649+kkjwRKTIrvm4klpKe8tHMf6p5TXrJn2IShXdBXQmR6fxRzFKJcZI1ka84XLDKCI6iOFphBMBhcT1CFJiZKUlMVqiRdFqlWnQkOls2SYh/IwM5RbpnVQX3qsUQdWtv3yp2+y/7fdufA33zEviNaUAAIZs5dcWMLRI9NbDmWAMgTyITTWNVXAo6MjNBo8hNMMcONMc0xjDNbRVZkNGEA4GDIgmBqwoDghr/+5LE4gPWAW1IDWTNy2cyqIGcMjF+lGmasFH8mx/GmmnY/SYK00FcPtWmg1NR/q9ElAjkdI+evJES9TE8sn72V7M9n/6/M+ml806umezTTST/BjR/jgo2CgMBGjDAgICBA444OBRgeAgv/jf4FghwQ8GMAg4IcYcGBAhxwYwCNBjgxuO4Fp6DBrUxhWAEQp4GOFmFFmLPGKTxgIFkUwOCgZqrEjqOUGcckCBBQtQjqBnws8PfnScYhw6cZz4FxU6XqjqjqvMcESBko8QmyXyL2P/JH9Xg/smknyVMdkDJ5I2QIHoWdOt/vipVGqBStALUArFC4ehLCCJfK5dCcrUNDP1yNctjhglfFDEWCmJZUXwysWFuYoCpMrVkaAiQpMEMTENDQplDMzKUZmhIY3RozCUNacQQyhQQRmaxFHMES4wP4V6+OV8BwvPxyMIFq9esM4kUMxIccKxeZoSyKV8xQrIZmOIYAAABkEyYEFRJp+jBHU+1pS9TUrAEgS761AUHgFmxlgBaG+SQgAxAywwc4DjUBAWBZKBSw5NFMwQWPgwR//uSxOOBFSWLTKy8VwODs6iVrLG4TVYzuUJnlkTQCbHaPs6R5qBaJaS4l4to+kJDKaSWH8dRJDny6USFtq6cWaWWV6xu2I+WFhYu8Ur0vnevHire/+bvF9+dNGecPfPDD5gqK/2J7MmZaMpYkQIvrsTg"+
    "q+JV0qUer2d2U0HTlHyZLKwanJqMUpSKhU0KExQRk6I8K2DLiJDs1DLECJePyKFL1rEEAbsrEAwgcYXpayVhrIUuTPAw6p0KkKgoKpxGEVwM+Z+BinBcQtKBBV5SYCClpgM6mwBiUxX/HRC969gKIOpfaUP7ShnQ4dDS0of+0tKGpl6iDSTCITEz5+jpUkabul0g656JJ6NP/poXJIULk3J/u70+l/+l3p/vS/6aXRI3JJIn9ySfQpfp9D//0v+iSf0un+k9/d/0PSRdPo0CLilC9N3Rf/nXOd0XScolQAAAZY4PwQOGGCg4O0McZRkZGgAvGlWg2Fgm7wEGNg5NBgArqKvsAokxjDFZStV+EAa/i/LZkOjkN6ypTFOakU2L9tuuyWsqjK4wHQcg2XIzk//7ksTlARmlm00svTcCpTGpQZem0DXoCFCRguHSFMUkB46C7ujTQ95OKyfoEk0KSfeJHdL8PvFku8QORJkb0k0KJyZxGmicRvRo0PQ848md6nOBuR86XnUSk6uHwVyL3DJxgWhcSkqjosYO86je9JNNMPpJdEjQh973JpIEYjRv7n/oEAQLUNuQBgEe2hkZ8jjmTTGTUgF/GQQGnbFheZBMZAgZFsYl8D7RgVwPVGuMn12A/Sb5s1UsGVEhwCDSA8yNcBB4o2y8HXjECUfwaQBiRAlkLIB1KPiPwgCIQoBmSqSaa/oO6pBRiStPEgP6u5prZ2nqQUipNK1ppOhvH66P80D/EANI0lcrkJVyu6Yak2fgpSalRMz+RHPpO7VvJ0fLUr//3atODtbo0Vafyuau6Vit6uddXNbWhLr9q5+unvneyPZppZZHsksnfTzPf3jxFeVEIl7Ojle6Po4+A3C/ams+D5Pk4Th5uuzj5OmvqxXK5qald2rtbpX1AgZ+KxjLGCyi/FMCziqBhDMKLnjUSr2ELVABSHVDqq1TcYGEjxv/+5LE8AGYRZdLLLE4A90zaAWsPtI1uhatAOtdRgSET5cqAk+mVF9Fqp6KarvLoKRiLfNOb1MeT0zeySI3X9XvfEIkFkAlTcCHegDz0DkSFJJA9/6XAAQpEJsr6ZIwBAwcECjA8cDAxwYIAwADjA4w++BZCb0DjcPuI1z9j6fR/TMizQ+BW/5mgbVBgYsESUyAowjIFrAUsJQY1jElKEZZMLBm8piwnOGZNMGNgwLBgHIIBM6dC0IRKjKCBxokqgENBA4lDcKMcZTMvoMBod2nxYva2Uzi2looKSVe0p/VNlGEqad/G/WAbADLaCtB8HloSBQVBYgL1kUxLoiuUoiytXxkS6enF0zQ76Ypkyu07cxR5O1U1TUUoHu794z5ZBK5bEfHsbuakVkObmCHhghVkplz/69P9PtKKbK9QlGl4y/FCQSXHGvfZUxMxZ7G81BRtezWt7sKPlt8mCoycErCmKCmmFqlISAhGvoZIyQJjWrQNmImRmE5mBYkoEYAaEyyzLfNhE8pzfZEbxsIEJZiliORJo0WDFEbIZTJsCtzbinK//uSxNmDkykDTCykWktLsmiBrLJZERCJESKQrjVGu1ChtmyxqNtmUaXZRRtuDc20dKgjdEzn41RUUbBlJzwXRAsDYcDiNJyPoEkT+kH0H6FJEi/f+96aX7+kif3O7k0KH/p/9L9PuRf93SRuci7kumhRok+jd3u/ciQuQdJC7oUH6R5CSkBCh7yVC7/9yJImf+/okTxDjXDahjDizjBzTGW7L8Q/ABkZBGKTiTIlDBYiJBFNl3FYZjFnOEI5xqpvk9A04HRDKpulDQgYqylKtdyKCfYYKWrp1WFzxGOgGLiJXqYonX1Donef1ebF2m0zfMXpkxbjdopTRF4YlEBIjEgIJiz3vck4Pp9NwlEj0KL9z0b0L0HQvIECaab03Of0LyRN/SQdEhTIT516d6XN7EURKGPsIFYz5SBQzM8doybor7H8Fjo1G6LyL4OcoNmpxF7lcJF5+UJTyeGVM+YPABk5gMFbBmjG"+
    "YwYABggmBOFVCulVY33zAfApBrLikTOAKJFcZ10YsvRENGJFS4GIFpEQxZcWlKxKIKIDOkQQIIMQIP/7ksTpgdi5l0YNZS3DGq8olayluQxJNl8GdoFPh6IjOUC/fEsCS0zOWcPibBY14K8njQvIch4jBY+cQlC5JlXpp0JAWZpISrD8du3atdKxXOv+rla7du3fa2trVrUrf3fala1O1d2t0r3brtX6tVyuPztbrtXanbpXtStmeSvpTdVjpra3audO//1erFa19XNf/7tqa02mJem5Zp5Xk3fyydMTT/vvP////Kgcsr1sGbqZIgwICEC90GgKMVENUQveASSg1Mk2kxEukGBRzYSM1I10jEBTuJBEBgXLQJFGSequUTGLMbSeglvFM1irnYCu1asDNyZdKoTaay6qttHLmjPctK46l/CDc4lQRwXFlmVmUqSjJdCswSmR9oVS6XyUHZXtJPpVjxL2+ax2JOYclty8HEtNQjonc270+W1zkiIMkackcTI4uCrRJqpdy3aEWS3cgPTNk7aMVUxLohWT2KFAAEHtqmKFjRcUsDLRAQgYKkiYwxmJERwYeQABYwxzTTAUQXwCmhQA6ASFYzIxaV8QWQwHMLKFWxI5fr5EQ1//+5LE6YHbjZlEDOnvQt2xKVWUm4kPgre6KR1CrezhfDO19xiMM7fNnaCd1GdpiOg67ps7jL5UT4UNFQ0AqPHDh78CgLFRw7+9AHkIne5JJNJAmk56Pis5zh7n+ePfnDvP/8VOSS/c8PIEHTf0KaHpIHPcL9AJE0v3I0bkkXQJ9Akk5yfR9CiEHTciSSS6SBB3dzv+gd+g/cM6Aa4zAwi4zTQ41bqZ5jBjBoduay6pAjZWFZJohEVhmLBJhmQB8QcMXXLrnjijSBIAMERMAQwuqs5L1AQEHsDZkXUDgEvEmn6g1ZKXrMAMawV+EVRgACgjRrPxSJjRGUPWiEyaZK0WiUUaaLmfv5ZEybT1MvZ+kkjRu6EWTQ8E3IUxKLoEhE9IR/on9NAmg/6TkAiE7kCIEkZ8kRuT6NNDzySfOdEkeTTQJpHSICULj6TnokjyPkgre5N4KguKUjxITuJ0AHH0iZyJEREiRMmhIiLonp/p8+o1egjgumwAhHVOWlYAkgW+AiCA0OcjOITBUxtOQGU4O2yNjNowRuD2CBhhM+zAGDMy//uSxOYBmE2PSKzhMwNgMyjBl6dIauqaDk2BkLNFV1TM0auzZ92rxpmzlszjMYcn3IZi+/BpCDINPBhEHUb0CMGkknJpI0Kb+kk7neTJIED0kDv0+n0v/3O//6NH///0L0nfud0n9ySBPven3u6H9JLpOIkkk3O/TS6fSchc5NF0LkaBzuiQd6XT/RJf/u/7gwABIExP23BI4JNNQciPL6hkaViOKXBjGEgzdy7gZ4nuZJoYwaihkomHmtESSSIbdlAHBLUaQ9Fj1ptmAXDEJQQ0eoSUTMwCVq0wk0aUhpGgJ4Xh8rUcfk7EwF4kRfnR744SIXEnRgzwU7nIXJIt2IJ6eh5wlf6MEEhL0CF6NMhRJkpMgRCgCEkLa2ZBPJQdtsePmsxuPWbmjaqMEm5ySS7561iLE7XXR6toqgYgcPcUGR6JgrZ/r86GGPEQJCAADoBs5kSyzDFKCjipjSLEQgduMDjhxnPI6hhQY+BnjeEM44woQwhcchmoqGfLHDLFpTChDCKTPhDCnkxwuESBLAUxw4tMvUDCh0IkGvMvhJC9sv/7ksTfARWJkUoM4SvC9y7pZZemYXk6Hrw9iPDUoYEUWQH5Dy7O1abx8k5N1WE5dHwb4ZJIWhoaf2hDUNaevc4XZwm4TlWn0ru7Pp076sTau//dK1WK7zS/yySzTeZFd9+//k/klezTMTDJPI9mfzzK393+1K5X906//Vqua2ru+1NfdOu8fSIVJK1q90/7+R5NJI+k8ndyzSfvpHxorA0+BjEyp5g5edAIwlAIYIOygsAwwduwNGLnFcTL"+
    "RmIw0TYxTFBqIYqD1wYwy0axT6Jh2WFqFE1PwIh0YWpsh1ig8OiYomodEVULrdWnxZd8XbquyKLLhcegZHoHx+XHwTqqGRPzYxzDVWVXJDVz6Afz57tWmwlPdU3rbs5ZEEJNxM5uYL+T83V5ftayYzNnvltyx+UTzNx/M/ZhMNKith2DV7btaFWb3NaX5mQkN7bmFQQRyJlJApMajLnDJkFGzDLjGIgSMM6ASNMCSKzBwXYoBBI02i414EzEALTDgFj6dONYWbIDQww0wF/Am83QDicNZwiAC46RoKXTafJ0zHALlCj/+5LE8IEbfZlGzOnvAsovqQGsrXkBCIkgnA6saTaZy6CCFfDoqfVuVsjFC6UYfF13zoY3Q0n/FqSLv88lLTU9NEfpfpXnfyL3qS5SP/eiTwXqaIO6QHJoP3JouHkhMn+5yN7kk3Oek94eTRIkSByFwmQo3ppiMWc/oXI0wQRO6J4v0xEk5CIBMjRIxYEXB8QIwTQ9yYhQvQonJiwjEaSXRJv/6QQDguxUaYcaKgV2mGBjQVi5YAg0yboAZMkVh04hZMrsWlIR0FzMBIXD1WPRegBAws0CpyJhMQFQgiMrAFQF/pvRr04fDA0knRVzRL9dZ8HyXxRvm+dBG3Qjf0MbjfutR/QRiMgh00+k4PgihS6aJC57kCb0+m7pIknPeiTcl/3f9yJNF+kk//p////oUnov/+i/RJoUxCiRJpJIHoX/vem9NN7hEkjFu9NGk96aETOQvS7npdN36XSVAg7CN8DAI0FAEZMEJUqZkxYtEKnAuMMGDL9gEGKB0FBQCZw4rcXLQSGNACzkrUGpGCwMhGggCrsFGnVdVOEFAV/K3M7X//uSxO+BnCWVRC1lMcLgsWkVrKW48KAQSATFV06rrK5oXXoV9RhTzrOlRKYP9SP5JKeT012Sv7JCzHFAuhjKgkRFdeV1y+MxUqlPf/qblLN3IVhSWnUUSxbHCvXIgjiRwrzo7QP7ujQfp1p2j0MmdnOAryQkQI0CB4gf3PQog+jS4keJRAmj7+jm9QZaZZn4q5JvwbfqrPbyb6nwUawBUAF5IRgwAhIIjwUj0BwKiQJgkxsWFzkqkIwy4AMZkrUUiWAmpi6BGAemy12kr1NUnXgL5piJltaZaqSAWxclvKUPaSLyQUp3x3nYzFSbxEOSgVBvwjJjvm6K4K94OleeTP5FUSonp0v37yQRguhIwEcm4VIiJEhTRJPBUhSeKsu55D7sOVPHDMIz8oxpZHurX7h67MMVUxE0u9JN8alKHVSbZRInsx8clCU8zezLUTGhAaLHBVZJjy1CODiOUWBqEOJjAo1J8OZmBACjADLjKADPHkQTEMBZcMgUVTPnhQuYhGbwSaIuByIsTFFwoIA0ER0RRWyIwHcLTF3FdgNIWgmwLf/7ksTpARmli0YtMTyK7i3p2Yem2RNCUCwNAWkgUWlfFnLOWcM7TZTZRBFpFpxnBPB0CJBSx1jMOoO6BMIwhFI8SAW8e/Kyse+J6WR7Fw/Lkvl44dLkr5b+Vlcekqy0qKivlpUPXLcryvLZydPlhbLCosLMq/lvLS2VZ0uF6Xsvy6O4YY9OEUul08eOnjx/PHpzOTxrNa+xkSJEAQUZci0YoMNBzKgiyQjDIBzBgzIhwQZM6SXy6REPBKI1JMFCM7RYZhuLvFDPmvtnCb4K2mOzgEATbTfdNXUZBQHzBSF+Ogre+LoPg6aHqCQtQgTVufJnCJjOGcNXfGhjEYZo8l6/F6WS3ZLSRB/4v8XEweciDzuCD+5JGgRC3SE7+cQIDyBCh6NAiQJo0fRjKOab0+JEI3qyaKK0EqJ5UhtFIxX+3R43zu7MVj48MZp7a9yyYkFA5rUrBDLRyFpo0dMI3wmT+J09ejacaMgiTLIBLNLxqmCkUvgq0DZVXSWELGYAWw08a0ioEFOJ2riFpXBmpaY2mGbjEBCYIyR0Azn6VgjbV33/+5LE6wPY/Z1CDWGyw0Kx"+
    "aMGsJjEjaSr6qmjCXpNhtExViZC+JkTI0jRE8TJKkeaMsptSzoiYOd7k3Ae4OOSd0bkn9EhRdJJNJ/S7noUP7///0X/cml0npJdJP/pP/Sf3d/Qoel03fpdCgJnIUSPp97k0k3/p9MmIidA56R/krkzz0XTeie5J6SJP//9wgUmu+GZBiSEMLKamKBEScMHIoIogwOuwSHpiAEOIwwCfFkQEjNgVC5kBBTxgnmNhATzVFFI1LJBsvCyjOaDFE2WsVT4Yu3qKTTFNH8bKvMve0y/JFNH9ib/Xbq7X+i68m734o8Fx/XgOHjorFYr5zgAPc+dS/emiSSQfonORpJuf+m9H0aRB+TitEgRnXO5On0kHIkXue59udXZ3fpyc6rT8vs4Yf8JzMFTsfs5xQIECBE4SoxcW6af6ByFCiej7ndF0H//7qkAAgY7pwBEXhivhREzBjXROE1gKSBFGbUAyiHHmgYH0LJOpoYgNZoY0ProPUCNBq8jOM00wJzXrZkzRZ5EakwIDDMQCA4Ng1RsxgBkC//uQxOUBFrWZTAw9OEMas+jVrCYoD2AsFVw+gmBPgowFYAABL0KVxZPCmJYM0xDTTBoGGmDEJaaTx53hsD0GyYUr+VNdqViuPonROGt266ua1Y6d9CkknxG/oOn+jECQhFxYSgkm/9EjTcgR8jRIkKMnRnyRLppo0aEjceRkiFGQoUCI4jJ0ZC4hRkCNCgI0BMhchQio8QEhETvccOORvcgI0iNAjckkn0ATgu0FzJjTDkrqEYOHNkLpLuLBMLBgUDBA0zAZyi6Ja1XJmA5YUergFuFzAppgOC3JIL6M4UkTA110jywBBVf8ZoTOFMUyBfN11OowrqNUNB74uomO+DOqOgjFEzpczorpoXwSSckgQucm79yF70knPSRdL9/S/S/SSekl0H/TekhQuSQpfp//973JuTTf//+9J3Qppoe/u/d3pJoUv39LiMW2jorn4imQqqN/NNoZDmALez2KEAAChAMqicm4ZsATC09lOC8qBEkFIKIBRouuQHCS6QAgmq0IvKAYioSMcbBOizqdkpEJzIxRFBRfSoWuuq5KiSLr//uSxOyBnD2VRKy9OMLSrykFrCYpVED0MmOsGghrMFPXRTs5NOsx+eooZzh+MzL0Q9NRmQxrmxSV/ODXhv53pIUB15GiSchQPRk7kkKMiTn72rz0d3KyRUbUSvYQ87lU05Y5K9leuyFttMXNBJhEykjYRxxHaqhqVqqRBhLnzxIiOnBUmkhRuJ3pInIjyNEmjTSeh6fcmZNkisFAhizIGGEJYwR8wZ4sBRJiJJ1kF1wh+boinQYp0cGeBIJhIAiZmRFBDEwpkyJkREAMjAgQyLMzIsilBDADMyAgnKs6jXYBBYkLAgoIFrIbOhPoEVW0Ltl1qFJmMpzRpqV5vnArz7Vyt7s3RdDRkkfPp0VP3739E/n2b/au1dqVvdq9Wf/nPzn6SX/6HoUaTkIdS/RP6NG5N4ec4SIOiRIv0aN70SB6BJ7xM5Ck/9EjT7kSTkum9AjTQpCdAJBEgRJf96b0u7vc797u+jIABIBquAqxW0FPggYt0IClLEAqCQx+DBELzJ3PC/ZLCMAJiy5aBMoAlASM5IYCCjRo1LcMZeVLYgBT5f/7ksTngZh1nUrNYS3DO7LowaenUDQS3YC/CGauUDWuTFA14gg0GYN1A3Mieghggq0vpy9nqjFGq2GaLAgK3cSJckAVgIOvkCQIvkv1L6ldWf591sxv21mztvdCt/xjK8vc3HfJ/lsz+H37LV8c8vsQNRNi7JyE6GV8e//O/SpZW3wICTSKUUCQqZGKhRWTAwADDwwAYMRATGRAsDwyFGQQa0QvwVgGoWdL4GQFkUCwLGe8ohUDqysUQCmKIYqipTFVEIhYUEAghFKxDFFEAnlYggDDh1TlYap2re1dqyp1TlYbVlSNXTQORNJk0xS+GpTaZTKY/Pj/nwEkJwTg+j5PntTtqdGg"+
    "7mRiMkfyfyvJnRxq84DfV//VnN9qa1Y1tfVrUmGvtfdq1qdOmt33XdNauV7tWftXa0M/aevNKGftC+0NKHtP5J0PQ9e6/+hp3qaVDFK8fqUvsyGLzyRSyTzzzzzSKmWd/LN38/7yWAGA9MHGFpJVIPtmMAVoIHCwV0gaqE54igJaIzlEBi8SmieRzkXPAjGrPErWTDJljdC9yBP/+5LE5ICVIYdMzLDYS6szqFW8vXhMhGVYR4nihcmzrq5T+ZTNAxBYCYETATRQdDiyO4+geBqp85fxOmL4eJcMFX2Vk0mqdnxFjAAIygIC0AgF9K1uS3IqX/3Gw7NOJS6GxPWXRa1vnw9izUPzmMjXO2NOnrdzSCRfbUPWx6NmKkqYVT0jLHJ0BzAYlSctsATVfgKRLsmNDlpwqGGkLAH5MMXfoCBk5BIsZgUhQFTBEXU4QmnBFHACGEIgawBAhdQSRARIs1diTRdtFZFZFURhIys1FcSFrtoW0XZQJz0cabdsyzV3rsjSFIKh2YmUiaNkMyQjICBiZSYISEZBwjQpkxRIZiJpjI3Ro0NHJiZzMo+H4cP+WXy18gQUX/+TVy1EFFf8h/+UQK5ayiH6lqL5ayia+UV+UQWrr6+Wshw5ZfIB1FgZEjyPKJKJ9X//WUUWtdUATRrNYwHEDAhIKpmbQaRwUSEIRhwkECNBEYqcCmnUEaAxEMXWMwYZhMOYu0jKBWxq8QghUA1wTHBM1E/0TRNAqKsaqqqyXisQfVMAuyqZ//uSxOEBFdF5Tqww2IsOsyjFphtQmDMQqcIEVmWemwFTkJyJ4c8tR/ooUgPPe+dNJlNPZPI+RnMJNI400YiHppJmRVyzqRonf96pml//1UqJJFLP5J5nr9TquR/NL19ENHUioaZmOZ8xtT97MxPP3bqaZkfrSzpxcN4bW9XValhWq9IOk+5OmutnG1FwiBcS8vWTyq8/hNEYabOXU0jFH+rHxtIWwvj9Rzp7LJ537zySSkAN+dFeDUZXKVwgZeGhg4UxhhAGgUEGZkiuNhEEQqIjABxGcRdhZIyxGdWFgZgOl4gNLrsFRqatQqqsFask2zFGhm1A+zNH6g1+H4fSNMFoINIUSAAT00Lkul0KBEIXIXB5G7ov/393f00+hchS6Loe+pTz+sl9vy/vpJppp9P///pO/6Lu/ehd000KFCm/9F0KBGk/pdJ/RIuTI03JinniZGl3onoU0Lv0XeonimLFGDRFYMxRAAizFAhgEFw5hwxKRGE8CgwGxUwmSb1RgHLwMZdQMDJoVWg3xPox3AsWMliR6LMDgwcuih2Xcowpiv/7ksTuAZ19oUQs4fZSrjFplZwleAQRTQuSBb5dr+sJ9vqX1PxdpS7oq/19dslaVSSWSv88dI/qQmcgTTciD4nFnd/6Yuk4XQdNA8Rppof0+gT6SNPpv5xyByJMUPcQponEiZG/1fuBe/HTpaO879HJF6h9qjxee+Zu4z2ypQyYy82z89P0d3Jlqkowx2FWxHH0hNMNYYNTKEB5WkaZYGWN5JOY2LVTKnGUDQnIBQLMhMbOJFHZMEtgV4SKIowowhMAyx5MAQsI/ElC68bTobOkwmy2ZtCIlRttm50Sy/UabiQhoTvoo2WSZRaYE8Nk0E0PQiRnEpL8fKoU6levEPTRLlU9fvlW/fyP5WVmfys0r6eWWVqVrt27au7//l8/kfzPXsr2d/JM/mn/75VSyTzKmSSTv15q7tWdXtasVrp1+1tSs7W7dK7q131acYYBBRZEhyiXJkQvrXyyKiuS6l/8taidGAAG4gIQcguw0pINdrKF5o+IoM/VywldarHnFlgwKKbOldIsgIIMCnCm0rhf7MFps1XLK3KfX5W1mNQc+mT/+5LE6IOXyXdGDWUty1GzKMWXm2jkvpGKCMYxugnWae2eMSKFOKOKDkjU4k/VS8U20Wf5gePIjj+kjTOo0nOQo0H2kvCpy97Pd8vW9JA5yFG9NF+5NH0kKBJy"+
    "aNGkllb60yum+18xBaQozOQcWEJguLuLLEZ/9YmgTJAMlg6MtLBCBEBWBj0iZkmjBR8KjRhgYJElYhsFJ1gVA5ihFYZSBi2gUohYXYBCxIgKigVFZB8FhQVdxiliRCS5aYRlF240BiTKELtkJYiLbcSJSVLqIrLLIhkV0V4xGBtG2fCtPpqF81q0+ziF0PhWn1+7VhHH0r+7V3kZy7OplfPMrGFjlRrG/fMikfr0vU/aFVNNI8nVLS+l8kyp87yVDJ1Y/k7KxvJWJWdMTNfYpGNUPXz6RVPZFR3yqVT1Ur/edemVE77vpX68qlI8XmiZ9JJI/7x488k880knl/mn/8oBZD24XGBJ5hDkKJvFrNN8UysjKnCr4R6sw5pwPKJfmhOXaNm0DEn30bExFgaEpsCmKUFZAqiJRHY+YpRFGBlV2IqoFrNX//uSxOWBlBVjUswkewuRM2hBvL14aXWU4Xcu4RFxihbddyTCE6NrObm2Zs1Go3GKCN+zmg+MPgzozRSjRmaGYGY2Q5MTJE7gik5H3cS96Ye6T0k+ie/vT/6bknO6SND+kiekkhQ93e9E7pdEhT7noukmhejSQJp/9PuSF+i7ugegf0hI9EhSRCNyHvd0ST0noknOf+n3hM56JBYIVGHBmWBqnCgMs8hgYdUceUTFxQuHHmfGPBmrJvEYs2kmY4kbYOdo2mWYIMXJO4pKCjmYwJMpU4aKjI3FiKR7+i1EVkWmqpeJl3lyq/kz5v5ELsmijjP5dXPcp7z+3Kf6ZNEmhSEwsBwmQIkumm1TyfzlSEsjtWaKTu9O/KU/51hgxDzrDEJe/4Sz4XL7DfkKq9uW7UOL7MxuisXnmTncMzS5cV9ERowWJ+mgQEyHkRGn+m5zjpL/+m7/vfUQAMGv2ZQgFsChSTBjwjI5FEWiSPAix4YGGa/ZoGldJniAdMD6gZ8CHLzNYVAo+TzXfP5Tt4vcp2vBeinabJkI/wYtMeSyUdeXwf/7ksTpg5jll0YMsTwDBTOoxawmYCDL3JADbF8XYbRsgN4TQ2R6h6hNGkshNAPiHof0MX2loRZjohMvp0eMAxCVpuZ4iEQhD92hDyR1JOmTSZZkIlZ1Wh6nfqU83szyRUKdpmVMirUyMQzySPPK+nRf/VT17J5ep3s8imnfNTW7VvV7tXKzq/tZuE4a+1K1Xulb/+cMzL3h+oQ/e9XNSZV7O6nmk7+V9+/nn80j2eQJt+IxrQU6GRUoiGjinyWBoEEIBpq1TMNigjgADIdi1ZmUJ/Emg5l5PRTUugyotWnxAQCMGGXey5TYsZARyoYhwN5pVM6HIchz9DxMTaXiGPCxE+VKrnfvpu9fsHkknmePVc7fvp+PHq6HQ762M7B0PYwPfx/GcPYzh0O/s9f22PRWWahjPlLX3RkOYFgLzi1G2k4t/0I/BA0aIxp415NywurGSpZ8hDgp2QADRI1+ECMEBjGmDAKQupLlJxm6acQwukrkLjHR2GjGYaFxjHBFQHWDIaAiMX6p0QggoAMXCxRYEQTq2Juq5V0kYrhfKCULlKL/+5LE64GcgZlErOHyglasqcWHltkFqkSFb19Khdd8vonSoHVdJdMajMZjNBRxpqsGxugoqPw6A/PHjySQMoX8GHIkSBwdBTo3O70aFPo0aF7nIkhIjSTeJEYjBNPiIWROQfpIEaAE3okaNNAi6NAH0/xOgegSBB6bxO96aASC4gQcXf0IkS4megc9/S6T3oEPf+4Jo6IBVEXIDDxkMuWNBoNl9wvGDFC15jIJiBdQw1TVDMopahagnVE8kAwPNGGTHGBw6YyKaDAOgLnl+1OoCdpKxpC8UoRIUlCTHLgKdLsSiUxXrJF3qGImqHxOKXFNFM6WIxKJxd8KWAJU/Esuf7VaCXRqhl1xAmHfRgKYYhKF2VkY6AXckfc9D0SaNAhSQJJ9I+SvOonpOPnyAudqJzN06KTZ/JYf++RiwvmzgXKBuIq8j+ZYqmcSF9HxghGI"+
    "Vp1KpDSUS7YzKRggb6MxnFWxkQsIACsqRSEiIKFYmEl30Fn1gxTRE5TRVqmqegBEjkXLITAk6KKHpaBAkv1TUEDWsRFfVlRssAwBjNQfLCMI//uSxPUDm2GTQg1lL8NIMikFlLPZvD5WI0drMrU0zO1YfkjGr3xiqWZTKp+/aJJ3j6fyPvJ36pfTTTyIjoY8krsSrKNGD4+MHD8aNh8fxsODBgeG4yK0zO6GOj0dmZdDOpJlTsrNsyqpSoQ0qqEWJUyJcIUAJQNx5AhEACk1jCuzCjwhEIEwUnNgU3pwMuYdap0vTmwAiJtLBUJ9i0oEMOBcYHLAD9BBxrmhwZgoP0MDOQIAVYWqBwI/h+kwAIEKE2JqKU7H+mmsf5pNRZDYJqikw8mJQmDQfErnNNHIpGPH76d/KaZpo99IiWpXHEcJ8Cwk7OJ3+bivdprn5K8lVD9D+/ffvnz1DJJZ36MQyQ0ZXj9GToh497SqHssioQ6RUKlenezMzuVglfPZnnnneohWSO5ZmZXzd/JK6ZEXIr2RqnlkfTtb3/zTSeZ4yPJpv/PPbYAABllMOI70kxzujNFgeiMGIx0zZIMgFBk1I1Wg1AMiLBYXCETINYAJYkOepRlem5MeIRIqM0K+HDgasaMtAMuGoARyaqKKHZFJAKu5hP/7ksTlARNRb1DMPLULgbKopay8+CQQ8T37ST4nyqEaATh7IepjeN9WBqydOiYh3EwDNOAIchxYzZQxfJ4IqJRrVzUr1abTt21q907Rr7vJJ/P3s3lnRUs3k73zz+X9DlU9X2r9rdO0w67WrTSTKv/QlqVrqSSV4/lmevpXi8+lXp36mfP3ks71SL0kkj9SKhSqfv5lUvnxO/U6GTzyd95JXsym/m8k8/8wMqAYKBUxlgQGRMDRWIgoGQjAMDBy7DJFg0MkBbBhlAZAMHB1msECpFWEQh30oWDtWZqjS5asBaaMvu1RZzMA4emA5Lkv2+jkPq/Ll++rB4y1e5RwFfu08AUrluR9PTAIMeCggAGCwWAwQMDAwYGN4wCMAghhh2aib6PuQA+OB+DjwMfHHgxgspXIFr5DlcgomS6+UomS5ZRAiUQCCIXyyv1FlEV/qLK5aggAeDaUAiiwiGQ6FzBqNFMAhFrgs3BycJcsySUc24AAMALDIyN621Mm3C4hhPEQgQIgnRaURWkNCApBfDePo/C+IHjamCRSbamcrjS7rjL/+5LE7gEcdZlJLOHygqMwqUGhG5i1qJ4sJb+MExODQq5IAAUJEyMjFaMhRoHihyIVohQ4894K3y11CofNKc45A9Cm9Cml0TuiJukl0CSafSJjv6JBctjK5SK1Z0zsT0/uc/WmTuwN6az5gp+eUDSonF0aURnfUn0rWivwPzD8X0IPmIauqmyBkgG6ESwKHBqEFRiYwWYha4BsIGWGFLAUcZcebssZ+EWlM8PAikrqATkrOSBCx4EfAqwXoLBxv0Aa46cBw8LilpkdUgS9i9TEFky8F7v4XxLSP6mKvR/ZP6pWrshZK/nv5JPk0lkjVX8fOMxl8XUoqChoqCNxj6M8c54VHzwq5w/+KRSe/QpIk+7pP/RPel0ukkKjnPHP+d/PHv/zn/Pik6Ke9CgfxFwRSe9ybkkul0KbkaJGkgPnhQhJ3IESByXJ+gRJOSQkqaFH0P6JNC/9OhAASfUhvmA0gTJMwcGBLVBpYZWpgRDkWlIFhl/osFkzGDQIFqQAODCC0RiCPsnSZC7bI4E2iq4pbIHCOwxyUmkiSHgWw1Zpkpdl//uSxO4Bl5l3Sqylm0tTM+iFrKYw3P5FjBRrCiR6ZmJXMaMTL2REotNysLOBR5ERnj6aJCCj0SFG4iSjH4e253Vyu0SJJz3IEnpudziBJC9NG5isnK91+7K6i/LqSiBvcTWVRwR0xL7AvrtlrmF1k+0jZDZucz0I88LQXTj/+HnKKM3EA1QwZEwSYKnwKYEYU1osItLuIIJhFgGeGsPGRMGfdhBY"+
    "6sExckmUlAMWELGKIYpYQSIhEJ5aQRoGKWmyByAoKssSLTpbOnQnKEEpLEUUZTkXfGY0nNGVmgZcuv67VlLPWWLDxqidBnNA+MYdc0BnktePnkw9QeR60ZKmEw/6Zn7TO9aX8y8pZVRK8Vzo/Fe1K1WO/JK980r2ZMo5HPZZX086bkmkNCfvGiSVVyqZVPXs/aUO8797KpV5UtPaZZ1JM+UzxU9onXn03fMrAbLAhErGzS9WF4nesTPM1Mfm8jBI8eTPP53klSAAAcKb+CEBCBCQiEpg14WFf8EDgg9nBZAW+FUgCcLKPKHOGecgSChYcILPNURUAJaZgKWTtf/7ksTrgZbZbUisvTTLprOoQay98CRTCRWXNfTufgXAJCYvgtS+ZR2ngWS8+O5fMkvpfiiQ5+dioeyP1QqZlKqf3vfTvXjzyvZ3BSgzmc6vrmcbj1X9bNUqqrbrR7VotvYhZjaAzapcvrZ1KZKBYKGJbGE4bB1y3CBEHc7mMPmKFHkjhZEFzCRwKjNPIghgOJmA4IDGTGGHDitJNsLEwUEbA50GOsZqYswdBqCQXQBK6t7Ol+kQLqEIIIBTfIR3VQUSNNApBICRXUTEfJW9BdXTo+XNdYMLIiRQR042v9fq6HXjEYfL2cmSFIno5RIgaIYNzMyQpRIRmOY7xwQSsE6ViyV6OUJDE1HMyZmBmhohuhyjQ0aEUliBGvCdetmOGBcU164tL15bjKolRRIK8slJZEshKqBEuhLBXEstiQvhgK8cMRbksBPAtgmJYgRLoUFfHCW4Ylq+NdK6ZihjmZghMACAXqOdYwjTRGIjjCCIjWBiEMaiNBoxzC6ptBhUJmBmYm2gbeJhhm2MYxpmwMxLqGBCcQgIQ4QCfkwxoYLmWAD/+5LE4YGTIWNMrLy226QzqGGssfAYGMEFTqwlY1yi6iK7V0B6qwcCIi6KiApmz7MGEIBFVqiAkok1MbAzpXqbR886afmk+8jx8+MeZ8mH71XNZwtZOFcrla1uj4N9qVzW1tTxSzSyvHks0s/nezv5pp/O+lmmnXvO/ePXrG//88r14/ap2qeaWSTot8S16/nn80j5qkePpWRrYWF2w9C2FWOpFfMzNbXJPO8fTzeZ+wsL2bvZpJH05i8g9RMyFMIELckgJMlCwRkjCCgIFAz8vimKYQeBR69TCMQKVIAyESCNxQzplevN/kgB5Q45eCYxe7y0ybK8kxi9xfFMSTrxXsvYcLJl4yV/VPP5J1SfQ0TpujGqKhoqCijEZFXOnTx/nj4qPn/+mk9LiPiRC5Lp9Ah6JGibjOH+7e+N/J2mm7u7k3/9NH00HTekl+4+f/5w5zh45//z5/nz5//nRSieich7+miD6FPvf39P/////vVQAciCemC5aJ4oK8KVrIBkFijAwuKqdOBT4hLcUwijHHRbFRgAkAvEwC3QcczldNLd//uSxOcBnI2ZRqzp8sLgsujBrCXwAQgEoSV+WZ8KVUl/LN4pDuL8eCrQ4cExlqQOhoMlSrx9PV87EMVEqoezvjccKOH0uE4oFyg8N/f2LFDxmD24FsbpTIGoUK5/8R3D4kWFm7Ca50m+J4vXIdzcKQTkjthHydd6La6SbOzZ2q7/MQK22ppvJNaGAHMhBaOQIHqlABCpmX4cPMkCS8KwbMBAbAR0ibsEHlgCTlauTmiBLpJj4UdiyQAAhWEbtWboGAjhgh5ly5qcnie7nfSvwF0KHDmp3p5KVAKyHVnavFG1KlePG/mPBDRvFMBhehlDfUh8ngX4v5SoYZMwho4SjHTLNLOvSL8h1PvK86vVyt59q5XNSta1Y7a3Sv8nZfLXVs5+tXdW9nLuM86qlmkX5J5Xb+V6xIpl8r5h7WrZZHj+aXsKtmkfTTu55Z2WR5LIju96tYX07GwvHbMxeQu08r1l8k72Zg/ezf+R9POqEAABsaDURIWYSiV6BNK9dwwGX3GqzDCEh0+yYVFha6qEGl0FXiQxhDoNFkW+"+
    "ZQwsLIIQsv/7ksTfARXNcU6svNULazMo2aw+UPT6ZWpqpvAC7KZi6Vq7Iivddskid+kikWismiKn4vSySnkkUiUTpqa5J6UYGBAGCBgoONxFz5z1mX1vITP3ksxhhsEADQEH87XQ7y7d7+615HZs3LweLYfGx4DPEiuGA+yr/Z/NWAODJQIwQrWRCDCwEXNZ4+noGARAdCBW1VTXbCkxA0rAdeJHCZq5rjl1DgCGBixMbWBgrgUBTgOjGjgIsbUBaRZz6RlmgUNTDCDyIBJSgIgPoKN9n3jSNayUV33kRk6LJUj0XI/R/eixqxqV6vPo31c1nG1nG1NUqKeljUireyvnq89aX55qSY4f/Of9L/v6BLpv4Hi70uicge8kQdAm4j6BESoE+kCnPo3oEiRCTIjzzqJG9zk00aFF0KROhOvFKJGcQJCsnJkb+een00nIiRCkl0+jQIo69UgLhUaZAaHIAohCgcgDDS4yKAzcUxpFJkYGmqBBUEHVy7CzwMODgxzpYUVGQYnULmGGmgGAY2YwicQiwU7BNrC6zVUVlkIDWZl1kmo3BrD/+5LE4IETGWNMrIjcy1wzKOGXp1BFVUvhppdlmTN6BVVmbAWqsGQHQFAF67SuTdp4HZUDbuhQ8GQZSBlLuBZGlzyBAif00KFJF3u7kkaaf/d0v+i7npIkH7kKSB6B5KgIkJCmiSehT6SNyNNEjISFCmhQuTSOPRcVohUedzzyY6jFSFzkXPHydJyImScjQpInOQ9Cm793RdyRgwnERrREScmKpIggyYMMnCjkXhQCIRUpMMLAcLmAMWEmtaJiDCV4BGfYLSB4BkRXAvw3okYHFbuiiq1PlsyYzSl6hh1DUKn8XswuKtKi0kvN3icWiqtv0bOaJmNFQRiNus6goOis+fAUVio8KQ7z3SchckjTQJpI0b+n+mjSQIHJO6T0um9JJPoDj0kL0iBybkDNUd2R+BT3K9mUKRlRctUa9nLGf4fcP/0VoXRJIARQoUAhQv6Tg+9Gh70Cb/3P7//3d9UC0Ah8GMBU8ASJlA44mMARLlGSDmIRHJEmBIGYXo8miLmJRnXRCiMy5cCiDx8QKsLIHFG+ZrRPiWnAkQrEZEb5i4os//uSxO8BGrWdRA1hNMMSM+kVrCW4kWkNYhEVNhERNkCElZKIhWSqs5KK4Qg5IySNAKrqchUlKlSDTVJv6/km9/X+aeu4RkyXr2SUygcxQmRO+evefzWrVdJPLJ3r3zSI+V4bUsj9oe+byyNL6Z5KqVI96v7pqdu1cfrV2tr/d9XNauVz799KrVa19WK12r1Y1u/1efTvtStav2rq9WukT5DCNHpiZ55nj+aZ7PLO/eSyvHv//kmNngBmCMNF1zy0apFNKFE8MrMMduhKiXNU7MdAwi3KQ6GyotErZAQxhjFqCsKmL8IdG7AMSOCvTQOAUBgDplEmJ6/Q5fVapHSWN8hzwwh6TCUqnaXkveTzTyF/BaJlhzQyaQ+pZ5dC5NnFtd1q1PDIzk37cTxS3PbDhwoPxcXFRXH8z669+kzUVbczczd38PNRGtcnitCqzOMHh0c3frUtOPSZsFUCDQa13kBESMr8VRbwRAjEDE9QsiIVCCQsFAUEJn5lCqCZKsyAkIIE0UiagFYI2QJGDSQLGjCBDGDC5qDaNw0QCwxFiMRuDf/7ksToA9yJl0INZfFCkjEpQZeimH7GRqdblIdl9CYErGOOweEoFMwBiH6SkegvfP5CXjzpk2TRYX87G6fSOmEmzxkeT/iswACzhgv5FauNHnCfpIz73IhWjTTI3oOkhIztKQUZVWVUdSjlo0xAu0QFn7MwjYdrlMbDksQVIgccbgEl410y9jk9FDJAooJyNG34o0dwTNwTFe9JefUcg1jBtas8dcPLCrFVFzmdRddJhMJnKXpaVgIFObBhBAoYRCnCOBtQiFWFWMObIAS0ocCskYRAxwFASZjSq7Bn4Ubo1mxh9xgEuqjWs1qsYo2Z"+
    "sCYM/TksEg/13Qfdg6lg+k+B3u70PcCwNJokn/nfz/53/n/+dFPOinnDh7937u96fe7/96aT0+iRdB+l/3d3f+//pPQoHJJoTqFCkk7oO9JJJF0z3Te86gc9P/9PpPTS6aoz6oCGcxQDGkcGCA8YESmCBIuaIwkGAJgBOHCAOQDAQgwgBBgwViIwZGPihgI8MDwVPRkAMKCjRAAZANqGaH4DlhQJgCWAoqmBSKgQJVQZoND/+5LE6gGaEZVGLT04gsaw6aGMpfAg9y1V1VxkJWByXJU5VgVVg5yvkyhknaY/r+SdsjSX9ac0oRpOE3BFEicH0QsiSeI+m9NG9LoXCybumnwXT6JJ/6Tk0b3IP3ozv587xXzgq/508cPnOfcgBhG9NF0b3Pf00fQf9ybugfwV/RigpQoK2W+imQpyW6p5ACXjerkCVTmKWqf8YiHWoAVQeODHznZCwxjKgGcBGCMIxuQuoA8DwKK2C+plBFqS5pjMGpEX4DOj0qMKM9dTrDOt02Q2XmqWZQSVAlm35hsoBYu0tdj/sWQDNPYQShv8laiewsxhGB0hqF8gRgBUE7EVHUK4Q1pQxDH3LIOg7y/L8s71+pH8ipeGTP383X2jvHrxoeKt/I68svmlZfOzISj1c1rFqOFDHaYFyJUl2trGOGJOS4hKEIkK/R3RlLUqNVmkhOrsmrRVYll5JbU6GTUJQFBuhl8wMt/b22+p+80Vovgrg+cGAAAQNexTHMePAo5gpCRHQSl4cHIQThoGGFCqcFYsSPFYEzo4sFC5SiBrYi8Q//uSxO8D2eVxQg3hMwuDMShBl7NZMdDDyBZiBAYRU7DCQWEpjKeKxCYyYqnRsG2bQAQPUBWNgelp/aF5Dh0tCGNLSvtK+v9DiRIa0L/eSTfvXsr2WT96GhsKgFhYA4BQwNjMbHB3xvHB4YPjBgwdjx8dHjI6Nx/w9+Hhn/HYyNGxgdAw+PHDA8Mh0Mh4cOHR3HjB/jwnkGkQaBTPsAw0ABAYHEYYxgkzQgEBiEPARd5FsxAwaNhYumIZESDGC7hLOWBJrBhKQWoWBKDRCDTeJRqdC/kxoAEQIMFSwhCJ4uSv6VNmX4nUyxf0CL4TngdLVlzkvq3krZTcbhA1NBrkUz3kgMuehIiJxM7vTeZNX8/5fT335P1Z/JlYTz2WPU6s25RZVXewwxPcRpzm88okgXQRUT7/s3XJFrj9kW6TzLRXdTSqMKzKhpYyUpVeKbZ6at86v4hZqhLbLAgBSZeALAiIyalTQmBMKIihIOJgwyGOiwTIGpjZgWmmPEeiQL3MfQjoMA0hSI0FdJxncAFzQxkVMIgARcfQ4KjBRgJHMcciVf/7ksTdgZW5kUsNPLbDFTFoxaSzoNd1GdK6C4D4s7dB0V90caV2zpfsaQPX47Nw3T45wm87OJ2rBvm8cfV5+H8TE/EwP1XK5Wunav6sQpXyv5Hryd9Kjnr1W92rTi/dfu+19rau1unbpVf/vf3sk8sj6d7JPJPJM/lfvlXJK0zTvj4U0kz2SXv2mZ9I9nnU7/j0Jp6m0c9eP36NlePHk6Zm7yV6+fI2eWf+TzfvTpwOoYkDB65mDI3FkCwMyoFCADQbPL8CIIBDGMgleAhQAWuwGxnUGbCpZE2XDCcJh1oA5Zabfpilzy/KmF+AGnKZhgi839Xs0lTxYCksSbI37dH/uRSIC3ScmJ3OESIXQkv/RpHSE8l0kDiXQr5M58yNnKf475nb/fmO3S7l/8ktSyiHdtzdr78efg2tD8PIEzZ7f7Uis3ZaBzPo0YPZgMCGjOgOsC/tQAAChGy4pGgw0AShhiAiFCSkmYAEQjcWBgcMgENAoABixxjUqeBQSnQWNM0EMCoz7MQXjJWmoiQDiposcgmfB13UThZxQkAzoL+U7dP/+5LE6oEcCZ1ErWXtgp4uKQGUm0l1jc6sdE7J21jsDUDsIEvNKrUqpJ4hinMh88MhSPH085kDcJw8equd53yoVDyd"+
    "pnlnfKjzKpo6kaXz1nfOnk80zt4zPX71jY0YwPpZpJlPP5v3kr6RTT8+Jn8vftKlfvZn8r+dpnf+Z5NL30jx9M/ne/oceKmUyrlVClUq/M9ePl9f/eP55fPO/fvJnjx7N/N9AAaQDfmkxE4zwTyLRCOsCIMN3bYvCSMLmMtAJl6iBQgAzGcB04cTfGyoZIBmVDCTKNFEtkDhLRasgGEhNDW2krExKxDySrk/KtSyuwjJKjnJitC4kiXaGrC/pxXbi5F5/a++ZjiYnz/v+8VSoed6+nnlfv5pOqpEOVEnleP5nn7175H0r15PMTHZuos6OUxTH27xujm9q9CCQgfCtW0ApEWyhVVtJHIuS5w0VYmGYgWLkRUcq5hxhtSOn+IzyWMFJ1PGQi5dsZEGdIahg4YcHgQOAx4YIHAYKAw4ViG3kDBTFQQCi24NENAU0EAZiWBXyOcQ0BHwQCmIKViC//uQxO0AG6WfRs1l6cLyMSmZh6LpgjOBQVRlNQzhU0wcWYgqazOVGHxTV9nLO2cioqaaiSekGJ8Qcno5Lk/BsG/Brl/8XD/FgTBAXFuCfFR0VCgUc6dFJ46cOHecFPOCg9+f/7v3pvc7pf/8UisV///8+f/584e//S7v+g/F0kHT6BA9NJ6T0+86ByBE9NAichd0SN6NyD/95Gl+9F+79wBubDAAwgMttXRAdE0yKNagrtWItIFDJMpLlhaK/pNp0hJiExOou0aDC7goWXbbk2lAuxsySi7EVGyNyo2zIVNshQ2Ztm50CnDcl2rPbf239sr4KUM4o6CN0X/GHB1Cm5JJGAB4Mh0D+hOI3HEfe7uOIegQvSOOTdOUKuV2dyo+65ox99TyZWc4SwvtTMfT8qKbkrgYwUZpiRs0YNmi8it0V/ichFW5CsC6RwhJRKoo15ZG0snKWapY5WogAACMcmiYsiXgEkhCML7CSARik+RooZRRjTqtStAaxqDgBUBUGFiSvBb06mS1yVowiABwCONVGEwxQwvTqLByrdEriwWh//uSxOYD2WWdRA3lLcLosulBjKXxzbqODl0GLJACQy7VOgbJhDpBvlhJ8WExTaIGGpMYTp80dVL78+kPVL96qVPIpZlKZL6dSvZ5Gh48n6/IfbxSzeVUvH079okZmJNyPX3l79mlm8k/eyT+WaV9Krp3LeHLOe24z6W8z6eR9IhyqkfPpH0j555nnVL5+9meHcdk5ayqUyCdiwKYyXyGTzPJpFM9eod5n06oUipevHkvkfCYwGggCKDA6dzKlGWEImIdzwtFlTYrNeTGGnoBgYNE2BkIRKwOcYlFq0+BNRflPZVq0WXKZtnUST0chvkTmzN60qlixFD0HlYe1AXUHoLD8aD4DQW1zUPOHk2H71VNX11jVQ0UX6MKhn2ztr/1TfWVN9b9Rb1FltdfVNzfNFDT5ue45eUNtl8xsL5uerKIrrl7m3w3ZyZmjInFWNhEc6zVNHGCBJhxgQ5ZeygRHghgVijFHyIsYswBsojFETAi7oVm6TBFkSFhUwfaoFLTzECIRIoClHKwJsBUQDEm+KWCgNgiqI2SJQKliMRCaBixIv/7ksTpgZx1nUTNZenCgSwpQawtONZ0aSYbWioE6U5G2LSgYZufl7Bzqw+A6DfGwA2E6EcOFXvH6LnRk5oJt6+fSo2TydTPZ1O0eWR5K+keyO/z+a3fVn80ssk7/vnsiZevJ+/e+WaebvZpHsjyZ7NNJO+fTv3sk72eTzz+ead4+leqZfm8055qxn79GoidXsivV3evmGSXzP5p55ZJPL5/IRIAPcJUNVAZRUC11osgTHQZgMNXAreongwYCIp3BqmiJyYwakuexcxnCqRBjgLxsEOAyg3TQIEYBASAk/B1GOQ3jrDUPp3q+hxgKieafqdfVZjr680Knv/1U+ePvJ308vlU06p8r5698nn800jyOxkOBwdw7HDQ4Ojg8Pjx8PDvJZ9EtTPqciToiYUTR5GszsVEIEtGLt6o"+
    "teM9X+I1CjMEEQKZIVMzMCIQMtGWBZiA2YKZCh4UOL3DmAEONpEsIHMKcyBYaFBAcQaLZtNlbRYwNrB8jRaNtoUFUZBxQoK+LOnzBxKAQGNIB01jFOZ0LFBmBpn0GZwMgaCYD+NNDkP/+5LE7gGbdZdEDWXxAnQsaZmHlnFXyQL6HL6HFoSRDF96SueVHzIiR8+fotNvpHT5meMT168lZ+yM7t7Or3TWhavVvZJ3sn72eZ7J5Z3r3zPUVNP377vJp3jyeRoeKaV7Orz7/dK5WulZ3bW1tTV2pWumtXNSualc6OFlZ3rE8etb2R6zz9idMjyaV+/fTzzy9755/5wpMWUEmS1jMB0FiEGRGguNQUBCk4JMyZhOAzKIyS8iBBU50Xq5OI0x+jA1BTZGMrYQOpIM6FTE3jQdN1ZW8rGQWIg3wdBIwMBdKhTFonVX4rqhTEZ0vh8aAue6UVYs0yT0t9psSbx/pOp3hUmHWBcElwkhRoWkUW1hMiFS0GmUMU4D3pAm9ChTRp9B0u5AmkicjFR9B3I3JfpZA9Da/jhQxt6m5JyTkkYec9NAiECFLo0T0vw+g4qyVwCoIDxguXo0FIxMwFYp84n580+8hRAACBJAKCiM8AhqmldfSAVRWNAIaRB2VykRAi56mwKJMtVRBhYmNCMgNBn2IkZfigGQbkF/iIO2R9lqxld8//uSxPgDHHmbQg3l6cM3sakFrKW4jWwGEQ4/mZkZUwPNNPXSMfvWt3M6dJpneOmp67a5JXjPNMzMj54+8vGAtdVK9PK9a5f5ncvbP09XaCM82lNnpU+MU0QWH1I5kVY2tFnmACdKf2AmIzA7OCbRV0tE5me4QIAyIw4I0x4CBAUXLeiJkQmBlMHDAonMUEAyEIRmZFHGIGLqFpDFwTCmRJcynwkoiibcK2AUQKolhEgRNhBFSMgZcxBU5UVC7BBKFWG5pLrtol3J1RuMITl2US7ElA5S6gNjpXDaJ21K4bBwHCcZ8KxqdqwVwV8ARn2rFefHmeKSVVqSR+p3inU3lkedrQhqVjW1d1NImJJXr6dETIt6jpJJpkZKmiUPEa9VEipmmVUhgr0r1Sv5lQ0yzPJHz9eeqn9oQyedVCwTKeR+vKidS9rVpoOkYyptma3buV6xyMnf9/K+nfPH3fvpnz59LMoATRrWmNQwMlSn2IykWkblFxEgGRGEWAoRIwRDrXMcdE0BiBaNySyBjshpgOWAR4wogFGjxEEwldoWDDBUAv/7ksTlgZNtV0ytPHbLxDPoAay+IBdE0nw9I6QhRHmCWFDpZlO0DoIcYK+QExBMlOT1olUz9oaehsn88sz4vyqaJn08i9LN3s/lfPJXsrySacoEpYblZca5SXKjSWl8vLZQuNhr1+6depsVDKI1YqFzuc7sivOPFznGGsqA4GXFZeEgC13X/Wj6VDkpi9xWwCE5khRjxxhD49RAxw0MgcUbQpiTg4o0EDaETWFiwaiKoJolgU28Afyom+JiNm2cZ5woI+Ziis6TUFBCwIgFfJNUGCA4p82dIBOToM0O8+CchnE7ECNBMitNAP4Vv5oGimumj7VnalYrHTU1ny6Vnd9WO1crlZ+6aurGt21q91+7/a///NP5e88z5Mdqav+1d01tbv/u2v92rFY1u3TR/+h680do/6/1/rzR+v9o/Q9WOk0wPZWSWR53kv8/ed95JpZfM8mlm805eDiHAI5NEDDUPkPC5YjGGR1MxhQ2UQFEAqDDrOLA3ij5xNkYZKN8sBUhioAGNioBHnFMAuUIzccNUCZ6m5mMu1v3LvITl2DxV6P/+5LE5YOWGW1KLLz3CzyzKEGsvTh2UYf5KwdG0gMMk6YlFpF3oV0inTCVMEgJPJ6WK0jwP6UhLiWxFctLApjCYVr4oIFq5aJUBbhhhEuJcvKUCwSCutQlq9avWoUyhLoJXrpiEwc5hjXwHS1ZfvUmKP5omTmCFepKT0y2EspmROxOhaTlCapNwytm0T2C"+
    "sdDkyaPKEc9HUjqE54Vi6oN07i5wzNS2h1ldduK6BDdXVgXwm4hkhwITUVUZWaoAGgMFS9CGgMaFAiI4QDmvABoiwEXaVMgLS9LDQRqstGQtM+6MyyFOWApgFqaBMlcKSrwNUf/6EjZNFMptCla7KV5KmppHj6VNIiciXyyJLrLL/6iyaiX/5XUsMWR5JaiX9V53/trfX1iX/L/LK/JLL///I9X/WUS6gxEiUUsr8orlLX1/r6iAUS/LDckspZX61rWSJdXLV/y1JwAAAJDNqFVVACYxYwMno5YhDFRUGEfVa1MXlRdM0FVyNgDGVxXgiRJS2nSDGDNCUFSvFOYSJK0nRbSlSRlGiP8rjlRsRIoCs0h+//uSxOwB3EmZRAzhlMKpMqlVl5rQQG+BQmCUmkNuZQ0sifOq9RXQMOjT0InckDbnkPeien0HfNfF/PL/h50X1uoF27hLqWim2/V8Upm4elUl4I8iijqkIsbG0UfBa3UvUJXkyEG0kZzkr0LiRAkm9B39C9GTo+//pve9MxuI1pISKmSPCIKYQIIyZmVhik7cTMszTOzPhDICgMVERA0yYTVkNQI7HGdGt+mnZmnTpLAUwZmOBhAFPgYsYtyZFwZGOBVhij4QySYElVmorAdtZZaYDEqcxtsyTSS6daEwtKkyECRtCeu5TlS8utG4yztJsCBJsr5OE3jjVrtqFdFeFeV59uur1a183fydOmtWqxqVztrdNbpNtfV7pravJO9/k79FPkTNJ50R/PI+nmePpFMvv3iHKp951TOpjGeTLzTI9kl/kmX3skzTI9aFU8VSlUh59+8UxflWqmhefvPMvIe/mfv55Xiqnmf/zTIAzjQCDMhwSAFmKRyJ6eo6JHQJWIBwEeBqGBxIOAMhLBkGAQaBVIZkQViRwgDphkEDJlDx4v/7ksTsAZYxm08svS9DxLKoAay+0GocPASTibloSIRhoX0PJESQkAd7SScIYhqHIchqHlhJ6WMsSHoahnNpDmlpQ82kPaXkz+Wf9UTP/N5wEAHV0vO9Zb/GwUbB4/HAhhwQIBBgsCjwMEBgsCxvguCA8YEPxxwQwMccENbRqOInrl0WI3e+8uSxdvjDULIxGVER8BDSJGMni5iDZCaVjmFMAKl2BdU8UQFAWFBKIBDBuAiCGq0UxIdFs0QgzJuxjBA8Rly7SYZiqJjZkqV3lxAcMigpoqh6BJTBmXhMFOFDLAYSoVJAVNIhqqfqZePqZEPFfI77I7manjx8/YHROCYOfplsVl1zZR5rKmpJ3rvySPXsj9han/nkmRb9qnevGuZ9K++aXo3OVqueLbzejvVd3y6TrZ2u7W4bxVptStqt+6GX3bmrFhqXFNOm1ys4b92pwcG5vV58rN1aMnESXNBlTYm/AJYkYDAwyIknAHADoMMJa5oMnUyNYiJBRkzBk0xkyM41RE0YImZDLAmHmDFg0MgGMy0QgGCpnAa1EG0qk9X/+5LE4QOU5VdIDTxVC02w6MWsvTkAg8HabcUxSoi6QSmcWii7ErW6tPSqb2KRd/fismXaxWTPNE2Fvldu3aS9JZNckt+T3L7kTw7GEix33I5Q9VdH0kX6fcl3/o+9JyI4m5B0kkuh/Kxo1tGyh2pHcOSn8lljRnalsYcrWlpSOxDXLTqJSGxPZvqpHEYSZAaX5WZ9FBDMKq4GEDCRgwEBSoDAQaKBooFEk0gxRVOkoKPC45WSccQEIFkhZB8RcZEIDWoFGSsKrIhChLOwKQiMWkfMDImsR6BQEIRCTYTZRAQKF4BMC4LwvgWgtEXMRgZgjiMjqDrEZHQZxmHQSge49BgR6FkT4qLS2W+PSVlpWVZUPTKvKpXy3Kx749CosLfyoslZbHp8qKizLZVKiosKizHoPctlhblo9C2WFXKy08fOFw8fL46HTxcPHjx45zk8fOedIIAABqHLjBmDRUEpNBplPcQFLokzypksmieYTiBa7AJ1M8KsXqaxNMBFpADVCAEH"+
    "IpL4IBJggJ4t4wz3WDXN8hJutQaohpQFYnDIUBwO//uSxOoD2I13RgzpL8sGsihBvLVwJLiEIckx9qJLLOzrOhrTrari4aJY/YH0zKW4OkNNCE3MrGQzMz8ioRrl06mhLKfJ/TIiJXDFUjujpKHVKlgq0WXfv+U/WKO1pZxmb9ZL2clpYvVYg8wc9FqEoYP0KT+M3cspiww1YDL6kglIlSecQENMSjAz021UYIt/fzP1RQCnT2mJMg5mIRKeoXBkI0FAA5gpMzwsIBhCtyxp6YAWN2DeCjAFTKCjsgTKFAqeCAZij5WyGQBgAAQqMo7VUNYFYVVD8EIAagBARkBqUMBNaxoYQMIFB7kKrorKqlgDluSMIcsHMCuAfQObprpvjBTIxU0mUyaRpJvjGTfaV5fXh6Wobbpr7p1+1dWunbt3NM980k/eyfzSz+R5P1912pq/VjWhTU1dra3audO2v+f//93ydO+19219Wq3/tXOHq5ralcffVrU7/alerFafKt7vtbr9XK4DDqNgwgHFTFXg41RhMZKtBMgqgGaatRyEEjLC8bLlqpttuYqAjDCBisgMRMIQySI2+xKUWXUup//7ksTtgRnNlU0sPZULUrAoQaw+kOhyotiQoxT+R6ZNBkMJNEDV6vHafxjOleXiR8+dPmp4yvGYiURUSAuFBayZPr5JdPr7////hIhyi//1FF8mQK5RfKIlEyRQIWTCyd/085ttuXjoIPEOVKmPZJWpSdetHeGwy7mqfYPmb5z13rngR2QEyF6g0uHiqFxAdZkWlQHiBCEVzNghCrCgwwZsZIBU0ZBiNYyF2MggqbOCQEINFUwABL9mI1OYCZcuBS4eM4AGYhQxdswhjaYSqgQMiczRqiKkaZkWDpMqkjIVMNBAwlOACeR8HYHt4+MExZn08r6eRFzoklZsSyIqX90cbpWNTWrFcrmo+2pXJpqV7WfytdH6f3ZemJXsiJf+Wd75FM/ePpZniNdvWOSZkmfSzK2Z9MxvJXk/eP3qYdI7zzv5lc/eqxGSsrI7fTsEpOV48VMqjwXx7GQvHj/PLM8fSqtfUiHKp7/5Z5/JJQgAAbswHAZ+PLEISYT5qUPe0o2gmZo1KrEQwhHEBpoYv2aMAQc1VmJmgGaAEHhU19llvoz/+5LE4oGVCYNMLLzUw6GzaJWsPpAdWJgqpHKVKjWwFFVGdWFmbM0wX4oGAvuwd9Iy+jkPrcpX3uORTU92luXYDvQJfv/evfS0tP9N/wAcGCAhhgGBjxhoGC9ftLotIPjAY4EPgxsEMAQfAPKL5ZNRRRSupZXLJEOV+UrrVyRX5ZEkErX+skSUS5fV1iFkkAAB6LMKORihSZxAc8xZ4twIR4PGBhQYYGgwQgoRospIoKRVLpXaZQYCmixDTxqBrHT8HAT/C5Op5DIUPo9SfRa5RxpK+KaBoGYhCMzQXKlxVAwPcwZFKBA5JAjRAAQou7pIUaaMg6FAie56Pp/9Loal628l5G/kDEzztrMUUtupTpO7RqtwjFZRMp41OznNnM8Ss8iUzZHfthejyJxxAKyNxGSoUfQdzn9N5AgQdJL//9B+9TNZI9jnECdwhkwgwN+c1onuZdoGkRUPp8RChLBWjAUZNiQTLSwidwqWmZ0hxRYYI0oVqNERAYUFGICIiEDH2ADLJhRyYiCEQQYgCGSCJEFkIKXbTkWSJBKzm4J0rsCg//uSxOCAFV2JSqyI3oLatCoxl6aQG2jZ12CQPRIr0Sc7DC7aIgGElmF1RUIRFU5WW+QDh+DYogBLh5KC+Aeh+hWD4PMRSiWAaKq5BXlNAEpBikwMJQjJEiE6KCZmYoY1sC0Gq+NfFMccMEMC6CCKCJetgjgXLVoaL4Fq2JeJMUcUMC8SlsawSV8C6Vsca6KGIpFdcLyqWBIXjaKKNdFDHEtXCUJUcMa2CFbMxRAkILg1NDBkWKF9HIZgDgqrG8Bw1apc5TUugTD0TkUECcHIoAFsogA9jSD9"+
    "RAakO8Y6PI8YkgwCVGyR4krw2DFVRsNCokmQ5DUONlUTyTqfmHOhipaFLK783ez9i7ySSV6OAgojuzpqun434wfhzx4waPh4aMD44Oc8otzodgfy0dNm23EdVHcXmhpBnXc6iYr//0oAIBCoszAILjKUAmUqAcxEnhgiiHQBajBGDBgwcGNM0L6ABwcIEVhzBIiZEZgEZFEYI4YI6AmJPgGQMagwp9ieRl+gCcHPU0THVSSpRPBgx0ZYPFGntMbPE2kLsSvQmXVJN//7ksT2A569m0AM7Y3CTiBpxaeWMWgLEBWK60SAMFhYWwJoJUWFlesgLEoMUoJWQjNEAGZGKMzQzEODEOjIbB2ihlYsXwTHAuWLoo1srlkxoRwvWxLkUoa6KL/6wnUSqNm6H1UPO+05PDOl612/GP1NrIfJ0FILFkcxRRxQrI4JLRbLS1eVEArytLcwxrpXxwyuOX3MKLQuMeCK05nQa4UXiAIBWZwKgFFCMKaYWbIio0kyacgBmJmHZihRuo4SyYjInKbGYR+BEFnBLLbGUyb3JFC2oVETmbfzRYLtpNlpm5iRSExORdtAs9tEJ9GnK20bo3TdZ04yzmiov9nMYfCgoGdRmgdeM///G393EHT6LoUXST7j3Pio+e//Rv6Lv7003Juf+mjTTd+gR9F3O6H96L96SSBGi/QP7kKDou5EI0KYeEyMRuejQCMSoEIgESafT//Qf9LpJzqBjIhgYgGoRgwxa9WyEFgpA5IYDB5jBKbIdiwolUFhjCegxFg1RysYkGP2MYGAJaAdyBEWNHMVRTL9tnRbb5eSBMGBXREM/r//+5LE94Ob4ZtGTWGSwxuxqIGspjCruUTaYkFE4i/kWTFiTSeIkYie8ERGJhECIjEHBMXRJIU3pou9B00npCySaJJG9G9Gg/f0CaJB0+/9IUOQfo+TpfoUzxJ+3I8cyByEJZunpmCnsrWSiKMLWcw9IoK/sCxs9Vwuy3w1poPFvsYXV3ztXoHddBgYOIFA5jThCdFBybZnjQVFmbBGCLBAY2hYsDDTjRrAENTLkDNtRggRDBlqdUGbIGKBEwCHCpjPBL9MIDCMDSOwEMWkGTkQAqeiEAA56KwQxmb9UT8FgKnKYCqhCcuuwJJ00wfxpAiCXmg9keEvMQlBfhYUMU08qLJYOtGNKnUjQ1fq8djW1tavdG66d9XqxWzFJLKqVVPPL5J/NL1OqVMvTvH3m6pnV0z+ZhmmfPOxMzF5WuaTss800jIjnvnmkkTLV0UrJH7LK/fPXisR/mQuZqZXSMlldvOwSTSSvJZn76X95I/k80g7QAVIAjKRFGnVQEYw0JAwK4NhILAGOCGMhcAWbIABUE2ATiBNw0WABQKbq/FPiqYo//uSxOsDl7GDRg1lK8uds6iFrD4gaYABAYYID4hgLrIKpjK6VwvpNtBZ0HwV2cZ8K0V04Var2o4RXmt11acTt06PhWtRvSPJX8s8jySX+aYYNHAoPqRaWWTjRnjRsZHj4dGxv4cHh6NG/HeND48bh6OHDRmOjR/xozxispAcMDBosDUsBwGREnuH8bS6IiJKIElSAcAHxoAXgJA5nwxnz5ihcGomApYd6qao3sWS3DDAtIiIaYEBTElbTcEPiY8vbM3JVRblK340Zd6y12KxwLGGXQLAK76KAoAWwpmjeng3jNmUUFHdoqCWSigfUCTxAgemmhBcmJCR6QkBFNCCAICETpd6YujRpo00hKiJECX6NNF0RJziJCiRgeDZOk8mTJkyOZ/DcLKxOzGImZTLiui3lP2Z2eimdYMG4GS16WjAUK0jk0cTFBPIiYwUEkU1siYgmRzbsAYVEAAA9EcKyANcplFiMsObAoSOpYWN49HYdESCMWkcPDCSvsxV0xzOoPk9IILHm+cvE3hFPgUUdOLThYQLvIFhhBacLnpiBc9Nkf/7ksTfAZSpZUoMvLiDPLFpFawlueIKxUg5Kp0XwR1TFXivHy9ocQgKaqmw"+
    "kE/jIQ4l//f+TyaTycOEIhgMDohAYHQHB3Dw4QgNiABsPAcHh3icYjIng9LFpcaDaVy/EwziaJowMCbifjAwJ+YDuzHMcwDEdw7zIxx3juMzPMsdvmeYD2aj4bZtjyobGxsa+aZsamw+Gqubfqq/rkCCOBATHRxABYMDRICKomMXQSEScgJOs6xhjAIAkQ4URigc0SkzgcLjTuENMbGFiRctfoYw2HCzS5IoF0VdAoLoulGnUTcLlRh1Ywzp0l9upRKfdGMunGn+YTcpWl0tPFn9uU18lRErkCFwrJU3Iekid5Ts3OXuFfxtF+jRpoe56Bzk0HQpo0SXSQIHd/Qvv8vfueeEMyumjRp/oP+9NB+jTQJuSST/ToP8vp/d0zRaFShZeHKnuffiGJ5iABgERmDBCiLAEw58xpMuiGMTQiRxMQHCACCjYhJR6NiAHBCBA0STn/Pf80QA5A4EVImQyZIJgkSYeDOcEcAQCCEAHBiEFRlkogL/+5LE6wOZ/ZtGrJ18wuMvqQmsJilHQPf4OAauyNqsnHgEq5OlYla0mhX2+DpukopQNX90qJc4dAAecSE5ORnA4iA8mJDhMKD5Si4/OvgzZu9qUjnh685nYHB7rJIXD6SSDoTh8UoHvkKc2z4qGzRfh8vNCgSRIg8H0Yu9/TQ9JNChBBJCkiTRoKMn9lwsGIVGcbnOUg9lWKC58VQi2QbMqm6CjdVD2RqQbVfyGBamCSYRMdN8tUgGVeWuAAZYHOiMSHVhLnstX4neARAAaWdEmS5L9qapuLRbuspZq3W4yld8vgF+nLZVQN+nLTRiN3n6pnJb2WSmUxqBpdGZTZos6S5d59qi3jhgQm8kSdz7G5YSm83IFrVI5C+qVs2jLf5DbKY9vDW3vGd/G514zvom8l+BJHUhaqOsxJ2Lhdh21CiVBgAAAhAOCOjKSgx80MYOwcmiA/MhAA4TMYADBxhTUSEDOTBdC6RsXGCCaQwq6LiAowUACwJBSC9TB7MwAMMC1JFcRMCi75JipvhcEMhdF0AuiFgAy0ULTEU+O1WhrDzD//uSxO0B2rWJRA1lLcqQMKnVkZvSVnwGsLEK0WJrVvahYj6LRXDidHETFMj2TKaTPNMYZ0joXuhiH+cv7188fyP5ZJpu8mka/1Y1/qz9XNXOB07Vn/6qUryTqV+vzyvnkzyZokVC80TPH79DHj6WSaRSyTKo+p+/Uz/oe0P16RDXy+pH6GKqZTySvJ3z7v15oUrzyfytPmfyf+b/yFACAZIAV1GZRZ9kpcsxKeRDUBFQ0JBC3TuslECLAH4IOTHHZClz2tcjJj0os+EEXQADFYjWcQqMwlLWRK+eUKiXQLteOkibwvTwKJ6fR5HyX08mlTnmqDJfKWdoeTNKoE/E3QoxKHXo+l0+mkj6X/7+hOv6NC7oUv9qV/alvzavbhvLe7h5bW1nkVjctgc35DecD2+Pv/fl5/CjZ17+miIUSBEkj7umgSIOfScjcmmif0L1CY4GsGmWGmPAUOkpRmFTCQgKnjghBLqYo+2okWRWMKtMIEMRgDKgWw52CKMSJLEqbBvIGUgZfB5oAZYu0BXwgkgKCpQUQCChGgIhEmF2rtbgp//7ksT2gRz9m0Mt5enCyrKplYenCC2iFTZE6I23Khbmku2ynCKqltFG3XZzGYz8YSWbPdgVvbsAQf9+9S3r0CgsiRoBZ3TTchQP4l6QoOH+dPHu7/vQOe9JJLpoEkujek/9H+9F/3iZJGmm7o396afd3u6FD+gEwmSRvQI0hIiTQIHCyfD/EHc9G5F0STkaHvTT6TzoYwYDEYgGB010ei1zkBcEYYGDE4yVUzRTBpEaRjIdMcaYDmgERc4MoowI8icS/BqEI4Fry6K7EUkGxJiKLKYHbMSiXaXvEjqosXaUu9vm6/Jojcf6SRZs7f3ZNE4jSPLcikQpP+TUkneBxIpEb9JcpOrqKLWssmTJFrKWsovlBARyiZS/wImWUSKJqAlK"+
    "4EQJEia3YQJtoZhmAIAiHex1O4h7F5UyHDMLnt24EAhggTVCBwlqDtuRZFkOt1r3baU7Zj7CLqm46aCwFGD1yMAJOAjZBOMTCCcw8DnXMxYCmnWsWMTMRLA4RCBmjaAMYAxkEVTmWCoAHXEHZBAmGZgIeWNQjTTVIPCoCISjRrD/+5LE74PaGZVCDWUvwv8tqMGsGfk/KKxdR9WBqrMATBLsLPLsBAk0E8CEGWiU1ImkVISk0xSQ5U1KmJ0wY4akxHiYfzSmmjZplPLM8fyzdflm85fu8fKmf99KplWpPK951TPp3jx/N1M9TEzO/lZpJHvnmled5KhU77sqInYXUr588lP5218/WV75mJHMkyufMrGjWViTbMwTsBivmP/+R/LP3s0zz+fzgzUDnoJMGSAKICxhFMaCJIApwnalcgqKjI2FgxkxiiC/CIaagCGLhYR2CGPIsCgAUNBOm+KhLkq6dZBKQhfNBPQq5dMUKp26an2cJJUcbonyZ2rtXbO3VdejdJf9FQxihdH3TcS9fitJeiNyKfSfepBOJwEjGVLjfLlZX5fKDXGkaly5cr/yw0G5YplOVlvKl8oULlMqVG8oU5eX8tGos6ugmFQp1Klx5Lj5Pf0V+gwgTDxgiDSgyKDCQCsodBouGMDFtTPlSZUNehpEZgOleYYFAYO5njMruQjGj13kqiKYyGYSJMup0cZQYIJCDXa1S/AjHMMtvGlo//uSxO2D3EWZQgzh9kKzrakBrB4xmJjhcdVpccuMigOjoThwYkCAhyk2mpBxJpkWaTJPiUkvqQUhJZPJKT70TZBFYlS3IiZogTOk2mCGjtwcDBWoRXWieJca1euhjiWr16GhwnsMroyB0Y95HNyqU38LSVZAs5OYJ0Nah0QDfEvIQmSYF/bpUpcNJMkSokGSGn3FAf0lHcyQ1eG6O+JcNN+5PLlVVUeISoQXm2btZdcONWYMBqrFg0ChLIUaCGwIEstWAsDEA5oLh1pjDgUIjgYAzUjGB2nsBnAwAa0iowMIEMNZoQGViVhoxkLNFYX6oEZlTJKsBYLRUb7eslGlUsAMGgVVVltPAt6kgWnb0OI3o+mg4cRv/Tf0T00nuT/S6XSf0X/SE///Qp/9NP9Ei7ui6bkSaaLpPci7kaF7+/9F+iTJUkbv0D+kl39ND0ZxIlIUIp/TRIkB0l6Fzumk93SRdJCqBA+pjRQZmBjQKKQlBUZcynIiLLsFgR+EByykdQywDElYBW4bgJgAiQIiAN08rAEZ5YBMAEwAGzG2Azc2zf/7ksTsg9xtj0INZZGK3zHpQZwmKJNkesekBnHrNrmwbbSOZpaRzL6/+vq5rVis/dtSsa1Y1y+Wd/O8l/ffy9076sdNf/7W1927awQ8b8Hj+Bx4LAsGPg4HGAPAI4wAMARwY+ADQAHHjRoGOOODAwGDHgwPAwCDjYCMBDwAGbNQLUTDhwYUGggKRIBytqYsgygFGTJrg8aPMjIEAKjAgk5MkCoxQQZfEB4h4rmuQLICt5krmRGB3iu41yTJJAhAGQMggWtA1gCoApgAIRcRQB+Q4RcRkkpZgZwOQI4sQVoHM20yKWmxS02KQaYC+MRMGnzg7WrVYhZpj4V7tClb3bxqVqTSyss46X7NrVfFrzzd9Ip5e+kezzKlSy9D3ipUk72RVocpp+pmnvV57Ip5nz56pWhDlMpXz3yTvTANGeTv5/5JJE1I/eSyPJEyoljFOhqiXnBX6a77p8Kzeq7Uaw52JcFs1RAAAAy0cUqgAOGIOVI0x15IMmAGgHBwIOAX4nEZ4ZkFBZEwjzGaPEgHIj0BlIopCEtKZNoSCYC1BYxCHDD/+5DE5QOUtYdKLLxVQ5oxaEGsvhFCAqCSILDgqi8MtyWpCUvg1005HSVhqLDcsKImaddoa1K9MH2r66XTS7lsuV3De2vDivhWWaXUz2l6zbrXqv8mu0qfd+4onL49wmnuPbFVR3m6wC//8Uckz67t5Z3UDnCE"+
    "AgQRQ5xkIHFqv1uktt59lb6/PhIf2BAE72cwREwRU3DEmKA1EPMDAkVWFrBGRCwJaZhhSqRimhMzEh4CYmYPodxJ6DQSDJgp5mAx54i0daHg6EIkdKi6tNAgY1N1QIpUKYlwgM9Vi7C4q8L8QU6SoiHpXyctA8AEvB0qgZK4GQpKxbiXFqVy9YsmFbDBCgrY1okQxSuhgWFRfDKyFdAsXwrlkBxMUa49hXxHcCEvQozpcdrjBevi2UqdIq26OvISVIbm1bZfLJTO6u/b1KEy6kSkyFtKliNYglIXiSsKUBUQSpCsjhEuSoWSzBMytXxKIAEBlsBnDAzEYIMMCMwwUxMMusBDGKAcYhMFbhQRnGZmhAowsITT6gNEYxgWaIqJhBEKMwhQMwdmSMr/+5LE5IGWdZFKrLzYm2cyKKGsMliXzAy6qp4xG2ArJcpmr7vy+7ksHgyD33ZjGX5fqK3KekizxODd+KU7/BxAjTBZEjDiYNPchRPe9F000CFEl+dIHpP/d9/9X9z7/8n3970nokv+7/vc7uT7nuQpv7uiSPd70b+k7/uTT6BImTc9PpIEyHo/3uTSTS6fc8ARjgVohouAohMOEgpaBUxaowYsyDkSKg0YBGIQAIcHVKvCwQZQIyzDjT4MYc1VREOWpQIg7sHiQe3dTUwhy1DZlNF2lzSyQWDRQacgUpila3ZK9szSm9YRTP5EwAA3LYAa5AQVi8ploqrIoCkU4VpWhlbBDGPaGpE+9epm/iFN8usdtXHLd1Z/L3f2/7WYD2JbK9ZFPyqzOv95nfR2Q9+9ZnfwyykpNmt78mrN9KcMlJYJK1YFZbKUrYJKy+ArrUBcsldBKyJbMrIZjhnqzExqcgQgY2jWHBCAuFARaUhYm1YmGsdSx1Lla5mjHU0BwzMDEA4c2YUwGsLsGsMNAjK6yCI4wEAhhy2rpLjA6XqsbN0w//uSxOQBFqmJTKxlL4MuM6jFrLF6y7SqrliAYDABx7lNUYK+iyH4VVaEmGfj8tUeaZjopFPnhoPUX3hoPH8gagTBNP30sqZmmmkfSSvPM0v5vLKX8yJlQvv5J/M9n71STSP36lnevZf3iqV8r9lmkfvJO+a5Ju8Znx/MnklTLGzyszyZ7KyMnRRpkvZmbv5pHzpileq6aZgeMLp48fO5Hkivnnle+aeWf//zkAIOPXLIiDLSyK6C0o0RAoKsTkLCgxQEcBCpAFdzK8CvCzh7pWUf6jqBbKdBii0wYovekChoalfCJDVdDx7rwWyGgaI5mlDEOX2hDSOaUNQwkpejdOE+DedtbtrVzs3VTM98sxkobJOq3r7yfyvfL555Hz6WaeXyzeWb+fyzPZ3sz7zPuPxsfG4zjIdj/D38N4ZgCAIYFwr8NCx4+NDodjh4djBwdjR2HBgex/x9QAAClHpwGdCAcBURceTLhppEArAgU+KlJJAEAs4KAK4TeXwvwHHGAKtELumMCmkgga4WsSPXOwaD30ZnKmqPWukGCOgoOzCEOv/7ksTqAZulm0QNZevCtjKpYYeWsO15PVynLfiDIQgHbgx0FwyQikYo0lkOvqzW14ehuQpOXmHKamsXv5X+UU2POg2pRBS/uN2d2x9j99ZV7Blx9cz+V5cZZRDEyP5MDKIcgQLBggmsMSILC1qUUTWoiQUHKUUUSDdREkrk+RJflf9al/8s3q4e+Ch8uSDiANQqorUMAZMwYMggMA3KzIOuGAAGnIGJQI9mRACFAZioHmUegd/aoYlsDE4MXjz4OIA0SyUOmKGo8mBEtWMCEeR1AcMOmgFB00eB6Q8MHQHxCQVDkqzSFsw44HAUYbOYDCTH+kiVntnkkmXywIf+hzUXQ2VYbBttStVzUXg2i6F5dK1qa+b3dNbU1tSsdqxXHA6df8+O1nE1K3uufqsVvdJtMtavaurP2tr7tXn8rZkQmJXhovH8s3ePEbNM+ePzCRPevJ5TTTMiafoxMTo9FIqWUZ8qMnkRqYePX0z9"+
    "Hv/Ii+/ned55lRAAAwRpXQp9pnJlIMqUQgvNPopsHZelSmRIkPBwBAMHGKzFwWOJ/R5YgOH/+5LE6wGXOZlKzLDag8Iy6AGsPtA0pjj/r9kM1IV6LCTuTRcFTQU+r+xp2WAxyemO0M7hHBqjIoNTOmLnW7265MOTjXmesjrOJf68ft9Xy/yi+Vyyiv1r/JKr1VdvMtrPjZW/z8bt2zOdVPO84l2zzDXVJChI3GrACGodTe17SiDfrBQTQiAAA1dn7KaIMKgyqMAVNgkvGNInglRIJ9RgICS7ZgC0lWduquXlYq3xbEuknolW4GaRrfPLVTHc5MZqq5E+mmQe1WS7D0Lh7aOhYDUzPiGkUlxGgqKgogo1BNQ8QJpJpCMExP0KQu9Ppkf6AnQIeSJJIHp9Mnvef3MjZwzor2j5d6YiTRiZCm9yT0jzgXRkAoJELzx9CUgVNGBuBzmKOw31IuejhvMnooQIz6RGT9GRIzyIlTRJJI0003ICd/Tcl/0KIAAAMTJ5AcyN4JN6iGA4OCmGPBcyDoYOAGJXDyI0BkQoDMoTTETEkRA2MgJB7oGIT2zQ8APeUSMi40AD+ZNnY0CRAgyJAMDQR0E2GBAQ/7JzRBDk2TDwQ6Cp//uSxNwAEzlvUMwk2gsPsynxhicIJU/qGLFBwT+gwl/h4J/ieBUk9HoaCfBViLD1BUE/FYOJXujSVhpj+CM8TZNps/kLVjX3TtqDhdKw+HXdNRvK9rdNX7WrFermr//unbWmFcrUJVvVndNauduu1u1a1K5rQpqQt1PI+86ZRsks5oohN989km/mfyzeaabyzGm9fP/0UjzCfclSNeGy+TT98/lmeImbv5v5Zp5QDoBuALCBR0LEAapUMBAYIAgoMo2kyquRNoCCIYYXVVNdcQjGOOpygLIAVlorMFGmAIYRBMDU4VMwVU78M1S/cqDGasEas5cbfd94Pg1+qNg8YfempqW9BkAX4PpLlJeAwMCGgwQIccfwY4KAjAMBGwQDgvG/jwfgQEADDDjDeMD/GGgcZZRX5RS/yfJ8mv9ZZQGT6lf/kClkOQIrWS/JLUWtZRIvq/////XVAkLV0GwuHRRL8lgGJSpYXhMifJRgXDJXgwaX5LlLLQiBBQkRGXBmNKhVqiCKpsYu0YI2rdAyCW5tK2qcjZn0VhTfGBlYhEIiPP/7ksTzgR5RmUMNZfECqrQpQZEbmAiqzcXJlzZFYI0nW+6Yra092AZbG78bbZ9YDon0s6emm0jCeo5rvRk3V8CtwycD35zw4u4TPRO/QkqJ5xGg7iPkEHSn2882ri9XY2r2GbOQoF3+Mns4hMMO8mnxA6CrXi6Krp1cYGsK8fFZuNzKQhsd02XCknWRAxJ0rGiAGaEEBnRAGMOGAqB9wqgMO1GjQ0FCpo1ZotMYKCbRCBVjDhNbU5gjAMDgzBqS8MYwQDDR5rjCBEwARAYB1qKMEAKXzN0mywizJFUrGVXftJVmrN31cpMJmKYNDSQNBt69BtyA4Dv3FGw4DPeC3QA04Gkkk0nJPBL/h5G4QiV4iRoOiQP7o5nypSlO9qpcPoegFkf7nPScmkjS6SaB6REdRfvTPPRokLiIVIE0+eQo3HXJ9zxSmg6NCQkJxyJH+e7+gekjcg700f/71TVbg52ZZWZEgROlkByMhBOQYMGYYMNVg4YCLIDyFADbHOgksa45rdswCtREwHQgVtWMKgqrpeJKJeBxhCCRAKmRWTBTCZn/+5LE6wGX5YVILWExQ0CzKNWspfAwVmKSiTSsMagz1VX3cqMUDN74MpIU0kaAFUSSTgYAH393ACmkhQoO5NJJAgST/TS6aD96NF0DkKD97uk79739C5/4n/R9NL/o+5GjQIED0aaLo0+kj6FG9AgQPc9EjIHuTIHoXHTqA65AiIj3RkqSJI50fTR/p/936X7wCBFZpvGCxgJjRyMIw3xwFUdJYyWF9DSAFmjcoBJgY05MPnAVpXZCBMQgsGZO9gvI"+
    "WYZzIJUE5YAXIQXFWmEKuhajOUkwwYs0yAKypHe6inau3wjCR6SUZjKYg9zhOMG2PYcKuN03DjNwnbzznhM/fk4O9VqjyqqRUKV49etCrml7S88qneSdflZH7yfyyPnsz2V9I6e+WTyvZJZ5JP+0fql8qZJe+keH1PLJ55HynfTv/IqFO+fPVQ0z+aR40qeVoleSyzv/Ihkkr2dUTyTTP3kjz+byykgAgbOJasFLocyzqPSiJeZ/0NACoKLGCIKFKds8QDmKCY5SHckGSSfpBlBVDUFBCAFoIWRQDBxSaSfd//uSxOmBWDGdRg1lK8NZsqjhnD2wxcy0WrLRS6Zs5SunwehDDkaeTDWOphpMDkCJJClTSiGXFdCklRUslR1/5NUOfXrhxPly85imCYoooF0Dz21m/zMvPLd/ctWfvRcPzmenrx6e2zOkaAQxy2JbOHJbE40Yu3zaRBVYjA9M5aP0hoxCkvDfpCNAEQjmBy6yW5iyg9BMe6VUOFAykzKYEUyS4QIYZhacIaMxEisLAQRcaBocwXYMdAaOMGBJYuyIRn6CoKaTQ/QP4S0AhF6f4/AP4YZNz9NAUo/D8A/k3Vg/AmxeD64z50WjUW9Tb6aVMOleb/aurT6OMnZxu3bXM8neot29nevpnkz2ftXa+1qxWq93NK880sk3/8/XnnePJ555Zp55JpHkr9/M+ZHzxnY5JfO8fzeWZjmnezM779//LPM1u3ZwuurWpWula1dXq9WKx11e1q9XtbtWd3UwuYxYMwwYwwc0RAyJ4LJmEMVM8ZAJUHVDFogyIGMhmObRwAEYOCA5CZEwdwwbXONDjMhzOpjmiOZwTXPiIG8mPwJiA//7ksTkARW5c0yssNjLVrHo5ay8uKtTwAKROU0RTMIoCjKMRRKNVEvgOjoooFKbFph0tTYLlqbA2AWomARRDEPQ8cx9tL1+9IaTpSqRDudpSn2pC/Kl49XlW9Oxp759K9Ps+nr1Dl96i3iqfNffTSyyTK9GyTTS+dMJtlZJ0e8nZ2xncPtW2cVe3K5ucKO9/bk1Y7anx7KB257y1G22q6+6XcrOmvZwE+Nlvt6Nbah5uG8gcJ7Dk16wu8OVrWs7ysnHQOV47BB4UWHQFBQwHBqoBBwceIxBEIHDMwAgYEfNko32BKEynyLExXl3LMLtBUsKMHYI3FCeZTJWwIygqIspJVd0YLsLsEQqbC7VmNkHqdGx1erOLqXp30cUT/yPE0iZUU9lleed+9lRLyZ9JNI680rx/K672b/zTjxnpvoqs1Gh8OxkPxo8djx8cPH44dHjfx40aHg8MH+PG/4eGAFDw8PDQ7CsODA/jBgdHRg3GxgzFVGcZGDIIQhgoCRNR5IARkAaYIUQM0EA0wYMxxasdxmIxsYl8wNZAfVGgZAFDjT/+5LE6IOeJZFCDWXywr8yaQWXlxg0vDMEOAqRL1mrBYNWcjMrAXVEAGZwfBjMH6fpWNy6NqizIFg6X/SOT9NS/7Z4MvU6MO/vd0DwOBhyN/6JwoROcjd+m5Cm/v/6bumk93c9JGjRuEbhB+jDyNA9yNN5J0CA45G9MlRdNJC5GmcS6JzzzkaTiZEmd6aNAk9GSH3InJo3IURx3TSSSSSTTegd//03l4wcyBxYBK0Eq1xkqAlIOJJujIIAERpiJBWzuRAwCwgIcX3UzOXKBwpXwDsTDGBrIYsY4yYxWOcwwOOEQ6fECCMZTJKkmEXlFknG8XevZpK7l4qeYQXxXbSUr/LupIkwmKv605iThs5UNcGliF+7fuuLEX9u/S3v3JJokXSc9Ei6XekgT/IUCaT+7ven0KFEl0nPOnESXTusuiulBVLxjR0VXe7Gi5nec9w8b+5kN+1IVbUM8YYPDtbtwKyqZhu3XTHfDCkwMIM+nCAogIGsCNqzAusXZNMTInhCKjJkEwGLmZIF2DgkVkmEZmmWmRFGetGkCtzRXKyITY02//uSxN6D2CWXSA1hLcMCL6kBrKYx"+
    "RZgFg2ydTcIwnWWlISpyAZCy1OE5W2Xa2RdiyV3NlTq+jdOidCN0UbdZ13Wo42Mg/ieD0YB/GcYlQUGhYO8pGxSV+NMtLFOVK8sULFINxuXGg08tLY3LDQafKSktlY0lhv8aFSmNS43Gw0KRsNCxUJSvL8pLlhsXlvl4AlE2FBGgWAhEetIMgCyBhzIBCbIyvG/C4x6VDChlVHoEMoAxARPBYtCJswZWA627iYhohEyx6qhi4OXCwd1CBRgtQvNQ5ioOfTHaQlTFWErsaTFF2v8vFE9/QhAoJZaiDcSw3XLVsBShXQoK4JF5YgkrysOzgh/hfTenoTEfmBjKsYNUKT8JfZyzxzZyyhITdNGeJE0iQlzDFTia5fD8ixWQonkjtldmGI6bORypHixUxRUr8P2VidgGKkG55A9lyzJm7ELkeazVAU1b8smnGYkQtcv2RBS5xdIGmzSJEqlMQwKiwSgiyZlQwjDAwqTDDPSREkUzUbMYRLJqqNwL8oJUtREDL8rPWy5YJ0u4c6PNk//7ksTkA5axl0YNYPMDIzBoxZYnUQhlDzQkeBoDtRjtWI02ZkeizRYUe6TLphdOjRRrK8esTLIzMqtfvpXgpiiot9ezCQG1xUzfv83Dx/XDC2OGDRo0Xxm0b9J/TK027T18dyyo0IS2KrIoLg2cRZBuIjWISg2EYLaqriMIISS8IFLa4cUFGTjBCdEVUIwQxMFKxgIMSAYLtBUUIyJhSSEw2YsiFkAsxS0yDJChJlNgRiwJGArsitgQiFUgQzISCTZAKTpLTGRWLuQobZZBaURhVOUJ8YXcPSHMrzbdBzKwbSsDkLz3Zxjb6uJy1G87Ps+FY7V3Pnk5Vrp01q9q8k07E+n7DLJIrGph798+ezqSZ+//ezdSPZJV6Z73k8v8neo6WeSRUTzSSySPFK+aH6klev/O87x/J1Q0ydTv1XOqV/qV7K8lPhDFQ0vHymezSyzSPlPLLP3/n//nm/mVMPOWWZcMITphzgwRNYyLB8tIZ4II3ZsnQEIGRToqkWUDWCFmZA8IwqnIGZBUWYQ8QRk2RHYJLkUBlCJNhUU2SzKkLTn/+5LE6wOW9X9KLT0Wy2ay6AG9PTh2gjBtW4GWi2cShMoRZS7U6EKkm0VEJqyAKG2ZdphhhLU2BMBcAUhSZDSNJGmCilSTleNtUvTmIcOkY0rQi379HzqYw1TO+VU87S8meP51eebxXM6V01402rDtyct2snbupf5e9kkNvydokkkkfmE+mlnevHr15O/Qx+pp3r6adUkefUvmVU0k3Xmjq1reyIUyMzp8mJHjVJKwP3it871/P308j3u5pJ50g8YBKI4MqT1S0GQloF9gw8MFTEZcAR2VrUBo6Y14mhARqBESFRQZY2cuaGDqtb1DoFeAYisIcMI0BFyVAZjEVa8hhiGA9VJHKVoEwElHrXlLK+VS9J3/fyP/K/lezTTP2maSd+HhwYYqs6XLcyKNhyOxseHYwOjfj4wZGYyNqyeiUbdJ6J2qoRdoVu8AfiuUDxtGjm/N/fUQAAm82jBUwBIWjIBzDESskGJUApkUBgRI4JDiJiAIMEBVSMABpSioagjKgih0CFAjQBoSsaqowEIqFQDV1Y4MRWCgBqopInwI80BP//uSxOiDnZGdQg1l8sJhJ+mFl5ahRSkzxSzTGxxSAcgI4Uk0xPifj0E8Q0n6HrxYe0r6HIeWNfaf1EXZqa1f/1e7ddWs87ySZNJmTyTv36kaJHjySWd+9f+dknnm88ysVjprau6Visau67V3bv9WPH0vfKf+byd5KqJ+/eyNEj9D5V6fyTPOfb1/MpOp5J51O/fv55PNM8kX5X7+V+8Ujx5MLAgAAwAn0AlPOLALupGlnwSpJ9iy9ASoLAZqj4kiWSOIQLMu+gscFsfG3gAwyAFKd9oKkUyEfQMhNZxWhI9mWN2Eap6EjXiiKAfJLSkVp8uBeVefpoJdkG6rJ39ZXeXucuVa2a2xXu+n"+
    "bV7NNOinj2WV8wvH0z9lfQ8ycXHKN/qZbs/1J4Ny8LdrQ/orJeaSOr+X9kSJIJrUYJEkj5uYqa52GFC4NdGKCYikqmnyqtnV7gunaQRYCAhBpMYwIp7BgOh1LnCEYMgGEjyIOBxgIBAycJNFAQomj8YAKpxBOaKBkkjwAPDMi8sIgy9/zIJLCKkVSqmDg0fhwlkwMZNEGf/7ksTsgBsdl0atYe7C07Fp5Yea4SsnUiyUOCVPJEepOocu5pDZEr5Ooc/jSn8bM/j+fJJM01p4e4Iiwf/FAqPir89z4d4q/6P9JAjc7/8/z//5z88e/504e//Pnjx86eOn+KDxw7+fSQIEDnd6abu5JNNNGjS7ujTR/oO4Dk0CSNLuQpdCkiTQpf96TkLv//3CCONDAaIEYwwZQskPDwSBMMYCwIAAkqUA40OMqDMOiMOCGCJsMFrgcIY3BqOGOwDFCY0ueIkBoU7wzVDWuWEFElqLRb5KhlxdEeFROaXJWyKatNYTToUNNBobSl2N3vqGXW/i9Kp9hTj3ad/rtNJotfi7gUkTeekidyTHzpyZ8oYlVbP1G5CjLyUPKHv8fHq2agwgROe4nI3JI08FGlzhyfFen5cxYb9SNl7hI0cyM/6l9qU6orM/KP5suG5whKeF0hBWAjL/7/ZVRgBJqZaI5qCRApFCZYAioAwIaiFQ4wKGShkQDJVImWEvgZcQBRAGJigg3jEIBGAAGBAjIEyyNnabIsR8DLgMTRDfMUEixJ//+5LE7APY7ZVCDeUtwyOuqMGspfkmdJsPizlnCIb4vi+abLOnzfNnD5e+QzCMjPEaHUNAjQ6DMMwjUiEYikYYYqj38qLcrKzhwvl/LhdLp3LZYPYq8rlkt8slvK5YV8evlWVFucnE0PTSST6afTck79370HRdCiQJo0CESiEWQgigckHxJ3IegTe5/6X//6QTsOjUiDEkDRGwaIQCKLIdyUsYI2/COZZ4YDDUgvuADl0zaw4XGip5GyAZkKeMgkCbd1kpEp5MuQTJasLL9l+1YEuTnBZbFwvFBOu5fsDOU3Zl7FlYm6kSH6b6VvyyuljTZWfX5a/UYIgWA9IgJTpAiICYhJ3cBEF8rXNwo79kZuWmI7/nP5OJgpDd+xUETL3o57t5GqvVW5pIGUcnXL72syR2doweK1Fcp3rJsE90Ky4rkbMj9XPIyofMeVTFb5e98HcuBAz3gNKwcKOAZUgEK1zXEIsAhYRlGKKvM31zEwfwdfNc46cQM4dBx00nTyZ55vimdw/7/F8CsQzngxwLvmeLJxwUcFR3XqjsVnjpy8FO//uSxOoAmD2bSK01OwMQMCjFrCW5lO3/L2yR/FPJjI6yRk7+GALjcTENEhjdHMoZmYShGCNCQ5MZQ5QzKRNDhEZIcmCEZjZEiM0SG56SSN36T0PSFk/3fiB7393f+l+5C5N6FJF+nxc4f5385xQKjvFR08e/Pc8KTwqPnhSSOTcl0hSjIHdJzkkbu5JCgTS6Sfen+8J+lkxiKBzFCEciTRyEAK7AaCYzImcIgkG2/YsaJQChXaYQYYKDVDDLQ7KdBdEBGFrwcqdzIkoDjgAUWubutFai7i+gkMPHLxirSIsPYdZYZDEMEwkOMFDlUT4nxtP1SpplQ+kO5nlfOlb0Uiurncr18SoT2HJ5mcvu5ccnVSUtuf/ry8drF0u8nSemjTQkl/+HhtQusy727j6kfot8847dmf9+acLG804KMC0gyc6dmaB0zkl0WtUETsWQcNCwcAFS/RIGARUaZEyEw4olME05E0LEUGyQEABYXBgAMXRAQ8xZAmiCQdKuAAwKYMGTFUWUAwMMt+ShoHXen2XNJARICDAjC1NmlUgiyoUqHv/7ksTtg5mpm0YssTqC3a3pBZenEagxCxmNKpVQYhsPp1NMGoLD53ikaGiR48eIYpGl8888/fTIchjzzyzKs83j2d85ISpJvRo/0b+RpJfoEk0idE95B0bk6y5QjHYZ"+
    "hYrKcK0z6jEtDimrydXWSh82Q+PGAuKzkyp2pZYqs9pmm6drt/QCBQZlcbcQZACowCowJGBRSqoXLYqZAQZhuj8a5Cj+ZBCDUJgZhiW6AcwKcxOQHMTEkTAtjEkRBgwZOKSwgryDYgyBxCHQNORAlSSPikzSEdgPTQDKJqSasyRRJ/1IiUUr2zA4Qdy+AzD0G2PU0oY0m0bYi3Up4KlT9DhawBCTiZ4pVK1NSu7W67p12t1/3bUfJ9tTWrXasd/umrtStdNTUrz+6tdumrtTU1ule6anbvqxq7v/98+ffzySSpmWWfvZkymn79HP3vnn8s6lVMinfoaq/PO8eSyzL717J5fOq5J5PJ//OhWcRPBpGDhgYNLAJvAcHU2TvMEIQ7MqZam4MAhlEDjJCNMQDEjBhghkBIWIgASypT5IIQ+IhUv/+5LE8YEYzXVGLT04y5UzaJWsPliTuX4kIvlBmgLoPQr0SHEXp+SwhiNYXbI8MRhRptPj8YGNmdPZmBHK9HMzE9Z5ZnyslleySTyMsbenG19et/85qXyZm/kX5xroUTr5a4vfj0osdrDtIzKrmbIa+7s21NxOOKDsoE+CA28ciGB3/9aAJ/AoMw5E0A0ZHqBhzkORjCcyAYzaEwYMOHGRBhA4y8EKKzVkTNxTVpzLMDIKgq2aAJmYjI5CMaJpdsKgvoBKgixWExzRCA5JEYwIZBLrGAWXWS8IgE2VlKcEILBywAio0FmiA+jCFVt3YOgaBIEgCkpLkAQJepfpqZlDewO5F7/p6amkrd7sRp4p9yTfdv37iBwlQIxMjTRiJJD0aH9A7ohA5yAPgETQucgSTcRudxUDCEUkPJBU5HydD3vDhxADCQoAhxCSOJUCZ8UHiIlOIzyDkTkQoAQBDxOkgc8i4r7iPoECSBAmjR077xCSLMFY4kJfMwxN1HgHYlaCpQSOkkKgGgyZE5gwHBAIZznmHAQ6A4GTm+Dwjn+B0YNB//uSxOIDlL1xSg08dwunMyiFrKY4ByA48HfIBzeJKwGqv8jwICUfVSqmHCB5KTI9KSZA1dprTGlFgldihyAZprT0A0nf5/vf6TSVswCACXFMRQ6IodHR0RQ4Lh2IoXlimXCiLZXF/ESO/Fwui4RfF+OC6ImLsXi//KFx7Lo/+9ChcC3f3uegS/S/em9JGCqbumhSRdChSc/pdP/p/of00/+410IHMgYNBAgQAGpgwStFy09AsNUwRPGrMvGcDAyU6JxfYvwZ1F9Aw5iyNOUwTFRRZSVjTHRPbvAKETeKpNkQ4NIvLzi0nf+LSW7StkiknklKBggDBCZAkAAooHJlckBgZZayRZZRXlWKKPa8ZimxnJ/+If7+9OffeomyldRSiHV1994zt+2Pvx/GbD7meM/d4e78PAADk7o0J8lOkou9kUO9qv+KAEaijMBAYAzHwcxkQBxCYORwIYWFGFgZgQiZOFgAUARQFhkx88VcNIxpYgZMRGIpRwDUaoFGYiokjGFA5NUimYShuBGHWc7KiRlopjiMdssTLmt7Fn9DBl4Lsf/7ksTgg9gZmUYMqTzCkq1pQawZef+JF8FGC0lMYwVPFm/Q8c6mnHSDbeSmOX8NMG4TlpQx6qlIThUIcUr59K+87zqZ8hk8kqqlkaH69L1L3rI6nk8srx68ZWp+bjGhaEMz2d4/eoxrdSxqoW4WVl3FYxZsV221drFFa4J3uqtu3BrTjXe2llX/TU5rlycnsj9+/VSGDkVDyR48UiHyTKRD2mdVHa+ezzL3VHf+TzoP+VDw04YNPtLVFlTULGC4Qxgq1VrlBh0xU4AUFRssLGhmH4zQ6gRUcgKLcpFRyoMFKGyaBpGiJ8KQKSmhSUymhSDQE/NM0emjRG100mUwaXTBpJhMpk0jS6YdSv2Z32JmllnlnkHGD6DhqONcqR0xxuOHccMxsPB4aOGDI0aPGDxscHvToi7Vh3GjB/x2NHjeNjMPKSET3KFGek1PAJlFVQBKc+FX"+
    "QMAEtUgOSwEIKByG4qgREJvUhYRQQF0QcSwVgyPKB5ES6aRzBiYBq1GZQKEEsO0pz2TAkNzcSBplamRL5OBsFWfqSVp+leuC/OtFZgL/+5LE9AOelZ9CLeXywoMtaYWHlqCUaGciWPmvEVeFlBVhg3Gum2ituabD6hWwzsJnk3unmbz/r3c89B96F3SBD9AgTSTQIE0HQvRpI0CeHo74H8hPJZpWEoxgeic4ryaA6HUAqFQpIiNM6cRHyJNInJnJHk0T+/9LpIe9IE9jKgDMATbgQVFMCAN+ZDmKpzQoTjijA0WrG2Ch68bYGzjmojB6044U43g0tcwvgwrc4yQOFiEqaUIZQocYoddKgWBBL5oimWEC0QPWHLasISGMTVg4gcYtO+D4viLR9ApEAsJfET8T4UhNg5UyA+x7jCNFMhqyOTBpphMJg0hiGih6G/ryvNpqV49LpXNStdH26dnwfPdtf6ua1a6//dq1qdfu+1ppXOmtr6u7U6dfq39ra3atdKzq43DgQ1oQ/tH/5ar7R+0dpXmhf6Gdf/Q5MIud+bCJNpHplEvJPNJ38zyeZMyT95I/76bzKgwEdAegVaNbKAsOZejstYvqAkoZwIXEYi08RkLxsODlikjrBn66AtdBVQVWcu4IQLtkzxOcoy78//uSxO+DFzGfTEy9NIOysygBrD7IBPQwWsymJWmsScHyEyDpCDBiLzDo7EmqBK1NkUpuRoEKBMRIE3iLh9Ck56B70kTnvQJdyfkvdvKmTIUIKQscWih9+pgQZjENQbNCFMTjwMGMkE0ngkw0ChCRXFATqGIEaRWUEYNQGelp6qbhq0+WBMKCRgokWBICAhZJL4Rk4UGDBUYKAgiETqMR8hFNEUDfkeoFENFk3igJ0FCjFyEiU2UKDKYbII0DEYLqLtQoUbTrLAqE8uynIs5t24NwDhdi7F0LyrxfjZDjLuL8uronLWrw6nRvq92rzjHmcSsVnN8d5xq9X9XNc8vlX2l9M9eP1PPJ+/V5+NStVjW7/ll8sk8/eSSy99/KmPL5vLI9mUvlU8jyR9JMpPOqnr6dUPZXvVPO+d9Ieflmnnn6nXmheU0z6SV68fzSSKud/J+9knlfyf/vJEGwFUDljLCBy40cFkQcInsieZbxjchdgAjFZRIOYdZqBGOoVhBco1XgDiTKBYJaRmOTyQbpzPkaoYxAwSHRhC7omGGROQmL2P/7ksTigxR1dU4sJHjbZbLoQby9cHmMKbsuxvl3oUU7CC4ynahy8lE2kKdr1k1LSX3iv35MAMkPEKAUE544KkDgKehe83CzBUwKMLbl5YhTQ849F0bkkT/0noj6aMiTTQo0KIhJUnRz5crFMfCvKj+/nD4W3n/OZ41Kow8t25eZjCxnInsMFjm+5QhH6WyJe05cKRAJHzEgcxkfRRC4QCg8wEcBSgYMGGDBhgAC6qSYKDyFIwWAVOroWON0YEJGDqYAJuruizgiCMFA0ECJgWhX4GNr4ICistWx1TAABQAIBXwp06i/l/uk6UafN13QdRTy+F80anb50EYjbVKKNrmOnxSe4qAc4dFB8Vc7xWeOH+mmicmgc9NA9CgQJO7v+l03o//+k5yaNJLuf03oP+g6aSN/6FznvQdGmJ0Dk0aNyaaNNyBAh6STxO9EkCDg+mInd7kLk/+i//cj/QJ1O6dNMcMAGVYCBa5zJJysUFXSE1FcCgxEKMUeA0wRrTMkQIEETogCCKAcaMB6BWKEa0KMm1ESwLlCa3JZgQgIqIloFKP/+5DE6oPYmYNGDOEzCy6yaIG8pbh0DbFpkml3tloG5txbmWFJyxpOkxjIB0YkddxEd0i6iTEboqOgfKgWYVQ3WRlJfGUxIEtALa9fCshkHF8rlsxFaGYiuuWDwtXojNViLbbdOj2szKHI+TDAUYYo5jjWQwQRQoCCVYSrMMJYjWyUipABgtRzCVy0VIV8xLpkpSsWLGkxmyylN2F5gkK71SoyqbeMX6pK"+
    "rrUWXg6EQuYI5cwqC2yXI6wVkmwg/iAdTUMABAIKCX4GBIFgZMXgAlwNBAsCWA7URQKgVS+DO02UCy0qIabHogvkiC+ZYS+CIKIT5ogviHQZgyHcOByAVgFg6DAdhyHA7AvjgiR3F44IqIniIEULhcIkvj4sWlSuPpTKF+Pipcvy4+lCpYrK/ly/lpcr5bl5QvlimVLfLykoPi5QKYuPY/lCxUeBTSxbKfHyDThkRAJNGRBA1YywHGETDEjREMMMDJC6DQMIkgcyRgd8Qhms2JGm0EMmGkEMPLUPOABMP2FRUiTEDGAyARayN0bgZipKESkFowUSu9b/+5LE6AFb7ZlEDWGTCo0xKVWcKeBLcnJp4Bbiv1+oy+76S2jbI5DcG1lVMz2llLKYwRkKQr5xGgIgGDh5GmQkzzlzgZl4F92ZSjMxWfKxMXfFEKNiuc406FI0vYIMjcLXoYIJsfewcVbYeouoD8jULSbfrFynAnhBiLUCRXgmR4YTb1EKDZmZntVG7j3qNJbbw2Ixc4KBQCKLIhDcuQIAw8dAwkwoUaGGXIGYChBcxRA1pAKiggqbJ2EFgIyE2qbIjeEowMuFShOY3hRJdOchFNEsxEAMoQlpMC/GwNguhthxByhLQWJdS9m0L0OYFm6DnVh+FEjEQPSM8xEYHIjTHRZ8P1Ud8shkJtNr6k8qmn7P2p4r5ZX807/z9h7yWea9M4+/jDZvuba3LmaXvX8879/J1JM887R2mfyeaRXq3tTU1uj7dNava+7VqvanbUr2p266sV6tVnRszG1To9km7G/dTzvGSd+8kZns0snmneVFsbAcKDHisyfa7VRlzwAcLnL9FzEx0ArCBKgk8lGFxjRwH44h2WhcIAjgyNBtDqq1//uSxO0DmU2FRA1lLct5MqjFrL4QBhAOtUHCuUpmlcuyLlk1M28R1b5/4kva7FYuocqlFX8abEWk3pIvd/4s0qIPPE4qR1TdY0UNjZXNll81NN9RNS6JnhvqZpranqeaq6mtmy5ur6yyq6s10WtieuYMGXf1bo6ZbmVVXRU2qhhYG1udUsc2i9zvsta2rkdrF9cfjA118KBxCScIOHoDRYsuhZ4hLDIdJRVUZIGDGAZkOhRUSWEAxdVyjBhMZcQYlYypEBo0ERHvorAMDjJjljALMqNRt9AqUrA1RGZgyqyz2AsCfVgDVoMVM5Map4FbJAF+7B8HUsBUiID+7oQbBpEiQu7/z58Vnz/5w5zwrPn+gemic5/6FJNJP9H+79C79A9A/u/TQJkqBMj6E4g5ASPI0k+jTRucl0TucRJISJJJGjeQELyV6fQEH/e9Gmmm553/9NP/93eqIAABloALIGhAL0u+u83ykxxM0ZRN8smiU3OfgLFgI00VBicTWMuswqic80AwFWY1QyNATKQugbjglUaAZIw2VFllIwWiYp4Glv/7ksTfA5X1hUoMZXFLEjNpBayluJUKZKGkoTT5AMj0sQVorArQ71SYz580qdfJ6bBYiwIYqlUR0ryRoevV55P3vecNwwC23DAQCvgYz8vkSl///kyuWrq/IhK1lESiBS/33c8e9l2ETf1n/wWAhlXe5k5D2BY7OHxqoC4DECrzHEhhMeQ1OAnLBmoc+AYSQMgMJIgoFGCEGWdAwQaWmSnkJh4gACQyEWU5AqoRZP5DhgCFEeSEgkgCRAyQmJFZuLcFGm5IqCS/Xe2VOYSsQlWc2RORs67m4oqNmXa2RZUbjDZfbP8adSjoKKM0EbjAc6JEicmCqaNNJJNDz73I+eQo+keQ9JPvTQX4/zK7zmfK2+iR/9N6X/ehTf0D0+9NG9Emhc7pJdNE7oECafI0XeSJpOQpI3JAoKCRAiSTQo3o393/7nIUL3f/93fVCAAAJDEMaCBg4wwoxBSAhpENBkEpaAaKKMrvNEUU8cVgJwOaeFE/hJwaExHAcwthKlE1aSYyDQjgpg3jkt4u9Dq0ovuFhrsMY1U0TExEK2/iEVf5"+
    "p7T/+5LE6wPX4YdIrLzYkwCzqMGsJbjpIleieYwoDDXxzoepENXlUq3y+h7zzSF8G40Iepnr9Uzd+9X51RMp5JVU9lmkaGtw7tzam+/anX22q3EXMeLV6/kfvVJO9U695JXj97O+etLR+8Uis3ptwrldZxVrXu+Wv67auNV1lubmw8CAKSc7GiV+eT98pj7nmVc70v75SquVUyvJ3j5488s3mMmtVciBUBYGreIRggYu0qdGQzTAMcVhQYZgYwMY4RhwJMAa85p2rlgx+mCqNl1giIQAmMazJm6zkVUlUBw2D+TQvgox+D+a3Y+k2rC16Euh9H87RqNTCOl72dMvUQjTQuQdz0QdSRfvQnHJI+9yXc5D0P6FJ95Lf/6/lv/tJ/Rf/ov0u7p9F+/p/p/u6F3cl/0xShd03Jv/T7/z6aFCkmkjen0SaSHpPQdN7ukqBE4heM7KAaNAJlJiMwYCLJEIqYOREQCLAAspoElUhGRGJDhjBSRKBiQkCpoMDTIy8WdU4DHRxfB2AZjL5M7QsBBQWAgov8MCp8LGFngg0afBf6ti//uSxPGBnDmfRs1h7YKxsamBl6bQiCnTrOs67rJHEJVEU1Ux1YLA1cVjs3Wp0rlebxOVcffTSFK4mbWaDV0La+ZD9VL8rxUS97Idj56pZpJlP30/fv/P/Kr33f9qev55pOdilaJ3nknX+9VDTM86klnmePGhp7/+d6q/O+laXqHvZHkipmf9UWV2C8La8uHSfXdMuufFauTdTVlYriHLllmlCgCAAANzCDQCaEjYGgFTcDgIInAVcj8mwlUTATZLAFrnMoiIqma0jYmTp3l301g4CI4KBIWuIMMFV2ocxGBlJaIdhB1UjojAPg3Yzkkz0RhxmODIoaAQ8ukmw2dSiY84eg+Gjs/7Roeg5/pEL+jQoHdD3C7uJ0+jeiRIO9J/7kV+Zqisbu725S89lkTBycVl7zWdQGMnurnnx2U88cilAUrxZicYI2gETaXgRtzZymFpsqXkG/TLCAAAAgQPSxL4SQDLEVjFpgCLQRmECiIUDsoNTJpeZFkDXhYCGETGQCG8YqMmmTlYQWmg4QoyYUIWCKAcWEmEHqMKJlYUVCqMC//7ksTwgBwRhUIt4fLK3bJqcYemyR5RJnaiSiSazO3xZ0zl8HyfB800VGIPfNyhVBOA3RhA3iIRZHIxGIgziMxGBmx1xmEaEaGYvEuXzxclZeLx/OHC7lY9iuPYtHtOzvnz52cL5EI+Rv/InjCjC8q+VlhUPQtywrlhUVZXx7j2UsiUAVBICCiCurkuosoovkiJf6/+tSwVOTcGEgoUtSQEL6QSgk1N8s8JMptGGOglUzRsNQMSjBgwkaXMEoguEARSAgrhQSAoomKW6kQttAArEu5GxHJu62yQhlKq8pvOU3dLmVwdBrC37ctlEBowbQIkQpRgqHBQkjQdJH0SMiQIEkkyRJITJh7uQIUSN4gQPQJSva/hlXDOU+yTmgUTQpJOTScjeZmcM80WuFyKjVig8pFjHVB5cNZupUgQqTmK+zNtQiBgFg8BNn8O1zNWLD3o+8Ux8j7SMRM0mEkmrEDJAk7at5lMGlOEskPQQQaFoFFK5gILIwBihZ7pxp3QjSkAQDMwoYErIiFBFoggqckMEhILNAyMItAYq2yE8gIJNGL/+5LE6wEZWZtFLTTbQvMw6QWUm2HFpMoVoVtsnTGS6paUuoXWXdGIw6bOFG1OWcl1ElUlVnKUxhX9Wm8r2sexHtZwq04Gt1/2tXNRxOlf3StV3/auf3VrU1qyX/z+SXzInyTop9P5H8z/yP++8ve9Sql7L1LJJK9lmmMJToZ5nirnaZZGl8+U/m8j1/PM0d/M9VTQhj7yT9+9kaH8k6l77+TyeaScCBJo6FYwOXCwwka2RPl9kWoDQ6DSiOMaZUgyWuSqL6DSiJpfZyCQMw1UWkq0xUxGFEwhHBqRMSBkoEzNAUYVw5GlVljkftCrX5FKWBSz"+
    "ytKmmXn/UyoVb948fzvpZ5ZX72X/yHO4xFZCnT0w7Hx/D+PHj8dh0bHcaH+u1EZrEQ0/Qm9Nt1hZ2qdnZQtkQpAxSPxnUbWaLHdOkwsc0y1NZgYQhCBgVJgZgcEUac8BBZinYVghFozIoSEiNOYROBQhujJu4BhBRspxrHQHAmyMGECBBUDFQkAQlAttgrAgIhSIolhZdsCkCLCSiJDZUmVmrLQnFgQRRZIUW2tE//uSxO2Bm9mbQgzp74JZLanhl5ahu981lRmMrMREfF0XTfMnZ8umtXtYr/dNTpWdrdu1a6N4+2r9Wq84mtWO/2pXq3tSEeWWSSSaZHPXz6XplHzyed93qPml8yoaZX8qGNCqUj14hqoVUz1TKqeRpLAqHz5enlX5C+zoaqppJ5Xilmnev+q55F98p3k8knl6nVU6/LK/mn80jwC4hw5jDgaEIOMMcIZLrqqGiMdQUGqkCGhA0BtjhNS/MNs0RgqMHrAQyBaA1FcIyo0s1GkaEQBVOwUuoQHfegU5YM/T6sFYEqT0amZIyvq+iyWrNDcpdL/Pm8LgvA8UmiD+/Sh1B0SLgqHEkLn94pDxcNSOlTmFZS0ZdvSQIUKH368qy45P3dS2G1uRyfsvcDc/d3nKaiehTQAUhdyE89z039CiJjyJNznIULkkSMFnonCpNz+SORHSchSejRIeh7+mOdqBWogamuASkiHosAJBLGSBc4GARZMCDhoxgKumZJGNDGHRlYA16JBIdgEEzmwW0F+lyQs1I8jAvhMcEMVvTgC4SACYy//7ksT5g91pl0ANYfTDBrKpAZwmKO04iAC+FPptptM7RLo42rlT1C61DQxr2dupGHRdKjdP6IVc7xQeOAUKRQe5znzx8Vig50+9Lpd6b3o3pO7/39yT/03pB5JN6afQ9yP9JMSOSel0PQCRG9Po0T0aAQcWT4eEiFJGJ+mmm7oEInDz3iRD03Jd3TSeiTS/S6bnd/T6Xek1Rgd4AERGOoAMgoQhlKnSsgBDACA0KaDCAQmEMIY9ECbBspqImW+AazRYC44CWL7jI4XjJqwaMYSjliQ4CrC4ZfqA6clLSpaUmI06SL3VY6F8dYjBDjFDVvUPJ+px1m00yKV4ZD5kdvGt8+P00jgNNldv3k757Kp1S/72R8p5X/f+VGeZrkneTTS909YZ3zCzv3kEa+GBcvP4F8GfnTaUJWpmfkxmVKit7IkxhqGXjRXqkOEs9s1L2GIlqClieym1aod7qimjmfrfrbP5OKPRIAAABH/qK5b9YEWG12JhQbhpkBRpsGgJVIquWGBWIQZGQ2jChiAQeeNHjQQhGfd9EVw5kCoKnIQAhpj/+5LE6YOY7ZlEDWExQ0Iy6QWXsyASq7AkwVnF1kC4NVK/dAKAIDoAhWcAgUgUBAAgBACA5AmiQPBoFkSJN/ekjc7oU+m970kL/03P/SRJd3/Ox8o/P/X++86aaf6aFP////pJJP/el0P6SL9J/TcRP/TRPTRfpEJx6fRkSQpREJCSpdyfTR//pIkfSSSRPc48TVTERGTDBgwMACINKiT0BKqIkRmiFmCBImAwOatGFwwCDqfGvhoQa8MtBaLKDmHElSZZVjCnLQZJA1okwiKJfpKu6jopBeMluFYUVvJQ3X/aWJDRGJP+vB/4gu1eNLTtPi9Pcidz71NfuxBwqaJSS9epyRAYHANgd7IZ7cMwHgcdjXoFgeaaAHrP/IR1qLWBAoUF7ugDHmvjSKmgMB9+wHo/58Ahgv24fjgOsDitx4iMib714h8fbF2LbOXpFAAIhGXsVsiTKOZYRHCRYIgeDozAAMwYFTJikAxgmlpQLEcSwpgKLgUg/CQKgCJZwiIV3fIsJA0i0hr+ECcowAVgU59NlEIDSLTM6Z0iCzt80C02//uSxOQBlsGbTMxlMML4MOjBrJn4C0qIoqh8UQEQxYjgJ0PcdnanbUr2s+OaPTCZTXTQx+hyHIYvtStV7W1NU7+d+j33knln"+
    "Visd/n07a3XdNTp2fXddXNav//6/15p////6GtHX/++kn/8z9NI15M8fvZn3nTc80zyfoqZ9Mj3xoGiS4lhKnr9No9Fo1GSvEXM9k759K+f+WST+cCDH3BLIMjRK1A4kjBSIZBtxKzQIEiQdDs2UZREhQElgVSBA0yhcwwMifGESkxAxBYICBAtlrdUGDJki3RaFi61Ja3MPYzC7TCSosvIaslSEpsXxsF1RE4akuiJLuUEj9+zK56zPFYjz9mRr12+Zj+V0jXI+LXMiPVs4uPb2xEktf6yuWQWSLIfl/kX+Ox/tNF933ivtnW6m+PRLUpkxHDo4x5NmVbZSj58OuEhpiLkiWOhN1paj2LQVK10428uun2VhBAcWcWAREhCoMwxoZQTYcgDCEIZ4VBAxrIHjCBhTRCGjQmIOENuAIjCq4dAkoNaiE0aiWfBzAmaJNpeOWYIyy32S/f/7ksTwgRtxn0bM4fEC7TDoxaea2YEmEDmC+NI0gfA/EIanbI9ZkY8Mc20yjUaizTNNHv5O/eSdMGB0XP5f37/v1XP55ZpJHkn/kmfzTSTPPM+eyzTzKd6vTSyd4ppH8z572ueV+9kZGWVXSMLyV68/eSSTs/meySvGV6/kn72TzPWDsLUyPX79nmnfyPZfI1PO+YJpnjz/yPCgAnCmGZDVZ00KZEipFGWdBQYscQGBdIMmowzEUNDA1+K5dcuWGimYCzgMDDDjMHMYcUMBC4W1BKxE0QDr8SOVuFQV8pJAoJW1fiSaul/USJLoJjq2F0qONRvq12bo7DiJ0bpxhonwrGmRpfTL0hkvVS+feZB3IESfESF3/T/d0ujQnEbk+km7ovyElTQp/uehQv7knokSf6NL/pCZN700kuIHoUKaT0Isl0k0P/70nidCgQiJ/RohZ6SJAmJkTk+miEwmel+k96aFJTHXAcDBRkzJMaKBwAMAAgAlaMi7qqDOywADE5CBdYUGlYAORiASgGMiRR+QCoBVGVIIBwaBZIj4pNQxQ9T/+5LE64GZ2ZdGDWXpwyszaSGXp0hlU4iqGBDUOaRNxFuWpICQIdyxdpLC0n0bjWfLvtRwKxWHG1IUwK1rfSvmp86/nnTL2mqvdHHa9uz424ZmZjtL38jMIcgsmUWS5ZFq/it3WbL9uHm8wNvYRju2UL/cUN7Ae3crQk96vk3pkffW61mt7THpzZHkFlQCIKFFhWSCGDNRkgHBwqabUz5ARTjFCjIMjjQI2YrJsFHM8cxRlFkHZHsZRRDkBvCEUsCgVEIjAqJYEA0IjQCCFGy04GwAqCcgjEjCFKy20bknM2ZsqyC7baG2rz7anTWI+rzjazfN842rk4VivanTWfLs4Xf7rnyb7p3+6dqx1z8amtXtbW1dXOnXevppPNJ5pZZXjyTyzS805vL52nvpJ1S+eNM6o755JO8neSmy+eTv/O0KWWVpkknk75VyySTSPX8z9STvJnk680TPv5H/meyz+SbyqgQABChtXZcsukRDizxdKUlqlNhg+ay0gnBgZrIloXIBR5rkBiIIzBhBrImYIiqGMhgqCVPMRmgNiMApEEBp//uSxOUD1cGDSg081sN0s2hBrL3oiyl90I1ursU5RsZdQX2zspfiibrLZRG5fAy0UYAQFQJIuKEwWRnkaFAl0iFCk570SSFAIQSRvc7piySMEQ+gfe+DXr34x/xbPlzQ9Pv6FB0VRrwK/Lj//Hy2pGhSdj9q6r/ylDcKH7MK+aNGdJERESmXe2kWKe4Rm1NhBKgZEAAJZheBBYgOIni9QVHNANyEyzDGLpNDLlIWIZDQaYyn0uSwKgaNGDRhEAFgVb30LVgAFNdnKiLN3nfvBnz9r/cqEUUGOi5MYftrj0Zv1GoRjOFh8uUlfPHJGbBru/d0T3o0SXSTSOI0X/6feml0i1cp3+PsZD69/vyBfIKIF9ZPkCAAKIECYFyQGFkCHcUMZxWRbTQa3ECQBlDMhqHqX+QKJEuBg6iBIoP1"+
    "LIqUX+Wv/qo1/Ywgsy6AyBcONCE2ZhkYokZs2qc1lU4MYxTo6hg2YRFYDFDdHgI7M+FM/OK/hWmAiwws9Ro4zoCEEJgESmRIFhKRZm3AzwzIVJkDJPMQOIRkAywPwgUFVrJIrv/7ksTlgBdZh0rNZSvCzzKppZSbUNuIhCMbaGtbc25AWJANZ6lxdRRt1aB0lOXVRUdUw3iPMVNpsZIQAPYeSPRxpzNfVhOz7Jy1Oz6VpvHGmnTprVxMz/az/P1WNT6eWd9L0X55p3z19/3iInmRz6Z8qZ3695B6pZX79DV5UzPXr+cxFWqV42VJKpkNPt6qjzMl6hn/aXpll8er4rzyR6eJ9SSzvpS+Tvl6V898k6p/8z3y9/NMgTKMoIxjEEg0aX7AAcCAoIiYb5BKVgJGGmC+AL0SNTjFQAydMRMZfaCZfwYEGAJxugzpBPGUxXxCw6CYN8jxYxYh4DxdK4nROjgHcrx4tTo4CPazgdH0bita2prN121Hx+77tqTDUrOrXXAELDDBFgRUZTtNYaMD+NHx2HB4wfGRo0Pjg74weHcPw+PGf+HI2OHRvD8PcOjhmNh4aQzqzGCQXBflxpQhzdUzmcLFRkoNKy55dFvwENBwcwwJyVEGFJvquMw4MgDUZLnqboBxkoATBsShfsLEaQaRIoIooNMuEQMvsXPT0pVNyyT/+5LE9IOfnaE+DWH2gqUtaUWXltmh7fpON7cbyKsJSDaXFlN0rompGINKaTTe/sRpm8uU9K4yMRgmJXuchBBJz0f6ASJpCZD0STu9JySBGIHOQJOT/R9yP9//SFaaJNEcRnECPzr7VH6MQOHYbd8C+zxW/Ip7HgQ7AwrHugK4sXbh3gB1GvDMBa02AAxnKDnsOeYVBZ2BoFlBUM0AxEUI0zZmIUyC00yhIouwZBaZiMbtMZkwaa0VzzPH0Ck2QMUEpQFSNoFT4EcGEggYoRMlG0K060JgGFkRRdqdDbUC7VmpyEIJJsutGkJxWDRVTmAbz4agmgaKtVjs41ccatd8+/1f1YcJ9HEfBu9rPh32tr/amtqP101tTWrGtXtbrn7/P/3/fSf+bvZp5O8k8j5/PL5n0zybyf/vn37yRVKUnypeSvnr18qpPNPN3j2V8vIc/mkmUj5UPFNIpVTNO+eySvp3i+9m88380yogAIATIEFUIjDB09C1hiTAcSBA0xocskWQTjBQ8WAA0JoCYAhUJqqrEYPDagrUwqG0lYVVjCBy//uSxOeD14F9SA0k3MNssyiBnT2wDWowqRWVWUbU5RURVVhgyDIMVUchyYOg1yoN9TiDYOgz4xG6D6N0Hy+hjFDQhoYGYWAIBBXhY8BwwzPDXg4OVlRBg8eOxw0b4fj8PjAExsaNHhwftXZkyIn43+Ow//h0OkuZpkCgsTOa66lGxJDBskEIOj+YuBAkWQRGPAw6LGLgZgYOOpxkQ8FCYxJONEfDmpM3NHDLfmelHOHH+RGGJBQ0HBQqzLJCAUYcUneICT/rqBIMEmw64FARZ4wR4smCliKjIGfl5lvrBv4zst2t5MImCP81RwHFauz5nEQZAgHSAVJEQJiWuKxSLa0Q4o4hLXD4U4gXO0Z+dIl6GdSfHa6JYU5gy3L3IccfyEnPQVJbpsaoaK2mNSkoSJkiAUdwulMcDFGbEomGKjEIvV8kCR1SYkpqJDuSkqpQZXMrmA68a+qtQzHfjLyQU0NVRCSmBgiUJykJCQwnfSnzjQBBYR3cceIYjofqAlkkwwgqCNDe+PNL1K/Q5GYYe1wwU4xeBXg7gpNMCTEgwhwJcP/7ksTiAZSFa0itYK3Dv7KoAb0xuXfQ0G6WQjpOSTlDKI4d75fleyzoeqVS+MskqpaJlTLMdxOpHyGk6Vc71NCDSSJ6J/Sci/f0KF6NNz+5E//9Gl+1W///39yt99C5JCn0Tv3pPR96aH//oUTno0CFE//v6abu5ybkX6JAfApLuJXvQkJG7udyBG9zv+l/3pgC"+
    "eSAacUXbIugObKmIhJWSfky4YKhQgoEJW5BCNJqNmFMCIUBx4FCp1mmFJsEJgrSF212gcUabVCc3NuTcE6ElG5JsmSKc6TYGUIip0rLWQuxs7caNs7cV2xqjoXSoo26LoULprOZzRu6NNyaTuh/RpORI0nn0Lk3If+gRd7kaJ8pzu/HKFHndx0EwR7hZF0TnonORpo0JOiS/QJvSI3IE3Jo3k6J6ab00k+5ATpnDyBI+k4+SE5KTH0fe96SE70KTidz0CSJyab/+lTRiNgcsmFzAVgRGAtAxxzBNDDQW6WADGNIIjoGBWZ6uq6DOk4hZgFGlhcWPMxMXHIgGwJcsUsp5OIznZ0CsJvK6VuTcFAj/+5LE3oMVdZFOTD00wywzqMWsJmAprqs7U7IgugRAdVfCt/l02cKfdZ8o067rvjRs4jNG6FE64oFZ0VCgVgcBBwBDvPnUCMmiHS16UmfjWGzkkn8FUXSf+n3uQ/9yYuLO/Qof3f9CJXJouiSTekj7nI+n3pIBMhQdPp9GIUkSJH3oHhePLCoyHz+7HDkIy93UDxsRKHVEenBehQCleGDAww6ICYg4IVhTCxg8eHSTULGqDUUAyZkrAcUsCHtKaggdWYqpyimKIHEmIqIFDEEOUQrFLAggVNQUsKmIKIFWcIgIjPk+DO0C3xNJNGgaApQpKaTYno2zQNJMplM80TTTJoJk0e0r/NpeUTU1Gx2pr/6sVzV375/K98j59J+66ua///3X/7vumtrn7995n3eyyP/+873+bzy/yPvL/337795P55H/k8sr2WutNDcrW2ts0ar4bW01FA76v54qOFFLuhZGNUGBKTTEAAdAOn2YIiDiBhhCcBgwaiowMCwYwYkwwcEiUcV/ABAFCwRTciBnJBBEFBIyqou4tGWAaXaEC0Gz//uSxOmD2R2FRgzhMwsSLuiBrL1xr+WQ5Lkyx+25L9ly+oNjbfrRjBQiBmYmR0ZA+Pa0dD0fRzB1HMCw8Hw7OpXxLoEn24mTW6e5n8odZV7KdDnJ9DQklVTubWXmYP/CpY3yl1lIbtKqtn8LTbjaCHQu1STNMQcdBBj08uJVaXtRKAuA5v982iz0y4Ledw/f2wp70GhqB08IcjJZAeYcaZAsRGSU5dQECPVs1ljMxOvUIhIBzbGIrgKGFGj1XPXRyBrUODMBEComYOWABmAxzQIgBAFGlSGYsrSZj9GxwR5pJsmwvULF0NEDuAQGghQ+QoY2k0D+NmeVMJpEJtMmCmpEw/JQijHGKYT59M/e9Nqt88klk875/5Hkj5VKeZSzvpvK+fdVv+qZVUqZpn007zqtMM/manfmk8rU775/LK7k7yZMSvZZHvles0r2VXSSvXkp+tSuYJ5WtrmTL5WMD9jY2N5I+k8zrz99PJLJJL5vNSAAIAxlzALALooNoJDHHTyS0RMXcicAR75ZEHGOQGfDQjdEqhr6AkUjCULJKeUSWv/7ksTpA9h9lUYNMNsDdzOogay8+JA7FkrmVUqfDFlpMLXei2pshZFmnv/FnxDFW0rw9I51WYb9WjwPh2cbtWu2tr59NH8ks7S8mleyv+PBggXjx4OB42MDxvjDDR4IePGAIIENXWlTrJxuDH+MNjAIAADYwMGCBwIYBgcAGA8BGAhow44EONG8GDEAARh22X3GBJWGFgssBypVMLmi1xMGGlSC4NBkQwRsZUDg4IEm+aWgLYZBBgxjCwwVsBQRUgISMsuWNmXyvhdzlMrVVLIwc5MAwK/cZU3bZhDaNunM3BFtvow3BmDLIxfgGB7tNLDw8gXoj5Ych2jPIY1nQsOQMH1oqXgWPy+3dSh/dHfvqpQusb4zV/X1DlLnDPm+9MF2NqtiJb2NLoojC95+UKUZojQuQ6UopJ5gYmUqrqEIZoZhklKpfQTCUKltQ0aJWbqql8lq5I65GgIz0R5MFBGCCDhmXF92XAgFJINFSRBpJgEGSAOsIBz3RB0ZskD5hwzGigZCBgoj"+
    "4QNnNEFAOj0owYAKiTIA4EwAVDWTqMKnVOH/+5LE3oEUsZdMzLxYgzyxaRmsMfHANWUgpEeTasyFYsnQDA4Jp8kf5/JO/knabJpK0xpMmkr/P5JpN//JvjVB7cqOjDIAhnAANgBDIBhgUFhQBQsMhnhYA/gHCwwAwsKwwNAHwwNhuPGjvS70nokYc/cmhQoemiQpf/oEkKFF+iQJI+/9JF03dEmk9D3fvd0KJGGvBzsOKgJtSGQDJ3EARAeRIQg+W8IvKjaqIRGYyKxmujSBxmNiAkjYHjRqGAlpggIgMqvQszS/VIwFgLB2aDDGAI0s1ctJn0vIMfR+2YfB7lUQ+CPmKInDJYsVOgj0D0kDg+mH+k9MTnXPQpClE9MiSe9E5CiT773zqcobOe77+uQ9EjR9GmgT7npdJzk0TiBJ3qj2bDPZ6B2exvSn+7cuXBhCdQkPR9Ck8UHHPIO9Em9GdROf3oP+lRMAAAGaxLZ0ECDIniI6biHdBQxCNEBGMMkYhEbEbT2kiiI9oeg6sMHNfs0RQycLCkwoJRBRJdEECDJAUCCyCHhb1s7fDIJaYpih4G2Mcd5tH4XlmFIN//uSxOqDmHWXRgyVPoLsMykJrCV4MSQ/TGVisHodyItmZUQhaZFzfHg/VaqU6nL+Tsvyp/UjxXu1a6V8jyV/LPNO/TT2SaSVFd5NN5pmXvmJ4rWRFsJ/TSSSv2holmVc58KeV5OqXh4Tve/6mnMud4hqHvVO/UsryR+hk79UHmfU69IpX86oMZMvTDR4cBopt9IaD005ETL0ymZ5kcbSPmeSz+dFyTBACafoVBLpmGwCBhQAwUiEZAMgEVsBI4MBQCI9KnDo1DhpZTkygDBKGgTVKUbgwyu4NRVRVLAIQorCrCFAUVIMTAngOZNJg0jSNMT40htjYTKZNFNGgm/+mTRTXTJpGkaSZACFBgAwCALDArjA6Ph4ZDo8f+Nxw7HfGjh+Mh0bDnjMdjfHxg3x4/HD/HD/jRkePj407omoY4aFHFAwEcQGqWvfqgYAACkrpGHDChoOrIymNBBQGgYFBxYFmLNpeBwQVJpnIGmM0QLlAr4CMTFN2whjjOAkk4YKqW/RUZ8HHWygCCDJtLcUapkDXALzxV5GTM5UvpIpFWdvM//7kMTxgRz1mUksZe7Cjy3pVZeW0YcSisTf5478kvPLJXifOncCj0SNE5EkHETuhECBC5P9/S6NCmgRf9A9Ajekg6TknI3/uTQZW7E7tGY++VPyFZyRnYCusOyrnTpTRaPNGNMT0oPYbzio6Ys8ccfQokRAmkgQ9NF00kL0R1yLo+l/0SXcQAErATCWhYgLBlaq7h4AwUwaEX7lQY2jgZhBoqiJAMMN80HVghY3lz3lLpmuKkSJFpbjQ6QoQmclBISX2MIKA03YDfZd6dSz18N+2yQqJY0UiiXmGmiAI8u6vTZQK1qZjQfs3kMNCnr7v37Uwuj/ezyyP1N15DVXKpFWfB3qmZ/5HqJ/RJoXuQdPvS6XR9MmI3oknInnDrvd5ktovh652cyNUbmf0ZCsy08hzpznrMZZyVo+H3gkiDzwTcH0KfSBBGH0IkD6BJz0Lu536SNDDswGqGMIGHGqrAQi4YADs3EKs2l8aRAYaEIIwNNA5ENTTBgw6aYY2QgzBpkZAMjGRpgCB3DYw7BnAl+IAjYAqY22DhqqIyF1KFyWCP/7ksTxgRj9nUkNYS3DPDOpWZenGKmclJlgbMH4jcGqNtUfaMXfgRyoPpfgamuXrz3Ts3PTtFp1pFlnhjtJCkhTekje5E9N6ByFznv/qv4S8rjvvYIknd4nRdAl/0ndJAjI3pclQvck53Tcmg6TnI39Ekk5GiRpcnQJk4rR9EhTTQkhKhQv7kv0v0kn9zu55sMogDgVUBhynJYGlZzHcxCEJgrAxifYC2MVwO5U5WdGoOIioFIrICajdSLJdYI2QMVIXbHwmRSQFUXoSwfwvgAaDmG2KWmi1F8Ng/1a"+
    "mh9ilmmP0/wvzTNOdHPSWz+RHItHo9N+foh4jJJu87+dXNbUxv33lfs8nfd+/kevH7/+ed/PK+l7yfvJ3ryZ7O+7+WWSTvnkr+VjnYHzDOzMb9hYH/ZnU0ryed6rJpWB/PM887MzTNavesb1/IzMr141T+RqeSPJpZppZ38s3/8sikAAAnUaMMYcOFw4YVZaNBAcjJkJhwwweB08aCmRKGCDA1oFgQYqEZVTUyIInKJ8A55iGDeA5wXMNHB4UqhuRqig0AT/+5LE7IPYzZlGDWEzQzwzaMGsPLjsrbMX3XaGEUZQDpUF7V3KZRRVBTu+lTJG/Xopkp2u6IxJp1LS00leH3xeOmvUt2kpotJXFpaeSXBB0uHkAje96aFyaQshQCVyEhPJ/9NE9C/oUJ5/Qp/vciISA7D8xd7QpuMJld08XmcPGyx2i+bAVmcLDJycIYfsVGMNYGrPmLHjYwZKV7MQOjIbv6E8CYX4YQmBCQQVImRiz7BBACQsLeEAoCmW0M+QIkJhTBpzwGsrJAyE1gsiFESAuqEgjSi0Kkli7BrUXUSbLrEJVOUJpARClspElt0KWyoqrOoKNtaOibjG12JyLsbgxD41QutG3QjP0KyD3OCoVik4dFXOHTneKTiTnI0v0kL39JJJAl0000//+je//o0X6P9NP//p//pd/R9Pp/9Ak/9L9700LnfpdClxAJk3k/REzyICkYpJTybnJoTqaFA9A5Gml//06gKnMMCFRwVFFokfUMHREAtEkrDjAJAYMEBoIYYaZsONQwKNVgGUIHFsFDthVhmAMgArUBYcMsbO+y66//uSxOgBmiF/SK1hMYsNM2jFrCZgsbA4MIgMEZkQGDhoDVTPsgW/CM6sSKiq6MyNCpGarIYBA7kMobympIHchy4DgNEADo0CSbwUTSQ/n/vj/KysZpPhU+dFaCy91DarChz/+9FRTTpuqqJ/NyUy85HTUS57Drif9CgJOgJ00SA4hIz6R9NJE/pcmH5oZwns4LIVhI3KcWYMF5WgAsxgcpo29UBYcIXUak8BE0gLpFSsFEBqSj6kTYEGAx5mwKkM1dgBYGS+IQSwCNHPwYICAxNgsGj4E+E3H6mTSayZAjybpg/iZuyYikH+rT9TCvV4mzsfKakNJ+/knevnvmmkl/l6Nlm75+/evZZ/3k8/e+eeeQdjutejXfINjsPRgdDo0cPHY+Nx/8YNjwFGjRsZD0YNGDx0Pxo0YNAo4bDodh0OjA/jh8PDRo+MD3xtIAAECntgapxiiA40IjAwigYqOoiOnJ4DgZchFUcDALQBPMYIArId38FjFsoIUyDGDZwIAyRNbijYjpOQyQdQeA1wxBZRkBJhwocNh+UhQmUZSkaScP/7ksTkA9jhh0gNYTFKrrKpgZeWqHaUb8vr9SIeZL4kb188VS+qZ/1R36qklVPmfPGqdXn8yP5nT2WX946f8paytf/7tj8/3vYiX1wP6I/nIDxUNI8QMv9RAmvhBEmTC1EwLlFlA/5ELIEyyyJBYOSBCawYmEESiXWsjwRSi1KUUv/qXZANzGwAVFSvNMYMgnR6MyrEg4JGGAJCwEzBwwYRAwYABupUR3XCtBmshdM6aDWoLlhgAbQCmjcSMGNI8iDDAxYI0BnVDDCwUGGpuFYDrK3s4TEja/GcK3q5Q8TFIBEE7OHyPoVx2TgWE4ycBDHbUrVeTc3FY6Jnx8q5XoUm001O++eqeeVUTef9fmUs76WeaWVgnf/vv5WF+1IlXSvms/er3as7WmnbX1Yr2tqa+m3X7x+iTTl/fPEW8RssnfvnkvTSYfSSTvJn5pnxO0oeZSnXlSqlJPJNO9lX30j+R69XlP3n8nn8yj3HRZBiA1QNKKbpUBcMLBJXKdl9FNwCP5dErKGFQyIMGEcZxRlqFMQAOlamMgypmwtlimSJpan/+5LE8QAYdZlIzLzVQ5szaNWsvXiDC/SrErF5qRYpcYRTKbP+/8Tf2St3pm9Ypdf2"+
    "K00SklylkkmcWmpwYMGDAQIcYDj4MYGPHAR4IaAAXHBxgDjcbHjxgYCDAxwYOMDG19De5Cs0NuDc35fxnmb7+6hxtv5FdxVeROAY9FAT4cQQZV0bRqiiYtUYoEYsWYY4RJgSNMAHMadMCHNGcM41BSQzhwEgBamZJQCjBhgIs7MZYFryCUWezkUYRiNgQvdXBcsEHQVQSkJj6YFNBQgsVI1JFfqR0aSMU8CCIKJiL+fInTtXE5OE3ick1OM4SzdzmS+leqs+VLNM+mU75CFYaCsJkyzdMvHkyMfz+WV6+RLP3nmfzP5GtmmdPlY/Z5pZn7yaWbyvJ+8aXyqX1PKpFKvTKmd5NM/kO+WZ4qVKh06paJZ5X6klmnPJTvW522oauEMyo7uaGLDm0q9ranata6KLtra5VCwgDgBYAZUawMDB1AUoQGZyHdB1yGx6McAmFZcgWUgyZdGXarjIs4gDFqgIvAkhYW19E4HPYUj0KtBC//uSxOIDk/1vSgyI3MOvsWhFrD5ZhCVdEHI9rkEBF9rrg+ML5U8OakcRoAmmHEvh6bJ0tVKGNBmiVq7hwN4YVyAgFgRoCzCsgXPTPitMhTe7k/RIUSXf00P7+/onokafTRJPD2yrI7/tVjc93f/cahNPI0g2dMkqHLupyxWBhuvCSzmtth2NEBA9mVMy60sXfoqdrrRABICAZArLDCworMjEwQsDBESpNmCgiKyKwQKp0iXlAFewpOisVim+gBliKI2SjFsCIQoIBygOWRKiS7c2zAViMJsLuXcu1Z4REgWs9uK7AgltUVkV43Res+hbRdoX0SeDnHoVyoXBJyoSoRriNR1EZGYRkdRG4jI9h7lRaLo9y0rlZbyvyssLCydnOXi4ePc6X5+Xpcn5/nzx6dOHZEOT08cPnzvHlPy5zp44PA6ePHThaPYtLSsSuVD3HqPYe5b49ZUPYqLfllUQAAQEZn7lCMEYBg4s4AhBJhlIBJC7IXBASSoQaOaAIiBRTaQXObigFEQ4OPA20gTHXYhqVQ1a1RAp9s6PCVa93Yfdlf/7ksTigRb9g0xMMTiLITIomby1eKCzTUT13tMNdQGwc6fQovBUtwm66HiSveVHpqamumOsK2+LrxOMKeeW++54ICUSIwTegTRoA+7h9RG95B7YqSkZLNwvKUcgWknBHbZ9WlDsdVlxQ3SSK110lnx600CdxjBS/RMSTTqb6OWfyIuWmWMlbC5uzJ+Eza7xgRtxSDKamP5EMMEdAg1LwyZMzAtuSzRGLMUnITAQWCH5EVMgKM+mAp4IQhUyBuhWRK2ZXAbROs0JStgKMCWaExJgrLRWIRTlEbmRKhBSKqnKFUZToHqG2bYuptDaL2L0JYrS9Hy6N44j7N1WcXY4jdPprOLumtqJ0byudtfV7vu1d1Y7/7X3SuV7p12p32r/zf+SX/989klmlezfzPH0/neyPZ/PPN5PLP300iGvVK9fTz98X5VTvl+T+SZ7LO9llXp+vqZ5JJLN30s3leSPpHk//lmfKgAUo7NgVU+gKgVvBQTOgUoKitZNcciJuPE3RNMgBBwJAILPl6wEs86tg0En2q9BKwNFtyFGGAs8VMnogTb/+5LE6IGYZX1KzL04i0AyqMGsvlB0WqY2qdq/cuPo9UE0T6sZUAjqup4mDPCkJJfr9f0SzD5rvIaF5qpveqlckXyJJRZIosspRZFZSl43/v5/4bvvjvxEwpph29XbW0ZtkSBRaiCllByaiYcsmUWTKCVlEVrJEiZYcEIEywL9RaySy1lE1Fk/yPKX//+sqBgjTMK4BDC+oEEMVcrKAypomqnAjYGvGGhAaNrmiYY7Z6rm0M/QUDPucCwmMAawBmAmuidQxgml1jMANapAeYI6qyMiA9FciEIQlpBkBdZJcic+4yFqiM76oCi7KK7Ai6gGohCOAWDFfPESSyeTyI18/R7zymlMjUw8f/m+bxvuj7V/dq832vuu65/JntZoNasTSYNJ935j"+
    "PJpO/ezP3875V+d0yeSbvWueZ5Owzu3bW9ZZZJXj+dEM0j2bv2RnVz107fMz1/IfhOCzN906a1erj5G+cSsPl07N906a+rjfdK5r/V5wK/u3VT7ZgUv0ikDQk9TYCcpTJiwCiL7gEIBHBhgNeuA6hBkSxB8bFmUuUicI//uSxOUBlrmfTEyw2kOqsyjlnD7IkCwGowwhlBooLvZYn03kDKpO+mMlYjo09v2L0ykQ1oIBL3ypmVJsKh4pFNJNL3ykeL0ss08/X3j//8ODI+MGDx+Ph+N4dGjRodDsbjBvjBuMh3HDupaK7IaZXXVyOEylhJ25HqWQpJ5UUJFIESgx0MDYs+Lxy7vh5J4EIhQ6BA5hwxhi5kCDNAomAhdy1nBUItOBEDqwSVLE4UhAqLlEA40czA9AAMyIUTAAMEcIPMYYuqEAxpL5MBgqKiAoaDLqJsOQwdLxMBAczJmFA+pdd+34fUBwWRg0C4AAZSACDYcBnokP6FIDnADRh1HwOSRfoECF3E3d3oXvScHnIE3uR9NNIPpo+IBGJ0v3IxEJE39AjSIEjqZAQEh4+eRkvRpkRIeJkaAgRoUk397kueJ/0jpEiFDucSPETuTInppv6LvIUydH/+l+9SAACCRr6GiEbSpnnGM6ECmsYHXoIC3hhoG2MaA6NA02BEVTnUsQq0BgUVnLaAcCZFAaYCgMMOnMChImhgSBmzYQaMsRDv/7ksTbA9QVc0oMvLiLP7LogayleDYGGDI0uuIAEZYAQB0ViIAsiMP2/MHoqOWHAVYEVmbv1SoauCsE8qjTI1zK+XJF2STyo9FGiiQ4jRTKYfop+acrD3/lR00r3zP5pnz5/NO1xLuHy2/X1a21Faiem71/JNLJJM/laHz5SvpFXNPN3ymlev/MwsL53JPIrWp3L2JNfydkmYT8X1Q8QxeL6qF940dff9/N516dSqlU/y+SfvJzBxgdAMChHRI0ET7LnjQ0EACAMPIh5EtBFNMYxIkwIBHkQkRCRQCiASPQQcQMQIUSMQBUmqZk4cBX0PCGibtLQSJDCSitQwsyQCsaCQFqWbQ0GwhpY0MQzry+hy8vfoahq80zzyzzLykaZO+n4BwDhQVx0d8MuZLaXVZEdmKOGx0eHA9+HIfGRg7H4/xgyPHxkPjMdHj4cGDRxpCQXASEnQ6tut+lMdrZWSkTMAwsfERVYzxKbA4eiYFzBasRp0IQwMlaVnhkWYIEDkCrDKB4FJpwAIjBxhRxMIjIMiNbF1NkqRENPZC5Q4NE2QH/+5LE6QEcsZdGzOnvgpQrKUGnlqGLfwRiU0b6IL1iKny4aY8SU0aVff29EGk3W6KoRN5YowiTSa9S01PE3zv3fv/eRCEQoxP0Heg6FEhRdzk+ke6aSSfRJ8mcn+8nJ03IkBMgIHIJ5D4bCUjFxsrcKMZW7MVUK9yB37yo/AUmfpvZRPnufLHzfjlwK2bs9q7+03msvKJsnobpmj0yAZcqZxYSYGFDAqWkmXVMcIw4DnHAqKAsQ1Bw5oIlaxwTiAwC1GusITWbJLGaAjKHGoqBUBgbMFYVkRtASwRUj9peQem0KQktBSlcaB+ExZnpSmk9mTfe9HTvln4bcVVqAy45rnTx7KmmOaaVXPlc+lZHcsq+SLdm89rye7Y76SKLK6y1FqJ8ksmUTV+XyJMgootSyXUSI8ov/9ZPkOQLX1AImAAsHDBIMTAZX5fBOUsiT6yXIdSvySoBRAAAAExRpogsPBg8BCjNhlSAAWPHEBIGRkAYw4BLpLhH8WATjGrFoGDmqrQX0TfFmonIHPsrsuioClo0doUHwItdy2jM5g6EwY62//uSxOoDmNV7Rg1hM0sCMulJl5sYn0X1lm6sFUc389hQVlYaYGy5w8MgyCyFyDok0CT00KSBNGmm9Cm9Aj6SXcje/vRpIn/9AmjeicgRCB+3D0pDc3+SC7+wShNH5okD3kyFMnefe9JAmi59J5IQHTnQIUDhU9Cmkh5I"+
    "idzqaFNJ3RJOd0+n/0+4EMADMzTFgoKCp8rIlYIKBBMGkq+5omGhgrAaFQUHDoC6qNJ19OQBZg6AzAjQXMGcgrOFszGxCCEHBG6zjgWAwD6GAYqdZqA5RtGpFciMCoKTZ/ikuhdR9gTAnppGmATj8YQwCWEtRxoJlMSItMP0xL3nfDEGGaT2R/5HzyRomXpVVLIp308io8inlVT6Z49l8ssk7180P38/XpvOppe8ZXj56771hkfs6afd9Owq2Rrl8isldvHr+R8wP3z5kVkz/zszBOhLC1IlHSSu5n0j1XzzzTyscnknd91LJ//5pAgAyefiMZctpyJMrQTF3oPQYZQsWAS6CLDpGwJcnw6Kkw4KPA9B/WTAwKhjJxDBq4GUkZJV8RQRQf/7ksTsgRgZm02NYSvDfTOokay9ODck5ZkjEVAUUNLPtTUrGt0PJ21qw3jiOJXn33bt01K5qdtfd91z+d/9W8eFgCGmUpkPZjBBG/HDB+PHDYzDvG48ZGB7Wn0rpVUPKj0Shn8jppBgsp1DCkVjgsNR/n4q/1nIZJ+i5hwRhg5qwylohNEJIDZzJAxUWYMsYYPBiA4xiEyKcy6AiGJKiBCWBhm0IEEHjMDDaEhuezGA409TgtOB3CGCqxCxmQgal4ITo1IFsCo1YX0VhVWWe+ysEaYGqWAoAYPBzk01yDoEb36SBw4gciQo0SMFXAuDaYLJ8GiPio8iPIn9LnXkfe9Am9AjSQCNNweT4fegTRo+l+jSQJJIek5JCeRo3pnDyMkRp86kjIE3AoeSTS/SQ9PoT6ByLioABKmm4UCkiBsmRoiRCm4jIXIEkKaNH3ou53TfIAABobACLmKFDSgFADDohkpTmGVAIaZQiYsxAIAPF9wcENWHM9UN69LUkrk2sI2B0UwFWY5ZzzgLEyogCibFxO4bKpZJAOxQlCGhB0YrYf//+5LE4wGTWW9OrDy1C2yzqJWsJihdjSSsMHGImN3EjUKi+SYoOVJjxI1Kl/mEMWXildSUjdX9k1ymuSWliHyaIP4umIv7SU/ripKAKo4C0groiqvgXLVsBULS05QlixfBHEvOoEJZK2YROH48gkzlCXlE5tXke9ynkJWr1CpZR+GCtIpDm+oRmYhUh2JtUNGqp/ko0JwUJxJmSYhEgnl0lSXUvfebqfMckCclkG28BzC7AQegYggMI19H7CDwgdFUSJCCi0wFYowo+aCJliGWUcxbcRIoCFBES7Emi7K7goInIu0SJbMQlJytquwxRSEWNtzTpjbbNpGIy3FuSy23TnbIsuhjToUcZ+jjVBQ0I2G+XwUGpUsNpWJhuVKSuVGg3Gg2jYtGmXGuVK8bSg1lpQbfKlMtjYv8pKl/5fLKKUUovlKI8v8pf5EsvqLKWQKJBRJRSv1/qWtZZPlqMljLAMLhkbjDgEcW7g5WXMBw4w4cLlRIPSQKYoUp0aJMYcGApxIfDAyqBMGAQ4HFk9jIg12FrSyIOol5hzJgjmgBeBfi//uSxO6BnOmJRK1lkYrDMWkFk5uYZEMfqodRPVSbSoMQegehUND17N2mUxzHVamfmW0qhUPPNK9nVB4Kmd7N1LvIER97/KyPGbGRb6+OM3y9kECyZZZRHlhP1xAbWG19HgcDrwXoj1b+a44fmPE6HnbGcWkEAMtdpqKCMI+DHzMcu2MQu4t7ShBtjAuoFNGDeZg5jJCtKCaNF9jHZNME2WCLoFMmAmmpDEM0gRC7IEazOajGki5IYlFgYXDmjDApMGLwQvFVBl0SSFACS5EDFipEjjQYsQWZykhQpwoIS6KtiCpAEXyv1fKnqBA6iROX7GGZLnZugSVMosTo4la1tTsskLTHVztrQhqdq92rVbM9n88s3ln871533VD7vpe8/mnUx5PX0000q8p3r//zebyvpFM+l8imO1+qXr6WVTrzTNM0Kp+qZO8Xl6Roey+V8qkMeKedUPjuU6+9Q2WeWTyyTKad/MvvPJPN33mVCQCe"+
    "NhBCA6aJDteWQ+oWOHikBypl7sHDDk3QwOFhgAnw6yWASJLxIRNzGS0oeBugwVlmUP/7ksTpAdcFiUgNPNULlLNoVZ09uCQQkkqIEAJ0p1471XEOFPHzgvTo8kodESZUzKdSSv37+R49eXebtNaZ/JPPJ5J5ZZ/JN/j/P+o+d//Ndf/d94+fl5L/jWPmD86iXlmxJM/fv5Jff3zjE3xn/09/8Semt4i0+/753L9a/+vXG7SbE1nJBoGKKSmIZIGPIJa8yjFgwHMgw4GEwXFbKsYqgyZjEYY4i8YdghnDJimOHTWEIxyacXcM0htpvGr2SZkMZpQxhcRGSyNf1aMCGMyWmhomGJBAFSeYdESN7UX1hmczHSIZbLiLJMhzD4kf4ACMxwP2QpOa/WORgMDlAbSOHgSXuSgEITMIiQSEQqEjBAbJgbHatmVVuqOJIEoOIAOGAQmBpddc6KzPVFH0QeeurjzLL/JgostPYuWAAMhCh1SYBoLg1gsagKBnqayspi2/3/6/9g4FtMAINWmXFKAAoACgGjSIwCPBGCXIBIGgVQaJo6gIGswsPX/5Zb/f/ltEgQAIAAlTUCAlBaH0NV0uA3JBmLOq66HAwAFQwMqmEID/+5LE4IAUdYNONZeABZG+5cM7wAAEgFJGUwK8NG11BpnNNc1lv/1/7/8suv9KLtufqcvW/y5nXysSy7b//////ZDJXlf50ovCXBgB+3KeF9Iq7T4078vt/Vapi0xBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQNc2cpKqckAgqwUAhOHCkEQywRAkTTIQsCQamQgiSwIhSKSWBEKiayEiFSKaEUs0iQoUOLImrVWal4xjUo5///njH1Lf5Sl4xj5KoWcWRNWqsilsUMalGP9S9x8Y+Upe5ImtVQs5JVCziyJrxWRNaqhZpZVDHJIpXFaRwKSCf//xNCjowViC5ApoUcDBWIrIFdC///////oLkNxTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSxIaD02FavjxkgAgAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==",
  mid:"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1CYlcrlcrmFlevXr2ta/NXr169evXz6Na3/+LQnz58+jWrWta/+1awXr169ewbHYgoKFBQUFDPhBQUCgoKCg3goKChT/+5LE6wArfi88Gc2AApYbaIOe8AEUd/5BQUFAor/+KCgoKFHfiDBQUFBRv5BQSCgoKC/8UFBgoKCjvyCgoJBRVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV",
  high:"SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYzLjE2LjEwMAAAAAAAAAAAAAAA//uQxAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAACuAAEdtQAEBwoLDhEUFRgbHiAjJigqLTAzNDc6PT5BREZJTE5QU1ZZWl1gY2Rnam1vcnV3eXx/goOGiYqNkJOVmJudn6KlqKmsr7Kztrm8vsHExcjLzs/S1djZ3N/i5Ofq7O7x9Pf4+/4AAAAATGF2YzYzLjI0AAAAAAAAAAAAAAAAJAWNAAAAAAABHbWvYYbhAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//uQxAAAE7U1RlT0AAstMiv3MvAAABJi2CSAOgBwDcPAv4m4uYuBCDoZPvDArAA4C4NxcXFwbg3D8PAaA0BoDQGgNBSo3FxcXPe/0IFBQUS3d3d3cUFBQUMT0d3v/dEREIFBRHvivd0RERESv93d3RDERERDxcXFxcXFxcXFBQUFBQUREd3d3d3MAAAAAA8PDw8MAAAAAA8PDw8MAAAAAA8PDw9/4AAAHh4eHpAAAEe8PHgBJAqxuRttspNzWW3fgkgBKgggSKeIjmQGIpxNJJi675Mr9rbWkiXEBfifhwBDB2iYEsLEsFgDVk5KQwWwv5+xUe3Fw7Ae7xxVbQa9VG8nbnyTmcDMXbkpYaWZbW87If2nH9jYXbbEg5amNeezUsw6+Yqmgxo8Csy6OxhZWGHSPI3xmxVWY8yzsEVyjtV6S3lmj2rN79lpWa8k0S/g0gRdQbx3tJbx7y13JmJDxjG6Z+GzFZ8029paa2axGOeI4t8bNZZ8pJ//5f/+LhQAAFQ0SESUCITCfDIgh5KCB5b8VEpVF6m2fYwQwWFogoOu//uSxBGBl5WnTN2ngAMIs+lptJsx0ACDcP8Us+juKIsyQ4gpoJUYJNRAjRVSFI8OHCOeuMVya460u28v2lmrAxMrJVU9xVjEok6iDAiubTOqG5UKtyxujgyRIF6tMbDbTDykkSafbJmDiFikksauPrOMWrr0rArW8X13j2iVexqVtfMHUs9fJHg/53Drqr7do0a1fiSlL4zS2K/XvnUnx80zv+mP96zXETF2Fm3CsBGCYzFxdAESDxjVGMhRigWs4FKZZRCSCAYGALFB0KStABUGASczzLDuMu1i7oNjSrf9u0sYi4zHXEQgeNnCBS5E5HjmpO4kIjSAC5A6yBYbAOPDywNESCZAXExgbDgpRnRgSA4JBUWVPyL2RW5iz6L8u0uS4oiImzWQInU3JRggkuqjVcshRz7f60XeUp63q9K3KSn1LCFYYJKPOE0EBgiLH4o0BGogzejik/eeDzcquOoyfsVW06SaBLqKpQgjyKIyAMyheApUWmOHpjDxoaQhCQIRlBWu0lKmMaBJRB1RgZ/WjoKiUOpiEqp3WLmJzoPrTf/7ksQYg5jtn0Yt4YnbTLPoRcwx+e4wuK3o9KvT/T/jShqnCILBUcXBe2ApMZxgzI5IVFIeh9FK0sEo2N3EJcS1hqgHpQJROKg+gCjmYiBJyZJiUWLLh1SCV49FdrzU7LBZTk3EhI8/exma3e5m7Tl3cy7VPYaVTA5f++HVl96rk1xdBVvXOtRUaqthmA8rVpHHNdslT8svRjXabfO2lnJmtK/S2sy1Rj7Pa2ExgX1OR0DHSFyBgKAl0Qk5dxhIUrtCwOLvNZFQ6AgM"+
    "DRs1p0wchIdW1bicrkM2EAhGsVFHzKh/A5FMW3aSzdbC+yZaSa5IaorrPFzNykq9pa8l+HvZ21lkTvtDyWq8VVkjhQbZdd/4fcaWv0yV+neZy0yV3K5AOlgPoy4e4TUEvHrZ6YHwjrL6oePWzk+edZWOrjvqvp7uL4jxaifa/VRzXN5NFMdZs1MX7rsWvPZrpxa3wlTlkr7TCzRylLzzZ9Ra7ee6nS3tt3KtyCZ4hxM5aL8KAEwqLzAo3MOgEnCwOF5MWgCGhYWAUPEgARET4QNSKC4ADiD/+5LEEYOY/ZVELjDawvqzaInGG1kDgEQgcGgdExW9irst8kIPAdFZMxuooBRIESxHR/kBCI7Q2hxSIxCGoGdiNxppip2xw/IZ6TXJcHo9CSTigdD6HwPAdBA4Hh8RUMewSI6paPAwbTIAaBFUSG2mmH3OcKvHhWeQ420Dnlq9FDbYoH6MIiXdEmcJUnyLWc2DEfhudQGkh2pA1y+uX2S0c7Rfy5js/Qi5fbX4Z5nXmpakKaSTrI9RFN4DGPRgCCEFRacCIQyLWCKqkwlBgzXsqNORYhYBi5kKxCBVpGEQGjXAysa3bFN0RARdzDy+kfYMxl3lgExEjGDpiL5dJ8YbgmTQav9wIy+uT5PS8r53LJcIcC8wMQqECFIM0YM3dMBsZE0cS+y7yvIz5IYoRqTE5ytH5ZAvxhDQXoUlnKP/+ntfjPosYo2RBYGlnCtHvHw77J1bmqY93aYiNZKsfnRr0bUzNShNFX0W1RuFnkC7MyPuUZHnMtQ7CjQl8MizFAs8/zYSaMEAVDFh0whAS6LVhQOQ/k4QMDBcZOKEIG26IECg//uSxBSDmLWFQA2k3ksgtKhJt6KoADSHU5VoL/DIEvJkwVAkMizqPar4k01+lF1fz8MzqScSiitzMmKS5w4eaQ02mUVdbcPP1AkRoZ5/1XtblsTYO6Tjrbh922u5xJ13WpodLskRMLhpCeJiCK6/IhOxsBLARiXLbPoE5zYnKKk3EVwkTPh7wMGLIJm0s8uTlOmcfa5RVQSiNxfdU0spvVoM8xjLaJ1387LU6DIIyVhX4AxjxyZyZg0dNGyFYAxRBh2wsw0FSWV2oclUQEpecxMHMdEwqEiMBAwXDiAdDxYYuOzxOxuC0E9g4NC6FuXUAQ03TQLkTYvrceqOOdtdgwUNPZ+QWi0+K1XIkrEa2LLInk8qSWlhLjdD3hin4capTyHryGyKg3lcpzfrGZFQxwp/Ju0gIWHJGhhNvQflipw0aoximUgclOOET1aoPlGbLOShmjCjsLSTLEGE9XYlHfE05Ix4Nq7HNJ10Oi5BwOlP5mB2oy50qpImAGBAAAApws8GCJhYUMzoMCBQHKgyiZZ2nMQ3KQySlUDBVQMN+muQa//7ksQUAJd1nUlN4YXKji/pqaSaqU+o80jkNLCUkX/dhnheOE4/g4ZpBDD9eamTBJIATl11Pw4lYjHi85ueFE9OTVNUwWmSMw4/WXLAkPHp426XsuW1BfLqpGYVr/Xlx06PlG0y7ixhmjezSXscRt1eZtrjMG9azU70ds2Yp+9pVww3gTfWlcUY0zMf/tLxuTbXc2BY6sd+NbGfBIY0fafnZm945+UntygLYAUnAcKMIUEYA1ORuwkbbYiJiMNHUomwvGpQBQLWkOT3o2w08EBNC2+z1PE0Cy60gAxJlgNBk+Kgqf1NQPsdEDUJqMkcGlCQ5mecizkZ4Ur4rFCinJWlOgS5sQPRNxI8V7LTcQAKgkkKFEilILtqIlKcqrN5FQl97teu7dy8k3DbX7zCTH5KqdnQZiKmL7XWTVOzucZ2vfeAEXqpuHuV0mA9VQQAAC5bEiBmACHY9oimdACoxWslA5KRbvFUXkvwQBnWbpn4ydYSUu0vVmZspDtQmJQTplwPunpNHi7Jd1c4VzhEuXnnnEBgpYiZqq6jbaFVYzJuIBP/+5LEKoOS4XtKzTBzioYz6QmmIuBjOvcdKqXHGYj9"+
    "qrlIe7Xe2AZlhG64j42pTOK1BVUaHCHlJEN2NzOuh/PmlzP+/xfqnKlzLCCVGQMDQ2u1nDYbQfoWzJHiV7HD7+CUmWUERZQoWEQLCWwqDNAL+g5ELCFJossGexlUXbd7JS9aqlR9XYqR/tmEMXEJk4GDYLn7BhU9Ky1EhHJw0eRoRaRtoa2yxQw83Rupz2niaCkXGGOw3RPwualtWClWIGh0HpaESkqzo2jXUVZks33Fk1JPWxHrDM8XCxVx3FSmpw1JTmObtfu7GR3eDYBr1b3LjOl+75MlXrUEAAIKTgJCGIEFwT5Pw4QDmIoCVQRuqV0h3JX+kamCwVlzH3rlMKkDrTctgFitG0OAhUQTBdAO9jHjhmRmRAJWlbVI03VAFwORSVBwsKUBAUiU6RIxJEVEGSAhoYyiCB5EF0HRMlVOXCdoZMZeOlERSu72ql2e1oeP+/drf5ao7n1apRnd077uTm7MVPU0b8y2VmqzolgxY/7tYrX1UFTwkR/QAQYCAAAC//uSxFSAFF2dTO0k1MJOs+o1ow7pU3E6yoQEAU54x1i+qCKwsHTKHPZDq82uM5e7bZpRKonDFuJSiXSafhidi85XjsSvLISs+tYnJAhckSYMQJai0xh7OQ0o409Es9PkhaZjKWmy2Ko0hRzT4r9qhilyD7BiUR3fNcCCincgeRCmI4R2aJp9JkbpT4eSHEqRy0HO0fakXWQmoMemHJPvz4IRpRwFMTETBiM5QnEhwIQhELI0CwMpFKmLRdKdpNvr8tmLbrHftbDS4kwCZhVAra5E/g/dPSS+A4bib2y24/stmHkno/P1JUzSDsS0q9nT4wKp4cHxLLrRWYPwFvXrfsbdTLXEZmstR95xn310Mt8izGW3dRW/+ZYf/HPnEMXAQIg9KnCT0wueWiNO2zZysP7Pz8zly3zv/dXUWaDaUSH6QiMdMYGVjnDiyVycyXzFUe29aVGGcAgAQoBQcNBSEtYZfVRnb94svUflrHHcbe148BxiDWkukZGgKn6C0jOyAWUYlHRW4uHp+iJsbtSooXJ7H8GYhGNCWypJixerKb1rp//7ksR/g5PJhUYNsHrCbTFpBbYO46XiR1XVP1S2yxjnCsODFjFRycPkvDCj5mhk5P6cqzh9k1OZ9uU/LsJL+foiGSecks+5VRZAQgm9ZzIlAEoGF0U9w2CFCJeVQeIFrWgM4cFFRP5ERS5/4PzcmG3NSTW4m489hJVXMcrrbaey9zrz0sRlTLItSXcaJUkA4RFyoFh0sepAjeaJUaNMQB0KAS40XNCpA4cEorMLlERRQTkwKNkbEHEsyr00rTLKY01NSnPRwYqqymr+Zam3eJv2Dv4yfHfmoxGc7sVVV7aJq9tL0O7TO0RsxRy2HDQiBJVQs76QS6MKOBhQ6IolCNuMFVNxkQrHBLLJUsGjY1tUsTHj6lzotyWW11J1sSQ6VjTFitxTDkSmUidiHmhQDBFaKw1KNJTsDBOEkfNUBLGJa8wcTaYmZ6IJmUwgcJhAFhw6SjJgG1Dw0g2YCGWVS5T7/JIOZj9ttIks15oxA18N8mCmvYY1v0JqjEZwVNYc4r0w4hBprToVOOIANesSI2oFg6slYlv61QHQZR/ASDs8LpT/+5LEqQOUkYlGLSS5QoslqMGmDyBQSlLpMrL1tArMsgtxxkpCyGAheCohATD9UVA0D9WHZcHBGJJsVmwdB1aWCGLojOUp2fskVMIRHe45M6OVWsMOOqi9ds6jfJkZ8j9oulMjiYGpUTaawIO8mVZLGGZqOGwf8h312d8a8/j4oW0IUVXy48+ZT3u6UBIgZKlmKVGpRYIjTWYoEi1qg6z4JGAIw0qiNjgsoioX1E5pdtgXgsZTQwCFRAEJKJ90FUd2xrLVy8zHG0rrB0TatfCgXiiTXHTbYmCeHRGPzsqMuFps0Ab5wYoSp87Widc6bJdCyaHSwtwCU/Yt0MyatKpW0YXHnrsCUeZEyqrL91IzX6JK0HdT"+
    "o9nK77Yt7bf8fqSSWL9Kqv+V9jCSBWpqH2qOCTk7JxyMXYcIKQj5JQTUAAAVyHAxmRrY6fTHGNtEREBlZbgyhi4OgkNO0WSVtKopaJlwhQiCwy4Q5cuUnw4MvdBrUQBJKCR5IZxzVucFZ1OxWnpp0MA6BgalUiEgyNiUSwEDyKRIJJsHa06IxkHNGagm//uSxMuDkr0zSiwwz8JupGkBhibYcioexELp4tH8X4gDM1PiefCU4PTiQhQX6XDBENIlIVVKOToxTnphDzapDjGFdqwWHAZfAxoDgDDAU/APropH9TkCyakYLKVRdlFEO7KK4EQAgReByIgpEOUxLnFgDlSCHOuUigPAQC6Ax//////1gIyADJMrM0kBAY7EA0AkMfBcMYUUQhw4KtUwYcoJmKQmHHGGViImAA6QUMqXLMkasRb17k3UqFOGXMgXeDiKfEGIC3LWe/DUlV4OUcYxVsuzx1X3YNJ45LYcddmcxCYAh99Ifn4femNwQ7Ej5+oOY/NRxj7+8fcRB4PA2cGhnQTFtD0Q0YuhWUO6vHvois5nKcg6IUJGuU+aboVc6Jp1D+Vn5C+PjJNJH2kg/WoyBls4h6556R02++bGDx4rG6h2HRw3D47v1YPJFB+HB3/4UoAAALQjFp6MKOWXL2GWBFwlamqFsUgJchCrQ5AYGbO1qC0Vk/UhlzKdquZMrh5Yu277OIUCVUnBfN3KR9oxWl8BT8NPFJIIgODWsSp9I//7ksT5AJqFu0UssNkDPjcopaSX2HulpaGAL81K4VN9eSoUQFz8iE8SgWAMsSkrDY+hBfHMAuaRtoiYyb/542cFIr51g6Kjx9T86e0g5B/3kHfzvXXPHTnTYs/+f71k397npqPDyTupb3ItT6Xe5Q48YGMONX/BA44V1OQMcGCEAQENBf+DAIQDARgAAQqCPQ4McdDkqm5QZZkYsKhWnsQAyg4FhgkKBxweDKyjgJLRfgKDJ8pALCjmYjlYUcYwGiGpJuahppsmI7Go612lFlD0NjqFLIfImySpdtQ4iMplZLJDDkQwW3pwqV0Sc6ofTi+04TqHaXlevabl0ojYT92q37rbaAYFCgscOCoYHAFgaOG474weHhw6OjB0fjRwzj48SDwdGDBO0fDo0ODfHDI+OD4BhgUAYUwU+AXDAztx4ULgDOInDGAAEC//wsKqHRhmRDTj90zOOgFvAoMxwxDVQYtevpEMFGzBCxYyZYcYQ4CmiwahqyR0csstfTrka+nk7wAAjBYKCwgAOAEVL4xCIiCkl/E/c0mv1HMgalwFIGz/+5LE7YGYAbtIzSRdAx03aNmnlnCczQkEmqzTSq0MZIGmmxhtBoLaHwzSWlk5lIkByHQkWk0kidXTyYQxNLRya6Gof884lc1K1Xq5267W6du+2NbU1q914nGMTFBOMYKg9B9+Ign8qEhcsNNCpSXLFio3LlI1KFxrGlyibTVVC1S6U7vkhzQsTjG7f/B+AM/hKIOIdAXGgi5jo8MHI0MmEBKZ6TBgIOMiJgQKYwQJ0BCiJGIIGoMMLSOCgHtB7BYafKdG1g4UkskkhU2ddFtELBAfm2VF1d7EnZVicmC2twXHIQpWonvWLE3yYmzp7GHtgQKeds7Y3pZwjYxJrCSWD5vc9rnvgHocDcOngyeaDIaLD8GdRdHRwXw3WIthfF4vHBy4ih0Xi/jvF0RA6OZUX4rjgixfFwvjuOykd4uxEjuL4u9Y8kMoWaqKhTLNLlvdiiOTDrXKf+I9AI00owqIZEB9IwAkaUFQeHFDAiSIQj41mNLkCBw8OLKhD1PYuyncn8KABQAnmTAktoCkLJEd0ogcvLjs6htyCkVZjxl29Icq//uSxPAB2X27Qg0890MvNyhhvCn4FKeSmGLKqHxMHxyKSMX8qy+GU+Pf87ehhOkNeoZRoZkC+floq+uj2Uh3nm8U7Ep3s6Na1W8mawYmoCIgYCcmQ/vrEHGNq1s+M/RJNa8R3LPKDQWc"+
    "0lLomT1IkYsQlstDEmK3sbhaffN75P7ZnbfXZtfPT63euYUPd8EwhEOQm5hYULmpn54hmYQImIiAYHmHBI0BrkMSBx0IHQMrBTGB9PEkBm8YtBiJoWBSItdUs0vxdafSSL8hyESgiPLlprMYfoRp6f5Slodw8BxOZ4n8WbCmgUQgD9NB3jfZVaxqwp0IRpN2t0hI4021pkS5/M6FK4ZCKZzQnR5oGxDkmTJtvTSRUj2ZgnUqllkeKR9Idz571/r008s3nfyTTPZlLMp1S+ePJpX0kk0795NI8nnezzyPplK+leTTSeaWeeV++l/LlC5aVy5UpG35YuVyvlgjlin/5UJS6gDQAAEHTgUTZmdNEDGJkwCjQCFllFLy9ySZYBskLpiwAGDEohgEpu3i0B0GlQpmy5E9Ftdi0//7ksTqg5hRnUYtPNcDb7foRbee+IqpiNHpLTUbWTrPkj3z2d6c0718YSnJ+Y58SP0Q/UimkIYqXqkVRgnm/ngqaY7i/NCrVb9UPEP6+8Q4ylOvqtpmevlJMhT6YIBYYDcPB+KigwUE38CN4fbtEuOElJLxJiRBhaTQy7HSvawiWrWePefui5+84lVZFGDah4KvVUl5c33a2p+Fq4////xOEI0kDiEs1i0lVBygCFmQKaJrpJqkUdGAYcMWQBCCND6OUwNyViqrxhyAcgXgy2MshdXJGIUhR/PQljEUp/n+zc/+wNTUf6Idn4hXTfJe8eMjOmWIxZpkw/kRL42JE2bCJkkeo4wX6HStLzvvMq55lVPI9ePpZ55pJu/eyP5JZv334DjRgYDBD4AOCjwWAjx+DgEAAxx8EOOPGgUFmRX6mtTRK5E1yVRf/+DB1QBM5YMo0MODO3GMnbFA5jbQiAF8jGjAgQvOZo4GMAxy61VDtnZ8IwTADoQIFBR1NmGYgOBgZmgDISElAeY5qcr8KmSXLsCEBbTPXJEATNH1P4fJoBT/+5LE4YGYPb9JDT0XAq036VWningULB8gjx8i/GYrE0mR8JpqNE0jRRRKRlCkzjZLuHGmR6iVDHDWJfyUowYwxTBOswEMJ9K0vV873qmQyUvrSvF/eqVVKY+nrTO+UrQhy8fM756p5lSpp3krQqpPK8mfvJnj2eWd7z/Z+9k8zx90U/kkn79rfP5Hs8kvnnfPvLK/fyPJ5Xj59LJJLO8f/+b+eTtXnl807+f/////+V6yTIDIAMpmTmt6mabHJjLFvhYYEDoDjDGVVR7RqGhzWHDxgEKt5AG8zy0ipiUJM14SzrxxJYGLKVkxzxxBkTjIahql7w8pD5mKQnD+R4U7SfCrMtfmPFUoZKq2lDShlPpUKidTyoe+PLvkMeTqdTSPvNP5JGKd/K+7PKh7+eaT99P++717I9mmmf+RN+fv+/kfd55P5JPI8feOjRkaHRg4dHDx0DYd42Ojh2PjsaHBsfHcb/8ZGBz//sGHALAAABvOO+II0g3wy30LBllvhgNvZIWpia8wMIbBpZtE5y2LssSpiKfcVZSpgViPaE0G4IkW//uSxPEAnl3DQC1l6cLkuClll5bwND1EXpDEOePlOhyGqpTKglqtTSYamd0wToxkeu2OVFSvmKdWML5EI+cvDOjy5v0wmWOZMMyPR8fNXagc8Uphqc5VW873vHksr949nl83fvJiJMsHAiuR4QBhSvyRZNleX9dhQcWA/9pq8XYjL+fvlRHjNKerNuT5eqWyUymu+VpJzro7Z1v/////+rATWYoAT5kaZySBgxqbZM2AwVQ1ZxesMDlyGzOQIiIYERYS3YSlytJLtyoOBQBqCWJhMArRJiUIhGksI55yWmij0ym50UjB6OaUsnNCV4qVK/mfTtBP5TBUiqL8/klPpUqVDFI/k/nXpVS+eKVeJKfb56p195O/mnU3aZpnjuSR6xTOpmR68/gIGDwQGBAWCARsGOCAeuXQjAzEBkcsx2E8eEDhJkpmx2pbWeZjmxcFBVI6KuEK3/WZAE5hTmSI"+
    "+jMvLcRY5jKM0wxgOjUSZqQBJ7hQ0BYNyAAsa9ZKHyJUaEZpETQLuAAqcqjTcBGIu9tPbhRRpuEa+M0bcaON+2agjP/7ksThgZg5wU0svNPC4S6pAaeOeCdDcYyhhsZAuhozAwRog4QzEyMA+MUaNCRARQkMTTEyM0MwM0JEhGJlMmCJCRIpMjNEZmCIwRmBlAtjWQTK+VwIHBQUHwUFGGH4PjDDgwMEBDAxgODHA444KCAQY+OBAAHwEAxgcbHxwGMCAxsYYFggX//BgIUcywhkScajbmrBhhoyPBoKOzAwIGgbQBgCIQICA4cjCTSYwMGGhoEAyIGfZH0ABhfovo2qH6dbaoEWyhUEWWX6Xcu2Ml+Iy2lFGC+zcaChXdQLMbVtW3jLbRtrHpLqPUbZsl5dKw2yck7PoXwupwK50rBYTdJ2recB9PpXqJlTKpUhsKRfQ0yZlO+eNStVn7W7alemmV1MifNMaT6R8pFS9/fPOqp5ZZZGl7PPOyzS9/yhs2RnC7HOEQZ4RdoUhlRRcOiYmggPU5zMcWZBBysK1IelBQhCLv/8YHRmPQQAKYkEAQYgOAi6TMCUGTFYETPUBQhWkrxwCYcwRdS+kxHRdZ8xunkGMHscQX4zRNSnVxuP3SMVikP/+5LE6wOXxb9GLLBa03a4qEG3l2DBfVEqofzc+Hk79++VaqO5pm6qfvl96hqr748X6rXlX5zyeGSvv1OqYloy5ksMnCtzFRSMtjSS89X+5V1kfKLO9znvcmi6aSFNyFJLpue9NP+KtoWLfDGI/Kupb/tS8c2qWDomMGjJMeGQ6FXygCiIF/0hAMZ7AbFKYMYaimfNiy4FPwSXS5RsGBCCUwYgBIQViYsX5MsCEggKDqZQGSA0clOy5gWEMsWujmMgw8gVx6iONsYw9AasBcGIaZLSVmwjhOUc+JWi02bKLNp+YhhyFjNpUDnIeOYxRM2l+KFSiuKcdbSh6HHkvIcd7SpEPKBTIYpVIhpf1VO//Pp4JxOjRoATJXoHk4oSPI0J9Ec7k/0ZOlzvT/70kCRG95T1HUbnpJdz0fd+9z0CaaByb0xd3S6XehEzuk7/ppPd+7u/Te5/c9JyTkf/+/nXAOSqCAAQZmgMskcSYa0YCDxMgS2BQxW4YEMJZWGPxggm0m0psCgg0bRtU2BWgm0cYwfSPRZLjSNgNSPROmjTTYap//uSxOOBlY1dSq09MYNtNiiZp6apGmijUcm0SjEejjRTBLCVy9ETqhVKtomVA9ZA5UMVKnlO6c+VMq15eQ6ZSr5koUfEwkciE/QIXIkHekJUTxGiRuISUnRI+96TujJXJJuej7nP6FNG/vQvQvuvDuTf00kaSBCgTQ/p9NEn3ppPT9+XVoXDqokh2yVIoOggn1BGoklCAAGGr5QkemEkqkQIMsVLNAIHUQC4SAQwBAqLJloYGCKDC027rtL9suciDASEtmckvtBzwIKQEFCmXgmcyZGIMJEmijpDSTCKeolMyksTSkUiGm0q1Q8HKQx4+X0OQ07lM9HIp0NO1DBwPhwHkhilKFUrzTMZLydUtHkezvu/X1WhryVrd9q8j9ifSq9qnkGB8NGQoB4aFBwLHRg3GDqqRZCEUrJZrGbs9DsRWXoxZKs7IlGtu81LaTmf/wolEAAJhjCJA5nwibD4kySZgGGIixkosXSMICIOAQIIikBF5i4GNIpYSQwZMICWEEwyWdXaWhTGb0vxAjLYAg5BsLA6CS4iytF6QATgYCOMQ//7ksTmAZd1Y0itPTGDBDdohbeWsGES+MMgQNvymHOYxKnipVSmU78n5PUPU85PBJp0MPgyTIPJ+SdDVS0qlDVTLIh/L7O+fzoY8fn31P1Mq1K8Q+drZHrCxOp5H0/eqxm72Xzzyd7IzIyaed+/au8gRfpzylTLi933drJW00XcYRbzJ7sLDVSZU9uimvMZr1+rrqLEDLCd1wYBIaeEY1e3M8j0iTgJmBiREkUVQGIDkfS+"+
    "K8R5lGDCDEVES22bVt6JtE6QCFL8xmNKcNnbaNtqspdjZ13rsbm2jc4w2SjVpeS9j1Kx067W1F06sdF1NtWC8ay6E45vnG1OyculYbisVo9nZxu2o+XTWrO1O2vtXV7rtTpWq101q5Xqx019r8kkskvlk4eIBDEMQgMiEQB4cIIh4fEIDQ6M4mGRNxjE/GeJvGNFRVr2c19WVHoex1nWi7fy2VG8aF0GcAAAHAwIMEA2Iwgy+OQgMYFC/qR7PV0iAMoyUIhZgII3QwIDT8DgRdCOb3wGlowEti1nT+qXwe7rOYEd2s7C66eF3pJYeDT/+5LE7gCaYcFCrbz3iwM36NmnnyA/LXAdH0eR9iwfYcBofQVfBqtFu8hPkQrNG8JyDJl9IicPiETyvAnaVusrbu0hb/o3Cpuzt2WFbBlU537XxYtjjWLFhbKkcrIhLLUxmKOGYpRwuYmFSGY14ZiKOuzJ0Fiskk7qcPulP8ynlwt75N/S/gdw0EAhJqK0IBIZkPCgTIC8uGHJ5ggKYwCPWxMKhphpMAAUwQEMhDSsEEhhuCzG5JzIrtsW8CAqMruoC+zZS/SyaNtKGN0UabnGW1XfQq42C6m07LyXVqG0Xjj0D19rVxttY2i9HA1H0658HCrWoNUrFcbpwG81HwfLrq9W8+mtXu3TW1NbU1/unTWrf3bW7876aXvvN4MEBYIFgwIcb4MEMNgsDGAYMaDwOD8YcF48EMBAx4CCjgIEODAQQ2CgIODAoEDggQ0BAf+CHGBqCABxlwMYggLyNUqAMLmcigBAwMHJRl0V3ue7xfsBLwECjMRwSDAYBp6ssGQPgOwwTBJ4GUmSxogO8IOIyIqcx0obMhhzoxEjnetJjKdG//uSxOqBl3G3Sy2weUsrt6iZt4sgIWj2VrGezIUzzq5jfIglqZkQhFyJmZMMrtXGgyIQ8Z2p6ROTJUAqOwjopFIayQX4mEQM9yaA4TkiNJ7k+mRnE0kk3JInHOl3JpkvTTTtNf1HzyB75yl3cpRu7v+OZ8j+loDuHv3WP56ms+VO1Y2yrNeN+mWhAELBpEOX8S45oQ4CRNSwYJkmFF2soBBCOmJg4MTCImQGsDMXA3LQCgQCLSo9Ps5KBT9OQwbw4GSWT5Zg1QTYmA+zQTKsdtaEuzRdE1H8hJM2smiZPw/kIPxMGkmz+5ZmIaBhDPmevTEJR0dMiEy+eptNPDZ8k05P5lXOq5FXNKpJevIa9Q9pfzSdUyTd7PJ5p+vSv3vknfyvppmLz+ed8+m8GAjDAwACA4IcYcYDjwEYEC45zV2R1RzUmyemy/dkXHBQeNGBjY8IAABAMi4BNyzhxWEMhhM6DISChkxkMFhtS5ZC0gCRo5mGhCDAACUcQECwA3VuinRKBoJU8y5BctdjlA4xMiOGKPROYqZRQwiWIpFv35gPJf/7ksTtgZgdXUatvTGLKDhoQbeK8BimIQAxBgvV9STNMyqnaDGLG8LCFQh52r86nDMlnQ8vj95KhrxSvGk85VU+mUjTOqZHq++kezvXqqkmYvIyvXvll88qqf96h0088z96q1M9naVSvPO/6G9+KEd3CAoIqUWKhiCIqyIrsYpUXu2SRNySvVDG3N5HQ1Oro84OYgphYbLQHO9YCEAE/kwOXNEYuTDRc24AQgLAYYJgAtMsA2FBgkFwNO5TGDi6MClnGVruYuyxBUhoDAHklomKPeTCScTCQlKOfPjSMQ2DBRD0YxiKZUPyAIbKh0xioYYqGIc0yKdSn2h6qLRD3iHqZVTqpD3s8i8qX58P1TK/fqSX94hzTPJOm33nevmKeZ9PNMyPpZp37HP2OeSV9OzTf2pv1wk6ocjWq5bOpFyNOiMnq6P39PrX/quyA40CEAAALDwKCUgKBR1nAYUFmYkAkMlkDSNBTABCcsIACn4QCFPz/BN4EywAhcICg8YLU5U4MAFWFy3KVichko4G/rVH9ZKKWaBpGgKSmTTNLmmJ4J//+5LE7oGZ"+
    "nbdEzby1wvS16IG3lrmaRppg0BPhSUz00mUxxPBSeKWaBok8HpQ8sCGtCGFgLChyiHq6sDkL3+6a2runatOJWK1r7U1qxXq7q1XNTW1d0re1Ou7/a+re6TSs7Xz8/d/u+rGtWdWtav8sj+SVpkfzvHj188795P+8l/kkknkVLx9M/eTyP55v3kkksr2aXvJ5JJv5/JJK+////7saBgYMMADs6RYSNSI60hsirUC6dsKxUAFMkkWkhKhCqbwKyxBpC2YLi7Smu3KZWNravLUfCQxMHBKwIgBoJ2haoWE2UowgIZybRKg0vAhVZEREKy6GSI4kI4PDEVUk0TKJt7qerBdtNyS1ZSjaK5w7kWUnuqY1MItFBZMRAUnKkdD1PA9j+HpKnnIeVYoUk/h+X/9S+f/wi/4LDgKSMGBIwANxYAHNHkm8YSMJgYJFYMBIqBIGBIkDAeLA8wAEzKgBMSFQyeHyIGhmQT8MEQSTFDHhfIKeXLQXIsqd0AKezsLsXyrYXJFhq7SQFgOm6SY7qr/X6v90nXfNMVIx8o0+//uQxPADnAG1Qs3l58J0NemBpI7qKSb4vkoi6K+USRQpcxW5D0ECK0mx8jcJ2OMmSaJiP9CTSPxCk0PomwX6Fi6pt0fyPNExSVT9GP5ZETIbSPlletBiP3ynaHsy+8m7x9PLJM9fvHs3f+dTzSyed9LM+7+Wd8pppFXL5lM/eeWR53sr6bvbRtfGviNqS186vrP3q/9c7jfOMfGs+v/Xyjn/mEAkFGhGNTbPmlS1GqQ0iTEUOuJBMoRYBQRCEACFN1MRkHATLmXJjsuS3S1JcSsYQ9aIR5K+MNF8ek0kWaSKRiZRLx8jXxL02jkf0Um2hf871enU6mUr8x5n7TPMppn72eaeaRflePXs7/99+pZu+nlU3mlaX8vn77//zS/gwMC4OMOCjAfTaDHHwYMfBDcBjAwUbwdjXNKxMnvuQaMib67snGyqAExgDDCIsMWhc5YKQwfmZAQWBgGAVuxMPgUBYMGhupsJDcwaTGLBcBLVMGg0ui3iNq1wCIBSBRWWt2buTFAA0FBoi0GyJ4t1ZXdZctVaannIXdB7C12qeT3g//uSxPeBnhm1Pg5h74KPqulZp4p55viU0AsJibTYnFIimJEF2iMFMpg0xK9XC9nDcN4mfMneCJ0zjyVkj4vNd9/Hk+lpXCfyJU96JOOAUXEwsl3kBE4nJ3E54UonJn3HEKBEhTTTQEHQJJuQouQoa+xyd5n56ByjNxjHNkY976+1fuWbI9/WSz/Ps6v+5Xn+b8rlITooFLhBUYEagODB7soFgYCGYRMAi0BSPadBE2BnDGzNnoCVHXCBWAseXxSBU7LThhpaQLnlgaSF8i9y9BzhqENXwNMKMIWh46g1I614co62lD19Dgtl9DkMCJQ9DehzQhqHkchrQB/LQTckxIl9D18kTQJo0khJC0EjJM0L5aoahi80tJYkPJ4bLSv8njS76tLx+rXavVva+rnX//7W7a3f//V3anTX+7//a2r/+XyPHj3yz/95NI87+ab//vGOR7K+eS9498vl/kfd9LP/5PL5e9eT9/P/1ZUMAAoPphhx02mtYMyYJkAcOWFd6LPwuNJASCIjhDJLl6FEW7NPaayVLYOBMRZ0yR28GesFcv/7ksTzg9utrUAuYTHLUDVoAby8uJr0RuNlGpDX3hKjPF81XIIkjyJi1eWzQ4TIlDYNmSKfAP5wuIB45rhaTNWibTtLz9ShUN7Zt3FzV0Q2EsrggbG4NNUrh+ylSQmd8hJYoaQENGIEMFRd6jJSvpoqPnDRUM1Ti/mi+yT+X8uJfpdA0AhGMh4Y6K48DzNMsMVAYysOjHZH9ixC/xnDqcGMwOjD2JwDHWObDKdIiNQJrLHBl4BYYDOoYhg9xyjqC3A0AihyBqmke7Shq8RwahDEOQ0KJDx0och49mlDWhoXx0Iahg6kNQ8D6Jo0r4mxa8tV4s2hDyQlkvlk0kl/"+
    "VhwK8+D4VjrqxX/qxNK4/3StNB0rlY6akJV0ss/mmREvllXvM8kfT9+mmiV8/71gkez+aR8+k759P2CWWWfv5Hj/y/sT+efzssjK8m715P53/nkl7/vpv3883ePZZpJe+V7U6d8+lc7VAlGUBDI0DmP16agCC0vQgCUzWgOAymCF6eoCKxoXTGHQNPdJ5lSmr/Jn0j/O+vJ/WUMtXo01lEVf9hT/+5LE4QGUhalMrTB3C4i1qAnMvLDttOi8VgN/L7vgw8Az0KMmJz5EiRgB70yECCAhIiIiOnUQFAsBxCeBlCRkvApxORCggkDkDZc3MqP5ERIUQIpIOie4nSPpP//QIvUzoPyX6uDL9ZbCUhcMKUFGU7XzONomUCkW4kjI6VSjk9+5ufkkIDyZghyYQ1ogCQUnoYtYADjjmuwI9mLMCEWHHFgSYYmoXoCwJBEre00OHOY0FFOA2ex182xO080AYx5znzZLdkGNQOTOMOzCE5Pl60zHpCP1yI6PcxbaFIxdFERDFCr5JN9LqaTLSlpnEgD0Pw5QGB5AvH9HKNcfxrJkxiRzHKFqic9F6HqjopKccC6NZMK2OFZBMwwQTBGsjlEhIpMTBClEHaEZIaIxRGCNGjRSjRTI8Dx44LAgMYFwQw3xgeCGAIDHxbH8AGAAAFJK20YJgMCnl3ZcUHXAOOSJtLSiAgLDmwcXDN00HsgUc84wKMgHRlRoEBoMCIAxlIONT3LjJ6oBU9gMIWkg990lWbq0JYGATIXjWf7tXJs/CbC9//uSxOQAFiWpSC2keQr/tSnppgr5V6uTR/oRxPww0zx9j8JoFEJoA5koMUlpL0YYj0x+8NI0pn6adCvnAb6sPprVp9dXuiYK90TBCGpXIW1d0hCFKxXJhl756+mfSSI2VSTyeSeZUSKuZ4/kY55pXjK+7PIcBvO1a19XO1arla76tdO//2p33TpqVknnmm//kn8vfyeaafzzySPZ/5p5JuxP/N0S6n8rAcsjA6kycAEBw0NHZYAh4VpgcEIIF+oGBAeXlAoGBAIHBqA5PZ+XLVAnwjUgOEjJgD8TSvJkTc0j+V6bQ0nC/MpepVKmlc7VvanZ/JhWK1CEIalYr2pqP1Hpt5J0WmX5gPZp+/kfvZ0SiZyUzPZPL/55XvllmePXz+WWed9PM87+V9/ua55kTo6NmZmZ71DLeObF/s2eV7/8lfbrLZJn/C/ObpLWLq4EAQxsZwsNysGnETMChgYTJxiQJEINVmAAIBQ3QWMAh8LiQFIcxuATDweMPCsUAJAH1PK7ImpGAsx+au8vomK5d9I88nCxk3yECu0xiIFAp0vtBP/7ksTyAZ01r0Et5efCoTTpBbeOePQ0Tquskmka+SSVE6LrumrtW5MVftArbG1bE13QAS40iWzNmdGj6ouulmDks3fZ+VGYMg9g8ZfZZL7Rh+X4uwetu592BIGDyAE0AgRI0bnfpokkkTjhIiEfBJwlEqNEhErhI4WTEwujEQmeickIWTynWZbtFCdqPjUpzhbMpLKW7WaW2MlLzfeqp1GeXb5VCrh+t3OUiJRf/ooAAcAIguiCQJyPK/jMAVoExteAYFRRaekim4CAxEADJKnSdy7GyMvoHQjYsCX+6jqr+o4yzp0nRZ0rqgjbovlG2dRn6P43Q0FC+UY90aCgfF86F06GN0UZoqN8aChjEZoPjPxiMUVBB3OinnRQcPgSm9Pp9z+k9/cg6Tkv/3IU/+mm9yNz3Pejd0u/pd/9fHiVyNPpdN4s96T3vf00v+79a3WTbQzbdHf+p3d1BD8BMpMTEzhxjA/CKlaCIAsIMjAwIAASSDJxUKMCAzKAcEkBmguqUeDwqBCoMl48ogClLE81L2QK/XQ8inIKFYiup4HjPN7/+5LE74Gdea8+LmExwr016WWki9ipnr1pVJRHj0NUxkDjMqQyyTPkNaEOmPkyTJPuQMEyQ8qhUoYQJfeTKQwTLU6pQwwjrOhpP5HsbVKwzSvX"+
    "jX34ERCyQYJJMOlrqQMU9CZ0CH6zgMDwbvfNxqzQPf2+XTEaT18U6fzDWyIx9e8zO27P3/ZR35k7jRmv4ead4pVYJb/hwmBm5gYgYgNm06pgQGaILAIhMMEGKGGBBKDRUlEQSRoJhoTM/DTDRcSBwCGF0EIiUIbsJCZhgYnfA8BtlZau1Bdui7BIEU/AJfld7lMLgNlDL/ZYyyAoMXY3WDW7BcDI9TFgMQxB7EDA0xymGpg1DS0KgvplnwX1Sl/PKd8+6Hk7L4ZZSGS9HEeCoU7+RoX3k0rSpFUYc6hf+R29Y5mp6yz+Sfzv+xML7u2HySTyv5O/+KfONojqrmhMzWt/c9LwuvM/1v3MSJep7iZ6jVFtOMR3BdC7QGAAAAgMGGTDyESHDljweQjIRkFEAsyo/BxwGBg8GGMMWnM4csCnTQm2p2mKmwODlYDZvXbQ//uSxOiDmMmvRA281wNStKhFt6NhUa7fo13rtXa2X2yqJvmmm+DOWdvg+LcozQtljFA2ahbjGBHiPxHQWrEfBaBmHURkRsZ46xGBGojGRSIRZEioRAt5EGEGFIuMIRSsrKpWWFhV5YWFUtlXIkiyNkcYQYQjkX5EkYYYjEefL0rLhw8cnJenzpf+cn546cOnD//53/y7lw6eP86EEJngcDTUwUBOZYBYwBB4WAQQCIGJAEeCoSgNJgJVQx8GCg6ZQGAkRCBJQ9qKwibbSwaBGBiaRr/P+86d7J0W2rO4/ttg7LWsNekL3RBw4vAl6ldxyHCpYXAzWY85951JiUNnbZ1WoWE4zOQJiWAC8SWTo+Vv488Pzy8OjCBg0D1FdYtjcSkg6AToFjRpRCmjQNEpptRSCLJyQVqBy66rZ1dWea0s0lezzGsY2Sz5tIp3VQSfmXqLPhyzvMXU8//5uvRf/3ca385HDgwaKPprtIAAAYaGBgwGDZn1PAxvLqIE5aY40Kluu1G0LGCVoiMPAkuQCSEG2LoLLTRuTHL7DGEmeph8Cf/7ksThgJeFo0Ut5avDQzWolbYnioJQbRAUcQ14m5X0syblTLzpoxkY/fo7v1OhipfKiZ4T8nr+cnyGqRDVW8Pl4pkOVfnVSoVTybtHfyKh6pO8eKZ/NNLI/8r2eSSbv5Xvn73yyeWWdrl7zzeaT+V5DrrQJXOG1qmJkUPNelasLiqHDnjx4VPASYNCZiAhJsmKrkXtMviAcB5isMGDQwRDEOFipAKIAuGFPhaA2azqHDQgNkp8eNTHHT0dQNkmIPPF7l4pjhQQKip0qcl9iwKvBeD+pBrxkiOy81OpLJF6ryU+p5/H8Xk/knXuPEP6vOSv8yBAQgKZASZDGkkSHEiLVDWks0N5JOhiHIYGPyREkQ8nqHNKHFg6919WOmtrTDW67WrE2+8ks7x6+nm88z2fvVT5upX72ZnYGpjePmdnl7yd5OjmVmfvHszpqan87NM6nZZH7ybsPnlm/lfyd73ksj9/P/5X8v//evZWKR41tc37vu3VBAABh4IYCKBACaDBggFMkBAcEhA4iQPAJcJdpCAiMPXKoeDlcBB6N6RziMP/+5LE4YGVLRVGreXjw7U158nMvbij0PI5jwaXQWgnqjSDWGU0C2JpCWwW0/Fpd3US7bVpXG0nsF4V2RN7KNtXlbVfaV8m5nOEA2cBwXA2PgWEQTTGhENUDurPGkdRgberbckiSZHeMH2tSSYqF5GV6u15Nuyf8tZnl+O7OrpKOXTFpY6QnzT6pm2uVtC6Vdbc/V/tq3ZcyjxpkwSYYJg4FOcMg5aMnDQMIAY5LhAYkflggGBDAwdGgwMNMdFnIIgZUqfKAtHxmqp3LUUjaerNVRsGQGvoj6jI1ZrF8TFNH418/UINI/2s/hN1YTEfCtTR+tRaq9Wkw5TIgTWZ8mzYRcz2aZNGkaT00pZ+iZDSTRYH68p3z+WV4/fd6pZl9eQ1/3072Sf/yyzPXvlne9688jzzvJZJu/lk80k48GBDAoMFwAAx8GDB"+
    "RwYIFHx4McDHwY3wYLg/g40EOMMD4JUBYAAAGEeKmcSsiOjADggMPFgcKiQgYWgRnIiCeaBIWPuAAoCGaeSCGKKUODJ1TAEHTRFc63nBUgtZJDxaDIanjMfb//uSxNyB1hUvSK29MwsStaiBt4rwDMzzv1RM8nVbT+pkNUj1DO/enmZSlPBS9+/Q1+hynlVJ3tKrfoYvKc65Uar5GWZXyvH8z6aaZ9J37T5nz2V9LI98k8r6Z6q3s3800ineSSquV+/nnk8jybq4sbY4r6Ewtcz5A6GZmbu3MBFmSulPSmeWefJciUUxtKKDSTBDAElJjHqWdBBaXJDnMxkHBRiAgVTchDTDAAgByIAFBMWAQUDjwmyIuUXLZGhgPAhWBlyy5KpWThwOmWmWPArVEN0PAVuhy+Ju0ocWSHFk0IaJsJtxWIevLyGIYhq+hiGD1k/NleaWgsa8h6GL5Y0PJ8XlXu2t0rlary9q423Rd1YrT6ampqdNc/eyP0Z3r3/yd/JOppp2ifyP5/LNN372STvpJH0sryb9dAoIbj0lMVliFdjVBSLLUhe2uf3L/n9+5rSaP+DGGlszY+MXAjfPAmWzG1YRBIyLF+TEBEGhxZFk7SD7MGCD/QMJAugZAamKDYkigkNAMyURppHNPMBMLtbspspkgkZSlpSEgVxv1v/7ksToAZexo0stPHXDJjWoQbeO8JopNkVcY4kxsJoexKB60WAvmIjh7KReQ18PUYc5gSijQ5DxJBYyOFdPIshwLw3zvkVJfTsUrQpi1Q56pDwVJkP1KqHxzojrzxTr3YEUYcnftT5/P++fvGF+/YGBhY5ZpHcs086sZ9SxrHHUgh0NQJQzRwxmYchiKgrmoXEeCP6vp1EiBwJjTCTBsiJIHpissZJGzcHbBCTfldBEGEAZGRGVAMNZCEGXELjqlBodUyNKPyeifbNlSlxFF0f09FQezZyVcmD9V5+Fo1OlehB+D8ViY5/q1CmtNGirD8dH8TRMSJlEowwU08nleptNvEU/fvZPOiHxpPPI+VE755+9mmnfLyl7yfvpppZpJ/LJ5fOq5F6d/5Z37+eeXyd5N/37DM/fvpWt/5ZfPJ5p/JL/LJ/9RZqZ0s+tzzSqUIMY3vQ17b+CGUIQAAA/xUCPCyyJnMqm5jRClyR+CFyABw19JqA0NEyg+/TzPkuyCV2xmDGvt85LPILkiwb8XH8l8qWRhAcQm5qudUHYkLGlxwv/+5LE6wGZpRtADeXpyv61qNWnjvjK9SyVi2zWz618DVHCosOS+PyeA6IRcM3uLafc6SynfrVtTRu/lgS4o10ccxLVh5FEP6w8WH0EC1ZGPi5ZGjmYVyGYxLYDCKM9vKlSxgcGmMRghQimJSRp1VEsrhunIutVZ2pQ82ESUrG9DQhAwMGEMRgwyFECyRkgQoEDIYEAIFARfYIHAYKiEAiAxqLwAEzIQ0TnCBMX7jCKoCITZk5QAGE61kLLRXWSAgUo3RtxWanSbQ9ZtK42C9tTWL5rHodq0XcByVg2DZLuXcOYvSudg5jZdi9IUNlWk6N7h0BIh5nwcLUfB9q5qazeN90O0eR8KxWqw4D6V5vtbWr3avVisPxWps/Xatdyv5Eaj3kqa8sn887yWeV55nsr2T/97PL33HDA7Gxg4aPj48Px8cMj/DYAhuG/hv/CoXwBDOGBfHI1b0EwyEOe2SRVDnpAwGbYMYAwRGgCMb4hGpGAgYRAgulMMGTEQUTtgNXaSZEDMCMKw6uUkKMMBpHiwNI5XL5M6o18pIK5dBfC/3RH//uSxOsBloGZTS0wt4tWtWgFx5bwgb6tdH0fSvazjNxXDtanXdhrE4J2bwr4kZOydnAfJNurEyaLWPk/Cza1YP9CT8NNWGgrEIRxhv3yKnlfPn754iX0rx/O/n6omn876fzss875meTTeaZ+9mef93SOrK1MSR0AN/nWIalt4kfLTFTUeRERekQvV/xX/TbjEvWL/x44SlxgIEEI"+
    "RuUORLxpAK1UxITZEKAwgCkwkCACGyJOL6GCoRCGFYwsgvwh4EE1CgQLAIXUOIuoFR1w4w4BsG2HK6QtNi6q0/021my1tQuw9Rd2pXNTWXkvPVyuaubKvV6uazTRRgmgYhLyXI95Oj/MiX6JTaKMJMTP3k880/nfP5ZppHZ+MWG7tVLK/dPfGKQUGBwIEAA8GMBgGDAAUFHAQAYBARwY0ABggOPGwIcEOBggVVKbVTVlLoVW52qkpg2Zg6cFHkAwAAATjPD0GIRZAQyyhgOS0rhY/KgYgaCAB8y+wiAE1ZCEJojFVH0NH+LdOArIrwKgk1HXMZQu2hWIu9kbYI0/zR4Kj0Hxzv/7ksTsg5mZr0INPRlDEDXohbeKeE/YkCQIZAUmxKL/pzExJhTM0gkKA1vwJlwJh3EkSkNWW6j4A8SzQsS+sjZNZOz062zqJjVReMswvKCer3VKnJTK1PfN6uV6j7fQ6xkv7s3veKlOktRTK6VxYXr10MK6YitKyAqTDMcnZkc60W7tOv5G3YrEBtgUvGOKDFowM6MkETfasywNNSCEO4IILPiVqCZCEEkmYYF3i6IDbXeJfN+JIIJm+vsqJTC/CHQRhMJcoPIeQ+g1JHGKMcSUh6OEkNOR+jTAHqmGESsSVGEMRqnUikmI9TtE5gTqssRiqc7UNVZkPSHNB9lC+Po+1885JJzvlUyqVUsr+R6qj7mlVPlUrvu55Hr59PJ3z+fyTMTW9fvnned+xPuz/vvevc75tu2/rX3nXzjDmEhYvyBcHNDfRhJBYwG11YAAgAGEiAJMdHTEgo4YlM5AzOR2LhzSW9BRKOAySJZ0IDiwQiADMsDi/wCFkCBel4UWUvV1Fng4Vf1/Uy2ShjB1lIOIp0PVp+C/TbWJofjUqTsVJfn/+5LE6oGYQa1JLbC5ivSoaEG8vLjjyc8iRmUhp2E5XkNOx8MtDQ6V6c7UNejrMmd6hxYzwVRoryGIswlXK1dinRLx3KxPz9TD5SeR6pHs0z5TySqSRp76eWZpQ3tK+hi8h6+hq8SZDF5faF9paEPQxpQ9D0O4IGMA4wMCAAGARwUb8bHBgXA4AAA4PB8CBfwYwwGMOAAwEDG8ACAAaiUKAJSgiMZlmKmPAhZADJYFBWeqKMAdAZDjAghmphImg2LBCNKjKgrytYeUQAYaJ2TkONMh4sZZHyf5+K4M4p2JCjiYGB8r0e/7KfSEMDllyVqEuSuJwJob605rK4TjYrW5dIJw3U91GuS+D8oaCcz8RiY6KzenpcnJBSDSRASoIFpHoioVFPtwL9CCCSBEgBJNyaJCLd70bz5IR9Ckm5H3oHuSRJ9D3pOcden0u9PpvT/S/cmkki/6BJD3ud+9J70nHUaSbgCMkKQuPlYaY/CjQyY2IsQAIAh3BIGqxTIRhgIDDEQkmBQsRAEMQ73FPl9Z1RZtGzjQhAyDamTKh7jDRqZT//uSxPEBG0GjRO28VcsoM+klt6ZoMpggVOiHhiv5jBOtMP1awF1el3Z3rS+fyL7xpePTZ8ipPgv0ir8z2WadTr8kzxDVX1NOp3ipev++fIeazkJcM/y4LqCu+RREhyusrkiRIpZFSiJAry86w7L71ufcqfl/Xl3y/jTue7bHi8z03/bs/+/GP5nt+VYueIEgtiBfwFPzeNiIyLeCsOLP0CKOKbQokBQEVDAlKrYaUCYACLJkE4KHOkzgwx8WAPhRAoAreKAF8JJRhBOm++auUkqFJN0qF1DeOAeYD8TlXK0V9qdtZ9q52rTiaiPdnAJCfBwtROzfPprOM/CYOj9Jqrh8q5XEzV5+j9TRpysj1EPUVK/ePH0yKeo9Ey+edTvnzxTv5nr15PLP3ryTv5pP/M9m8vnl80gSCEqvBZju5iNafZJmZlTPz2b8jpY96zURDH8aHwQAAMERiaEMDhod0YQBGOi5cQx0TAAIzoChqNAhBzAhIw0iIAwCjgEDVeBwI4D+MzLTqlDgQiBSsCfpU8HM"+
    "BSVR5Zs+ysRplqKWmEwhLf/7ksTlg5ado0gtvNVDILXoQaeXKGmU0LuP1CR+ps0leaSsdtSZa2o/D9E1PxNIjzPzQMEwH08jxGmh+j0U+fvkbMpGhUPJ1S/X5O9kVK9O+U8zTPM9k6955ZpJn73qqZ+9fPJPJ5VPLP53j/zTzPOCjQUGCGAOCjcYDABgThCrWrFTa73I66lNVEV1ZEFQHBoFAgAMfHgxJMlqyYEMWJG6nGxt8cjBoG9LmgMR7SMING0tAAMRNgQLDbIp2y5dwlEvqyuAmUhaUyQKZGDGRZgpuXm2i5XqONAw00mkU+RqP6kXni8+fKWUxB7r6kMdDGlTr5fVUd6GnmeT1emX36oUqolkVc0y8/mVKkVb+Zen79Ud5P3z588mezSP/JN2eSeb97NJNNNJL5vH9vu/z5ZNVvfEOfW3sk2s7zqt6b+o2RGKH4uJcA/mvTKlKWrzqgCLCKZmil8jlAYDOxlZ2EDQCoA4FByINEjAG0IAwSMxwhAiIBQYeQzBg5TsvmXzTEQLQKbmuxZKzSyD+Doe/7/STzYNtqLwHI6axtoePcjgNML/+5LE7YHZNa1ErbxXgvor6OG8PLmNe5HIeOnr/HR2hpE3CEIchpIkOQ0kK+h4mhJiTEm6HkhaEOV5OSc90r2p0rjh6tV58fq968U755Op3rx6hkkrR/JPI8eSSL/nfTofN155N+9fP2R4+m/nV0vZ3r995vMwMc872WZ5M/fvHsknLzs8i2urad7ql8MRjSAuF4YAS1KhhgWqkTW+CIQY4gzcIBtOHAKFbdCAA+ZZ57hERL8tgUvXCpS4cmZWgwhHDLsRvCYWDc2NwzBD7MxnYN3Go7MSmMmJjYqGC0QkPaFyp/AsKR4ExWKDxkscwzIBhkDSGbaMgTJiMVxFWimBW7OGYJpIU+iRISREeekiccc9N6RH03P7kJD0SYpOvSSTQoJQnnaxiPmVQoKYp+9TUkloY5TqsxCpzj2K8xnpU5CkUVfIVYAAEjgYWBph8kmSYSFACY1JJggnq8CeQUOjiX5aoXIOkIYfCmQwqbz8HuQMljS5ggmUUEBDS6KkGerCJ8aIBMaabFLTRpgUeDl5oGhySoYh3LMki8SJDhSxPTRN//uSxO+BmgWvQC28t8LINGllpJcoJNjaTCaFJBXCkmkNkYCYTaYB69NJs0g1ZpDrQ1rLsr+XhXtStVpeHbUbyt7V1c77Ur1YfSvdNbp0b//a3bpr6v6ta2pqduu6dd219qV//du2tqa8JVNuOcOOXVHPCtb73tj47lt27HPqcxP9nx+oT/e/asNYwCEMSKjGR4XjQyeNOTkxjYAAwASMZEgUdgogV2YAegoyKwELp4WDAw/MZAUxiIMMBAXXMBDQSDixk6hYAU219CgACQdBKrpnK+D4AeQTpwivHACdVhw9WK4VwnIsbUO50A/k6a3TUPEnZwDxPsWMSEEGrCaFkcCsN0QM0hKj/NI/yYNYPg/iyLJ0hJMkeaaJRiKm8iMkkTL+SR/O0qVVvTbfof1NKpJ0P76eVFoqZ81vnasa5HzE/YWtKe1nLOI4fKJSrPGS+55CJEyclWRbmlP3DxFDEpp0Jr02pppB7AFhqQO6A4RijBlC6Bq+gYYMWfbIBQ7Li1TC1GF2qZmeDFxig6ZCdJnKVRWhEVNH+Hnv+0mLrtdxvv/7ksT0gZoZU0CuZeXLkTRnwbei8GmxKLwACYHIxCJRcTIRCHkCB4NnEApFZESEyb+RESEAIqcTgMmA5KKkJ9GdDoEEZAkcQoUxQeuOlfLC086aYmEPQIk3I00CJxAge9GhSR9NEh7n9Gl3u0tOrWEYcGCe56QKtRaZPjl5J5216gWSafSGRWjEwMzcyDjk0fBAxaYYWAAM0ygIsZgRhEhzAhHEDo1MXABtphjs/TOTNZ+qJGgHDs1BoT6EIT8Rg/gh4Rg/lYPtqawf7WPhWNSsQgmabQhCTTV6EtZ+pg/mtM8fJNU0"+
    "yTI5ND0PDbleot7M/Nl5IjzRazd5wnGcZvNYrivVjU1tTprVzprNB01NbW7a2tNTvfLNJ0TMjnn/k76R8/VU83aJX0j6RrlmeNat7t7IyPWWRXyTsU7A+lePHjyd9K8/fv2Z++7168n/nnm/kk8rDM+k7ySV/2Z9/2CRgAA6VYEImUMn4Pk2o06smGD2HwcVgcaQFpUIgxSOBjIJgKHARoDB0r1NU+UAoAGAgWDlDtxZaK8VUktkxaa4ymL/+5LE4ICUhQ1KLWEnw260aJm8vLgrsvReAoMisWbotKSyelgKMQZAEtMB2PoB+PjAckMGQnrzgc0ITzIGBhCYDoPB8eGByCQ3HKFcYqlHF/iSTaJeGzcLNHwchM5fFsorHfXRE6T3oQXOoiN/d0KB6b83fst34YmYPSs+YMHJzjE9+f2H8LvZf/fm+Ef633fuF/auEwpOoc5MaQbhZzMZGDB/4xkj2eIBjZNFBwuagnEhEE5EeeAxE2b7ItIcjIsckkCRiIFnKR5AOCOA7EcPAOwWMA+FdN0d493ZxAmT4Vh9Ozj5vixDxN4eBO1Y7HsPMjj7OInA7zgFeJ0Pcdg8jhVhxE1N4cBODhJoTYmY/0whauVyYP9XIWmz/RsptJhGySv/LPI9e9MI2SaV/LL5FM/Uk3nVDzquWaeST/+fv5vPPOvSd8888sr7zvJZ5v5Xk0//l/l+9/Gdf69v/7fOM/dPrf3vPxT4b50BDHnB0GCQZyeIRBAVNqpgxyiA8WZ6VglKACSRUCAgCgmPDJnkwdMCLroZyiql4i046pUDWcqo//uSxOcBmL2hRK0xOotDs+hBvLx5ogwl4byqQ8R0b8i+pl47S/FOUimeoc8MgvhOzzJH3z1TvT4QwvhkE4aDIO47J1VI/maTEXjmVDxfQ6V8yMb5Eqx6xd+wPfPI/7P2BW3duFXW7YrT1/X2jvH3kafNP33klmn8sn83WKmXc4hHSr9kWJUOl/5Rq+bcP8zy4RDjclDBAKTAzZBQFLZokKJLYYoqZgotCwGARpFBNhToaEwSEqYCIiC4gYYBqbItNnTHb1hSDBaJBLTl9GEIgeo2DRnfm2YMppprzPVeTo4FarzdOA42s45VMY088kxgPDaHQ9UykO5oXnjSp0NetKnPN8vrylQxDp5GlVPFSqPMX2aV6BCjRCdM+n0fJHPQ9F0SYgFumjcmIkKEXSSTEoeESBNB0v00CaLicPP6XTe56L9G7pC7u//bjf8vCt2HZralUq8L7d69Mgd+tmYABYWaAGwRAhnmIAg4w8KVIDkdghEIBcCXSWkYMBkcICjGRNuJhoM/aAouCs8SGFlNosxZrapzl9mAkQdB9EzGhQJruf/7ksTiARbRmUYtPHXLJbQo2bemqWdGI2syijcabMu1udG2zZ1G062zUFG2Rt6GhbaMrNbdZDqxuMxp8nXZ3GIy6fus6FDRgujQOBkAP6FA5z0xKm8QJIkPT4jRoPxEkLuDyMXTTRIUYnQoxO7vQvTc4hc56b0KaEjIRSKOhJSZEiTIUnuOIyVCjSQIOiTSSBERJuk8ga96hPxx6+5KACSBijOjwE4ATg6sAewgg6qQQAlcoRpMsDLAYwZMmKigMKD39FB7hxOIOI0B/0vg48r5nxel/DKaRuTKcbRfiRlGq3jxDGknRTGQZRkjgO7jOkaFSpzumaFQfD4nAtM5O3xfDIU52KVVNJ2na8aF58YkrxUsytVrKx9Xvmpm7161zvH8z7z+lfilbOWdYqFoRDLBUd13dGkMsKqjN52cz13XZHRLLr8tedvSTslZwzJVMWDwwuCRpCmDa2QBMgJghDhgIBoymFwEBQSokeAc7OhDN6SEEYO9g0YougIGQQ0FLjp8sGAgdgpCCBgIZBOS5TNKF+FljQVgzlM2jdC5NArhNUL/+5DE6IOaIZ1ETaR+yrG0aMGnlrBNBrd8H2PwmgPo0uP9XoWTJNgEwz00aInwcRtg5RPQCkwEeJ8S"+
    "g2JSORQ9hjiSSIiYxDEQyVDn68dykU54SHmdirVaHTvWl+0P3qnfP3nfr7S9ezTebzyzeR4pn3anryRgV3mesk0yveSS+bzyPpnneTTv37FNI/l/ml73ySeef+eefzPf/N5p/5JWp5LLPOyTfy+QIBjBKSQuGBRsQJWxGbLpIdHSIhqVMQcgxIJl0BmDPKZAomtZG9v2LrWYpTiQZhEBQEtIesCyJmYSZGAmkYiEUmEzzTeGlMjX6PRSaJdMq1NKppZlRNOqXnfqZeUpf1MX5Tzqo+p5pFMhsqkUyHqhfev/LP5Ju+mn7x8/fK/vPO/neS+bzxwYACGHH4AMCH4CNo5wYLG4444LgAFgAOPjQMYeOCHGwWOMPxseONwMECBAoMB2uWoIAADAWRMVKRACGJ3wWAgcOMxLMuMYGBiwMzBgQ0PmBjRe8VCwcKJoukwqMpPxhNZyFSl5H7eNgrWFPwMrp9n3Yun/+5LE74Gc2a0+Dmnpwta0aRmnirDHLGf/AMGPnAa6YNgT4NgSgfZ+HIynIRBLoT7UpiNv/jhopA2XTSykKlIyVB0kNEwaqSUR9MC6mui3J1k6gjPjtZAjVJqp9QqJUaKk2hWLl0KxAWQFgqD+WIyuuiRRRQLYV6HUMmBMHBBmjwGOCDsGFM4O01mfmtNqspOr3Uutr7ASDKJENKyoIAVDEIsBCzyvStoRQwIDDkzJw4s5yxoyASZoECHhmGpfoBGk6EVU5FltmbgFQpb5uTZllrKU5bgu9dizY2TZWFmrmtqanfVzpqVivaw4jZNpXtSvai89Wm21C6tStODq8+CdtasPhqJ07azdVjt2rmp06dG/1f1c7VytVndumtXO+mGvu3fln/kl/8sk00j195P5pppJu8/8nePr0qECkUNZC3d0qRlkoa10Lm/slH+m7Mys4/HVEAABkRsYEPBgOZhumLiJjQaqmXBQZGhEwIIpEFzFxAEBiNwCLDFwIw0bZSg0WgvhgLATF0uCzym6mLLwg5tDHCAo4hwDCQBNGAmjQNFG//uSxOeBmTWjRs2wfMLbNWjVp5bwoyR6SqY2jaRBjBWLzQp1X1MPSqXi8p5g755goR4ocfLwyj6PlVFApSRP2leevHj5DTsUq/M+netDx80vJpns/ZGNWsXnn71rmna38sitley/vp3r6d5JNO4W9/ViEUGdWREIjEqS1les93JdvZkWjPZmU1ryWSDKG5ogOOgIhAY7NsoDYQIwMyMDAisjTZEASqJqohTIhjzWB3Bj2CExPgOGBxqNbAUf0aUBIMMEKTksARqcsHDFxmqqwsGGj0v2YPswV+IPoeJ+Tc/yaK1WH6aKYTYpI/Rtk3TBZD8PwJ58J4+E+E+Rz9FI4lhL3pod4+ME0kWYRgCiMGUxml/PPKqkOU03U0kiqQ2Q+i/SSSP5zvkl6+vPX88k/eLz5/JNK/fd/2N++fzz+fvJJn8nnfeSR/M8mf/ySP5Zp5p3kkvmmlk88sv8kn/88/eTzeb+Waf9qm//leoAIAAIDAUwsQGBAyOEDEQCjJIGMUZYn0y9lwyFjgGBBRFACjhgwEShTkMsgd2WlP6ikMBb+f/7ksTtgdkVp0KtvLXLdDXoAby9OCSlZWY5LWk20OfGgqRhIYjUMmOpeNBTKY/2aQ03R/PXT9EptGMDC7NM/FayzG2jjCdPj+VzA7YS3vWQ+UQr2bq9vu1OW2yqtzmaRTP5Hr2TvppHz6SZ6zzT8zO6bUKV8tUVZNEainmUIxkVm0M9FZclCf36/7txTPUSY+zlZKYwGmb4JqgOYYDBYGfCiDCUskhEm6REosembBpiYOYkABYNTHFBkiDBYZFhhf0bFgBW5JMhDFdmGACSKt9EmKvx1UxWcK4dKNOrRRpXSuXRURo3UXygrGHQrhvq4d5uNXFhHuTt2Whvny7JgcI4z/a0ym1cJRNn+hKtNI0h/ExLNlTabfI5EmK8leItMPUZ3y8/ev5JZVV17z989m8j"+
    "6R8/aVS0P5JOpV/vppn/eTylsIDie+FSAn64nSv4mraIrc4i7SrWPRJqbjlmzKImTxn40fUHGAKJfgzn0DTwKMAglUDksjdt/FEzDAisuwUZDgwEDgqjKSjNY2jyqVgRNy0Qg/EINEfqFK0/nRNk2aL/+5LE4QGV3aFJDbxVg1o1qAG3o2BNGpCnas6lklmfqpDTwmNAm6adpnuuhaNeIp8aJiPkeYz5Nz/yoyV9LKmHr18p2iSeb99PMA4Dh0Oh4fHmdrXe5as6kK5ylYKZFSujEM5JN91kIzJr730dty3poipZUfVclGQiIaNx4/jgzjRsYarssM66gxuABuYiYsJGkG6o3U6EJvBnREhCI3wwY1lF3jIZdBBgaGgYLqrQYUu5MZHAEBspctCJRAaECCDAAMx7cwhMeSsl5ADYJQmjDNM0n5KFNMpSxoepZFQFQYZPSxLwGgvkPDRPBeQ0yTKPo8C+kiQxDJjuU0iGzPS/zNMil6knkfHM9Q1rYky6V712/ldzyPppVJI/eSNC+pHimlX/Ihs0r+WftE8z94/ev5J53ksj6Ty/zTTPHryeeSeWSaV//I+715/5H//nl/eyeV+/nknfST9UYiWQAILqj8ZaEmDgRos8LOA6QA00QBIcyaRO9JNDsTCAJUBGl5gkJcphDuKpct9qqYd0VGZAW7ZMkiM8tSRCaHmHsnaGGSeK//uSxOSBlLG1SA08s4N0NCgVvLz48qCdFMhQ+Bd1chCsdkxQkmUymE2UyHKR9OZA2DKQ08V9SF8G4X08FIbSGNBoPZk28RL1GoxSqkjpHssqlaZ1U/fvFTJ19oPCVUvHjxTv30jz92brtrVpwu2t21nwrnRunzzgJ21Olf2pqdPZX3mfvpZXssr2SSXzzf+eeeWeTz+R7N//++n8vk8vl/8v/7ueSfzTACX2TCLTmTx4YMhguNAqESOrK2dScsASHQxkGHhkLkUDITVpuUwpGRCxyEUwXIa6LVAoRFEQSslI9aPQx+Sl5OpJ0YhyIaX5hErkay8Kx2mpTSa3qPVhon41EqV8rOhRLmBWNTAr3asKaYFDAMBkCIgCHuAGrL2u48TfurcAQB5m78hRDjqAFqVvkB/ZM//e9JFapfqV8778+a1vf+4nx0oBPJiZcYyCGTfpsoyEIIABgAHJ9CASLkIsp1GJkARIgANEaQIwRd6nJAC0a7DbMylL9qcEVW1CFlZE5E5U6i3SyF2IE06TKWMtz9ua7G5rvXb67W0Xc2ijVP/7ksTpgRslo0TN5eXCgxtpBbeaaVGFOE6k6VnNwWa27Zm0TZSWdRZCliSkYZ26Dqq7913xThTgjDqpHOs+LoOtRM6oaN0F0Rj4xGzwHAOc4oAcUnRScAC/owVQIug6TnJJJowbQB14LAe5GCqFJLoXpo0T3OECNChTTTQpIk+9P93f3vSST73Pf+k79N/6Tkkn///97+h/SckiA1KkWNgkYw8zmIIXCMII0hjQq7gsDL7qQhgWJsmHhIqAQ4hUIstkkbjLjO6yJYaDX8kzmuwyGcmdNM4gqSIX1KHhMNSkYkYnGQkINw3QUqmSerMScOQjKjK5GMkpOHdCL4NC4xKAgc0P9llG+4+qnjX11bMZYmCI6gjPYThfCeRLTpavgWQrl0UK6BdFDDGuggjjmm7PhkjnKYrlKzGY5GXZdWdiqqpEXehnuXtaiJOgsItXAKAADDMgwx0yMmCDLZwzYCAo6KhyGqO5jIMgCQAFwwcTgwSDhh9Q4EMHDE9FFo2qdgaMrA1E0lGC0bBEAxaZHyNkAG1UX5ZCfqxMIUmHaYE+P5P/+5LE8wGb4aM+DeExws+y6aWmFvEoQhZ/q8X6ZTaaJmr0LP0fRZIo0Aw+bQpZoGiS9/OmEW8fJtMfo/vUbN5FJLM+VUj9paEKVrUmHSs/5/u+8mmfeabzPn76efvZ5X0/lkfT/zeWd/I8BxsDBDccYBxgYDwH8cGMDxoKA4MHBeCggfGA"+
    "BoIcDHwQw4IDSSQxoIMWETP700wXEhAs4AgUuQYQEpvoJiUNDAQwgJLIAEDAQyFhUvqWdU6U0EhoEhqmwWCW9CwGWAaDiWgnUyMQ2QVxDEwPQbJLeYRpEpfjETYnKIeGAizCMINSWE2zEVT9ViMD1iZqZUCYmOdhHL4sakXp1OTqc+T7aV/jK6/0OmfyKVTzNMz6eRelQ5FM076Z/IxMrzvJ37C1O3rWrZmWXsvnevv2ZliTbznba1DKljlKnnVoWVXMtEJftRP063d3ap7PfqDKDGELEoKGTPrUFSZgYEm2JMMtMNcRBwcgRBTB9hAJkE2mYQCDSyaCSBGLhiEDtkArB4NGaQE6CYRxAQegQAeo0xMSGTo9MI02pJSW//uSxPABmUWtRQ28V4MpNWhVt5a4iSIqZGjETT4c7QqlObA5yeoaGpHMOpSiYodOIuQ6Q+FIUsz5fPN+9fPJjwfSKZ5PK0v0OlUzQ/eSqTys7x698r588ePn8r1rknnf9XyzPpZJvJI9YJnSyFHCRMNG3XrdMHtAuw2ltyUCyAae5y3VBGJqxjqGDho1bQGo4wwzEI6wV4lLEZGDA4waMPaw5jAYmaZpjRFwklke34IEywGgLEJgceBhk9klEexgONxpJVL0JarAvgPppK8bKuP9CS0NIKNWkzQk0iZpp26VjWmiYn+WsgpZoD0PzbNM2EaF2M5Gj1mGFpNt8j5XyO6NQ54q19UyHwqXq/IvdTqZ4XxeaX37x6vSvX6mfrymfTPJpXsz5UzPppO+a5JXvmmlezSM0yImm88z3/tU8zx9O/fPvJ/J3008ssks/8/7z+b/z+X/yTeRj7yfyTf99QQAAARKMBQhMLCjMaYeQS8gqFlukNizriLfUqQ4s+JAcQBaK44DBAIiq1dM9X0SVKIA+J3JIt98OApi/qoTYZSHKf/7ksTsAddFFUQN5eWDbjVoFby8+Ll8nmVZ4qckHnPFUNB5KWZTHYTmcyZzvnlL4OB/Ohrwc7S85fTtMlTKleEggTRpvBp4MH0KBJ6ZEiFTiIgRpn3w9CkdzYmzkMotAzHZUcrl99Hblm/fUP6u/z++O7/83+/fzf0afQP6T/0aSHvQo3dD+96fRdNPipyNCk+B5qBpniJkRpueY95Bw8tKDh8BIRoyxReQBGki5PQLHUdwMHdgvwq1p0UZSqgMh0uVWOw09drfL1T2T0Wgne/i0lrwHF4jB69aJca9YERQHgckMdDAzMIUZwcA0RABGKEOQNB0Hg4Hk/PR+iOB+MYDwfR8H14w9HOmapLyteVlyDEsjMIIYR8WQnq6NauWrY1y5CmKV0EZysWLDuBZHE7NPtx2hB1VjzoyJW5AS5jFsdC6Oy2MrdFVUu87ugY/hsuqDGI0hCMxBzDPkxkZMME07wwiUzJhBG4ueKg5gIAFwdW4FARiYYYOJuum8+dGCQBfyYgIBk4EkGcq7X++KiKY6unTZ2mIm2674xl81/qw+BX/+5LE54GXwaFGzb01AwC0aNWmFyjTdale1Kx07VqvVro4ji4sA7RXw02rn2bpOyZm8WqvVyFIWmULNBXISTF2rT+V/Vj6V/I+knme988evXsykf+WZ8/fd4/887153r2eSSTyPn0s3k/eyeSVKtfay0aqmalanovm2LRZtLnmrqh0U1l4EEIz0jMdLDHQ02B8B40YYWAYmMDCWCmJhqNKi78jBYBTYCsInG0wEmDRAU6eqAs+DIijByxZUgOO5aSgOyRFg+MKkRkC+ahNBeOx/ExH8hIPg0VaaTo0ELNJWD5H4hKEGkPgTYtGdMCfdHD1GgHFMaYXD1HEpTYxTRRZKzTMcl85K3xjNCoVXO160SyyL6GzqpUP3s0j3vXkykmeP36rs1uDvTcoFBW9XVM2+stNL1wr2t27V71kYZWCZqeSTd5M/eTS+R//5e8kn/lm8r7/z/975Znz2eSd/NP55u/l7U//lggAAQI8IQ4FoAZ4AABX4oAXMzQv"+
    "A4K7XCBAAHCRIGuYWBtqs9K+ghtibTOISnKhiGYQ5zZIcbC2NspY//uSxO6BmBWrQg28WUOEtWgVvD2gHgfFA8fDIuUNGYBcsdFY4YNDYqFAwKBWXwYBE+GArhg4GwwByQKq9UY6AQxfjDaaWqyr+kKT0kknPRoX9NGn0+m4iFioxkmOU1TSVKdmfes6IdklWfmVZTM10MmYl0Xlot6K+jEYMgC8nnw0FiexQCVBnDoLLH4CiqkGCKJghgxL6iESksgJBwwLoAMfAw9MYtOBQxfMWFs5QDproBxZGmmgEZyGgGj+HeHcfIaJOz7Pk+A7uTs+D7Pg+ichpn0fYGcCcQ3r7QOpDySEjLUsl4QA0uaSYTBpdMil80U1z7OJWm+brtXHCcBxqxqdq5r6tNFNId17j3Q5DF9DOSBpQ1D+0tPaUwmkz00aX6aTJpJrpg0EymP03zQTaYTZZaw3IlLJkuT/UVyXIlLUV1L5EmWv/qKLLI/r/LV1lLKJdZJSlqX1gEoAxozAIGBjwx/XAxiYUFGGhgEEAaBO0lAyuToVEoG/5e0DLxgQEtdQ6TlqiwIIJUzacHC6rbzdhRNBykqD7HqBuktaFKpkPP/7ksTkAJS5l0zNJLdDbTRoWaeauE7TKnMBeaCAkDL2xkBRytZWIwy8o4lZdmRlNh+hSNP0/DCHw6fszATtmdM3NORjZC3prDXZpV59LtRVbDZyGmD42PQ8yuQgYifNYg6sX/M+9dWbMah45Bb3vlzsL8z0d5w/XOZmQ57AwmTtJ/pr13gabfkWv5QgGrjLQkwIJMsuzVwMYIgAMIYix4VDSZLgoFqkMJYDCDPqfT9GGEj6+6oxCGYQyPSPpE2HDpMjRjAwMe5DlPygLP1WD4V7pMFoWpooUNo0R9n6GATI0Ws0Ws0VeTc/T/P80ZU0jB6zRR4zhmokl5oSyD1IkwEy/fI6V8YD2V8h0yHoap1K+ml/mfSNEkinUj2WR9NLI/kfSvPM+VL+aRTKmeWSWV/M9evJPLPqNmTLI7ga9LaxW1X0HM/pqX6nnkffvP//J5JZpnnkkmk///72Tyyyvf/JNQCQABEgyrEjKpYYWxOMQgw4pA9zMLURtPATor4PYSovDSDrLmVihXlCSo/jHTDGc6cK5hcUNNIXpHm1h+fFImn/+5LE6gOXoU9ELb01S1q1qEW8vPgA0R1UqVBfVVXronYiqiPjlbCak4T+MExlc0yz8JZVP3d1s+XVeWnZ9a3Mdya6vesqVGda32ucqAEUWfgVPMV1oHtBpWIlZeK1Y6t7NvlufZvjyH4JL4QnUhBWvDEALHBQIesZQEBjgYgpVlYTMYCEwGCyzrFRwBmWRiYKBQ8QzHARMzBgcAQ8kh4JpnDyBBIgMECEQhgeHBWQKTHkg4QFCFYSpn9HUDRgVMCk0ylTIYsiHQVToYP5Jx0BUwcgj1J1DpNJEfVDlSsmkq7EqRGC01dyAVSA8GIh39f9pb++gSf9ptEo0s2jo2ztxomz0EbjboRuMKcK7jcaonydCMUDqRiNupQvjGYzROizqgoqONPu+/4pP86dFYp58+fDvAUBgOFRw6f4o4qFB8CfzoqP8UneSdFzpF00f/Dv70T/0kv/+l/+/pf936X6JC/gskhRKsAAAowhdAKbQQFkTqkJDwIEnxVgghVOBWsjQ7AyQIug/SbLytcfB44Fdd0ldQA0JnsMYICmAwKANBss//uSxOaBEzzrTyy9h8vdNGdBzKZ4O0aGZoYfoozA8WRjwurdEmum9DmUpgolSmJqBWteMkiGmQIR+ksLF5xAjk8hiiWQghwQMEADyJHnF2IqU09tG9qn7Z5niRNLC1BMeamRt2TNcgQX6QIKbmrEPcnfKR0vcpMGgQ0qJjFxCMiiEwzjzLwHMQgcDGULCoAgjHBwACCCy9DdKzHswKqMPEAx01Q41YYCGZIXuL4Dx9McCKDHmB0Op4LhpOOBi0i8UdAwaOQj15eC3I8cxHjn"+
    "XwCFDOOQdCGjm5HoaBOhEfjmJESMIkDVCJXwxUMBhBjCaEjJKGWh7SvEmLJDAYXLMTURVeQwRrtDSvIaWBeQxMKxNIUr1chTs/WpreIvzo94mu+nnklmfzdMvP3/fzSyzP3//kfzP197JL5XnnleNEned5NM+mk8s1tYmviTWdx5twPvGYU9MSf7xTU3vvMXbU11AMRj48HDRGZVFmjg5gwiBjMwYDYQgQaYBspiGM5xhA4zxFAHEL9RdHVCNaCHVvEGFpl+GkqeZYy13YEgYSYqzv/7ksTkAZPpoU7MsHVDoLRngc08+FHqHSjywm29LCqSxEtIcrTbVzMjnso80QYjLO6dH4abG8NAlLAmkaS92hR/PWQ8WeVkPxWq9CY6tq2IBw1Rx3T6UN9q5wtitHNrtVvcrOGt01qPr+Jar+sS7eipiSVaFP8BM+1rzUoSH+uP/98abbe//v8Q5SmMqRDHUo0rgObHDHDJAUYkOFgGHkIt6YaCyQ4WDPrOCAxmDPPSPF0gUWkkDiRRFNBnYoIgHFRXyQDvmWBRYssCM6US9sqnKcjartU5bb3yTWQCM4FoHw9NF8RzD3DUBFoaPYey+SYkbTwiEPJKJvw1izaUOLINdD2lpOHtSuN83HavN44DhV58k1dK1CEIVqEtbo/zR6tJihKMTTyaV6/mnlRiYkkR7x69ezPXsve/+eWZ8pZH0z3vp5533eTzzTSzzPpJ5Zu9n/1q3xXP3r533dG3//OM6y154cNTkjDS0wgMT4MDtgcWEQ0EBpZNQBJ5hrgMFMMAgYBOUDAIHJ7k0rOHjT4GQJykCg/h/hLHRoISfyFq5Wn/+5LE5oOWeQtGLeHny30x58G8vXkxTCFCan67Qo/lYqJVJLOpUM78+nXdmmhCFKxXK00UQjjSe/kreP5HyK/fPFQ0qVD1QytUzK+esUzPL+6eMcs7W+976tfLjrDn7bTp5GXr5XnTqaOQTISRiXIGOqBWkEmqn8BXY71zzcszX4hLea/UfyURAI7Jk2MhMQFfj+AjBuzLkQUQMSJLRRVJ8BBE8zLkQxcogTdoFBSpCFhBgiACNrvQVCwwaDpj302wTBKJzQNEgJiGAQ8laNBtkqevhMjRlDUENNtNGGRx1qZUKRUj1qVVGIPWBoGy/Q4sSHCwHweKqLJpMs7jvMo8SiUhlKd6eE0qrfvFVPIqVMHgQcLonEaM+kfPkzkyJ5Cie7uISFJAgFCFEkiT6SAl6SAinnsQpCIXEAl4u5GkmgciQIkkCb//0vl3FJeMq62573fspqJ1lK+P8Nkm0495FRAAK2phomYMMmM8oYyhYGRqGiaDisIIhsv0XuMPDh4cTHC4eVjKbA8HfJAMHKlQLcsRkAQEF9I02z+r3TGXmvV///uSxOOBlZ2jSA28c8NitKhVp6aqkPXg1Q6uho6UO5HD2XmlfQ4j0OQxpXuhq/+hjS0kkaGhpaF9e6/0NXiSr5IUNQ9oQ3ryGNC/17r3Qxp6HO3TU6Vnd9qa3audK79qamv9/K8lmfzyf9Nox/M/fvHnlkm8owIBgYIcBGBgQw+CjxgfHwUYHGBAuBfx8AgOCwcEBAI4w6DAwFyACMkwSZRBg5/GRIxwDMCD09w4bZ+XwTFAAQi2RAooEl7E+GdJ7Sl5kBr8QYtIiCGDuW6okKKFfJy+HE/fn0frs/x8q5GFoTlNlyR59SOnBLJi19tujKblEfKGmUWI9VG7cGtRq0v9leu96dNUBGhMUmJhQpKEXzTSBZNCTpHzBX5A7UjB017EXEz0AIJI+geI3oEjjzyaSJ/RpO2utNzb4tx3etk7X09SmTV9pi2K7fDWAieq6roWfiEATMA0LEaCU0SEBX0Iyky4kLmkuRpCnaCg6YimACQhc+YkiGiE7ys2pgjfACXCCSDQQCARhMUuYARhACWkvJeJgBURaaEnJQmDAEwMdP/7ksTnAZhlo0StvFeC9qlpJbemodGMQxGD1jGIfKYUxPie"+
    "KRTKUn6pI5VE+NhDXpYztJwOkBNfvCcoaeL5DFOZL5UKk+2lVvz5VSHoYvTIevqZMIahiplVL+SWc/55JVd/2R+zsL+eV52Z5I+ezdknmk/8bPl2DSrNNLD+7L76wYSQW85FO6pSuuzqiGWXBQgwlmDBaMBAwHBkxDCAXpRGF0uhGAhEAhGCIOMGhAZFgkIgQCDEQRWiTBtu67QEBSQGpcMvQ6DQEMBgZaFKHud6S8OxHo0YKIfIlEB3GijCWGgiUdKbSMDUEv6lUphGyq3kqHzGwQJDJ5TueTKkyhwKdVLy+dhlzqg+UNPpVKWdUvZnj6dUKlDZl5eeSvZH03Y5Jf3Us3mLJBC+ovl/kQcpZEtXKv+WmPX3BLhszO7bra/3O2089pfWx97d5z4zY2brdmx3dUuIdCUAzABMxMZBQeaGtBpAKngAa3oBQX4WghGvszSFhmyQXYFjghpEIuQQALAaAVOvgLzdQhOgsnEcYHgeZOHRxHGcQ91cbxORXGv/+5LE7QOZBRtCLenlyyW0qIXHmrE3lccBOh5kccTWTo4XZwKxqa1e1nG1D3NwO5WnErD7aiZdXH8JEIEaKvH5xWmkWrtCOmVcmnr56+TUk3nnneeVNvJZ3z1+/klezPJ+0yT9/PNO/nnl7/v/5Z3ksr5yberGy1LY3Wnw03tmudazTN/rOmu9P8bzXfzjefv93nVr7vn6z/vtj//ygVpMGKaoKgzF8QFJRbSaMaMBQQt010GBH6vER2PLEYaoG/UqgN80mnRZ+ghTWljrRmWvrK2h0tMsRGS1CPkQ6j2CQ6HEZ2Pi8wHyiHbzO+lKyVFxmSy7xuJZhdC0pGF0RdQ6eZpuzlSjaIdb+uiO1g9oZhFkyh59uzN7XcUFeq9PH4jaYdGhx6x3z/pLqRMWuC/Pb+Rz31OpdXciSv3mqBevQXgqMYDEeMRjEBmUK2PLMwEUTAQDBAZLRuSChGIAG1cxSCgQOAUI0yQ5Bh4S5CpTEMdQcYCASGz/NXEI0NEyh4g4IuWCEqIv+/8kTNQwZKhihimchxJV4IwhgipJyRoaWRJB//uSxOqBmgWtQi3h5cKQNSmhpg7pFyyEZJOLiWAsJPkPA2E/FaFcTw2wXpPGknorR6h6S7Oy6l75dhtGyPS1GxyFHH3ZOXTpXn0rjca1e6Vyt6s7WrGvu2t0rla7a+rHXVyuVvVjs/EIdq521OnbWmmr90/7yZTKubzvp53kvezPpJ3kj7yz+fzP//////J//PL5P/5fNJJ+88r+ebyShGEFhc88otgG45hCQXEl7B4OWieAAhH0AxQwRULgjBE0BwYLRJZwp0xQsA35dQQgkWy+NJArOGCxt82aNcX88Sn5dK4AXLfvM2gx05Z9BfeJ9ZTRzDlNTcljrc4y6zT2zheMiRZEX1ChWaKjCybExoi0nKDFDTGKuVZi5zXLo3JrStcW4hRfH7c47Sj/aqj2bb/s9lr587e5tCjbmikohCpGaCZWI6z0qZMX5fPnZlP+le3w9TIoCCoKCouEVAMvhgKiYiBYkQqEGgMSGACBKdRECjGgmLeiQJIjQW8AQwbM2pfpFQvuEKTkIFCOSH8ao24LtWeis2np0l9E5fo1lxhtUv/7ksT2gd1Frz4OYe8C0TSo1aYPmGG40K7U5F30bZm1jbc/Xa2dtFOG40ZdR8lLnTUvZ0pyst16NnXq5ZzRuu6zrOjRPkzh1YxGHwfD/+ijEaoQFAUVh3ik8KDoDgIeQvDnR9z3I39Gl03d6B6f7v3973Oe7ppppoX/uTRvck5/em5LpdLoe5JJyTnvSRPd/03f//pf///uT73Iuk6AApk2xjQSTBk+QO0GDEkyVBC/JACL4I/UBKOaoIAZhAocRYIiKwdDoWWgRRdgi0isQqnBr6szgKWOlA9w+Ds6HBDBEewTRGcZ6LBxOTh8e+SjiOdMIaVVQ1UByi+6HTdQy8g3QC5wfUshGKHdFYp/RVV+NdN0EtZvZ2ud"+
    "BHRlvMpySexDVzkzlZ6tt/a/NJd9aoqLIGj86QuXUi68O74o1Kx3pW3Le3Iy1gyEwviqAESmBEEAoRNhOwGAkpaf4iKxKML3U8Coo2CdDt8ZSCNEtwsgvqwpl4CwCsIdS6abSmKN6OLCB6H0w9D8E4mXwdxLkQiOPUYxoEqRhhkMmEmNEj++fG3/+5LE7YGawa9ADmExwrq06WGmDvC0vp+FcbCGIeWBUkIkL6qS+tJlHwqnhkqs+Hh5KRoVCHni/aX6kVEiq/TT9TPVVM8funrH38skjVM9l8ss75/MwtUz+WeaaaaX+HNa2bZxSuu2/XpvWPS+9a3n51nN//9Vx2+iwzH8VOqhunBbUY/x8CARcC4mNCa5RWLBRykYGBRZu6iYW/UqWAMDBltrpTPQ2Q5ItRNbb/pGPKyeKNCf5q7+CkpoK8SxLCsXrBKLIoEwqRr4CwLxWViyVxsWCpEN1y8sSVoV8KESC73AmJwSF3OEAIIA8hRITiZAkk5A5ND3ogKFYqFR0VANzn70DkaJEjd/Gd+DrxZFTPZ6dtN3v82UX/P864mRvIUaJ6HvT6NGTPe7/po+i7z6fRHkkaPokDkfSST/QvQ/ppdNxxFViAADDgEMMJAiYEMovTVwkZSBLU1jRYEFHrXJoEtRqAzTFOy5pOKCoRoZyoNC5C71MWLXxJBTRLTx6EQFqfkoTAwguzQeGKiyWowYUz8xUSjDQRD+UxHskileqYel//uSxPGBmM1tQi3h5cr7NGlptiaZSmGqHxhvkOXkNVPUpSqU+JkOeCUQlXKxMK5XdWIxGEufo+dMpg4TdVndOz5duu1tTpra1a1K8/Hf7x+9n80zyaVn/amaX+e9v/O8m//kfPHks0vln/mfeXzTvH0j3yKuSfyPX76Wb+V9+/fP538s/Xpu+feaWS0kwjQw0gLxAEmJDoDYwgLXaQEAQDlyVLE7i+6zyJOAQUEGACGyIZCAldpCCnCKEvFuTESjABTWRG05F2tnbKWTbmRFhCqBNuNBQ0ay24IrUSja70JinK7xJdt4y3Ftow2ag9uC7Gy0LOFKllxp1KBnKnboxl1XxVyvlfTqOtGnzdZTqgonx+gdWMUTO43RRoVHRQKAHFHPnzqYHAuBySSYKIHIEXS6fc5EiSel39/cmkkkIefciOIXEyT0RJyBLkz+hPpn0ydAiTbaqW7cmsX8tv+62W7mu3/ftKp7OxGkiQHBh9eIWGBawPqxEnGkCfaUIMBIMomqGgQWpAwQdK8vsypPd229VetJ/1I3U8UqgUHiwAA9FP/7ksT1AZqtpUTN5eXLebUoBbymOJcViqWyuJBWjEMSBJKYlIIFo0IIjo9Pj0TkOUIyOjFdGC45DsGp0Jw7A+Pa4d0Z+HZ2hQQA1HUfjBIQ0V6z+artYp07FX3v+oeIvrM6xso1i+OGCKJfDKM5jXoz5a7N5/22MpdlLmXtZT5PGBWVDOLWu6mRHe0oey6sCnaFphgOY+JlyiDyMTADDD0z0HLAmreCQAVDQsDAoNCxUYwSmJDwKARUlBIOFgZnauDDQxBKgsm+LAJhokrl12cL9KwZfytq/18lyXVjdEvl8F8up6u2cxmjdFnFAzl1XVfBfLOqB02dPkp26NAv2MujGqBcz50bB2aKhg1mr7P2BIqFArAkVHw4AwNvSS6Dv4cd0AMJoUg8gcLB53egemm8SpdAmgQJOR96BL9yJLpvSSc+feYfGDtpl1VJxjvVWNf+u67ucnbtPtjUJyhYuhAAeFBgkLbUcyA54WoLnNIVqRvXSsC3NnRAJHQq7UyEf2QuO3BKtN9SasbZWYu+nNDAOiocKxsXuRU+XNzmZKCwrFb/+5DE4YOWbadILTB1wzE1qEG0n9B4LlRsDxwMxgLmYngcDMhWH5myoudsNoAmHqUaBDVGIf7q9NlmdcIw+hcgD6R9N6BEhICVEh7nJvJUKSaP9JCmiPP5GjT/2df7PTMncip1SPPJS5ea/yHM"+
    "ivz/lnD5nN/zo6JAlBw0YEOjIkaaeDZYYarA2MG5FaTNE2S4CA4CBGaOboSTAhnLhgUJmAMMGRg4dUYGHLSAa5HlH9yEwJcSjpNhgA/EIF8fyvQtXK90fiFCkmkryYoQKWmkKTavH27V6uNF2mEcYphgTZKUYFyYs5poklz168nNGR+8R0079pLEhyoPB95++fPPN/MqZnsjyVeX5p5/Kr3bWcasdd01/qxWOv2prd9qdOnTqWZ+zTd5M8n8neSS+bvpJpJv+/llkneeaZ5PLL/NJ55PLJL/5PL5p3r3zyebzd5LCAAALGBEgqHgYPMPrwzhHjIy4gEQKOAZg4UYMFs6bcwUNAJcEDBAJFYyJBZWCLsEQIBQdINHUsAyaB+FofqZHKh4agKJDCPCjHOh46Qtmgf/+5LE54GUuadMrSR102S2KFm8vLgqGq9Wuy9K8JYri8Ov+XUurt13Y9A9fON26F+rSdm8bh8K4V04VY768h5I+vryHklXmlpX17oZ+eFQqFYrOis4eFRxNz0kCDonOEXRIBI9/4fRJJJoU+hQn3ucie5MmRcj6MgQkb0Lu9znojyB3ScjyRYwcwtuZ/tz8fhWtj42bupGau4HciePAgEAQn0+ghpwYEkg+WVCwK0MsvBL+uoowDQhW4OJxokGhJryai+HIYKmujMz4aFkxmLFw1ehBNhWjgQgY4/DyRaaYVexK9XcpB+K5NHAaLArHFApAmiubMGQb1S/LpXHC4oecK5cGpoOFRtzgbFIpyzgIFcP8VhY6fNPjqgsgXYYc1Z1Ocve0z8pdq83J+5yuE+9EnqIHoD7rpy/zpA+kAIr4C6ye/770F2sfQ/orVPJgoAAAauSmyBpnpKZtdnLgJjBWdYBpPIVuQCSQSQzgLpnJuZjIWfIZUjkFyI8FBgg0sAiwKtpACGMJjK2pvgP4JxqHabgCArVeK6Tg3zea1YbxOh7//uSxO6BmwWnQs29M4LGIykVt6ajE5OM4jcHirT6V5u8+zeOFXE4VquahYCOPhXcTR0OIcYm5MR/n4hSaakKVjtMn61K508fJt4+RZjP0ai5nyOev3infyyTtHfvHk/nlfyP387S8kkfv5Jnnnkmevp33nfyeXv/3ksv73+abzd9/P55372b+SWX+eX/+X////95/J/M8/6r8k3ejVgAjCzxrCAnuMseUpEABeKKRc0Ag2LmMGGQPiSNFgAkCZujgykueTBBGRU3MYCZeNEmULWgKQxB6hJUfKJKjSBvxjyo6d8aRjIslpgksEmeoheQ82SPkMSZefP16eZDDsfrxOn5lqdSGQ9Pkvz1TH0eUiHl9VZ5vpnryRUyqZDJ5FPLK87+RrfSsss8/fzSTvfM9mnknezSu/K8kmlebxamlZncIoapSrZUf7TpS7O0mqK/lp8tqEWPkxH4VQw/MMDAUfCvAbaJCh4guKiaCphoaypBpf5g4kQj4XB03zEhNG5i7CUG3XLAOgomIv0LACCYiA6JJN1l8s4o1b/IAZ8IxRUcav/7ksTwAdtFsUCt5eXC9DQogaeWuYFYfPONrHa649x3dXuz7JyTknauVpOzd58DeHCcQ3TcPknB/ExH2mwjSFpkP9r6ZdKw/UxKjJkQ8fzPE13z00J0dNPJO0qtoQ6dU+eafvf303mffy99K/fTSzve+k5jn7FnMgTZ18oKZkdDkLdKXI6u5fIh1Uy9rmRmSNDo+ODtZXEo+JA6s5YiAcQDwcECCaaDaOq1QcLtNSRWMAhqNmAhjnK/c4gAY405XiX0yj0y1YNR3Nkr8P05Dvw/yjfXFte5C4tIMFADBUrMBgPC4aPBcvAwNANIHZH+DxaQO4PKDAJjKClFopQkCnhrtUM5AXEAfT7kaA8KEAcQuOk70KJyJESdF00ZwncmkkjTd0fY8z06QCDidAgQvQIH9AhScm9LoU/0H6q7yUuhO1/y1RfsZVhmF4gaBAAAWJSESMMEjAbQ34AMNMUFTHeCwwok"+
    "Y45cpXQoMWKjZHTcBTAIAX4LBptgoAMkVvTiUQBD6R74oLKw4leG6boJg3j5OA4R7BsK9XDzHaTg4Teaz7b/+5LE6oGY9bFCDby5Qtw1aVm0izGzfdE6OJXH2casalefCuN0+izVxvHwWQ3QzCdGgPk0z+NBWH+rFarh8IUrEyhEz1EIlEyPJZPNO8lREz+Z4vKafvns80kk0zyXvO0fyvHkvevZpn3nm/m7+Wbzd5P+8/mfPpe873+Sf//zSSTebzP/PJ//L//PN5pP/5f+vv5P30qCeYBKAID3DqgkYKSQCQJl0ExysIMJAiwBqamdFiDBaMyMIJhALhgkDo4jQiMgSeZMMhgmWQQbS5U+gkZQXPJgWDV3ArzDMYgRhmkPWjkwaMwgciYeiTpkwjqQ16Y78FlKQ9Vr6nVSH9Vnny+CgXxWHmeROZ1UZfnQ4ZXMhTvHz9THn1OqHz3qtTPXkkz5iRMqteO/51a/eNbO+kanzV3//eyP5J3/btVzvhTO6Qt5kmJfIymZHyKR1q7sh7F068t+7yNwAJUxMNIBgzATNJwQWKhgYYyJmGjIqAAglBACmOmOFioxkqMePTAR8yQTTbfKNmJg4YSgoOFgIiDS5JENJvIKPiCQ0WABUA+h//uSxPGB2t2zQq3l5cMWNShVt5bwU6X666uk41bkx1EHWoXQZ2kg6KCV83TVufA4ycq3hJzgHurFebxuG61CXPsszgOMcJpEzP0fx+oSPxMD4Ju1n+6TauQvvnr98mOmn8qNTT9MPn079emfSTP1W8eTyvZu/eyPFI+fyzv55Xvl/mfzd+xhijYdugiDUMHTOtFSplqqqzGo2tUTU1l0POsqL4TixaWQwCExw5gF8k2qAgwoBAjJadQBdasi+0mkUkAA4CVO+T/vMqVny3YhE4g4N9/YqBETECSkKl4IAmORidGZzFAuiLC9cUlkMltBK0RVXxFQpQxlSJbAuAkvQFhYEqGASIypFMSyFGjldJyvhgXSuXwwLIHc7ORX/85TXYV8ayCYlsxlWNatjgmKKY5gmBR7Tmxcud7KwyREladysjqjolXZnnV0MiF7suZ6wtswGRdCMACJlFWCpIkJAoAiIag0YCBohBREywABI0RmYAamJWLINJ2pjt3QJKakwwjkhCFxpTJdrZi0C0IHuQcm0pqMgUDQe2eDoMg5GIhNCv/7ksTpgZsJr0ANvVsCrrTppaYWuCNMhqZNl8mzGU5sD1jlU5PXg9DQp0OUxYn6mPlpMtDTwJxNMpmiVefP53yHoe9VKlnVKrePV5peP+/lYX8zt6wM7HM+lfST/vu9nnmf/vJH76eWead9m9ctapO6kO5yvZgm8p0DWRmQi/nfQ7U6aOyNP50kkDQaQGtERBhZwzA3EwsrAzYwxMLkCO7kILt+AbGy4IgXOGpCdm+YSNjG0LuTwJigkQjaVmUzcolhio8xiGm2QBMo00CUTkN5iiSGyaBgmk9fI0lqHP5FMpDGQx+OoTFUEOftL9TKlDXynQw7zyU76Q+Jjyfl9eIdPOq5l952mdTzTd80vp5HT169evu9n83mkd+aWSd3NNJK/nlmnnez4pjedtju7e32+aX1q9L038/bfm99U3uuffPbv/95/v66+/XPxi+t3rnX0vYlqkIAAAARhYrDjIHApiR4HgRCRnk6aQapTCJImhAE+5jjmPaYY4gNT4T7R8T6LiDTCiQFDVOgFLAaPSiipj9D8TCEctRSD+HwrRdnZaL/+5LE7gOY2atEDby5QyI1KIW8PLgQTdCGo0HSZ5oC9akJPxqVjWmkwPhnRhRIxEvDFfTGIKTOYvJVOiJ3ibMed6YymUs71+/nevVXKrVYrWpMq5qQlXH4mf015Xk3nm76do/f969l72Z++ey+XzyeWV/NPM/k7V53sksz57JNPN5pe+fz+aZ/N5u8YZn3k7x7N3383/fySyS+ZqkfSTNUEoULSGQLJSxQFswiHkggRn5MqgWTpFyu"+
    "qomowWTQ4Q6i+3CHIy57To5QtrDbTGn5PpGY7uch19ZK/8M0VHlRzeLAev7QzPyQHdqi2A8NlThYYKFgscFVCrAqEx/JjiggAOjGtnhHVdBBa5bcoal5Vj1/8+Z9chck5AnyB6SSfSQPRvQeq8O7tQu0p1cxWCbPetW+lLm/7bZK+p21EBRXQ/VCAAAASEaBzXQNUgM6jEwIxIzMvGQgnGiYhJhgkwh0aQZMcWZxBMAIVzdNGmaByCuNUoNDNdNmUGEIZWGHNjBoGtR9S8fUaaEI6TCsUZfVZj8RhMiej9P4H8J+EwTcfo+z//uSxOyBmtWnRS3l5cKDNWmlpJdgQH8abpMC/Vo/kUiAohtgTJLg4DDMAetHj1GmHwKVIizAOFWiuDvV7Wrz5Ps+ydKwsjfV6YP48VOp52meed8vvp/PO8nfyvpnauN1Wn2rlarerHTUrzfV7t0To3Vc7NxqV3lfskrx+9lnkans80kkr+R4yyzS/yME0z+V7I/lfyS9/5pXr7zvv//5pfI9mYf30z6Xzf9hAIOYIGBBOJGJDAAIEQ3Kw0RhjAi0yfBECv05QFA0VCESo25gIIL6NwQ+bVAgnQ3KNp1xiN0RfldkZbRZzbNo2T23jEZoWpXOzZF/zaai7K5razbdF3dtZdu7Vztq7W7J2r1Yb5vq4eBuulY7azid93+rFcrHXdO3Suddr7U67X+1vZfP5Zv+BAgECBQODBggWBePxuAYPgoBgYADjA/HBgEeDx40YeDgH//4OOCxwfBKCAADQgogY8CLEDA2BZwsYOJgwA0lGtOBSjpeEBKUApaAtRRuIqRdKkJJJ3KatDyom2UYIQDDYQRwHMQyKUS4gYiNSkBclP/7ksT3AZ7htUEt5enCwbZpIbeLIGRmqHI2JSpH2o/sOCNPfDBOYF8SkIQhOQtBE1EuSwPQ+Lx2PDzVYLprUSfW6QrLl0ERUWD+uOozmEygXLI4T1DjWxrYoURyviWzGexoSyKGG/bNyljcJOlTOFPjW7k8CQ4SZSgyVaU37W/5jFgzielEeRnq8ZOamMDJgtgc4CAAmGRwaGAhALAyWAxAmYICEAaZCQUZkIwJLwQNBQTLJgAFItkBSCQiaX7L7hVTcC/KzgEtt13rsbkWSbis1OovzGI03KibdZCE+hToTmbiis2ducb+hbi2dt/XY3JZj5xqN0TprKonToFOmcxhXMZonRjTq0UbTbjcZoHzfH6Cgo4zGRQcPH+BB4+Kzh9yaMOIgO6JLoE0nOQvd0uk8OvRpI+mn0vz5qi2flbN1KV1GsqoHvks7eJbCUVHY/ILNeHyT57D+c/U8j7av/oeh/c+CoQcAjSgkXAPIBCCHYHB1mMlKw40PRQWiDBRizhdBQ1GZVJpV1Cpug8FGAzlwEtZs7T0OY0HdiLNniTLJM//+5LE6YGXBa9KzTB1y3K2qAG8JjjrtuXEYo7UUgyIKaS5fbbtzlsC3blNAzZ5Y/NC3z9tDooITwTj9GDFEZC1DiPxzOlp6YnR2jxOkSJqfXMmmIfWQvuiSIVUPKIdyU1A9TOAzww2fSRDCGcJE24rGXMZiKonnnCcSpvNr9VvX9v044+fPJ3BvjYD4DCcwwjBgYYmTg9gMJLAcimGhLNTCCZNkDHjABweGEomdB5A9jM2YCBoOa5ANEomRGEBkCxAJHgKNWgZWp21j8C8dCbCfuyZGiPw0kLLI0Ws/XR+q5MC8NBMD+NB0Lo7Ro2UeKWaCbMELUm53iZJWbaMNKYehMzItNPX8z8jlVI/L52lpViE9C2tNH+1q13Ihb7vZu+fSfoa0L6Gof19DmjtDS0NKHNHQ5o6+0L7QrGvm8ff6vVvVp8E77vq9qN1qdtXav3Un/mefzeWSST9/5ZP/J////+1+b/vvP+9gAAApAZiYQqkqYuaLbUo1chYHcQaRnYPKkxwuIVKoGj+zdnC02YPK1pdK5mBMwX6/bOxzgRD+hIR//uSxOWClllZRg0w"+
    "fIt9NmhZvD0oRPFpyOg/TEYLIkcjgP5wfxkTVFt705hdFXkZmmQyfUTERKMaISK5dunuiVzZLiWifIHVi2TteujjQt9Ja8zvf0lK7oFBTuRLkVyOU1CGZ1QsaVGkZ7VVOHC3SHuMjhmMG46NjI7/jcaOqBQapBmZmZGboyGE7Zkw6IScwkzSNYMYZIMTLgJNiAc3MklEZQMazJyzCTfdAW5aPapU+0fhAEIRmrgJIPtXNSvCXk3P4f6bH81oWhJNVemR9potHSEpo/Gtrax8u3Z/k0RnRBoIk0HxhkuNNGvx6BSDDRJHJqYgCOlRaYQ+VeaEOMcgcsj1UH/1amUw1K5NK1CkKmfvHs79NS99N538j988l7949/eyzyyTzdllkf+R538kkksne+T/yzv5/LNJ++kknk797/N/3v/m8ss/k/7+b/un38j+R5/LEAAAEGBmKmxi4aYRQhh+CCUskDgwuWCREuaCAJuhc4EhLko4hcQMCCV2QOg0JDRhIEpsi2tZAigSS0U3JeaQejTemEme8MAwZv/7ksTjAZSxn0zNMLWDXbZoRby8uJEejEUS15MiiXPUSm3pP5lWvmA9fiilIEYqp6mfTP0OX1OqzuUqnPI7lPz4U0sj9oX553iqVaGqdVPVP1/v300zLM9lfzTyv5ZJXv76fvZ5Jmd9JL5P5NZprTQwGBSwiALEDQ0wSC7mQGZjWPYhKzOPJ7btej2eh00HOeOqNQODIUFRowrNCPcxQfMLEQSMFgWMCAwwaU7BQKCjMQoAVPysfLA+IBjxEMQ8Y6JkgcVDEIGWFuQrErEmahs/sk9kwICChq4oUxWcOs66nLlwaNCVjgxTlThVdyfVUchynK9yfcv1VVVWnP60tSTZpJ7/ScvypGM0cbkzMEIxMzJECyEHqMbISEhSZIUmaGHSGiDkxMkZmZGMmCEjQjGJfHDFMwwyUinK9ZJVWCSshgjWr06nbqpQu7bJ526FZLl/yUPEaHO7KRXN2Pm/FvzonFclbmXGmDBACuJ3kE5MuBIx0wAEU+X1aasMg6YMEhGWdb9ayCUvvSFoSUQXSBxolNJklSZeB4Rj4TMh5oj1kvP/+5LE6wGYwZ9Gzby1w0QqaAG8MflN6jHqoRireGOyI1hQpWvJlQp1M8XifSmKOQxlKqVMhj1pXidqloUirVU7IcT9MoVAy5XvrNt7pXv3rxfaZ5e+fzeSZ67nau8DMGGZUGYFgjIxS5mi1HMS59cekC2uh+wKbjBovLggYGFxtG0C0YBMJxED8YPyiMNGjJSUyUTIB8XIwQAGGhKCQeGUCAYDFn4HTFGiIwA8U+kinCglSRQWBQcrpnaY6/VbgwZCwN5uAeB2H2PEE+fIsA9z5NxWn0bhwHAfJOhYjfN0+jgdDtPsnZ9OzhVxODeV6vajdPpWq90rz7VxotR/Jt2rWtWK0mrtCmpWKx7LMi5XnRj+Z+0vnr58/fq128eSTTzeZq5FXIEeQL4KsBEyS+V/m2+24a3Hh53iKAW/u4dnbbm9m5XXyGaYy/E53uti28x/OYyeb+SKJ/k1qjKToSEguBLWDScwIQBQ0WhJhAEjTLyQCLnLVJkULiybQjFgwGEgRs6Ww0CIJwQEF92/pVMWypjj0PiHSj1EtEmGC9eGAJKj//uSxOYDlqVNRg08c8s8NqiFt5qw0YiiUItFD2GER6IRCIMBSSocQ9TP2mRVD3XyxP3iGqudVyvicnyqz4U6qQ94fa89Vch8qpSSdfUirQ6ead4hq93nlfs/na5Wd86fyyM080k8k7+d337XLJPK+26174V0HGRjFQVbIczzjUdlPLdqtc+iM9GVe20k2gtJQMg3F+ZaELi5MpEqIJkwIEBIaEQuNArKlNi0DZi5xjYgARdG9sympYFEby/JioHfQYJQiAmELRWqnmMUl5L534eDGR8ppEsNMwiXksnRJpmAaT6UKhGL5DUMNlVyyocqOp5THJ+vncvvENX1MZDS/mVE"+
    "iHSytB8qZUzP15/Ip3k883eeaeRhfNcjK+RrA+Z3buaX9/Mxv38zX5PM9dvH76V+1apmipYoarhIqnLqlyMTcxjFK5LWq6VW3tW+qca66AE4XHUVCAABFmsPGDGgpeI7QbSGCCd4BIkpBagkZboxQs8IiIWRhi8wZEaDqIpiGMBkhBNpO0SDkMIaJOigexLQdM78xiPlNM0yXTzzPTANGf/7ksTqA9jdr0QNvLXLAjVogbeWuMjjQlTJLSWJg6uh0xtdfQxUyP5nqmkUyHqp+qWgkr8v6pfPH71UP5EP7RIqVW8fvZlIrlZ+cTUrzidO1erHatViuV/VzWrXOQHDz+//p9znJOR+535oUKJEjEqbnoXvTRPSeHkSb0PTSf3J9NEm/9zn9yXe/pOS/ei/7+g/4sj/pYMGCAU3RmMGIMRwIwwgJLFLisLLANliqqPLlAYcmwBjRCDKwwyDfgCAkBtAgKGQ6FE1A/iAlqPo/TTa3Y/h/mgrjSLRXK5NK92fhoC+TJpFkP8/lYrz/VxM1cWiaP6cfsjx6/R3mfTzT9Gomd+YCaRfezIYqXqkf+eeZ+xSss3VrIy0c3DecU3tw9cVDylZDvUXJV+XM7UJMyeopP+ZPV08G36O/R6ZGhFzI7W+0pCJ3PwXg8YqAIKsZCMtuGOxYnDTRgCDCAQHFoNCDAyehRrTZMOIQIMjQcgPSUR+YMk2gEHjIvmWAdToj2gdZHBqQhY5l4IgdA6Fa6Dmay6K4u4cnHsh46kMQ5oQ1eH/+5LE7IGZ5aFGzT0zysu2aRWnjnjR/x7oe0r6+SRpJOB9X15eQ5eQwkyHlo0ElJEvob2p0bosas6vVro32trN44FcrWtWK0/ybtbW7a2t3L3739Ezyy/oUkQjD6T00aJ6ASoEHQ/ponJ9C9yA65E9Gh739NxxPpIkDnu6Egd00SXQo0LkDkH/c5JE93RJpJpoE0aPoHo/+cPfnSAAQKmQEKATcQfAwkAQiEDpjQovaXraHKgIFJAgBHM5GBBfFQJRZTsOKQEWpQFOq+bFWcMEPAIGByhHRgDcVjyHiEBAyOQ6MB+WHooHcxMUwNbJEMico4GCkLTIxQykYE3eRhMJaErKSZWnVlI38vGBEMVSX017xL1w+Sv16xDr9aGGZS6WTOI1OwXvBUQsFkfRgpYVBYIAAAQqGIbuq+ZoEcgutMNeUU+0zP+MeDO5XtVD8GP+FVUIAAGPGwCGjKRALVyXCCxNgxoTfFAlo02k7iwkERTuNiCaYkcvonejaN2U0QTLTTEbuXRLkp5jETL8xyWpuYwEwSslk5LJujSXkuNEx3iJ//uSxPIAG6GzRM29M8LdNqkVpg6w5HPJjaQ589VCoQ42EOMRoMUv7SRxADxPpfKFeXpzyXl/vjxUz1pfH2q1Opp5ZUOfP372VUK2R/PM/an8z2aR/JI/knePJe9l8snmkYJ5pzZ4GwOKHjb0TZgcQbACnCA9opF+oq9I6p6RYAhAMAgYWA5mBnUNNhgYGBCSGIaHcsDNA5hAej+a8xrRnEmXBQCP0DjDNGBgQEGMc0zDRkNqj8ETDVEJA1gNUfI/D8JqKQPtqP12WToMMJeWhMRd1aaYOcbbs0BPhN0wPxWtQ2D8KNFIlEjYfmiYYpYpBgkqJaPSixJh6EYYjxFzJkcqmJ+hhPlXPMp2lSD7VrtC3TtXE2VyEoQ8RD4w3719J53rRM9metKlmQ+aVp6nk8r9keefvmp68l8k03l/eySSzyy+Z5O7k8zx8///83fSzzS99/5Hn8vllnn/72SWT/piZr/71QQAALHzMgiYcYOwTaVtiwRAwvS4DhP88kWJSYUL3wAPXOqV4xUEvlMJoLQh6kPI7DIJyeJ8KScnC88Jy//7ksTuAZcRFUSt4eXDnDaoIby8uNeoavz8735fX8sx2KpTvEMXlWq3jyZoQ1+eMqrXzzelIfDxDCevJZH6knVM0rHLK8VzN5GHvp+snyBRZd1OQ2bu"+
    "7sN63vrds+Copfz0VhO/3KVx5JHTL7Pa19Opre3e8numEAL+EgYpCAmIgcCax4wQYGZgwwySANwM5GaG5TA0lDsyGTDdTB5gG4QDmEmBRowNDo/GMsXAYOVuoDUl0KH4PgMMUsX7UGEA4GmhZ+j7NMfaEmgfxZIWGEPwtCbJo0kIF0PwTQ0DSH8DlNmUEOFqRCPNgOAwjbGSHYjiXmymCVkqfEvJSpVK+LBIh5YniGqo8JlQ8Jwh80707jwJwqFW8XjyaZWh+/lU0s/nnfvWl/3kj9o7tmes/RczqV1JO8ZO8YJpn80r6aXyyTebvvJP5Z33876TtTzvJJZ5/55pv5pZ++fS/z+Sb9+6lQQAAFwY04GDD8VSA0tFBMEBpEHEQaYADMVLjFyV+ChiYakGGAwWEk32cly1cggNC4CFgELA7r0JEBpIULokQ0n/+5LE5IHUQQ1KrTzR25s1p8G8vLjA+aufODn01K8jzcdKxqOM+1aOwJScLtWE5NxrPpWHyfSvOId5OXZwHCrlaTUmo4XR/q1XK8fqEK1qdptrTKta1d3yZ80795P0W+nMd9LJ5nz5SeV/M/Vf44wFBAh/gMGPHBcHg4GCHBjAUBBQGAA+C997qlDavuferH/RMngABgYjGcBQ4YDAEWBgbDAIBozRdajfAYVXapktEkDAuOITiQKU6YQ2cHAo0HFyEFGWliDLI4KhMktOtMjATSNJa0IweosSMOtUKQ0BgDzLu1oprMBmTY9JiF1Vhooxg7UYvVqYRaLZlbKfpMkbO6ZXpxPVYhHP5xSTm35yr3F2sK8momX+CgxAOAyBBallgMipUqfbW7sxJCqjkt3mpym+3sOB473k03hvcTru/0jyiySiKlF/l8v//rK//Uv8olyuV/+8X+WqQAAABAzECgZC29BYAgRRbBQywovkAhBAjARZ8w0DGQgwwQMaDQSBsuWgCAJBVMcSBkcGzp5p4rXZaJgYYxU0S6U0DCJajjGJ//uSxOaBmB2zRK28V0MNNmjJt5pwYi0YjXxpmgaKbNqd8miAP1SpXkyHDkLGpp5OPS8PA7e0IZM+QyVVv19VvlWdi/NIppehz+TqWXqt75F55LJM8fSTyySs/fSSPHz5gnlfP5PK+eTzvpnsfOcaszvbZHqjqtfzV1vV6nd9td1r/PT4WefMau8ipQBSECGYn+mHgJYECsKMgNJIwSMJnZiinQ4Y5waAOjgQZHccGAxwjObOYAJgvCQDZzAAET4kAOUKILZpHMOoBmNsBpNgesBmAazYHs0hqQiR7oa0jmAnx7itDOJwTsNM+D6TZc/xABAE2BmTAGRNmmaBopgHOmDRGwmhSUwNk0jQNFNmgmEymUymCP/VrW7a2svasddWF1dtfV7WrmtXtbr988TbyaeeWedGvJpem5PJJN/L3z2XvXzKxPVY+mnkdSSTd6/nmee3xnuVfjONb1rf7v2d0zv6v/t07zTX1+mU303VMeeADQRgjBwSfQ7ocKS/LvJUoslrk9W9Ih4jIpOImpilrV3O8JBYqOiiYsKEIEPWbYrTrP/7ksTqgdc9qUatvLXLmTXnwby8uEZUp0Jh4T06RACfHMYClVK/zQVSZYWFgTaFPpJGDoUyK822ZWn6fitYGZWME7UxIpXSH8iX87GUTUmGqm1mrW43dd1tBfbMT53ZQNe9s4eg/yeW3XQc+d/ajiK92aTs10d1PI01K4RlLJ3lv33/1fEi+307OVNBMSGTMQYFH4q/i6jQgkTQVURIRkw0MKxhOExgBMSBzDSsxMNBQYLEiR4JASIDSMddW4wcBdG6ToA+J0O44g2RYzeCVO1cLCTo3x7K0WJWm+fROjgOMeYriuah5judHFycG+1q04WsnJ9k1dDeJwGkfSsLQQBCSZn8hLW1q5Ch+IQmkw6ZXhoP3kptS96mkUiJk3Mq5JJ5JH87zyzTLLKKLLXyJRa18mtfWsiUWTLwcHbMsCiNd89M3E1r6zeNb5/s"+
    "Do2Mt/uds8tubONmN8aiuWQKDAAAvAKYYswXRBlMHpUgxGCGgoYGRvLkLUvsIHhwYULhlqGnocl7UgABwOWrgF2V6Jcquf1u19Tt/m8XYSw6EMU51o//+5LE4IOVTV1IDT0zg0q1qEW3mniV4plUaKNYDFfGMaDpmV7pq6NZDQZ0IMRnYmd0mi7pgpVexK40pUShb9Gqw70ww7vpf3bDg27rI0tL+dpVc7915nzW+eSPWR41NT2fv3jE8fSPJZXksz6R+xNW8bdPJXj18vqSRTSvXrTK9l8k088ks003Q5n0cNI1XlvR32WX9UVcQDBgQAMMMacAgIG8QekVKDl5EbW8gjR6KwbNUZiFOBBphxpAMGgqAZPoiCIzJLCAmkuk21ZPVmb8o9DQZ9I0qWDDSNMmKtdqxNpp21D8P90rSYq0f6bP8sld3Zaj4alcWYm8z19NMbZopk0Xxsol6jE103OiZDSeSyKWSeWed+8eytCpln8i/NM9lkeKid5PJL3/76aX9/30vmeTTeeeWXyjceHRseNGDY0ZjOPhzG3dO7TnR5tbtZrlpe1m8PB8Bg+qAYEAAAoCURgoDPwDtK5Cd4qDBIosDQINBINJFdJegxwqNg4eRBWRgAEhwSPLPrqHBwUBHmNt8C5O8nD56SAyjInFkPNVzFOf//uSxOiBmRWtSM08t8L+NejVp5bwZ9r7xTFASZDilQ8+y+vDz79ped8h7Qhz4bZQlBIh68qlKh6rmU6n51qg5lOj1cf7JKrXhpsksj1+keISAkQIOESkK2cPV1HoAadwPQoE0wPRAsheiciT70aLu5H0kKT3vRJok+gcj/emn0Lno0VKNZXYrI3CG5W1Dby/Jqfnee9l53/Zqj5CRGLIQGJTCIcarUazDRIHDC60DkAxgQG5bMQaLkAkVg4GDhCBpNMFZskojKXEZkqBgKfCPaA5MNTofRMzTLJCz+LVWGgrFcaZpK0L9Nmm6LVWK8/kyrGpCi0F1NBNlmP0w5Jkyiky9RaYTSa6Zkm8xDzFfmHO/HpVCpeqlTqfr6pev307x89mnkmknlaJpp3sz2d4/mfyzPpX77zySyyP++ml7OBw/xgEDg3GjcdHR43jg4McyHcw5xzKh2W9WW2z2eUt7+BB4bU2AIwygEGB3SVvGQgpO+DO1hh4shzfMt0PJVyAouW6SOLfDwVbCecnpCUEfZ9KUZ76YOkkROyTqgkpfT4eyP/7kMTqgJm9r0ctPTODIjXogbeWuNKoXyQqtUtCqQxSKU8VKeBOOds3ePn75SvFWpn6mUyGmU9PlDjGeyryqUhpqhhRjO1sjBJO8dsTW1w6NDocGgIOOcxlAC7aMWSWYoa5SGR2vUp2I1CSEFXEBIj/nR3yUd3WmREWqu1jvIyqh1ayKdXG8NiCCCc1BCWUAbEBZIiDQMdmOixiGgAUrZTrUSEAT8CIQT6ERhmpNwLIBQ0hTL9rME6F2orhEgQo25bgBENnjadMYF1AqF6dDbLqXtXF3NlWhLi8BwDbLuHOPQ7F3C3Vpex6FY1K7tavOIXxOTgF+PE4R2ixnyrj5JyTh21E6PonZwEccZHOidtZNWo33TtqVp+q5rJu1OlYfyFMs0vmRCP8k0j15O96afzTS+R/N//PPO/lf/ula7dK79XtXa1d2vtXd926/7WzeeeST+SWX+aaX/z/yyf+WWeWZ9LL5ZP+YL//yzI1KE0CgrFGYkhmFnZhwAYYVQbmusUApxr4FD7piz5OMuWrartBdWxJNOBfKZzVH9ZOyMtAYP/7ksTlA5Ytq0gNPLOLjTboBby8+HJF0OJ2b7V2pXc++rzcVp8DwN84lePA+DhOJqVp8HAcJ8d0rj7Ps3jfOF2rlahf6bdu+aDWr1Yre1MnR0j/zy+bv530sr6R49klfv380kk//apO8ned//5JJf5/8apjGVDlsemgZTJ/rioIhG2tOFJactJIZIf3QmOZcefgjQkkKlyHxicCEcgUBSZj"+
    "L1EwAwYOBgMTrLAJcYkGmQBpq4yVghhgmARJRswwFEQwW+EhgxIEIQpZZb1ElFREssAidLcmzNkoUPVOIxGYxQtqm00fhoJlCjQByK0s2sOM2O7L0PSPXx6CdtTUbysEeJy1NZODc5wiu9qfzP3j4lUs05sT9Vqt/Oh7rtSsV6tTCtdJhqmRMqJm8z/zSPO/fvn075TSyvHvlnm7+WeR6xefXg8ZH9G0WtYsebJs5eaPOzrJfGg3o0a+u0KYi3l/D6Z2k6m8ming9qK+qtUQAAA0MGmzE7oXVA/A6ahLQ2VKghYmpa/0BDR6QZhjOWXEVTU6f+kk6hyZLKIGU2T6Xqn/+5LE4QPWSatIDTx1w3C3KEG3ryiMylplNATuAGEYGAXE4sLohEDILiQUoA4jREpOfTFaYpJUCNAKUJMKnIkB9GeOAsTEBChOkBAjTfeRLHjJWRk5s6l9vfy8zHyzRyNmY/4w+CB4AD/weN1DpiAgFB0ARhBiXED1hSqgNUFSiDNVMTmeRzi1+cKWly/Unq3gh24CQBjNgjILDEFzNFw3KIy5g0BihQYYFQK7FUVOi0QBLAIKgQgMEEF3QMy0SCMsgcADFMW+RzQZcoloA/I42iU+Q0CWEe96LR78lyMNgeg0pkUY5K0YqJjaVSq7xDDCMN7NIp3xHnyd43zLPCdefKpDi/zL6Gr8iHP0OkmJ0+VbQ8fy9UKh7M8ZJn7NI9V7G8anjyR/5Xkkj189nnfSvXrx/LI6p9YzDg8aHx/h8eHh47hwdD+OjR0fHjhoejBg3jA542Mj/GYyMH+gbIoCEAAHMsfMSQGjZjS5PkCxdZgCBMIRRFjDOlrqahhswRsBLEFGFMVYQXLEZFv07gwOyhy12oMMKIAAxo9HGJLIMEjk//uSxOABliGrTMykd0Mttajlp5a5QiyWEuephGGAPZEGNMYqKknHraJp55zbeTiTCdqSR+9VJOlOfL47yddTLypeKsyl9U94fL+aZ6vd+9lnX5pnnmkfSyyySv3kkjt0zv37Ew9Hvnb8/mWdgfMM0jyLtwbd0ITU7ME0K9zrKgamtqFO9GBrooaUIwpaG1z5Qe2UWgIBkIIZCaBxcQixGUCMhQ5gAOLRgIHAgEj6swt2YKTmJBgCME6ysNL8IEl2ofrLXYnQ2T06BGCrsbUsjGV2UEYTmjazKGgoo23NsjcW3XZG1n0CnK7m4p0Rj21jcbjTcKNd7qPgBGQ5kxQxshB4HCGYzKEjRmCGBEzRDaUSJCMDFDE4zQ0aJEjMDJGUEIowzDBAugigAwQCNAwcABAI/jAwMGNB4/gECAAY8FGGA4ONggMEMKI1E3KdXWmpEV1pPTdnZW4GMOPG4KpAADiTAxiIy4MuYTzUOI8xRrDB7ZhIzcXoSAxpCGKi1IwDSDQCv4y8s0vZCA1Yd2mKILImUxsCSiNIYOUdI5TRfHWiDv/7ksToAZhJcUcNPLXDJDeolbYLkmeHUSpHIexIWXaSZmYGtEIUXY/5kcmUQhRdVa1k0QiSXohXn4fzUrVc1oD/SBVI2UNlJThzlGxmeVYo+2eKHM+nA9mx6MkJiZLitNAf6E+j/eiU/3djn8sllTD95OOfZVL+f8ryzWX+krW85h27R9e+2oMsAa7MFBmwGYSJGRgZiaEcsEiANMsAkBwcXIBA4tGgT1FzJhYxdGMzI0AwOBwMjKiQFgwSZqgJBoEwVmhCGqng9GoOL0fqN+IMNB0aKtFIQgfBZlqaQ/HZ+IUP80VaKUfgmh/K4mKEIU1j6RaLFIMKVETh2okbMgpcppvJ0Ui0yjzbRYmD5efqRoL+9U0zxVn8hbWrD9dJpNOlYzpt/MmnppSJn9+8kf9o7zvJvM8kZ5JZGuXvGueSd1PPI9lk7VJ3j6fyd7PK+mklnjA6HcYOh4f43jozH/jx/w4PwFHgWgHEQUAjg4IUOGgxFEVxNeDJHlBzQNCkjOn3RMByCI5MGquzhg8qXVAkfeN/n8gF"+
    "2XLgJ4XmZk+j8Or/+5LE6IGXWV9GrT01C282KFW3lvgfjmLTM8MxOPYFrDglM3KBZNjbxAh9WQ325VWUgoQCEhQpJETOYqAUyLQN5B8Rs/NClklEgtfsDfPlNgxvr7lY/6or/d+bufzvAyi1qJgfL6iylckWv/kFEVK7VEuxzn98HdjbmdaI5YdD/yB4QJgJB4QBjPALmmSDHCDmNDkUoFDwUNMAGFgYXJAgwbwkRSy5JCeNKAjCtphwycAoANIZQTAgMCTBASZ2p4uSrh8wwCmPRkIxMR8KEhAOu+KCjOCIeFwKbz50RAAjacJ8H2RxHG8bpOB2H0fQd4r4kRMFacAQwGqN0O40A7z/ahIQmmos1eaQng+jRTAn5Kh6371Go5Fpt5J0XLOmP3iqlaGmbzvZnk/Xn6r8r1++Xp5pZeqWmVSP154+eT/qiWV6/feV9+8871fnl83fzyfLFOP8pKlihSWy5bHuU/yw+LcfBwsUBZQAACZL6p+Cz5g9J6o6DzJc1FODE+lJrXgJSYiPBRDR0MnVZI6yplYFhGrTT+Po/cbo1lxxuUhmDtjX//uSxOOAFL1nUSyw1ouUtmfBp6tohMBZikyfPcKGiopFhWcDRwqKzgxCgmP2GxWLGA2WhliMbQjVry1NSLeLQUzLXiHnCBMEECSSJ7jiN6aSXTR/LqgyexBgaIsEvo8IGBjtOrb7AHMwdFnHF927/ylcP/rnV/eaf/f//sIADbikzAgBWGYhiGMhYhWDEAoxEZBQKYgFgoCTFVMYiMmIiJ8Yh4IhoOnA8CB1ksBnAwmQCog+JNpDVMtUqpg4VkBkBlyH9VOhmhgyFDRk7IZP7Vn8VK1VHr2QKMKGtWf1HhkDVX+UObOPBv6WCGyP+WMRURpDh6QryfG2IsT8eoK9qVzWLq1mybJdQ5jZHrdH2b5xq5rVpuq5qHmcKuPhrOFrdnw1HA1nCcfanbUaCt7t11a6dtTo/Xau/VndtSuVqua02re1OlYru1unasalY1q91/J5ppP/+9mkkl8ryXyPPLO9nf/vP5Z/LJLLNO+8s8///TM1AhQEACiFbSoILVg2gWiCgxaJLdAx116pVrud8vy4rTFwNgmlJKkmWxQ+zN2onP/7ksTkgJRpC08spHdL3bXn1by9uAcUioXB0VC4uGtA8Ll5zFYauUixoUzPioCBTEbkKZHTxTTYUiVPHio3ZdNZcP9aQ8kv0S6bXfNJV01ESJyFGkDKL9xA8m6bkuQuS6aSFyJEhd0SSJyHvS6mRuilqNCI6WRdToQ63urIgONmhHTbl6R0Fl6fYZ8X/BmmjSEQlJmEvgaBjI0Y2EloQUkCIfRwDAQEhiWpmAEyg0kWRtRvBdUEhfYAjLIFhpjgWgg8uYGGS0AqGKiJwKwmIxQV5KBJjTNMlwmBgmiaZjGGjSWmMiUwvmwphMywvieE+FYJnMQ1Uj1mMfKmDRO5DzznQxTSHaqlKfB3qtDVROUD+ckqnVU0j14qH6qVXllZvOwzyTyvpWNhZZZGV/O+8j6WV487NOwP5PXu8Zr84duv9axpx3u7p4GLiQUa8iqgiGUZJ9SFGxk4TL3VqoQAAQojEIMhloxCQTFkggMNpRAoyy5FBGdyG6BY0pMHB17Id4GS4gVBeDEbyzpiI5HDBMBHDFICmzRNN8aBKiUvkTP5+/T/+5LE3YCU1a1PLKR1wzYoaEG8PdBSNTfRbx8qVO+fLzxVTSoY0PJFWh06HL8imU72Zel/mnXnyplkfPnj7yv5u1K1rdqx11f3bp01c+mpXq126a8YYAAMfHB/4LBAhvMjj7rZFNrU+mhM5XX8RHWNUB191ovw8c7UcB9D8fGW3TPAQIhzZQ0zVIPNBACJGkhgABCJBMMDCsSLdKNs7W6JQpkIYAggBIaJZbwICCJKcwlo8SbM24VWX2UaL8COZbxZrZC3CzSEsZQJ0bc6BuXxtTld9AnM3FOlAqjbddkbbSjbJG2zUKnKznUo"+
    "nRZ3QqUL9TFdZnSnkklb1d0UadSgX8vtOGNL5U/GPjUZo41RRo8KxUKRSdPCoUnTqN3BvgwhRpJvQO7ujQB1yAF+/970CF7k0fTTe5GgRpO6aBND0KN/T6SF3T6JJ37ui/cl3d6X70nP6f///7+//9NMPfi1QGAAAFlNYbMSCNOLZUT3kIhqsIgRZAs4WqaSp4LhgMPLUkzAaHLSL9QKmwlalWjcgRaQn0pmmeyl2FXRGKt8lqh5//uSxOmBliF7Ss08c8t+tmgBvCY4LiwoadC/35sIfNKzF7TauZmo/GprHpZVdOf75CWYxWFEIs2jSTTwlCILnNyka15ennO5SP1XxurymfHivKWZS9+9UnYXrBJ0Yjp55JH8sk8kjyV7JI9f97IvytMryWZ/P1I/nFgcMEG4FFDsM5JiGIGLJ2LhDLCGxHciL0l2vYdJroEQFWVjUAxMSAV4RPQnMIiZpwpAMg4gBMzGBFARCzGhTCBAoEMKTWaJG1lNlRLWQRCAgWnUu5D9AmgQbZtE543RpzUKy22jFE2Vd9Crmt2rO7NkuzX3Rdh6C7q4uitV6sdq43Ve7N8nP7o4msVxXOlacZ9uzfaleb5xfq5W9qamt21NbV2tXu3TvtTWy+bvvLL5IIFAIww0cABgIIFgAICG4DH8GOAAhgeOCBg4wKMC3eR0KRCohm7Ecy5rNyE0r4MZAQ3rAxRkfJmpsj4sw7EWHgEwTJywLMWOasFwgABr6AAoeTF6nnFh7JVetBHhiYQKaEgKLhQOnksGN8LwyxmBjvFUSckg4TJPNv/7ksTngZkpnUktPHeC8jXowaeLIIX2ideQ1Ui0qoZEj5TPydFoNxDi/F/JyTobRQNL87CcNHOxSkcpFScjRM0vVOqJiUvDFfmkwq9GPpUJRb1r6ueMDA6bbOdU44uDW6duTdp6pppHvezSSNKplkkm7AzT+R9NOgXCNozfvYsxLdKnOzsrTnl71CS785+8qZ5detyWpW6H7l9iG/9wyBI8whx782OUdhEWZRUDBn6mL2uQg0icFkUApKhfcEICanOo1KQi6F680zVM2VxOAXZf1yGyN3d1eEXvP4/kQisJYLBPHc/XQI4DFDAcfwwLF68eiihBuYoZjEOpihH0B4uDw/WocEA+vKeqpuroX1FOEqBYvgletXQrZgXQQL1yKJc5GOZ2eOwxXzEoz7Vau1Vu6LdEJKu7DvKz9qG0bclWo2hZ1ZA3sMo3hsMchTPwUx2nOEBEjzXiAcDwE1toBkBHcwQcMFHTS0sFcguc3aQSiLpAlAE0G4IkmVimhMzhAMKZqJgwRAOzt8VGBaExRS+AEGL4LyksmU+/q8RwakjmkdL/+5LE6wOaTa9ELTzVwqQ16UWWCyCHgTo5yP/DQJwKw+gMp9poO9Nc0hWpgDOK3iBB/dMDbTZo9Mpjil80AR6Y5o80kymDRTCb7vmw1Old3Ze3bo4zj6ta2pXujiamt0rGrq3ums3D4ddWn0rf1crf//LJM98nfvPNL55vNPN5v5H0/t/n6Vu7dWUbN+2NXxnW9/FtZxWm/vbX/+vIaYCwQEAA0kk7MkwCxlMIEAFsAYmHImEYJIsEbs3qE1yC2S40/VgWlvBXhbLW7xx/HzRxYG0PohLXxALRSCSNcgiREwP4iCThbuPdCsvFUCydP317Ua263BOBi6WzlHRqXIykJcY9DqcnZ7EPkaGcLjtaurVlFCv7Ias0d1nsm1YQZ3BvFIIQIqqxCFlUYlCMxXIwtWUudkZTpL69H9DNRtLM+ja/enZGgnoATK2kytpRWMgIQPKgUqAiKp0BohAoDXlxguOFxzqzM48fUL4BaGSgWAMPAjCQQYcY43psDjIGdU7HjkxH/KxhwZMQIUBOoYOZDl5DR7BE9Dh7keBpIYhyGL49//uSxPOBHFWvPg3l7UKjtqnxlgqwh7DpHKOUcqHIcWqGCbNKHlm0oeSZDyREgJKSVeJCDGQ9fX2hD2ksyTIe"+
    "Hc0IYhqGdfQ9pdtTpWNavddXKxWK1067pWtfVqvklTKInf+T9NzSyzeWZ7PLPNJ53s8vnaZpPP+8kfS/yfzv/NMzSsn8jvyS+V75nT7yPO+lnn8z3v5ZZJ/M9k//7sFYWPA1SwEwZQbMDAotWoETBV9FvlevOjwShVyIEkEaT6tyoKNrDAk+Wa3U1XLYJGmurUoqSgYC5TNX5fuUU0DStcOJgfLjMe147uKFauyFVMpV4JSTzETMojJRmFJSuYpMqJFEAxSTJhn4pTkxsqHJxMR5BOcpuj1FNrza9TowpXhRWCsITQqpKxhgGZqo5AkOB4LqMNwIaIsdDNz/Pfzg0ppLxVOH3Q/D/8H74QCMYOjBlc0QGMgVjnA8w4YMrBjByAiJi4ICC12SVIMDGRppUkEWnMZIQwPXuXvDA4wcHk48gJjLwU8Bg4vYjqBQZeyYq8V5BFgTyGDoQxD0NXxyEchw9//7ksT0AZxpr0At5emCtrYplaYPIWgIpDgJ4ciHL45mlpI8jg1RIehiGIahhZ9fJEWSHibFkWhZFkJshzQDGXkPLVDSSL7QvtDQhjQvr5Y1arFa19q6uP90mWZ5PIm5e+fy/zSPPO//ez97+j55kVLN/wrCgoAwsAoXhcNCgwMDAyFYUF4yHPHjsfGDI7Gjw+PHY3/hfwqFhgUAOgAVIIwAeUGFSwJZbYBXcB0aAVNoUBU7UPbuCgh4ovsqNqa63EXcleyaHn1d1yFg3ZEUBgkk1CHH8TGSomCSZJPNzI3VpCGak8n8bEolGWBqJJKJ5cuTSkTCQYF9RNaVXzCEhYwSii/Cm2y5P1/iMKILhJ0GN1nLrIRb6ASyyRII4EFhaiZZJZRILWX43tmCwkIDhQAQGONsPnDk0YWtq2KzfY5cotaiSgAGEgCAahgZtMJjDIgNAsDzqLkY4OFLSAZKhYOQJG7mYxgGZMMMHTsyQFEQipkZQc2qMuABQn5YAPpXg+h/OhsE1DCJsJqrlcm0y7PxNKxrJmaQXov2roUPkmibP4//+5LE8gCbhbdCLby3gqUk6aWWGqjBnoRMWiLNpMmiS4wEcSqQwTHTZLUZM9R0xD5X8k79/M094pJXrtXJtrVhZoS6Vit7POmCXTySTPEa7dK8+Gs3lYr3Ts+Orermp01tTUrmtq7uV/5Z/5P3skn7zyfySyTzTeWfzPnsr57J5Xrzzd5L/5fPK+mkeeTvP5ZXn/8k0shEBYMiuHQ4OqmGlDQcYLmHDlgWDhw8GT4gRTMMCAgQTOAMxWo76NcRiiJ7vxNBIY5YTSOQsZPByGgdaGkDJ6QNDRyIw6XiNRHQ1FkB7WfpL3yLmTD1nfdWohgLwzEueMszGre/O9Nlq9YWZ0rn6vZibYdNq83KxzTrpXt86kOrvnjH5J++/VkyKeyPnpZSyRJYGHWsKKUSWUssMv1ArJYMwjBVOP2wJnHRsW1d7l5fdzLx6Yp32flf22VWtvb7/b+f/6U6GRoYYk6cIsZeYD15ADAgIQnRgEwJ1lUkAyPwGDmMRA0ODh6bIGHAUEwdAINBwMMR7TZR7LAJUgNBD/CMOkyhR+u1cm1ef6tV//uSxPWAm921RE3l5cMUNukZp5p45+q3u0yrSaDYVg/k0WZpH8fiFK4s0yrRsJt9O+NtGvDYTaYMEwnhpSItFvkcab8epDubJioap1O/fvZHyrfqtpmfT9+/6mm8z5/NNNJP5Xkksj2eSaTvnr7+WST+QeODBgow2OAwfjwODH0Y5t2BkUtakKHVNSvVbWKV8cbgeBxkAkAMYYAmehoY2mGDQLFwSGmPBAKBRpIbIHEZgQWFwwgB0jDFimAhoQUxMDAk8EO5fdRFG8wMQZdAyBBCFabC0uE7oFclLQ2zbBuPUajx6E2bRgPiONJHmG8JdOaA9KrfvXyHzPlQqpHqqNpUnYX+Y8jsMnvSRvD5MlpUiGn0hzw85J17mWp1NI9eKh5OqUf38jI973+WV1LK/eeaZ755"+
    "XryXv1+aaXvX3aJH3m/8jx6//k/f+d9+0T+Z/JIgyc5CKyJKzGYjKi2fV2RDu6WZuuGoMWGJj5qA46lF5awQ84pRZyqeKoaF5FLC3A8UFhggBK/eOItUTseFnxblocVUqaGt5dapKeLXbhSFIv/7ksTqAJjxuUYNPFXDSjao4beW+LFZbXjdfAVywvLYkQikSSusLa0KizCVFgkFJcvWCxYFAmCUVyyWF6xAXloprYRIHATz0oHyKKMzWnhjFGsPY1sMC+m3vl5y/7vcp5mpratJShNSmQo2ln0ICWeMSfKVyGH/IOqhmBu+jKb139z/63bQIRQGMBNityMfNzhQx0DGAcECQIDQUAhgyXLZQX7BIYYwDGSiaiCCdRFTy+UkSIYFg4iJwUAr9LAYGDSCQdgsROub47zhBMn0fJwE7a/3QsBuD3BPjsPoWFqOJXCwhv84icnzzcHsTo+lcrD6E3ayYO0IVxMj/LI/1YPpXn8aTWTVWsqEyIh70y9Rsz9HPHyJePl9eneSTzPVTI/aO+fPplNPK9kk8r+ad/N5n7yV7/Dw0cNDowPxsZD4yPD4748fZkWaULcjVhTsn2Oh7as5VP+PHDo4fGoaJAgiGeDJfzPhguqMOfDAZtwKngwYRAAwcZgOXKMkBFmDqoEV2MLWmCgCcZENTEVtFgb5qdJxqeFQ6uFOnXjJ8n0PI+j/+5LE44GVVSNKDTB3S1w36JW3lrjedBtK44O1m4cJ8Oh7G6fTUcauHc1K43zfVh9KxXKw+iYEyHCHe7a0KTPQtXK5NH67JmfyuP1CHT5+9Tb2RHptNItNIuXomTqaZTfzqiV4vvZJZOvvPJ5JX3eSeWaeWXzySThArEYhSbMRCVq6oy6vO1CFmMY7ORmOuhzoRSkM5zJYnx48YNBcCtBmDAtZMPhCKCpBZml+LHl0iEEn2zwsgLFCzqph4YSg0OCZaYMTL/XgSDcRcyvEznFpluM4W1cvuE8FyKxCnpYs8ETi7Ooszl4JI41N8VpmSPhSvM+MQib/OA4kniMki7zL0p3Bpnm+LyQQueIw0RgWHScD0JCn3dN4nR96EQoE0QkTQP7umjRoHpuTSSQoXf96SPuTQIej6JN/Qpp/ppdB+hf+5H0KaabkPIJuyFRrzIY6T/NfLZSF0Rs9g1MBQMuNEmA00zi0D4AMTNOSMGNARRXygyMpcFPkwQ0rJA40Qhi4afCNL6g4MqNq4OCQY5SNQONP2aAQw/i1QgL4mQmyFc0l//uSxOkBmXG1RA08t4MBtikVpJfYcaTo/x+cfhMVcrUyP5CnSsTCt6tQkTxrP4Z5sJo0zSTSNRBomkbJKRPJ3j3z9E82TbaWnySql8095Mpp3qrfHdP3q/3yql7+aZ8qlNOq1I0v5GlUPfP5Hsr6Z8/evZX30PrRFPu5Du/fsBTvbcY/GTliPvEC2qUS9yUa5+eFx8XspwVhL///qRIktWYg8yARgQk4X1EYRIwoISJXjZFlrFdZZo8QUmu9H1pyGCOcbfZD+Mu+oa/0dmH4h1959/p2gc19pBOyKiOisphUES50sVw+YFYqGi584W2BzioMmBUbAmhlC2ByBPU8VGAMIiOnbOS9QcCbgSRJoUSNyBH0LnJP6aEqEFIqIucSTTdiFV0nUxdl0CLAynRFV1ZWnlezlE/vt3e299ZqnsOVMFJgArFkzDHgjRSEZMYBAACF/U8iIkCoKu9DwAEBiRCaGJhQNRJIghZhAMAIYAQSWAURjEaRXUbjLcC3zcW2bgitG1mtmTkomzNu3NtW4Nsu9sjc0lG3U5TobRs0YbMs6P/7ksTpgZm5tUYtPNXCjjSp2aSXIMNlbWjU5bRJl0KJ1KFZ75xt1XzoYymK6rpRuUMbGAcgQMzAOjIyDhCMUQ7ISJCMjFEiMpKBlMwzDMCwf1y0EAAwMBBDDjjxwYFgweBjRsECwYwMFHBQYDBjDgxhgDjDDjQQD8f43gxoICBY+NBgUCwfHBj+"+
    "NAbzM3MKYavBmQPNByBxGlwCKdAMgczpA1Aik+gMLTBwzMgYNQAY6DaBAMDTaN9IyjQkoJETEmvE/H2qDtVKrencq1KrSaO1erR8q9Cy1VvVhoGir3Su7p48RMyJlRBooklrw05ZkWjZ5jSeox4jDFmaJZvI88rSm5G5EiSD6bkfScjeIExJxKHg8JQVQcRCdD0nIU39yaMFU0k0k0SA+KDqJE4D39AjRHkCSFNC7pu6IiJ0D3Iz5KgQOFSJNNGk7o3fpIu5/TRpOf//003fpvekMWDNakDo5rcBlzpYGGcOmJBjU9PcxY55keQcFApYiWkRgOTo9FxgYDaqDggGDI9g4wXHZmzQrGJslwFF0m32YI+/H2aApTr/+5LE9wKatcFCDbBeQ0U2qRmXpqhCR9K52fo/2pWCbD6V4+kwaR+Gm1NTprTCYRJoohGD1eVNEpTCPMcxiXvp3j9HToh+S0n6GT96pO/nleFrJghRMCS4cQHrZgSBgLv/nptDvmPIjXjONjj8YaW15yUmtWKZF8m8gzvmX9jXbdtveXPbtb3vZ9afL4/zwrl/l8pfKEb4EpDikDITAHTLBZSa0y/DdlPIdSyYiEAggFgYY/DG4XEl+kE6DZfpiq7hkSnffTEDB9LSDQZhVNTQCP49jxAEC2BfI9BsP8AD4Vw+A0DYqoBWWlcpAZLQGoAdEhZCVgoFxWEhaWC2EoloCDFEVRIkUFmV68rFlBgKS5YgwQyvmBGdSvglauXrjtdMwxzKKGOGI6XQrDyJZBBm9P1QpEU6aqaR0K900ZWdyPR0RNrWVCWU7pL0syJCncFbMgQyJDOVIDKxkfugwPNNOgMPhl6GBxEYGCDCH5fUwUhCwcGIKnYWBn+L4lgPL2lYwvItIBQZeKYw8hpBLzKwdApIBTwGDWyUbc24JyNkXY2Z//uSxOoD2Nm5Rg081wLxNKjBphbx/1PL0SAk6Y5WCrzXuvQj0NXkNHShjQSFpLReJISVfLUGKvIeSYtBN0PJOJqWi/yQEiE3LJeQ5eQ8n5Yl5DGlpQ9oTB/OnXQhWtbt2rD+eySzo9FvJpE28kkezvpX8k3e99K8/k/7TNy1LKWtauvkeR/UTKWWskUV+yukWQuP0Xgvqy7eWaE9+1sF4zNYH///wIEJmPoXnKOKNn2IqUxyEjC5LgIVtMnlhUMA4IvWuhXjJYcUXYcl1PP83Ny6Nq0OoYLIJLJAamiYRTUSCWkItSd2IFLqzAkiQTyWZKBPTXNzYSR18pIzRCEUuDmOwlieseLZdieaLKxoWrXvvhy1Cndm23Vr7bMo8rFMTu0fciJZkZkQRiPANt6+/Ke+hHU9CK9IpKcOFEE441e5y0se8TkE19Bf/+LVNacNGtA5og4iAsIC5iCT7B1tASW6Q4v0RDAIDT2KziPrVkZy0iAkOXIDEexguHB6FySIbRNULipMP3GmYC9HyfppGmmFcmkyhTUTU0yyNNCSyJufqf/7ksTvAZxJtUANvNsCl60plZYOsYTaFmmPhqdCbFDISwlRsIiRGmyjyXPBSSXd4mJ5UyaUpiPhGJCfKZ4/VU8vVL88VIp1M0PVMqO9Uz6VTqqRUzz/yPZn8nn8s8z/yzSSSvpPP/I9mkeP38ss8vmk72eeR/5ZJn8+R2KxzZ6PQqEVD3p3KzndVBD+P8eADmhMGSanDCBUaA+Bfg1w0IShyYCAw4wksWsQgZ1JEEaRrJHjcZRsIFhQbRoeJzxovqu5ZzN2D0apGbvzRLujK76OgbNGWaxt93JjMGQe5L7uUjkFkZmZojMGCNDMw8G0ozFGBIPQ+kPg4MEYHgAQAujQIEQjETnoxYRoul0Cb3h5IXekIkHQoun+j6fem5CH0hH/38/0TnJ9/TRoueemcc9AjSTRfkCSXTQv6fciISJJJGRoD7nisUfo0kkL3/oP0v/0+m5A5yoAGAAAMgB0vTExYywDB5yDAgQFrlA5YVC0FI5PRGgCBoFHTDAMDBxC"+
    "BpKgYHEIu/BcJgpAJOVB6PYOLUfXIUWT6YGwFFQtXSFK5CX/+5LE8QKZwb1EDTxXwyC0aNmmJ0jZaq4/WssmofRMVahJMeaSbah8n6PwTQfxau0eSqdMo96iUSaD5Mm0S1GG0SklTw0SXPZJ1VM8Q9VPjzVT54hq8/fPu+eyqidSyv5pPI/8k6/NLJ5e/U87zyPe+fTM3mezPtwn5nmJox3supy9Xu2l2MMyyk2pJK0iqlt71SVX+8PH7vP7/kP//wozRAyzsBEQTINgJQUM+Rg0wQls0TXm0odBlzkFxomXML3NNTYRNDCCnbLASCMQgQa5LjHD0H2Y5hTktNglBLEe+TKJRRsSo40iXo40kdPKpSwFhNqb9peLyHmBNO09flnaZX6Hnc9Uq/L5vK0H0ppkPev+qJZNMHLMB83Ip9qqyoHtqSZP0bkk/0STnkSH96exvZSvaRwz0pKc6/rUVZG6rqUMCEUfLuqsTsY6O2tvIsff1JoFMEAQrcw9AVFj0gsKA6eIRJW0tMLzXMcujCYspWVqLRgooqpPYDPVEj+PUWCZCWNphvOuVSxwDJPg75VMho4DKVL548VR3H4hQmitTSFm//uSxOwA2qG3RQ2814LPKukBp6Zxkfh+ptoO0pnjS0qdVL06oO5VKVePM8kNXpl9pfStJYnauVitHkfSsVqvJ2PPnGrHStTZ/NTt2rFd2vulY7eyIqaaeV9KrWru2tXfu3bvtfVrt01tbo+O6dK+WXz/zPHkk88/kkmnned5LNP+9/8sjyWbvH79555P3s/n8/lmefy/vnvhxAIAAAkZNm+Lhj0BPgXfWiJKAuDEQyBUJy1oML9AI0ARqWxKIJRIYQXcygaMstgyDg9GIJKFrJWiAgKanMIlxiprkqNMwiGI1++EmR7w0UQmUQ8Tcs6HND1DXhiqcw1ShxiPUMeSqUyH5Zqid9Kq1KhjQ9VL88pnvVL/vpl9AHu9C5C9JARHUL0D0+dQpE73f/9/el0D0CFGiYr3uoEkSXR9Eh6LvQpIO5NNIX/S74vTuG/HXJR8tf2f1ei0RzQIvcK/vABERil2TaBiBScCIAEIM6AhIQDGFBhMaB1qgkWGRExEQMNDQSGCMQC4au8ABhjQGAQJlwWCAQBLvTbEQMIwNEAng7CUmv/7kMTuABqFn0stYeXDC6+pGaemcQPYeogRHI4wJCXktJUmiVmwab0wTTRSONAnqqHpJ49LA9nHrICQ4sQ9x0HmhpOn6HFrMqFPITleXjyMh/3pkqqQyzz80ilknUyqR7941vOzs0rJOr37vyMjC9a53nfSPXf75+y+R86niTbrrTMqqis8yz1Vw2qa11c0hpaJdG2RNdjXlXZf1JDUAZkzQBoTEyywIFBCCIHCldsKZ4zdT6AYZECoJMV4ka2vPstdfi+3XBopJhXC5VFV0vIp5gkAUiJTxUkYfN8rrQHRa5A9I5DzXKJ9bUb6+0EM1xmNOg+WnWhgO0poaenDMv3Tmd1aXJQ8lXUkozAxQkMp4QijMR2tP1yx5Gi0xUTemmFcRIw0JYZxrSMZFZXOzApyoGVQpkFudM5VPMZQTPHXtVnU1LUfcn6ev7Qg0ZIAIAABHGExBANuETMCk5YCHgY0kQMKITQSAFEA9GhqIQ0MwQiVoGGyHgCEkuSCAh0hDYuUmQZNIIDEAQ6SmYyFko8O1dUzI3/DJJOSZoDLLQMokP/7ksTog5mxt0QtvLXCwTcpBaYLkIZBIAxCQkmQ0TdfXkNJAIySRoLRDjYHpXkNNseg2zbCoHpQ1pXl9oJ6C8a3X6tai8F0VjU7Lq6dOlcrGrqxXtTrq5Wn01906ale1u2vq7ularv2trdNasa3bW7Vysau6a/3bvq3u2tqVzpq6FNbU19WtbV/NI6//mm7yWfv5ZpX383keTSf/yy/yzz+byz99IZ4QZ9oHQFSDdkGAwaKawYQImItpui6y1ogEBcIGPRYOBRygrO1pBh5oMZBgtEZ"+
    "V6ghZVnkYgxa6uHToI0zaXyqWU7p0rO5W8speKAnjpnJqULqYvrGWdUTN3Dabi0qtjC+hQTeCwvIZOJRgNlCdECie8mpNsnJSgxLzutLW2tLbbXezT8QpvmPwRZL0qNvs1lT08ywyxLeawajl8nOFUIfLPuq57dJRKyvOWjSvZ87vxoATHxILMBE3GJVxmxWkmZ4AmJCZjAOgu/yKSnk4THysw02MZGASDEWjaZJFN45mQVFAFgIucwnQVPHnWU+LajDOGcoJlOnzVvdJ1X/+5LE8AGcbZ9DDeXpgsWtKQGmD5l9K3PkmLG1O4wvyMJtOgQnTHZ3ROu6MbTGoCzjq0DORUoGcnJ9c4lcr1YJQ0z9FarVaFsTZ0rBduf6tLWaZ8aBoPTQnNr96+RKPRMy+p5n7+VVvJZXq+9Q1TyKpUSeV6qVVPK+lUkzx/3z9SSTvnz/95PPNPNLLNP55fP3rx53zqla12sGa3fSBR2BYHXCWSCqYB4cM+KjD5k3yMATMkAIqy/Ublpq2K3CoxBUySswAYUD+6QJGhYCvuNkIEiZKIILAkCmIzpBVfIqBVvURjaY6nnVdV1nz+jjD5xh01cM4oFbqGMPgvlf7rM5onSjEaVsjVBGWcuuorGHRooOUWZk+lFB544KhSAACRSHRUAyNNIFkXcDXekCiSB3TQIXdJG7vTD6FJznPe96J6LuTSehel0af8aD40FxuDwXgtTuEKCnNPp585d95mISNScDAYGJN4bDCMIMfF2LmEYIiVMSUMs8Amkx2VDaCDAwEZpBchhJkKjQq0AtgGRJaCIIRBsJBIaCgkeyiDEtUQY5//uSxOwD20FlQC3h74rrKuiBpIvRhph4SwNWKF4Y5jo42TENkgRgox88J8+EmVSGmwOpDhJhzihLG8FhftKmfCajfUypVMrwbJlGSUxJDwKBVmUeLQ/Q1TvnqJmVaGP3jEhL15P3k8rVK8eq9mfve1vZ3syLeSP3kzW9m7A1Yzr525Yzi+sY3p0IBpFth4RIpzs/d1n0Pt/kX+P0//zaNxEhwEwe6BhbhmwiNZeXJBTKXEugZAmMhBiBM2h0LmJtMUbNBgiNS7QUJCFNmVF+iYaBA1IfZDyBCYJnmj50c/nJW/IAmEa+MU0keK1EToc9ez+VUqRUTvB1PHzSOdeUqnfqkyZVOq2lSv1M+VR4ryGqtpmePJlJ2l4qn6lfyzzSTvHcrySV5Ixu1KWSIlLUtZfJ8sJKV+j3andHvF/O9YYODNQOhQUQDSCDFgjGxMZao+1f56oAQKDBgk8JIyZ08wJNgDTSAENRxohGSwCRpMECZuYIOYJONZBkMgJfmgAwdJdUwgGQeqNmJhyZcdPtJlUrNWCKNPoVgqGDYPfZUyYBN//7ksToA9nROUIN5efKzyepAZeasCzPxWFofiEppNIQmS0ViFn+Tc/uhZaPzQNhHJpEG0PQ9MWQbaMlRyKMJGI94YD968aX7+aaaZ4p1/qdpfKSabvvOvPV+bv30zTPJ5ZJHvfz9+pvNJM8ev3kn7yWaSeWX97J/PM8lnf9/30/n8zyaR4+76Z67ln/fSSS+aTySyy/yTSSSy+b/8EODB/xgQCRQRoxJUDkIPitmCwsMHgwE3WJKTaQowWlAAdAkgQAAdp7Zy9rlFll6BYglyvdTMvxJWlNIRTcll8CCOVYBGXIARlOISBLOlsCGDUGy0Tjo4WgOHITlgRrYjFYtRnZmAoI5DYyFS2M6k4OB9Mk/XUZYn0Q1FaGXKOtW1EaYvJf9FbE210JqMLYzMk6hEsNzshFCMLelCkNcl9ViqXVBrPb55f6qfY7H7Znl3//nAnRDguUZ+m3c0uA3xcBEDWiSwDNYJJAaY7FC5AyJMEsNIwR4ECC0ASiBIFGBAtYwIR6BWGWIMGYTkDTVOy/QIYu5BKFoRwnRKiUkDE5MIYqbGD/+5LE7QGbKcdELTxZwsK26VWmDuoPceoTAjpJudDSvvkMHOOpDCwk"+
    "NQ9eJsrD6JiENJ2DVG+Jqfx/H6mDSdJpCyboWLx2rikRs5oeTmjOjjGRSORU0jyZTqmVefvu8aF6dDJJ52Kd9NL3j/ySPPJ/jWdZarZb6axjWGvW9f0zj2o7oXYD7jwGaMMHIuxzW9LvEZhz0YO4mQA46ZHGjIYPF+jBRIMVx4MLflvV7l7zGU0MMzBjteJhxAmIXxR1AgOvF/QuHGMAw6DAYeC4z5fICA7+l7H9Xuvr7ShhHjlQ0dbQvtI5OGpHu08dA92gc45Qtl8ciGIf0MJGhi80FmJo0tBISRtKHloSAkhIiRkkJMhhISTIYv9p6HIaT5pXnXdO1f3Xa+r2t26V7tramrq6FQBhcNwrwDC8KhuFDho8YHA8Hhw4aNDg4ORsdw9D43ZFLkdczoqN9SUZkLtLt/wtEAAJhRpjhJxBBnyI3fZaGLTBgy+CT5cyBF2gkaFhBMRMQDL9pjIKsUZUGEgEGUwAIIaMMIbtB60jTEmR6LIaR5LE//uSxO6DGaVPRC1h7QM2tuhBt5boUqDnX3iMmNIeqQxkemXphJl6jl6V+pfKqJFSYiHP+0L071VqadpQ+d9O0qlVPlVM+kVb18pH6oaXkz5VPXilnknlePZX0j+f+R6xzdrfTPH0z/vZ+9eP5pJ59b3nVABhkMOJeoZJoZsmkRtDBxjfZZGQ4NAT3LnN8n2y4F+yFRFFDCAD8Gwtm7WEpALAwwOYJSFga0yQEu8xhcxJozwkMWMVAI0xhBs6OYKJGVGmIEF0gyIlyluZs8gnvKZggEp2tBd5KzQR5KXz4wDBRxA3w9ZoDCNETIlQjL8wlWpB6FVMvKWUTkc7QTxTnyOpUiKjgO88ChJId04myHKlpL5IhirVCkXjtlfPHilnU7061KvItilP9gZGpXSvHjEyvZF8mWWASfLDEwUmtRMCBgpYpv/YE9/Kdg4lt18Z3d3z8Nw8zPLJ7zY1mKV5CkvJqgACUsPxjisJWpj56dIOGEBIKfjHRAWUgUEI1o1BYGDA0wchfNnZ8KKFfEElBSTQg0IUbNPR+CbIWOBDr0fBNP/7ksTngZghpUitPHXDOKroQaea6AHIQDM5fBeD/P+/smfxea8GztkbO2ZdjZV3NlbK2UGkDIhaOFoEZGcZhGQBXBaBI4DAC0iRiPEcJERwLSOoJ/CJEYHSOnHUdY6xnlY9y2ICWx7lo98tKi2PYqLMdYzCNiNDrjoMwz+OmI3GflpVHtLJXLSuPeVyuVlRUPQemVlktK8epUVx6FflvLf+WcqBtsphBAkdBQwNGs5VWQfHhj/KHx9pEQb5D8xwUs2h4wB05YjQqm+AwLhmUPSsSleOAn2daWQYkJwOSZEYRgDYLn3oCRGRgu9oTOaQmURGcb3T8ArXkaDRoMGoXAucFRsVn9o3oz8MwjMQg0XZR9yczGbeNkWmebjlV62lP5uOkb6hUnEj1ppygdBk2eXlksL6yJa63lrLZMh0TiW6WZ9MTWZlRTQkVA4qkP9M6moCABDCrRGUzrw0BOiAVyNEo98kNUMaAwoQhQhwQYRGCDMHBwVmsGp1lZJuSBEiFtyRIQIokDbB6l2F3NhWl4DjNprL0rBsK9MphMloP5NJkfz/+5LE5gOZqZtCTeGtgrQx6cmkmuCvLV2Xtr/LoXtXNTUfZOTaNpFmhIYRjJtETI9+mjReJjykomfKRVTvjskneKd8/X1U0v3kyolVCoeqmZTeSaZ5JN+9nezTy9+8eT+SbzPu/eSP1Ydhb1GIOJA5ibV0o2GhFQgM6xjLxNo1mW1Io5JkO0JB///8cArRhpsAnYAKxxY+SDzkGEiA0pKemGYoLgEaMiFjQk2/S1C31M12oLjYgERloJa5SW6bYIOTG9yhorFmzrtJemRQoxMkvEmRhoiTmyYwwCAmyjJEQYb1UKkehSqZTrz5Tzoa8UqGIcR6ql6qMgvnVL0pTJUzSqRN3jSqUNPt6vqqU+jYfIc+8zLK/dsbCzvmGd/P"+
    "552qaWaed+873yvfI/7x7Hnpetc0p8tZKksWDgR3ymVrMDjwWj2ciWX/960u9//hHABAQ2WAg00JMpJTixAMBzGwgEi4Z4JDJ4EyECpcDV6eZkR0pMO3iNrCS/BZ1CIRxjQ6mLCjDMWvByOTfBhzZfRiNGEbEhoGympEaSuacwzbNIeo//uSxO8DmPG5Ri08dcMOJaiBvD2h0XzxUzvTAUqkVL8nzx+hynVZO1WpHx9mQpScqY7Jl9Vqd/LKqX0z871UvNEinUnmmU7Q1MrtrY37yR2ysk/lmkePf3z6Z9L2vy93J3nvamaV9PW1c/eLU3jFLY/anEmajuFwlUq56hRwo47nSoQDGQiGfn2SZFpovLtEaxcwREuUADQQEypCEFWjQpIs2YAkXqdshfkrUZQAQyZJLe+XSZQEDCBzGkaRLzGHrl7wliPmJdOjJpzYnTaNeSPp1QY714hyHKiVDmhDTFeL6HGSqENPKZDVWhy+vTKZUvlWhimUq+pXkylX3geRCNN6BGgRISRyDvS7zj0bknpp8iTSTS7kndA8/vyoZWVUqgfOc+cO2Kg8UMMFUVqzvSnF7tPD6dO+LzW/6bldugtLGbNptokYmtnpDHmbCRgIMe4wYctRCIxgAwMxvDeBMAYLAGDIVjBcAiZDMjGGC45gsgo82AUkDMlTFThSTTFXwogWBleO0JOTp3zfN0+APZHACEE+CeCVq50G4rD7HarWs//7ksTwAZgFTUYt5efC8afpGZemqYB7OmonTWPE4AzRLgjYZ4rBwCAIShIfolCyJq7JshB+uh+uuhJo9Ny9MPJSUIqSdEJqd8+NhDXqmllkfl/VaraFSpfLNO/86leKZ8+/knml8z+VVTzv55pml538kr59JKvv5J5vLLM+lUrzyTeeSXy+f+b+X+eV5/PNJ//5vP/////1QlyY1STPgA+O0JQgQjWiCljF1DnLS5BINiqDICCoQFgESAm7LtS0Wo3qna1YFXeg2WjHumTZIa8CCmE/IajJx7GymX6ZJUjHiNRJiGjKvmOp1TPK+J6h6GTKjoaeKmL+q1UeT5Tnm+Va8dy+9eSqZ4pzyUj2eZTy/pvBZz0SNx86hQIESTkXQoEnPQponIUkzruk573IE0N15e4nvXuMP/Ufu5l189+9y27Vieo2xDeXzp15tp7//l6aQAAJZMZ7AVhtrHSujcaJiLAKTTGYYghQ7lnSuIaGDLRpEBClnUtYPg4FIpahgoZ7cWuMBMuWkngjku1vV3jGJUaCOkfmijU2YabeIpNvEWT/+5LE+APc1blADeXnwuOsKQGnpqmh4jpJDZIepmlfQxoVT4elUKY730z9okek4aSTPkPQ1D3x3v5WhonfKd/MvqiWRekfPJVHP0YrnTUyMkjV5njUT6iaiiRH/kOVyJFRZLHrGt385Gtnjs3+7tvrNL6Bmw8dKlpoHlYSsKMqri7DgCXjIUke0QsDD8GBQ8zQSEQIBCBHQaGAMClpC0phyYFxgwYyU+FiFNh/kgTBwYLA48HpAhjomMjsBAZeS9S9inkg3/C4M267G0XfQts3GMjnQ4coBEOgcw5kMI5Dx0BqkMXiOaUMQ5pJMSUtOWhICSAx0O4mxJyRlkvCbLzSGO0Ie0tLSvliaWhp6+h3aVar011e7dNSsVrV+mHz7vZZ33ke9/LNJKi5PKj+980/k76WeWaeXyPpX8jp48nlkkeTP5JP/3hgkh2PdpbMVnRFYjqlSVv8sN8MCw2GVQCJARlSI2EMPDMycdxPVdoOMpiv6xViwCHlxC+pkTirAudVcypaBayBoPVYNIVpFrgEGSsXYmO/juO4jaxdlTlu1E5M//uSxO6Bl61bRqy810NrNyhBt5cw/yfN1dklicCxp+1rtnbMEA4HsR/GC5gjHUcTsGRksDQfYxxPjMfRNPDqIxH4ooRjKozJZhO1UKESbsMNmxoqp6eubaqa6JZDNX7929/P9Nq0s3+UZ566AqLOt1VD"+
    "KxUdZiO11OhXVIdGog59qFZmas1uRtqt7KMUOK41ZMQsJuhcgNyMKMOAQVBT4hGgoa+K7y6Jgi4iRpaCRASDqbqaMLWujktJshctvEuy0BMNEmJUaSaIAYxK35pD3fomV4myWGKaJjvU2iESdA6lWp0PeqlUv1IqmlTqWdSmUpjylQxTFGp1S/PB4vqg7Xx9KhD1IqFN538snRoegchA5E96MW/7khEIEn9/QOSc8RIhZ3DySPokSSXd0/00nJpJIe5LoP+kmj7v0b+/okD00SSSfRIkDukj73v/Rd7/0H/d+l///4nlqgETMS2KyxKQPAlQSlzC5CECrkImFLuLojVhMYxtLohrS5w0ZvGEDWkI0xRsUDKdlowzAxUQ9TCJMFEEORBio8wUdOiTbfGmY//7ksTogZd9tUgtMLsDMTapGaemqIkpDSUmkaSIJ+pX0pYpiwmJLI0oeYMioUypeNEqqnPEnD8yzwVB9HZO0Kk7HiqUyoaVNNMppXkk6nnlknkne/zvPM8mapJ5/PLO+kl72d4+7/vY14+RwKdyl0YmUV2ga7D21bxb//4X+xw+b//bzNGalwBbDEwUwxkOxNRGJAIlLeIzkRI4qXwQFmMiQiUBEkiIvMEDQqGkQWiqu4KwgBIBEBS8AJCRKcqJBbyNIqCSgULLAoASbgJFeW6bRsrbpzLIbRJr2ytmWW2tC26zYynMsxsja+3KNRhRt0HWUaUrZyXbdJ1IwrtW98ffKgdOhdT3VdB8HSXxGIw6q6nVovfg8eA4VASAoDBwVCsGU3ogP/DqSAFQW/eiS/Segcl3OQ9MASLokkuiEDukmmn0v0nuTTRPd0ku/o/0+km9PpIe53f/0X7v0H7v//+l///0w85G5/dVANtB0ADo5izI2mU3SCUpaosODhS5GXt2HAUlC4ddzloto4LRQUb25AI0QWuh2Llwc5UGwLAfwaP/+5LE6oPW9RdGDWHsy5I4KAG8pjjUYnFFYPKwoRD6JwCiiDUorB/HtatmKEpoJYEtfCWCmJBSFK+UEXliGBcsjlZEvXQQlZYgRzHBDMV0JREbCeo12mZqmZmoddvxVSmsVUwiovdq44oLphaLDyXQpN0O9sMWQi7eTRtO0Z8ON//+IeCs2GoYHkYELTMkYwIDAgYVgQgCUmjAgMGAVEgFPJc0kz2iQChw4FcAoaplRAQdq7Ng6WjRqA0o0K5Kew0awZVRVZAUzRmrM32jb6MEcgKhUbV2AwdBrAmb0J/c0nTW1KwMMpTTekpR6bE8Gy9Ga9Bzool6NIdKmDjFjPgnTWb/JyK+1E6dtTWcSbQpWtSsD9dK92aXdM0iZlRPf+eU0194vSvHj97M/7yZTvHvm8jySd55/JI9kll7/yyPpP5O/llkevZ5/5pZZ5vNLNLP//5//PJLJ//JL//5f/5p/33ZpAAkAAQsGAsFDoQBHk6BgCBrOFTUpaZgzIQEOLIEQYCiknEBgFCtdZw1p5IDXwtdnMtFQbkLqVA5DNZQ8Zwd//uSxOKBlK0pTC0xFwuGt2hVvL14LjKR2OhyPhyH8TFyHAPYdL7kAxVp6EYOCbqTjZKbm4yLnJpQqI1Jvg35VKecMabqtDzafSfbt0zaCcuze/Wr6JCob9X0eW9NqXaZWllNO7FovsJM1iOqKtKVSOrqVlW/nYuzKt9LNS9v8HcXCY0MYbCLYjSYDeQwSBMmASTDKiCyesQZyYw8ZI8FiRhiRkgyRinQYBDByt6/y5aSYZLVwGAU22dpGum+VGmOkkBEdDzJwb4sR9AngTpHCxjuazgDXHYPcdo7D7Nw4zdFddqw4DfOMjwZJuOzgJybysVx/K9rakLQtXoQrOP1XK9XoWaL14aJpyyI2eeR5I9mlaVXL199Ih0v8kkimlXmieaftCll7x49mlVPmfqaeWaaZ/LNLPI+ned+9l8k//nllkmBjDeNAIKAxxwYOMPBgwQ8cC+AeDwQ0GPwYJUATERTPNzNFhpE"+
    "G70FhEGLikxpG9ApyGViMQxcFBgUaNsCAJYFBqZTFBhlKWzKRowu2lBINLhMZCNOxyUG07zQRqJNNP/7ksTlgJVBtU0NMFeDcTgoRaeK+GGIjjaRhhPke9TCKNid8vvXr9DzEQxpUimXn069MfakU859vlShymKZoelG9kVR9qpfVS+p5ZjyXn7yd71+Sabsjx5JI+fyvn88rxkfPJWuXsrA/fPZZH0z7z/Os72zGUzIdFuj1YvsdCzM6GRaK9Sut77aoqrsmja6PIDQQIBmNWF+TpAjBDTirBIMYwStRaBWIQLR2RxCx41JEBIS6AALAIIhEWdWgysFBS+6dhYG+2dDqGDJzAMcLo2TBTBsEuJbzDTZhIgl78xTaNNNI4YhoSmyY6+9VRPzANidViLlgfKkgJ4zv0NUiHqkvsj9TSIeqkOn6Gv3qGtEhlvH6kcgDwhEiBzkkZC5EiTOInIkKNx1Cl+9NIn6Nz0L0nu+QzbQiJJJA9z/3pud+m96bndJFytxkUcoKKWalqyaxCY8UHIQAAAEa1IcRsdY2YM2fYQXNBRoiGINsoGRCCZlsAmJNgIM3wKMlk0WkElxTVTdLtT5iSC7VrKZBgVTNakBt4u9dxpEvIGMQliYRyP/+5LE6IGYKbdGLTy3ixGqqOGnpqhRw9HeEqRaIeTouYwkOMTmK/Valfv5hJDENpTHeOac+F5D35O5VQvvDukeF8VUqGL72R4qZvK+VCHv+imBgZXbG+nfPu/YZ2ORhePJ3ne+Z8+TX8zO8dNWJb6vStFDEa6ZXZCss1XOQrKGnDDOhluupUct7M8rL1Pf9WCTZhAGU5CY4RMxjQ6BMsgXMVAgIQDGFGorIqAI2Ixi7woZAUxOROtOdZhZBFZFVEgIgLMoCwETlUbTlbVuC7W5Rkv02zZY03FtWyLvo6JZDcG2WY2za+7DhHqVnLsHGri6Nas58K0+Dh6vVg8icnGrjfVrpWunTs3jiajcPs+HTpqdK9qdq0/2pNK52re6VzXN3ksr+d75JJJH8ryeeV9JP/L/N3sneeSeSWaWXzTvn72WbvvP//3088kYBofGDg7G+MHjOHcdHjuMGD/HfG4fAYXEG9MBAc4Jw+I8rDtIRvCodb5ehcydxig4UJGHHGHHjwwcBiwRczhrpTwHBTzkxeLuA46GwoD+kf28yMvo3Hk6//uSxOwBmP23Rs08t4s4tqiFp5do+OInBO5TvL4hk5l8vqmmXySn2pVIq5jxLJSl+mVR2qUpy+nYYT4sEqYVSpemm0r6ZIG9RbCfr95NKrmqR9KrH7xgds827uOb7bK1b3dWydffTvp3r2R/M+eyvXsr2SSV/OzSTyS94/llkfzPZ5p5vO+8vfvJ+/VKkWl0R0I70tc7Mb5ay/8LcCovwYAREE7BYZ7BAaFUTg5CahU3TJywxg8wMIEQ4w0C6rZqDXKYvAtiwhaTKY9TzUZnmAwog1WtibViJKQ0BWEKggmvH60gXH8EC5g4H7ECBGUAsretG4jzGQbMoA8yQKQSiVURxlcApkeVGK5XT/3l4whqIh/TPIELnkaSJNySBAmnsJ/wy5zsVVmVIpkMqUT2icqROnwAUYQVXQl719Pk4LU5uBMKTTjTAzELPcPgMkGAABENJjixIraFxkyxwoykDwWOT8/pAMoJWFay7BGUBCl2oFAVdCpCldglYhQmyhSu1dgjLfBdr4PmiKiM+Jac+z4JwTrnyToKIGeFsFGFGFsTn//7ksTngZkxt0YtPLfCjKlqJYelqPn2Tk+AlROw7A7OTsnASsNYnISo+eGsTsnB8nyfQrAzgMhOydH0mw/Omk0aHNHptMptMJlMCfpk0RsJtMJjpv/mgmGlq7W7au66sa3XVjW1q3qx2r3bV+r2vu2p2fjtra1arlf2qd3J5/LJL/5pn6mnefzT/+ebyeeb+byT/zS+eXvJ5pf///14IKMhjRgb4sgfiLLEMxwBuT2rUUSbxaQGrL4gIcrM"+
    "ByymsXdku+mYwlEwCoYHLGC8MAMsxUORwfi8I2c76dUHOjF5HGm+V7O1qxCSHSyMx+olmfM6YeTuuYsyFTMJjJsfLKbjGrD/YGtNPnjtzs2tuM6vbVvAE+1ku27TP3x31sy6Y/YVXj+EMzPt5rxs1fVj1BcDo3MWMUDhk+J/or2OtwqqTEEiSDJGcMPDPWY9NJBRKjmARcxk0xhGGZhgJGdE05SvYWaImCHALpgkxNswQA1dN4MnPZ9N4FBFyKEWbMEZ0wSCGGM5J2EqA8EeGpV59nErAA6OwjzdHeEkAWhXThOIWIH/+5LE94GdWbU+DeXpwoWmaVWXmnA8O0d49h7hnE7HiLATom5MhwgjZZq0mxNx/EzQtXH+JsENJgFGmFarHaYTTFKjBP0SmXqPeJslLw0EVIaSoUipn7Q0zqZUvHjTKp1JK9l8ynl75SKVDXz5fnfSd5POqpJp1JIpXnm8rRI/nm/lfTf/zXh5k3C+MXt4MCmf7eBb/cts/P1un3e3/m/n6+87+dB8ikAoERItSEU4wI8gSXmXAchp0RjTSUq0L3BZIhieV6tK5DHI1QX5yqwzlGmUOcsOKjA4HO4zACHHDRQBZxeCsDBosaKgMP9gY+gEOGCa+pQnFyxd2VheWWgjMtyiyZRPhlcIWpZFZNai/RTv2+v8LIPSCB4Xgq5QUe91k7WfJxUVY57TauhKW/aqAABjT0MiJTohhXJzhszox8NLnDIiiYDhouEy0xcDMQDDQwEEJ5iZKZKGERkgkIAYLTMM2cIJzZ4ESVtBWxcyb4XOGBV0m8bGq2izS5MaTETfoaF1lbqBnT5L4dBTyYzOHUdKMemKvl8XxdNnLps7fN83//uSxPaBnem9Pg3l58IuIOpll5nYXUZRJUYdN1n1fl9WBKioIPgx91kxpmcGM3aG0OBoOcmBaf4NCIeh4CBeuH+MryuXFdeJKyNcuWwSumMJphgWFtcshhXyUyxCviK62YlJiRaENEjqnMMm6bvR4jSIzdCv/Zmqk6vjOilVVCVmX4oxSnqp+fpWd23TqDT9jmZmZmZmBZK8CAJjKJoSRrgoQZPYZRVLSGIEM4VwQDUVBGEICZjDBWFMmhEYVEhZyHpfQABC/ZCFbkW7RXoiAKu4bIvy8tY2heG2rGpXNRdFarWrqwOIvas6tV6vVzUbY9LovKtNlXtZwn0bivaxdziPs3nQrhvnC19XKxXNfalcrms3Tfaji7U19M9ra+rHTr/n93j7zzvX719BjgQOPBjcDjx4OCHjgcBGBRwEBg4PxxoH44GDBjx/Bgx+PjjD8cGDxwfgxwf/ADbdgTMMGJEUw/rsxIgyAlHBBCsCABDKlNl2AqwXPLItkEYMMDFYxDoWiDAiiLZRk0XRYsp2JGFMV3MuTyU3RwMYFcDfGIi0af/7ksT/gZ65wUBN4ZHDBTbo4aeKsIqMNEwAqzFJQmRhkAFGaDQvGA0PlOppENNt4+J4WI25353vp3qnL6/JK0oYqUPQ9SvVIhirPh6eDybzqmSZGvEPeKqSRgfdrfPnrGzPnnIhw5ZH9ZEgosH5ZMv8D3cfjvN3T3ke+9y2Zk0++cY1n9ZjXuP++5d99PmwwEzpkp4hnBBgq2YIYaUSAVJ1xieTKyYiX6U+jkiwhGWQEQItAADZiC0ABgWAoGS1Xclom0WdZQu1MaBUGm6OUpnACmRopgek20WQKSZEI4ehGJlGpklU/leqt68MZDFUvPkPVZsIepBXV6U81Kp36lmQ16qkPXlOpSRL0qlaWhTqRVKlTSyKpoeyvGCV8xvn8z9qfMbC8n8z//+ZqledkmfzPP5s4w5fySP/J5H0vezyTTSzyPpp30/75+NDo0aO44YO+Nxw7H42OHcbHxv/DcHVJbZqSJxSIkFPkaBANhKFLNWZIBYowsMRAI0FjZjVqYjliQRRG62YZKOQwsRlBIOgspowssDHLU1YtAimRgBWphP/+5LE6oGZIYdEDTzXQyq3"+
    "KRWnlvsmyaZKJZkWiUwMR+inyKTBhD3VQmT8xFPKpFK9aHrwNUhor6HGQhyqMgkKl8p2T9VTzr87+dTNE71ofT9TqpVtD2Z6/fvmp4771kePnzUxP30nfSTz989nfvn3m+dWt6OjtK9LVndUersne5j0YlNbsvarI89W2ab/gjpMkZjAVUMwjMRI6I9IQxyUKTEwBTouQXLC4AYYPmYhhEqkA+Y8PioAkaYOAJiCokFh8uWzoUEy5YqDOuoiQCRiQCGByCdfSnhYAIwSZqN52bhvujfN4V5WK4JIG0GwO4+D5HecZOHRvK4e5wK43HR9k5LINN0NzhDx9GkriYq0/UIVhophqNEfZMmaYw38vnfyplFph8aKLeNK80vV98097J538nUik75TyzzIf5pZZlT3zx7NI0KlekaP5XkkikezTvHr+f+TyebzPBR1QxqvOZk9DdqzJy03/5QPlRoqEAABYMGRQgkwKGD4nysCsAg89rMX9e0ODAkGCCIIIGKIlyENGrplplKqjRZyVYiwUVWV//uQxOcD14m5Rg08t4N3t6hBt574XUbRUVIyVUrJH/kompatDQhrSvEm6ZNMUrieJgbCYTTShyGryGfoaWNDCfoeaKY6bTKa5oj3TQxU0mmjtTWrVaXl2rlabzrqx12viYHsTg9B4M8TQeieMieMZQqHZblJYbFpYoV5ctKFpYuUGhcb8bFynKF/9kVqt/X/Wtff//EwwbnNWHPMMM+nPGmC4cuIyplA6DBxVeKHUugYwOATJZMHMFpFx4ujUGBEuUqUcAYHTGdxLlBO5SkaVvYESrdlBVpcGqeXa71+ld1p7ssrl8blrCr1BSwC/T6yx+YHbPKl3xl92gPo5MacqA6CDmYUMHPtTieHwJnSEQnyIrps3Tm99U1VorVNOQROororkxL95riCsZ7Y32W4zSzMPsXrfabe/AqLOEQAORmC0U2qtBiOrwiZEuj5mmdlnWzazm+6O3+URPUAAGMtMMiIJ4Bni5/Bi0C/aOSfCQZIIWmu0mDGMLiSCAxqiFgYKDQDAwAIKZwKWTBJBhbCGUIRwdAsBwE5Zc/gMZLCXGwQ//uSxN+BlnW3SK089xMTNyjFphfQI2zRTJoGOSs2DAJSikwS9+q1MT94YC/Mh6rQxSBUGI9Qw8TJO58Zch8qRfaFSpi+IepV6Y736kVEq+pFM0vnz1faO/ePZXyFPpZu1zd6/fM7E/fvPJ5+xvH/nkfP/Vztv6aJZFO/k76WSWefyzvXvm836k84cGDR4eGhyH8eMGjR2MGj43DvHxmNxn/CigCSAEOVg00jOPHHDkdSOT5UHWCa6mmzp/FLFzlZYQ6TOuG1RkrzSVbiKkTTJZ04TInjQ0nBllKh5f+TgpFU8fvXrRMSFDySKSVTFkfaklUz885UMlVKqVSGNCqVb5TP35kKlSmU/U3VDTMvPJXzydndP/NI9/KLIkCwtc4+NXwCzcYgosvrK5Za+VyyuWUX/1lIMspi3t+ZU7rO/W0K9s0LUsY9BnR/uS1+se9///7dJIoIAAGpBhi4QYmOjAGdOBg4HLyl50loOAgbBhAGIDw4nMdFwaDAZNAxKYYBsAcpAsgDY2IQIQBifTVgKDFxWBMEDgZgqjTkvsMA7BYy1f/7ksTpgJqFt0ZNPLfKxSlpoZeaqVgr9wcaBMiaD9QkD8TJ0fwuitJgTMm7UWZpJkf6aMNEJownyPFKNtEGgPSbSLMA23rxMIwxhiyL8794vGK/mlU00ryd7OfS8hr5USSSdemVD2RenXpHjyZ+/69K9k72b98/m76fvpn0kj95I/8rzyTzPppf5fL/NLwcf4MHAQDjDYPBcccF//gI8DGAkKggCJh9ov+SwPgOpqcruFQEyHkaApYYw5bpMJxWeFo1zpfBjjcHEqhakPJAUB3kgQx6farPlUiyL52n2hynUzQpH6nkevFOdksyn6k6Gv5GhTr6GHm/6mPB+vqRfVKGIahzxwkD"+
    "yIMEiEnIkSBN6EhQpuSTFZE9FXw9/Xv3UcS70HEaSaT3dLpOQJJHULk+mhrNyn9DHHeP2LvDZfb2EnpZwA8vItdLzPTmV9ey///6sTTypTxtoAYMGndA4sAKSWrFVJM6KwB1guPGYm4JKjDQZfYqDkICCAEUARUHBIMvx8wsVmGAKcD5oKoJgwCX0ra6SCjqL+fFTqgTeoF8M5X/+5LE7QGbCb9ErbxZgssrqaGXpjFuBICkizp01bvfF0mdxpMROKgSNdZfTopjq3Jjggj5N4bg3jhN0+T9LMmZ+NSEH8rybuleTZWu1a+R0qLTSMeIt8aM8xgIvorzNE7x5I+XvO0+SeVSSTeaSVfXv3vfSTNDx9K/80zx+0PlVK+l8vl//mezTyzeWUtSkSjmJM6Wnlap3rvp//4IanRnF4GHARgcdiPB0CRMEQKVaw2TOWIhoNGtKL8DSIcKJ8N4nuvVd7eSdAIWhiMBRRK8MVMLTbpGnosNScxyIcciLemgWNfMJ+r2Z4rZFefz1NsT9nZVZMiDFMU0GcvTUWSsYU28NFqLdMKB7QjyRsrRjVdRpfxF9e2ttV09FWVCqlL4r23NW5Yz1s2xU3GN+Wuva/U2m2zldNQy6EgnLvLIABQ4ER7FABzd1FaP5aoLKxkJCasHGHmZ4KYYyHg4aDgQwIXIQkzAxoYtOPOHkeF8zP7HRh44x2TGGfwCMIFJjIFGywBjwNmOjLxILy30ZTrXYsgvmY5z+pBjxj/JiqdBEjoC//uSxO4Dmtm9Qg28XQK+JmkFp7LYIHKGqX0OHWhi8GqaV9DUN45hNEOE1XhNxNC1Q0kZJCTEmQ9DSSLyHloSJpJEDHaS1aSQNJYWg22hDO0rzSrFY77U6V3amo2Ws3De6s6s6v83ePUfOmpn0z6aWV++Rnn/l88vlfSd7O9nfP5HvkfS9/NJPLJNJ7w831XeNVtim7fHvBxn7pbdb41jHzi/////7UEo0QctaTaTKCzpEFDC5kXUwT2Q6RWKMvLmlzBoOnzBhWHgVKJMRHNaSmY6Rbqle5DSFpoQ35OwmIsXYW7zKH/iTTYMirZmWtKYRG6Bv4BuGA6LyguXLjIex4hBQGBkPRyAsTjwzO1ixChiHiNZKJCHJNS+bhl3J0GGFeUVsKyBfDEfHMMB4fQxRGTvMTDNMxQU+KWfS2TindUVHuo2/nSJnGU6cd3CrWacYtIjt1Jb5GoAwAAAMmiMZCNsnArI40dPYhBkSZgJEGZ2ulHxUI0vEIIOSgZKHB0fUmE+y0w0MjLBwIST2ZuzBHlAYHJVGGCPw+4/gwEwrR9Fm//7ksTxAZzNt0AN5enCw66pVaYjWKHwTUmRNHRpEzTKbVyuajTdplCFYhSFpoZZpPzFMU23poPXibRD+WaV/MaaYRaINqd4h6HIaqGhVPFL19oUz980od3k6o71/M+k/fcCA4wFBDgAIDAfAgQwwBGBAcEAxgOCHAQAECBDgAIcFjY/UqmnZqM/2osxVdJVle3/+AGem5hgwZKMlgBOpGQSGkQCVicDJ6gYNT1CwMRARgIyQg6/jGBKNFYZ5YADBwciAjAABJEiDguAL5Xw6T4BgzRK2ui+KRiY8adVXK/XSoaBMZWyMs4Z26Kt7oUEbjKn2dL6jUYZzG1cL+oYyzhmNDG6ONOhRuTRsyfp+QBgcAxw7wFFIdcDYLgeDIcTRJpIA50feJhEhQIBEmhQIkkugQEySSXJHoUSFG9NN7ul9OTNDqbg70zSjSAytbFjIhah6IqI4G9cRJJ42TsaGXCYv1T///8FAEzjkAjB8clSY2BSlgO0oHBlU2XIyFwB4KBnJhxiOw8FUygBeD/Bcyy9lbSwQHZS0x3pMOkFIspac5P/+5LE64HZFb1HDTxXQ003qIG0j9BMYgGQnqkOpSGmFUYKKJcYKPV6EzJpMmE+P5Nj0O2QvZdGo2z+TZMzTQtqJehYvUIE/QhNjPYhSB70ZGAAyRGx4UnjBU4Z"+
    "oyCEBsWMQs5IEMMQMGJUc6kmZ9ZXZxQqNTjPYbc4ePzFs6zDKM5cM2VqmJ5wLCyyIwT6wUQpyC+3d8u41Z6MzGDew4wYPPAGUCh4eDAwgA2ZiECVIvYdOh0rQKHh8MdywQo7v4FwdegYhDwekEBCAtLJUxC+CYgYZjwcvB/F6BbNI9uOkIvtAalDwigo0MQ/tBHhqgikMHQOodA6EMaQhBaCboeBrlqSYkBJQ7UN5J0MJAh6GckbQhq+Wi8hhaoaWI2WgniGde7vule66vanZsGw1tas7U6VrV/+76tau6dtbtrdNTpWdr/7pXf95K87yZ/LM/VMnmfTSTzTPZJH8sowOj4weMxo/jg5j4+Mjw//jx3/wvC1AE9RxBCbJQpIfNIQehagYu5NF8XlW+zks+OBoIBa5kqSKwEUXQAj1yIHuMiu0F/n//uSxOQDl5lBRi09NsNrN6hBt5b4+ZMAhmrrAuO8jSMlUKhSqRToaeKHrxImhVTr8y8earHAqpT4VZflWh7SfRJDulO6ZeUy9O0Pe+UzSqUyqWdCWpiappmLsLJNOEk+SJgZD2+RIH/7t/YpgH9ZgL1r4/3sGuPu1qZSZeoZW0lUxt7isPbP1bd9pdOv86GEyS3thcKjwwBfzIBbm7GmkEAkuds8gnJg6EBINbKsI467xEWJkBfkywMFEIAU+yqD0OhZ5TAueMlU71Om605IHTsgFPKBoBfgZJhgmgaRoP3zwxZU0+fo5HIpDVWbb18YRtmyYi+8HqmVbw7UPL4ZSGFNO9POcy1LId/aEMlfKVUqR55Hkilmm8r6dpfd4wMb59/O87pra30zN5p3jyfvpZJZ5++m3750v6X5Irl2lPLLI1Kk/kVKRyK0lGZDSjL5p3g+pTSIQwsBNwPzPjU6woVgMANHKMpB/UJjllgEaqOnMKAjDwT6FVYOCoBgKBVRWIIARWg0wAQgODIPVWOgBRpWCDoNaCTAxCTknLQtCQmn0//7ksTeg5ald0osvNcC5bApAaeO8CNk0eNg0RPkwJ4mRsClplMGmaCbNE0BsilJs0yPGKGrHuMIYgagY4900hiHL/HKORo68hy+vrzR17oe0Ly8h6+hy+hvQ1DWhDf2hpX+hq86dO3aEKxNJp0mler3Tv/9r7s/+1fu3Std/9rdu+rWtql/n8n/kk6mnTiSjtRYRPKlGZb8QiMwYpEZ5eYtoYaWhUFxoGRp9oyMtXotEZKgZGGPAciGAaBSFxa1BkucWfSqTaJTAwHg9MtQ1LQlBpjrXbs3iPIG0EqI45kMkfD0EPRaFMT4l8z9CEUYhAZ0aiEa7LvIrGAfpgj0F4JiTUtS7mki5OzmkwplCDuTSaLbRXHC4VULe5OnWm5bs6zZxbmr4bHNx7qtJ2ggyax7BO7uRB1mo1PNSQQJZKRdsy4our7a45ouFpL+bn5vf71/v1/+qr1///IYlgAgAABZzBZQuMMSXC4k+4JHNTArGkxFlA8hDgkAlngFFBTRHASXLvQJsVS1BIxixc2AhgYgTRuYTBy0gxEylLRTKAESS0j/+5LE7YOaKVdCDeXnyw83qMWnouh8psPkaiXiLNo0DTTEpsDFRMvNhDUNU8zzvCfPDFlVDx+X1eMk71VO9encr3Y/mtW9CUIdMKIkmkRxoPp0SmTaNh++naZvJM9ke95NNPxSdOHzop5/nD58VBzigCzwp4q/FSFIQJoEujc7uf3fpOT/Sc/9D0aNIX7/0/39Gm56fd3J/9JLuT6b+i////5ZoEAFSAKEAt5eo4BJD0QH2qBcQiEhi8i1yy4YWMIJMUFMKKdFEl91b18FrpcwRHwmFPk8zoP20Gjed9X5OVwHzpedA1DgPw9H5CHY4HA/E+5QqYmNFIEtRJA5ooGAML6NZLsMiSSw4Qxn6c0TKCeaqTInq7oXF6sEcMyX2SzdfPf92+lrZuRSME2Le6sepTndFeQ1URDs08wQgMuiZ0fOxtzzP+/b2ZKpl/8HNhk8"+
    "pg6y85JgBTjycwAMCsIBTQCTAIW+l+u0AhQoMMk1ESABeSwZAUIt22RFYINpyLOLAU04VElZhbgBCSsKW+L6tzWaX2TkbZOVtkP0PFlLPLSt//uSxOmBmpG3SS09N0qxOClVpgrovQLIbK2rZS6kaNgbRdFcrC6q9rVhsK12Ns3glpvjaI4+CPJwcAbysHuK8rCcn0K8fAbJ9k4OA4TeVqsdH0aR+u2tWH6fhpK5rV3NPzvfK+lfmmaLyV/5PO9nfTT9NmimPP0dJI+m/Uzx5PN5O0v/J3skk3ne/zSSTQMYcAAQYOCGBR+ONB8ccbjf/+C8BMEjGFpkgzVQ80gKBAMQB2GtRXXqkXMiuYcuHBgMuZ9FEvmQNWKwbkwczUODM0fZ9UwH6JAWSEk0QlCk2hfQlCFYf3ajSH0f6sanaFK9Xn4hTrtTtWpkpJk2jUwYE5hphMGCmDD6LRsyNTD9MyPppp38j6Z/PI9eSTzTPO+U3ePZ55fJN/RjBMyoyOGNDDmnZclKIMNHmlSrIhlqhlTHP8p0RsUNP1zzvd231gCBVExhE6xARCTwKBogATwYbEYKBUOjCC3ZQKZEARok1JCAYaQWQgC4NG1BkuaNEWKCSoaDkoNBkxA1k0MY0TGHqGKm0aYpgGymTBJcYRoj1I40Hv/7ksTvg9v5wUANPFtCrKtpQaeWsSIMWYwJTAU70gSpJ4WMTA2VJMOVDlIqmk8S+mSSA8iSvlPMUSGlKqZpZ1RN++PqdTyyIej5387XI+nkV0zUzu2FhmmZpmWed+1ys711O8l8zVO8z/m+SECgsJM5TludylMFKjGOQzIiIx41nWMV56FOVD5ciE6V/8I4qASQiAQMwjhHUaTJTUeQYzDiRgxMaMyGf1RlH9GUOMkCwwRMGhgcFgxPlGcrGUDMUeQ5M+6iiepZpkD8FG1oWTMf5MHat4/D8PxXISmk2mlahSFD46bPwmhMz8GyhKOZilNp8SglUhKJUzMMkxTFeSGMbquOAVw3zhN1Wqw3XTrq1XNbWJkAlckJOIXppvTD6TnoUXRnTgp5w+cOCk+K+cPc+cOHvxUcO9zknuQoXI3ORJ9D/+l3I/+mjc7pJfp/vRP6BL9Ppu6Sff0+gSc/9/////OPaoaAgZcGyo7JBkoXwLZYi26EpxHFTrYiHUH5AuSR6CRXQqBDArF6pk3RbdA6zOhYxXGruzgTSNTaaR6JlTD/+5LE8IGZzblGLTy1y1K3KOWnpqhwm6cStOAeKtdnB3bo+O1q784+rWonyGm0vIc0NC+hyHG13asa0L6tViEq1WO+/eed6+feSeWR7/PPJNLJ/5555f3j9qmn/8zyZ5K/k72er8MpKAOih0T3EqN4BGV9CIK3AYzl72ck+MCbtuFmB7y5iQZ9mwkhETEyAMyJYuSpAvgh1U0BJBGwzZsxhsAFRgrcS6ASAkBp5F+FMgx9ADdS5Q0Pb9iqeaY8DEoJWGpkemgYRpCTGObfTKMMMlJgcxkPEUExkeNK8YZYBzPR6JywHk0GSpz7PORDD5E1Ms7Gk7RulKdpkqac+FIqVI9fvGlVqt++Ot/IxTvGV4yK50xM7A1yTq+RgY0U6kev3rUzMkkvmYex2xVvohCORwoGUwVKpksRCo68TNaIEImQUKLRiKxmKVUKyVZ0Oif+Fqo10MhGiYYiNg2OIRhhMgCvhCcSFiRlAlG1GjCGDahCBAb0aFCYQICBIVCoqgOREtOshwQqXZQtyElF+0SBGRD1t0CDcKGNLLol3LubKXZX//uSxOWB1M0ZSg1h5ctUtuiVp5bwbGKNt2yqNrMoVmpy0FBG4w3Jsqz40ztJSMs5jSzaB13QfOhdB1VPvivujjTos4jdFG6NnTqOlGnyjdFReBwAOBYqFYHAec5093J9MGUk3IUSaBJG5Cj6FAh7nIkKB3T6X6BCkm/u6TvxEiSe5E9A5N3T71Xzkt9ytq7h6vNzbj0ZPUAQhaBNB4zGxOBCM6aG"+
    "XgmkSGBoKwjKwcZBxfRHU0AgE0GiMoQTJto4sURYctBWmGqYDpvAY+YIfD40n780kSiExOjCUGASs0jZNueQ0XzySRpnevzEkaDYeTyzIYplVO8VbzvVWqnqpeqd+0rylXpy+tCkkfqZUlFciTWCLCSBImsmWWRKVyi1EeWHWWRLKUpfKKKX6+y/nt/K4n1NfJ+PD9MXSHSoVExMg9CRTBkUuNJR7EIqDAAASmklDLQVMmBgYLCC5ZlBYGEJmPFyDTBSNQXBQhvWGEujmWAxpoRmoMN+2QwiRgISbBBoC0gdTcvqZoamCYwACWqtUlYxU1IixJDFemAMEQNGjP/7ksTuAdqRi0INYTHKxyopVZeaqkIajx6CBjERkinUsxPx7m0WOYwVWWAVr2Y+VKZQnb0+5X6lL8ToyzKJ0hr1fkeTzF/UhkqVTPFS0PlWcqHKhkmeu2J+yTME8r15K1OkLdtavamruj+a3bt0rHfamp07VrW6ledp8vnkfySSvUOkfSzvvNPNO/ezvZe+eTP/5Xs/eS////zy/+X/WBDCXTCAlAXgM2bR/MWFZmmszuM00Cq5L1PiuhNBcipnLRAlSUTA0ZBNR+lveIQLGzqxGGiP5jRR+v37PP3bLM8RLJJ3qTYmu7g2OZVrhP9rQBmJxbUDsjCcUaw3YV6vdWusrNUg6bG7bdhW4cbaxW14DR5JLwLS5jPY9saod7C1QoMO50VlU5JyuQyrVCCVaku5mpXeZUdu70c9/f9Pr7emkHBVBAARYbHhBHhGGbBmxfDSM0hYMxGauTDgppfy7BK0msPugw4jiJLmCM1uq01qCUZfdhIwaiwy2BlMC5YCMUwWitRBoYwfwak0SODUmESlGPkQCtJWjkQY5jGwjixiYlj/+5LE8QGb+ZNEzeXnwoq3aYGniniXnwkr9UKkwifr6HEPJ0ZJDDzU6laSTqjqToehhJ1WqDJPOeR8eEqk6rVL06UUp2lTv3Uz7v2VjVyvezPp1czSvZXjuV8zPmF9JMxd6/fybu4ZtI/fr76WWeTvH0z7zvJX8k0/ml8+t4xlwyjeulPU9hkiATQABpq4wYIMiZSisZeGpyAwDUSIAhHxRpFYwUNMMEgoGiS+2ojDFmNus4yEMRUbKYUJkQQWAVOhsjaCMFRWTko23U4TpU4beN0CzIw3KgXa2qcza0LcW2olaXcuzouitF87dNRuOwturxti7jaJyTtrVwsTWrDjJ2rWseasVjU1q1XG6bhwKw4nbWrlehTt21qxWunbp3/0T30z/zv/PNJLLJO8lezTzSvP/JL5ikvLlxtxoWLRsUlZTKykobd0saZvRnc9P91va1P/EBcqMDVISYJIGMUHJblyzVABYwIwRZ9JBXrSi+8QIgQKYpHCwALB40nERGAxm+TO0EgsNIgDpiwNfq/0FlbaOhdZ1vfChfF1XSoKOMM6//uSxPYBmj1ZRK1l58M8N2iBt59gZ2+VGm0+FG6jOXTo3Vdd8nXdZ8fTHZwovQOs6zrRqDX0fV+aNyH3AUVAOKhWBAr4oPo0KH93RCB6YgQo0z5973pIUk0nJv70D0KFI+9ySaZAd7003mJ+qe7UtD81pZV3Rs2yiGrMtR9UfI32U2LY6TSHr8///BeOI7R8z6sjCpinJVAkmGS4ORTd4MQt7GhYYGDDYAQSTMwAIQBhwwIAmAAviRD1/L+IBhWAVw6CnYr4B6K+PE4T7OENWcArpwG4cRvqwnZxm8O9Wq8V0WM4ld1arDgdjvCUEebp8NbUcKsdKxWNQ/Can8hSuH4aSFtRNWtXNSEFq7Keabo/yzd5NI9TEkneTKh9I9n75UPJHs8/e//+ad40SvJJO/ll/fghgCMPAwMfARhoICjDwUccAuCRBgoslxW6GNRtyGoTZM9P/gozMaLRGfBJWSDaC3piwYNG6NoigX4XeX2MTDSw4JDIAo5dEs6ogtAFTXc367TEhTBljlGITfo2QOFhNmbIS4lwxR6z"+
    "ZElEDMV6Sv/7ksTsA5hdvUYNJH6DK7doxaeKuA2pB6zYeiYEuEzJSh0iHzTSmGT6QNWTw2mhVKchsioXySSnk0rzwv6mL4I4pJkNPFDnj5Tnapz6Ngy3y89XlT2I/JZ5O8fzsD1+1vppmd12aZ5J5GSd4+a2ud+8jz4r3Cb6eeI5RbY3uu6+f1tD3bOdb1mmogLt6IsPzs/g+c11jP//+cJEriTARhhZo/9yQISbZUnU4SrZLTKamYQZC4YwjgpsATEuiZMsiFyEF4GJFIHWk3daSEK00IW7uQgsQIYqIMQUXIaYRKSUI98ijTMYl06JUiGvl5pUpPiwzqtDX798/fvi/n2XxDnh8r8qpnVR3PpjvQ1VHzIvPJ1IpXilJKKUUTKWS5aiuHKAlBJfAw/5PqLLIrWtRa18pSSQm3EJD5bu7nDuX4o6I+ccejb/FYyoI+9zr///vlUEAAm1aiQo8qEyck8t5OsBaAgQY0KQBFruoX2ERND4I9hQyJJQgWWBrbiIaY0aYwx6BIsLkVwqEXYQmCyDclnxmiU4jQVCxluSK7Z24xovQLT/+5LE64PZ6WFEDeHnytejKQGXmuEJg2Gr82gc49BttbUPSrWtWui7D0OhHuHQfADaTkdosI8ydnz3SvJ0GqajdN8+h7K9XK841afHa3TUfp+Nat7rq9Xq52rE29fSTptMTPOCAAIcGAAGCBjAEHHjjA4wMYDgxxwMENBRwYB4IYB/BgMAjRhwECHAQCDHx4MYceCgsCB4D/+NBgJESEOCIUPOnWFxqvSYsGBRQKh4n20l6hQACAKcSkx4+56EqfL6NKdRmK7hgA/cEP62EAgAwsKSgVKj/iYAU+KxTo4BQwH4m4GSuj4JigqFB+EBkuXAULA4Yo8Kg+C3ciGxdQYEu0y9S1V7ZQoOLCUEhKiDguCiJxCjegTRoUiV6TtUlkb3NmpinuszMvVZOxEKoM8syGdlZSneSy0Uh2nMRraKdaq62Z1Trf/8P5IIAAAUaImZ2ORBzRtjzzQcEGnCP5AwytD3v2nwQSM7QMYGzEEiJxaVmwc5UIg6Z7DRxiSbIOKXEg1H8uMwZH1yn0H2LqPhCx9IW6TTWP4JkXquVh+psL80//uSxO8Bmt29Qq08WQK7NynlpJa51aaHa2pqTJNuUA/g4RnD0og0JEwab9HTilSI8wp0U/TZoLzS8UxPyxKaVDZ2h5M9ePZZWl/POppXr555VXNPI+fT+fqhUPZJV948evpe8Y5307V+1KxqduubqvV7o3urv2pqVvdOnbrtXmm/ePpp3kkkvez9kfyTTz9+8dyyeeR75pP5/////2GeYw5kwJM0BAdUn/FCEUgQRudkvc6j4L/CwcMBmDBmCYptFgEtBisGslTbTaDggcxkr+qnkwZS80LyHBjnwrh7q84lc1k6N1r4rrWrzhaufa8SBoaEO680Id0PLAhhs9DUOQxoQ//tfdNTW6a1Yrlc1/9Xq39qVjzvZE1/LI0yzvZfJ/L51X5vJ300/mm8s3eTTyzeTys7uYcH1ZTsjTEZbXncrtaR9CpR7STZLfpT/8Y28lBQ0ccSGW0JmIYABoxo3GCQw0bRsMMA0WBgCTyGURhIBgF0rQDQiY2KFhhaJloBalu34BqVsTEZQGMLIt4wgvs9JeDfNJHD1oxEmyi5UyaT4P/7ksTygZxRvUTNYefCvjepAaeKuP8gYkpD370sZAHz1DDHVKHtCmEkI58fKHivnmd6mPB4diGLxlE4J0SYkCGKQvhfzsVE6oeKZpXn8iGSKd8q2N6wq5/LI1zsE8zt4yvZu+nZ5e9kmePn7D5GWN/qu8OnK7pBrxC6EYZARvMkBUdEfpzt9IBiio2v////pDNhIwgCEqEybbCHsAngCFg4EIQgw0MUTIQMtwYwJgESAQQVgoCJQoJhAxG24IrF+060Soyh8X7WbRLITmTrXcs2MofxtFaMxlOmNNndtSuG2XYFk66tHrVwuxelYXUv"+
    "XVytHqDqV7W6Vw2idunfdG51cfbUi3xtGG8TSrUnVanme9pmeTSyTP++fyzvfL5J3z6aeZVvplN1NMqf5XiraZp3r2TzPpXz8LRQA4gBBgK+CEqBkmyindLjPj6NiVImbb7R1XfcjL3bfG///AYYAACyaYoPBgIDMU1B5cwYNCMxgIMCoEWWosI7lYta4jKuwgHLWO2nujK8Oshw6Q/0PeNBiIcOpTk/NFfRxyoaikQi1Mj/+5LE8AOZrStCDeHtCzW26IW3jyjEcqE01qwuqNYEajzhISnUIFkxK8GAUAkViggI0YMoyICBUHT6aMVvIkQLLlT5nTlm8PwgJ0QuhRo0KN6N/TRI0+gQEaJEmhOPTci/RH0CJ3c9JDKFbnR8P//okPf39F+56PpJd6Ur3+PnPxTWsmaPqD0OYoF8uHibaxGWlkWHRgxzoBRkZAUigOYGHIsBAsoAzscB1tFnQqDCEGAR084IAggNTDJA5FZJMAgxZ9A6IxFoI4g1hZF9SFBISMcCGNMy+h7+ZUF9fL86pVKHqhVPZ1UplVMSEnLxfVKHrzxTqknb98/6mRT5UochqoeKxEMzJO1PXjW8k76VklY3qvkct4bXfbqtuXPG2yFgEjEqxzIE50oW48aHodHDx4ej4/GDB8cHRmPD4dKyY+i6llIk1Sal2T9W+CaTCf5VAEgIg4lMDLT8aGMmukYyGjBFBoNDY0NB7AAaLhwY+hWuFxhkCfRRZmyPxEGBwMDAdg6Pcag5+S4D8J7RhmipyyF0H6Njj8Qsf6t5/K8fybNN//uSxOkBl+FvSs09MQMEtejFt5axWH+rUwhKtE3LJ2aBMmof5SmkMoT4lqJNCc0TGNM2H5pSEPRhoGkjEciU0/U6kfqjzSTTpohYPIe9NG53Qve9B0Duhen+5yb0khOmk5/S6T+hd0ukn39yaLpdNND0u//9LuIjqMicn+hd/0CNzn/vd0X6Dof+5F+9D/+jcmjQo0IwKveADQ6WT8Pk0Bo8qAACHAAcZIoB0AjlLBr6QhLfs5ka60NV0LBs6oYefpJNTc3CBp4r2lR2blEbCebGxQr7g9UqoNJ9Ir2Jg7MinT14ySMqEd+8Z37EyMTMwML91PI9lV8rLJNI4K3efbtWqZVbSmnsiGKt2yunnV0ks77yu5YHnmCn2NkwKCh7dqt6d6CDCJiBGqV89Ksc3KRPKTLDZhpWBnM/fMVwtfP2g9uHVQQAAZzGJgEhBYYHa6mYZBpjYAmEhuYlAJCThQMChoYGmKQ4hash8fMVAIE3wMYBMZJJ1UFHyFjF+xhXRjjEAAJNU7C5in40K4fQ8B7EcrlcTo4Ferw1xYjdI4JI7P/7ksTvARoduUItvTcSvbQpmaeiePsV4do7gTQ9icug7xWhog2RXyZnGWZMDgViudH8TA0h+q4mTU76FtR+uuj5UWiJ5TDTU7zvJ+8lkae9lXn0k72aZTPGF68YnjKj2rq3zSTyTNUszxtdXzeWVplUvaJJ5pvPI883fvZX0zySee0GFqz/1rfcPdZswbS6rbG/WTOJKzatu0CL//Mhk6jhhCYibhYRMJhACGhhqjSlcIgMv0gsXLS1gVBKJEA0MIJ4BLPUzlmy+MdGDFGCPWMREolMGmYr9MJlGD1Pjaf+WeVEvhhI0xJn72ReVE0kilfzTNKqkUs8jyVD37+RUvep2tXK9qVivNPun0r/vUbLMPD46HRg7D0bw+OHRg8PDPDmMGjxgdjA/jt6PJS6r7IV57ulLqdsrstqaZHR9M+bOl0bcwKhACoMaCAw0djrjxMah8DNgw0LAUJzHIoQPIhOQAcwKEwAMS+xiIvkApKgEBlScUBIlmloHkWeAb0piykYAiFIgFDD0/S+qKL80qDa1E2E6GgOgyWkkbX2TLqV4zD/+5LE9QOc5bE+rmXpgpq16Um3ljhuMbfZrT7v4qdkSGDNX5SogdvVGkvoHhcVeODlpwWmFAUCO1IpJEVPSead52pT"+
    "yD/2/r/P4/z/v8/E/SzsSyryr8Lz/5bjd6TXqa7Tf8bufcvUNHP/RUFHZvSm79DQU2dicpr967f+ns0tf7tPcq/l2/duf9//vWtb3+W/v/39Ydt73/f5vD/3/63hjlzG3zDklk0nMf2w/yezRxSOZpQwKFi75g0wgIcGTA0Y6BhIDC5xkwzGYQyZLBJkIUr/g4wgwgUKHga3Gs3pgKAIV4QASBSLW4yjCZewGfJmTENLMzDxvFWzpXzMNgMDEk4iOGk0gcGQAqklNyhmZay4hPC4S1mVKGrABgKYY8Cjsrp9pVXqXKZni4lH4Mg2C5MiemtBDAUJLlL1iMpvU2VWgZqqviwxm1erWgF4G7vE/UUdOIxpvK1+rjrPeM1QUkTmHgis7Vj8O0rqyv13UTnSuSTsMPPW7Vx1dx5WyzhuYopmR28MLlTt6m58UcKI0cPQ1cfmRw5MZz8/KOflV3zL//uQxPSAHgGtQBXMAATPxGeDOZABLetdxx5Qw262v///+f///f///////KQNCbyHInWi0gh+ZmpyQRuURqdh///////LLdzLuOOt7xrDTSpMQU1FMy4xMDCqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqoAAGSOMZgEpj5c0xDQGsaLLMlaUsZ+qF2XdltwFAIBUcAgqyJKuaChOAwCUcSSeZnDQUJwkAknI08mkUWJBUAwUs0AkWJTnoklppHTSMtVV6OpzSM0Slqre8y8zlVXmt7zOVWVVeZnvM+q15p5me1UxyWzM+pztVbM7Mz/VUxyWmkZY6e1VXmfMz2qtYlWIqEwFfiyC5DcX9Bcjgp4r4rgpsXVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSxIqD1EWk6l2DAAgAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==",
  tire:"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MBG4eE1SK5Qll2EyZC7dlWZcdLLX5WSIZKLK4axQSRuSFw6CWqBgMzImD2STMmYZlyI/gVJDlWwtXoTp4hqjBf6RlenaWL1yhvyYXh9JZSREtIYEtaWyQcn5cUk9IqMC+bDghlscGSYPZkJBXPiYUzYnl40EtMRCWdEwnh0knJ4hI/y6JUhZ8nkTg9UGWxSnGXQ0jILurjgPlNk4T5iC3mcYhBy3EkG+zD/JAcI4ygQI4zYMQeg9SnIIfpJxuJ0f5PziIQXc8hwHea49B3GJfFIdolwcQWRykQwHEAb/+5LE8AOZKVcyDuhTjIi2J422PymScingBwGESFkcgfVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVWJNebq8ixl8s4ViQmrHBSQKgZKX4FhKliD/UjKmZqcFxhEFHhC4uCwtUKpmxhiBITRsDYpEYxYeZouZsiyRqiRaBEpYBAlhJSyR6iR6J1kTVEi1Ei0SRSRsJGwkbaJS5bZbKtE65bafKfKuZipinym2W2Wo10aDZQZFMVRTkiqKYkllFFEspJLMVRTFAlFMVSykm5JSSWWlFNKTRTFUUpJLKTJJZSSKY5hTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV"+
    "VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSxI2D1RkVNAww1EgAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==",
  horn:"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",
  pop:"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FK5lbwp2MSp0gwoKtjZSKTjWo2zdoxSNLndpqkxBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqAE1XyEDEbavOSAacxYx7DjOVDLOMjJGMTAVYTRwBTPgkQv/7ksT/g549owpPaW3TEpkhRe5kqBEzDUIQQHFoJhlhjbxoGhyhQohLkC0EyaA0DUILoPgwUhJCDYVQGhFlBkxgtR1FRFbqK4QZCopB1FdRvNFRFVnCSTO3yZy+bOmceka0mHo3JJM2rcaKMtNhqik1+LXJHft3NU+4rZktPumyw3+dV5tD7ylookHdTQifexzOtqMCCmWI3RtQYMtACYiMRMYDIcNn0GVttbfiyuXuayWv3AFyXXHLQOdGExrtrGkA8PGEyqSBlggtND81zEm1NSQGLjQq+2GIlMg2IZEDy5NKDBHdHwbBKsJrJ062kad1fBezNqVu4vhbWr4VrB8uV9GhXz70noQCs+NeQZ9JR7nbDdZogQWGWC5I2LtI5xLK6tLXzY64clE9rY840Q0AKKOQ01RaTI5PiMHkcUBBAGLOHaYToZ5h7AjGB8DiYNQAoGB3OeETMN0FfpGgoKgOMEEtkjkp5YURAv66LEU31x3VL3qTsT/cTJrjTZl/nSn24fJWsgGAkViqHkKhdYGgBABA96iQJXIKA0CoU1wrgvT/+5LE14MYHLUIL3dCwe8So83MsKBYhOG4oEk91iUor5v2UtrYebTU9tyOpfVbQQ+XrVxnJNqsypQ2oZHfOp4cd8VaSTfHyR222uevZspVrBa9"+
    "Tq5t+1W6lkdjKFWj2NfYuTUXzfJT079zdytj9qlgQKpsOj7GWwKiYEJExkhh5GGWIkYOAv5g7BiGByCWDgUQMCiNAvgIBwRgbmCEBeYFwE5GAdCnQZsnRLNCzwVADjPe/IXQWlL4rxRxkzDVhW9XdYdFnLirFZzSs55fdKLL5b2moJFQ0bhNVb2TuDDr8w7TRJxp7yzlQJVNO7ztEcIs+Mz75SdDdKKaOd3zJZ5NNKZBrkp5+zVy8JdV5OeTS1vZZHnM2l54bbvdPWixLvnJvOtijY8oSa+Zz+jNVl5ex0n7pXL6nr1lx1Hv2esma5cH+7uZvt7qy/fjfqDBqkxBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq//uSxP+DGY2jCm9lKcN8QN/J7Bm5qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqCAyrk/zSGJnMDYEQwXAjTaFjZkjBETK0B7uLCy9KiyrnkL/F3kNm6uNEneycJxs4iABFg6LD0oWc0VZg5D0Qh5rColCEpxWijiRor/K00NezMwtXTSqkisqqqqkklC1w17Mq7MzM0CwsLCzXK7C1qqkirNcqqqrWqrw03qKioqKqrfPFyKiwsdw2x0C1qpIrTKqrDX8NJtSStfIqaqkirXPqSKm7ewdB8cLCpIqb+xxR3DMHQNgbA1D1SRVVVYZrJoLBqkxBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqv/7ksSbA9hqBO4vaQPIAAA0gAAABKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqo=",
  brake:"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BtzAHAoBoBCWaxf//MD8GAw2xoDIBHoMFkHgwdQvkBLaMZTlgD///MN8G4OB7MJQJswIAUDBCBhMC4AUUADVtfiTtKeb///8RAWmA2BEYBgG5UBaFAHDApAVME4C9wccI04UbbF////4UAUMEMCwGgJGAsBGKAGGAaAgqgYB4ASYMNTbxU12gyqx7/////8wFgMyIDEkARVcpEgADYGhYgPS6SB12llNi7S4R2U3P//////9LMs0kKmMCQBEX0QFFkQwoAAuxCsugkiiNHaupn/+tnWlWcelWf/////////6tJbUv8wEuqkskumShMLtrvRoL5o5JcqvLbImpVf/////x7Ldz8fq4VZThHaXUdx1dkxBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqv/7ksTzAC559vQZ/wAAAAA0g4AABKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq"+
    "qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqo="};
function loadAudioBuffers(){
  Object.keys(AUDIO_DATA).forEach(function(k){
    try{
      var bin=atob(AUDIO_DATA[k]);
      var buf=new ArrayBuffer(bin.length),u8=new Uint8Array(buf);
      for(var i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
      var done=function(decoded){
        audioBuffers[k]=decoded;
        if(k==="idle"||k==="mid"||k==="high")startEngineLayer(k);
        if(k==="tire")startTireLayer();
        if(k==="brake")startBrakeLayer();
      };
      /* forma z callbackami: starsze Safari nie zwraca Promise z decodeAudioData */
      var p=audioCtx.decodeAudioData(buf,done,function(){});
      if(p&&p.catch)p.catch(function(){});
    }catch(e){}
  });
}
function startEngineLayer(k){
  if(!eng.layers||eng.layers[k])return;
  var src=audioCtx.createBufferSource();
  src.buffer=audioBuffers[k];src.loop=true;
  var g=audioCtx.createGain();g.gain.value=0;
  src.connect(g);g.connect(eng.filter);src.start();
  eng.layers[k]={src:src,gain:g};
}
function startTireLayer(){
  if(noiseGain&&noiseGain.src)return;
  var src=audioCtx.createBufferSource();
  src.buffer=audioBuffers.tire;src.loop=true;
  var f=audioCtx.createBiquadFilter();f.type="bandpass";f.frequency.value=900;f.Q.value=0.7;
  var g=audioCtx.createGain();g.gain.value=0;
  src.connect(f);f.connect(g);g.connect(masterGain);src.start();
  noiseGain={src:src,filter:f,gain:g};
}
var brakeGain=null;
function startBrakeLayer(){
  if(brakeGain)return;
  var src=audioCtx.createBufferSource();
  src.buffer=audioBuffers.brake;src.loop=true;
  var g=audioCtx.createGain();g.gain.value=0;
  src.connect(g);g.connect(masterGain);src.start();
  brakeGain={src:src,gain:g};
}
function playSample(k,vol,rate,when){
  if(!audioCtx||!soundOn||!audioBuffers[k])return null;
  var src=audioCtx.createBufferSource();
  src.buffer=audioBuffers[k];src.playbackRate.value=rate||1;
  var g=audioCtx.createGain();g.gain.value=vol;
  src.connect(g);g.connect(masterGain);
  src.start(when||audioCtx.currentTime);
  return{src:src,gain:g};
}
function playEngineStart(){
  if(!audioCtx||!soundOn){engineStarted=true;return;}
  engineStarted=false;
  var tries=0;
  (function attempt(){
    if(audioBuffers.start){
      playSample("start",0.85,1);
      setTimeout(function(){engineStarted=true;},1250);
    }else if(++tries<80)setTimeout(attempt,100); /* sample jeszcze się dekodują */
    else engineStarted=true;
  })();
}
function initAudio(){
  if(audioCtx)return;
  try{
    audioCtx=new (window.AudioContext||window.webkitAudioContext)();
    masterGain=audioCtx.createGain();masterGain.gain.value=volumeLevel;
    var comp=audioCtx.createDynamicsCompressor();
    comp.threshold.value=-16;comp.knee.value=18;comp.ratio.value=5;
    comp.attack.value=0.004;comp.release.value=0.18;
    comp.connect(audioCtx.destination);
    masterGain.connect(comp);
    var conv=audioCtx.createConvolver();
    var irLen=audioCtx.sampleRate*1.4,ir=audioCtx.createBuffer(2,irLen,audioCtx.sampleRate);
    for(var ch=0;ch<2;ch++){var d=ir.getChannelData(ch);
      for(var i=0;i<irLen;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/irLen,2.6);}
    conv.buffer=ir;
    var wet=audioCtx.createGain();wet.gain.value=0.045;
    masterGain.connect(conv);conv.connect(wet);wet.connect(comp);
    var buf=audioCtx.createBuffer(1,audioCtx.sampleRate*1.2,audioCtx.sampleRate);
    var data=buf.getChannelData(0);for(var j=0;j<data.length;j++)data[j]=Math.random()*2-1;
    window.__noiseBuf=buf;
    function noiseLayer(type,freq,q){
      var src=audioCtx.createBufferSource();src.buffer=buf;src.loop=true;
      var f=audioCtx.createBiquadFilter();f.type=type;f.frequency.value=freq;f.Q.value=q||0.8;
      var g=audioCtx.createGain();g.gain.value=0;
      src.connect(f);f.connect(g);g.connect(masterGain);src.start();
      return{filter:f,gain:g};
    }
    eng.filter=audioCtx.createBiquadFilter();eng.filter.type="lowpass";
    eng.filter.frequency.value=1100;eng.filter.Q.value=0.8;
    eng.gain=audioCtx.createGain();eng.gain.gain.value=0;
    eng.filter.connect(eng.gain);eng.gain.connect(masterGain);
    eng.layers={};
    rainGain=noiseLayer("lowpass",1500,0.5);
    windGain=noiseLayer("bandpass",620,0.6);
    loadAudioBuffers();
  }catch(e){audioCtx=null;}
}
/* Odblokowanie audio gestem użytkownika (wymóg iOS Safari): kontekst
   tworzony/wznawiany w obsłudze dotknięcia + cichy bufor, który na
   iPhonie faktycznie otwiera wyjście. Wywoływane przy każdym geście,
   więc także po stanie "interrupted" (telefon, przełączenie aplikacji)
   dźwięk wraca przy pierwszym dotknięciu ekranu. */
var audioUnlocked=false;
function unlockAudio(){
  initAudio();
  if(!audioCtx)return;
  if(audioCtx.state!=="running"){
    var pr=audioCtx.resume();
    if(pr&&pr.catch)pr.catch(function(){});
  }
  if(!audioUnlocked){
    audioUnlocked=true;
    try{
      var src=audioCtx.createBufferSource();
      src.buffer=audioCtx.createBuffer(1,1,audioCtx.sampleRate);
      src.connect(audioCtx.destination);src.start(0);
    }catch(e){}
  }
}
document.addEventListener("pointerdown",unlockAudio,{capture:true,passive:true});
document.addEventListener("touchend",unlockAudio,{capture:true,passive:true});
document.addEventListener("keydown",unlockAudio,{capture:true});
document.addEventListener("click",unlockAudio,{capture:true,passive:true});
function smooth01(a,b,x){
  var t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);
}
function updateAudio(){
  if(!audioCtx||!eng.layers)return;
  var t=audioCtx.currentTime;
  var on=soundOn&&gameState==="playing"&&engineStarted;
  var rpm=player.rpm,rpmF=clamp(rpm/7200,0,1);
  var load=input.gas*(player.shiftTimer>0?0.25:1);
  /* miks warstw wg obrotów: idle -> środek -> góra */
  var wIdle=1-smooth01(1500,2800,rpm);
  var wHigh=smooth01(4200,6000,rpm);
  var wMid=Math.max(0,1-wIdle-wHigh);
  /* charakter wg auta: Deere nisko i wolno, R6 BMW wysoko */
  var pitchF=carModel==="deere"?0.52:carModel==="golf"||carModel==="astra"?0.88:1.0;
  var layers={idle:{w:wIdle,rate:clamp(rpm/980,0.85,1.55)*pitchF,base:0.95},
              mid:{w:wMid,rate:clamp(rpm/3400,0.72,1.38)*pitchF,base:0.92},
              high:{w:wHigh,rate:clamp(rpm/6000,0.78,1.18)*pitchF,base:0.90}};
  Object.keys(layers).forEach(function(k){
    var L=eng.layers[k];if(!L)return;
    L.src.playbackRate.setTargetAtTime(layers[k].rate,t,0.06);
    /* equal-power crossfade: suma warstw nie pompuje głośnością */
    L.gain.gain.setTargetAtTime(on?Math.sqrt(layers[k].w)*layers[k].base:0,t,0.09);
  });
  eng.filter.frequency.setTargetAtTime(520+rpmF*2600+load*750,t,0.08);
  eng.gain.gain.setTargetAtTime(on?0.46+load*0.32+rpmF*0.14:0,t,0.09);
  /* strzały z wydechu przy odpuszczeniu gazu na wysokich obrotach */
  popCooldown-=1/60;
  if(on&&prevGas>0.65&&input.gas<0.15&&rpm>3400&&popCooldown<=0){
    popCooldown=0.55;
    var pops=2+Math.floor(Math.random()*3);
    for(var i=0;i<pops;i++)
      playSample("pop",rand(0.16,0.34),rand(0.92,1.12),
        t+i*rand(0.07,0.16));
  }
  prevGas=input.gas;
  /* pisk opon: drift, ręczny, mocne hamowanie */
  if(noiseGain&&noiseGain.src){
    var slip=Math.abs(player.driftAngle);
    var braking=(player.brakePedal||0)>0.72&&player.speedKmh>38;
    var tireLevel=0;
    if(on&&player.drifting)tireLevel=clamp(slip*0.42,0,0.30);
    else if(on&&input.hand&&player.speedKmh>25)tireLevel=0.22;
    if(wetness>0.6)tireLevel*=0.55;
    noiseGain.src.playbackRate.setTargetAtTime(
      braking&&!player.drifting?0.82:0.9+slip*0.45,t,0.05);
    noiseGain.filter.frequency.setTargetAtTime(800+slip*500,t,0.05);
    noiseGain.gain.gain.setTargetAtTime(tireLevel,t,0.05);
  }
  /* osobne nagranie hamowania: pisk przy mocnym hamowaniu z prędkości,
     głośność i pitch rosną z siłą hamowania */
  if(brakeGain){
    var bp=player.brakePedal||0;
    var bl=(on&&bp>0.45&&player.speedKmh>22&&!player.drifting)?
      clamp((bp-0.45)*0.42,0,0.24)*clamp(player.speedKmh/70,0.25,1):0;
    if(wetness>0.6)bl*=0.6;
    brakeGain.src.playbackRate.setTargetAtTime(0.85+bp*0.3,t,0.06);
    brakeGain.gain.gain.setTargetAtTime(bl,t,0.06);
  }
  rainGain.gain.gain.setTargetAtTime(soundOn?weather.rain*0.030:0,t,0.2);
  windGain.filter.frequency.setTargetAtTime(420+player.speedKmh*7,t,0.1);
  windGain.gain.gain.setTargetAtTime(on?clamp(player.speedKmh/190,0,1)*0.032:0,t,0.12);
}
function exhaustPop(){playSample("pop",rand(0.25,0.45),rand(0.9,1.15));}
function thud(vol){
  if(!audioCtx||!soundOn)return;
  var src=audioCtx.createBufferSource();src.buffer=window.__noiseBuf;
  src.playbackRate.value=0.6;
  var f=audioCtx.createBiquadFilter();f.type="lowpass";f.frequency.value=240;
  var g=audioCtx.createGain();g.gain.setValueAtTime(vol*0.55,audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001,audioCtx.currentTime+0.24);
  src.connect(f);f.connect(g);g.connect(masterGain);src.start();src.stop(audioCtx.currentTime+0.26);
}
function honk(vol,dur){
  if(vol>0.4&&typeof mpSendHorn==="function")mpSendHorn();
  if(!audioCtx||!soundOn||!audioBuffers.horn)return;
  var src=audioCtx.createBufferSource();
  src.buffer=audioBuffers.horn;src.loop=true;
  var g=audioCtx.createGain(),t=audioCtx.currentTime,d=dur||0.4;
  g.gain.setValueAtTime(0.0001,t);
  g.gain.exponentialRampToValueAtTime(Math.max(vol,0.02)*0.85,t+0.025);
  g.gain.setValueAtTime(Math.max(vol,0.02)*0.85,t+Math.max(0.03,d-0.05));
  g.gain.exponentialRampToValueAtTime(0.001,t+d);
  src.connect(g);g.connect(masterGain);src.start(t);src.stop(t+d+0.05);
}
function crossingBell(){
  if(!audioCtx||!soundOn)return;
  [1568,1175].forEach(function(fr,i){
    var o=audioCtx.createOscillator();o.type="sine";o.frequency.value=fr;
    var g=audioCtx.createGain();
    var t0=audioCtx.currentTime+i*0.16;
    g.gain.setValueAtTime(0.0001,t0);
    g.gain.exponentialRampToValueAtTime(0.055,t0+0.015);
    g.gain.exponentialRampToValueAtTime(0.0001,t0+0.34);
    o.connect(g);g.connect(masterGain);o.start(t0);o.stop(t0+0.4);
  });
}

/* ---------- gearbox ---------- */
var gearMode="auto"; /* auto | manual */
var GEAR_TOPS=[0,14,23,34,46,59,74]; /* m/s per gear 1..6 */
player.mGear=1;player.shiftTimer=0;player.kickdown=0;
function shiftGear(dir){
  if(gearMode!=="manual"||gameState!=="playing")return;
  var next=clamp(player.mGear+dir,-1,6);
  if(next===player.mGear)return;
  player.mGear=next;player.shiftTimer=0.22;
  driftMsg(next===-1?"Bieg: R":next===0?"Bieg: N":"Bieg: "+next);
  if(audioCtx&&soundOn)thud(0.12);
}
function gearLabel(){
  var g=gearMode==="manual"?player.mGear:player.gear;
  return g===-1||g===0&&gearMode!=="manual"?"R":g===0?"N":String(g);
}

/* ---------- cameras: chase (Forza) + POV kierowcy ---------- */
var camMode="chase",camBlend=0,camHeading=player.heading,shakeT=0;
function toggleCamera(){
  camMode=camMode==="chase"?"pov":"chase";
  toast(camMode==="pov"?"Kamera: POV kierowcy":"Kamera: zza pleców");
}
var gaugeCanvas=document.createElement("canvas");gaugeCanvas.width=512;gaugeCanvas.height=256;
var gaugeTex=new THREE.CanvasTexture(gaugeCanvas);gaugeTex.colorSpace=THREE.SRGBColorSpace;
function drawGauges(){
  var g=gaugeCanvas.getContext("2d");
  g.fillStyle="#0c0d10";g.fillRect(0,0,512,256);
  function dial(cx,cy,r,val,max,label,redFrom){
    g.beginPath();g.arc(cx,cy,r,0,7);g.fillStyle="#15171c";g.fill();
    g.lineWidth=5;g.strokeStyle="#3a3f4a";g.stroke();
    var a0=Math.PI*0.78,a1=Math.PI*2.22;
    for(var i=0;i<=max;i++){
      var a=a0+(a1-a0)*i/max;
      var red=i>=redFrom;
      g.strokeStyle=red?"#ff3838":"#e8ecf2";g.lineWidth=i%1===0?4:2;
      g.beginPath();
      g.moveTo(cx+Math.cos(a)*(r-14),cy+Math.sin(a)*(r-14));
      g.lineTo(cx+Math.cos(a)*(r-30),cy+Math.sin(a)*(r-30));g.stroke();
      g.fillStyle=red?"#ff3838":"#e8ecf2";g.font="800 25px Arial";g.textAlign="center";g.textBaseline="middle";
      g.fillText(String(i),cx+Math.cos(a)*(r-52),cy+Math.sin(a)*(r-52));
    }
    var va=a0+(a1-a0)*clamp(val/max,0,1);
    g.strokeStyle="#ff7a1a";g.lineWidth=6;g.beginPath();
    g.moveTo(cx-Math.cos(va)*16,cy-Math.sin(va)*16);
    g.lineTo(cx+Math.cos(va)*(r-24),cy+Math.sin(va)*(r-24));g.stroke();
    g.beginPath();g.arc(cx,cy,11,0,7);g.fillStyle="#22262e";g.fill();
    g.fillStyle="#9aa4b2";g.font="700 19px Arial";g.fillText(label,cx,cy+r*0.52);
  }
  dial(132,128,112,player.rpm/1000,8,"obr/min ×1000",6.5);
  dial(380,128,112,player.speedKmh/30,8,"km/h ×30",99);
  g.fillStyle="#ffb703";g.font="900 34px Arial";g.textAlign="center";
  g.fillText(gearLabel(),256,150);
  gaugeTex.needsUpdate=true;
}
function attachPovInterior(car){
  var pov=new THREE.Group();pov.visible=false;car.add(pov);
  /* A-pillars + roof header + sun visors */
  [-1,1].forEach(function(s){
    var pillar=rbox(0.09,0.85,0.11,0.04,MATS.interior);
    pillar.position.set(s*0.68,1.14,0.48);pillar.rotation.x=0.60;pov.add(pillar);
    var visor=rbox(0.46,0.03,0.20,0.015,MATS.interior);
    visor.position.set(s*0.34,1.34,0.31);visor.rotation.x=0.25;pov.add(visor);
    var doorCard=rbox(0.07,0.55,1.25,0.05,MATS.interior);
    doorCard.position.set(s*0.80,0.72,-0.25);pov.add(doorCard);
    var armrest=rbox(0.10,0.09,0.70,0.04,MATS.seat);
    armrest.position.set(s*0.76,0.78,-0.20);pov.add(armrest);
  });
  var header=rbox(1.42,0.14,0.30,0.06,MATS.interior);header.position.set(0,1.36,0.28);pov.add(header);
  /* rear-view mirror */
  var mirror=rbox(0.34,0.11,0.03,0.03,MATS.black);mirror.position.set(0,1.24,0.34);pov.add(mirror);
  var mirrorGlass=rbox(0.31,0.085,0.012,0.01,new THREE.MeshStandardMaterial({color:0x8fb4c8,roughness:0.05,metalness:0.9,envMapIntensity:2}));
  mirrorGlass.position.set(0,1.24,0.315);pov.add(mirrorGlass);
  var stalk=rbox(0.04,0.12,0.04,0.015,MATS.black);stalk.position.set(0,1.34,0.34);pov.add(stalk);
  /* instrument cluster with live gauges */
  var cluster=rbox(0.52,0.24,0.07,0.05,MATS.black);cluster.position.set(-0.37,1.00,0.36);cluster.rotation.x=-0.18;pov.add(cluster);
  var gauges=new THREE.Mesh(new THREE.PlaneGeometry(0.48,0.24),
    new THREE.MeshBasicMaterial({map:gaugeTex}));
  gauges.position.set(-0.37,1.005,0.318);gauges.rotation.x=-0.18;gauges.rotation.y=Math.PI;pov.add(gauges);
  /* centre stack: vents, radio, climate */
  var stack=rbox(0.34,0.44,0.08,0.04,MATS.interior);stack.position.set(0.02,0.88,0.42);stack.rotation.x=-0.12;pov.add(stack);
  [-0.09,0.09].forEach(function(dx){
    var vent=rbox(0.13,0.07,0.03,0.02,MATS.black);vent.position.set(0.02+dx,1.02,0.375);pov.add(vent);
  });
  var radio=rbox(0.26,0.09,0.03,0.015,new THREE.MeshStandardMaterial({color:0x101820,emissive:0x1a4a6a,emissiveIntensity:0.9}));
  radio.position.set(0.02,0.90,0.375);pov.add(radio);
  [-0.09,0,0.09].forEach(function(dx){
    var knob=new THREE.Mesh(new THREE.CylinderGeometry(0.032,0.032,0.03,14),MATS.trim);
    knob.rotation.x=Math.PI/2;knob.position.set(0.02+dx,0.76,0.375);pov.add(knob);
  });
  var hazard=rbox(0.06,0.035,0.02,0.01,new THREE.MeshStandardMaterial({color:0xc02020,emissive:0x660000,emissiveIntensity:0.8}));
  hazard.position.set(0.02,0.68,0.36);pov.add(hazard);
  car.userData.pov=pov;
  return pov;
}
var camPosSmooth=new THREE.Vector3(14,4,14),camLookSmooth=new THREE.Vector3(0,1,0);
var camPullT=1; /* 1 = pełny dystans, mniej = kamera przyciągnięta przed przeszkodą */
/* Wygładzone sygnały kamery: surowa prędkość/poślizg z fizyki skaczą co krok
   (kolizje, gaz/hamulec), a kamera ma na nie reagować powoli, nie drgać. */
var camSpeed=0,camDrift=0,camSteer=0,camVelX=0,camVelZ=0;
var camDistS=7.6,camHeightS=2.75,camPovAng=player.heading;
var camLastX=null,camLastZ=null; /* do feedforward: kamera jedzie razem z autem */
var camPullHold=1,camPullHoldT=0; /* przytrzymanie przyciągnięcia przy krawędzi przeszkody */
function snapCamera(){
  camHeading=player.heading;camPullT=1;
  camSpeed=0;camDrift=0;camSteer=0;camVelX=0;camVelZ=0;camPovAng=player.heading;
  camPullHold=1;camPullHoldT=0;
  camLastX=renderPose.x;camLastZ=renderPose.z;
  var gy0=player.baseY===undefined?groundY(renderPose.x,renderPose.z):player.baseY;
  var tall=carModel==="deere"?1:0;
  camDistS=tall?7.5:5.4;camHeightS=tall?3.9:2.6;
  camPosSmooth.set(renderPose.x-Math.sin(camHeading)*camDistS,gy0+camHeightS,renderPose.z-Math.cos(camHeading)*camDistS);
  camLookSmooth.set(renderPose.x+Math.sin(camHeading)*4.5,gy0+1.05,renderPose.z+Math.cos(camHeading)*4.5);
}
/* Najbliższe trafienie odcinka kamera->cel w przeszkodę (budynki, korony drzew,
   płoty wyższe niż kamera, ciężarówki). Zwraca t w (0,1], 1 = czysto. */
function cameraObstructionT(ax,ay,az,bx,by,bz){
  var dx=bx-ax,dy=by-ay,dz=bz-az;
  var best=1;
  function considerCirc(cx,cz,r,y0,y1){
    var fx=ax-cx,fz=az-cz;
    var A=dx*dx+dz*dz;if(A<0.0001)return;
    var B=2*(fx*dx+fz*dz),C=fx*fx+fz*fz-r*r;
    var disc=B*B-4*A*C;if(disc<0)return;
    var t=(-B-Math.sqrt(disc))/(2*A);
    if(t<=0.02||t>=best)return;
    var y=ay+dy*t,gy=groundY(cx,cz);
    if(y>gy+y0-0.35&&y<gy+y1+0.35)best=t;
  }
  function considerBox(minx,maxx,minz,maxz,h){
    var t0=0,t1=1;
    if(Math.abs(dx)<0.0001){if(ax<minx||ax>maxx)return;}
    else{
      var ta=(minx-ax)/dx,tb=(maxx-ax)/dx;
      t0=Math.max(t0,Math.min(ta,tb));t1=Math.min(t1,Math.max(ta,tb));
    }
    if(Math.abs(dz)<0.0001){if(az<minz||az>maxz)return;}
    else{
      var tc=(minz-az)/dz,td=(maxz-az)/dz;
      t0=Math.max(t0,Math.min(tc,td));t1=Math.min(t1,Math.max(tc,td));
    }
    if(t1<t0||t0<=0.02||t0>=best)return;
    var bcx=clamp(ax+dx*t0,minx,maxx),bcz=clamp(az+dz*t0,minz,maxz);
    if(ay+dy*t0<groundY(bcx,bcz)+h+0.35)best=t0;
  }
  var near=gridQuery((ax+bx)/2,(az+bz)/2),seen=[];
  for(var i=0;i<near.length;i++){
    var c=near[i].obs;
    if(!c||seen.indexOf(c)>=0)continue;
    seen.push(c);
    if(c.kind==="circ"){
      considerCirc(c.x,c.z,(c.camR||c.r)+0.32,
        c.camY0!==undefined?c.camY0:0,c.camY1!==undefined?c.camY1:(c.h||3));
    }else if(c.kind==="seg"){
      /* płot/brama: kamera zwykle leci nad nimi; liczy się tylko, gdy jest nisko */
      if(Math.min(ay,by)>groundY((c.ax+c.bx)/2,(c.az+c.bz)/2)+(c.h||1.4)+0.4)continue;
      var sx=c.bx-c.ax,sz=c.bz-c.az,len=Math.hypot(sx,sz)||1;
      var steps=Math.max(2,Math.ceil(len/1.6));
      for(var k=0;k<=steps;k++)
        considerCirc(c.ax+sx*k/steps,c.az+sz*k/steps,(c.r||0.16)+0.55,0,c.h||1.4);
    }else if(c.kind==="obb"){
      var ca=Math.cos(c.ang),sa=Math.sin(c.ang);
      var rx=ax-c.x,rz=az-c.z;
      var lax=rx*ca-rz*sa,laz=rx*sa+rz*ca;
      var ldx=dx*ca-dz*sa,ldz=dx*sa+dz*ca;
      var saveAx=ax,saveAz=az,saveDx=dx,saveDz=dz;
      ax=lax;az=laz;dx=ldx;dz=ldz;
      considerBox(-c.hw-0.32,c.hw+0.32,-c.hd-0.32,c.hd+0.32,c.h||8);
      ax=saveAx;az=saveAz;dx=saveDx;dz=saveDz;
    }else{
      considerBox(c.minx-0.32,c.maxx+0.32,c.minz-0.32,c.maxz+0.32,c.h||8);
    }
  }
  /* ciężarówki w ruchu też zasłaniają kamerę */
  for(var ti=0;ti<trafficCars.length;ti++){
    var tc=trafficCars[ti];
    if(!tc.isTruck)continue;
    if(Math.hypot(tc.x-ax,tc.z-az)>26)continue;
    considerCirc(tc.x,tc.z,2.5,0,3.9);
  }
  return best;
}
/* Przytnij pozycję kamery tak, żeby nie weszła w przeszkodę między autem a nią.
   Gdy miejsca jest mało, kamera dodatkowo się unosi nad auto. */
function clampCameraPos(anchor,pos,minDist){
  var dx=pos.x-anchor.x,dy=pos.y-anchor.y,dz=pos.z-anchor.z;
  var dist=Math.hypot(dx,dy,dz);
  if(dist<0.001)return pos;
  var t=cameraObstructionT(anchor.x,anchor.y,anchor.z,pos.x,pos.y,pos.z);
  var allowed=dist*Math.min(1,t)-0.45;
  if(allowed>=dist-0.01)return pos;
  var use=Math.max(allowed,minDist||2.1);
  var f=use/dist;
  pos.set(anchor.x+dx*f,anchor.y+dy*f,anchor.z+dz*f);
  if(allowed<(minDist||2.1))pos.y+=((minDist||2.1)-allowed)*0.85;
  var minY=groundY(pos.x,pos.z)+0.55;
  if(pos.y<minY)pos.y=minY;
  return pos;
}
var debugOrbit=null;
function updateCamera(dt,t){
  dt=clamp(dt,0,0.05);
  if(debugOrbit){
    var o=debugOrbit,ogy=(player.baseY===undefined?groundY(player.x,player.z):player.baseY);
    camera.position.set(player.x+Math.sin(o.ang)*o.dist,ogy+o.h,player.z+Math.cos(o.ang)*o.dist);
    camera.lookAt(player.x,ogy+0.75,player.z);
    camera.fov=46;camera.updateProjectionMatrix();
    return;
  }
  var pose=renderPose; /* interpolowana pozycja renderu, nie surowe kroki fizyki */
  var py=(player.baseY===undefined?groundY(pose.x,pose.z):player.baseY)+(player.y||0);
  var speed=Math.hypot(pose.vx,pose.vz);
  /* sygnały wejściowe kamery wygładzone w czasie (niezależnie od FPS) */
  camSpeed+=(speed-camSpeed)*dampF(3.5,dt);
  camDrift+=(pose.driftAngle-camDrift)*dampF(6,dt);
  camSteer+=(pose.steerVis-camSteer)*dampF(8,dt);
  camVelX+=(pose.vx-camVelX)*dampF(5,dt);
  camVelZ+=(pose.vz-camVelZ)*dampF(5,dt);
  /* chase heading lags behind car, more in drift (Forza feel);
     szybkość podążania zmienia się płynnie z poślizgiem, bez przełączania */
  var targetHeading=pose.heading+camDrift*0.38;
  var dh=wrapAngle(targetHeading-camHeading);
  var headRate=lerp(4.4,2.6,clamp(Math.abs(camDrift)/0.4,0,1));
  camHeading+=dh*dampF(headRate,dt);
  /* w pionie (telefon) kamera dalej, wyżej i z szerszym kątem,
     inaczej auto wypełnia cały kadr i nie widać drogi */
  var portrait=(camera.aspect||1)<0.75;
  var tall2=carModel==="deere"?1:0;
  var wantDist=(7.6+tall2*2.2+clamp(camSpeed*0.055,0,2.6))*(portrait?1.12:1);
  var wantHeight=2.75+tall2*1.35+(portrait?0.65:0)+clamp(camSpeed*0.012,0,0.7);
  camDistS+=(wantDist-camDistS)*dampF(3,dt);
  camHeightS+=(wantHeight-camHeightS)*dampF(3,dt);
  var chasePos=new THREE.Vector3(
    pose.x-Math.sin(camHeading)*camDistS,
    py+camHeightS,
    pose.z-Math.cos(camHeading)*camDistS);
  chasePos.y=Math.max(chasePos.y,groundY(chasePos.x,chasePos.z)+1.15);
  /* kolizja kamery: przyciąganie i oddalanie OBA płynne. Wcześniej kamera
     teleportowała się do środka w jednej klatce i twardo przycinała po
     wygładzeniu, więc przy krawędzi drzewa/ściany migotała tam i z powrotem. */
  var anchor=new THREE.Vector3(pose.x,py+1.45,pose.z);
  var hitT=cameraObstructionT(anchor.x,anchor.y,anchor.z,chasePos.x,chasePos.y,chasePos.z);
  var wantT=clamp(hitT-0.5/Math.max(camDistS,1),(carModel==="deere"?3.6:2.15)/camDistS,1);
  /* krawędź korony/ściany potrafi migotać co klatkę: przytrzymaj najgłębsze
     przyciągnięcie przez chwilę, zamiast pompować dystansem tam i z powrotem */
  if(wantT<camPullHold-0.02||camPullHoldT<=0){camPullHold=wantT;camPullHoldT=0.35;}
  else camPullHoldT-=dt;
  if(camPullHoldT>0)wantT=Math.min(wantT,camPullHold);
  if(Math.abs(wantT-camPullT)>0.004)
    camPullT+=(wantT-camPullT)*dampF(wantT<camPullT?12:1.8,dt);
  if(camPullT<0.999){
    chasePos.lerpVectors(anchor,chasePos,camPullT);
    if(camPullT*camDistS<3.1)chasePos.y+=(3.1-camPullT*camDistS)*0.55;
  }
  var chaseLook=new THREE.Vector3(
    pose.x+Math.sin(pose.heading)*4.5+camVelX*0.14,
    py+1.05,pose.z+Math.cos(pose.heading)*4.5+camVelZ*0.14);
  /* Feedforward: kamera przesuwa się o tyle, o ile przejechało auto, a dopiero
     potem damping koryguje offset. Bez tego przy 30 m/s kamera zostawała ~4 m
     w tyle i dystans "oddychał" przy każdym gazie/hamulcu. */
  if(camLastX===null){camLastX=pose.x;camLastZ=pose.z;}
  var mdx=pose.x-camLastX,mdz=pose.z-camLastZ;
  camLastX=pose.x;camLastZ=pose.z;
  if(Math.hypot(mdx,mdz)<4){
    var mdy=groundY(pose.x,pose.z)-groundY(pose.x-mdx,pose.z-mdz);
    camPosSmooth.x+=mdx;camPosSmooth.z+=mdz;camPosSmooth.y+=mdy;
    camLookSmooth.x+=mdx;camLookSmooth.z+=mdz;camLookSmooth.y+=mdy;
  }
  camPosSmooth.lerp(chasePos,dampF(10,dt));
  camLookSmooth.lerp(chaseLook,dampF(12,dt));
  /* miękki bezpiecznik: gdyby wygładzona kamera mimo wszystko weszła w
     przeszkodę, wyjeżdża z niej szybko, ale ciągle — bez teleportu */
  var softT=cameraObstructionT(anchor.x,anchor.y,anchor.z,camPosSmooth.x,camPosSmooth.y,camPosSmooth.z);
  if(softT<0.99){
    var clamped=camPosSmooth.clone();
    clampCameraPos(anchor,clamped,2.0);
    camPosSmooth.lerp(clamped,dampF(softT<0.55?30:16,dt));
  }
  var camMinY=groundY(camPosSmooth.x,camPosSmooth.z)+0.55;
  if(camPosSmooth.y<camMinY)camPosSmooth.y=camMinY;
  /* twardy bezpiecznik: kamera nigdy nie zostaje w środku budynku
     (biała ściana na cały ekran na spawnie przy domu) — wycofaj ją
     w stronę auta, aż wyjdzie z bryły */
  for(var guard=0;guard<14;guard++){
    var inside=false,nearC=gridQuery(camPosSmooth.x,camPosSmooth.z);
    for(var gi=0;gi<nearC.length;gi++){
      var oc=nearC[gi].obs;if(!oc||(oc.kind!=="obb"&&oc.kind!=="aabb"))continue;
      if(camPosSmooth.y>groundY(camPosSmooth.x,camPosSmooth.z)+(oc.h||8))continue;
      if(oc.kind==="aabb"){
        if(camPosSmooth.x>oc.minx-0.3&&camPosSmooth.x<oc.maxx+0.3&&
           camPosSmooth.z>oc.minz-0.3&&camPosSmooth.z<oc.maxz+0.3)inside=true;
      }else{
        var ca2=Math.cos(oc.ang),sa2=Math.sin(oc.ang);
        var rx2=camPosSmooth.x-oc.x,rz2=camPosSmooth.z-oc.z;
        var lx2=rx2*ca2-rz2*sa2,lz2=rx2*sa2+rz2*ca2;
        if(Math.abs(lx2)<oc.hw+0.3&&Math.abs(lz2)<oc.hd+0.3)inside=true;
      }
      if(inside)break;
    }
    if(!inside)break;
    camPosSmooth.lerp(anchor,0.22);
    camPosSmooth.y+=0.12;
  }
  /* POV eye: pozycja sztywno z interpolowanym autem (wnętrze nie pływa),
     kierunek patrzenia wygładzony kątem, nie punktem */
  var fx=Math.sin(pose.heading),fz=Math.cos(pose.heading);
  var rx=fz,rz=-fx;
  var eyeX=(carMesh&&carMesh.userData.povEyeX!==undefined)?carMesh.userData.povEyeX:-0.37;
  var povPos=new THREE.Vector3(
    pose.x+rx*eyeX+fx*-0.10,py+1.17,pose.z+rz*eyeX+fz*-0.10);
  var glance=camSteer*0.35+camDrift*0.55;
  camPovAng+=wrapAngle(pose.heading+glance-camPovAng)*dampF(14,dt);
  var povLook=new THREE.Vector3(povPos.x+Math.sin(camPovAng)*22,py+1.02,povPos.z+Math.cos(camPovAng)*22);
  /* smooth transition chase <-> POV (stan chase aktualizuje się zawsze,
     więc powrót z POV nie szarpie) */
  var target=camMode==="pov"?1:0;
  camBlend+=(target-camBlend)*dampF(4.2,dt);
  if(Math.abs(target-camBlend)<0.002)camBlend=target;
  var e=camBlend*camBlend*(3-2*camBlend);
  var pos=camPosSmooth.clone().lerp(povPos,e);
  var look=camLookSmooth.clone().lerp(povLook,e);
  /* shake tylko od uderzeń: słabszy, wolniejszy, gaśnie wykładniczo */
  shake*=Math.exp(-3.4*dt);if(shake<0.01)shake=0;shakeT+=dt*34;
  var sh=shake*0.09*(1-0.5*e);
  camera.position.set(
    pos.x+Math.sin(shakeT*1.3)*sh,
    pos.y+Math.sin(shakeT*1.7)*sh*0.7,
    pos.z+Math.cos(shakeT)*sh);
  camera.lookAt(look);
  var targetFov=camMode==="pov"?68+clamp(camSpeed*0.16,0,9):(portrait?73:60)+clamp(camSpeed*0.34,0,15);
  if(Math.abs(camera.fov-targetFov)>0.02){camera.fov+=(targetFov-camera.fov)*dampF(2.5,dt);camera.updateProjectionMatrix();}
  if(carMesh&&(carMesh.userData.pov||carMesh.userData.realInterior)){
    if(carMesh.userData.pov)carMesh.userData.pov.visible=camBlend>0.55;
    var cg=carMesh.userData.cabinGlass;
    if(cg)(Array.isArray(cg)?cg:[cg]).forEach(function(o){o.visible=camBlend<0.75;});
    if(carMesh.userData.roofPanel)carMesh.userData.roofPanel.visible=camBlend<0.75;
  }
}

/* ---------- input ---------- */
var keys={},touchState={left:false,right:false,gas:false,brake:false,hand:false};
var touchLatch={},touchPendingOff={};
var gameState="menu";
window.addEventListener("keydown",function(e){
  if(["Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].indexOf(e.code)>=0)e.preventDefault();
  if(e.repeat)return;
  keys[e.code]=true;
  initAudio();if(audioCtx&&audioCtx.state==="suspended")audioCtx.resume();
  if(e.code==="KeyC"&&gameState==="playing")toggleCamera();
  if(e.code==="Equal"||e.code==="NumpadAdd"||e.code==="Minus"||e.code==="NumpadSubtract"){
    var zdir=(e.code==="Equal"||e.code==="NumpadAdd")?1:-1;
    if(fullMapOpen)fullMapZoomStep(zdir);
    else if(gameState==="playing")minimapZoomStep(zdir);
  }
  if(e.code==="KeyM"){if(fullMapOpen)toggleFullMap(false);else if(gameState==="playing"||gameState==="paused")toggleFullMap(true);}
  if(e.code==="KeyR"&&gameState==="playing")resetToRoad();
  if(e.code==="KeyL")toggleLights();
  if(e.code==="KeyH")honk(0.6,0.45);
  if(e.code==="KeyE"||e.code==="ShiftLeft"||e.code==="ShiftRight")shiftGear(1);
  if(e.code==="KeyQ"||e.code==="ControlLeft"||e.code==="ControlRight")shiftGear(-1);
  if(e.code==="Escape"||e.code==="KeyP"){
    if(fullMapOpen)toggleFullMap(false);
    else if(gameState==="playing")pauseGame();
    else if(gameState==="paused")resumeGame();
  }
  if(e.code==="Enter"&&gameState==="menu")startGame();
  if(fullMapOpen){
    var stepM=e.shiftKey?220:70;
    if(e.code==="ArrowLeft")mapCursor.x-=stepM;
    if(e.code==="ArrowRight")mapCursor.x+=stepM;
    if(e.code==="ArrowUp")mapCursor.z-=stepM;
    if(e.code==="ArrowDown")mapCursor.z+=stepM;
    if(e.code==="Enter"){setWaypoint(mapCursor.x,mapCursor.z);}
    drawFullMap();
  }
});
window.addEventListener("keyup",function(e){keys[e.code]=false;});
document.addEventListener("visibilitychange",function(){
  if(document.hidden){
    clearTouchControls();
    if(gameState==="playing"&&!fullMapOpen)pauseGame();
    if(audioCtx&&audioCtx.state==="running")audioCtx.suspend();
  }else if(audioCtx&&audioCtx.state!=="running"&&gameState==="playing"){
    var pr=audioCtx.resume();if(pr&&pr.catch)pr.catch(function(){});
  }
});
function buzz(){try{if(navigator.vibrate)navigator.vibrate(8);}catch(e){}}
function wakeAudio(){unlockAudio();}
var holdClearers=[];
function clearTouchControls(){
  holdClearers.forEach(function(f){f();});
  for(var p in touchState)touchState[p]=false;
  touchPendingOff={};
}
/* Przytrzymanie z prawdziwym multitouch: każdy palec (pointerId) liczony osobno,
   pointer capture trzyma przycisk nawet gdy palec trochę zjedzie — gaz + skręt
   jednocześnie działają, puszczenie jednego palca nie gasi drugiego. */
function bindHold(id,prop){
  var el=$(id);if(!el)return;
  var active={};
  function count(){return Object.keys(active).length;}
  function press(){
    touchState[prop]=true;touchLatch[prop]=0.18;delete touchPendingOff[prop];
    el.classList.add("down");
  }
  function release(){
    el.classList.remove("down");
    /* krótkie stuknięcie = krótki impuls w czasie gry, nie gubi się między klatkami */
    if(touchLatch[prop]>0)touchPendingOff[prop]=true;
    else touchState[prop]=false;
  }
  holdClearers.push(function(){active={};el.classList.remove("down");});
  var lastPointerDown=0;
  el.addEventListener("pointerdown",function(e){
    e.preventDefault();lastPointerDown=performance.now();
    try{el.setPointerCapture(e.pointerId);}catch(err){}
    if(!active[e.pointerId]){active[e.pointerId]=true;if(count()===1){press();buzz();}}
    wakeAudio();
  });
  function up(e){
    e.preventDefault();
    if(active[e.pointerId]){delete active[e.pointerId];if(count()===0)release();}
  }
  el.addEventListener("pointerup",up);
  el.addEventListener("pointercancel",up);
  el.addEventListener("lostpointercapture",up);
  el.addEventListener("click",function(e){
    /* stuknięcie bez pointerdown (np. syntetyczny klik / klawiatura) też ma działać */
    if(performance.now()-lastPointerDown>400){press();release();}
  });
  el.addEventListener("contextmenu",function(e){e.preventDefault();});
}
bindHold("tLeft","left");bindHold("tRight","right");bindHold("tGas","gas");bindHold("tBrake","brake");bindHold("tHand","hand");
/* Przyciski-ikony: reakcja od razu na pointerdown (nie czekają na click),
   stan wciśnięcia, klik z klawiatury/syntetyczny też działa, bez podwójnego wywołania. */
function bindTap(id,fn){
  var el=$(id);if(!el)return;
  var last=0;
  el.addEventListener("pointerdown",function(e){
    e.preventDefault();last=performance.now();
    el.classList.add("down");buzz();wakeAudio();fn();
  });
  function up(){el.classList.remove("down");}
  el.addEventListener("pointerup",up);
  el.addEventListener("pointercancel",up);
  el.addEventListener("pointerleave",up);
  el.addEventListener("click",function(e){
    if(performance.now()-last>400){wakeAudio();fn();}
  });
  el.addEventListener("contextmenu",function(e){e.preventDefault();});
}
function toggleLights(){
  player.lights=!player.lights;
  var b=$("btnLights");if(b)b.classList.toggle("on",player.lights);
  toast(player.lights?"Światła włączone":"Światła automatyczne");
}
function syncSoundIcon(){
  var b=$("btnSound");if(b)b.classList.toggle("off",!soundOn);
}
window.addEventListener("blur",clearTouchControls);
document.addEventListener("gesturestart",function(e){e.preventDefault();});
var padPrev=[],padConnected=false;
window.addEventListener("gamepadconnected",function(e){
  padConnected=true;
  var el=$("padstatus");el.textContent="🎮 "+e.gamepad.id.slice(0,34);el.style.opacity=1;
  toast("Kontroler podłączony: "+e.gamepad.id.slice(0,30));
});
window.addEventListener("gamepaddisconnected",function(){
  padConnected=false;$("padstatus").style.opacity=0;toast("Kontroler odłączony");
});
function pollGamepad(){
  var pads=navigator.getGamepads?navigator.getGamepads():[];
  var pad=null;
  for(var i=0;i<pads.length;i++)if(pads[i]&&pads[i].connected){pad=pads[i];break;}
  if(!pad)return null;
  function btn(i){return pad.buttons[i]?pad.buttons[i].value:0;}
  function pressed(i){var now=btn(i)>0.5,was=padPrev[i]||false;padPrev[i]=now;return now&&!was;}
  var steer=pad.axes[0]||0;
  if(Math.abs(steer)<0.09)steer=0;else steer=Math.sign(steer)*Math.pow(Math.abs(steer),1.35);
  var out={
    /* analog w prawo / D-pad w prawo = skręt w prawo na ekranie = steer ujemny */
    steer:clamp(-(steer+(btn(15)-btn(14))),-1,1),
    gas:Math.max(btn(7),btn(0)*0), /* RT */
    brake:btn(6),                   /* LT */
    hand:btn(0)>0.5                 /* A / ✕ / B (dolny) */
  };
  /* shift: lewy przycisk (X / □ / Y) = wyżej, prawy (B / ○ / A) = niżej */
  if(pressed(2))shiftGear(1);
  if(pressed(1))shiftGear(-1);
  if(pressed(3)&&gameState==="playing")toggleCamera(); /* Y / △ / X */
  if(pressed(9)){if(gameState==="playing")pauseGame();else if(gameState==="paused")resumeGame();else if(gameState==="menu")startGame();}
  if(pressed(8)&&gameState==="playing")resetToRoad();
  return out;
}
function readInput(){
  var steer=0,gas=0,brake=0,hand=false;
  /* znak: dodatni steer = skręt w lewo na ekranie (heading rośnie),
     ujemny = w prawo. A/◀ = lewo, D/▶ = prawo. */
  if(keys["KeyA"]||keys["ArrowLeft"]||touchState.left)steer+=1;
  if(keys["KeyD"]||keys["ArrowRight"]||touchState.right)steer-=1;
  if(keys["KeyW"]||keys["ArrowUp"]||touchState.gas)gas=1;
  if(keys["KeyS"]||keys["ArrowDown"]||touchState.brake)brake=1;
  if(keys["Space"]||touchState.hand)hand=true;
  var pad=pollGamepad();
  if(pad){
    if(Math.abs(pad.steer)>Math.abs(steer))steer=pad.steer;
    gas=Math.max(gas,pad.gas);brake=Math.max(brake,pad.brake);hand=hand||pad.hand;
  }
  input.steer=clamp(steer,-1,1);input.gas=clamp(gas,0,1);input.brake=clamp(brake,0,1);input.hand=hand;
}

/* ---------- HUD ---------- */
var toastTimer=null;
function toast(msg){
  var el=$("toast");el.textContent=msg;el.classList.remove("hidden");
  clearTimeout(toastTimer);toastTimer=setTimeout(function(){el.classList.add("hidden");},2600);
}
var driftMsgTimer=null;
function driftMsg(msg){
  var el=$("driftmsg");el.textContent=msg;
  clearTimeout(driftMsgTimer);driftMsgTimer=setTimeout(function(){el.textContent="";},2200);
}
function nearestStreet(){
  var near=gridQuery(player.x,player.z),best="",bd=1e9;
  near.forEach(function(it){
    var s=it.seg;if(!s||!s.name)return;
    var dx=s.bx-s.ax,dz=s.bz-s.az,len2=dx*dx+dz*dz||1;
    var t=clamp(((player.x-s.ax)*dx+(player.z-s.az)*dz)/len2,0,1);
    var d=Math.hypot(player.x-(s.ax+dx*t),player.z-(s.az+dz*t));
    if(d<bd){bd=d;best=s.name;}
  });
  var town=player.x<-2050?"Piotrowice":"Jawor";
  return (best?best+" · ":"")+town;
}
var minimapCtx=$("minimap").getContext("2d");
var MINIMAP_SCALES=[0.13,0.20,0.30,0.45,0.68,1.02];
var minimapZoomIdx=2,minimapScale=MINIMAP_SCALES[2];
function setMinimapScale(sc){
  minimapScale=clamp(sc,0.10,1.15);
  var best=0,bd=1e9;
  MINIMAP_SCALES.forEach(function(v,i){var d=Math.abs(v-minimapScale);if(d<bd){bd=d;best=i;}});
  minimapZoomIdx=best;
  var lab=$("mmZoomLabel");
  if(lab)lab.textContent=Math.round(150/minimapScale)+" m";
  drawMinimap();
}
function minimapZoomStep(dir){
  minimapZoomIdx=clamp(minimapZoomIdx+dir,0,MINIMAP_SCALES.length-1);
  setMinimapScale(MINIMAP_SCALES[minimapZoomIdx]);
}
function drawMinimap(){
  var g=minimapCtx,W=150,H=150,scale=minimapScale; /* px per metre */
  g.clearRect(0,0,W,H);
  g.fillStyle="rgba(16,26,18,0.9)";g.beginPath();g.arc(75,75,74,0,7);g.fill();
  g.save();g.beginPath();g.arc(75,75,72,0,7);g.clip();
  /* rotate so heading is up */
  g.translate(75,75);g.rotate(player.heading+Math.PI);
  g.lineCap="round";
  var range=95/scale+60;
  (MAP.water||[]).forEach(function(pts){
    g.fillStyle="rgba(46,106,150,0.9)";g.beginPath();
    pts.forEach(function(p,i){
      var x=(p[0]-player.x)*scale,y=(p[1]-player.z)*scale;
      if(i===0)g.moveTo(x,y);else g.lineTo(x,y);
    });
    g.closePath();g.fill();
  });
  (MAP.rivers||[]).forEach(function(r){
    if(r.t!=="river"&&r.t!=="stream")return;
    g.strokeStyle="rgba(61,138,184,0.95)";g.lineWidth=r.t==="river"?5:2;
    g.beginPath();
    r.p.forEach(function(p,i){
      var x=(p[0]-player.x)*scale,y=(p[1]-player.z)*scale;
      if(i===0)g.moveTo(x,y);else g.lineTo(x,y);
    });
    g.stroke();
  });
  MAP.roads.forEach(function(r){
    if(r.t==="service")return;
    if(!r._bb){
      var mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9;
      r.p.forEach(function(q){mnx=Math.min(mnx,q[0]);mxx=Math.max(mxx,q[0]);mnz=Math.min(mnz,q[1]);mxz=Math.max(mxz,q[1]);});
      r._bb=[mnx,mxx,mnz,mxz];
    }
    if(r._bb[1]<player.x-range||r._bb[0]>player.x+range||r._bb[3]<player.z-range||r._bb[2]>player.z+range)return;
    var lw=(r.t==="motorway"?4.6:r.t==="secondary"?3.6:r.t==="tertiary"?2.8:1.9)*clamp(scale/0.30,0.75,1.9);
    /* ciemna otoczka + jasny środek: droga czytelna na każdym tle */
    for(var pass=0;pass<2;pass++){
      g.strokeStyle=pass===0?"rgba(5,10,8,0.85)":
        r.t==="motorway"?"rgba(110,180,245,0.98)":
        r.t==="motorway_link"?"rgba(150,205,250,0.95)":"rgba(238,244,248,0.95)";
      g.lineWidth=pass===0?lw+1.8:lw;
      g.beginPath();
      r.p.forEach(function(p,i){
        var x=(p[0]-player.x)*scale,y=(p[1]-player.z)*scale;
        if(i===0)g.moveTo(x,y);else g.lineTo(x,y);
      });
      g.stroke();
    }
  });
  (trafficCars||[]).forEach(function(c){
    g.fillStyle=c.isTruck?"#ff9a3c":"#ffd23f";
    g.beginPath();g.arc((c.x-player.x)*scale,(c.z-player.z)*scale,c.isTruck?3.6:2.6,0,7);g.fill();
  });
  var flash=Math.sin(performance.now()*0.014)>0;
  (policeCars||[]).forEach(function(p){
    var px=(p.x-player.x)*scale,py=(p.z-player.z)*scale;
    g.fillStyle=flash?"#2255ff":"#ff3333";
    g.beginPath();g.arc(px,py,5,0,7);g.fill();
    g.fillStyle=flash?"#ff3333":"#2255ff";
    g.beginPath();g.arc(px,py,2.6,0,7);g.fill();
    g.strokeStyle="#fff";g.lineWidth=1.2;g.beginPath();g.arc(px,py,5,0,7);g.stroke();
  });
  if(trainState.active&&train&&train.userData.units[0]){
    var tp=train.userData.units[0].position;
    g.fillStyle="#fff";g.font="13px Arial";g.textAlign="center";
    g.fillText("🚂",(tp.x-player.x)*scale,(tp.z-player.z)*scale);
  }
  g.font="15px Arial";g.textAlign="center";

  if(routePts.length){
    g.strokeStyle="#37d67a";g.lineWidth=3.4;g.beginPath();
    routePts.forEach(function(p,i){
      var rx=(p[0]-player.x)*scale,ry=(p[1]-player.z)*scale;
      if(i===0)g.moveTo(rx,ry);else g.lineTo(rx,ry);
    });
    g.stroke();
    if(waypoint){g.fillStyle="#37d67a";g.beginPath();g.arc((waypoint.x-player.x)*scale,(waypoint.z-player.z)*scale,5,0,7);g.fill();}
  }
  if(spotIsEvening())SPOTS.forEach(function(sp){
    g.font="13px Arial";g.textAlign="center";
    g.fillText("🔥",(sp.x-player.x)*scale,(sp.z-player.z)*scale+4);
  });
  LANDMARKS.forEach(function(lm){
    g.font="14px Arial";g.textAlign="center";
    g.fillText(lm.icon,(lm.x-player.x)*scale,(lm.z-player.z)*scale+5);
  });
  g.restore();
  /* street names on minimap (nearest named roads) */
  var seenNames={},shown=0;
  g.font="700 10.5px Arial";g.textAlign="center";
  for(var si=0;si<roadSegs.length&&shown<4;si++){
    var s=roadSegs[si];if(!s.name||seenNames[s.name])continue;
    var mx=(s.ax+s.bx)/2,mz=(s.az+s.bz)/2;
    var dx=mx-player.x,dz=mz-player.z;
    var nameRange=72/scale;
    if(dx*dx+dz*dz>nameRange*nameRange)continue;
    seenNames[s.name]=1;shown++;
    var ca=Math.cos(player.heading+Math.PI),sa=Math.sin(player.heading+Math.PI);
    var rx=(dx*ca-dz*sa)*scale,ry=(dx*sa+dz*ca)*scale;
    g.fillStyle="rgba(0,0,0,0.55)";
    var tw=g.measureText(s.name).width;
    g.fillRect(75+rx-tw/2-3,75+ry-8,tw+6,13);
    g.fillStyle="#fff";g.fillText(s.name,75+rx,75+ry+2);
  }
  /* player arrow */
  g.fillStyle="#ff4545";g.strokeStyle="#fff";g.lineWidth=1.6;
  g.beginPath();g.moveTo(75,62);g.lineTo(83,84);g.lineTo(75,79);g.lineTo(67,84);g.closePath();g.fill();g.stroke();
  g.fillStyle="rgba(255,255,255,0.9)";g.font="800 12px Arial";g.textAlign="center";
  g.fillText("N",75,16);
}
var hudTimer=0,hudFastTimer=0;
function updateHUD(dt){
  hudFastTimer-=dt;
  if(hudFastTimer<=0){
    hudFastTimer=0.09;
    $("speed").textContent=Math.round(player.speedKmh);
    $("gear").textContent=(gearMode==="manual"?"MANUAL · ":"AUTO · ")+"bieg "+gearLabel()
      +((player.diffLock||0)>0.6?" · 🔒 dyfer":"")+(player.drifting?" · DRIFT ×"+combo.toFixed(1):"");
    $("rpmfill").style.width=clamp(player.rpm/7200*100,0,100)+"%";
    $("score").textContent=Math.round(score).toLocaleString("pl-PL")+" pkt · poz. "+driver.level;
  }
  hudTimer-=dt;
  if(hudTimer<=0){
    hudTimer=0.22;
    var hh=Math.floor(clock.hour),mm=Math.floor((clock.hour-hh)*60);
    $("clock").textContent=(hh<10?"0":"")+hh+":"+(mm<10?"0":"")+mm;
    $("weather").textContent=weather.rain>0.45?"🌧️":weather.fog>0.5?"🌫️":envState.night>0.6?"🌙":envState.sunElev<0.22?"🌇":"☀️";
    var inten=trafficIntensity(clock.hour);
    $("trafficInfo").textContent="ruch "+(inten>0.85?"szczyt 🔴":inten>0.55?"umiarkowany 🟡":inten>0.28?"lekki 🟢":"pusto ⚪");
    $("street").textContent=nearestStreet()+" · ⛰ "+Math.round(groundElev(player.x,player.z))+" m n.p.m.";
    drawMinimap();
    if(camBlend>0.4)drawGauges();
  }
}

/* ---------- menu / game flow ---------- */
function rebuildCar(){
  if(carMesh)scene.remove(carMesh);
  carMesh=buildPlayerCar(CAR_COLORS[carColorIdx].hex,carVariant);
  if(!carMesh.userData.realInterior)attachPovInterior(carMesh);
  scene.add(carMesh);
  syncCarMesh(0.016);
}
function segWire(id,attr,cb){
  var box=$(id);if(!box)return;
  box.querySelectorAll("button").forEach(function(b){
    b.addEventListener("click",function(){
      box.querySelectorAll("button").forEach(function(x){x.classList.remove("on");});
      b.classList.add("on");cb(b.dataset[attr]);
      unlockAudio();
    });
  });
}
function segSync(id,attr,val){
  var box=$(id);if(!box)return;
  box.querySelectorAll("button").forEach(function(b){b.classList.toggle("on",b.dataset[attr]===String(val));});
}
function buildColorPickers(){
  ["colors","colors2"].forEach(function(id){
    var box=$(id);box.innerHTML="";
    CAR_COLORS.forEach(function(c,i){
      var b=document.createElement("button");
      b.className="swatch"+(i===carColorIdx?" on":"");
      b.title=c.name;b.setAttribute("aria-label",c.name);
      b.style.background="#"+c.hex.toString(16).padStart(6,"0");
      b.addEventListener("click",function(){
        carColorIdx=i;buildColorPickers();rebuildCar();toast("Lakier: "+c.name);
      });
      box.appendChild(b);
    });
  });
}
function startGame(){
  if(!initDone){toast("⏳ Jeszcze się ładuje — chwilka…");return;}
  gameState="playing";resize(); /* pełna rozdzielczość + bloom w jeździe */
  camera.far=window.__softwareGL?1100:1600;camera.updateProjectionMatrix();if(skyDome)skyDome.scale.setScalar(1);
  unlockAudio();
  if(audioCtx&&audioCtx.state!=="running"){
    var pr=audioCtx.resume();
    if(pr&&pr.then)pr.then(function(){playEngineStart();},function(){playEngineStart();});
    else playEngineStart();
  }else playEngineStart();
  gameState="playing";
  applyShadowQuality();
  $("menu").classList.add("hidden");$("pause").classList.add("hidden");$("hud").classList.remove("hidden");
  snapRenderPose();snapCamera();
  toast(startChoice==="chelmiec"?"Chełmiec — drogą na wschód do Jawora, na zachód Kolonia Chełmiec i Jerzyków (Kolonia Jeżyków)":
    startChoice==="mercedes"?"Fabryka Mercedes-Benz — Gottlieba Daimlera do S3 i Pieprzyka, w drugą stronę Jawor":
    startChoice==="wezel"?"Węzeł Jawor Północ — S3 wiaduktem nad DW320 (starą DK3), rondo pod spodem":
    "Plac Wolności, Jawor — szerokiej drogi!");
}
function pauseGame(){
  if(gameState!=="playing")return;
  gameState="paused";$("pause").classList.remove("hidden");
  segSync("weatherSel2","w",clock.mode);
}
function resumeGame(){
  gameState="playing";$("pause").classList.add("hidden");
  unlockAudio();
}
function wireUI(){
  buildColorPickers();
  segWire("startSel","s",function(s){startChoice=s;spawnPlayer();syncCarMesh(0.016);camHeading=player.heading;});
  segWire("variants","v",function(v){carVariant=v;rebuildCar();toast("Wariant: "+v);});
  segWire("modelSel","m",function(m){carModel=m;rebuildCar();
    toast("Auto: "+PLAYER_MODELS[m].label);});
  segWire("weatherSel","w",function(w){setWeatherMode(w);segSync("weatherSel2","w",w);});
  segWire("weatherSel2","w",function(w){setWeatherMode(w);segSync("weatherSel","w",w);});
  segWire("trafficSel","t",function(t){trafficSetting=parseFloat(t);});
  segWire("gearSel","g",function(g){
    gearMode=g;player.mGear=1;
    $("shiftBtns").classList.toggle("hidden",g!=="manual");
    toast(g==="manual"?"Manual: E/Q, pad X/B, dotyk +/−":"Automat z kickdownem");
  });
  segWire("qualitySel","q",function(q){
    quality=q;resize();applyShadowQuality();
  });
  $("startBtn").addEventListener("click",startGame);
  var mf=$("modelFile");
  if(mf)mf.addEventListener("change",function(){loadUserE46Model(mf.files&&mf.files[0]);});
  $("resumeBtn").addEventListener("click",resumeGame);
  $("resetBtn").addEventListener("click",function(){resetToRoad();resumeGame();});
  $("menuBtn").addEventListener("click",function(){
    gameState="menu";sun.castShadow=false;$("pause").classList.add("hidden");$("hud").classList.add("hidden");$("menu").classList.remove("hidden");resize();
  });
  bindTap("btnPause",function(){clearTouchControls();pauseGame();});
  bindTap("btnCam",function(){if(gameState==="playing")toggleCamera();});
  bindTap("btnMap",function(){
    if(gameState==="playing"){clearTouchControls();pauseGame();toggleFullMap(true);}
  });
  bindTap("btnLights",toggleLights);
  bindTap("btnReset",function(){if(gameState==="playing")resetToRoad();});
  (function wireHorn(){
    var el=$("btnHorn");if(!el)return;
    var timer=null,last=0;
    function start(e){
      e.preventDefault();last=performance.now();
      el.classList.add("down");buzz();wakeAudio();
      if(gameState!=="playing")return;
      honk(0.65,0.55);
      clearInterval(timer);
      timer=setInterval(function(){if(gameState==="playing")honk(0.65,0.55);},560);
    }
    function stop(){el.classList.remove("down");clearInterval(timer);timer=null;}
    el.addEventListener("pointerdown",start);
    el.addEventListener("pointerup",stop);
    el.addEventListener("pointercancel",stop);
    el.addEventListener("pointerleave",stop);
    el.addEventListener("click",function(){
      if(performance.now()-last>400){wakeAudio();if(gameState==="playing")honk(0.65,0.55);}
    });
    el.addEventListener("contextmenu",function(e){e.preventDefault();});
  })();
  bindTap("btnSound",function(){
    soundOn=!soundOn;$("soundChk").checked=soundOn;syncSoundIcon();
    toast(soundOn?"Dźwięk włączony":"Dźwięk wyłączony");
  });
  syncSoundIcon();
  $("labelsChk").addEventListener("change",function(e){labelGroup.visible=e.target.checked;});
  $("soundChk").addEventListener("change",function(e){
    soundOn=e.target.checked;syncSoundIcon();
  });
  $("volumeSlider").addEventListener("input",function(e){
    volumeLevel=e.target.value/100;
    if(masterGain)masterGain.gain.value=volumeLevel;
  });
  $("fullMapBtn").addEventListener("click",function(){toggleFullMap(true);});
  (function wireFullMapPointer(){
    var cv=$("fullMapCanvas"),pointers={},drag=null,pinchD=0;
    function toCanvas(e){
      var rect=cv.getBoundingClientRect();
      return{x:(e.clientX-rect.left)/rect.width*cv.width,
             y:(e.clientY-rect.top)/rect.height*cv.height,rect:rect};
    }
    function toWorld(px,py){
      var sc=fullMapBaseScale(cv)*fullMapZoom;
      return{x:fullMapCx+(px-cv.width/2)/sc,z:fullMapCz+(py-cv.height/2)/sc};
    }
    cv.style.touchAction="none";
    cv.addEventListener("pointerdown",function(e){
      cv.setPointerCapture(e.pointerId);
      var p=toCanvas(e);pointers[e.pointerId]=p;
      var ids=Object.keys(pointers);
      if(ids.length===2){
        var a=pointers[ids[0]],b=pointers[ids[1]];
        pinchD=Math.hypot(a.x-b.x,a.y-b.y);drag=null;
      }else{
        drag={x:p.x,y:p.y,cx:fullMapCx,cz:fullMapCz,moved:false};
      }
    });
    cv.addEventListener("pointermove",function(e){
      if(!pointers[e.pointerId])return;
      var p=toCanvas(e);pointers[e.pointerId]=p;
      var ids=Object.keys(pointers);
      if(ids.length===2){
        var a=pointers[ids[0]],b=pointers[ids[1]];
        var d=Math.hypot(a.x-b.x,a.y-b.y);
        if(pinchD>0&&d>0){
          var mid=toWorld((a.x+b.x)/2,(a.y+b.y)/2);
          fullMapSetZoom(fullMapZoom*d/pinchD,mid.x,mid.z);
        }
        pinchD=d;return;
      }
      if(drag){
        var sc=fullMapBaseScale(cv)*fullMapZoom;
        if(Math.hypot(p.x-drag.x,p.y-drag.y)>7)drag.moved=true;
        if(drag.moved){
          fullMapCx=drag.cx-(p.x-drag.x)/sc;
          fullMapCz=drag.cz-(p.y-drag.y)/sc;
          fullMapClampCenter();drawFullMap();
        }
      }
    });
    function endPointer(e){
      var wasDrag=drag;
      delete pointers[e.pointerId];
      if(Object.keys(pointers).length<2)pinchD=0;
      if(wasDrag&&!wasDrag.moved){
        var p=toCanvas(e),w=toWorld(p.x,p.y);
        mapCursor.x=w.x;mapCursor.z=w.z;
        setWaypoint(w.x,w.z);drawFullMap();
      }
      drag=null;
    }
    cv.addEventListener("pointerup",endPointer);
    cv.addEventListener("pointercancel",function(e){delete pointers[e.pointerId];drag=null;pinchD=0;});
    cv.addEventListener("wheel",function(e){
      e.preventDefault();
      var p=toCanvas(e),w=toWorld(p.x,p.y);
      fullMapSetZoom(fullMapZoom*(e.deltaY<0?1.25:1/1.25),w.x,w.z);
    },{passive:false});
    cv.addEventListener("dblclick",function(e){
      var p=toCanvas(e),w=toWorld(p.x,p.y);
      fullMapSetZoom(fullMapZoom*1.8,w.x,w.z);
    });
  })();
  $("fmZoomIn").addEventListener("click",function(){fullMapZoomStep(1);});
  $("fmZoomOut").addEventListener("click",function(){fullMapZoomStep(-1);});
  $("fmZoomReset").addEventListener("click",function(){fullMapSetZoom(1,-1100,-200);});
  $("closeMapBtn").addEventListener("click",function(){toggleFullMap(false);});
  var mmSuppressClick=false;
  $("minimap").addEventListener("click",function(){
    if(mmSuppressClick){mmSuppressClick=false;return;}
    if(gameState==="playing"){pauseGame();toggleFullMap(true);}
  });
  $("mmZoomIn").addEventListener("click",function(e){e.stopPropagation();minimapZoomStep(1);});
  $("mmZoomOut").addEventListener("click",function(e){e.stopPropagation();minimapZoomStep(-1);});
  (function wireMinimapPinch(){
    var mm=$("minimap"),pointers={},pinchD=0,startScale=0;
    mm.style.touchAction="none";
    mm.addEventListener("pointerdown",function(e){
      pointers[e.pointerId]={x:e.clientX,y:e.clientY};
      var ids=Object.keys(pointers);
      if(ids.length===2){
        var a=pointers[ids[0]],b=pointers[ids[1]];
        pinchD=Math.hypot(a.x-b.x,a.y-b.y);startScale=minimapScale;
        mmSuppressClick=true;
      }
    });
    mm.addEventListener("pointermove",function(e){
      if(!pointers[e.pointerId])return;
      pointers[e.pointerId]={x:e.clientX,y:e.clientY};
      var ids=Object.keys(pointers);
      if(ids.length===2&&pinchD>0){
        var a=pointers[ids[0]],b=pointers[ids[1]];
        setMinimapScale(startScale*Math.hypot(a.x-b.x,a.y-b.y)/pinchD);
      }
    });
    function end(e){delete pointers[e.pointerId];if(Object.keys(pointers).length<2)pinchD=0;}
    mm.addEventListener("pointerup",end);
    mm.addEventListener("pointercancel",end);
    mm.addEventListener("wheel",function(e){
      e.preventDefault();
      setMinimapScale(minimapScale*(e.deltaY<0?1.22:1/1.22));
    },{passive:false});
  })();
  setMinimapScale(minimapScale);
  bindTap("shiftUp",function(){shiftGear(1);});
  bindTap("shiftDown",function(){shiftGear(-1);});
}

/* ---------- init + main loop ----------
   Scena i auto pokazują się od razu (pierwszy krok + pętla renderu),
   a ciężki świat buduje się porcjami między klatkami — menu nie stoi
   na czarnym ekranie, a pasek ładowania w stopce pokazuje postęp. */
var initDone=false,initError=null,initT0=performance.now(),initStepMs=[];
var INIT_NAMES=["scena i auto","drogi, skrzyżowania i pobocza","teren i rzeka","budynki","drzewa i latarnie","chodniki i parkingi","szyldy sklepów","przejazdy i tory","znaki i rekwizyty","roboty drogowe","Piotrowice i okolice","dym i ślady opon","ruch uliczny"];
function loadProgress(pct,msg){
  var bar=$("loadBar"),m=$("loadMsg"),sb=$("startBtn");
  if(bar)bar.style.width=Math.round(55+pct*0.45)+"%";
  if(m&&msg)m.textContent=msg;
  if(sb&&sb.disabled)sb.textContent="⏳ Ładowanie… "+Math.round(55+pct*0.45)+"%";
}
var initSteps=[
  function(){ /* scena + auto + menu od razu */
    resize();
    applyShadowQuality(); /* odbicia nieba buduje updateEnvironment */
    buildSky();
    setWeatherMode("auto");clock.hour=16.6;weather.targetRain=0.0;weather.targetCloud=0.35;wetness=0.55;
    spawnPlayer();rebuildCar();resize();
    requestAnimationFrame(frame);
    wireUI();
  },
  function(){buildRoads();}, /* najpierw drogi: teren wycina się pod jezdniami */
  function(){buildGround();},
  function(){buildBuildings();loadKenneyBuildings();},
  function(){buildVegetationAndLamps();},
  function(){buildPathsAndParking();},
  function(){buildLabels();buildRoadSigns();buildFuelStations();},
  function(){buildStreetFurniture();buildPuddles();buildRailway();},
  function(){buildProps();buildFieldMachines();},
  function(){buildRoadworks();buildAnkusBase();},
  function(){buildHome();buildRamps();buildLandmarks();},
  function(){initSmoke();initTireMarks();},
  function(){
    scene.traverse(function(o){
      if(o.isInstancedMesh){
        o.computeBoundingSphere();
        var bs=o.boundingSphere;
        if(bs&&bs.radius>20)tileMeshes.push({mesh:o,x:bs.center.x,z:bs.center.z,r:bs.radius});
      }
    });
    updateLabelLOD(1);
    /* ~24 tys. obiektów: statyczne macierze zamrożone, inaczej three.js
       przelicza cały graf sceny co klatkę i telefon/audyt się dusi.
       Ruchome korzenie (auto, rekwizyty, koparki, pociąg, pies, dym,
       niebo, rogatki) zostają dynamiczne. */
    (function freezeStatic(){
      var dyn=new Set();
      function mark(root){if(root)root.traverse(function(o){dyn.add(o);});}
      mark(carMesh);mark(train);mark(skyDome);mark(sunSprite);mark(moonSprite);
      dyn.add(sun);dyn.add(sun.target);dyn.add(hemi);
      mark(rainPoints);mark(window.__clouds);mark(window.__stars);
      if(labrador)mark(labrador.g);
      props.forEach(function(pr){mark(pr.mesh);});
      excavators.forEach(function(g){mark(g);});
      crossings.forEach(function(c){c.barriers.forEach(function(b){mark(b.pivot);});});
      smokePool.forEach(function(sp){dyn.add(sp.s);});
      scene.traverse(function(o){
        if(dyn.has(o)||o===scene)return;
        o.updateMatrix();o.matrixAutoUpdate=false;
      });
    })();
    drawGauges();
    loadCarPack(); /* prawdziwe modele aut dociągają się w tle */
    for(var ti=0;ti<6;ti++)spawnTrafficCar(false);
    for(var pi=0;pi<10;pi++)spawnPed();
    spawnPolice(false);spawnPolice(false);
    var bar=$("loadBar"),m=$("loadMsg"),sb=$("startBtn");
    if(initError){
      if(m)m.textContent="Ładowanie nieudane: "+initError.message+" — odśwież stronę.";
      sb.disabled=true;sb.textContent="⚠️ Błąd ładowania";
      return;
    }
    initDone=true;
    if(bar)bar.style.width="100%";
    if(m){
      var slowI=0;initStepMs.forEach(function(v,vi){if(v>(initStepMs[slowI]||0))slowI=vi;});
      var objN=0;scene.traverse(function(){objN++;});
      m.textContent="Gotowe w "+Math.round((performance.now()-initT0)/100)/10+" s (najdłużej: "+
        (INIT_NAMES[slowI]||"")+" "+Math.round((initStepMs[slowI]||0)/100)/10+" s, obiektów: "+objN+").";
    }
    sb.disabled=false;sb.innerHTML="▶ &nbsp;JEDZIEMY";
    setTimeout(function(){var w=$("loadBarWrap");if(w)w.style.display="none";},1600);
    /* #shot=x,z,heading,orbitAng,dist,h — kadr testowy (zrzuty kontrolne) */
    var hm=/shot=([\-\d.,]+)/.exec(location.hash||"");
    if(hm){
      var v=hm[1].split(",").map(Number);
      setWeatherMode("day");clock.hour=11;
      startGame();
      window.__debug.teleport(v[0],v[1],v[2]||0);
      if(v.length>3)window.__debug.orbit(v[3],v[4]||9,v[5]||3);
    }
  }
];
function runInit(i){
  if(i>=initSteps.length)return;
  loadProgress(i/initSteps.length*100,"Budowanie: "+(INIT_NAMES[i]||"świat")+"… "+Math.round(55+i/initSteps.length*45)+"%");
  var stepT0=performance.now();
  try{initSteps[i]();}catch(err){
    /* tylko kroki rdzenia (scena/teren/drogi/budynki) są krytyczne;
       błąd dekoracji nie może zablokować startu gry na amen */
    if(i<=3)initError=err;
    console.error("init step "+i,err);
  }
  initStepMs[i]=Math.round(performance.now()-stepT0);
  if(i<initSteps.length-1)
    loadProgress((i+1)/initSteps.length*100,"Budowanie Jawora i Piotrowic… "+Math.round((i+1)/initSteps.length*100)+"%");
  /* oddaj klatkę przeglądarce: scena i pasek muszą się namalować */
  requestAnimationFrame(function(){setTimeout(function(){runInit(i+1);},16);});
}
setTimeout(function(){runInit(0);},0);

/* hook do testów/zrzutów (teleport, kamera orbit, pogoda) */
window.__debug={
  start:function(){startGame();},
  teleport:function(x,z,heading){
    player.x=x;player.z=z;player.heading=heading||0;
    player.vx=0;player.vz=0;player.y=0;player.vy=0;player.baseVy=0;
    player.baseY=groundHeightAt(x,z);
    player.phys=CarPhysics.createState(x,z,player.heading);
    camHeading=player.heading;
    snapRenderPose();snapCamera();updateLabelLOD(1);
  },
  orbit:function(ang,dist,h){debugOrbit=ang===null?null:{ang:ang,dist:dist||8,h:h||2.4};},
  weather:function(mode,hour){setWeatherMode(mode);if(hour!==undefined)clock.hour=hour;},
  state:function(){return{x:player.x,z:player.z,heading:player.heading,speed:player.speedKmh,
    elev:Math.round(groundElev(player.x,player.z)),slip:player.driftAngle,
    buildings:window.__bldStats,pois:MAP.pois.length,roads:MAP.roads.length};}
};
var lastT=performance.now(),acc=0,menuAng=0,frameNo=0,perfAcc=0,perfN=0,perfDropped=false;
var lastMenuFrame=0,frameErrShown=false;
function frame(now){
  requestAnimationFrame(frame);
  if(gameState==="menu"&&window.__softwareGL&&!initDone)return;
  if(gameState==="menu"&&now-lastMenuFrame<(window.__softwareGL?7000:(initDone?100:900)))return;
  lastMenuFrame=now;
  try{
    var rawDt=(now-lastT)/1000;
    var dt=Math.min(0.05,rawDt);lastT=now;
    frameNo++;
    ensureViewportSize();
    if(sun.castShadow&&(quality==="high"||frameNo%2===0))
      renderer.shadowMap.needsUpdate=true;
    if(initDone&&!perfDropped&&gameState==="playing"){
      perfAcc+=rawDt;perfN++;
      if(perfN>40){
        if(perfAcc/perfN>0.042){
          perfDropped=true;quality="low";resize();applyShadowQuality();
          toast("⚙️ Tryb wydajności: obniżono grafikę dla płynności");
        }
        perfAcc=0;perfN=0;
      }
    }
    if(gameState==="playing"){
      for(var tp in touchPendingOff){
        touchLatch[tp]-=dt;
        if(touchLatch[tp]<=0){touchState[tp]=false;delete touchPendingOff[tp];}
      }
      for(var tl in touchLatch)if(touchLatch[tl]>0)touchLatch[tl]-=dt;
      readInput();
      acc+=dt;
      var step=1/120,n=0;
      while(acc>=step&&n<8){snapshotPrevPose();stepPlayer(step);acc-=step;n++;}
      if(n===8)acc=0;
      computeRenderPose(clamp(acc/step,0,1));
      updateProps(dt);
      updateExcavators(dt);
      updateTraffic(dt);
      updatePolice(dt);
      updateRogue(dt);
      updateSkillChain(dt);
      updateWaypoint(dt);
      updateSpots(dt);
      if(typeof updateMultiplayer==="function")updateMultiplayer(dt);
      updateTrain(dt);
      updatePeds(dt);
      updateLabrador(dt);
      updatePuddleReflections(dt);
      updateSmoke(dt);
      fadeMarks(dt);
      if(!player.drifting&&!input.hand){lastMarkL=null;lastMarkR=null;}
      syncCarMesh(dt);
      updateJumps(dt);
      updateCamera(dt,now/1000);
      updateHUD(dt);
    }else if(gameState==="menu"){
      /* close-up orbit of the E46 behind the menu card */
      if(camera.far!==540){camera.far=540;camera.updateProjectionMatrix();if(skyDome)skyDome.scale.setScalar(0.18);}
      menuAng+=dt*0.26;
      syncCarMesh(dt);
      /* prezentacja auta: przód 3/4 <-> bok, nisko i z daleka, bez deformacji szerokim kątem */
      var portrait=(camera.aspect||1)<0.85;
      var camAng=player.heading+(portrait?0.62+Math.sin(menuAng)*0.38:0.85+Math.sin(menuAng)*0.62);
      var menuDist=portrait?12.4:7.8;
      var cx=player.x+Math.sin(camAng)*menuDist,cz=player.z+Math.cos(camAng)*menuDist;
      var mgy=player.baseY===undefined?groundY(player.x,player.z):player.baseY;
      camera.position.set(cx,mgy+2.05+Math.sin(menuAng*0.7)*0.15,cz);
      clampCameraPos(new THREE.Vector3(player.x,mgy+1.95,player.z),camera.position,3.4);
      /* przesuń auto w kadrze: na desktopie w prawo od karty, na telefonie nad kartę */
      var shift=portrait?0:1.85;
      camera.lookAt(player.x-Math.cos(camAng)*shift,mgy+(portrait?-1.55:0.48),player.z+Math.sin(camAng)*shift);
      var menuFov=portrait?47:38;
      if(Math.abs(camera.fov-menuFov)>0.1){camera.fov=menuFov;camera.updateProjectionMatrix();}
      if(initDone){updateTraffic(dt*0.6);updatePeds(dt*0.6);updatePolice(dt*0.6);updateTrain(dt*0.6);updateLabrador(dt);}
      if(frameNo%15===0){
        var cullM=function(arr){for(var ci2=0;ci2<arr.length;ci2++){var o2=arr[ci2];
          if(!o2||!o2.mesh)continue;
          var dx2=o2.x-player.x,dz2=o2.z-player.z;
          o2.mesh.visible=(dx2*dx2+dz2*dz2)<300*300;}};
        cullM(props);cullM(peds);cullM(trafficCars);cullM(policeCars);
      }
    }else{
      readInput(); /* allow pad unpause */
    }
    /* odległe obiekty nie idą do renderu (draw calls) */
    if(frameNo%15===0){
      var cull=function(arr){
        for(var ci=0;ci<arr.length;ci++){
          var o=arr[ci];if(!o||!o.mesh)continue;
          var dx=o.x-player.x,dz=o.z-player.z;
          o.mesh.visible=(dx*dx+dz*dz)<300*300;
        }
      };
      cull(props);cull(peds);cull(trafficCars);cull(policeCars);
      if(rogue)rogue.mesh.visible=Math.hypot(rogue.x-player.x,rogue.z-player.z)<300;
    }
    updateEnvironment(dt);
    updateAudio();
    updateLabelLOD(dt);
    /* widoczność etykiet i szyldów: updateLabelLOD (wg kategorii POI) */
    renderScene();
    if(frameErrShown){frameErrShown=false;var okEl=$("err");if(okEl)okEl.classList.add("hidden");}
  }catch(err){
    /* błąd jednej klatki/podsystemu nie może zabić gry ani zasłonić HUD:
       spróbuj mimo wszystko wyrenderować scenę, baner sam znika po
       pierwszej dobrej klatce i nie blokuje przycisków (pointer-events) */
    try{renderScene();}catch(e2){}
    if(!frameErrShown){
      frameErrShown=true;
      var dEl=$("err");if(dEl){dEl.classList.remove("hidden");dEl.textContent="Błąd gry: "+err.message;}
      console.error(err);
    }
  }
}

/* ---------- wanted / police ---------- */
var wanted={heat:0,stars:0,calm:0,bustTimer:0};
var policeCars=[];
function heatAdd(amount,reason){
  if(gameState!=="playing")return;
  var before=wanted.stars;
  wanted.heat=clamp(wanted.heat+amount,0,5.4);
  wanted.stars=Math.floor(wanted.heat);wanted.calm=0;
  if(wanted.stars>before&&wanted.stars>0){driftMsg("★".repeat(wanted.stars)+" Policja! "+(reason||""));honk(0.5,0.3);}
}
function buildPoliceCar(){
  var pspec={l:4.55,w:0.92,h:1.48};
  var pbuilt=buildPackCar("police",0xf2f4f6,pspec);
  var car;
  if(pbuilt){
    car=pbuilt.group;
    var pglow2=new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,
      transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
    [-0.55,0.55].forEach(function(x){
      var sp=new THREE.Sprite(pglow2);sp.scale.set(0.8,0.45,1);
      sp.position.set(x,0.78,2.35);car.add(sp);
    });
    car.userData={wheels:pbuilt.wheelList,glowMat:pglow2,len:pspec.l,
      tailLights:[pbuilt.tailMat],paint:null};
  }else{
    car=buildTrafficCar("sedan",0xf2f4f6,TRAFFIC_MODELS[29]);
  }
  [-1,1].forEach(function(side){
    var stripe=rbox(0.03,0.34,3.3,0.02,new THREE.MeshStandardMaterial({color:0x14467c,roughness:0.4,metalness:0.3}));
    stripe.position.set(side*0.905,0.60,-0.1);car.add(stripe);
    var label=textSprite("POLICJA",{h:0.30,bg:"rgba(20,70,124,0.0)",border:"rgba(20,70,124,0)"});
    label.position.set(side*0.96,0.60,-0.1);car.add(label);
    var hoodStripe=rbox(0.03,0.10,0.9,0.02,new THREE.MeshStandardMaterial({color:0x14467c,roughness:0.4}));
    hoodStripe.position.set(side*0.88,0.82,1.55);car.add(hoodStripe);
  });
  var bar=rbox(1.15,0.13,0.34,0.05,MATS.black);bar.position.set(0,1.52,-0.25);car.add(bar);
  var redMat=new THREE.MeshStandardMaterial({color:0xff2222,emissive:0xff0000,emissiveIntensity:0.4});
  var blueMat=new THREE.MeshStandardMaterial({color:0x2255ff,emissive:0x0033ff,emissiveIntensity:0.4});
  var red=rbox(0.5,0.11,0.3,0.04,redMat);red.position.set(-0.29,1.60,-0.25);car.add(red);
  var blue=rbox(0.5,0.11,0.3,0.04,blueMat);blue.position.set(0.29,1.60,-0.25);car.add(blue);
  var glowR=new THREE.Sprite(new THREE.SpriteMaterial({map:softTex,color:0xff3333,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));
  glowR.scale.set(2.4,1.2,1);glowR.position.set(-0.29,1.62,-0.25);car.add(glowR);
  var glowB=new THREE.Sprite(new THREE.SpriteMaterial({map:softTex,color:0x3366ff,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));
  glowB.scale.set(2.4,1.2,1);glowB.position.set(0.29,1.62,-0.25);car.add(glowB);
  car.userData.redMat=redMat;car.userData.blueMat=blueMat;car.userData.glowR=glowR;car.userData.glowB=glowB;
  return car;
}
function spawnPolice(chase){
  var edge=null,dir=1,dist=0,pt=null;
  for(var tries=0;tries<30&&!pt;tries++){
    var e=pick(graphEdges);if(!e||edgeLength(e)<20)continue;
    var d2=legalDir(e),di=rand(0,edgeLength(e)*0.8);
    var cand=edgePoint(e,di,d2);
    var dp=Math.hypot(cand.x-player.x,cand.z-player.z);
    if(chase?(dp>65&&dp<340):dp<520){edge=e;dir=d2;dist=di;pt=cand;}
  }
  if(!pt)return null;
  var mesh=buildPoliceCar();scene.add(mesh);
  var p={mesh:mesh,x:pt.x,z:pt.z,y:pt.y,ang:pt.ang||0,speed:0,edge:edge,dir:dir,dist:dist};
  placeOnGround(mesh,p.x,p.z,p.ang,0,p.y);
  policeCars.push(p);return p;
}
var sirenOsc=null,sirenGain=null;
function updatePolice(dt){
  if(!graphEdges.length&&!policeCars.length)return;
  if(gameState==="playing"){
    var nearPeople=false;
    for(var i=0;i<peds.length;i++)if(Math.hypot(peds[i].x-player.x,peds[i].z-player.z)<26){nearPeople=true;break;}
    if(player.drifting&&nearPeople)heatAdd(dt*0.16,"drift przy ludziach");
    if(player.speedKmh>95)for(var j=0;j<policeCars.length;j++)
      if(Math.hypot(policeCars[j].x-player.x,policeCars[j].z-player.z)<70)heatAdd(dt*0.22,"przekroczenie prędkości");
    wanted.calm+=dt;
    if(wanted.calm>14&&wanted.heat>0){wanted.heat=Math.max(0,wanted.heat-dt*0.055);wanted.stars=Math.floor(wanted.heat);}
  }
  var wantPolice=wanted.stars>0?Math.min(1+wanted.stars,5):2;
  if(policeCars.length<wantPolice&&Math.random()<dt*1.4)spawnPolice(wanted.stars>0);
  var flash=Math.sin(performance.now()*0.014)>0,anyChase=false;
  for(var k=policeCars.length-1;k>=0;k--){
    var p=policeCars[k],d=Math.hypot(p.x-player.x,p.z-player.z);
    if(d>650&&wanted.stars===0){scene.remove(p.mesh);policeCars.splice(k,1);continue;}
    var chasing=wanted.stars>0||(rogue&&rogue.fleeing);if(chasing)anyChase=true;
    if(chasing){
      var chaseRogue=rogue&&rogue.fleeing&&wanted.stars===0;
      var tx=chaseRogue?rogue.x:player.x+player.vx*0.55,tz=chaseRogue?rogue.z:player.z+player.vz*0.55;
      var da=wrapAngle(Math.atan2(tx-p.x,tz-p.z)-p.ang);
      p.ang+=clamp(da,-1.7*dt,1.7*dt)*(p.speed>2?1:0.4);
      var top=24+wanted.stars*2.6;
      var desiredSpeed=d<7?Math.hypot(player.vx,player.vz)*0.92:top;
      p.speed+=clamp(desiredSpeed-p.speed,-16*dt,9.5*dt);
      p.x+=Math.sin(p.ang)*p.speed*dt;p.z+=Math.cos(p.ang)*p.speed*dt;
      var near=gridQuery(p.x,p.z);
      for(var q=0;q<near.length;q++){var c=near[q].obs;
        if(!c)continue;
        var ppush=pushOutCircle(p.x,p.z,1.15,c);
        if(ppush){p.x+=ppush.nx*ppush.depth;p.z+=ppush.nz*ppush.depth;p.ang+=1.9*dt;p.speed*=0.55;}}
      if(d<6){
        var pImpact=collidePlayerWithVehicle(p.x,p.z,p.ang,1.35,0.95);
        if(pImpact>0){p.speed*=0.7;if(pImpact>4){shake=Math.max(shake,0.35);thud(0.6);}}
      }
    }else{
      p.dist+=7.5*dt;p.speed=7.5;
      var pt=edgePoint(p.edge,p.dist,p.dir);
      if(pt.done){
        var nodeKey=p.dir>0?p.edge.b:p.edge.a;
        var nxt=pickNextEdge(p.edge,nodeKey,p.ang,false);
        if(nxt){p.edge=nxt;p.dir=legalDir(nxt,nodeKey);p.dist=0;}
        else if(!p.edge.oneway){p.dir*=-1;p.dist=0;}
        else{scene.remove(p.mesh);policeCars.splice(k,1);continue;}
        pt=edgePoint(p.edge,p.dist,p.dir);
      }
      p.x=pt.x;p.z=pt.z;p.y=pt.y;p.ang+=wrapAngle(pt.ang-p.ang)*Math.min(1,5*dt);
    }
    if(chasing)p.y=groundHeightAt(p.x,p.z,p.y);
    placeOnGround(p.mesh,p.x,p.z,p.ang,0,p.y);
    p.mesh.userData.wheels.forEach(function(w){w.rotateX(p.speed/0.32*dt);});
    var active=chasing||d<45;
    p.mesh.userData.redMat.emissiveIntensity=active&&flash?3.2:0.35;
    p.mesh.userData.blueMat.emissiveIntensity=active&&!flash?3.2:0.35;
    p.mesh.userData.glowR.material.opacity=active&&flash?0.85:0;
    p.mesh.userData.glowB.material.opacity=active&&!flash?0.85:0;
  }
  if(wanted.stars>0&&player.speedKmh<7){
    var close=false;
    policeCars.forEach(function(p){if(Math.hypot(p.x-player.x,p.z-player.z)<9)close=true;});
    if(close){
      wanted.bustTimer+=dt;
      driftMsg("Zatrzymaj się! Mandat za "+(3-Math.floor(wanted.bustTimer))+"…");
      if(wanted.bustTimer>3){
        var fine=250*wanted.stars;score=Math.max(0,score-fine);
        wanted.heat=0;wanted.stars=0;wanted.bustTimer=0;
        toast("🚓 Zatrzymany! Mandat −"+fine+" pkt. Jedź spokojniej… albo szybciej.");
        resetToRoad();
      }
    }else wanted.bustTimer=0;
  }else wanted.bustTimer=0;
  if(audioCtx&&soundOn){
    if(anyChase&&!sirenOsc){
      sirenOsc=audioCtx.createOscillator();sirenOsc.type="triangle";
      sirenGain=audioCtx.createGain();sirenGain.gain.value=0.016;
      sirenOsc.connect(sirenGain);sirenGain.connect(masterGain||audioCtx.destination);sirenOsc.start();
    }
    if(sirenOsc){
      /* Doppler + distance from nearest chasing unit */
      var nearest=null,nd=1e9;
      policeCars.forEach(function(p){var d=Math.hypot(p.x-player.x,p.z-player.z);if(d<nd){nd=d;nearest=p;}});
      var doppler=1;
      if(nearest&&nd>1){
        var closing=((player.x-nearest.x)*Math.sin(nearest.ang)+(player.z-nearest.z)*Math.cos(nearest.ang))/nd*nearest.speed
          -((player.x-nearest.x)*player.vx+(player.z-nearest.z)*player.vz)/nd;
        doppler=clamp(1+closing/343*2.2,0.82,1.2);
      }
      sirenOsc.frequency.value=(720+Math.sin(performance.now()*0.006)*260)*doppler;
      sirenGain.gain.value=anyChase?clamp(14/Math.max(nd,14),0.12,1)*0.02:0;
    }
  }
  var wEl=$("wanted");
  if(wEl)wEl.textContent=wanted.stars>0?"★".repeat(wanted.stars)+"☆".repeat(5-wanted.stars):"";
}

/* ---------- maszyny rolnicze: traktor z przyczepą, kombajn ---------- */
function buildTractor(withTrailer,johnDeere){
  var g=new THREE.Group();
  var paint=new THREE.MeshStandardMaterial({color:johnDeere?0x367c2b:
    pick([0x2e7d32,0xb03a2a,0x2456a8,0xd9a40a]),roughness:0.45,metalness:0.3});
  var hood=rbox(1.15,0.85,2.0,0.08,paint);hood.position.set(0,1.05,0.95);g.add(hood);
  var grille=rbox(0.95,0.6,0.1,0.04,MATS.black);grille.position.set(0,0.95,1.97);g.add(grille);
  [-0.38,0.38].forEach(function(x){
    var hl=rbox(0.22,0.18,0.06,0.03,new THREE.MeshStandardMaterial({color:0xfff2c8,emissive:0xffe9a8,emissiveIntensity:0.5}));
    hl.position.set(x,1.25,2.0);g.add(hl);
  });
  var cab=rbox(1.5,1.55,1.5,0.08,MATS.glass);cab.position.set(0,1.95,-0.55);g.add(cab);
  var roof=rbox(1.62,0.12,1.62,0.05,paint);roof.position.set(0,2.78,-0.55);g.add(roof);
  var beacon=new THREE.Mesh(new THREE.SphereGeometry(0.09,10,8),
    new THREE.MeshStandardMaterial({color:0xff9500,emissive:0xff8000,emissiveIntensity:1.6}));
  beacon.position.set(0,2.92,-0.55);g.add(beacon);
  var exhaust=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,1.5,8),MATS.black);
  exhaust.position.set(0.55,1.9,0.35);g.add(exhaust);
  [-1,1].forEach(function(side){
    var fender=rbox(0.42,0.10,1.65,0.04,paint);
    fender.position.set(side*0.95,1.52,-0.85);g.add(fender);
    var step=rbox(0.42,0.06,0.55,0.02,MATS.trim);
    step.position.set(side*0.92,0.62,0.05);g.add(step);
    var step2=rbox(0.38,0.06,0.5,0.02,MATS.trim);
    step2.position.set(side*0.88,0.98,0.05);g.add(step2);
    var mirrorArm=rbox(0.30,0.035,0.035,0.01,MATS.black);
    mirrorArm.position.set(side*0.88,2.45,0.18);g.add(mirrorArm);
    var mirror=rbox(0.05,0.34,0.20,0.02,MATS.black);
    mirror.position.set(side*1.04,2.32,0.18);g.add(mirror);
    var pillar=rbox(0.09,1.55,0.09,0.02,paint);
    pillar.position.set(side*0.72,1.95,0.16);g.add(pillar);
    var pillarR=rbox(0.09,1.55,0.09,0.02,paint);
    pillarR.position.set(side*0.72,1.95,-1.26);g.add(pillarR);
    if(johnDeere){
      var stripe=rbox(0.02,0.16,1.7,0.01,new THREE.MeshStandardMaterial({color:0xffcc00,roughness:0.45}));
      stripe.position.set(side*0.585,1.18,0.95);g.add(stripe);
    }
  });
  for(var gs2=0;gs2<4;gs2++){
    var gslat=rbox(0.85,0.045,0.03,0.01,MATS.chrome);
    gslat.position.set(0,0.78+gs2*0.13,2.03);g.add(gslat);
  }
  var wheels=[];
  [[-0.85,1.25,0.42],[0.85,1.25,0.42],[-0.95,-0.85,0.72],[0.95,-0.85,0.72]].forEach(function(cfg){
    var w=makeWheel(cfg[2],0.34,johnDeere?"yellow":"dark",cfg[0]<0?-1:1);
    w.position.set(cfg[0],cfg[2],cfg[1]);g.add(w);wheels.push(w);
  });
  if(withTrailer){
    var bed=rbox(2.0,0.85,3.6,0.05,new THREE.MeshStandardMaterial({color:0x5a6b3a,roughness:0.8}));
    bed.position.set(0,1.15,-3.6);g.add(bed);
    var load=new THREE.Mesh(new THREE.SphereGeometry(1,14,10),
      new THREE.MeshStandardMaterial({color:0xc9a44a,roughness:1}));
    load.scale.set(0.88,0.4,1.65);load.position.set(0,1.62,-3.6);g.add(load);
    var draw=new THREE.Mesh(new THREE.BoxGeometry(0.12,0.12,1.3),MATS.black);
    draw.position.set(0,0.62,-1.95);g.add(draw);
    [[-0.85,-4.6],[0.85,-4.6],[-0.85,-2.7],[0.85,-2.7]].forEach(function(cfg){
      var w=makeWheel(0.42,0.28,"dark",cfg[0]<0?-1:1);
      w.position.set(cfg[0],0.42,cfg[1]);g.add(w);wheels.push(w);
    });
  }
  var glowMat=new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.4,0.4].forEach(function(x){var sp=new THREE.Sprite(glowMat);sp.scale.set(0.7,0.4,1);sp.position.set(x,1.25,2.1);g.add(sp);});
  g.userData={wheels:wheels,glowMat:glowMat,len:withTrailer?7.6:4.2};
  g.traverse(function(o){if(o.isMesh)o.castShadow=true;});
  return g;
}
var COMBINE_BRANDS=[
  {name:"CLAAS",body:0x7ab648,accent:0xe8e8e8},
  {name:"John Deere",body:0x367c2b,accent:0xffcc00},
  {name:"New Holland",body:0xf2c200,accent:0x222222},
  {name:"Case IH",body:0xc23b2a,accent:0x222222},
  {name:"Fendt",body:0x4a7c59,accent:0xd9d9d9},
  {name:"Bizon",body:0xb03a2a,accent:0xf2e2c8}];
function buildCombine(){
  var g=new THREE.Group();
  var brand=pick(COMBINE_BRANDS);
  var paint=new THREE.MeshStandardMaterial({color:brand.body,
    roughness:0.5,metalness:0.25});
  var body=rbox(2.3,1.7,5.2,0.1,paint);body.position.set(0,1.95,-0.4);g.add(body);
  var cab=rbox(1.9,1.5,1.5,0.08,MATS.glass);cab.position.set(0,2.5,2.2);g.add(cab);
  var tank=rbox(2.1,0.7,2.6,0.08,paint);tank.position.set(0,3.1,-1.2);g.add(tank);
  [-1,1].forEach(function(side){
    var bt=ankusTextPlane(brand.name,2.6,0.55,
      "#"+new THREE.Color(brand.accent).getHexString());
    bt.position.set(side*1.17,2.15,-0.4);bt.rotation.y=side*Math.PI/2;g.add(bt);
  });
  var header=rbox(4.6,0.75,1.1,0.06,new THREE.MeshStandardMaterial({color:0x3c4248,roughness:0.6,metalness:0.5}));
  header.position.set(0,0.55,3.6);g.add(header);
  for(var i=-4;i<=4;i++){
    var tooth=new THREE.Mesh(new THREE.ConeGeometry(0.09,0.7,6),MATS.chrome);
    tooth.rotation.x=Math.PI/2;tooth.position.set(i*0.5,0.35,4.35);g.add(tooth);
  }
  var reel=new THREE.Mesh(new THREE.CylinderGeometry(0.42,0.42,4.4,10,1,true),
    new THREE.MeshStandardMaterial({color:0x8a929c,roughness:0.5,metalness:0.6,side:THREE.DoubleSide}));
  reel.rotation.z=Math.PI/2;reel.position.set(0,0.95,3.9);g.add(reel);
  var pipe=new THREE.Mesh(new THREE.CylinderGeometry(0.14,0.14,3.4,8),paint);
  pipe.rotation.z=1.15;pipe.position.set(-1.9,3.2,-0.6);g.add(pipe);
  var wheels=[];
  [[-1.05,1.9,0.78],[1.05,1.9,0.78],[-0.85,-2.2,0.5],[0.85,-2.2,0.5]].forEach(function(cfg){
    var w=makeWheel(cfg[2],0.42,"dark",cfg[0]<0?-1:1);
    w.position.set(cfg[0],cfg[2],cfg[1]);g.add(w);wheels.push(w);
  });
  var glowMat=new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.6,0.6].forEach(function(x){var sp=new THREE.Sprite(glowMat);sp.scale.set(0.8,0.45,1);sp.position.set(x,2.4,3.0);g.add(sp);});
  g.userData={wheels:wheels,glowMat:glowMat,len:8.6};
  g.traverse(function(o){if(o.isMesh)o.castShadow=true;});
  return g;
}
/* maszyny na polach: traktory i kombajny w obrysach farmland z OSM */
function buildFieldMachines(){
  var placed=0;
  (MAP.areas||[]).forEach(function(a,ai){
    if(placed>=26||a.k!=="farmland"||a.p.length<3)return;
    var mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9;
    a.p.forEach(function(q){mnx=Math.min(mnx,q[0]);mxx=Math.max(mxx,q[0]);mnz=Math.min(mnz,q[1]);mxz=Math.max(mxz,q[1]);});
    if((mxx-mnx)*(mxz-mnz)<26000)return;
    for(var tries=0;tries<8;tries++){
      var x=mnx+hash(ai*91+tries*13.7)*(mxx-mnx);
      var z=mnz+hash(ai*57+tries*7.9)*(mxz-mnz);
      if(!pointInPoly(x,z,a.p)||roadClearance(x,z)<9)continue;
      var harvest=new Date().getMonth()>=5&&new Date().getMonth()<=8;
      var mesh=(harvest&&hash(ai*3.3)<0.4)?buildCombine():buildTractor(hash(ai*7.1)<0.5);
      var ang=hash(ai*11.3)*6.28;
      placeOnGround(mesh,x,z,ang);
      scene.add(mesh);
      addObbCollider(x,z,ang,1.15,2.6,3.0,"maszyna rolnicza");
      placed++;break;
    }
  });
}
/* ---------- koparki: gąsienicowe i kołowe, ruchome ramię ---------- */
var excavators=[];
function buildExcavator(wheeled){
  var g=new THREE.Group();
  var paint=new THREE.MeshStandardMaterial({color:pick([0xf2a007,0xf7c948,0xe07a1a]),
    roughness:0.5,metalness:0.3});
  if(wheeled){
    var frame=rbox(2.0,0.55,3.6,0.08,MATS.black);frame.position.y=0.85;g.add(frame);
    [[-0.95,1.25],[0.95,1.25],[-0.95,-1.25],[0.95,-1.25]].forEach(function(cfg){
      var w=makeWheel(0.52,0.36,"dark",cfg[0]<0?-1:1);
      w.position.set(cfg[0],0.52,cfg[1]);g.add(w);
    });
  }else{
    [-0.85,0.85].forEach(function(x){
      var track=rbox(0.62,0.85,3.9,0.18,new THREE.MeshStandardMaterial({color:0x2c2f33,roughness:0.9}));
      track.position.set(x,0.45,0);g.add(track);
      for(var i=0;i<7;i++){
        var pad=rbox(0.68,0.1,0.34,0.03,MATS.trim);
        pad.position.set(x,0.06,-1.65+i*0.55);g.add(pad);
      }
    });
    var frame2=rbox(1.9,0.4,2.6,0.06,MATS.black);frame2.position.y=1.0;g.add(frame2);
  }
  var slew=new THREE.Group();slew.position.y=1.2;g.add(slew);
  var body=rbox(2.1,1.25,2.9,0.12,paint);body.position.set(0,0.75,-0.35);slew.add(body);
  var cab=rbox(1.05,1.45,1.25,0.08,MATS.glass);cab.position.set(-0.48,1.15,0.75);slew.add(cab);
  var counter=rbox(2.15,1.1,0.55,0.16,paint);counter.position.set(0,0.7,-1.95);slew.add(counter);
  var boomPivot=new THREE.Group();boomPivot.position.set(0.35,1.05,1.05);slew.add(boomPivot);
  var boom=rbox(0.42,0.55,3.4,0.08,paint);boom.position.set(0,0.75,1.45);boom.rotation.x=-0.62;boomPivot.add(boom);
  var stickPivot=new THREE.Group();stickPivot.position.set(0,1.72,2.72);boomPivot.add(stickPivot);
  var stick=rbox(0.32,0.4,2.7,0.06,paint);stick.position.set(0,-0.55,1.05);stick.rotation.x=0.72;stickPivot.add(stick);
  var bucketPivot=new THREE.Group();bucketPivot.position.set(0,-1.42,2.05);stickPivot.add(bucketPivot);
  var bucket=rbox(1.15,0.75,0.85,0.1,new THREE.MeshStandardMaterial({color:0x3c4248,roughness:0.6,metalness:0.6}));
  bucket.position.set(0,-0.25,0.25);bucket.rotation.x=0.7;bucketPivot.add(bucket);
  g.userData.anim={slew:slew,boom:boomPivot,stick:stickPivot,bucket:bucketPivot,
    phase:rand(0,6.28)};
  g.traverse(function(o){if(o.isMesh)o.castShadow=true;});
  excavators.push(g);
  return g;
}
function updateExcavators(dt){
  var t=performance.now()*0.001;
  excavators.forEach(function(g){
    var dx=g.position.x-player.x,dz=g.position.z-player.z;
    if(dx*dx+dz*dz>260*260)return;
    var a=g.userData.anim,ph=a.phase;
    a.slew.rotation.y=Math.sin(t*0.32+ph)*0.85;
    a.boom.rotation.x=Math.sin(t*0.55+ph*2)*0.16;
    a.stick.rotation.x=Math.sin(t*0.55+ph*2+1.1)*0.28;
    a.bucket.rotation.x=Math.sin(t*0.55+ph*2+2.0)*0.4;
  });
}
/* robotnik w kamizelce odblaskowej PTB */
function makeWorker(){
  var g=new THREE.Group();
  var skin=new THREE.MeshStandardMaterial({color:0xe8bfa0,roughness:0.7});
  var vestC=document.createElement("canvas");vestC.width=256;vestC.height=256;
  var vg=vestC.getContext("2d");
  vg.fillStyle="#d8e021";vg.fillRect(0,0,256,256);
  vg.fillStyle="#c0c8d0";vg.fillRect(0,70,256,26);vg.fillRect(0,180,256,26);
  vg.fillStyle="#111111";vg.font="900 74px Arial";vg.textAlign="center";
  vg.fillText("PTB",128,160);
  var vestTex=new THREE.CanvasTexture(vestC);vestTex.colorSpace=THREE.SRGBColorSpace;
  var vestMat=new THREE.MeshStandardMaterial({map:vestTex,roughness:0.8,
    emissive:0xffffff,emissiveMap:vestTex,emissiveIntensity:0.18});
  var torso=new THREE.Mesh(new THREE.BoxGeometry(0.44,0.66,0.26),
    [vestMat,vestMat,vestMat,vestMat,vestMat,vestMat]);
  torso.position.y=1.08;torso.castShadow=true;g.add(torso);
  var head=new THREE.Mesh(new THREE.SphereGeometry(0.135,14,10),skin);
  head.position.y=1.62;g.add(head);
  var helmet=new THREE.Mesh(new THREE.SphereGeometry(0.16,14,8,0,Math.PI*2,0,1.45),
    new THREE.MeshStandardMaterial({color:0xf7c948,roughness:0.4}));
  helmet.position.y=1.66;g.add(helmet);
  var pants=new THREE.MeshStandardMaterial({color:0x2c3242,roughness:0.9});
  [-0.11,0.11].forEach(function(x){
    var leg=rbox(0.15,0.75,0.17,0.05,pants);leg.position.set(x,0.38,0);g.add(leg);
  });
  [-0.28,0.28].forEach(function(x){
    var arm=rbox(0.11,0.58,0.13,0.05,vestMat);arm.position.set(x,1.05,0);g.add(arm);
  });
  return g;
}
/* roboty drogowe: pachołki, zwężenie, znak, koparka, robotnicy PTB,
   ruch wahadłowy (AI zwalnia i przepuszcza z naprzeciwka) */
var roadworks=[];
function buildRoadworks(){
  var coneMat=new THREE.MeshStandardMaterial({color:0xe85d10,roughness:0.6});
  var whiteMat=new THREE.MeshStandardMaterial({color:0xf2f2f2,roughness:0.5});
  function coneMesh(){
    var g=new THREE.Group();
    var c=new THREE.Mesh(new THREE.ConeGeometry(0.19,0.55,14),coneMat);
    c.position.y=0.3;c.castShadow=true;g.add(c);
    var band=new THREE.Mesh(new THREE.CylinderGeometry(0.115,0.145,0.13,14,1,true),whiteMat);
    band.position.y=0.32;g.add(band);
    return g;
  }
  var candidates=roadSegs.filter(function(seg){
    return (seg.t==="tertiary"||seg.t==="secondary")&&
      Math.hypot(seg.bx-seg.ax,seg.bz-seg.az)>70;
  });
  var placed=0;
  for(var tries=0;tries<300&&placed<6;tries++){
    var seg=pick(candidates);if(!seg)break;
    var len=Math.hypot(seg.bx-seg.ax,seg.bz-seg.az);
    var ux=(seg.bx-seg.ax)/len,uz=(seg.bz-seg.az)/len,nx=-uz,nz=ux;
    var cx=(seg.ax+seg.bx)/2,cz=(seg.az+seg.bz)/2;
    if(roadworks.some(function(w){return Math.hypot(w.x-cx,w.z-cz)<700;}))continue;
    if(Math.hypot(cx-player.x,cz-player.z)<160)continue;
    /* zwężenie: pachołki zamykają prawy pas na 34 m, ruch wahadłowo lewym */
    for(var i=0;i<=10;i++){
      var along=-17+i*3.4;
      var taper=i<3?(i/3):i>7?((10-i)/3):1;
      var off=seg.w/2-0.7-(1-taper)*1.6;
      var px=cx+ux*along+nx*off,pz=cz+uz*along+nz*off;
      var cone=coneMesh();
      cone.position.set(px,groundY(px,pz)+0.16,pz);scene.add(cone);
    }
    /* znak ROBOTY DROGOWE z obu stron */
    [-1,1].forEach(function(dirSign){
      var sx=cx+ux*26*dirSign+nx*(seg.w/2+0.9)*dirSign;
      var sz=cz+uz*26*dirSign+nz*(seg.w/2+0.9)*dirSign;
      if(roadClearance(sx,sz)<0.5)return;
      var g=new THREE.Group();g.position.set(sx,groundY(sx,sz),sz);
      g.rotation.y=Math.atan2(-ux*dirSign,-uz*dirSign);
      var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.045,2.4,7),MATS.chrome);
      pole.position.y=1.2;g.add(pole);
      var mat=new THREE.MeshStandardMaterial({map:signTexture("ROBOTY DROGOWE","#f7c948","#111111"),roughness:0.5});
      var board=new THREE.Mesh(new THREE.BoxGeometry(2.5,0.72,0.06),
        [MATS.trim,MATS.trim,MATS.trim,MATS.trim,mat,mat]);
      board.position.y=2.55;board.castShadow=true;g.add(board);
      scene.add(g);
    });
    /* koparka na zamkniętym pasie + robotnicy PTB */
    var ex=cx+nx*(seg.w/2-1.4),ez=cz+nz*(seg.w/2-1.4);
    var exc=buildExcavator(placed%2===1);
    placeOnGround(exc,ex,ez,Math.atan2(ux,uz)+0.5);
    scene.add(exc);
    addObbCollider(ex,ez,Math.atan2(ux,uz),1.5,2.4,3.2,"koparka");
    for(var wi=0;wi<3;wi++){
      var wx=cx+ux*rand(-12,12)+nx*(seg.w/2-rand(0.6,1.8));
      var wz=cz+uz*rand(-12,12)+nz*(seg.w/2-rand(0.6,1.8));
      var worker=makeWorker();
      worker.position.set(wx,groundY(wx,wz)+0.16,wz);
      worker.rotation.y=rand(0,6.28);
      scene.add(worker);
    }
    roadworks.push({x:cx,z:cz,r:30,ux:ux,uz:uz});
    placed++;
  }
  /* koparki w kopalniach i na budowach (obszary OSM) */
  var quarryPlaced=0;
  (MAP.areas||[]).forEach(function(a){
    if(quarryPlaced>=8||(a.k!=="quarry"&&a.k!=="construction")||a.p.length<3)return;
    var cx2=0,cz2=0;a.p.forEach(function(q){cx2+=q[0];cz2+=q[1];});
    cx2/=a.p.length;cz2/=a.p.length;
    if(roadClearance(cx2,cz2)<8)return;
    var exc2=buildExcavator(quarryPlaced%3===2);
    placeOnGround(exc2,cx2,cz2,hash(cx2)*6.28);
    scene.add(exc2);
    addObbCollider(cx2,cz2,0,1.5,2.4,3.2,"koparka");
    quarryPlaced++;
  });
}
/* ---------- dump trucks ---------- */
function buildDumpTruck(fourAxle){
  var g=new THREE.Group();
  var ankusLivery=Math.random()<0.62;
  var cabPaint=new THREE.MeshPhysicalMaterial({color:ankusLivery?0x1e6b34:pick([0xd8d8d8,0xe07a1a,0x2a5a8a,0xb03a2a]),roughness:0.4,metalness:0.4,clearcoat:0.7});
  var cab=loft([
    {z:3.55,w:0.95,y0:0.55,y1:1.55},{z:3.35,w:1.12,y0:0.42,y1:2.05},{z:2.75,w:1.16,y0:0.40,y1:2.55},
    {z:1.95,w:1.16,y0:0.40,y1:2.62},{z:1.75,w:1.10,y0:0.42,y1:2.45}
  ],cabPaint);
  g.add(cab);
  var shield=rbox(1.95,0.85,0.07,0.05,MATS.glass);shield.position.set(0,2.05,3.02);shield.rotation.x=0.30;g.add(shield);
  [-1,1].forEach(function(s){
    var side=rbox(0.05,0.62,0.85,0.03,MATS.glass);side.position.set(s*1.15,2.12,2.35);g.add(side);
    var hl=rbox(0.42,0.24,0.08,0.05,new THREE.MeshStandardMaterial({color:0xdcebf4,emissive:0xaac4d8,emissiveIntensity:0.35,roughness:0.2}));
    hl.position.set(s*0.72,1.05,3.52);g.add(hl);
    var mir=rbox(0.07,0.42,0.20,0.03,MATS.black);mir.position.set(s*1.32,2.15,2.95);g.add(mir);
  });
  var grille=rbox(1.5,0.55,0.08,0.04,MATS.black);grille.position.set(0,0.95,3.56);g.add(grille);
  var bumper=rbox(2.3,0.34,0.22,0.07,MATS.trim);bumper.position.set(0,0.48,3.55);g.add(bumper);
  var bedMat=new THREE.MeshStandardMaterial({color:ankusLivery?0x1e6b34:0x8a4a2a,roughness:0.62,metalness:0.45});
  var bed=rbox(2.34,1.25,fourAxle?6.1:4.9,0.06,bedMat);
  bed.position.set(0,1.95,fourAxle?-1.45:-0.85);g.add(bed);
  if(ankusLivery)[-1,1].forEach(function(s){
    var t=ankusTextPlane("ANKUS",2.9,0.68,"#ffd23f");t.position.set(s*1.22,2.0,-0.85);t.rotation.y=s*Math.PI/2;g.add(t);
    var dt2=ankusTextPlane("ANKUS",1.15,0.28,"#ffd23f");dt2.position.set(s*1.18,1.85,2.45);dt2.rotation.y=s*Math.PI/2;g.add(dt2);
  });
  for(var rib=0;rib<6;rib++)[-1,1].forEach(function(s){
    var r=rbox(0.07,1.28,0.16,0.03,bedMat);r.position.set(s*1.19,1.95,-2.95+rib*0.85);g.add(r);
  });
  var heap=new THREE.Mesh(new THREE.SphereGeometry(1,20,12),new THREE.MeshStandardMaterial({color:0x8d8578,roughness:1}));
  heap.scale.set(1.02,0.42,2.25);heap.position.set(0,2.62,-0.85);heap.castShadow=true;g.add(heap);
  for(var rock=0;rock<26;rock++){
    var rk=new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.06,0.16),0),new THREE.MeshStandardMaterial({color:pick([0x7a7264,0x9a9284,0x6a6256]),roughness:1}));
    rk.position.set(rand(-0.85,0.85),2.86+rand(0,0.14),-0.85+rand(-2,2));g.add(rk);
  }
  var chassis=rbox(1.7,0.4,7.2,0.06,MATS.black);chassis.position.set(0,0.62,0);g.add(chassis);
  var tank=new THREE.Mesh(new THREE.CylinderGeometry(0.34,0.34,1.3,16),MATS.chrome);
  tank.rotation.x=Math.PI/2;tank.position.set(0.95,0.72,0.9);g.add(tank);
  var wheels=[];
  (fourAxle?[[-1.02,2.75],[1.02,2.75],[-1.02,1.35],[1.02,1.35],
             [-1.02,-1.9],[1.02,-1.9],[-1.02,-3.2],[1.02,-3.2]]
           :[[-1.02,2.55],[1.02,2.55],[-1.02,-1.55],[1.02,-1.55],[-1.02,-2.75],[1.02,-2.75]]
  ).forEach(function(p){
    var w=makeWheel(0.52,0.38,"dark",p[0]<0?-1:1);w.position.set(p[0],0.52,p[1]);
    g.add(w);wheels.push(w);
  });
  var glowMat=new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.72,0.72].forEach(function(x){var s=new THREE.Sprite(glowMat);s.scale.set(1,0.55,1);s.position.set(x,1.05,3.7);g.add(s);});
  g.userData={wheels:wheels,glowMat:glowMat,len:7.4};
  return g;
}
function truckIntensity(hour){
  if(hour<5||hour>21)return 0.03;
  if(hour<6.5)return 0.35;
  if(hour<17)return 1;
  if(hour<19)return 0.45;
  return 0.12;
}

/* ---------- railway ---------- */
var railPath=[],crossings=[],train=null,trainState={active:false,dist:0,speed:26,timer:26,dir:1};
function buildRailway(){
  var data={rails:MAP.rail||[],crossings:(MAP.levelCrossings||[]).filter(function(c){
    var seg=nearestRoadSeg(c[0],c[1],30);return !!seg;
  })};
  var ballast=ribbonArrays(),railsA=ribbonArrays(),sleepers=ribbonArrays();
  var cBallast=new THREE.Color(0x6a655c),cRail=new THREE.Color(0xb9c0c8),cSleeper=new THREE.Color(0x4a3a2a);
  data.rails.forEach(function(pts){
    for(var i=0;i<pts.length-1;i++){
      var a=pts[i],b=pts[i+1];
      if(a[0]<WORLD.minX||a[0]>WORLD.maxX||a[1]<WORLD.minZ||a[1]>WORLD.maxZ)continue;
      var dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);if(len<0.5)continue;
      var nx=-dz/len,nz=dx/len;
      pushQuad(ballast,[a[0]+nx*2.3,0.09,a[1]+nz*2.3],[a[0]-nx*2.3,0.09,a[1]-nz*2.3],[b[0]-nx*2.3,0.09,b[1]-nz*2.3],[b[0]+nx*2.3,0.09,b[1]+nz*2.3],0,len/4,1,cBallast);
      [-0.72,0.72].forEach(function(off){
        pushQuad(railsA,[a[0]+nx*(off+0.045),0.16,a[1]+nz*(off+0.045)],[a[0]+nx*(off-0.045),0.16,a[1]+nz*(off-0.045)],[b[0]+nx*(off-0.045),0.16,b[1]+nz*(off-0.045)],[b[0]+nx*(off+0.045),0.16,b[1]+nz*(off+0.045)],0,1,1,cRail);
      });
      var steps=Math.floor(len/0.85);
      for(var s=0;s<steps;s++){
        var t=(s+0.5)/Math.max(steps,1),cx=a[0]+dx*t,cz=a[1]+dz*t,ux=dx/len,uz=dz/len;
        pushQuad(sleepers,[cx+nx*1.15-ux*0.14,0.09,cz+nz*1.15-uz*0.14],[cx-nx*1.15-ux*0.14,0.09,cz-nz*1.15-uz*0.14],[cx-nx*1.15+ux*0.14,0.09,cz-nz*1.15+uz*0.14],[cx+nx*1.15+ux*0.14,0.09,cz+nz*1.15+uz*0.14],0,1,1,cSleeper);
      }
    }
  });
  arraysToMesh(ballast,new THREE.MeshStandardMaterial({vertexColors:true,roughness:1}),0);
  arraysToMesh(sleepers,new THREE.MeshStandardMaterial({vertexColors:true,roughness:1}),0);
  arraysToMesh(railsA,new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.25,metalness:0.95}),0).receiveShadow=false;
  var segs=data.rails.map(function(pts){
    return pts.filter(function(p){return p[0]>WORLD.minX&&p[0]<WORLD.maxX&&p[1]>WORLD.minZ&&p[1]<WORLD.maxZ;});
  }).filter(function(p){return p.length>3;});
  segs.sort(function(a,b){return b.length-a.length;});
  railPath=segs.length?segs[0].slice():[];
  for(var iter=0;iter<8;iter++){
    var head=railPath[0],tail=railPath[railPath.length-1],grew=false;
    for(var si=0;si<segs.length;si++){
      var seg=segs[si],sh=seg[0],st=seg[seg.length-1];
      function near(p,q){return Math.hypot(p[0]-q[0],p[1]-q[1])<60;}
      if(near(tail,sh)){railPath=railPath.concat(seg.slice(1));grew=true;}
      else if(near(tail,st)){railPath=railPath.concat(seg.slice(0,-1).reverse());grew=true;}
      else if(near(head,st)){railPath=seg.slice(0,-1).concat(railPath);grew=true;}
      else if(near(head,sh)){railPath=seg.slice(1).reverse().concat(railPath);grew=true;}
      head=railPath[0];tail=railPath[railPath.length-1];
    }
    if(!grew)break;
  }
  data.crossings.forEach(function(cp){
    /* orientacja wg drogi: lokalne +Z = kierunek drogi, +X = prawa
       strona. Rogatki stoją przy krawędziach jezdni, ramię sięga do
       środka, krzyż św. Andrzeja twarzą do nadjeżdżających, płyta
       przejazdowa na poziomie asfaltu. Wcześniej grupa miała stałą
       rotację 0 — rogatki stały w poprzek pola niezależnie od drogi. */
    var rs=nearestRoadSeg(cp[0],cp[1],30);
    var rdx=rs?rs.bx-rs.ax:0,rdz=rs?rs.bz-rs.az:1;
    var rlen=Math.hypot(rdx,rdz)||1;rdx/=rlen;rdz/=rlen;
    var roadAng=Math.atan2(rdx,rdz);
    var hw=rs?Math.max(2.2,rs.w/2):3.2;
    var baseY=rs&&rs.y!==undefined?rs.y:groundHeightAt(cp[0],cp[1]);
    var g=new THREE.Group();
    g.position.set(cp[0],baseY,cp[1]);g.rotation.y=roadAng;scene.add(g);
    /* płyta przejazdowa między szynami na wysokości jezdni */
    var plate=rbox(hw*2+0.4,0.07,5.6,0.02,
      new THREE.MeshStandardMaterial({color:0x3c3f45,roughness:0.9}));
    plate.position.set(0,0.035,0);plate.receiveShadow=true;g.add(plate);
    var barriers=[];
    [0,Math.PI].forEach(function(rot){
      var side=new THREE.Group();side.rotation.y=rot;g.add(side);
      var px=hw+0.75; /* post tuż za krawędzią jezdni, prawa strona */
      var post=rbox(0.32,1.15,0.32,0.05,new THREE.MeshStandardMaterial({color:0xd8d8d8,roughness:0.5}));
      post.position.set(px,0.58,-3.1);side.add(post);
      var mast=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.06,3.4,8),MATS.chrome);
      mast.position.set(px,1.7,-3.9);side.add(mast);
      var cross1=rbox(0.95,0.16,0.04,0.02,new THREE.MeshStandardMaterial({color:0xe8e8e8,roughness:0.4}));
      cross1.position.set(px,3.25,-3.9);cross1.rotation.z=0.7;side.add(cross1);
      var cross2=cross1.clone();cross2.rotation.z=-0.7;side.add(cross2);
      var lampMats=[];
      [-0.28,0.28].forEach(function(dx){
        var lm=new THREE.MeshStandardMaterial({color:0x881111,emissive:0xff2222,emissiveIntensity:0.08});
        var lamp=new THREE.Mesh(new THREE.SphereGeometry(0.14,14,10),lm);
        lamp.position.set(px+dx,2.72,-3.9);side.add(lamp);lampMats.push(lm);
      });
      var pivot=new THREE.Group();pivot.position.set(px,1.12,-3.1);side.add(pivot);
      var armLen=hw+0.9,armSegs=Math.max(3,Math.round(armLen/1.35));
      for(var segI=0;segI<armSegs;segI++){
        var segMesh=rbox(armLen/armSegs,0.16,0.07,0.03,new THREE.MeshStandardMaterial({color:segI%2?0xe8e8e8:0xc02020,roughness:0.45}));
        segMesh.position.set(-(segI+0.5)*(armLen/armSegs),0,0);pivot.add(segMesh);
      }
      pivot.rotation.z=1.35;
      barriers.push({pivot:pivot,lampMats:lampMats});
      /* kolizja w rzeczywistej pozycji posta */
      var lx=rot===0?px:-px,lz=rot===0?-3.1:3.1;
      var wx=cp[0]+lx*Math.cos(roadAng)+lz*Math.sin(roadAng);
      var wz=cp[1]-lx*Math.sin(roadAng)+lz*Math.cos(roadAng);
      addCircCollider(wx,wz,0.30,3.4,"przeszkoda",0.4,0,3.4);
    });
    crossings.push({x:cp[0],z:cp[1],group:g,barriers:barriers,closed:0,active:false});
  });
  buildTrain();
}
function buildTrain(){
  train=new THREE.Group();train.visible=false;scene.add(train);
  var locoPaint=new THREE.MeshPhysicalMaterial({color:0x1d5a34,roughness:0.38,metalness:0.45,clearcoat:0.7});
  var loco=new THREE.Group();
  loco.add(loft([
    {z:8.6,w:1.25,y0:0.7,y1:2.5},{z:8.2,w:1.45,y0:0.55,y1:3.1},{z:5.5,w:1.48,y0:0.5,y1:3.35},
    {z:2.0,w:1.48,y0:0.5,y1:3.9},{z:-1.5,w:1.48,y0:0.5,y1:3.9},{z:-5.5,w:1.45,y0:0.5,y1:3.3},
    {z:-8.4,w:1.3,y0:0.65,y1:2.7}
  ],locoPaint));
  var stripe=rbox(3.0,0.5,16.4,0.05,new THREE.MeshStandardMaterial({color:0xf2c41c,roughness:0.45}));
  stripe.position.set(0,1.35,0);loco.add(stripe);
  var cabGlass=rbox(2.5,0.95,0.1,0.05,MATS.glass);cabGlass.position.set(0,3.25,3.6);loco.add(cabGlass);
  [-1,1].forEach(function(s){
    var sideGlass=rbox(0.08,0.8,2.6,0.04,MATS.glass);sideGlass.position.set(s*1.47,3.2,0.4);loco.add(sideGlass);
    var head=new THREE.Mesh(new THREE.SphereGeometry(0.17,14,10),
      new THREE.MeshStandardMaterial({color:0xfff2cc,emissive:0xffdf99,emissiveIntensity:2.4}));
    head.position.set(s*0.85,2.15,8.55);loco.add(head);
  });
  var beam=new THREE.SpotLight(0xffe9bb,900,130,0.32,0.6,1.2);
  beam.position.set(0,2.4,8.6);loco.add(beam);beam.target.position.set(0,0.4,70);loco.add(beam.target);
  train.add(loco);train.userData.units=[loco];
  for(var wI=0;wI<7;wI++){
    var wagon=new THREE.Group();
    var wPaint=new THREE.MeshStandardMaterial({color:pick([0x6a4a3a,0x4a5560,0x74563a,0x3f4a44]),roughness:0.6,metalness:0.4});
    var box=rbox(2.85,2.5,13.6,0.08,wPaint);box.position.y=2.05;wagon.add(box);
    for(var rib=0;rib<8;rib++)[-1,1].forEach(function(s){
      var r=rbox(0.08,2.5,0.22,0.03,wPaint);r.position.set(s*1.45,2.05,-5.9+rib*1.7);wagon.add(r);
    });
    var load=new THREE.Mesh(new THREE.SphereGeometry(1,18,10),new THREE.MeshStandardMaterial({color:0x2c2c30,roughness:1}));
    load.scale.set(1.25,0.45,6.2);load.position.y=3.35;wagon.add(load);
    train.add(wagon);train.userData.units.push(wagon);
  }
  train.userData.units.forEach(function(u){
    [-5.2,5.2].forEach(function(z){[-1.05,1.05].forEach(function(x){
      var wheel=new THREE.Mesh(new THREE.CylinderGeometry(0.46,0.46,0.16,18),MATS.black);
      wheel.rotation.z=Math.PI/2;wheel.position.set(x,0.46,z);u.add(wheel);
    });});
  });
}
function railPoint(dist){
  var acc=0;
  for(var i=0;i<railPath.length-1;i++){
    var a=railPath[i],b=railPath[i+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(acc+len>=dist){var t=len?(dist-acc)/len:0;
      return{x:lerp(a[0],b[0],t),z:lerp(a[1],b[1],t),ang:Math.atan2(b[0]-a[0],b[1]-a[1])};}
    acc+=len;
  }
  var last=railPath[railPath.length-1],prev=railPath[railPath.length-2]||last;
  return{x:last[0],z:last[1],ang:Math.atan2(last[0]-prev[0],last[1]-prev[1]),done:true};
}
function railLength(){
  var L=0;for(var i=0;i<railPath.length-1;i++)L+=Math.hypot(railPath[i+1][0]-railPath[i][0],railPath[i+1][1]-railPath[i][1]);
  return L;
}
var bellTimer=0;
function updateTrain(dt){
  if(!train||railPath.length<3)return;
  trainState.timer-=dt;
  if(!trainState.active&&trainState.timer<=0){
    trainState.active=true;train.visible=true;
    trainState.dir=Math.random()<0.5?1:-1;
    trainState.dist=trainState.dir>0?-160:railLength()+160;
    trainState.speed=rand(21,30);
    toast("🚂 Pociąg zbliża się do Jawora — rogatki w dół!");
  }
  var locoPos=null;
  if(trainState.active){
    trainState.dist+=trainState.speed*trainState.dir*dt;
    var totalLen=railLength();
    if(trainState.dist<-260||trainState.dist>totalLen+260){
      trainState.active=false;train.visible=false;trainState.timer=rand(55,110);
    }else{
      train.userData.units.forEach(function(unit,ui){
        var pt=railPoint(clamp(trainState.dist-ui*15.4*trainState.dir,0,totalLen));
        placeOnGround(unit,pt.x,pt.z,pt.ang+(trainState.dir<0?Math.PI:0),0.12);
        if(ui===0)locoPos=pt;
      });
      var units=train.userData.units;
      for(var ui2=0;ui2<units.length;ui2++){
        var up=units[ui2].position;
        if(Math.hypot(up.x-player.x,up.z-player.z)<8.5){
          toast("💥 Pociąg nie hamuje! Auto wraca na drogę.");
          shake=0.8;thud(1);heatAdd(0.8,"przejazd przed pociągiem");resetToRoad();break;
        }
      }
    }
  }
  crossings.forEach(function(c){
    var shouldClose=false;
    if(trainState.active&&locoPos){
      var dTrain=Math.hypot(locoPos.x-c.x,locoPos.z-c.z);
      var tailPt=railPoint(clamp(trainState.dist-7*15.4*trainState.dir,0,railLength()));
      var dTail=Math.hypot(tailPt.x-c.x,tailPt.z-c.z);
      var onPath=false;
      for(var i=0;i<railPath.length;i+=3)if(Math.hypot(railPath[i][0]-c.x,railPath[i][1]-c.z)<40){onPath=true;break;}
      shouldClose=(dTrain<340||dTail<60)&&onPath;
    }
    c.active=shouldClose;
    c.closed=clamp(c.closed+(shouldClose?dt*0.55:-dt*0.4),0,1);
    var flash=Math.sin(performance.now()*0.012)>0;
    c.barriers.forEach(function(b){
      b.pivot.rotation.z=lerp(1.35,0.03,c.closed*c.closed*(3-2*c.closed));
      b.lampMats.forEach(function(lm,li){lm.emissiveIntensity=c.active?((li===0)===flash?3.4:0.15):0.08;});
    });
    if(c.active&&Math.hypot(c.x-player.x,c.z-player.z)<90){
      bellTimer-=dt;
      if(bellTimer<=0){bellTimer=0.62;crossingBell();}
    }
  });
}
function crossingBlocking(x,z,ang){
  for(var i=0;i<crossings.length;i++){
    var c=crossings[i];if(!c.active)continue;
    var relx=c.x-x,relz=c.z-z;
    var ahead=relx*Math.sin(ang)+relz*Math.cos(ang);
    var side=Math.abs(relx*Math.cos(ang)-relz*Math.sin(ang));
    if(ahead>2&&ahead<20&&side<6)return true;
  }
  return false;
}

/* ---------- full map (zoom + przeciąganie) ---------- */
var fullMapZoom=1,fullMapCx=-1550,fullMapCz=-1100;
var FULLMAP_BOUNDS={minX:-6400,maxX:2450,minZ:-4250,maxZ:2000};
function fullMapBaseScale(cv){
  return Math.min(cv.width/(FULLMAP_BOUNDS.maxX-FULLMAP_BOUNDS.minX),
                  cv.height/(FULLMAP_BOUNDS.maxZ-FULLMAP_BOUNDS.minZ));
}
function fullMapClampCenter(){
  var cv=$("fullMapCanvas"),s=fullMapBaseScale(cv)*fullMapZoom;
  var hw=cv.width/2/s,hh=cv.height/2/s,b=FULLMAP_BOUNDS;
  fullMapCx=hw*2>=(b.maxX-b.minX)?(b.minX+b.maxX)/2:clamp(fullMapCx,b.minX+hw,b.maxX-hw);
  fullMapCz=hh*2>=(b.maxZ-b.minZ)?(b.minZ+b.maxZ)/2:clamp(fullMapCz,b.minZ+hh,b.maxZ-hh);
}
function fullMapSetZoom(z,cx,cz){
  fullMapZoom=clamp(z,1,9);
  if(cx!==undefined){fullMapCx=cx;fullMapCz=cz;}
  fullMapClampCenter();drawFullMap();
}
function fullMapZoomStep(dir){
  fullMapSetZoom(fullMapZoom*(dir>0?1.45:1/1.45),mapCursor.x,mapCursor.z);
}
function drawFullMap(){
  var cv=$("fullMapCanvas"),g=cv.getContext("2d"),W=cv.width,H=cv.height;
  g.fillStyle="#14231a";g.fillRect(0,0,W,H);
  fullMapClampCenter();
  var s=fullMapBaseScale(cv)*fullMapZoom;
  function X(x){return W/2+(x-fullMapCx)*s;}
  function Y(z){return H/2+(z-fullMapCz)*s;}
  g.lineCap="round";
  var lwScale=clamp(Math.sqrt(fullMapZoom),1,2.6);
  /* rzeźba terenu: cieniowanie wzgórz i doliny Nysy (DEM) */
  var cell=Math.max(55,16/s);
  var vx0=fullMapCx-W/2/s,vx1=fullMapCx+W/2/s,vz0=fullMapCz-H/2/s,vz1=fullMapCz+H/2/s;
  for(var hx=Math.floor(vx0/cell)*cell;hx<vx1;hx+=cell){
    for(var hz=Math.floor(vz0/cell)*cell;hz<vz1;hz+=cell){
      var e=groundElev(hx+cell/2,hz+cell/2);
      var gx=(groundElev(hx+cell,hz+cell/2)-groundElev(hx,hz+cell/2))/cell;
      var gz=(groundElev(hx+cell/2,hz+cell)-groundElev(hx+cell/2,hz))/cell;
      var shade=clamp(0.52+(e-185)/260-(gx*0.7+gz*0.7)*2.4,0.08,1);
      var rr=Math.round(24+shade*66),gg=Math.round(44+shade*74),bb=Math.round(26+shade*40);
      g.fillStyle="rgb("+rr+","+gg+","+bb+")";
      g.fillRect(X(hx)-0.5,Y(hz)-0.5,cell*s+1,cell*s+1);
    }
  }
  /* obszary, woda, rzeki, parkingi */
  var AREA_MAP_C={grass:"#2c4a26",forest:"#1e3a1e",wood:"#1e3a1e",farmland:"#4a4230",park:"#2c5a2c",
    pitch:"#2c6a34",cemetery:"#2a4a30",industrial:"#4a4a48",commercial:"#55504a",retail:"#55504a",
    residential:"#3a4234",allotments:"#3a5230",orchard:"#33502c",scrub:"#3a4a30",meadow:"#3d5a34",grassland:"#3d5a34"};
  (MAP.areas||[]).forEach(function(a){
    g.fillStyle=AREA_MAP_C[a.k]||"#2c4a26";
    g.beginPath();
    a.p.forEach(function(p,i){if(i===0)g.moveTo(X(p[0]),Y(p[1]));else g.lineTo(X(p[0]),Y(p[1]));});
    g.closePath();g.fill();
  });
  g.fillStyle="#2e6a96";
  (MAP.water||[]).forEach(function(pts){
    g.beginPath();
    pts.forEach(function(p,i){if(i===0)g.moveTo(X(p[0]),Y(p[1]));else g.lineTo(X(p[0]),Y(p[1]));});
    g.closePath();g.fill();
  });
  (MAP.parking||[]).forEach(function(pts){
    g.fillStyle="rgba(150,155,160,0.55)";
    g.beginPath();
    pts.forEach(function(p,i){if(i===0)g.moveTo(X(p[0]),Y(p[1]));else g.lineTo(X(p[0]),Y(p[1]));});
    g.closePath();g.fill();
  });
  (MAP.rivers||[]).forEach(function(r){
    g.strokeStyle="#3d8ab8";g.lineWidth=(r.t==="river"?4.5:r.t==="stream"?2:1)*lwScale;
    g.beginPath();
    r.p.forEach(function(p,i){if(i===0)g.moveTo(X(p[0]),Y(p[1]));else g.lineTo(X(p[0]),Y(p[1]));});
    g.stroke();
  });
  /* budynki przy dużym zoomie */
  if(fullMapZoom>2.4){
    g.fillStyle="rgba(220,205,180,0.75)";
    MAP.buildings.forEach(function(b){
      var p0=b.p[0];
      if(p0[0]<fullMapCx-W/2/s-200||p0[0]>fullMapCx+W/2/s+200||p0[1]<fullMapCz-H/2/s-200||p0[1]>fullMapCz+H/2/s+200)return;
      g.beginPath();
      b.p.forEach(function(p,i){if(i===0)g.moveTo(X(p[0]),Y(p[1]));else g.lineTo(X(p[0]),Y(p[1]));});
      g.closePath();g.fill();
    });
  }
  for(var pass=0;pass<2;pass++)MAP.roads.forEach(function(r){
    var base=r.t==="motorway"?4.8:r.t==="motorway_link"?2.6:r.t==="secondary"?3.2:r.t==="tertiary"?2.4:r.t==="service"?1.1:1.5;
    g.strokeStyle=pass===0?"rgba(4,10,7,0.9)":
      (r.t==="motorway"?"#7ab8e8":r.t==="secondary"?"#f2dc8a":r.t==="tertiary"?"#e6edf2":r.t==="service"?"rgba(190,200,205,0.5)":"rgba(232,238,242,0.92)");
    g.lineWidth=(pass===0?base+1.7:base)*lwScale;
    g.beginPath();
    r.p.forEach(function(p,i){if(i===0)g.moveTo(X(p[0]),Y(p[1]));else g.lineTo(X(p[0]),Y(p[1]));});
    g.stroke();
  });
  g.strokeStyle="#8a8f96";g.lineWidth=2;g.setLineDash([7,5]);
  (MAP.rail||[]).forEach(function(pts){
    g.beginPath();
    pts.forEach(function(p,i){if(i===0)g.moveTo(X(p[0]),Y(p[1]));else g.lineTo(X(p[0]),Y(p[1]));});
    g.stroke();
  });
  g.setLineDash([]);
  g.fillStyle="rgba(255,255,255,0.95)";g.font="700 "+(fullMapZoom>2.2?17:15)+"px Arial";g.textAlign="center";
  var named={};
  MAP.roads.forEach(function(r){
    if(!r.n||named[r.n])return;
    if(fullMapZoom<=2.2&&r.t!=="secondary"&&r.t!=="tertiary")return;
    named[r.n]=1;
    var mid=r.p[(r.p.length/2)|0];
    g.fillText(r.n,X(mid[0]),Y(mid[1])-4);
  });
  if(fullMapZoom>1.6){
    g.font="700 14px Arial";g.textAlign="center";
    MAP.pois.forEach(function(p){
      if(poiPriority(p)>2&&fullMapZoom<3.2)return;
      var px=X(p.p[0]),py=Y(p.p[1]);
      if(px<-80||px>W+80||py<-40||py>H+40)return;
      g.fillStyle=p.k==="supermarket"?"#ffd23f":p.k==="place_of_worship"?"#e8dcc0":"rgba(255,255,255,0.92)";
      g.fillText(p.n,px,py-6);
      g.beginPath();g.arc(px,py,3,0,7);g.fill();
    });
  }
  g.font="900 34px Arial";g.fillStyle="#ffd23f";
  g.fillText("JAWOR 59-400",X(150),Y(-1150));
  g.fillText("PIOTROWICE 59-424",X(-2950),Y(-700));
  g.font="700 16px Arial";g.fillStyle="#fff";
  g.fillText("Plac Wolności",X(0),Y(60));
  g.fillText("Rynek",X(232),Y(205));
  g.fillStyle="#7ee787";g.fillText("ANKUS · Piotrowice 68A",X(-2396),Y(-950));
  g.font="900 30px Arial";g.fillStyle="#ffd23f";
  g.fillText("CHEŁMIEC",X(-4200),Y(700));
  g.font="700 17px Arial";g.fillStyle="#fff";
  g.fillText("Kolonia Chełmiec",X(-4902),Y(640));
  g.fillText("Jerzyków (Kolonia Jeżyków)",X(-4991),Y(1000));
  g.fillStyle="#e8c88a";g.fillText("🪚 Stolarnia · Chełmiec 60",X(-4458),Y(1060));
  g.fillStyle="#cfd6dd";g.fillText("Winna Góra · kopalnia bazaltu",X(-3703),Y(-760));
  g.fillStyle="#fff";g.fillText("✝ Kalwaria · Górzec 445 m",X(-6216),Y(-300));
  trafficCars.forEach(function(c){
    g.fillStyle=c.isTruck?"#ff9a3c":"#ffd23f";
    g.beginPath();g.arc(X(c.x),Y(c.z),c.isTruck?5:3.6,0,7);g.fill();
  });
  policeCars.forEach(function(p){
    g.fillStyle="#2255ff";g.beginPath();g.arc(X(p.x),Y(p.z),7,0,7);g.fill();
    g.fillStyle="#ff3333";g.beginPath();g.arc(X(p.x),Y(p.z),3.6,0,7);g.fill();
  });
  if(trainState.active&&train&&train.userData.units[0]){
    var tp=train.userData.units[0].position;
    g.font="26px Arial";g.fillText("🚂",X(tp.x),Y(tp.z));
  }
  LANDMARKS.forEach(function(lm){
    g.font="24px Arial";g.textAlign="center";g.fillText(lm.icon,X(lm.x),Y(lm.z));
    g.font="700 17px Arial";g.fillStyle="#ffe9bb";g.fillText(lm.name,X(lm.x),Y(lm.z)-20);
  });
  drawRouteOnCanvas(g,X,Y);
  if(spotIsEvening())SPOTS.forEach(function(sp){
    g.font="26px Arial";g.textAlign="center";g.fillText("🔥",X(sp.x),Y(sp.z));
    g.font="700 17px Arial";g.fillStyle="#ffb37a";g.fillText(sp.name,X(sp.x),Y(sp.z)-22);
  });
  g.strokeStyle="#7ee787";g.lineWidth=2.5;
  g.beginPath();g.arc(X(mapCursor.x),Y(mapCursor.z),14,0,7);g.stroke();
  g.beginPath();g.moveTo(X(mapCursor.x)-20,Y(mapCursor.z));g.lineTo(X(mapCursor.x)+20,Y(mapCursor.z));
  g.moveTo(X(mapCursor.x),Y(mapCursor.z)-20);g.lineTo(X(mapCursor.x),Y(mapCursor.z)+20);g.stroke();
  g.save();g.translate(X(player.x),Y(player.z));g.rotate(-player.heading+Math.PI);
  g.fillStyle="#ff4545";g.strokeStyle="#fff";g.lineWidth=2;
  g.beginPath();g.moveTo(0,-13);g.lineTo(8,10);g.lineTo(0,5);g.lineTo(-8,10);g.closePath();g.fill();g.stroke();
  g.restore();
}
var fullMapOpen=false;
function toggleFullMap(force){
  fullMapOpen=force!==undefined?force:!fullMapOpen;
  $("fullmap").classList.toggle("hidden",!fullMapOpen);
  if(fullMapOpen){
    mapCursor.x=player.x;mapCursor.z=player.z;
    if(fullMapZoom>1){fullMapCx=player.x;fullMapCz=player.z;}
    drawFullMap();
  }
}

/* ---------- puddle scene reflections ---------- */
var cubeCam=null,cubeTimer=0,cubeLastX=1e9,cubeLastZ=1e9;
function updatePuddleReflections(dt){
  if(wetness<0.45||quality==="low"||gameState!=="playing")return;
  cubeTimer-=dt;
  var moved=Math.hypot(player.x-cubeLastX,player.z-cubeLastZ);
  if(cubeTimer>0&&moved<14)return; /* bez skoków odbicia co chwilę */
  cubeTimer=2.2;cubeLastX=player.x;cubeLastZ=player.z;
  if(!cubeCam){
    var rt=new THREE.WebGLCubeRenderTarget(128,{generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter});
    cubeCam=new THREE.CubeCamera(0.5,900,rt);scene.add(cubeCam);
  }
  cubeCam.position.set(player.x,(player.baseY||0)+0.55,player.z);
  puddles.forEach(function(p){p.visible=false;});
  var carVis=carMesh?carMesh.visible:true;
  if(carMesh)carMesh.visible=false; /* własne auto nie odbija się w kałuży pod sobą */
  var rainVis=rainPoints?rainPoints.visible:false;
  if(rainPoints)rainPoints.visible=false;
  cubeCam.update(renderer,scene);
  if(carMesh)carMesh.visible=carVis;
  if(rainPoints)rainPoints.visible=rainVis;
  puddles.forEach(function(p){p.visible=true;});
  if(puddleMat.envMap!==cubeCam.renderTarget.texture){
    puddleMat.envMap=cubeCam.renderTarget.texture;puddleMat.needsUpdate=true;
  }
}

/* ---------- ANKUS Scania semi tipper ---------- */
function ankusTextPlane(text,w,h,fg){
  var c=document.createElement("canvas");c.width=512;c.height=128;
  var g=c.getContext("2d");
  g.font="900 92px Arial";g.textAlign="center";g.textBaseline="middle";
  g.lineWidth=10;g.strokeStyle="rgba(0,0,0,0.55)";g.strokeText(text,256,68);
  g.fillStyle=fg||"#ffd23f";g.fillText(text,256,68);
  var t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w,h),
    new THREE.MeshBasicMaterial({map:t,transparent:true,side:THREE.DoubleSide}));
}
function buildAnkusScania(){
  var g=new THREE.Group();
  var green=new THREE.MeshPhysicalMaterial({color:0x1e6b34,roughness:0.34,metalness:0.10,clearcoat:1,clearcoatRoughness:0.12,envMapIntensity:1.25});
  var greenDark=new THREE.MeshStandardMaterial({color:0x17522a,roughness:0.5,metalness:0.4});
  g.add(loft([
    {z:6.9,w:1.02,y0:0.55,y1:1.7},{z:6.75,w:1.18,y0:0.42,y1:2.6},{z:6.35,w:1.22,y0:0.40,y1:3.45},
    {z:5.2,w:1.24,y0:0.40,y1:3.62},{z:4.15,w:1.22,y0:0.40,y1:3.55},{z:3.95,w:1.14,y0:0.45,y1:3.3}
  ],green));
  var shield=rbox(2.05,1.05,0.08,0.05,MATS.glass);shield.position.set(0,2.78,6.52);shield.rotation.x=0.16;g.add(shield);
  var visor=rbox(2.3,0.34,0.55,0.06,greenDark);visor.position.set(0,3.52,6.55);visor.rotation.x=0.18;g.add(visor);
  var visorText=ankusTextPlane("ANKUS",1.9,0.42,"#ffd23f");
  visorText.position.set(0,3.54,6.86);visorText.rotation.x=0.18;g.add(visorText);
  var grille=rbox(1.72,1.05,0.10,0.05,new THREE.MeshStandardMaterial({color:0xc9ced6,roughness:0.28,metalness:0.9,envMapIntensity:1.4}));
  grille.position.set(0,1.42,6.88);g.add(grille);
  for(var gi=0;gi<5;gi++){var slat=rbox(1.6,0.07,0.05,0.02,MATS.trim);slat.position.set(0,1.05+gi*0.2,6.94);g.add(slat);}
  var badge=ankusTextPlane("SCANIA",0.95,0.2,"#e8ecf2");badge.position.set(0,2.12,6.93);g.add(badge);
  [-1,1].forEach(function(s){
    var hl=rbox(0.44,0.30,0.09,0.06,new THREE.MeshStandardMaterial({color:0xdcebf4,emissive:0xaac4d8,emissiveIntensity:0.4,roughness:0.18}));
    hl.position.set(s*0.88,0.92,6.86);g.add(hl);
    var sideGlass=rbox(0.06,0.85,1.15,0.04,MATS.glass);sideGlass.position.set(s*1.23,2.82,5.75);g.add(sideGlass);
    var doorText=ankusTextPlane("ANKUS",1.25,0.3,"#ffd23f");
    doorText.position.set(s*1.26,1.95,5.55);doorText.rotation.y=s*Math.PI/2;g.add(doorText);
    var mir=rbox(0.08,0.52,0.24,0.04,MATS.black);mir.position.set(s*1.42,2.85,6.35);g.add(mir);
    var stack=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,2.6,12),MATS.chrome);
    stack.position.set(s*1.18,2.2,3.95);g.add(stack);
  });
  var bumper=rbox(2.42,0.4,0.26,0.08,greenDark);bumper.position.set(0,0.5,6.88);g.add(bumper);
  var plate=new THREE.Mesh(new THREE.BoxGeometry(0.52,0.115,0.015),
    new THREE.MeshStandardMaterial({map:plateTex("DJA ANKUS"),roughness:0.5}));
  plate.position.set(0,0.52,7.03);g.add(plate);
  var chassis=rbox(1.7,0.38,5.6,0.06,MATS.black);chassis.position.set(0,0.78,4.4);g.add(chassis);
  var tank=new THREE.Mesh(new THREE.CylinderGeometry(0.36,0.36,1.7,16),MATS.chrome);
  tank.rotation.x=Math.PI/2;tank.position.set(1.0,0.72,4.7);g.add(tank);
  var trailer=new THREE.Group();trailer.position.set(0,0,-1.2);g.add(trailer);
  var bed=rbox(2.5,1.85,8.6,0.07,green);bed.position.set(0,2.25,-2.6);trailer.add(bed);
  var bedTop=rbox(2.56,0.14,8.66,0.04,greenDark);bedTop.position.set(0,3.22,-2.6);trailer.add(bedTop);
  for(var rib=0;rib<8;rib++)[-1,1].forEach(function(s){
    var r=rbox(0.08,1.85,0.2,0.03,greenDark);r.position.set(s*1.27,2.25,-6.4+rib*1.1);trailer.add(r);
  });
  [-1,1].forEach(function(s){
    var sideText=ankusTextPlane("ANKUS",4.6,1.05,"#ffd23f");
    sideText.position.set(s*1.32,2.35,-2.6);sideText.rotation.y=s*Math.PI/2;trailer.add(sideText);
    var tail=rbox(0.4,0.22,0.08,0.04,MATS.redLens);tail.position.set(s*0.95,1.25,-7.35);trailer.add(tail);
  });
  var heap=new THREE.Mesh(new THREE.SphereGeometry(1,20,12),new THREE.MeshStandardMaterial({color:0x8d8578,roughness:1}));
  heap.scale.set(1.12,0.5,4.0);heap.position.set(0,3.3,-2.6);heap.castShadow=true;trailer.add(heap);
  for(var rock=0;rock<30;rock++){
    var rk=new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.07,0.18),0),new THREE.MeshStandardMaterial({color:pick([0x7a7264,0x9a9284,0x6a6256]),roughness:1}));
    rk.position.set(rand(-0.95,0.95),3.62+rand(0,0.16),-2.6+rand(-3.6,3.6));trailer.add(rk);
  }
  var tChassis=rbox(1.8,0.34,9.4,0.05,MATS.black);tChassis.position.set(0,1.15,-2.6);trailer.add(tChassis);
  var wheels=[];
  [[-1.05,5.9],[1.05,5.9],[-1.05,3.1],[1.05,3.1],
   [-1.08,-4.4],[1.08,-4.4],[-1.08,-5.9],[1.08,-5.9],[-1.08,-7.4],[1.08,-7.4]].forEach(function(p){
    var w=makeWheel(0.52,0.4,"dark",p[0]<0?-1:1);w.position.set(p[0],0.52,p[1]);
    g.add(w);wheels.push(w);
  });
  var glowMat=new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.88,0.88].forEach(function(x){var s=new THREE.Sprite(glowMat);s.scale.set(1.05,0.6,1);s.position.set(x,0.92,7.05);g.add(s);});
  g.userData={wheels:wheels,glowMat:glowMat,len:15.5};
  return g;
}
function buildAnkusBase(){
  var x=-2396,z=-889;
  var sign=textSprite("ANKUS · Piotrowice 68A",{h:3.6,bg:"rgba(23,82,42,0.92)",border:"rgba(255,210,63,0.95)",fg:"#ffd23f"});
  sign.position.set(x,groundY(x,z)+11,z);labelGroup.add(sign);
  var yard=new THREE.Mesh(new THREE.PlaneGeometry(46,34),new THREE.MeshStandardMaterial({color:0x7a766c,roughness:1}));
  yard.rotation.order="YXZ";yard.rotation.x=-Math.PI/2-slopeAt(x,z+16,0).pitch;yard.position.set(x,groundY(x,z+16)+0.06,z+16);yard.receiveShadow=true;scene.add(yard);
  for(var i=0;i<4;i++){
    var heap=new THREE.Mesh(new THREE.ConeGeometry(rand(3.4,5),rand(2.2,3.4),18),
      new THREE.MeshStandardMaterial({color:pick([0x8d8578,0x9a9284,0x7a7264]),roughness:1}));
    heap.position.set(x-16+i*10.5,groundY(x-16+i*10.5,z+26)+1.2,z+26);heap.castShadow=true;scene.add(heap);
  }
  var parked=buildAnkusScania();placeOnGround(parked,x-8,z+8,0.5);scene.add(parked);
  var parked2=buildDumpTruck();placeOnGround(parked2,x+13,z+6,-0.35);scene.add(parked2);
  addStaticVehicle(x-8+Math.sin(0.5)*-0.8,z+8+Math.cos(0.5)*-0.8,0.5,6.8,1.32,"zaparkowane auto");
  addStaticVehicle(x+13,z+6,-0.35,3.0,1.28,"zaparkowane auto");
  for(var hi=0;hi<4;hi++)addCircCollider(x-16+hi*10.5,z+26,3.9,2.6,"przeszkoda",3.9,0,2.6);
}

/* ---------- dom użytkownika w Piotrowicach (obrys OSM/geoportal) ---------- */
var HOME={x:-3687,z:310};
var startChoice="jawor";
function buildHome(){
  var g=new THREE.Group();
  g.position.set(HOME.x,groundY(HOME.x,HOME.z),HOME.z);
  g.rotation.y=-0.29; /* orientacja wg obrysu OSM */
  scene.add(g);
  var wallMat=new THREE.MeshStandardMaterial({color:0xf1efe9,roughness:0.88});
  var wallMat2=new THREE.MeshStandardMaterial({color:0xe2ddd1,roughness:0.9});
  var roofMat=new THREE.MeshStandardMaterial({color:0x2f3339,roughness:0.82});
  var trimMat=new THREE.MeshStandardMaterial({color:0xf4f1e8,roughness:0.6});
  /* bryła: 2 kondygnacje, proporcje z obrysu (powiększone do skali auta) */
  var W=10.5,D=8.2,H=5.6;
  var body=rbox(W,H,D,0.06,wallMat);body.position.y=H/2;g.add(body);
  var plinth=rbox(W+0.25,0.7,D+0.25,0.05,new THREE.MeshStandardMaterial({color:0x8a8378,roughness:0.95}));
  plinth.position.y=0.35;g.add(plinth);
  var band=rbox(W+0.18,0.28,D+0.18,0.04,wallMat2);band.position.y=2.95;g.add(band);
  /* dach dwuspadowy z okapem + komin */
  var roofShape=new THREE.Shape();
  roofShape.moveTo(-W/2-0.65,0);roofShape.lineTo(W/2+0.65,0);roofShape.lineTo(0,3.1);roofShape.closePath();
  var roofGeo=new THREE.ExtrudeGeometry(roofShape,{depth:D+1.1,bevelEnabled:false});
  var roof=new THREE.Mesh(roofGeo,roofMat);
  roof.position.set(0,H,-(D+1.1)/2);roof.castShadow=true;roof.receiveShadow=true;g.add(roof);
  /* dachówka: pasy */
  for(var ri=0;ri<7;ri++){
    [-1,1].forEach(function(s){
      var strip=rbox(0.09,0.05,D+1.15,0.02,new THREE.MeshStandardMaterial({color:0x22262c,roughness:0.9}));
      var t=ri/7;
      strip.position.set(s*(W/2+0.6)*(1-t),H+3.1*t+0.04,0);
      strip.rotation.z=s*-0.52;g.add(strip);
    });
  }
  var chimney=rbox(0.75,1.7,0.75,0.05,new THREE.MeshStandardMaterial({color:0x4a4d52,roughness:0.9}));
  chimney.position.set(2.6,H+2.9,0.8);g.add(chimney);
  var chimneyCap=rbox(0.95,0.16,0.95,0.04,MATS.trim);chimneyCap.position.set(2.6,H+3.8,0.8);g.add(chimneyCap);
  /* okna z ramami, parapetami i firankami; drzwi wejściowe z daszkiem */
  function windowUnit(x,y,z,ry,big){
    var wg=new THREE.Group();wg.position.set(x,y,z);wg.rotation.y=ry;g.add(wg);
    var w=big?1.7:1.15,h=big?1.55:1.35;
    var darkFrame=new THREE.MeshStandardMaterial({color:0x33383e,roughness:0.5,metalness:0.3});
    var frame=rbox(w+0.16,h+0.16,0.1,0.03,darkFrame);wg.add(frame);
    var glass=rbox(w,h,0.06,0.02,new THREE.MeshPhysicalMaterial({color:0x2a3d4d,roughness:0.08,metalness:0.2,clearcoat:1,envMapIntensity:1.6,emissive:0xffc37a,emissiveIntensity:0.06}));
    glass.position.z=0.045;wg.add(glass);
    var mullV=rbox(0.055,h,0.04,0.015,darkFrame);mullV.position.z=0.085;wg.add(mullV);
    var mullH=rbox(w,0.055,0.04,0.015,darkFrame);mullH.position.z=0.085;wg.add(mullH);
    var sill=rbox(w+0.3,0.09,0.24,0.03,trimMat);sill.position.set(0,-h/2-0.1,0.08);wg.add(sill);
    var curtain=rbox(w*0.42,h*0.92,0.02,0.01,new THREE.MeshStandardMaterial({color:0xf2ead8,roughness:0.95,transparent:true,opacity:0.85}));
    curtain.position.set(-w*0.26,0,0.02);wg.add(curtain);
    return wg;
  }
  var frontZ=-D/2-0.03,backZ=D/2+0.03;
  [-3.4,3.4].forEach(function(x){windowUnit(x,1.75,frontZ,Math.PI,true);});
  [-3.4,3.4].forEach(function(x){windowUnit(x,4.35,frontZ,Math.PI,false);});
  [-3.2,0.2,3.4].forEach(function(x){windowUnit(x,1.75,backZ,0,false);windowUnit(x,4.35,backZ,0,false);});
  [-2.2,2.2].forEach(function(z){
    windowUnit(-W/2-0.03,1.8,z,-Math.PI/2,false);
    windowUnit(W/2+0.03,4.35,z,Math.PI/2,false);
  });
  windowUnit(W/2+0.03,1.8,0,Math.PI/2,true);
  /* lukarna z balkonem na froncie (jak na zdjęciu) */
  var dormer=rbox(2.7,2.35,1.0,0.05,wallMat);dormer.position.set(0,5.55,frontZ-0.32);g.add(dormer);
  var dormerShape=new THREE.Shape();
  dormerShape.moveTo(-1.65,0);dormerShape.lineTo(1.65,0);dormerShape.lineTo(0,1.25);dormerShape.closePath();
  var dormerRoof=new THREE.Mesh(new THREE.ExtrudeGeometry(dormerShape,{depth:1.45,bevelEnabled:false}),roofMat);
  dormerRoof.position.set(0,6.72,frontZ-1.05);dormerRoof.castShadow=true;g.add(dormerRoof);
  windowUnit(0,5.75,frontZ-0.85,Math.PI,false);
  var balcony=rbox(2.9,0.15,1.05,0.04,new THREE.MeshStandardMaterial({color:0x3a3f46,roughness:0.7}));
  balcony.position.set(0,4.32,frontZ-0.55);g.add(balcony);
  for(var bbi=0;bbi<9;bbi++){
    var bbar=rbox(0.045,0.72,0.09,0.015,MATS.black);
    bbar.position.set(-1.32+bbi*0.33,4.75,frontZ-1.02);g.add(bbar);
  }
  var brail=rbox(2.85,0.06,0.06,0.02,MATS.black);brail.position.set(0,5.12,frontZ-1.02);g.add(brail);
  /* drzwi + ganek */
  var door=rbox(1.15,2.25,0.12,0.04,new THREE.MeshStandardMaterial({color:0x2b2f36,roughness:0.55}));
  door.position.set(0,1.28,frontZ-0.04);g.add(door);
  var doorGlass=rbox(0.62,0.85,0.05,0.02,MATS.glass);doorGlass.position.set(0,1.72,frontZ-0.11);g.add(doorGlass);
  var handle=new THREE.Mesh(new THREE.SphereGeometry(0.055,12,10),MATS.chrome);
  handle.position.set(0.42,1.25,frontZ-0.14);g.add(handle);
  var canopy=rbox(2.3,0.12,1.25,0.05,roofMat);canopy.position.set(0,2.72,frontZ-0.62);canopy.rotation.x=0.24;g.add(canopy);
  [-0.95,0.95].forEach(function(x){
    var post=new THREE.Mesh(new THREE.CylinderGeometry(0.055,0.055,2.6,10),trimMat);
    post.position.set(x,1.3,frontZ-1.12);post.castShadow=true;g.add(post);
  });
  var steps=rbox(1.9,0.22,1.0,0.04,new THREE.MeshStandardMaterial({color:0xa39a8c,roughness:0.95}));
  steps.position.set(0,0.11,frontZ-0.55);g.add(steps);
  var numPlate=textSprite("DOM",{h:0.42,bg:"rgba(20,50,90,0.95)",border:"rgba(255,255,255,0.8)"});
  numPlate.position.set(1.05,2.35,frontZ-0.25);g.add(numPlate);
  /* garaż / budynek gospodarczy z boku */
  var garage=new THREE.Group();garage.position.set(W/2+4.6,0,1.2);g.add(garage);
  var gBody=rbox(6.4,3.1,5.6,0.06,new THREE.MeshStandardMaterial({color:0x494f57,roughness:0.9}));gBody.position.y=1.55;garage.add(gBody);
  var gRoof=rbox(6.9,0.22,6.1,0.06,roofMat);gRoof.position.y=3.28;gRoof.rotation.z=0.07;garage.add(gRoof);
  var gDoor=rbox(3.4,2.35,0.1,0.04,new THREE.MeshStandardMaterial({color:0x5a6068,roughness:0.45,metalness:0.6}));
  gDoor.position.set(0,1.22,-2.84);garage.add(gDoor);
  for(var gi=0;gi<5;gi++){var rib=rbox(3.4,0.06,0.05,0.02,MATS.trim);rib.position.set(0,0.35+gi*0.46,-2.91);garage.add(rib);}
  /* podwórko: kostka, trawnik, ścieżka */
  var yard=new THREE.Mesh(new THREE.PlaneGeometry(30,24),new THREE.MeshStandardMaterial({color:0x6d8a4e,roughness:1}));
  yard.rotation.x=-Math.PI/2;yard.position.set(2,0.055,2);yard.receiveShadow=true;g.add(yard);
  var gravelTex=makeTex(256,256,function(gg,w,h){
    gg.fillStyle="#a99c86";gg.fillRect(0,0,w,h);
    for(var i=0;i<6500;i++){var v=rand(0,1);gg.fillStyle=v<0.4?"#97876d":(v<0.75?"#bcb09a":"#8a7a61");
      gg.beginPath();gg.ellipse(Math.random()*w,Math.random()*h,rand(1.5,4),rand(1,3),Math.random()*3,0,7);gg.fill();}
  },true);
  gravelTex.repeat.set(3,7);
  var driveMat=new THREE.MeshStandardMaterial({map:gravelTex,roughness:1});
  applyPBR(driveMat,{map:"gravel.jpg",normal:"gravel-normal.jpg",repeat:[3,7],normalScale:0.7});
  var drive=new THREE.Mesh(new THREE.PlaneGeometry(7.5,17),driveMat);
  drive.rotation.x=-Math.PI/2;drive.position.set(4.5,0.205,-11);drive.receiveShadow=true;g.add(drive);
  for(var pi=0;pi<6;pi++){
    var slab=new THREE.Mesh(new THREE.PlaneGeometry(1.5,0.9),new THREE.MeshStandardMaterial({color:0xb5aea0,roughness:0.95}));
    slab.rotation.x=-Math.PI/2;slab.position.set(0,0.08,frontZ-1.6-pi*1.15);slab.receiveShadow=true;g.add(slab);
  }
  /* ogrodzenie z bramą (przerwa na podjazd) */
  var homeCos=Math.cos(-0.29),homeSin=Math.sin(-0.29);
  function homeWorld(x,z){return[HOME.x+x*homeCos+z*homeSin,HOME.z-x*homeSin+z*homeCos];}
  function homeSeg(x0,z0,x1,z1,r,h,label){
    var a=homeWorld(x0,z0),b=homeWorld(x1,z1);
    addSegCollider(a[0],a[1],b[0],b[1],r,h,label);
  }
  var fenceMat=new THREE.MeshStandardMaterial({color:0x4c4f55,roughness:0.5,metalness:0.6});
  var postMat=new THREE.MeshStandardMaterial({color:0x8a8378,roughness:0.9});
  function fenceRun(x0,z0,x1,z1){
    homeSeg(x0,z0,x1,z1,0.15,1.4,"płot");
    var len=Math.hypot(x1-x0,z1-z0),ang=Math.atan2(x1-x0,z1-z0);
    var n=Math.max(1,Math.round(len/2.4));
    for(var i=0;i<=n;i++){
      var post=rbox(0.22,1.35,0.22,0.03,postMat);
      post.position.set(lerp(x0,x1,i/n),0.67,lerp(z0,z1,i/n));g.add(post);
    }
    [0.45,1.05].forEach(function(y){
      var rail=rbox(0.05,0.07,len,0.02,fenceMat);
      rail.position.set((x0+x1)/2,y,(z0+z1)/2);rail.rotation.y=ang;g.add(rail);
    });
    var bars=Math.floor(len/0.42);
    for(var b=0;b<bars;b++){
      var t=(b+0.5)/bars;
      var bar=rbox(0.035,1.15,0.035,0.012,fenceMat);
      bar.position.set(lerp(x0,x1,t),0.62,lerp(z0,z1,t));g.add(bar);
    }
  }
  function concreteFenceRun(x0,z0,x1,z1){
    homeSeg(x0,z0,x1,z1,0.20,2.0,"płot");
    var len=Math.hypot(x1-x0,z1-z0),ang=Math.atan2(x1-x0,z1-z0);
    var n=Math.max(1,Math.round(len/2.55));
    var panelMat=new THREE.MeshStandardMaterial({color:0xcac4b8,roughness:0.95});
    var grooveMat=new THREE.MeshStandardMaterial({color:0xa8a193,roughness:0.95});
    for(var i=0;i<n;i++){
      var t=(i+0.5)/n,px=lerp(x0,x1,t),pz=lerp(z0,z1,t);
      var panel=rbox(0.15,1.85,len/n-0.09,0.02,panelMat);
      panel.position.set(px,0.93,pz);panel.rotation.y=ang;g.add(panel);
      [0.48,0.95,1.42].forEach(function(y){
        var groove=rbox(0.17,0.09,len/n-0.12,0.01,grooveMat);
        groove.position.set(px,y,pz);groove.rotation.y=ang;g.add(groove);
      });
    }
    for(var j=0;j<=n;j++){
      var cpost=rbox(0.26,2.0,0.26,0.03,grooveMat);
      cpost.position.set(lerp(x0,x1,j/n),1.0,lerp(z0,z1,j/n));g.add(cpost);
    }
  }
  fenceRun(-13,-13.5,0.6,-13.5);
  fenceRun(8.6,-13.5,15,-13.5);
  fenceRun(-13,-13.5,-13,12);
  concreteFenceRun(15,-13.5,15,12); /* betonowe ogrodzenie z prawej, jak na zdjęciu */
  concreteFenceRun(-13,12,15,12);
  /* czarna brama siatkowa, jedno skrzydło otwarte na podjazd */
  function gateLeaf(wid){
    var leaf=new THREE.Group();
    [0.18,0.72,1.28].forEach(function(y){
      var rail=rbox(wid,0.07,0.06,0.02,MATS.black);rail.position.set(wid/2,y,0);leaf.add(rail);
    });
    var bars=Math.floor(wid/0.34);
    for(var i=0;i<=bars;i++){
      var bar=rbox(0.04,1.18,0.04,0.012,MATS.black);
      bar.position.set(0.06+i*(wid-0.12)/bars,0.73,0);leaf.add(bar);
    }
    var diag=rbox(wid*0.98,0.055,0.05,0.015,MATS.black);
    diag.position.set(wid/2,0.73,0.01);diag.rotation.z=Math.atan2(1.1,wid);leaf.add(diag);
    return leaf;
  }
  /* oba skrzydła otwarte na oścież do środka, wzdłuż krawędzi podjazdu,
     żeby przejazd przez bramę był czysty (wcześniej prawe zasłaniało podjazd) */
  var gate=new THREE.Group();gate.position.set(0.6,0,-13.5);gate.rotation.y=-Math.PI/2+0.10;g.add(gate);
  gate.add(gateLeaf(4.0));
  homeSeg(0.6,-13.5,0.6+4*Math.cos(-Math.PI/2+0.10),-13.5-4*Math.sin(-Math.PI/2+0.10),0.13,1.4,"brama");
  var gate2=new THREE.Group();gate2.position.set(8.6,0,-13.5);gate2.rotation.y=-Math.PI/2-0.10;g.add(gate2);
  gate2.add(gateLeaf(4.0));
  homeSeg(8.6,-13.5,8.6+4*Math.cos(-Math.PI/2-0.10),-13.5-4*Math.sin(-Math.PI/2-0.10),0.13,1.4,"brama");
  /* drzewa i krzewy */
  function tree(x,z,s){
    var tw=homeWorld(x,z);
    addCircCollider(tw[0],tw[1],0.30*s+0.06,3.4,"drzewo",1.95*s,1.6*s,5.6*s);
    var tg=new THREE.Group();tg.position.set(x,0,z);g.add(tg);
    var trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.16*s,0.28*s,2.6*s,8),new THREE.MeshStandardMaterial({color:0x5a4230,roughness:1}));
    trunk.position.y=1.3*s;trunk.castShadow=true;tg.add(trunk);
    for(var i=0;i<3;i++){
      var crown=new THREE.Mesh(new THREE.IcosahedronGeometry((1.7-i*0.32)*s,2),
        new THREE.MeshStandardMaterial({color:new THREE.Color().setHSL(0.29,0.45,0.27+i*0.045),roughness:0.95}));
      crown.position.set(rand(-0.4,0.4)*s,(3.1+i*0.95)*s,rand(-0.4,0.4)*s);
      crown.castShadow=true;tg.add(crown);
    }
  }
  tree(-9.5,-8,1.25);tree(12.5,-9,1.05);tree(-10.5,6,1.4);tree(13,8.5,1.2);tree(-6,10.5,0.95);
  for(var bi=0;bi<14;bi++){
    var bush=new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.42,0.75),1),
      new THREE.MeshStandardMaterial({color:new THREE.Color().setHSL(0.3,0.45,rand(0.24,0.36)),roughness:0.95}));
    /* krzewy przy froncie omijają podjazd i bramę (x 0..9) */
    bush.position.set(bi%2?(Math.random()<0.6?rand(-12,-0.5):rand(9.5,14)):rand(-12,14),
      0.42,bi%2?rand(-12.6,-11.8):rand(9,11.4));
    bush.castShadow=true;g.add(bush);
    var bw=homeWorld(bush.position.x,bush.position.z);
    addCircCollider(bw[0],bw[1],0.42,1.0,"krzew");
  }
  /* żywopłot z tuj po lewej i kuliste drzewka przy betonowym płocie (zdjęcie) */
  function conifer(x,z,sc){
    var cw=homeWorld(x,z);
    addCircCollider(cw[0],cw[1],0.34*sc,3.2,"drzewo",0.95*sc,0.4,3.4*sc);
    var cg=new THREE.Group();cg.position.set(x,0,z);g.add(cg);
    var cTrunk=new THREE.Mesh(new THREE.CylinderGeometry(0.07*sc,0.11*sc,0.7*sc,7),
      new THREE.MeshStandardMaterial({color:0x4c3826,roughness:1}));
    cTrunk.position.y=0.35*sc;cg.add(cTrunk);
    for(var i=0;i<3;i++){
      var cone=new THREE.Mesh(new THREE.ConeGeometry((0.85-i*0.2)*sc,1.7*sc,10),
        new THREE.MeshStandardMaterial({color:new THREE.Color().setHSL(0.33,0.42,0.2+i*0.035),roughness:0.95}));
      cone.position.y=(1.05+i*0.78)*sc;cone.castShadow=true;cg.add(cone);
    }
  }
  for(var ci=0;ci<7;ci++)conifer(-12.1,-11.5+ci*2.15,rand(1.05,1.35));
  conifer(-11.2,-12.6,1.7);conifer(13.9,10.8,1.5);conifer(-12.3,10.9,1.6);
  [-10.5,-5.5,-0.5,4.5].forEach(function(z){
    var stem=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.06,1.05,7),
      new THREE.MeshStandardMaterial({color:0x4c3826,roughness:1}));
    stem.position.set(13.9,0.52,z);g.add(stem);
    var ball=new THREE.Mesh(new THREE.IcosahedronGeometry(0.52,2),
      new THREE.MeshStandardMaterial({color:0x3f6b34,roughness:0.95}));
    ball.position.set(13.9,1.42,z);ball.castShadow=true;g.add(ball);
    var sw=homeWorld(13.9,z);
    addCircCollider(sw[0],sw[1],0.20,2.0,"drzewo",0.62,0.8,2.1);
  });
  /* Rysio na podwórku */
  var cat=new THREE.Group();cat.position.set(2.6,0,frontZ-2.6);cat.rotation.y=2.6;g.add(cat);
  var ginger=new THREE.MeshStandardMaterial({color:0xd97c2e,roughness:0.9});
  var white=new THREE.MeshStandardMaterial({color:0xf6f1e8,roughness:0.9});
  var cBody=new THREE.Mesh(new THREE.SphereGeometry(0.21,16,12),ginger);
  cBody.scale.set(1,1.18,0.92);cBody.position.y=0.25;cBody.castShadow=true;cat.add(cBody);
  var chest=new THREE.Mesh(new THREE.SphereGeometry(0.15,14,10),white);
  chest.scale.set(0.85,1.15,0.6);chest.position.set(0,0.24,0.13);cat.add(chest);
  var cHead=new THREE.Mesh(new THREE.SphereGeometry(0.155,16,12),ginger);
  cHead.position.y=0.56;cat.add(cHead);
  var muzzle=new THREE.Mesh(new THREE.SphereGeometry(0.085,12,10),white);
  muzzle.scale.set(1.05,0.75,0.8);muzzle.position.set(0,0.51,0.11);cat.add(muzzle);
  [-0.095,0.095].forEach(function(x){
    var ear=new THREE.Mesh(new THREE.ConeGeometry(0.062,0.15,10),ginger);
    ear.position.set(x,0.72,0);ear.rotation.z=x<0?0.18:-0.18;cat.add(ear);
    var eye=new THREE.Mesh(new THREE.SphereGeometry(0.026,10,8),MATS.black);
    eye.position.set(x*0.62,0.585,0.135);cat.add(eye);
    var paw=new THREE.Mesh(new THREE.SphereGeometry(0.062,10,8),white);
    paw.scale.set(1,0.55,1.35);paw.position.set(x,0.09,0.17);cat.add(paw);
  });
  var tail=new THREE.Mesh(new THREE.TorusGeometry(0.24,0.09,8,18,Math.PI*1.25),ginger);
  tail.rotation.x=Math.PI/2;tail.rotation.z=0.6;tail.position.set(0.1,0.07,-0.08);cat.add(tail);
  var catLabel=textSprite("Rysio",{h:0.5,bg:"rgba(10,14,22,0.65)",border:"rgba(255,210,63,0.7)"});
  catLabel.position.set(0,1.12,0);cat.add(catLabel);
  /* labrador na podwórku i w ogrodzie */
  buildLabrador(g);
  /* bez oznaczenia na mapie: dom, Rysio i Gibon to easter egg */
  /* bryła domu i garażu jako obrócone prostokąty (zgodnie z obrotem grupy -0.29) */
  addObbCollider(HOME.x,HOME.z,-0.29,W/2+0.1,D/2+0.1,9,"budynek");
  var gw=homeWorld(W/2+4.6,1.2);
  addObbCollider(gw[0],gw[1],-0.29,3.3,2.9,3.6,"budynek");
}


/* ---------- labrador przy domu: chodzi po ogrodzie, podbiega do bramy ---------- */
var labrador=null;
function buildLabrador(parent){
  var dog=new THREE.Group();dog.position.set(-7.5,0,-9);parent.add(dog);
  var bodyG=new THREE.Group();dog.add(bodyG);
  var fur=new THREE.MeshStandardMaterial({color:0xd9a75e,roughness:0.92});
  var furLight=new THREE.MeshStandardMaterial({color:0xecc98d,roughness:0.92});
  var furDark=new THREE.MeshStandardMaterial({color:0xbd8a45,roughness:0.92});
  function ball(r,mat,x,y,z,sx,sy,sz){
    var m=new THREE.Mesh(new THREE.SphereGeometry(r,18,14),mat);
    m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=true;bodyG.add(m);return m;
  }
  ball(0.34,fur,0,0.60,-0.02,0.80,0.84,1.42);          /* tułów */
  ball(0.30,fur,0,0.62,0.34,0.84,0.90,0.95);           /* klatka piersiowa */
  ball(0.29,fur,0,0.63,-0.36,0.86,0.88,0.95);          /* zad */
  ball(0.30,furLight,0,0.47,0.02,0.70,0.62,1.30);      /* jasny brzuch */
  var neck=new THREE.Mesh(new THREE.CylinderGeometry(0.155,0.21,0.42,12),fur);
  neck.position.set(0,0.78,0.50);neck.rotation.x=0.72;neck.castShadow=true;bodyG.add(neck);
  /* obroża z zawieszką */
  var collar=new THREE.Mesh(new THREE.TorusGeometry(0.185,0.032,10,22),
    new THREE.MeshStandardMaterial({color:0xb3232a,roughness:0.6}));
  collar.position.set(0,0.80,0.52);collar.rotation.x=Math.PI/2-0.72;bodyG.add(collar);
  var tag=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.09,0.014,14),
    new THREE.MeshStandardMaterial({color:0xd9b13b,roughness:0.3,metalness:0.85}));
  tag.position.set(0,0.63,0.66);tag.rotation.x=1.2;bodyG.add(tag);
  /* głowa */
  var head=new THREE.Group();head.position.set(0,0.92,0.66);bodyG.add(head);
  function hball(r,mat,x,y,z,sx,sy,sz){
    var m=new THREE.Mesh(new THREE.SphereGeometry(r,18,14),mat);
    m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=true;head.add(m);return m;
  }
  hball(0.205,fur,0,0,0,0.92,0.95,1.0);                 /* czaszka */
  hball(0.15,furLight,0,-0.055,0.17,0.78,0.66,1.15);   /* kufa */
  hball(0.085,furLight,0,-0.115,0.16,0.72,0.45,1.0);   /* żuchwa */
  var nose=new THREE.Mesh(new THREE.SphereGeometry(0.052,12,10),
    new THREE.MeshStandardMaterial({color:0x241a16,roughness:0.35}));
  nose.scale.set(1.15,0.85,0.8);nose.position.set(0,-0.025,0.335);head.add(nose);
  var tongue=rbox(0.085,0.022,0.17,0.01,new THREE.MeshStandardMaterial({color:0xd97b8c,roughness:0.55}));
  tongue.position.set(0,-0.135,0.27);tongue.rotation.x=0.28;head.add(tongue);
  var ears=[];
  [-1,1].forEach(function(sd){
    var eye=new THREE.Mesh(new THREE.SphereGeometry(0.031,12,10),
      new THREE.MeshStandardMaterial({color:0x2a1a10,roughness:0.2}));
    eye.position.set(sd*0.093,0.09,0.165);head.add(eye);
    var brow=new THREE.Mesh(new THREE.SphereGeometry(0.038,10,8),furLight);
    brow.scale.set(1.25,0.5,0.7);brow.position.set(sd*0.098,0.115,0.15);head.add(brow);
    var earPivot=new THREE.Group();earPivot.position.set(sd*0.155,0.13,-0.02);head.add(earPivot);
    var ear=new THREE.Mesh(new THREE.SphereGeometry(0.135,14,12),furDark);
    ear.scale.set(0.42,1.12,0.72);ear.position.set(sd*0.035,-0.14,0);ear.castShadow=true;earPivot.add(ear);
    earPivot.rotation.z=sd*0.22;ears.push(earPivot);
  });
  /* nogi z łapami */
  var legs=[];
  [[-0.165,0.36],[0.165,0.36],[-0.175,-0.38],[0.175,-0.38]].forEach(function(pos,idx){
    var pivot=new THREE.Group();pivot.position.set(pos[0],0.54,pos[1]);bodyG.add(pivot);
    if(idx>=2){
      var thigh=new THREE.Mesh(new THREE.SphereGeometry(0.17,14,12),fur);
      thigh.scale.set(0.62,1.25,1.05);thigh.position.set(0,-0.10,-0.03);thigh.castShadow=true;pivot.add(thigh);
    }
    var leg=new THREE.Mesh(new THREE.CylinderGeometry(0.062,0.05,0.5,10),fur);
    leg.position.y=-0.25;leg.castShadow=true;pivot.add(leg);
    var paw=new THREE.Mesh(new THREE.SphereGeometry(0.072,12,10),furLight);
    paw.scale.set(0.95,0.55,1.45);paw.position.set(0,-0.505,0.045);paw.castShadow=true;pivot.add(paw);
    legs.push(pivot);
  });
  /* gruby ogon labradora */
  var tailPivot=new THREE.Group();tailPivot.position.set(0,0.70,-0.55);bodyG.add(tailPivot);
  var tail=new THREE.Mesh(new THREE.CylinderGeometry(0.032,0.062,0.52,10),fur);
  tail.position.set(0,0.10,-0.22);tail.rotation.x=-Math.PI/2+0.42;tail.castShadow=true;tailPivot.add(tail);
  var tailTip=new THREE.Mesh(new THREE.SphereGeometry(0.045,10,8),furLight);
  tailTip.position.set(0,0.205,-0.45);tailPivot.add(tailTip);
  var dogLabel=textSprite("Gibon",{h:0.30,bg:"rgba(10,14,22,0.6)",border:"rgba(217,167,94,0.75)"});
  dogLabel.position.set(0,1.42,0);dog.add(dogLabel);
  labrador={g:dog,body:bodyG,head:head,ears:ears,legs:legs,tail:tailPivot,tongue:tongue,
    x:-7.5,z:-9,ang:0.8,tx:-3,tz:-11,mode:"wander",timer:0,phase:0,speed:0,
    wasFar:true,gateCooldown:0,toastCooldown:0,sitAmt:0,barkTimer:0,time:rand(0,10)};
}
function dogBark(vol){
  if(!audioCtx||!soundOn||gameState!=="playing")return;
  var t0=audioCtx.currentTime;
  for(var i=0;i<2;i++){
    var o=audioCtx.createOscillator();o.type="sawtooth";
    var f=audioCtx.createBiquadFilter();f.type="bandpass";f.Q.value=1.6;
    var gn=audioCtx.createGain();
    var st=t0+i*0.24;
    o.frequency.setValueAtTime(430,st);
    o.frequency.exponentialRampToValueAtTime(175,st+0.13);
    f.frequency.setValueAtTime(950,st);
    f.frequency.exponentialRampToValueAtTime(520,st+0.13);
    gn.gain.setValueAtTime(0.0001,st);
    gn.gain.exponentialRampToValueAtTime(Math.max(0.001,vol),st+0.018);
    gn.gain.exponentialRampToValueAtTime(0.0001,st+0.15);
    o.connect(f);f.connect(gn);gn.connect(masterGain);
    o.start(st);o.stop(st+0.17);
  }
}
var DOG_SPOTS=[[-8.5,-9.5],[-3,-11.2],[1.5,-8.5],[8.5,-9],[13.9,-6.5],[13.9,6.5],
  [7,9.5],[0,10],[-7,9],[-11,3],[-10.5,-4],[-6,-7.5]];
function dogPickSpot(L){
  var spot=pick(DOG_SPOTS);
  L.tx=spot[0]+rand(-0.9,0.9);L.tz=spot[1]+rand(-0.9,0.9);
  L.mode="wander";
}
function updateLabrador(dt){
  var L=labrador;if(!L)return;
  L.time+=dt;
  L.gateCooldown=Math.max(0,L.gateCooldown-dt);
  L.toastCooldown=Math.max(0,L.toastCooldown-dt);
  /* pozycja gracza w układzie podwórka */
  var dx=player.x-HOME.x,dz=player.z-HOME.z;
  var plx=0.958*dx+0.286*dz,plz=-0.286*dx+0.958*dz;
  var distHome=Math.hypot(dx,dz);
  if(distHome>78)L.wasFar=true;
  /* czasem podbiega do bramy, gdy gracz podjeżdża */
  if(L.wasFar&&distHome<47&&L.gateCooldown<=0&&L.mode!=="gate"&&L.mode!=="gateWait"){
    L.wasFar=false;
    if(Math.random()<0.82){
      L.mode="gate";L.tx=2.3;L.tz=-11.7; /* z boku podjazdu, nie pod kołami */
      if(gameState==="playing"&&L.toastCooldown<=0){
        toast("🐶 Gibon przybiega do bramy!");
        L.toastCooldown=90;
      }
    }
  }
  var targetSpeed=0,headPitch=0,wagSpeed=5,wagAmp=0.32,sitTarget=0;
  if(L.mode==="gateWait"){
    L.timer-=dt;
    var faceAng=Math.atan2(plx-L.x,plz-L.z);
    L.ang+=wrapAngle(faceAng-L.ang)*Math.min(1,5*dt);
    wagSpeed=15;wagAmp=0.62;headPitch=-0.16;
    L.barkTimer-=dt;
    if(L.barkTimer<=0){L.barkTimer=rand(2.4,4.6);dogBark(clamp(0.16-distHome*0.0016,0.02,0.14));}
    if(distHome<34)L.timer=Math.max(L.timer,2.5); /* gracz przy bramie: czeka dalej */
    if(L.timer<=0||distHome>68){L.gateCooldown=28;dogPickSpot(L);}
  }else if(L.mode==="pause"){
    L.timer-=dt;
    if(L.pauseKind==="sniff"){headPitch=0.62;wagSpeed=8;}
    else if(L.pauseKind==="sit"){sitTarget=1;headPitch=-0.1;wagSpeed=6.5;wagAmp=0.42;}
    else{headPitch=0.05;}
    if(L.timer<=0)dogPickSpot(L);
  }else{
    var tdx=L.tx-L.x,tdz=L.tz-L.z,td=Math.hypot(tdx,tdz);
    if(td<0.4){
      if(L.mode==="gate"){
        L.mode="gateWait";L.timer=rand(6,9);L.barkTimer=0.25;
        dogBark(clamp(0.17-distHome*0.0016,0.02,0.15));
      }else{
        L.mode="pause";L.timer=rand(2,5.2);
        L.pauseKind=pick(["sniff","sniff","sit","look"]);
      }
    }else{
      var dirx=tdx/td,dirz=tdz/td;
      /* omijaj dom i garaż */
      var aheadX=L.x+dirx*1.35,aheadZ=L.z+dirz*1.35;
      var rects=[[-6.5,6.5,-5.7,5.7],[6.25,13.45,-2.15,4.45]];
      for(var ri=0;ri<rects.length;ri++){
        var r=rects[ri];
        if(aheadX>r[0]&&aheadX<r[1]&&aheadZ>r[2]&&aheadZ<r[3]){
          var qx=clamp(L.x,r[0],r[1]),qz=clamp(L.z,r[2],r[3]);
          var nx=L.x-qx,nz=L.z-qz,nl=Math.hypot(nx,nz);
          if(nl<0.01){nx=L.x-(r[0]+r[1])/2;nz=L.z-(r[2]+r[3])/2;nl=Math.hypot(nx,nz)||1;}
          nx/=nl;nz/=nl;
          var tx2=-nz,tz2=nx;
          if(tx2*dirx+tz2*dirz<0){tx2=-tx2;tz2=-tz2;}
          dirx=tx2+nx*0.6;dirz=tz2+nz*0.6;
          var dl=Math.hypot(dirx,dirz)||1;dirx/=dl;dirz/=dl;
          break;
        }
      }
      var wantAng=Math.atan2(dirx,dirz);
      L.ang+=wrapAngle(wantAng-L.ang)*Math.min(1,(L.mode==="gate"?5.2:3.4)*dt);
      targetSpeed=L.mode==="gate"?4.5:1.45;
      if(td<1.6)targetSpeed*=Math.max(0.35,td/1.6);
      wagSpeed=L.mode==="gate"?13:7;wagAmp=L.mode==="gate"?0.55:0.38;
      headPitch=L.mode==="gate"?-0.12:0.08;
    }
  }
  L.speed+=(targetSpeed-L.speed)*Math.min(1,4.5*dt);
  if(L.speed>0.03){
    L.x+=Math.sin(L.ang)*L.speed*dt;
    L.z+=Math.cos(L.ang)*L.speed*dt;
    L.x=clamp(L.x,-12.2,14.2);L.z=clamp(L.z,-12.7,11.2);
    /* nigdy przez dom ani garaż */
    var solids=[[-5.55,5.55,-4.4,4.4],[6.35,13.35,-1.9,4.3]];
    for(var si=0;si<solids.length;si++){
      var sr=solids[si];
      if(L.x>sr[0]&&L.x<sr[1]&&L.z>sr[2]&&L.z<sr[3]){
        var pushL=L.x-sr[0],pushR=sr[1]-L.x,pushB=L.z-sr[2],pushF=sr[3]-L.z;
        var m=Math.min(pushL,pushR,pushB,pushF);
        if(m===pushL)L.x=sr[0];else if(m===pushR)L.x=sr[1];
        else if(m===pushB)L.z=sr[2];else L.z=sr[3];
      }
    }
  }
  L.phase+=L.speed*dt*3.6;
  var runF=clamp(L.speed/2.6,0,1);
  var swing=Math.sin(L.phase)*0.68*runF;
  L.legs[0].rotation.x=swing;L.legs[3].rotation.x=swing;
  L.legs[1].rotation.x=-swing;L.legs[2].rotation.x=-swing;
  L.sitAmt+=(sitTarget-L.sitAmt)*Math.min(1,5*dt);
  if(L.sitAmt>0.02){
    L.legs[2].rotation.x=1.15*L.sitAmt;L.legs[3].rotation.x=1.15*L.sitAmt;
    L.legs[0].rotation.x=-0.45*L.sitAmt;L.legs[1].rotation.x=-0.45*L.sitAmt;
  }
  var hop=L.mode==="gateWait"?Math.abs(Math.sin(L.time*6.4))*0.055:0;
  L.body.position.y=Math.abs(Math.sin(L.phase))*0.04*runF+hop-L.sitAmt*0.13;
  L.body.rotation.x=Math.sin(L.phase*2)*0.03*runF-L.sitAmt*0.48;
  L.body.rotation.z=Math.sin(L.phase)*0.035*runF;
  L.head.rotation.x+=(headPitch+Math.sin(L.phase*2)*0.05*runF-L.head.rotation.x)*Math.min(1,6*dt);
  L.head.rotation.y=Math.sin(L.time*0.7)*0.14*(1-runF);
  L.ears[0].rotation.x=Math.sin(L.phase-0.7)*0.34*runF;
  L.ears[1].rotation.x=Math.sin(L.phase+Math.PI-0.7)*0.34*runF;
  L.tail.rotation.y=Math.sin(L.time*wagSpeed)*wagAmp;
  L.tail.rotation.x=Math.sin(L.time*wagSpeed*0.5)*0.08;
  L.tongue.visible=L.mode==="gate"||L.mode==="gateWait"||L.speed>2.2;
  L.g.position.set(L.x,0,L.z);
  L.g.rotation.y=L.ang;
}

/* ---------- inna bejca: losowe E46 driftujące / uciekające policji ---------- */
var rogue=null,rogueTimer=75;
function spawnRogue(){
  var edge=null,pt=null,rogueDir=1,rogueDist=0;
  for(var tries=0;tries<30;tries++){
    edge=pick(graphEdges);
    if(!edge||edgeLength(edge)<30||edge.t==="residential")continue;
    rogueDir=legalDir(edge);rogueDist=rand(0,edgeLength(edge)*0.7);
    pt=edgePoint(edge,rogueDist,rogueDir);
    var d=Math.hypot(pt.x-player.x,pt.z-player.z);
    if(d>130&&d<380)break;
    pt=null;
  }
  if(!pt)return;
  var fleeing=Math.random()<0.45;
  var mesh=buildE46(pick([0xa5121d,0xd9a40a,0x101114,0x3f8f96]),"drift");
  scene.add(mesh);
  rogue={mesh:mesh,edge:edge,dir:rogueDir,dist:rogueDist,x:pt.x,z:pt.z,ang:pt.ang,
    speed:14,life:rand(55,85),fleeing:fleeing,driftVis:0,wheelSpin:0};
  placeOnGround(mesh,pt.x,pt.z,pt.ang,0,pt.y);
  toast(fleeing?"🚓💨 Inna bejca spierdala przed policją! Dołącz do pościgu!":"🔥 Inna bejca upierdala bokiem w okolicy! Driftujcie razem!");
  if(fleeing){spawnPolice(true);spawnPolice(true);}
}
function updateRogue(dt){
  if(gameState!=="playing")return;
  if(!rogue){
    rogueTimer-=dt;
    if(rogueTimer<=0){rogueTimer=rand(95,190);spawnRogue();}
    return;
  }
  var r=rogue;
  r.life-=dt;
  var dPlayer=Math.hypot(r.x-player.x,r.z-player.z);
  if(r.life<=0||dPlayer>720){
    scene.remove(r.mesh);rogue=null;return;
  }
  var top=r.fleeing?27:21;
  r.speed+=(clamp(top-r.speed,-8*dt,7*dt));
  r.dist+=r.speed*dt;
  var pt=edgePoint(r.edge,r.dist,r.dir);
  if(pt.done){
    var nodeKey=r.dir>0?r.edge.b:r.edge.a;
    var nxt2=pickNextEdge(r.edge,nodeKey,r.ang,true);
    if(!nxt2){scene.remove(r.mesh);rogue=null;return;}
    r.edge=nxt2;r.dir=legalDir(nxt2,nodeKey);r.dist=0;
    pt=edgePoint(r.edge,0,r.dir);
  }
  var da=wrapAngle(pt.ang-r.ang);
  r.ang+=da*Math.min(1,3.2*dt);
  /* drift: nos obrócony względem toru jazdy na zakrętach */
  var cornering=clamp(Math.abs(da)*2.4,0,1);
  r.driftVis+=(cornering*0.62*Math.sign(da||1)-r.driftVis)*Math.min(1,4*dt);
  r.x=pt.x;r.z=pt.z;
  placeOnGround(r.mesh,r.x,r.z,r.ang);
  r.mesh.rotation.y=r.ang+r.driftVis;
  r.wheelSpin+=r.speed/0.335*dt;
  var u=r.mesh.userData;
  ["fl","fr","rl","rr"].forEach(function(k){
    var w=u.wheels[k];
    if(w.front)w.pivot.rotation.y=-r.driftVis*0.75;
    w.spin.rotation.x=r.wheelSpin;
  });
  u.glowMat.opacity=envState.night>0.25?0.7:0.08;
  u.tailGlowMat.opacity=cornering>0.5?0.8:0.25;
  /* dym + ślady przy drifcie */
  if(Math.abs(r.driftVis)>0.22&&r.speed>10&&dPlayer<170){
    if(Math.random()<dt*36){
      var p=smokePool[smokeIdx++%smokePool.length];
      p.s.position.set(r.x-Math.sin(r.ang)*1.4+rand(-0.8,0.8),0.32,r.z-Math.cos(r.ang)*1.4+rand(-0.8,0.8));
      p.vx=rand(-0.6,0.6);p.vz=rand(-0.6,0.6);p.vy=rand(0.8,1.7);
      p.life=0;p.max=rand(0.7,1.4);p.s.visible=true;p.s.material.color.setHex(0xececec);
    }
    if(Math.random()<dt*22){
      var fx=Math.sin(r.ang),fz=Math.cos(r.ang);
      var lx=r.x-fx*1.42-fz*0.8,lz=r.z-fz*1.42+fx*0.8;
      addMarkQuad([lx-0.13,lz],[lx+0.13,lz],[lx+0.13-fx*1.4,lz-fz*1.4],[lx-0.13-fx*1.4,lz-fz*1.4]);
    }
    if(dPlayer<42&&player.drifting&&Math.random()<dt*0.5){
      addChain(160,"TANDEM DRIFT 🔥");
    }
  }
  /* kolizja z graczem: kapsuła kontra kapsuła */
  if(dPlayer<6){
    if(collidePlayerWithVehicle(r.x,r.z,r.ang+r.driftVis,1.35,0.95)>2.5&&(player.carHitCd||0)<=0){
      player.carHitCd=0.9;driftMsg("Ej, bejca! Uważaj na lakier");thud(0.5);
    }
  }
}

/* ---------- skill chain (Forza style) + driver level ---------- */
var chain={points:0,mult:1,timer:0,skills:0};
var driver={level:1,xp:0,bestChain:0,totalBanked:0};
function addChain(base,label){
  if(gameState!=="playing")return;
  chain.points+=base*chain.mult;
  chain.skills++;
  chain.mult=Math.min(5,1+chain.skills*0.12);
  chain.timer=4.2;
  if(label)driftMsg(label+" +"+Math.round(base*chain.mult)+"  (seria ×"+chain.mult.toFixed(1)+")");
}
function chainCrash(){
  if(chain.points>150){
    driftMsg("💥 Seria przepadła! −"+Math.round(chain.points)+" pkt");
  }
  chain.points=0;chain.mult=1;chain.skills=0;chain.timer=0;combo=1;
}
function bankChain(){
  if(chain.points<=0)return;
  var banked=Math.round(chain.points);
  score+=banked;driver.xp+=banked;driver.totalBanked+=banked;
  driver.bestChain=Math.max(driver.bestChain,banked);
  driftMsg("🏦 Zbankowano +"+banked.toLocaleString("pl-PL")+" pkt");
  var need=driver.level*4000;
  while(driver.xp>=need){
    driver.xp-=need;driver.level++;need=driver.level*4000;
    toast("⭐ Poziom kierowcy "+driver.level+"! Najlepsza seria: "+driver.bestChain.toLocaleString("pl-PL")+" pkt");
    honk(0.4,0.25);
  }
  chain.points=0;chain.mult=1;chain.skills=0;chain.timer=0;
}
var cleanTimer=0,wrongWayTimer=0;
function updateSkillChain(dt){
  if(chain.timer>0){
    chain.timer-=dt;
    if(chain.timer<=0)bankChain();
  }
  /* clean fast driving */
  if(player.speedKmh>72&&!player.drifting){
    cleanTimer+=dt;
    if(cleanTimer>4){cleanTimer=0;addChain(120,"Czysta jazda");}
  }else cleanTimer=0;
  var cEl=$("chain");
  if(cEl){
    cEl.textContent=chain.points>0?Math.round(chain.points).toLocaleString("pl-PL")+" × "+chain.mult.toFixed(1):"";
    $("chainfill").style.width=clamp(chain.timer/4.2*100,0,100)+"%";
  }
}
/* ---------- ramps + jumps ---------- */
var ramps=[];
player.y=0;player.vy=0;player.airTime=0;
function buildRamps(){
  var spots=[[60,26,Math.PI/2],[-120,150,0.6],[-1500,-190,Math.PI/2],[-2350,120,1.2],[320,-180,-0.8]];
  var rampMat=new THREE.MeshStandardMaterial({color:0x8a5a2a,roughness:0.8});
  var stripeMat=new THREE.MeshStandardMaterial({color:0xffd23f,roughness:0.6});
  spots.forEach(function(sp){
    var g=new THREE.Group();placeOnGround(g,sp[0],sp[1],sp[2]);scene.add(g);
    var shape=new THREE.Shape();
    shape.moveTo(-3.4,0);shape.lineTo(3.4,0);shape.lineTo(3.4,1.7);shape.closePath();
    var wedge=new THREE.Mesh(new THREE.ExtrudeGeometry(shape,{depth:4.4,bevelEnabled:false}),rampMat);
    wedge.rotation.y=Math.PI/2;wedge.position.set(2.2,0,0);
    wedge.castShadow=true;wedge.receiveShadow=true;g.add(wedge);
    for(var i=0;i<4;i++){
      var stripe=rbox(4.4,0.06,0.5,0.02,stripeMat);
      stripe.position.set(0,0.28+i*0.42,-2.5+i*1.65);
      stripe.rotation.x=-0.46;g.add(stripe);
    }
    ramps.push({x:sp[0],z:sp[1],ang:sp[2]});
  });
}
function updateJumps(dt){
  var speed=Math.hypot(player.vx,player.vz);
  if(player.y<=0&&speed>11){
    for(var i=0;i<ramps.length;i++){
      var r=ramps[i];
      var dx=player.x-r.x,dz=player.z-r.z;
      var fwd=dx*Math.sin(r.ang)+dz*Math.cos(r.ang);
      var side=Math.abs(dx*Math.cos(r.ang)-dz*Math.sin(r.ang));
      var headingDot=Math.sin(player.heading)*Math.sin(r.ang)+Math.cos(player.heading)*Math.cos(r.ang);
      if(Math.abs(fwd)<2.6&&side<2.3&&headingDot>0.75){
        player.vy=clamp(speed*0.30,4.5,11);
        player.y=0.05;player.airTime=0;
        driftMsg("🚀 SKOK!");
        break;
      }
    }
  }
  if(player.y>0||player.vy>0){
    player.vy-=21*dt;
    player.y+=player.vy*dt;
    player.airTime+=dt;
    if(player.y<=0){
      player.y=0;
      var pts=Math.round(150+player.airTime*420);
      addChain(pts,"Lądowanie ("+player.airTime.toFixed(1)+" s w powietrzu)");
      shake=Math.max(shake,0.22);thud(0.45);
      player.vy=0;player.airTime=0;
    }
  }
  if(carMesh)carMesh.position.y=(player.baseY||0)+player.y;
}

/* ---------- waypoint + routing po drogach ---------- */
var waypoint=null,routePts=[],routeTimer=0,mapCursor={x:0,z:0};
function nearestNode(x,z){
  var best=null,bd=1e18;
  for(var k in graphNodes){
    var n=graphNodes[k],d=(n.x-x)*(n.x-x)+(n.z-z)*(n.z-z);
    if(d<bd){bd=d;best=k;}
  }
  return best;
}
function computeRoute(){
  routePts=[];
  if(!waypoint)return;
  var start=nearestNode(player.x,player.z),goal=nearestNode(waypoint.x,waypoint.z);
  if(!start||!goal)return;
  /* Dijkstra */
  var dist={},prev={},visited={},pq=[[0,start]];
  dist[start]=0;
  while(pq.length){
    pq.sort(function(a,b){return a[0]-b[0];});
    var cur=pq.shift(),d=cur[0],key=cur[1];
    if(visited[key])continue;visited[key]=1;
    if(key===goal)break;
    var node=graphNodes[key];if(!node)continue;
    node.edges.forEach(function(e){
      var nk=e.a===key?e.b:e.a;
      var nd=d+edgeLength(e);
      if(dist[nk]===undefined||nd<dist[nk]){
        dist[nk]=nd;prev[nk]={from:key,edge:e};
        pq.push([nd,nk]);
      }
    });
  }
  if(dist[goal]===undefined){routePts=[[player.x,player.z],[waypoint.x,waypoint.z]];return;}
  var path=[],k2=goal;
  while(k2!==start&&prev[k2]){path.unshift(prev[k2]);k2=prev[k2].from;}
  routePts=[[player.x,player.z]];
  path.forEach(function(step){
    var e=step.edge,pts=e.a===step.from?e.pts:e.pts.slice().reverse();
    pts.forEach(function(p){routePts.push(p);});
  });
  routePts.push([waypoint.x,waypoint.z]);
}
function setWaypoint(x,z){
  waypoint={x:x,z:z};computeRoute();
  toast("📍 Cel ustawiony — "+Math.round(Math.hypot(x-player.x,z-player.z))+" m. Jedź za zieloną trasą!");
}
function updateWaypoint(dt){
  var nav=$("navArrow");
  if(!waypoint){if(nav)nav.style.display="none";return;}
  var d=Math.hypot(waypoint.x-player.x,waypoint.z-player.z);
  if(d<18){
    waypoint=null;routePts=[];
    addChain(250,"Dotarłeś do celu 📍");
    toast("📍 Jesteś na miejscu!");
    if(nav)nav.style.display="none";
    return;
  }
  routeTimer-=dt;
  if(routeTimer<=0){
    routeTimer=2.2;
    /* przelicz, gdy gracz zjechał z trasy */
    var minD=1e9;
    routePts.forEach(function(p){minD=Math.min(minD,Math.hypot(p[0]-player.x,p[1]-player.z));});
    if(minD>65)computeRoute();
  }
  /* next route point ahead */
  var target=waypoint;
  for(var i=0;i<routePts.length;i++){
    if(Math.hypot(routePts[i][0]-player.x,routePts[i][1]-player.z)>24){target={x:routePts[i][0],z:routePts[i][1]};break;}
  }
  var angTo=Math.atan2(target.x-player.x,target.z-player.z);
  var rel=wrapAngle(angTo-player.heading);
  if(nav){
    nav.style.display="flex";
    $("navArrowIcon").style.transform="rotate("+(-rel*180/Math.PI-90)+"deg)";
    $("navDist").textContent=d>1000?(d/1000).toFixed(1)+" km":Math.round(d)+" m";
  }
}
function drawRouteOnCanvas(g,X,Y){
  if(!routePts.length)return;
  g.strokeStyle="#37d67a";g.lineWidth=5;g.lineJoin="round";g.lineCap="round";
  g.beginPath();
  routePts.forEach(function(p,i){if(i===0)g.moveTo(X(p[0]),Y(p[1]));else g.lineTo(X(p[0]),Y(p[1]));});
  g.stroke();
  if(waypoint){
    g.fillStyle="#37d67a";g.strokeStyle="#fff";g.lineWidth=3;
    g.beginPath();g.arc(X(waypoint.x),Y(waypoint.z),11,0,7);g.fill();g.stroke();
    g.fillStyle="#06280f";g.font="900 15px Arial";g.textAlign="center";
    g.fillText("📍",X(waypoint.x),Y(waypoint.z)+5);
  }
}

/* ---------- spoty wieczorne: Mrówka + Jawornik ---------- */
var SPOTS=[
  {name:"Spot · parking PSB Mrówka",x:714,z:-452},
  {name:"Spot · parking Jawornik",x:-638,z:610}
];
var spotState={active:false,groups:[],donut:null,donutTimer:20,policeVisit:null,visitTimer:55,musicGain:null,musicOsc:null};
function spotIsEvening(){return clock.hour>=18.6||clock.hour<4.6;}
function buildSpot(spot){
  var group=new THREE.Group();group.position.set(spot.x,groundY(spot.x,spot.z),spot.z);scene.add(group);
  var pad=new THREE.Mesh(new THREE.PlaneGeometry(52,34),new THREE.MeshStandardMaterial({color:0x3a3f45,roughness:0.95}));
  pad.rotation.x=-Math.PI/2;pad.position.y=0.065;pad.receiveShadow=true;group.add(pad);
  for(var li=0;li<7;li++){
    var line=new THREE.Mesh(new THREE.PlaneGeometry(0.16,5.4),new THREE.MeshBasicMaterial({color:0xd8dde2}));
    line.rotation.x=-Math.PI/2;line.position.set(-18+li*6,0.085,-11);group.add(line);
  }
  var sign=textSprite("🔥 "+spot.name,{h:3,bg:"rgba(20,12,8,0.85)",border:"rgba(255,140,40,0.9)"});
  sign.position.set(0,9,0);group.add(sign);
  var cars=[];
  for(var i=0;i<8;i++){
    var isBmw=i<5;
    var mesh=isBmw?buildE46(pick([0x1d4e89,0xa5121d,0xb9bec6,0x101114,0xd9a40a,0xe8eaec]),pick(["drift","mpakiet","seria"]))
      :buildTrafficCar(pick(["hatch","sedan","suv"]),pick(TRAFFIC_COLORS));
    var row=i<4?-11:11;
    mesh.position.set(-16+(i%4)*9.5+rand(-0.6,0.6),0,row+rand(-0.5,0.5));
    mesh.rotation.y=(row<0?0:Math.PI)+rand(-0.14,0.14);
    group.add(mesh);cars.push(mesh);
    /* światła postojowe */
    if(mesh.userData.glowMat)mesh.userData.glowMat.opacity=0.55;
    if(mesh.userData.tailGlowMat)mesh.userData.tailGlowMat.opacity=0.5;
    /* ludzie obok aut */
    for(var pi=0;pi<2;pi++){
      var ped=makePed();
      ped.position.set(mesh.position.x+rand(-2.4,2.4),0,mesh.position.z+(row<0?2.6:-2.6)+rand(-0.7,0.7));
      ped.rotation.y=rand(0,6.28);
      group.add(ped);
    }
  }
  return{group:group,cars:cars,spot:spot,scatter:0};
}
function clearSpots(){
  spotState.groups.forEach(function(sg){scene.remove(sg.group);});
  spotState.groups=[];spotState.active=false;spotState.donut=null;
}
function updateSpots(dt){
  var evening=spotIsEvening();
  if(evening&&!spotState.active){
    spotState.active=true;
    spotState.groups=SPOTS.map(buildSpot);
    toast("🔥 Wieczorne spoty: parking Mrówki i Jawornik (oznaczone na mapie)");
  }
  if(!evening&&spotState.active){clearSpots();return;}
  if(!spotState.active)return;
  spotState.groups.forEach(function(sg){
    /* zaparkowane auta na spocie są twarde */
    if(Math.hypot(sg.spot.x-player.x,sg.spot.z-player.z)<42){
      sg.cars.forEach(function(car){
        var wx=sg.spot.x+car.position.x,wz=sg.spot.z+car.position.z;
        if(Math.hypot(wx-player.x,wz-player.z)<7)
          collidePlayerWithVehicle(wx,wz,car.rotation.y,1.38,0.95);
      });
    }
    if(!sg.scatter)return;
    sg.cars.forEach(function(car){
      var sc=car.userData.scatter;if(!sc)return;
      car.position.x+=sc.vx*dt;car.position.z+=sc.vz*dt;
      car.rotation.y=Math.atan2(sc.vx,sc.vz);
    });
  });
  var playerNearSpot=null;
  SPOTS.forEach(function(sp){
    if(Math.hypot(sp.x-player.x,sp.z-player.z)<75)playerNearSpot=sp;
  });
  /* muzyka z aut (bass) gdy gracz blisko spotu */
  if(audioCtx&&soundOn){
    if(playerNearSpot&&!spotState.musicOsc){
      spotState.musicOsc=audioCtx.createOscillator();spotState.musicOsc.type="sine";
      spotState.musicGain=audioCtx.createGain();spotState.musicGain.gain.value=0;
      var f=audioCtx.createBiquadFilter();f.type="lowpass";f.frequency.value=220;
      spotState.musicOsc.connect(f);f.connect(spotState.musicGain);
      spotState.musicGain.connect(masterGain||audioCtx.destination);
      spotState.musicOsc.start();
    }
    if(spotState.musicOsc){
      var beat=Math.pow(Math.max(0,Math.sin(performance.now()*0.011)),3);
      spotState.musicOsc.frequency.value=52+beat*14;
      var dSpot=playerNearSpot?Math.hypot(playerNearSpot.x-player.x,playerNearSpot.z-player.z):999;
      spotState.musicGain.gain.value=playerNearSpot?clamp(1-dSpot/75,0,1)*0.05*(0.4+beat):0;
    }
  }
  /* ktoś kręci bączki */
  spotState.donutTimer-=dt;
  if(!spotState.donut&&spotState.donutTimer<=0){
    spotState.donutTimer=rand(35,80);
    var sp=pick(SPOTS);
    var mesh=buildE46(pick([0xa5121d,0x101114,0xd9a40a]),"drift");
    scene.add(mesh);
    spotState.donut={mesh:mesh,cx:sp.x+rand(-6,6),cz:sp.z,ang:rand(0,6.28),life:rand(9,15),spot:sp};
    if(playerNearSpot===sp)toast("🍩 Ktoś kręci bączki na spocie!");
  }
  var donutActive=false;
  if(spotState.donut){
    var dn=spotState.donut;donutActive=true;
    dn.life-=dt;dn.ang+=dt*1.55;
    var r=6.2;
    placeOnGround(dn.mesh,dn.cx+Math.sin(dn.ang)*r,dn.cz+Math.cos(dn.ang)*r,dn.mesh.rotation.y);
    dn.mesh.rotation.y=dn.ang+Math.PI/2+0.85; /* bokiem */
    dn.spin=(dn.spin||0)+9.6/0.335*dt;
    var du=dn.mesh.userData;
    if(du.wheels)["fl","fr","rl","rr"].forEach(function(k){
      if(du.wheels[k].front)du.wheels[k].pivot.rotation.y=-0.62;
      du.wheels[k].spin.rotation.x=dn.spin;
    });
    if(Math.hypot(dn.mesh.position.x-player.x,dn.mesh.position.z-player.z)<7)
      collidePlayerWithVehicle(dn.mesh.position.x,dn.mesh.position.z,dn.mesh.rotation.y,1.38,0.95);
    if(Math.hypot(dn.cx-player.x,dn.cz-player.z)<120&&Math.random()<dt*30){
      var p=smokePool[smokeIdx++%smokePool.length];
      p.s.position.set(dn.mesh.position.x,groundY(dn.mesh.position.x,dn.mesh.position.z)+0.35,dn.mesh.position.z);
      p.vx=rand(-0.6,0.6);p.vz=rand(-0.6,0.6);p.vy=rand(0.8,1.6);
      p.life=0;p.max=rand(0.7,1.3);p.s.visible=true;p.s.material.color.setHex(0xececec);
    }
    if(dn.life<=0){scene.remove(dn.mesh);spotState.donut=null;}
  }
  /* policja wpada na spot */
  spotState.visitTimer-=dt;
  if(!spotState.policeVisit&&spotState.visitTimer<=0){
    spotState.visitTimer=rand(70,140);
    var sp2=pick(SPOTS);
    var pc=spawnPolice(false);
    if(pc){
      pc.x=sp2.x+rand(-90,90);pc.z=sp2.z+rand(-90,90);
      spotState.policeVisit={car:pc,spot:sp2,phase:"arrive",timer:0};
    }
  }
  if(spotState.policeVisit){
    var v=spotState.policeVisit,pc2=v.car;
    var tx=v.spot.x+20,tz=v.spot.z+16;
    var dSpot2=Math.hypot(tx-pc2.x,tz-pc2.z);
    var playerDriftingHere=playerNearSpot===v.spot&&(player.drifting||input.hand)&&player.speedKmh>18;
    if(v.phase==="arrive"){
      var da=wrapAngle(Math.atan2(tx-pc2.x,tz-pc2.z)-pc2.ang);
      pc2.ang+=clamp(da,-1.6*dt,1.6*dt);
      pc2.speed=dSpot2>14?11:Math.max(0,dSpot2-4);
      pc2.x+=Math.sin(pc2.ang)*pc2.speed*dt;pc2.z+=Math.cos(pc2.ang)*pc2.speed*dt;
      placeOnGround(pc2.mesh,pc2.x,pc2.z,pc2.ang);
      if(dSpot2<7){v.phase="watch";v.timer=rand(9,16);
        if(playerNearSpot===v.spot)toast("🚓 Policja wpadła na spot… zachowuj się.");}
    }else if(v.phase==="watch"){
      pc2.speed=0;v.timer-=dt;
      var donutHere=spotState.donut&&spotState.donut.spot===v.spot;
      if(playerDriftingHere){
        heatAdd(1.15,"bączki na spocie przy policji");
        toast("🚓 Interwencja! Bączki przy radiowozie = pościg!");
        scatterSpot(v.spot);
        spotState.policeVisit=null;
      }else if(donutHere){
        toast("🚓 Policja interweniuje — bejca ucieka, spot się rozjeżdża!");
        var dnMesh=spotState.donut.mesh;
        rogue={mesh:dnMesh,edge:pick(graphEdges),dir:1,dist:0,
          x:dnMesh.position.x,z:dnMesh.position.z,ang:dnMesh.rotation.y,
          speed:16,life:45,fleeing:true,driftVis:0.4,wheelSpin:0};
        spotState.donut=null;
        scatterSpot(v.spot);
        spotState.policeVisit=null;
      }else if(v.timer<=0){
        v.phase="leave";
        if(playerNearSpot===v.spot)toast("🚓 Policja odjeżdża. Mają wyjebane, jak jest spokój.");
      }
    }else{ /* leave */
      pc2.ang+=wrapAngle(Math.atan2(pc2.x-v.spot.x,pc2.z-v.spot.z)-pc2.ang)*Math.min(1,2*dt);
      pc2.speed=10;
      pc2.x+=Math.sin(pc2.ang)*pc2.speed*dt;pc2.z+=Math.cos(pc2.ang)*pc2.speed*dt;
      placeOnGround(pc2.mesh,pc2.x,pc2.z,pc2.ang);
      if(Math.hypot(pc2.x-v.spot.x,pc2.z-v.spot.z)>170)spotState.policeVisit=null;
    }
    /* koguty podczas wizyty */
    if(spotState.policeVisit){
      var flash=Math.sin(performance.now()*0.014)>0;
      pc2.mesh.userData.redMat.emissiveIntensity=flash?3:0.35;
      pc2.mesh.userData.blueMat.emissiveIntensity=flash?0.35:3;
      pc2.mesh.userData.glowR.material.opacity=flash?0.8:0;
      pc2.mesh.userData.glowB.material.opacity=flash?0:0.8;
    }
  }
}
function scatterSpot(spot){
  spotState.groups.forEach(function(sg){
    if(sg.spot!==spot)return;
    sg.cars.forEach(function(car,i){
      car.userData.scatter={vx:rand(-7,7),vz:rand(6,13)*(i<4?-1:1),life:rand(2.5,4)};
    });
    sg.scatter=1;
  });
  /* auta odjeżdżają i znikają po chwili; spot wraca następnego wieczoru */
  setTimeout(function(){
    spotState.groups=spotState.groups.filter(function(sg){
      if(sg.spot===spot){scene.remove(sg.group);return false;}
      return true;
    });
    if(!spotState.groups.length)spotState.active=false;
  },4200);
}

/* ---------- różnorodny ruch: 30 modeli PL + marki ciężarówek ---------- */
/* [nazwa, nadwozie, długość, szerokość/2, wysokość, waga w ruchu] */
var TRAFFIC_MODELS=[
  ["Octavia","wagon",4.70,0.91,1.47,10],["Golf","hatch",4.28,0.90,1.46,9],["Passat","wagon",4.77,0.92,1.48,8],
  ["Astra","hatch",4.37,0.90,1.49,7],["Focus","hatch",4.38,0.91,1.47,7],["Corolla","sedan",4.63,0.90,1.44,7],
  ["Fabia","hatch",4.11,0.89,1.46,6],["Yaris","hatch",3.94,0.87,1.50,5],["Corsa","hatch",4.06,0.88,1.43,5],
  ["Megane","hatch",4.36,0.91,1.45,5],["Clio","hatch",4.05,0.90,1.44,4],["i30","hatch",4.34,0.91,1.45,4],
  ["Ceed","wagon",4.60,0.91,1.47,4],["Auris","hatch",4.33,0.88,1.48,4],["Leon","hatch",4.37,0.90,1.46,4],
  ["Ibiza","hatch",4.06,0.89,1.44,3],["Polo","hatch",4.07,0.88,1.45,4],["308","hatch",4.37,0.91,1.44,3],
  ["508","sedan",4.75,0.93,1.42,2],["Insignia","sedan",4.90,0.93,1.46,3],["Mondeo","wagon",4.87,0.93,1.48,3],
  ["Avensis","wagon",4.82,0.91,1.48,3],["Civic","hatch",4.55,0.90,1.43,3],["Qashqai","suv",4.43,0.92,1.62,5],
  ["Duster","suv",4.34,0.91,1.66,5],["Tucson","suv",4.50,0.93,1.65,5],["Sportage","suv",4.52,0.93,1.65,5],
  ["Kodiaq","suv",4.70,0.94,1.68,4],["Superb","sedan",4.87,0.93,1.47,4],["E90","sedan",4.53,0.90,1.42,4]
];
function pickTrafficModel(){
  var total=0;TRAFFIC_MODELS.forEach(function(m){total+=m[5];});
  var roll=Math.random()*total;
  for(var i=0;i<TRAFFIC_MODELS.length;i++){roll-=TRAFFIC_MODELS[i][5];if(roll<=0)return TRAFFIC_MODELS[i];}
  return TRAFFIC_MODELS[0];
}
var TRUCK_BRANDS=[
  {name:"SCANIA",color:0x1e6b34,grille:0xc9ced6},{name:"VOLVO",color:0x2456a8,grille:0x22262e},
  {name:"MAN",color:0xd8d8d8,grille:0x3c4248},{name:"DAF",color:0xb03a2a,grille:0xc9ced6},
  {name:"Mercedes",color:0xe8eaec,grille:0x22262e},{name:"RENAULT",color:0xe07a1a,grille:0x3c4248},
  {name:"IVECO",color:0x2a5a8a,grille:0xc9ced6}
];
function buildBrandTruck(brand,semi){
  var g=new THREE.Group();
  var paint=new THREE.MeshPhysicalMaterial({color:brand.color,roughness:0.36,metalness:0.10,clearcoat:1,envMapIntensity:1.2});
  var cab=loft([
    {z:6.9,w:1.02,y0:0.55,y1:1.7},{z:6.72,w:1.19,y0:0.42,y1:2.65},{z:6.3,w:1.23,y0:0.40,y1:3.5},
    {z:5.1,w:1.25,y0:0.40,y1:3.66},{z:4.1,w:1.22,y0:0.40,y1:3.58},{z:3.92,w:1.14,y0:0.45,y1:3.32}
  ],paint);
  g.add(cab);
  var shield=rbox(2.05,1.05,0.08,0.05,MATS.glass);shield.position.set(0,2.82,6.5);shield.rotation.x=0.16;g.add(shield);
  var grille=rbox(1.7,1.05,0.1,0.05,new THREE.MeshStandardMaterial({color:brand.grille,roughness:0.3,metalness:0.85,envMapIntensity:1.3}));
  grille.position.set(0,1.42,6.86);g.add(grille);
  for(var gi=0;gi<4;gi++){var slat=rbox(1.58,0.07,0.05,0.02,MATS.trim);slat.position.set(0,1.08+gi*0.24,6.92);g.add(slat);}
  var badge=ankusTextPlane(brand.name,1.5,0.34,"#ffffff");badge.position.set(0,2.18,6.9);g.add(badge);
  [-1,1].forEach(function(s){
    var hl=rbox(0.44,0.3,0.09,0.06,new THREE.MeshStandardMaterial({color:0xdcebf4,emissive:0xaac4d8,emissiveIntensity:0.4,roughness:0.18}));
    hl.position.set(s*0.88,0.92,6.84);g.add(hl);
    var sideGlass=rbox(0.06,0.85,1.15,0.04,MATS.glass);sideGlass.position.set(s*1.24,2.85,5.7);g.add(sideGlass);
    var mir=rbox(0.08,0.52,0.24,0.04,MATS.black);mir.position.set(s*1.42,2.88,6.3);g.add(mir);
  });
  var bumper=rbox(2.42,0.4,0.26,0.08,MATS.trim);bumper.position.set(0,0.5,6.86);g.add(bumper);
  var chassis=rbox(1.7,0.38,5.6,0.06,MATS.black);chassis.position.set(0,0.78,4.4);g.add(chassis);
  var wheels=[];
  function addWheels(list){list.forEach(function(p){
    var w=makeWheel(0.52,0.4,"dark",p[0]<0?-1:1);w.position.set(p[0],0.52,p[1]);
    g.add(w);wheels.push(w);
  });}
  addWheels([[-1.05,5.9],[1.05,5.9],[-1.05,3.1],[1.05,3.1]]);
  if(semi){
    var trailerType=pick(["curtain","box","tipper"]);
    var trailer=new THREE.Group();trailer.position.set(0,0,-1.2);g.add(trailer);
    if(trailerType==="tipper"){
      var bed=rbox(2.5,1.85,8.6,0.07,new THREE.MeshStandardMaterial({color:0x7a7f86,roughness:0.55,metalness:0.55}));
      bed.position.set(0,2.25,-2.6);trailer.add(bed);
      var heap=new THREE.Mesh(new THREE.SphereGeometry(1,18,10),new THREE.MeshStandardMaterial({color:0x8d8578,roughness:1}));
      heap.scale.set(1.12,0.5,4.0);heap.position.set(0,3.3,-2.6);heap.castShadow=true;trailer.add(heap);
    }else{
      var boxMat=new THREE.MeshStandardMaterial({color:trailerType==="curtain"?pick([0x2a5a8a,0xb03a2a,0xe8eaec,0x3d4a3a]):0xe8eaec,roughness:0.65});
      var box=rbox(2.55,2.75,10.6,0.06,boxMat);box.position.set(0,2.55,-3.4);trailer.add(box);
      if(trailerType==="curtain")for(var rib=0;rib<9;rib++)[-1,1].forEach(function(s){
        var r=rbox(0.05,2.7,0.14,0.02,boxMat);r.position.set(s*1.29,2.55,-8.2+rib*1.2);trailer.add(r);
      });
      var logo=ankusTextPlane(brand.name,4.2,0.95,"#ffffff");
      logo.position.set(1.31,2.7,-3.4);logo.rotation.y=Math.PI/2;trailer.add(logo);
      var logo2=ankusTextPlane(brand.name,4.2,0.95,"#ffffff");
      logo2.position.set(-1.31,2.7,-3.4);logo2.rotation.y=-Math.PI/2;trailer.add(logo2);
    }
    var tChassis=rbox(1.8,0.34,10.8,0.05,MATS.black);tChassis.position.set(0,1.1,-3.2);trailer.add(tChassis);
    addWheels([[-1.08,-5.6],[1.08,-5.6],[-1.08,-7.1],[1.08,-7.1],[-1.08,-8.6],[1.08,-8.6]]);
  }else{
    var soloBox=rbox(2.5,2.5,5.6,0.06,new THREE.MeshStandardMaterial({color:0xe8eaec,roughness:0.65}));
    soloBox.position.set(0,2.15,0.4);g.add(soloBox);
    addWheels([[-1.05,-0.6],[1.05,-0.6]]);
  }
  var glowMat=new THREE.SpriteMaterial({map:softTex,color:0xffe9bb,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  [-0.88,0.88].forEach(function(x){var s=new THREE.Sprite(glowMat);s.scale.set(1.05,0.6,1);s.position.set(x,0.92,7.02);g.add(s);});
  g.userData={wheels:wheels,glowMat:glowMat,len:semi?16:9};
  return g;
}

/* ---------- charakterystyczne miejsca Piotrowic ---------- */
var LANDMARKS=[
  {name:"ANDORA",icon:"🍽️",x:-2817,z:-518},
  {name:"Szkoła · Piotrowice",icon:"🏫",x:-3407,z:113},
  {name:"Kościół · Piotrowice",icon:"⛪",x:-2734,z:-459},
  {name:"Park · Piotrowice",icon:"🌳",x:-2958,z:-388},
  {name:"ANKUS",icon:"🚛",x:-2396,z:-889},
  {name:"Stolarnia · Chełmiec 60",icon:"🪚",x:-4458,z:1104},
  {name:"Winna Góra · kopalnia",icon:"⛏️",x:-3703,z:-684},
  {name:"Kalwaria · Górzec",icon:"✝️",x:-6216,z:-376}
];
function landmarkSign(text,x,y,z,bg){
  var s=textSprite(text,{h:3,bg:bg||"rgba(10,16,26,0.86)",border:"rgba(255,210,63,0.9)"});
  s.position.set(x,groundY(x,z)+y,z);labelGroup.add(s);return s;
}
function parkingPad(x,z,w,d,ry){
  var g=new THREE.Group();g.position.set(x,groundY(x,z),z);g.rotation.y=ry||0;scene.add(g);
  var pad=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshStandardMaterial({color:0x3c4046,roughness:0.95}));
  pad.rotation.x=-Math.PI/2;pad.position.y=0.07;pad.receiveShadow=true;g.add(pad);
  var n=Math.floor(w/5.2);
  for(var i=0;i<n;i++){
    var line=new THREE.Mesh(new THREE.PlaneGeometry(0.16,d*0.42),new THREE.MeshBasicMaterial({color:0xd8dde2}));
    line.rotation.x=-Math.PI/2;line.position.set(-w/2+2.6+i*5.2,0.09,-d*0.24);g.add(line);
  }
  return g;
}
function buildAndora(){
  var x=-2817,z=-518;
  var g=new THREE.Group();g.position.set(x,groundY(x,z),z);g.rotation.y=0.35;scene.add(g);
  var wall=new THREE.MeshStandardMaterial({color:0xe8ddc9,roughness:0.88});
  var accent=new THREE.MeshStandardMaterial({color:0x7a3b2e,roughness:0.8});
  /* bryła lokalu: sala + niższa część wejściowa */
  var hall=rbox(17,5.4,11,0.08,wall);hall.position.y=2.7;g.add(hall);
  var roofShape=new THREE.Shape();
  roofShape.moveTo(-9.2,0);roofShape.lineTo(9.2,0);roofShape.lineTo(0,3.4);roofShape.closePath();
  var roof=new THREE.Mesh(new THREE.ExtrudeGeometry(roofShape,{depth:12,bevelEnabled:false}),
    new THREE.MeshStandardMaterial({color:0x5d4038,roughness:0.85}));
  roof.position.set(0,5.4,-6);roof.castShadow=true;g.add(roof);
  var entry=rbox(6.5,3.4,3.2,0.07,accent);entry.position.set(0,1.7,-6.8);g.add(entry);
  var entryRoof=rbox(7.2,0.22,3.9,0.06,new THREE.MeshStandardMaterial({color:0x3c2c26,roughness:0.85}));
  entryRoof.position.set(0,3.55,-6.8);entryRoof.rotation.x=0.1;g.add(entryRoof);
  /* wielki szyld ANDORA */
  var signBoard=rbox(9.5,1.7,0.22,0.06,new THREE.MeshStandardMaterial({color:0x2a1c14,roughness:0.6}));
  signBoard.position.set(0,6.15,-5.72);g.add(signBoard);
  var signText=ankusTextPlane("ANDORA",8.6,1.55,"#ffb84d");
  signText.position.set(0,6.15,-5.88);signText.rotation.y=Math.PI;g.add(signText);
  var signText2=ankusTextPlane("ANDORA",8.6,1.55,"#ffb84d");
  signText2.position.set(0,6.15,5.72);g.add(signText2);
  /* witryny i drzwi */
  for(var i=-2;i<=2;i++){
    if(i===0)continue;
    var win=rbox(2.1,2.3,0.1,0.04,new THREE.MeshPhysicalMaterial({color:0x33475c,roughness:0.08,metalness:0.2,clearcoat:1,envMapIntensity:1.6,emissive:0xffc37a,emissiveIntensity:0.22}));
    win.position.set(i*3.3,2.5,-5.54);g.add(win);
    var frame=rbox(2.3,0.14,0.12,0.03,MATS.trim);frame.position.set(i*3.3,3.72,-5.54);g.add(frame);
  }
  var door=rbox(1.7,2.6,0.12,0.04,new THREE.MeshStandardMaterial({color:0x3a2a20,roughness:0.5}));
  door.position.set(0,1.35,-8.44);g.add(door);
  var doorGlass=rbox(1.15,1.5,0.06,0.02,MATS.glass);doorGlass.position.set(0,1.75,-8.52);g.add(doorGlass);
  [-2.2,2.2].forEach(function(dx){
    var lamp=new THREE.Mesh(new THREE.SphereGeometry(0.16,12,10),
      new THREE.MeshStandardMaterial({color:0xffe2b0,emissive:0xffc37a,emissiveIntensity:1.6}));
    lamp.position.set(dx,3.05,-8.5);g.add(lamp);
  });
  /* taras / ogródek */
  var terrace=new THREE.Mesh(new THREE.PlaneGeometry(15,5),new THREE.MeshStandardMaterial({color:0x9b8a72,roughness:0.95}));
  terrace.rotation.x=-Math.PI/2;terrace.position.set(0,0.08,-10.5);terrace.receiveShadow=true;g.add(terrace);
  for(var ti=0;ti<4;ti++){
    var table=new THREE.Mesh(new THREE.CylinderGeometry(0.75,0.75,0.07,14),trimWhite());
    table.position.set(-5.4+ti*3.6,0.78,-10.5);table.castShadow=true;g.add(table);
    var leg=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,0.75,8),MATS.trim);
    leg.position.set(-5.4+ti*3.6,0.38,-10.5);g.add(leg);
    var umbrella=new THREE.Mesh(new THREE.ConeGeometry(1.55,0.55,12),
      new THREE.MeshStandardMaterial({color:ti%2?0xb03a2a:0xe8ddc9,roughness:0.85}));
    umbrella.position.set(-5.4+ti*3.6,2.25,-10.5);umbrella.castShadow=true;g.add(umbrella);
  }
  /* parking przed lokalem + zaparkowane E46 coupé */
  var pad=parkingPad(x-4,z-24,34,15,0.35);
  var parkedE46=buildE46(0x1d4e89,"drift");
  placeOnGround(parkedE46,x-9,z-23,0.35+Math.PI);scene.add(parkedE46);
  var other1=buildTrafficCar("sedan",0xb9bec6,TRAFFIC_MODELS[2]);
  placeOnGround(other1,x+2,z-24.5,0.35);scene.add(other1);
  var other2=buildTrafficCar("suv",0x30343c,TRAFFIC_MODELS[24]);
  placeOnGround(other2,x+8,z-22,0.35+Math.PI);scene.add(other2);
  landmarkSign("🍽️ ANDORA · Piotrowice",x,12.5,z,"rgba(42,28,20,0.9)");
  addObbCollider(x,z,0.35,8.6,5.6,8.5,"budynek");
  addStaticVehicle(x-9,z-23,0.35+Math.PI,1.38,0.95);
  addStaticVehicle(x+2,z-24.5,0.35,1.38,0.95);
  addStaticVehicle(x+8,z-22,0.35+Math.PI,1.38,1.0);
}
function trimWhite(){return new THREE.MeshStandardMaterial({color:0xf2f0ea,roughness:0.6});}
function buildSchool(){
  var x=-3407,z=113;
  var g=new THREE.Group();g.position.set(x,groundY(x,z),z);g.rotation.y=-0.5;scene.add(g);
  var wall=new THREE.MeshStandardMaterial({color:0xe3d3ae,roughness:0.9});
  var main=rbox(24,8.6,11,0.08,wall);main.position.y=4.3;g.add(main);
  var roof=rbox(25.2,0.5,12.2,0.08,new THREE.MeshStandardMaterial({color:0x6e4a3a,roughness:0.85}));
  roof.position.y=8.85;g.add(roof);
  var gym=rbox(13,6.2,15,0.08,new THREE.MeshStandardMaterial({color:0xd8c9a8,roughness:0.9}));
  gym.position.set(17,3.1,1);g.add(gym);
  var gymRoof=rbox(13.8,0.45,15.8,0.08,new THREE.MeshStandardMaterial({color:0x5d6a72,roughness:0.8}));
  gymRoof.position.set(17,6.45,1);g.add(gymRoof);
  for(var floor=0;floor<3;floor++)for(var i=0;i<8;i++){
    var win=rbox(1.9,1.7,0.1,0.04,new THREE.MeshPhysicalMaterial({color:0x3d556e,roughness:0.1,metalness:0.2,clearcoat:1,envMapIntensity:1.4,emissive:0xffc37a,emissiveIntensity:0.08}));
    win.position.set(-10+i*2.9,1.9+floor*2.7,-5.54);g.add(win);
  }
  var signBoard=rbox(8.5,1.25,0.18,0.05,new THREE.MeshStandardMaterial({color:0x1d3a5f,roughness:0.6}));
  signBoard.position.set(0,7.6,-5.62);g.add(signBoard);
  var signText=ankusTextPlane("SZKOŁA",7.6,1.1,"#ffffff");
  signText.position.set(0,7.6,-5.76);signText.rotation.y=Math.PI;g.add(signText);
  var door=rbox(2.4,2.9,0.14,0.05,new THREE.MeshStandardMaterial({color:0x2e4a6b,roughness:0.5}));
  door.position.set(0,1.5,-5.58);g.add(door);
  var canopy=rbox(4.6,0.18,2.2,0.06,new THREE.MeshStandardMaterial({color:0x5d6a72,roughness:0.8}));
  canopy.position.set(0,3.25,-6.6);g.add(canopy);
  /* boisko */
  var pitch=new THREE.Mesh(new THREE.PlaneGeometry(30,17),new THREE.MeshStandardMaterial({color:0x4e7d3a,roughness:1}));
  pitch.rotation.x=-Math.PI/2;pitch.position.set(-4,0.07,-19);pitch.receiveShadow=true;g.add(pitch);
  var pitchLine=new THREE.Mesh(new THREE.RingGeometry(2.6,2.85,28),new THREE.MeshBasicMaterial({color:0xffffff}));
  pitchLine.rotation.x=-Math.PI/2;pitchLine.position.set(-4,0.09,-19);g.add(pitchLine);
  [-17,9].forEach(function(dx){
    var goal=rbox(0.12,2.2,5,0.03,trimWhite());goal.position.set(dx,1.1,-19);g.add(goal);
    var cross=rbox(0.12,0.12,5,0.03,trimWhite());cross.position.set(dx,2.2,-19);g.add(cross);
  });
  parkingPad(x+16,z-16,22,11,-0.5);
  landmarkSign("🏫 Szkoła · Piotrowice",x,14.5,z,"rgba(29,58,95,0.9)");
  addObbCollider(x,z,-0.5,12.1,5.6,9,"budynek");
  var gymW=[x+17*Math.cos(-0.5)+1*Math.sin(-0.5),z-17*Math.sin(-0.5)+1*Math.cos(-0.5)];
  addObbCollider(gymW[0],gymW[1],-0.5,6.6,7.6,6.5,"budynek");
}
function buildChurch(){
  var x=-2734,z=-459;
  var g=new THREE.Group();g.position.set(x,groundY(x,z),z);g.rotation.y=0.9;scene.add(g);
  var stone=new THREE.MeshStandardMaterial({color:0xd9cdb4,roughness:0.92});
  var nave=rbox(9,7.5,19,0.08,stone);nave.position.y=3.75;g.add(nave);
  var roofShape=new THREE.Shape();
  roofShape.moveTo(-5.1,0);roofShape.lineTo(5.1,0);roofShape.lineTo(0,3.6);roofShape.closePath();
  var roof=new THREE.Mesh(new THREE.ExtrudeGeometry(roofShape,{depth:20,bevelEnabled:false}),
    new THREE.MeshStandardMaterial({color:0x7a4034,roughness:0.85}));
  roof.position.set(0,7.5,-10);roof.castShadow=true;g.add(roof);
  /* wieża z hełmem i krzyżem */
  var tower=rbox(4.6,15,4.6,0.08,stone);tower.position.set(0,7.5,-11.5);g.add(tower);
  var spire=new THREE.Mesh(new THREE.ConeGeometry(3.6,6.5,4),
    new THREE.MeshStandardMaterial({color:0x3f4a44,roughness:0.75}));
  spire.position.set(0,18.2,-11.5);spire.rotation.y=Math.PI/4;spire.castShadow=true;g.add(spire);
  var crossV=rbox(0.12,1.7,0.12,0.03,MATS.chrome);crossV.position.set(0,22.2,-11.5);g.add(crossV);
  var crossH=rbox(0.95,0.12,0.12,0.03,MATS.chrome);crossH.position.set(0,22.45,-11.5);g.add(crossH);
  var clockFace=new THREE.Mesh(new THREE.CylinderGeometry(1.05,1.05,0.1,24),trimWhite());
  clockFace.rotation.x=Math.PI/2;clockFace.position.set(0,12.6,-13.85);g.add(clockFace);
  /* witraże */
  for(var i=0;i<4;i++)[-1,1].forEach(function(s){
    var win=rbox(0.1,3.6,1.35,0.05,new THREE.MeshPhysicalMaterial({color:pick([0x7a3b6e,0x2e5a8a,0xb8862a]),roughness:0.15,emissive:0x664422,emissiveIntensity:0.35,envMapIntensity:1.3}));
    win.position.set(s*4.54,4.4,-6+i*4.2);g.add(win);
    var arch=new THREE.Mesh(new THREE.CylinderGeometry(0.68,0.68,0.1,16,1,false,0,Math.PI),win.material);
    arch.rotation.z=Math.PI/2;arch.rotation.y=Math.PI/2;
    arch.position.set(s*4.54,6.2,-6+i*4.2);g.add(arch);
  });
  var door=rbox(2.1,3.6,0.16,0.06,new THREE.MeshStandardMaterial({color:0x4a2e1e,roughness:0.6}));
  door.position.set(0,1.85,-13.86);g.add(door);
  /* ogrodzenie i parking */
  parkingPad(x+15,z-8,24,12,0.9);
  landmarkSign("⛪ Kościół · Piotrowice",x,17,z,"rgba(30,30,40,0.88)");
  addObbCollider(x,z,0.9,4.6,9.6,11,"budynek");
  var tow=[x+0*Math.cos(0.9)+(-11.5)*Math.sin(0.9),z-0*Math.sin(0.9)+(-11.5)*Math.cos(0.9)];
  addObbCollider(tow[0],tow[1],0.9,2.4,2.4,15,"budynek");
}
function buildPark(){
  var x=-2958,z=-388;
  var g=new THREE.Group();g.position.set(x,groundY(x,z),z);scene.add(g);
  var lawn=new THREE.Mesh(new THREE.CircleGeometry(34,36),new THREE.MeshStandardMaterial({color:0x557d40,roughness:1}));
  lawn.rotation.x=-Math.PI/2;lawn.position.y=0.06;lawn.receiveShadow=true;g.add(lawn);
  [0,Math.PI/3,2*Math.PI/3].forEach(function(ang){
    var path=new THREE.Mesh(new THREE.PlaneGeometry(3.2,62),new THREE.MeshStandardMaterial({color:0xb5a88e,roughness:1}));
    path.rotation.x=-Math.PI/2;path.rotation.z=ang;path.position.y=0.085;path.receiveShadow=true;g.add(path);
  });
  var fountainBase=new THREE.Mesh(new THREE.CylinderGeometry(4.2,4.6,0.8,20),trimWhite());
  fountainBase.position.y=0.4;fountainBase.castShadow=true;g.add(fountainBase);
  var water=new THREE.Mesh(new THREE.CircleGeometry(3.8,24),
    new THREE.MeshStandardMaterial({color:0x3d7a9e,roughness:0.08,metalness:0.85,envMapIntensity:1.6}));
  water.rotation.x=-Math.PI/2;water.position.y=0.82;g.add(water);
  var fountainPost=new THREE.Mesh(new THREE.CylinderGeometry(0.22,0.34,2.1,10),trimWhite());
  fountainPost.position.y=1.7;g.add(fountainPost);
  for(var i=0;i<16;i++){
    var ang=i/16*Math.PI*2,r=rand(13,29);
    var tx=Math.cos(ang)*r,tz=Math.sin(ang)*r;
    var trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.3,2.9,8),new THREE.MeshStandardMaterial({color:0x5a4230,roughness:1}));
    trunk.position.set(tx,1.45,tz);trunk.castShadow=true;g.add(trunk);
    for(var ci=0;ci<3;ci++){
      var crown=new THREE.Mesh(new THREE.IcosahedronGeometry(2.1-ci*0.42,2),
        new THREE.MeshStandardMaterial({color:new THREE.Color().setHSL(0.29,0.45,0.26+ci*0.05),roughness:0.95}));
      crown.position.set(tx+rand(-0.4,0.4),3.9+ci*1.1,tz+rand(-0.4,0.4));
      crown.castShadow=true;g.add(crown);
    }
    addCircCollider(x+tx,z+tz,0.34,3.4,"drzewo",2.3,1.8,6.2);
  }
  for(var bi=0;bi<8;bi++){
    var ba=bi/8*Math.PI*2;
    var bench=rbox(2.1,0.12,0.55,0.04,new THREE.MeshStandardMaterial({color:0x8a5f3a,roughness:0.85}));
    bench.position.set(Math.cos(ba)*8.5,0.55,Math.sin(ba)*8.5);bench.rotation.y=-ba;bench.castShadow=true;g.add(bench);
    var back=rbox(2.1,0.55,0.09,0.03,bench.material);
    back.position.set(Math.cos(ba)*8.85,0.95,Math.sin(ba)*8.85);back.rotation.y=-ba;g.add(back);
    var lampPost=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.09,3.6,8),MATS.trim);
    lampPost.position.set(Math.cos(ba+0.4)*11,1.8,Math.sin(ba+0.4)*11);g.add(lampPost);
    var lampBall=new THREE.Mesh(new THREE.SphereGeometry(0.24,12,10),
      new THREE.MeshStandardMaterial({color:0xfff2d8,emissive:0xffc37a,emissiveIntensity:1.2}));
    lampBall.position.set(Math.cos(ba+0.4)*11,3.75,Math.sin(ba+0.4)*11);g.add(lampBall);
  }
  /* plac zabaw */
  var slide=rbox(0.7,0.12,3.4,0.04,new THREE.MeshStandardMaterial({color:0xc23b2e,roughness:0.6}));
  slide.position.set(15,1.0,10);slide.rotation.x=0.62;g.add(slide);
  var swingFrame=rbox(3.4,0.12,0.12,0.04,MATS.chrome);swingFrame.position.set(-15,2.5,11);g.add(swingFrame);
  [-16.2,-13.8].forEach(function(dx){
    var leg=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,2.6,8),MATS.chrome);
    leg.position.set(dx,1.25,11);g.add(leg);
    var seat=rbox(0.55,0.07,0.4,0.02,new THREE.MeshStandardMaterial({color:0x2e5a8a,roughness:0.7}));
    seat.position.set(dx+0.6,0.75,11);g.add(seat);
  });
  landmarkSign("🌳 Park · Piotrowice",x,11,z,"rgba(24,52,30,0.88)");
  addCircCollider(x,z,4.7,1.2,"fontanna",4.7,0,1.2);
}
function buildAnkusYard(){
  /* rozbudowa bazy ANKUS: hala, biuro, więcej Scanii */
  var x=-2396,z=-889;
  var g=new THREE.Group();g.position.set(x,groundY(x,z),z);g.rotation.y=0.25;scene.add(g);
  var hall=rbox(26,7.5,15,0.1,new THREE.MeshStandardMaterial({color:0xb9c0c6,roughness:0.7,metalness:0.35}));
  hall.position.set(-4,3.75,34);g.add(hall);
  var hallRoof=rbox(27,0.5,16,0.08,new THREE.MeshStandardMaterial({color:0x17522a,roughness:0.7}));
  hallRoof.position.set(-4,7.75,34);g.add(hallRoof);
  var hallSign=ankusTextPlane("ANKUS",11,2.4,"#ffd23f");
  hallSign.position.set(-4,6.1,26.4);hallSign.rotation.y=Math.PI;g.add(hallSign);
  for(var i=0;i<3;i++){
    var gate=rbox(5.2,4.6,0.16,0.05,new THREE.MeshStandardMaterial({color:0x5a6068,roughness:0.5,metalness:0.55}));
    gate.position.set(-12+i*8,2.35,26.42);g.add(gate);
  }
  var office=rbox(10,5.6,8,0.08,new THREE.MeshStandardMaterial({color:0xe6dcc8,roughness:0.88}));
  office.position.set(17,2.8,30);g.add(office);
  var officeRoof=rbox(10.8,0.4,8.8,0.06,new THREE.MeshStandardMaterial({color:0x17522a,roughness:0.8}));
  officeRoof.position.set(17,5.8,30);g.add(officeRoof);
  for(var wi=0;wi<3;wi++){
    var win=rbox(1.8,1.5,0.1,0.04,new THREE.MeshPhysicalMaterial({color:0x33475c,roughness:0.1,metalness:0.2,clearcoat:1,envMapIntensity:1.4,emissive:0xffc37a,emissiveIntensity:0.15}));
    win.position.set(13.8+wi*3.2,3.4,25.94);g.add(win);
  }
  var officeSign=ankusTextPlane("ANKUS",5.5,1.25,"#1e6b34");
  officeSign.position.set(17,5.0,25.9);officeSign.rotation.y=Math.PI;g.add(officeSign);
  /* rząd zaparkowanych Scanii ANKUS */
  for(var si=0;si<3;si++){
    var scania=buildAnkusScania();
    placeOnGround(scania,x-24+si*13,z-14,0.25+Math.PI);
    scene.add(scania);
  }
  var dump=buildDumpTruck();
  placeOnGround(dump,x+18,z-12,0.9);scene.add(dump);
  landmarkSign("🚛 ANKUS · baza",x,15,z+18,"rgba(23,82,42,0.92)");
  var hallW=[x+(-4)*Math.cos(0.25)+34*Math.sin(0.25),z-(-4)*Math.sin(0.25)+34*Math.cos(0.25)];
  addObbCollider(hallW[0],hallW[1],0.25,13.1,7.6,8,"budynek");
  var offW=[x+17*Math.cos(0.25)+30*Math.sin(0.25),z-17*Math.sin(0.25)+30*Math.cos(0.25)];
  addObbCollider(offW[0],offW[1],0.25,5.1,4.1,6,"budynek");
  for(var sj=0;sj<3;sj++)
    addStaticVehicle(x-24+sj*13+Math.sin(0.25+Math.PI)*-0.8,z-14+Math.cos(0.25+Math.PI)*-0.8,0.25+Math.PI,6.8,1.32,"zaparkowane auto");
  addStaticVehicle(x+18,z-12,0.9,3.0,1.28,"zaparkowane auto");
}
function buildLandmarks(){
  buildAndora();buildSchool();buildChurch();buildPark();buildAnkusYard();
  buildStolarnia();buildWinnaGora();buildKalwaria();
}
/* Stolarnia, Chełmiec 60: szyld przy drodze, stosy tarcicy i kłód */
function buildStolarnia(){
  var x=-4458,z=1104,gy=groundY(x,z);
  var g=new THREE.Group();g.position.set(x,gy,z);g.rotation.y=-1.0;scene.add(g);
  var woodMat=new THREE.MeshStandardMaterial({color:0xb08850,roughness:0.9});
  var barkMat=new THREE.MeshStandardMaterial({color:0x6b4a2e,roughness:1});
  var cutMat=new THREE.MeshStandardMaterial({color:0xe0c090,roughness:0.85});
  /* stosy desek */
  for(var st=0;st<3;st++){
    var sx=-6+st*5.5;
    for(var layer=0;layer<5;layer++)
      for(var b=0;b<4;b++){
        var plank=new THREE.Mesh(new THREE.BoxGeometry(4.2,0.16,0.42),woodMat);
        plank.position.set(sx+(hash(st*9+layer*3+b)-0.5)*0.15,
          0.35+layer*0.34,-3.4+b*0.55);
        plank.castShadow=true;plank.receiveShadow=true;g.add(plank);
      }
    [-1.8,1.8].forEach(function(off){
      var bearer=new THREE.Mesh(new THREE.BoxGeometry(0.25,0.3,2.4),barkMat);
      bearer.position.set(sx+off,0.15,-2.6);g.add(bearer);
    });
  }
  /* pryzma kłód */
  for(var row=0;row<3;row++)
    for(var i=0;i<5-row;i++){
      var log=new THREE.Mesh(new THREE.CylinderGeometry(0.24,0.26,4.6,9),
        [barkMat,cutMat,cutMat]);
      log.rotation.z=Math.PI/2;
      log.position.set(3.5,0.28+row*0.44,2.2+(i-(4-row)/2)*0.52);
      log.castShadow=true;log.receiveShadow=true;g.add(log);
    }
  /* wiata warsztatowa */
  var postMat=new THREE.MeshStandardMaterial({color:0x7a5a38,roughness:0.9});
  [[-7,-7],[7,-7],[-7,-11],[7,-11]].forEach(function(c){
    var post=new THREE.Mesh(new THREE.CylinderGeometry(0.12,0.12,3.4,8),postMat);
    post.position.set(c[0],1.7,c[1]);post.castShadow=true;g.add(post);
  });
  var roof=new THREE.Mesh(new THREE.BoxGeometry(15.5,0.18,5.4),
    new THREE.MeshStandardMaterial({color:0x5a4a3c,roughness:0.8}));
  roof.position.set(0,3.55,-9);roof.rotation.x=0.10;roof.castShadow=true;g.add(roof);
  var bench=new THREE.Mesh(new THREE.BoxGeometry(3.2,0.9,1.1),woodMat);
  bench.position.set(-2,0.45,-9);bench.castShadow=true;g.add(bench);
  addObbCollider(x,z,1.0,7.5,2.2,3.6,"wiata stolarni");
  /* szyld przy drodze */
  var signG=new THREE.Group();
  var signX=-4448,signZ=1118;
  signG.position.set(signX,groundY(signX,signZ),signZ);
  signG.rotation.y=-1.0+Math.PI;scene.add(signG);
  [-1.6,1.6].forEach(function(off){
    var post2=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.07,2.6,8),postMat);
    post2.position.set(off,1.3,0);signG.add(post2);
  });
  var board=new THREE.Mesh(new THREE.BoxGeometry(4.6,1.25,0.12),
    new THREE.MeshStandardMaterial({color:0x8a5f34,roughness:0.85}));
  board.position.y=2.35;board.castShadow=true;signG.add(board);
  var label=textSprite("🪚 STOLARNIA · Chełmiec 60",
    {h:1.05,bg:"rgba(90,58,28,0)",border:"rgba(0,0,0,0)"});
  label.position.set(0,2.35,0.12);signG.add(label);
  landmarkSign("🪚 Stolarnia · Chełmiec 60",x,10.5,z,"rgba(60,38,16,0.88)");
}
/* Winna Góra: kopalnia bazaltu Colas — tarasy wyrobiska, słupy
   bazaltowe, hałdy kruszywa (obrys i nazwa z OSM) */
function buildWinnaGora(){
  var x=-3703,z=-684,gy=groundY(x,z);
  var g=new THREE.Group();g.position.set(x,gy,z);scene.add(g);
  var rockMat=new THREE.MeshStandardMaterial({color:0x6e6a64,roughness:1,flatShading:true});
  applyPBR(rockMat,{map:"gravel.jpg",normal:"gravel-normal.jpg",normalScale:1.0});
  var darkRock=new THREE.MeshStandardMaterial({color:0x4a4c50,roughness:0.95,flatShading:true});
  /* tarasy (półki) wyrobiska: elipsy coraz wyższe i węższe */
  for(var i=0;i<5;i++){
    var r=210-i*34;
    var terrace=new THREE.Mesh(new THREE.CylinderGeometry(r,r+16,4.5,36),rockMat);
    terrace.scale.set(1,1,0.82);
    terrace.position.set((hash(i*3.7)-0.5)*30,1.2+i*4.2,(hash(i*5.1)-0.5)*24);
    terrace.receiveShadow=true;terrace.castShadow=false;g.add(terrace);
  }
  /* słupy bazaltowe przy ścianie wyrobiska */
  var colGeo=new THREE.CylinderGeometry(0.55,0.65,1,6);
  var cols=new THREE.InstancedMesh(colGeo,darkRock,90);
  var dummy=new THREE.Object3D();
  for(var c=0;c<90;c++){
    var ang=hash(c*1.31)*Math.PI*2,rad=120+hash(c*2.17)*70;
    var cx=Math.cos(ang)*rad,cz=Math.sin(ang)*rad*0.82;
    var h=5+hash(c*3.3)*9;
    dummy.position.set(cx,groundY(x+cx,z+cz)-gy+h/2-1,cz);
    dummy.rotation.set((hash(c*4.1)-0.5)*0.14,hash(c)*3,(hash(c*5.7)-0.5)*0.14);
    dummy.scale.set(1,h,1);dummy.updateMatrix();
    cols.setMatrixAt(c,dummy.matrix);
  }
  cols.instanceMatrix.needsUpdate=true;cols.castShadow=true;g.add(cols);
  /* hałdy kruszywa */
  [[-150,120,26,13],[170,90,32,16],[60,170,22,10],[-60,-170,28,12]].forEach(function(heap,hi){
    var cone=new THREE.Mesh(new THREE.ConeGeometry(heap[2],heap[3],20),
      new THREE.MeshStandardMaterial({color:hi%2?0x8a857c:0x75706a,roughness:1,flatShading:true}));
    cone.position.set(heap[0],groundY(x+heap[0],z+heap[1])-gy+heap[3]/2-0.5,heap[1]);
    cone.castShadow=true;cone.receiveShadow=true;g.add(cone);
    addCircCollider(x+heap[0],z+heap[1],heap[2]*0.55,heap[3],"hałda kruszywa");
  });
  landmarkSign("⛏️ Winna Góra · kopalnia bazaltu",x,34,z,"rgba(28,30,34,0.88)");
}
/* Kalwaria na Górzcu (445 m): kaplica pielgrzymkowa, trzy krzyże,
   kamienne stacje Drogi Krzyżowej i las na szczycie */
function buildKalwaria(){
  var x=-6216,z=-376,gy=groundY(x,z);
  var g=new THREE.Group();g.position.set(x,gy,z);g.rotation.y=0.9;scene.add(g);
  var white=new THREE.MeshStandardMaterial({color:0xf2ead8,roughness:0.8});
  var stone=new THREE.MeshStandardMaterial({color:0x9a958c,roughness:1,flatShading:true});
  var roofMat2=new THREE.MeshStandardMaterial({color:0x7a3a2c,roughness:0.85});
  /* kamienny kopiec pod kaplicą (skałki bazaltowe szczytu) */
  var mound=new THREE.Mesh(new THREE.CylinderGeometry(13,19,3.2,18),stone);
  mound.position.y=0.6;mound.receiveShadow=true;mound.castShadow=true;g.add(mound);
  /* kaplica */
  var nave=new THREE.Mesh(new THREE.BoxGeometry(7,4.6,11),white);
  nave.position.y=4.4;nave.castShadow=true;nave.receiveShadow=true;g.add(nave);
  var roof=new THREE.Mesh(new THREE.CylinderGeometry(0.1,5.4,3.0,4,1),roofMat2);
  roof.rotation.y=Math.PI/4;roof.scale.set(0.72,1,1.12);
  roof.position.y=8.2;roof.castShadow=true;g.add(roof);
  var tower=new THREE.Mesh(new THREE.BoxGeometry(3.2,8.5,3.2),white);
  tower.position.set(0,6.3,6.4);tower.castShadow=true;g.add(tower);
  var spire=new THREE.Mesh(new THREE.ConeGeometry(2.5,3.6,4),roofMat2);
  spire.rotation.y=Math.PI/4;spire.position.set(0,12.3,6.4);spire.castShadow=true;g.add(spire);
  var glass=new THREE.MeshStandardMaterial({color:0x2a3a4a,roughness:0.2,metalness:0.4,
    emissive:0xffc880,emissiveIntensity:0.35});
  [-3.51,3.51].forEach(function(wx){
    [-3,0,3].forEach(function(wz){
      var win=new THREE.Mesh(new THREE.PlaneGeometry(0.9,2.2),glass);
      win.position.set(wx,4.8,wz);win.rotation.y=wx<0?-Math.PI/2:Math.PI/2;g.add(win);
    });
  });
  var door=new THREE.Mesh(new THREE.BoxGeometry(1.6,2.8,0.15),
    new THREE.MeshStandardMaterial({color:0x4a3220,roughness:0.9}));
  door.position.set(0,3.5,8.05);g.add(door);
  function cross(cx,cz,h,mat){
    var cg=new THREE.Group();cg.position.set(cx,2.2,cz);g.add(cg);
    var v=new THREE.Mesh(new THREE.BoxGeometry(0.28,h,0.28),mat);
    v.position.y=h/2;v.castShadow=true;cg.add(v);
    var hz=new THREE.Mesh(new THREE.BoxGeometry(h*0.55,0.28,0.28),mat);
    hz.position.y=h*0.74;hz.castShadow=true;cg.add(hz);
    return cg;
  }
  var crossMat=new THREE.MeshStandardMaterial({color:0x3c3430,roughness:0.85});
  cross(0,10.5,6.5,crossMat);cross(-3.4,10.2,4.6,crossMat);cross(3.4,10.2,4.6,crossMat);
  var towerCross=cross(0,6.4,2.2,crossMat);towerCross.position.y=13.9;
  addObbCollider(x,z,-0.9,4.2,7.5,9,"kaplica na Górzcu");
  /* stacje Drogi Krzyżowej schodzące wschodnim zboczem */
  for(var i=0;i<7;i++){
    var sx=x+26+i*22,sz=z+14+i*9;
    var st=new THREE.Group();
    st.position.set(sx,groundY(sx,sz),sz);st.rotation.y=-0.7;scene.add(st);
    var pillar=new THREE.Mesh(new THREE.BoxGeometry(0.9,2.3,0.7),stone);
    pillar.position.y=1.15;pillar.castShadow=true;st.add(pillar);
    var cap=new THREE.Mesh(new THREE.ConeGeometry(0.85,0.7,4),roofMat2);
    cap.rotation.y=Math.PI/4;cap.position.y=2.65;cap.castShadow=true;st.add(cap);
    var niche=new THREE.Mesh(new THREE.PlaneGeometry(0.55,0.8),
      new THREE.MeshStandardMaterial({color:0xe8dcc0,roughness:0.7,
        emissive:0xffe0b0,emissiveIntensity:0.25}));
    niche.position.set(0,1.55,0.36);st.add(niche);
    addCircCollider(sx,sz,0.7,2.6,"stacja Drogi Krzyżowej");
  }
  /* las na szczycie */
  var trunkMat=new THREE.MeshStandardMaterial({color:0x5a4230,roughness:1});
  var pineMat=new THREE.MeshStandardMaterial({color:0x2e4d26,roughness:1,flatShading:true});
  for(var t=0;t<46;t++){
    var ta=hash(t*1.73)*Math.PI*2,tr=24+hash(t*2.39)*85;
    var tx=x+Math.cos(ta)*tr,tz=z+Math.sin(ta)*tr*0.85;
    var th=7+hash(t*3.11)*6,ty=groundY(tx,tz);
    var trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.16,0.24,2.2,6),trunkMat);
    trunk.position.set(tx,ty+1.1,tz);scene.add(trunk);
    var crown=new THREE.Mesh(new THREE.ConeGeometry(th*0.30,th,8),pineMat);
    crown.position.set(tx,ty+1.8+th/2,tz);crown.castShadow=true;scene.add(crown);
  }
  landmarkSign("✝ Kalwaria · Górzec 445 m",x,26,z,"rgba(24,20,16,0.88)");
}
