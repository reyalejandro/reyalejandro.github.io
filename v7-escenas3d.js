// Gráficos en 3D (pedido del dueño: «mejorar la calidad de los gráficos, pasarlos de vectores 2D a objetos 3D»). Tres escenas
// con el mismo motor: arquitectura de la tienda (E250 vista explosionada + E376 vínculo causal), la carrera por la última
// unidad y el pipeline de Tsoft. Modelos con luz y material, cámara casi isométrica que se gira arrastrando y se mece con
// el mouse, y etiquetas HTML que siguen a cada modelo. Si no hay WebGL, queda el dibujo isométrico de antes.
// Arreglos de la skill: dibuja sólo si la escena se ve y algo cambió, DPR limitado, pausa con la pestaña oculta, contexto
// recuperable y estado final quieto con movimiento reducido.
const raiz = document.documentElement;
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches || raiz.dataset.movimiento === 'off';
const cajas = [...document.querySelectorAll('[data-escena]')];
if (cajas.length) try {
  const THREE = await import('three');
  const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
  const { RoundedBoxGeometry } = await import('three/addons/geometries/RoundedBoxGeometry.js');
  const suave = x => 1 - (1 - x) ** 3, sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const caja3 = (w, h, d, r = .08) => new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
  // Paleta: la del sitio (azules oscuros con laca, azul eléctrico, cromo y LED verde)
  const M = {
    cuerpo: () => new THREE.MeshPhysicalMaterial({ color: 0x1f2858, roughness: .32, metalness: .25, clearcoat: .8, clearcoatRoughness: .2 }),
    tapa: () => new THREE.MeshPhysicalMaterial({ color: 0x34428c, roughness: .3, metalness: .2, clearcoat: .8 }),
    azul: () => new THREE.MeshPhysicalMaterial({ color: 0x2d5bff, roughness: .25, metalness: .3, clearcoat: 1, emissive: 0x1b3ad1, emissiveIntensity: .25 }),
    cromo: () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: .1, envMapIntensity: 1.8 }),
    led: c => new THREE.MeshBasicMaterial({ color: c ?? 0x7dffb8, toneMapped: false }),
    carton: () => new THREE.MeshStandardMaterial({ color: 0xc9a36b, roughness: .85 }),
    cinta: () => new THREE.MeshStandardMaterial({ color: 0xf2e4c8, roughness: .6 }),
  };
  const lienzoTex = (w, h, dibujar) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData.repintar = () => { dibujar(c.getContext('2d'), w, h); t.needsUpdate = true; }; t.userData.repintar(); return t; };

  // Cada escena arma su renderer y su entorno recién cuando su sección se acerca a la vista (antes se armaban las tres al
  // cargar). Se observa la sección y no la caja: dos escenas viven en slides corridas de costado.
  function motor(caja, armar) {
    new IntersectionObserver(([e], io) => {
      if (!e.isIntersecting) return; io.disconnect();
      try { armarMotor(caja, armar); } catch (err) { console.warn('Escena 3D no disponible:', err); }
    }, { rootMargin: '900px 0px' }).observe(caja.closest('section') || caja);
  }
  function armarMotor(caja, armar) {
    const canvas = caja.querySelector('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15; renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
    scene.add(new THREE.HemisphereLight(0xbfd0ff, 0x0a0f2a, .9));
    const sol = new THREE.DirectionalLight(0xffffff, 1.6); sol.position.set(-5, 9, 6); scene.add(sol);
    const azul = new THREE.PointLight(0x2d5bff, 18, 18); azul.position.set(3, 2.5, 4); scene.add(azul);
    const camera = new THREE.PerspectiveCamera(30, 1, .1, 100);
    const mundo = new THREE.Group(); scene.add(mundo);
    const suelo = new THREE.GridHelper(16, 16, 0x3a4a9a, 0x1b2350); suelo.material.transparent = true; suelo.material.opacity = .35; mundo.add(suelo);
    const escena = armar({ mundo, caja });
    if (escena.fov) camera.fov = escena.fov; // la vista del pipeline, en primera persona, pide un ángulo más abierto
    const etiquetas = [...caja.querySelectorAll('[data-ancla]')].map(el => ({ el, ancla: escena.anclas[el.dataset.ancla] })).filter(e => e.ancla);
    let yaw = escena.yaw ?? -.62, pitch = escena.pitch ?? .62, metaYaw = yaw, extra = 0, mx = 0, my = 0, radio = escena.radio ?? 11, dist = 0;
    let sucio = true, enVista = false, corriendo = false, arr = null, antes = performance.now();
    // Encuadre (pedido del dueño, 25/11: «se corta la imagen»): en las escenas que se giran, para cada ángulo del giro se
    // calcula cuánto tiene que alejarse la cámara para que todos los modelos entren en el cuadro (con el leve movimiento del
    // mouse). La vista de siempre queda grande y la cámara sólo se aleja cuando el giro lo pide.
    const MIRA = escena.mira ?? new THREE.Vector3(0, .6, 0), puntos = [], cam2 = new THREE.PerspectiveCamera(), w3 = new THREE.Vector3();
    if (escena.encuadrar) {
      mundo.updateMatrixWorld(true);
      // Vértices reales de los modelos (las cajas que los envuelven agrandaban de más lo que había que encuadrar), salteados
      mundo.children.filter(o => o !== suelo && !o.isGridHelper && o.visible).forEach(o => o.traverse(m => {
        const pos = m.isMesh && m.visible && m.geometry.attributes.position; if (!pos) return;
        const paso = Math.max(1, Math.floor(pos.count / 60));
        for (let i = 0; i < pos.count; i += paso) puntos.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
      }));
    }
    const GIROS = 36, radios = [];
    const cabe = (r, yw) => {
      for (const dp of [-.08, .08]) {
        const pt = (escena.pitch ?? .62) + dp;
        cam2.position.set(Math.sin(yw) * Math.cos(pt) * r, Math.sin(pt) * r, Math.cos(yw) * Math.cos(pt) * r).add(MIRA); cam2.lookAt(MIRA); cam2.updateMatrixWorld();
        for (const q of puntos) { w3.copy(q).project(cam2); if (Math.abs(w3.x) > .95 || Math.abs(w3.y) > .9) return false; }
      }
      return true;
    };
    // Cada ángulo se calcula recién cuando la cámara pasa por ahí (calcular la tabla entera al cargar sumaba ~250 ms)
    const radioEn = a => {
      if (radios[a] === undefined) {
        const yw = a / GIROS * Math.PI * 2; let lo = radio, hi = radio * 3;
        if (cabe(lo, yw)) hi = lo; else for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (cabe(m, yw)) hi = m; else lo = m; }
        radios[a] = hi;
      }
      return radios[a];
    };
    const medir = () => {
      const w = caja.clientWidth, h = caja.clientHeight; if (!w || !h) return;
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, innerWidth < 760 ? 1.25 : 1.5)); renderer.setSize(w, h, false); camera.aspect = w / h;
      // Con encuadre, la distancia la decide el encuadre (el alejamiento fijo para pantallas angostas dejaba el modelo chico)
      radio = (escena.radio ?? 11) * (puntos.length ? 1 : Math.max(1, 1.45 / camera.aspect) * (innerWidth < 700 ? 1.3 : 1)); camera.updateProjectionMatrix();
      if (puntos.length) { cam2.fov = camera.fov; cam2.aspect = camera.aspect; cam2.updateProjectionMatrix(); radios.length = 0; }
      etiquetas.forEach(e => { e.medio = undefined; }); sucio = true;
    };
    new ResizeObserver(medir).observe(caja); medir(); document.addEventListener('idioma', () => { etiquetas.forEach(e => { e.medio = undefined; }); sucio = true; });
    caja.addEventListener('pointermove', e => { const r = caja.getBoundingClientRect(); mx = (e.clientX - r.left) / r.width * 2 - 1; my = (e.clientY - r.top) / r.height * 2 - 1; if (arr) { extra = arr.extra + (e.clientX - arr.x) * .008; } sucio = true; arrancar(); });
    caja.addEventListener('pointerleave', () => { mx = my = 0; arrancar(); });
    caja.addEventListener('pointerdown', e => { if (e.button || e.target.closest('button')) return; arr = { x: e.clientX, extra }; caja.setPointerCapture(e.pointerId); caja.toggleAttribute('data-arrastrando', true); });
    const soltar = () => { arr = null; caja.removeAttribute('data-arrastrando'); };
    caja.addEventListener('pointerup', soltar); caja.addEventListener('pointercancel', soltar);
    const v = new THREE.Vector3();
    function ubicarEtiquetas() {
      const w = caja.clientWidth, h = caja.clientHeight;
      for (const e of etiquetas) {
        const { el, ancla } = e;
        (ancla.isVector3 ? v.copy(ancla) : ancla.getWorldPosition(v)).project(camera);
        // Que la etiqueta no se salga por los costados de la escena (en el celular se cortaban las de las puntas)
        e.medio ??= el.offsetWidth / 2 + 4;
        const x = Math.min(w - e.medio, Math.max(e.medio, (v.x + 1) / 2 * w));
        el.style.setProperty('--x', x.toFixed(1) + 'px'); el.style.setProperty('--y', ((1 - v.y) / 2 * h).toFixed(1) + 'px');
      }
    }
    function cuadro(ahora) {
      if (!enVista || document.hidden) { corriendo = false; return; }
      const dt = Math.min(.05, (ahora - antes) / 1000); antes = ahora;
      const q = quieto(), k = q ? 1 : .08;
      metaYaw = (escena.yaw ?? -.62) + extra + (q ? 0 : mx * .18);
      const metaPitch = (escena.pitch ?? .62) + (q ? 0 : -my * .08);
      const dy = metaYaw - yaw, dp = metaPitch - pitch; yaw += dy * k; pitch += dp * k;
      // Distancia: la del ángulo actual según la tabla del encuadre (interpolada), alcanzada con suavidad
      let metaDist = radio;
      if (puntos.length) { const f = ((yaw / (Math.PI * 2)) % 1 + 1) % 1 * GIROS, i = Math.floor(f) % GIROS, r0 = radioEn(i); metaDist = r0 + (radioEn((i + 1) % GIROS) - r0) * (f - Math.floor(f)); }
      const dd = metaDist - dist; dist = dist && !q ? dist + dd * .1 : metaDist;
      camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist).add(MIRA);
      camera.lookAt(MIRA);
      const anima = escena.tic ? escena.tic(ahora, dt, q) : false;
      if (sucio || anima || Math.abs(dy) + Math.abs(dp) + Math.abs(dd) * .01 > 1e-4) { renderer.render(scene, camera); ubicarEtiquetas(); sucio = false; }
      requestAnimationFrame(cuadro);
    }
    function arrancar() { if (corriendo || !enVista) return; corriendo = true; antes = performance.now(); requestAnimationFrame(cuadro); }
    new IntersectionObserver(([e]) => { enVista = e.isIntersecting; if (enVista) { sucio = true; arrancar(); } }, { rootMargin: '80px' }).observe(caja);
    document.addEventListener('visibilitychange', arrancar);
    escena.despertar = () => { sucio = true; arrancar(); };
    // Tocar un modelo es como tocar su etiqueta
    if (escena.tocables) {
      const rayo = new THREE.Raycaster(), p2 = new THREE.Vector2();
      caja.addEventListener('click', e => {
        if (e.target.closest('button')) return;
        const r = caja.getBoundingClientRect(); p2.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); rayo.setFromCamera(p2, camera);
        const hit = rayo.intersectObjects(escena.tocables, true)[0]; if (!hit) return;
        let o = hit.object; while (o && !o.userData.clave) o = o.parent; if (o) caja.querySelector(`[data-ancla="${o.userData.clave}"]`)?.click();
      });
    }
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); caja.removeAttribute('data-listo'); });
    canvas.addEventListener('webglcontextrestored', () => { caja.toggleAttribute('data-listo', true); escena.despertar(); });
    renderer.render(scene, camera); caja.toggleAttribute('data-listo', true);
    // El rótulo sale del <title> del SVG de respaldo, que v7.js traduce: se vuelve a leer en cada cambio de idioma
    const rotular = () => { const titulo = caja.parentElement.querySelector('svg.iso title')?.textContent; if (titulo && !caja.querySelector('button')) { caja.setAttribute('role', 'img'); caja.setAttribute('aria-label', titulo); } };
    rotular(); document.addEventListener('idioma', rotular);
    return escena;
  }

  // ——— Arquitectura de la tienda como «Flujo de un pedido» (pedido del dueño, 02/12: «la animación circular del esquema de
  // medusa me parece muy informal e infantil»; respuesta elegida: «Flujo de un pedido»). Diagrama isométrico sobrio en dos
  // filas que se recorren como una S: tienda → API → base de datos, y a la vuelta pagos → envíos → operación. Un pedido (una
  // caja chica con luz propia) viaja por los cables paso a paso; cada componente se enciende al recibirlo, los ya recorridos
  // quedan a media luz y su etiqueta se activa. Sin discos ni anillos que laten: placas cuadradas con un filo de luz. El paso
  // lo decide v7.js (escenario) con data-activo en las etiquetas; con movimiento reducido el pedido aparece en su lugar. ———
  const arq = document.querySelector('[data-escena="arquitectura"]');
  if (arq) motor(arq, ({ mundo }) => {
    const RUTA = ['tienda', 'api', 'datos', 'pagos', 'envios', 'operacion'];
    const POS = { tienda: [-3.5, 1.7], api: [0, 1.7], datos: [3.5, 1.7], pagos: [3.5, -1.8], envios: [0, -1.8], operacion: [-3.5, -1.8] };
    const ALTO = { tienda: 2.35, api: 2.1, datos: 1.95, pagos: 1.35, envios: 1.45, operacion: 1.75 };
    const nodos = {}, anclas = {}, tocables = [];
    const nodo = clave => {
      const g = new THREE.Group(), [x, z] = POS[clave]; g.position.set(x, 0, z); g.userData = { clave, act: 0, capas: [] }; mundo.add(g); nodos[clave] = g; tocables.push(g);
      anclas[clave] = new THREE.Object3D(); anclas[clave].position.set(0, ALTO[clave], 0); g.add(anclas[clave]);
      const placa = new THREE.Mesh(caja3(2.3, .04, 2.3, .015), M.cuerpo()); placa.position.y = .02; g.add(placa);
      const filo = new THREE.Mesh(caja3(2.42, .012, 2.42, .005), new THREE.MeshBasicMaterial({ color: 0x8fa6ff, transparent: true, opacity: .14, toneMapped: false })); filo.position.y = .006; g.add(filo);
      g.userData.filo = filo; return g;
    };
    // Tienda: pantalla con la grilla del catálogo
    const tienda = nodo('tienda');
    const catalogo = lienzoTex(256, 170, (c, w, h) => { c.fillStyle = '#0b1030'; c.fillRect(0, 0, w, h); for (let f = 0; f < 2; f++) for (let k = 0; k < 3; k++) { c.fillStyle = '#3d5bd8'; c.fillRect(18 + k * 78, 22 + f * 72, 64, 58); c.fillStyle = '#8fa6ff'; c.fillRect(18 + k * 78, 66 + f * 72, 40, 6); } });
    const pie = new THREE.Mesh(caja3(.9, .08, .6), M.cuerpo()); pie.position.y = .08; tienda.add(pie);
    const palo = new THREE.Mesh(new THREE.CylinderGeometry(.06, .08, .7, 16), M.cromo()); palo.position.y = .47; tienda.add(palo);
    const monitor = new THREE.Mesh(caja3(2, 1.35, .14, .07), M.cuerpo()); monitor.position.y = 1.42; tienda.add(monitor);
    const pantalla = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.17), new THREE.MeshBasicMaterial({ map: catalogo, toneMapped: false })); pantalla.position.set(0, 1.42, .075); tienda.add(pantalla);
    // API de comercio: tres placas de servidor con LED; al recibir el pedido se separan apenas
    const api = nodo('api');
    for (let k = 0; k < 3; k++) {
      const placa = new THREE.Group(); placa.position.y = .22 + k * .42; api.add(placa); api.userData.capas.push(placa);
      placa.add(new THREE.Mesh(caja3(1.9, .32, 1.4, .06), M.cuerpo()));
      const tapa = new THREE.Mesh(caja3(1.86, .02, 1.36, .01), M.tapa()); tapa.position.y = .165; placa.add(tapa);
      for (let l = 0; l < 2; l++) { const led = new THREE.Mesh(new THREE.SphereGeometry(.035, 10, 8), M.led()); led.position.set(-.75 + l * .12, 0, .71); placa.add(led); }
      const raya = new THREE.Mesh(caja3(.5, .05, .02, .01), M.led(0x8fa6ff)); raya.position.set(.55, 0, .71); placa.add(raya);
    }
    // Base de datos: tres discos apilados
    const datos = nodo('datos');
    for (let k = 0; k < 3; k++) { const disco = new THREE.Mesh(new THREE.CylinderGeometry(.78, .78, .34, 48), M.cuerpo()); disco.position.y = .22 + k * .4; datos.add(disco); datos.userData.capas.push(disco); const aro = new THREE.Mesh(new THREE.TorusGeometry(.785, .015, 8, 48), M.led(0x8fa6ff)); aro.rotation.x = Math.PI / 2; aro.position.y = .17; disco.add(aro); }
    // Pagos: terminal con la tarjeta apoyada (quieta: antes flotaba y se mecía)
    const pagos = nodo('pagos');
    const logo = lienzoTex(256, 160, (c, w, h) => { c.fillStyle = '#2d5bff'; c.fillRect(0, 0, w, h); c.strokeStyle = '#fff'; c.lineWidth = 6; c.beginPath(); c.ellipse(64, 80, 34, 24, 0, 0, Math.PI * 2); c.stroke(); c.fillStyle = '#fff'; c.font = '600 26px "IBM Plex Mono", monospace'; c.fillText('Mercado', 112, 74); c.fillText('Pago', 112, 104); c.fillStyle = '#ffd34d'; c.fillRect(20, 120, 40, 22); });
    const terminal = new THREE.Mesh(caja3(1.2, .5, .9, .08), M.cuerpo()); terminal.position.y = .29; pagos.add(terminal);
    const tarjeta = new THREE.Mesh(caja3(1.6, .07, 1, .05), [M.azul(), M.azul(), new THREE.MeshPhysicalMaterial({ map: logo, roughness: .3, clearcoat: 1 }), M.azul(), M.azul(), M.azul()]);
    tarjeta.position.set(0, .62, 0); tarjeta.rotation.set(-.12, .18, 0); pagos.add(tarjeta);
    // Envíos: caja de cartón con cinta
    const envios = nodo('envios');
    const carton = new THREE.Mesh(caja3(1.05, .85, 1.05, .04), M.carton()); carton.position.y = .47; envios.add(carton);
    const cinta1 = new THREE.Mesh(new THREE.BoxGeometry(.18, .02, 1.07), M.cinta()); cinta1.position.y = .905; envios.add(cinta1);
    const cinta2 = new THREE.Mesh(new THREE.BoxGeometry(.18, .86, .02), M.cinta()); cinta2.position.set(0, .47, .535); envios.add(cinta2);
    // Operación: caja con antena y un LED que sólo titila cuando le llega el pedido
    const operacion = nodo('operacion');
    const op = new THREE.Mesh(caja3(.95, .7, .95, .08), M.cuerpo()); op.position.y = .39; operacion.add(op);
    const antena = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .7, 10), M.cromo()); antena.position.y = 1.09; operacion.add(antena);
    const senal = new THREE.Mesh(new THREE.SphereGeometry(.1, 16, 12), M.led(0x8fa6ff)); senal.position.y = 1.47; operacion.add(senal);
    // Cables del recorrido, por el suelo: rectos, en ángulo recto (la S del pedido)
    const cables = [];
    for (let i = 0; i < RUTA.length - 1; i++) {
      const a = nodos[RUTA[i]].position, b = nodos[RUTA[i + 1]].position, largo = a.distanceTo(b) - 2.3;
      const cable = new THREE.Mesh(caja3(largo, .05, .12, .02), new THREE.MeshBasicMaterial({ color: 0x24306a, toneMapped: false }));
      cable.position.copy(a).add(b).multiplyScalar(.5).setY(.03); cable.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x); mundo.add(cable); cables.push(cable);
    }
    // El pedido: una caja chica blanca con luz propia que ilumina lo que tiene cerca
    const pedido = new THREE.Mesh(caja3(.42, .42, .42, .06), new THREE.MeshPhysicalMaterial({ color: 0xffffff, emissive: 0x8fa6ff, emissiveIntensity: .9, roughness: .25, clearcoat: 1 }));
    const luzPedido = new THREE.PointLight(0x8fa6ff, 6, 3.2); pedido.add(luzPedido); mundo.add(pedido);
    const ALTURA = .42, VIAJE = 950, pos = k => new THREE.Vector3(POS[k][0], ALTURA, POS[k][1]);
    pedido.position.copy(pos('tienda'));
    let activo = 'tienda', desde = pedido.position.clone(), hacia = desde.clone(), t0 = 0, salto = false, renace = false;
    const caja = document.querySelector('[data-escena="arquitectura"]');
    const leer = () => {
      const b = caja.querySelector('.etq3d[data-activo]'); if (!b || b.dataset.nodo === activo) return;
      const antes = RUTA.indexOf(activo), ahora = RUTA.indexOf(b.dataset.nodo);
      desde = pedido.position.clone(); hacia = pos(b.dataset.nodo); t0 = performance.now();
      renace = ahora === 0 && antes === RUTA.length - 1; // pedido nuevo: se apaga en operación y aparece en la tienda
      salto = !renace && ahora !== antes + 1; // elegido a mano: vuela en arco en vez de seguir el cable
      activo = b.dataset.nodo; escenaArq.despertar?.();
    };
    new MutationObserver(leer).observe(caja.querySelector('.etiquetas3d'), { attributes: true, subtree: true, attributeFilter: ['data-activo'] });
    const curva = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    const escenaArq = {
      anclas, tocables, encuadrar: true, radio: 13.4, yaw: -.68, pitch: .62, mira: new THREE.Vector3(0, .55, 0),
      tic(ahora, dt, q) {
        const p = q ? 1 : Math.min(1, (ahora - t0) / VIAJE), s = curva(p);
        if (renace) { pedido.scale.setScalar(p < .5 ? 1 - s * 2 : (s - .5) * 2 || .001); pedido.position.copy(p < .5 ? desde : hacia); }
        else {
          pedido.scale.setScalar(1);
          // Por el cable: primero un eje y después el otro (ángulo recto); a mano: en línea con un arco
          if (salto) pedido.position.lerpVectors(desde, hacia, s).setY(ALTURA + Math.sin(s * Math.PI) * 1.4);
          else { const mx = Math.abs(hacia.x - desde.x) > .01; pedido.position.set(mx ? desde.x + (hacia.x - desde.x) * s : desde.x, ALTURA, mx ? desde.z : desde.z + (hacia.z - desde.z) * s); }
        }
        if (!q) pedido.rotation.y = s * Math.PI / 2;
        const llego = p >= .85, idx = RUTA.indexOf(activo);
        let listo = p >= 1;
        RUTA.forEach((clave, i) => {
          const g = nodos[clave], meta = clave === activo ? (llego ? 1 : 0) : i < idx ? .32 : 0;
          const d = meta - g.userData.act; g.userData.act += d * (q ? 1 : .12); if (Math.abs(d) > .005) listo = false;
          const a = g.userData.act;
          g.userData.capas.forEach((c, k) => { c.position.y = (clave === 'api' ? .22 + k * .42 : .22 + k * .4) + k * .16 * suave(clave === activo ? a : 0); });
          g.userData.filo.material.opacity = .14 + .7 * a; g.userData.filo.material.color.setHex(a > .5 ? 0xdfe6ff : 0x8fa6ff);
          g.traverse(o => { if (o.material?.emissive && o.material.emissiveIntensity !== undefined && !o.material.map && o !== pedido) o.material.emissiveIntensity = .05 + .5 * a; });
          if (i < cables.length) cables[i].material.color.setHex(i < idx - 1 || (i === idx - 1 && llego) ? 0x5c74d8 : i === idx - 1 ? 0xa9b8ff : 0x24306a);
        });
        senal.material.color.setHSL(.63, .9, activo === 'operacion' && !q ? .6 + .25 * Math.sin(ahora / 120) : .62);
        return !listo || (activo === 'operacion' && !q);
      },
    };
    return escenaArq;
  });

  // ——— La última unidad: dos compradores, Medusa en el medio y una sola caja. Corre cuando la figura recibe
  // data-reproduciendo (la misma lógica de antes, con su sonido e ícono de pestaña). ———
  const car = document.querySelector('[data-escena="carrera"]');
  if (car) motor(car, ({ mundo }) => {
    const anclas = {};
    const terminal = (x, z, color) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); mundo.add(g);
      const pie = new THREE.Mesh(caja3(1.3, .1, .8, .05), M.cuerpo()); pie.position.y = .05; g.add(pie);
      const tex = lienzoTex(256, 180, (c, w, h) => { c.fillStyle = '#0b1030'; c.fillRect(0, 0, w, h); c.fillStyle = color; c.globalAlpha = .4; c.fillRect(20, 20, w - 40, 10); c.fillRect(20, 44, w - 90, 10); c.globalAlpha = 1; });
      const pant = new THREE.Mesh(caja3(1.5, 1.05, .12, .06), [M.cuerpo(), M.cuerpo(), M.cuerpo(), M.cuerpo(), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), M.cuerpo()]);
      pant.position.y = .75; g.add(pant); g.userData.tex = tex; return g;
    };
    const A = terminal(-3.3, -.6, '#8fa6ff'), B = terminal(3.3, -.6, '#c9b8ff');
    A.rotation.y = .18; B.rotation.y = -.42;
    const servidor = new THREE.Group(); servidor.position.set(0, 0, .8); mundo.add(servidor);
    for (let k = 0; k < 2; k++) { const placa = new THREE.Mesh(caja3(1.8, .38, 1.4, .06), M.cuerpo()); placa.position.y = .22 + k * .46; servidor.add(placa); const led = new THREE.Mesh(new THREE.SphereGeometry(.04, 10, 8), M.led()); led.position.set(-.75, .22 + k * .46, .71); servidor.add(led); }
    const unidad = new THREE.Mesh(caja3(.5, .5, .5, .05), M.cromo()); unidad.position.set(0, 1.18, .8); mundo.add(unidad);
    const pedidos = [A, B].map(() => { const p = new THREE.Mesh(new THREE.SphereGeometry(.12, 16, 12), M.led(0xffffff)); p.visible = false; mundo.add(p); return p; });
    anclas.a = new THREE.Vector3(-3.3, 1.75, -.6); anclas.b = new THREE.Vector3(3.3, 1.75, -.6); anclas.m = new THREE.Vector3(0, 2.05, .8);
    const fig = car.closest('[data-secuencia]') || car.parentElement;
    let t0 = null, terminado = false;
    const pintarPantalla = (g, tipo) => {
      const tex = g.userData.tex, c = tex.image.getContext('2d'), w = 256, h = 180;
      c.fillStyle = '#0b1030'; c.fillRect(0, 0, w, h);
      if (tipo === 'ok') { c.fillStyle = '#2d5bff'; c.beginPath(); c.arc(128, 92, 52, 0, 7); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 12; c.lineCap = 'round'; c.beginPath(); c.moveTo(104, 92); c.lineTo(122, 112); c.lineTo(156, 74); c.stroke(); }
      else if (tipo === 'no') { c.strokeStyle = '#ff6b8b'; c.lineWidth = 8; c.beginPath(); c.arc(128, 92, 50, 0, 7); c.stroke(); c.lineWidth = 12; c.lineCap = 'round'; c.beginPath(); c.moveTo(108, 72); c.lineTo(148, 112); c.moveTo(148, 72); c.lineTo(108, 112); c.stroke(); }
      else { c.fillStyle = '#8fa6ff'; c.globalAlpha = .4; c.fillRect(20, 20, w - 40, 10); c.fillRect(20, 44, w - 90, 10); c.globalAlpha = 1; }
      tex.needsUpdate = true;
    };
    const reiniciar = () => { t0 = null; terminado = false; unidad.position.set(0, 1.18, .8); unidad.visible = true; pedidos.forEach(p => { p.visible = false; }); pintarPantalla(A, ''); pintarPantalla(B, ''); car.removeAttribute('data-stock0'); };
    const final = () => { terminado = true; unidad.visible = false; pedidos.forEach(p => { p.visible = false; }); pintarPantalla(A, 'ok'); pintarPantalla(B, 'no'); car.toggleAttribute('data-stock0', true); };
    const escena = {
      anclas, encuadrar: true, radio: 8.6, yaw: -.18, pitch: .42, mira: new THREE.Vector3(0, .75, 0),
      tic(ahora, dt, q) {
        if (t0 === null) return false;
        if (q) { if (!terminado) final(); return false; }
        const t = (ahora - t0) / 1000, desdeA = new THREE.Vector3(-3.3, 1.05, -.6), desdeB = new THREE.Vector3(3.3, 1.05, -.6), medio = new THREE.Vector3(0, 1.2, .8);
        pedidos.forEach((p, k) => { const f = sstep(k * .12, k * .12 + .8, t); p.visible = f > 0 && f < 1; p.position.lerpVectors(k ? desdeB : desdeA, medio, f).y += Math.sin(f * Math.PI) * .6; });
        if (t > 1.05) { car.toggleAttribute('data-stock0', true); const f = sstep(1.15, 1.85, t); unidad.position.lerpVectors(medio, desdeA, f).y += Math.sin(f * Math.PI) * 1.1 + .1; unidad.rotation.y = f * Math.PI; unidad.visible = f < .98; }
        if (t > 1.85 && t < 1.9) pintarPantalla(A, 'ok');
        if (t > 2.25) { pintarPantalla(B, 'no'); final(); t0 = null; }
        return true;
      },
    };
    new MutationObserver(() => { if (fig.hasAttribute('data-reproduciendo')) { reiniciar(); t0 = performance.now(); escena.despertar?.(); } }).observe(fig, { attributes: true, attributeFilter: ['data-reproduciendo'] });
    reiniciar(); if (quieto()) final();
    return escena;
  });

  // ——— Pipeline de Tsoft (pedido del dueño, boceto «rueda de mouse para abajo = se mueve la cinta»): vista desde atrás del
  // paquete, que va en primer plano sobre la cinta. Al bajar con la rueda la cinta avanza y el paquete pasa por debajo de
  // cada gate (02 Código, 03 Build, 04 Pruebas, 06 Deploy: los números de sus etapas del ciclo), con su cartel arriba. Al cruzar uno, su cortina de luz destella,
  // el cartel se enciende y el paquete cambia: crudo → compilado → probado (verde) → en la nube (azul). ———
  const pipe = document.querySelector('[data-escena="pipeline"]');
  if (pipe) motor(pipe, ({ mundo, caja }) => {
    const anclas = {};
    mundo.children[0].visible = false; // la grilla del motor no se mueve: esta escena trae la suya, que corre con la cinta
    const CLAVES = ['codigo', 'build', 'pruebas', 'nube'], GAP = 4.2, D0 = 3.4, LARGO = D0 + GAP * 3 + 6;
    const viaje = D0 + GAP * 3 + 1.6; // lo que avanza la cinta de punta a punta (el último gate queda atrás del paquete)
    const marco = M.cuerpo();
    // Bastidor fijo a los costados y, adentro, todo lo que corre: tablillas, grilla del piso y gates
    for (const x of [-.72, .72]) { const riel = new THREE.Mesh(caja3(.12, .3, LARGO + 6, .04), marco); riel.position.set(x, .15, -LARGO / 2 + 3); mundo.add(riel); }
    const corre = new THREE.Group(); mundo.add(corre);
    const tablaGeo = caja3(1.32, .08, .32, .03), tablaMat = new THREE.MeshStandardMaterial({ color: 0x232c5e, roughness: .55, metalness: .2 });
    for (let z = 3; z > -LARGO - viaje; z -= .42) { const t = new THREE.Mesh(tablaGeo, tablaMat); t.position.set(0, .26, z); corre.add(t); }
    const piso = new THREE.GridHelper(48, 48, 0x3a4a9a, 0x1b2350); piso.material.transparent = true; piso.material.opacity = .3; piso.position.z = -20; corre.add(piso);
    const COLORES = [0x9b7bff, 0x4d7cff, 0x2ee6a8, 0x2d5bff];
    const gates = CLAVES.map((clave, k) => {
      const g = new THREE.Group(); g.position.z = -(D0 + GAP * k); corre.add(g);
      for (const x of [-.86, .86]) { const pilar = new THREE.Mesh(caja3(.16, 1.9, .16, .04), M.cuerpo()); pilar.position.set(x, .95, 0); g.add(pilar); }
      const viga = new THREE.Mesh(caja3(2.1, .26, .3, .06), k === 3 ? M.azul() : M.cromo()); viga.position.y = 1.95; g.add(viga);
      const cortina = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 1.6), new THREE.MeshBasicMaterial({ color: COLORES[k], transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
      cortina.position.y = .98; g.add(cortina);
      const tira = new THREE.Mesh(new THREE.BoxGeometry(1.7, .05, .05), M.led(COLORES[k])); tira.position.set(0, 1.8, .16); g.add(tira);
      const ancla = new THREE.Object3D(); ancla.position.y = 2.42; g.add(ancla); anclas[clave] = ancla;
      return { g, cortina, tira };
    });
    // El paquete: en primer plano, quieto respecto de la cámara (lo que se mueve es el mundo)
    const estados = [
      new THREE.MeshStandardMaterial({ color: 0xc9a36b, roughness: .85 }), // crudo: cartón
      new THREE.MeshStandardMaterial({ color: 0xd8b77f, roughness: .7, emissive: 0x4d7cff, emissiveIntensity: .12 }), // compilado
      new THREE.MeshPhysicalMaterial({ color: 0xe9fff4, roughness: .3, clearcoat: 1, emissive: 0x2ee6a8, emissiveIntensity: .35 }), // probado
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .2, clearcoat: 1, emissive: 0x2d5bff, emissiveIntensity: .45 }), // en la nube
    ];
    const paquete = new THREE.Group(); paquete.position.set(0, .64, 0); paquete.scale.setScalar(1.25); mundo.add(paquete);
    const cuerpo = new THREE.Mesh(caja3(.62, .52, .62, .05), estados[0]); paquete.add(cuerpo);
    const cinta = new THREE.Mesh(caja3(.64, .53, .12, .02), M.cinta()); paquete.add(cinta);
    const carteles = CLAVES.map(c => caja.querySelector(`[data-ancla="${c}"]`));
    let prog = 0, meta = 0, t = 0, estado = -1, gateActivo = null;
    // En Experiencia en diapositivas el paso marca el progreso (data-progreso); si no, la posición de la escena en pantalla
    const objetivo = () => { if (caja.dataset.progreso !== undefined) return +caja.dataset.progreso; const r = caja.getBoundingClientRect(), H = innerHeight; if (!r.height) return 0; /* oculta: medía 0 y arrancaba al final */ return Math.min(1, Math.max(0, (H * .9 - r.top) / (H * .78))); };
    const colocar = () => {
      corre.position.z = prog * viaje;
      let pasados = 0, cerca = null;
      gates.forEach(({ g, cortina, tira }, k) => {
        const z = g.position.z + corre.position.z; // dónde está el gate respecto del paquete (0 = encima)
        if (z > 0) pasados = k + 1;
        cortina.material.opacity = Math.max(0, .55 - Math.abs(z) * .5);
        tira.scale.x = z > 0 ? 1 : .35 + .65 * Math.max(0, 1 - Math.abs(z) / GAP);
        const el = carteles[k]; if (!el) return;
        // Sólo el cartel del próximo gate (los lejanos se apilaban en el horizonte); se va al pasar por encima del paquete
        const ver = z > -GAP * 1.05 && z < .6; el.style.opacity = ver ? Math.min(1, (.6 - z) * 2, (z + GAP * 1.05) * 1.2).toFixed(2) : '0';
        el.toggleAttribute('data-activo', z > -GAP * .55 && z < .9);
        if (cerca === null && z > -.35 && z < .9) cerca = CLAVES[k];
      });
      // Al cruzar un gate se enciende su etapa en los botones de al lado (v7.js escucha «gate»)
      if (cerca !== gateActivo) { gateActivo = cerca; if (cerca) caja.dispatchEvent(new CustomEvent('gate', { bubbles: true, detail: cerca })); }
      const nuevo = Math.max(0, pasados - 1);
      if (nuevo !== estado) { estado = nuevo; cuerpo.material = estados[pasados ? nuevo : 0]; }
      paquete.position.y = .7 + Math.sin(t * 2.2) * .015; paquete.rotation.y = Math.sin(t * .9) * .05;
    };
    meta = prog = objetivo(); colocar();
    return {
      // Cámara detrás y un poco arriba del paquete, mirando a lo largo de la cinta
      anclas, fov: 48, radio: 5.6, yaw: 0, pitch: .42, mira: new THREE.Vector3(0, .8, -2.3),
      tic(ahora, dt, q) {
        meta = objetivo();
        const antes = prog; prog = q ? meta : prog + (meta - prog) * (1 - Math.pow(.86, dt * 60));
        if (!q) t += dt;
        colocar();
        return !q || Math.abs(prog - antes) > 1e-5;
      },
    };
  });
} catch (e) { console.warn('Escenas 3D no disponibles:', e); }
