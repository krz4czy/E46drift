"use strict";
/* =====================================================================
   E46 RWD PHYSICS ENGINE — model rowerowy (bicycle model) z prawdziwym
   tylnym napędem:
   - napęd TYLKO na tył, koło przyczepności (friction circle) z tyłu:
     gaz w zakręcie zjada przyczepność boczną tylnej osi => nadsterowność,
     odpuszczenie gazu oddaje grip => auto się prostuje (z kontrą),
   - opony przód/tył: krzywa przyczepności (sztywność skrętna, szczyt,
     łagodny spadek za szczytem), wrażliwość na obciążenie,
   - przeniesienie masy: wzdłużne (gaz/hamulec) i boczne (zakręt),
   - dyferencjał: otwarty ogranicza napęd do koła z mniejszym obciążeniem,
     blokada (drift spec) spina koła przy ręcznym / poślizgu / pełnym gazie,
   - ręczny blokuje tylne koła (grip boczny tyłu spada do ~22%),
   - kontra kierownicą działa przez przednie opony, nie przez asystę,
   - grawitacja na stoku (env.gradX/gradZ), odciążenie na garbie (env.load),
   - poślizg kół napędowych (wheelspin) przy ruszaniu i w drifcie.
   Układ: heading rośnie = skręt w lewo; f=(sin h, cos h) przód,
   l=(cos h, -sin h) lewa strona auta. steer>0 = koła w lewo.
   Czysty JS bez DOM — testowalny w Node (tools/test-physics.js).
   ===================================================================== */
(function (global) {
  var clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var smooth = function (a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  var CFG = {
    mass: 1350,          /* kg, E46 coupé z kierowcą */
    Iz: 2600,            /* moment bezwładności yaw kg·m² */
    a: 1.42,             /* środek masy -> przednia oś (rozstaw 2.72, ~47/53) */
    b: 1.30,             /* środek masy -> tylna oś */
    hCG: 0.52,           /* wysokość środka masy */
    track: 1.50,
    wheelR: 0.335,
    muF: 1.16,           /* przyczepność przodu (suchy asfalt) */
    muR: 1.24,           /* tył trzyma mocniej niż przód: auto jest
                            przewidywalne i podsterowne na granicy,
                            drift robi dopiero ręczny / celowa kontra */
    stiffF: 62000,       /* sztywność skrętna przedniej osi N/rad */
    stiffR: 86000,
    g: 9.81
  };

  function createState(x, z, heading) {
    return {
      x: x || 0, z: z || 0, heading: heading || 0,
      vx: 0, vz: 0, yawRate: 0, steer: 0,
      vF: 0, vL: 0, speed: 0, slipAngle: 0, drifting: false,
      ax: 0, ay: 0, loadF: 0.47, loadR: 0.53, diffLock: 0,
      rearSlip: 0, wheelSpinF: 0, wheelSpinR: 0,
      alphaF: 0, alphaR: 0, fyF: 0, fyR: 0, fxR: 0,
      _axS: 0, _ayS: 0
    };
  }

  /* Krzywa opony: siła boczna osi. Szczyt przy alphaPeak, za szczytem
     łagodny spadek (opona "puszcza", ale nie jak lód). */
  function tireForce(alpha, stiff, muFz) {
    if (muFz <= 1) return 0;
    var f = muFz * Math.tanh(stiff * alpha / muFz);
    var over = smooth(0.16, 0.55, Math.abs(alpha));
    return f * (1 - 0.07 * over);
  }

  /* env: {mu (mnożnik nawierzchni 0..1.1), gradX, gradZ (nachylenie terenu
     dh/dx, dh/dz w jednostkach gry), gradeFactor, load (0..1.2 odciążenie
     na garbie), offRoad (0/1), driveForce (N, żądana siła napędowa tyłu,
     ujemna = wsteczny), brakeForce (N >=0), engineBrake (N >=0 hamowanie
     silnikiem na tylnej osi)} */
  function step(s, input, dt, env) {
    if (dt <= 0) return s;
    var n = Math.max(1, Math.ceil(dt / (1 / 240)));
    var h = dt / n;
    for (var i = 0; i < n; i++) stepOnce(s, input, h, env);
    return s;
  }

  function stepOnce(s, input, dt, env) {
    var C = CFG, L = C.a + C.b;
    var fx = Math.sin(s.heading), fz = Math.cos(s.heading);
    var lx = fz, lz = -fx; /* lewa strona */
    var vF = s.vx * fx + s.vz * fz;
    var vL = s.vx * lx + s.vz * lz;
    var speed = Math.hypot(s.vx, s.vz);
    s.vF = vF; s.vL = vL; s.speed = speed;

    /* --- kierownica: duży skręt na parkingu, proporcjonalnie mały przy
       prędkości. Pełne wychylenie klawisza przy 90 km/h to łagodny łuk,
       nie obrót — kąt kół spada mniej więcej jak 1/v^1,35. --- */
    var maxSteer = 0.62 / (1 + Math.pow(Math.abs(vF) / 9.5, 1.35));
    var steerTarget = clamp(input.steer, -1, 1) * maxSteer;
    var steerRate = Math.abs(steerTarget) > Math.abs(s.steer) ? 2.7 : 5.2;
    if (input.steer !== 0 && Math.sign(input.steer) !== Math.sign(s.steer)) steerRate = 6.0; /* kontra */
    s.steer += clamp(steerTarget - s.steer, -steerRate * dt, steerRate * dt);

    /* --- obciążenia osi z przeniesieniem masy (poprzedni krok) --- */
    var load = env.load === undefined ? 1 : clamp(env.load, 0, 1.25);
    var W = C.mass * C.g * load;
    var fzF = W * (C.b - s._axS * C.hCG / C.g) / L;
    var fzR = W * (C.a + s._axS * C.hCG / C.g) / L;
    fzF = clamp(fzF, W * 0.12, W * 0.85);
    fzR = clamp(fzR, W * 0.10, W * 0.88);
    s.loadF = fzF / (C.mass * C.g);
    s.loadR = fzR / (C.mass * C.g);
    /* boczne przeniesienie masy zjada przyczepność osi (load sensitivity) */
    var latSens = 1 - 0.08 * clamp(Math.abs(s._ayS) / C.g, 0, 1.2);
    var mu = env.mu === undefined ? 1 : env.mu;
    var muFzF = C.muF * mu * fzF * latSens;
    var muFzR = C.muR * mu * fzR * latSens;

    /* --- kąty poślizgu opon --- */
    var denom = Math.max(Math.abs(vF), 2.2);
    var dirSign = vF < -0.3 ? -1 : 1;
    var vLf = vL + s.yawRate * C.a;
    var vLr = vL - s.yawRate * C.b;
    var alphaF = s.steer * dirSign - Math.atan2(vLf, denom);
    var alphaR = -Math.atan2(vLr, denom);
    s.alphaF = alphaF; s.alphaR = alphaR;

    var slip = speed > 3 ? Math.atan2(vL, Math.abs(vF)) * dirSign : 0;
    s.slipAngle = slip;
    s.drifting = Math.abs(slip) > 0.17 && speed > 8;

    /* kontra: koła skręcone przeciwnie do poślizgu = kierowca łapie auto,
       przód trzyma odrobinę mocniej (waga na przedniej osi w poślizgu) */
    var counter = (s.steer * slip < -0.02) ? 1.10 : 1.0;
    var fyF = tireForce(alphaF, C.stiffF, muFzF * counter);
    var fyR = tireForce(alphaR, C.stiffR, muFzR);

    /* --- siły wzdłużne --- */
    var drive = env.driveForce || 0;
    var brake = Math.max(0, env.brakeForce || 0);
    var engBrake = Math.max(0, env.engineBrake || 0);
    var fxF = 0, fxR = 0;
    if (brake > 0 && Math.abs(vF) > 0.05) {
      /* hamulce: 65% przód, 35% tył (jak w prawdziwym aucie) */
      fxF -= Math.sign(vF) * brake * 0.65;
      fxR -= Math.sign(vF) * brake * 0.35;
    }
    if (engBrake > 0 && vF > 0.3) fxR -= engBrake; /* hamowanie silnikiem = tylko tył (RWD) */

    /* dyferencjał: otwarty = napęd ograniczony lżejszym kołem przy
       bocznym przeniesieniu masy; blokada spina przy ręcznym, poślizgu
       albo pełnym gazie — wtedy oba koła ciągną i tył zrywa równo */
    var latTransfer = clamp(Math.abs(s._ayS) * C.hCG / (C.g * C.track), 0, 0.5);
    var wantLock = (input.hand || Math.abs(slip) > 0.22) ? 1 : 0;
    s.diffLock += (wantLock - s.diffLock) * Math.min(1, dt * (wantLock ? 9 : 2.2));
    var diffCap = lerp(1 - latTransfer * 1.15, 1, s.diffLock);
    /* kontrola trakcji: gaz w zakręcie nie zjada całej przyczepności
       bocznej tyłu (auto nie myszkuje i nie obraca się od samego gazu);
       ręczny i głęboki poślizg wyłączają limit — drift dalej możliwy */
    /* napęd zależny od auta: RWD (BMW/taxi/radiowóz/ciężarowe),
       FWD (Golf/Octavia/Astra/Corolla/van/dostawczak), AWD (SUV) */
    var axle = env.driveAxle || "rwd";
    var shareF = axle === "fwd" ? 1 : axle === "awd" ? 0.45 : 0;
    if (drive > 0 && !input.hand && Math.abs(slip) < 0.20) {
      var tcCapR = muFzR * (Math.abs(s.steer) > 0.03 ? 0.62 : 0.86);
      var tcCapF = muFzF * (Math.abs(s.steer) > 0.03 ? 0.66 : 0.88);
      var tcCap = shareF >= 1 ? tcCapF : shareF <= 0 ? tcCapR :
        Math.min(tcCapR / (1 - shareF), tcCapF / shareF);
      drive = Math.min(drive, tcCap);
    }
    fxF += drive * shareF * diffCap;
    fxR += drive * (1 - shareF) * diffCap;

    /* ręczny: blokuje tylne koła — siła hamująca + załamanie gripu bocznego */
    if (input.hand) {
      if (Math.abs(vF) > 0.05) fxR -= Math.sign(vF) * 4700;
      fyR *= 0.30;
    }

    /* --- koło przyczepności: suma sił osi nie przekracza mu*Fz.
       To jest serce RWD: gaz (fxR) zjada budżet tyłu, fyR spada,
       tył wyjeżdża. Odpuszczenie gazu oddaje fyR i auto prostuje. --- */
    var rearSlipDemand = 0;
    var magR = Math.hypot(fxR, fyR);
    if (magR > muFzR && magR > 0) {
      var scaleR = muFzR / magR;
      rearSlipDemand = clamp((magR - muFzR) / Math.max(muFzR, 1), 0, 1.6);
      fxR *= scaleR; fyR *= scaleR;
    }
    var magF = Math.hypot(fxF, fyF);
    if (magF > muFzF * counter && magF > 0) {
      var scaleF = muFzF * counter / magF;
      fxF *= scaleF; fyF *= scaleF;
    }
    s.fyF = fyF; s.fyR = fyR; s.fxR = fxR;

    /* poślizg kół napędowych (wheelspin): nadmiar siły napędowej kręci
       kołami szybciej niż jedzie auto — pisk przy ruszaniu, dym w drifcie */
    var driveSlip = (drive !== 0 && rearSlipDemand > 0.02) ? rearSlipDemand : 0;
    if (input.hand && Math.abs(vF) > 2) driveSlip = Math.max(driveSlip, 0.55); /* zablokowane koła ślizgają się */
    s.rearSlip += (driveSlip - s.rearSlip) * Math.min(1, dt * 10);
    s.wheelSpinF += vF / C.wheelR * dt;
    var rearWheelV = input.hand ? vF * 0.12 : vF + Math.sign(drive || vF || 1) * s.rearSlip * 9;
    s.wheelSpinR += rearWheelV / C.wheelR * dt;

    /* --- równania ruchu --- */
    var ax = (fxF + fxR) / C.mass;
    var ay = (fyF + fyR) / C.mass;
    /* opory: toczenia + powietrza + poza drogą */
    var off = clamp(env.offRoad || 0, 0, 1); /* 0 asfalt, ~0,35 szuter, 1 trawa */
    ax -= vF * (0.012 + Math.abs(vF) * 0.00045 + off * 0.055);
    ax -= Math.sign(vF) * Math.min(Math.abs(vF) / Math.max(dt, 1e-4), 0.14 + off * 0.9);
    ay -= vL * (0.012 + off * 0.30);

    var yawAcc = (C.a * fyF - C.b * fyR) / C.Iz;
    /* tłumik yaw: mocny przy normalnej jeździe (auto jedzie tam, gdzie
       patrzy kierownica, i samo wraca do prostej), słabnie w głębokim
       poślizgu, żeby ręczny dalej pozwalał na kontrolowany drift */
    var yawDamp = lerp(1.15, 0.22, smooth(0.10, 0.34, Math.abs(slip)));
    if (input.hand) yawDamp *= 0.45;
    yawAcc -= s.yawRate * yawDamp;
    /* stabilizacja toru: prędkość boczna gaśnie szybko poza poślizgiem */
    if (!input.hand && Math.abs(slip) < 0.16) ay -= vL * 1.35 * (1 - Math.abs(slip) / 0.16);
    /* miękki ogranicznik prędkości obrotu: drift tak, bączek nie. */
    var yawCap = 0.82;
    if (Math.abs(s.yawRate) > yawCap) yawAcc -= (s.yawRate - Math.sign(s.yawRate) * yawCap) * 4.5;
    /* przy małej prędkości model opon jest sztywny numerycznie —
       blend do kinematyki rowerowej (parking, manewry) */
    var kinW = 1 - smooth(1.2, 4.5, speed);
    if (kinW > 0) {
      var kinYaw = vF / L * Math.tan(s.steer);
      yawAcc = lerp(yawAcc, (kinYaw - s.yawRate) * 9, kinW * 0.85);
      ay = lerp(ay, -vL * 6, kinW * 0.7);
    }

    /* grawitacja na stoku: auto stacza się w dół, podjazd zjada moc,
       poprzeczne nachylenie ściąga bokiem */
    var gf = (env.gradeFactor === undefined ? 0.72 : env.gradeFactor) * C.g;
    var gravX = -(env.gradX || 0) * gf;
    var gravZ = -(env.gradZ || 0) * gf;

    s.yawRate += yawAcc * dt;
    s.heading += s.yawRate * dt;
    /* siły w układzie auta -> świat (prędkość światowa, bez sztuczek) */
    var accX = fx * ax + lx * ay + gravX;
    var accZ = fz * ax + lz * ay + gravZ;
    s.vx += accX * dt;
    s.vz += accZ * dt;
    s.x += s.vx * dt;
    s.z += s.vz * dt;

    /* postój: hamulec/ręczny trzyma auto na stoku, bez gazu auto
       nie pełznie samo na płaskim */
    var sp2 = Math.hypot(s.vx, s.vz);
    if (sp2 < 0.22 && (brake > 0 || input.hand) && Math.abs(drive) < 400) {
      var hold = input.hand ? 5400 : brake;
      if (Math.hypot(gravX, gravZ) * C.mass < hold * 0.92) { s.vx = 0; s.vz = 0; s.yawRate *= 0.6; }
    } else if (sp2 < 0.06 && Math.abs(drive) < 200 && Math.hypot(gravX, gravZ) < 0.25) {
      s.vx = 0; s.vz = 0;
    }

    s._axS += (ax - s._axS) * Math.min(1, dt * 7);
    s._ayS += (ay - s._ayS) * Math.min(1, dt * 7);
    s.ax = s._axS; s.ay = s._ayS;
  }

  var api = { CFG: CFG, createState: createState, step: step, tireForce: tireForce };
  global.CarPhysics = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
