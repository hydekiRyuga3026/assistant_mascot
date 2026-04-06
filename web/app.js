(function () {
  // -------------------------
  // WebSocket (estado)
  // -------------------------
  var wsUrl = "ws://" + window.location.host + "/ws";
  var ws = new WebSocket(wsUrl);

  var serverState = { x: 0, y: 0, z: 0, mode: "idle", float_enabled: false };

  // Cola simple por si se manda antes de que abra el WS
  var wsQueue = [];
  function wsSend(obj) {
    var s = JSON.stringify(obj);
    if (ws && ws.readyState === 1) ws.send(s);
    else wsQueue.push(s);
  }
  ws.onopen = function () {
    try {
      while (wsQueue.length) ws.send(wsQueue.shift());
    } catch (e) {}
  };

  ws.onmessage = function (ev) {
    try {
      var msg = JSON.parse(ev.data);
      if (msg.type === "state") serverState = msg.state;
    } catch (e) {}
  };

  // -------------------------
  // Scene / Camera / Renderer
  // -------------------------
  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf6efe2);
  scene.fog = new THREE.Fog(0xf6efe2, 10, 28);

  var camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 120);
  camera.position.set(0, 2.1, 6.2);

  var renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  document.body.appendChild(renderer.domElement);

  // -------------------------
  // OrbitControls (mouse: rotar/zoom)
  // -------------------------
  var controls = null;
  if (THREE.OrbitControls) {
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = true;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 1.15;     // ✅ más rápido (antes estaba "lento")
    controls.panSpeed = 0.85;
    controls.minDistance = 1.2;
    controls.maxDistance = 30.0;
    controls.target.set(0, 1.1, 0);
    controls.update();
  }

  // Zoom por teclas (ArrowUp/ArrowDown) sin dollyIn/dollyOut
  var keyState = { up: false, down: false, shift: false };
  window.addEventListener("keydown", function (e) {
    if (e.code === "ArrowUp") { keyState.up = true; e.preventDefault(); }
    if (e.code === "ArrowDown") { keyState.down = true; e.preventDefault(); }
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") keyState.shift = true;
  }, { passive: false });
  window.addEventListener("keyup", function (e) {
    if (e.code === "ArrowUp") keyState.up = false;
    if (e.code === "ArrowDown") keyState.down = false;
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") keyState.shift = false;
  });

  function zoomByKeys(dir, turbo) {
    // dir: +1 = acercar, -1 = alejar
    if (!controls) return;
    var baseStep = turbo ? 0.95 : 0.35; // ajusta a gusto
    var step = baseStep * dir;

    var v = camera.position.clone().sub(controls.target);
    var dist = v.length();

    var minD = (controls.minDistance != null) ? controls.minDistance : 0.25;
    var maxD = (controls.maxDistance != null) ? controls.maxDistance : 200;

    var newDist = Math.min(maxD, Math.max(minD, dist - step));
    if (dist > 1e-6) v.setLength(newDist);
    camera.position.copy(controls.target.clone().add(v));
    controls.update();
  }

  // -------------------------
  // Toon gradientMap (bandas)
  // -------------------------
  function makeToonGradientTexture() {
    var c = document.createElement("canvas");
    c.width = 256; c.height = 1;
    var ctx = c.getContext("2d");

    // 3 bandas: sombra / medio / luz
    ctx.fillStyle = "#2b2b2b"; ctx.fillRect(0,   0, 110, 1);
    ctx.fillStyle = "#8a8a8a"; ctx.fillRect(110, 0,  80, 1);
    ctx.fillStyle = "#ffffff"; ctx.fillRect(190, 0,  66, 1);

    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    return tex;
  }

  var toonGradient = makeToonGradientTexture();

  function toonMat(colorHex, opts) {
    opts = opts || {};
    var m = new THREE.MeshToonMaterial({
      color: colorHex,
      gradientMap: toonGradient
    });
    m.flatShading = true;

    if (opts.map) m.map = opts.map;
    if (opts.transparent) m.transparent = true;
    if (opts.opacity != null) m.opacity = opts.opacity;

    return m;
  }

  // -------------------------
  // Outline (SIN recursión)
  // -------------------------
  var outlineMat = new THREE.MeshBasicMaterial({
    color: 0x171717,
    side: THREE.BackSide
  });

  function addOutline(mesh, scale) {
    if (!mesh || !mesh.geometry) return;

    mesh.userData = mesh.userData || {};
    if (mesh.userData._hasOutline) return;      // ya tiene outline
    mesh.userData._hasOutline = true;

    scale = scale || 1.03;

    var ol = new THREE.Mesh(mesh.geometry, outlineMat);
    ol.name = "__outline";
    ol.userData = ol.userData || {};
    ol.userData._isOutline = true;

    ol.position.set(0, 0, 0);
    ol.rotation.set(0, 0, 0);
    ol.scale.set(scale, scale, scale);
    ol.renderOrder = (mesh.renderOrder || 0) - 1;

    mesh.add(ol);
  }

  function outlineGroup(root, scale) {
    scale = scale || 1.03;
    root.traverse(function (o) {
      if (!o || !o.isMesh) return;

      // saltar outlines
      if (o.name === "__outline") return;
      if (o.userData && o.userData._isOutline) return;
      if (o.material === outlineMat) return;

      // saltar transparentes (vidrio/papel)
      if (o.material && o.material.transparent) return;

      addOutline(o, scale);
    });
  }

  // -------------------------
  // Luces cálidas (anime)
  // -------------------------
  scene.add(new THREE.AmbientLight(0xffffff, 0.35));

  var hemi = new THREE.HemisphereLight(0xfff2d6, 0xbfd7ff, 0.85);
  scene.add(hemi);

  var sunDir = new THREE.DirectionalLight(0xfff2d0, 1.05);
  sunDir.position.set(0.8, 4.5, -6.0);
  scene.add(sunDir);

  var lamp1 = new THREE.PointLight(0xfff0d6, 0.70, 20);
  lamp1.position.set(1.2, 3.3, 0.3);
  scene.add(lamp1);

  var lamp2 = new THREE.PointLight(0xfff0d6, 0.55, 18);
  lamp2.position.set(-1.3, 3.0, -0.6);
  scene.add(lamp2);

  // -------------------------
  // Canvas textures (tatami/shoji/outside)
  // -------------------------
  function makeCanvasTexture(w, h, drawFn) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var ctx = c.getContext("2d");
    drawFn(ctx, w, h);
    var t = new THREE.CanvasTexture(c);
    t.needsUpdate = true;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  var tatamiTex = makeCanvasTexture(512, 512, function (ctx, w, h) {
    ctx.fillStyle = "#d8cfa6";
    ctx.fillRect(0, 0, w, h);

    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = "#b8ad82";
    ctx.lineWidth = 2;
    for (var i = -h; i < w + h; i += 10) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - h, h);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = "rgba(80,70,55,0.35)";
    ctx.fillRect(0, 0, w, 12);
    ctx.fillRect(0, h - 12, w, 12);
  });
  tatamiTex.repeat.set(2, 2);

  var shojiTex = makeCanvasTexture(512, 512, function (ctx, w, h) {
    ctx.fillStyle = "#f6f1e4";
    ctx.fillRect(0, 0, w, h);

    ctx.globalAlpha = 0.18;
    for (var i = 0; i < 70; i++) {
      var x = Math.random() * w;
      var y = Math.random() * h;
      var r = 8 + Math.random() * 18;
      ctx.beginPath();
      ctx.fillStyle = "rgba(220,210,190,0.35)";
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.strokeStyle = "rgba(80,70,55,0.35)";
    ctx.lineWidth = 4;
    var step = 64;
    for (var gx = 0; gx <= w; gx += step) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    }
    for (var gy = 0; gy <= h; gy += step) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }
  });

  var outsideTex = makeCanvasTexture(1024, 512, function (ctx, w, h) {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#bfe9ff");
    g.addColorStop(1, "#fff0d4");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    function cloud(cx, cy, s) {
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(cx, cy, 44*s, 24*s, 0, 0, Math.PI*2);
      ctx.ellipse(cx+38*s, cy-10*s, 36*s, 22*s, 0, 0, Math.PI*2);
      ctx.ellipse(cx-36*s, cy-8*s, 32*s, 20*s, 0, 0, Math.PI*2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    cloud(250, 120, 1.0);
    cloud(540, 90, 1.2);
    cloud(790, 140, 0.95);

    ctx.globalAlpha = 0.95;
    ctx.fillStyle = "#7fb58a";
    ctx.fillRect(0, h*0.68, w, h*0.32);

    ctx.fillStyle = "#5e9b74";
    for (var i = 0; i < 70; i++) {
      var x = (i / 70) * w;
      var hh = 40 + Math.random() * 70;
      ctx.beginPath();
      ctx.moveTo(x, h*0.68);
      ctx.quadraticCurveTo(x+10, h*0.68-hh, x+20, h*0.68);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  });

  // -------------------------
  // Casa (japonés toon)
  // -------------------------
  var floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), toonMat(0xc59a6b));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  var wallMat = toonMat(0xf3efe6);

  var backWall = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), wallMat);
  backWall.position.set(0, 2, -4); scene.add(backWall);

  var leftWall = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), wallMat);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-4, 2, 0); scene.add(leftWall);

  var rightWall = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), wallMat);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.set(4, 2, 0); scene.add(rightWall);

  var ceiling = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), toonMat(0xf9f6ef));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, 4, 0); scene.add(ceiling);

  // tatami
  var tatami = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 3.2),
    toonMat(0xffffff, { map: tatamiTex })
  );
  tatami.rotation.x = -Math.PI / 2;
  tatami.position.set(0, 0.02, -0.6);
  scene.add(tatami);

  // -------------------------
  // Ventana shoji + exterior + nubes 3D
  // -------------------------
  function addShojiWindow() {
    var frameMat = toonMat(0x6b4f34);
    var winW = 5.8;
    var winH = 2.2;
    var frameT = 0.12;
    var z = -3.97;

    var outside = new THREE.Mesh(
      new THREE.PlaneGeometry(winW - 0.2, winH - 0.2),
      new THREE.MeshBasicMaterial({ map: outsideTex })
    );
    outside.position.set(0, 2.0, -4.22);
    scene.add(outside);

    function frameBox(w, h, d, x, y, zz) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat);
      m.position.set(x, y, zz);
      scene.add(m);
      addOutline(m, 1.02);
      return m;
    }

    frameBox(winW, frameT, 0.10, 0, 2.0 + winH/2, z);
    frameBox(winW, frameT, 0.10, 0, 2.0 - winH/2, z);
    frameBox(frameT, winH, 0.10, -winW/2, 2.0, z);
    frameBox(frameT, winH, 0.10,  winW/2, 2.0, z);

    var paper = toonMat(0xffffff, { map: shojiTex, transparent: true, opacity: 0.72 });
    var panelW = 1.6;
    var panelH = winH - frameT*2;

    var pL = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), paper);
    pL.position.set(-1.8, 2.0, z + 0.02); scene.add(pL);

    var pR = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), paper);
    pR.position.set( 1.8, 2.0, z + 0.02); scene.add(pR);

    function cloud3d(x, y, zc, s) {
      var g = new THREE.Group();
      var m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 });
      var a = new THREE.Mesh(new THREE.SphereGeometry(0.12*s, 12, 12), m);
      var b = new THREE.Mesh(new THREE.SphereGeometry(0.16*s, 12, 12), m);
      var c = new THREE.Mesh(new THREE.SphereGeometry(0.13*s, 12, 12), m);
      a.position.set(-0.14*s, 0, 0);
      b.position.set(0, 0.04*s, 0);
      c.position.set(0.16*s, -0.01*s, 0);
      g.add(a); g.add(b); g.add(c);
      g.position.set(x, y, zc);
      scene.add(g);
      return g;
    }

    var clouds = [];
    clouds.push(cloud3d(-1.4, 2.9, -4.18, 1.4));
    clouds.push(cloud3d(-0.2, 2.55, -4.18, 1.1));
    clouds.push(cloud3d(0.9, 2.7, -4.18, 1.2));

    return { clouds: clouds };
  }

  var outsideFX = addShojiWindow();

  // -------------------------
  // Muebles (toon + outline)
  // -------------------------
  function addJapaneseFurniture() {
    var g = new THREE.Group();

    var tableTop = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.10, 1.1), toonMat(0xc48f5a));
    tableTop.position.set(-0.4, 0.36, -0.7);
    g.add(tableTop);

    var legMat = toonMat(0x7a5538);
    var lx = [-1.15, 0.35, -1.15, 0.35];
    var lz = [-1.15, -1.15, -0.25, -0.25];
    for (var i = 0; i < 4; i++) {
      var leg = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.34, 0.10), legMat);
      leg.position.set(lx[i], 0.17, lz[i]);
      g.add(leg);
    }

    scene.add(g);
    outlineGroup(g, 1.03);
  }

  addJapaneseFurniture();

  // -------------------------
  // Avatar (placeholder / GLB)
  // -------------------------
  function makePlaceholder() {
    var g = new THREE.Group();
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.1, 16), toonMat(0x3f63ff));
    body.position.y = 0.7; g.add(body);

    var head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 16), toonMat(0xaad4ff));
    head.position.y = 1.35; g.add(head);

    outlineGroup(g, 1.04);
    return g;
  }

  var avatar = null;
  function usePlaceholder() { avatar = makePlaceholder(); scene.add(avatar); }

  try {
    var loader = new THREE.GLTFLoader();
    loader.load(
      "./assets/avatar.glb",
      function (gltf) {
        avatar = gltf.scene;
        avatar.position.set(0, 0, 0);
        scene.add(avatar);
        outlineGroup(avatar, 1.02);
      },
      undefined,
      function () { usePlaceholder(); }
    );
  } catch (e) {
    usePlaceholder();
  }

  // -------------------------
  // Movimiento (click piso) + caminar random continuo
  // -------------------------
  var raycaster = new THREE.Raycaster();
  var pointer = new THREE.Vector2();

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function setMode(mode) { wsSend({ type: "set_mode", mode: mode }); }
  function setTarget(x, z) { wsSend({ type: "set_target", x: x, z: z }); }

  function goTo(x, z) {
    setTarget(x, z);
    setMode("walk"); // ✅ asegura que el server camine
  }

  function onPointer(e) {
    var rect = renderer.domElement.getBoundingClientRect();
    var clientX = e.touches ? e.touches[0].clientX : e.clientX;
    var clientY = e.touches ? e.touches[0].clientY : e.clientY;

    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -(((clientY - rect.top) / rect.height) * 2 - 1);

    raycaster.setFromCamera(pointer, camera);
    var hits = raycaster.intersectObject(floor);
    if (hits.length) {
      var p = hits[0].point;
      goTo(clamp(p.x, -3.2, 3.2), clamp(p.z, -3.2, 3.2));
    }
  }

  window.addEventListener("click", onPointer, { passive: true });
  window.addEventListener("touchstart", onPointer, { passive: true });

  // UI
  document.getElementById("idleBtn").onclick = function () { randomWalk.enabled = false; setMode("idle"); };
  document.getElementById("walkBtn").onclick = function () { randomWalk.enabled = !randomWalk.enabled; if (randomWalk.enabled) randomWalk.pickNow = true; };
  document.getElementById("floatBtn").onclick = function () { wsSend({ type: "toggle_float" }); };

  // Random walk: elige un nuevo objetivo cada X segundos o si llega al objetivo
  var randomWalk = {
    enabled: false,
    pickNow: false,
    t: 0,
    next: 1.5,
    lastTarget: new THREE.Vector3(0, 0, 0)
  };

  function pickRandomTarget() {
    // dentro de un rectángulo "seguro"
    var x = (Math.random() * 5.6 - 2.8);
    var z = (Math.random() * 5.6 - 2.8);
    randomWalk.lastTarget.set(x, 0, z);
    goTo(x, z);
    // próximo cambio: 3–7s (aleatorio)
    randomWalk.next = 3.0 + Math.random() * 4.0;
    randomWalk.t = 0;
  }

  // -------------------------
  // Loop
  // -------------------------
  var clock = new THREE.Clock();
  var floatPhase = 0;
  var cloudPhase = 0;

  function animate() {
    requestAnimationFrame(animate);
    var dt = clock.getDelta();
    if (dt > 0.05) dt = 0.05;

    // zoom por teclas (si mantiene presionado)
    if (keyState.up) zoomByKeys(+1, keyState.shift);
    if (keyState.down) zoomByKeys(-1, keyState.shift);

    cloudPhase += dt;
    if (outsideFX && outsideFX.clouds) {
      for (var i = 0; i < outsideFX.clouds.length; i++) {
        outsideFX.clouds[i].position.x += Math.sin(cloudPhase * 0.25 + i) * 0.0006;
      }
    }

    // random walk: si está activo, elegir objetivos periódicamente
    randomWalk.t += dt;
    if (randomWalk.enabled) {
      // si pidieron arrancar ahora
      if (randomWalk.pickNow) {
        randomWalk.pickNow = false;
        pickRandomTarget();
      } else {
        // si llegó cerca del objetivo o pasó el tiempo
        var dx = serverState.x - randomWalk.lastTarget.x;
        var dz = serverState.z - randomWalk.lastTarget.z;
        var near = (dx*dx + dz*dz) < (0.25*0.25);
        if (near || randomWalk.t >= randomWalk.next) pickRandomTarget();
      }
    }

    if (avatar) {
      var desired = new THREE.Vector3(serverState.x, 0, serverState.z);
      var pos = avatar.position;
      var to = desired.clone().sub(pos);
      var dist = to.length();

      if (serverState.mode === "walk" && dist > 0.05) {
        var angle = Math.atan2(to.x, to.z);
        // giro suave
        var cur = avatar.rotation.y;
        var dAng = angle - cur;
        while (dAng > Math.PI) dAng -= Math.PI * 2;
        while (dAng < -Math.PI) dAng += Math.PI * 2;
        avatar.rotation.y = cur + dAng * Math.min(1, dt * 10.0);

        var speed = 1.2;
        var step = Math.min(dist, speed * dt);
        to.normalize().multiplyScalar(step);
        pos.add(to);
      }

      if (serverState.float_enabled || serverState.mode === "float") {
        floatPhase += dt;
        avatar.position.y = 0.15 + Math.sin(floatPhase * 2.0) * 0.08;
      } else {
        avatar.position.y = 0;
      }
    }

    if (controls) controls.update();
    renderer.render(scene, camera);
  }
  animate();

  window.addEventListener("resize", function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
})();