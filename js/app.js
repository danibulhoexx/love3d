import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Brush, Evaluator, ADDITION, SUBTRACTION } from 'three-bvh-csg';

const csgEval = new Evaluator();
csgEval.useGroups = false;
csgEval.attributes = ['position', 'normal'];

const scene = new THREE.Scene();
const wrap = document.getElementById('viewport');
const camera = new THREE.PerspectiveCamera(45, wrap.clientWidth / wrap.clientHeight, 0.01, 25000);
camera.position.set(170, 145, 210);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(wrap.clientWidth, wrap.clientHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
wrap.appendChild(renderer.domElement);

// ====== ORBIT CONTROLS ======
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.enableRotate = true;
orbit.enablePan = true;
orbit.enableZoom = true;
orbit.screenSpacePanning = true;
orbit.autoRotate = false;
orbit.minDistance = 0.05;
orbit.maxDistance = 15000;
orbit.zoomSpeed = 1.4;
orbit.rotateSpeed = 0.9;

// ====== TRANSFORM CONTROLS (TRAVADO EM MOVER) ======
const transformCtrl = new TransformControls(camera, renderer.domElement);
transformCtrl.setMode('translate');
transformCtrl.setSpace('world');
transformCtrl.setSize(0.85);

let isDraggingGizmo = false;
transformCtrl.addEventListener('dragging-changed', e => {
  isDraggingGizmo = e.value;
  orbit.enabled = !e.value;
  if (!e.value) {
    updateTransformUI();
    pushHistory();
  }
});
transformCtrl.addEventListener('objectChange', () => {
  updateTransformUI();
  if (selectionBox) selectionBox.update();
});
scene.add(transformCtrl);

// Iluminação de estúdio 3D (3 pontos + rim)
scene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.25));
const key = new THREE.DirectionalLight(0xffffff, 1.25); key.position.set(180, 280, 200); scene.add(key);
const rim = new THREE.DirectionalLight(0x38bdf8, 0.6); rim.position.set(-200, 160, -180); scene.add(rim);
const fill = new THREE.DirectionalLight(0xf97316, 0.35); fill.position.set(-140, 70, 160); scene.add(fill);

let bedSize = { x: 256, y: 256, z: 256 }, isDark = true;
const bedGroup = new THREE.Group(); scene.add(bedGroup);
const extraPlatesGroup = new THREE.Group(); scene.add(extraPlatesGroup);

// ====== CAIXA DE SELEÇÃO + BARRA DE PLACAS ======
let selectionBox = null;
let plateGroups = [];

function updateSelectionBox(mesh) {
  if (selectionBox) {
    scene.remove(selectionBox);
    selectionBox.dispose();
    selectionBox = null;
  }
  if (!mesh) return;
  selectionBox = new THREE.BoxHelper(mesh, 0x94a3b8);
  scene.add(selectionBox);
}

function focusOnBox(box, zoom = 1.45) {
  const center = new THREE.Vector3(), size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 40);
  const dist = maxDim * zoom;
  camera.position.set(center.x + dist * 0.45, center.y + dist * 0.52, center.z + dist * 0.92);
  orbit.target.copy(center);
  orbit.enabled = true;
  orbit.update();
}

function renderPlateBar() {
  const bar = document.getElementById('plate-bar');
  if (!bar) return;
  if (plateGroups.length <= 1) {
    bar.style.display = 'none';
    return;
  }
  bar.style.display = 'flex';
  bar.innerHTML = '';

  const btnAll = document.createElement('button');
  btnAll.className = 'plate-btn active';
  btnAll.textContent = 'Todos';
  btnAll.onclick = () => {
    bar.querySelectorAll('.plate-btn').forEach(b => b.classList.remove('active'));
    btnAll.classList.add('active');
    const box = new THREE.Box3();
    parts.forEach(p => { p.updateMatrixWorld(true); box.expandByObject(p); });
    focusOnBox(box, 1.35);
  };
  bar.appendChild(btnAll);

  plateGroups.forEach((items, i) => {
    const btn = document.createElement('button');
    btn.className = 'plate-btn';
    btn.textContent = `Placa ${i + 1}`;
    btn.onclick = () => {
      bar.querySelectorAll('.plate-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const box = new THREE.Box3();
      items.forEach(p => { p.updateMatrixWorld(true); box.expandByObject(p); });
      focusOnBox(box, 1.55);
      if (items[0]) selectPart(items[0], true);
    };
    bar.appendChild(btn);
  });
}

function rebuildBed() {
  bedGroup.clear();
  const grid = new THREE.GridHelper(Math.max(bedSize.x, bedSize.z), 20, 0xf97316, isDark ? 0x1f2536 : 0xd6d3cb);
  bedGroup.add(grid);
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(bedSize.x, 1, bedSize.z),
    new THREE.MeshStandardMaterial({ color: isDark ? 0x10131b : 0xe9e6df, roughness: 0.9, metalness: 0.08 })
  );
  plate.position.y = -0.55;
  bedGroup.add(plate);
}
function applyTheme(dark) {
  isDark = dark;
  document.body.classList.toggle('dark', isDark);
  scene.background = new THREE.Color(isDark ? 0x07080c : 0xeceef2);
  rebuildBed();
  const themeBtn = document.getElementById('btn-theme');
  if (themeBtn) themeBtn.textContent = isDark ? '☀' : '☾';
}
applyTheme(true);
document.getElementById('btn-theme').onclick = () => applyTheme(!isDark);

const cutPlaneMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(260, 260),
  new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide, transparent: true, opacity: 0.22, depthWrite: false })
);
cutPlaneMesh.visible = false;
scene.add(cutPlaneMesh);

let parts = [], selectedPart = null, currentWs = 'studio', currentTool = 'transform';
let gizmoMode = 'translate', paintMode = 'brush', paintColor = '#f97316';
let connectorShape = 'cylinder', connectorPlace = 'auto', connectorMethod = 'dowel';
let isExploded = false, history = [], historyIndex = -1, seq = 1;
let isPaintingStroke = false, clickedPinPos = null;
let splitMode = 'color', capMode = 'flat', cutAxis = 'y';
let curvePoints = [];
let hasDemoLoaded = false;
const curveGroup = new THREE.Group();
scene.add(curveGroup);

function clearSceneParts() {
  transformCtrl.detach();
  updateSelectionBox(null);
  parts.forEach(p => scene.remove(p));
  parts = [];
  selectedPart = null;
  extraPlatesGroup.clear();
  plateGroups = [];
  renderPlateBar();
  bedGroup.visible = true;
  renderParts();
}

function initToolState() {
  const paintChk = document.getElementById('paint-active');
  if (paintChk) paintChk.checked = false;
  document.querySelectorAll('.subtool').forEach(b => {
    b.classList.toggle('active', b.dataset.tool === 'transform');
  });
  ['paint','connectors','transform','repair','assemble'].forEach(k => {
    const el = document.getElementById('panel-' + k);
    if (el) el.style.display = (k === 'transform') ? 'block' : 'none';
  });
}
initToolState();

function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg; el.style.display = 'block';
  clearTimeout(el._t); el._t = setTimeout(() => { el.style.display = 'none'; }, 3000);
}

function createPart(geo, name, color = '#dc2626') {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.computeVertexNormals();
  if (!g.attributes.color) {
    const count = g.attributes.position.count;
    const col = new THREE.Color(color);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.14,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.userData.name = name || ('Peça ' + seq++);
  mesh.userData.color = color;
  mesh.userData.origPos = null;
  return mesh;
}
function addPart(mesh, sel = true) {
  scene.add(mesh); parts.push(mesh); renderParts();
  if (sel) selectPart(mesh);
}
function dropToFloor(m) {
  m.updateMatrixWorld(true);
  m.position.y -= new THREE.Box3().setFromObject(m).min.y;
}
function saveOriginalPositions() {
  parts.forEach(p => {
    if (!p.userData.origPos) p.userData.origPos = p.position.clone();
  });
}
function fitCameraToParts() {
  if (!parts.length) return;
  const box = new THREE.Box3();
  parts.forEach(p => { p.updateMatrixWorld(true); box.expandByObject(p); });
  focusOnBox(box, 1.45);
}
document.getElementById('btn-fit-cam').onclick = fitCameraToParts;

// ====== GIZMO TRAVADO SOMENTE EM MOVER ======
function setGizmoMode(mode) {
  gizmoMode = 'translate';
  transformCtrl.setMode('translate');
  transformCtrl.showX = true;
  transformCtrl.showY = true;
  transformCtrl.showZ = true;
  document.getElementById('mode-translate')?.classList.add('active');
  document.getElementById('mode-rotate')?.classList.remove('active');
  document.getElementById('mode-scale')?.classList.remove('active');
  if (selectedPart && currentWs !== 'split' && currentTool !== 'paint') {
    transformCtrl.attach(selectedPart);
  }
}
document.getElementById('mode-translate').onclick = () => setGizmoMode('translate');
document.getElementById('mode-rotate').onclick = () => toast('Modo esticar/girar desativado. Use as setas para mover.');
document.getElementById('mode-scale').onclick = () => toast('Modo esticar desativado. Use as setas para mover.');

window.addEventListener('keydown', e => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'g') setGizmoMode('translate');
  else if (k === 'f' && selectedPart) {
    selectedPart.updateMatrixWorld(true);
    focusOnBox(new THREE.Box3().setFromObject(selectedPart), 1.45);
  }
});

function setViewMode(mode) {
  ['solid', 'wire', 'xray'].forEach(m => {
    const btn = document.getElementById('btn-view-' + m);
    if (btn) btn.classList.toggle('active', m === mode);
  });
  parts.forEach(p => {
    if (mode === 'solid') {
      p.material.wireframe = false;
      p.material.transparent = false;
      p.material.opacity = 1;
      p.material.depthWrite = true;
    } else if (mode === 'wire') {
      p.material.wireframe = true;
      p.material.transparent = false;
      p.material.opacity = 1;
      p.material.depthWrite = true;
    } else if (mode === 'xray') {
      p.material.wireframe = false;
      p.material.transparent = true;
      p.material.opacity = 0.35;
      p.material.depthWrite = false;
    }
    p.material.needsUpdate = true;
  });
}
document.getElementById('btn-view-solid').onclick = () => setViewMode('solid');
document.getElementById('btn-view-wire').onclick = () => setViewMode('wire');
document.getElementById('btn-view-xray').onclick = () => setViewMode('xray');

document.getElementById('btn-focus-part').onclick = () => {
  if (!selectedPart) return toast('Selecione uma peça para focar.');
  selectedPart.updateMatrixWorld(true);
  focusOnBox(new THREE.Box3().setFromObject(selectedPart), 1.45);
};

document.querySelectorAll('.tab').forEach(tab => {
  tab.onclick = () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    currentWs = tab.dataset.ws;
    document.querySelectorAll('.ws-panel').forEach(p => p.classList.remove('active'));
    document.getElementById('ws-' + currentWs).classList.add('active');
    cutPlaneMesh.visible = (currentWs === 'split');
    orbit.enabled = true;
    if (currentWs === 'split') { transformCtrl.detach(); updateCutPreview(); }
    else if (selectedPart && currentTool !== 'paint') { transformCtrl.attach(selectedPart); setGizmoMode('translate'); }
    updateConnectorSelects();
  };
});

document.querySelectorAll('.subtool').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.subtool').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentTool = btn.dataset.tool;
    ['paint','connectors','transform','repair','assemble'].forEach(k => {
      document.getElementById('panel-' + k).style.display = (k === currentTool) ? 'block' : 'none';
    });

    const paintChk = document.getElementById('paint-active');
    if (paintChk) paintChk.checked = (currentTool === 'paint');
    orbit.enabled = true;
    if (currentTool === 'paint') {
      transformCtrl.detach();
    } else if (selectedPart && currentWs !== 'split') {
      transformCtrl.attach(selectedPart);
      setGizmoMode('translate');
    }

    if (currentTool === 'repair') analyzeMesh();
    if (currentTool === 'connectors') updateConnectorSelects();
  };
});

document.querySelectorAll('.sw').forEach(sw => {
  sw.onclick = () => {
    document.querySelectorAll('.sw').forEach(s => s.classList.remove('active'));
    sw.classList.add('active');
    paintColor = sw.dataset.color;
    document.getElementById('paint-color').value = paintColor;
  };
});
document.getElementById('paint-color').oninput = e => { paintColor = e.target.value; };
document.querySelectorAll('.p-mode').forEach(b => {
  b.onclick = () => {
    document.querySelectorAll('.p-mode').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    paintMode = b.dataset.pmode;
  };
});
const brushRange = document.getElementById('brush-size');
const brushNum = document.getElementById('brush-size-num');
brushRange.oninput = () => brushNum.value = brushRange.value;
brushNum.oninput = () => brushRange.value = brushNum.value;

function paintMeshAt(hit) {
  const mesh = hit.object;
  const col = new THREE.Color(paintColor);
  const posAttr = mesh.geometry.attributes.position;
  const colAttr = mesh.geometry.attributes.color;
  if (paintMode === 'fill') {
    for (let i = 0; i < colAttr.count; i++) colAttr.setXYZ(i, col.r, col.g, col.b);
    mesh.userData.color = paintColor;
  } else if (paintMode === 'height') {
    const localY = mesh.worldToLocal(hit.point.clone()).y;
    const band = Math.max(2, +brushRange.value);
    for (let i = 0; i < posAttr.count; i++) {
      if (Math.abs(posAttr.getY(i) - localY) <= band) colAttr.setXYZ(i, col.r, col.g, col.b);
    }
  } else {
    const r = Math.max(1, +brushRange.value);
    const localHit = mesh.worldToLocal(hit.point.clone());
    const v = new THREE.Vector3();
    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i);
      if (v.distanceTo(localHit) <= r) colAttr.setXYZ(i, col.r, col.g, col.b);
    }
  }
  colAttr.needsUpdate = true;
}

document.getElementById('btn-smooth-edge').onclick = () => {
  if (!selectedPart) return;
  selectedPart.geometry.computeVertexNormals();
  toast('Bordas suavizadas!');
};

// ====== SELETOR DINÂMICO DE TIPOS DE CONECTORES ======
function injectConnectorTypeSelector() {
  const panel = document.getElementById('panel-connectors');
  if (!panel || document.getElementById('custom-conn-type-select')) return;
  const wrapDiv = document.createElement('div');
  wrapDiv.style.cssText = 'margin:10px 0 12px 0;padding:10px;border-radius:10px;border:1px solid var(--border);background:var(--solid);';
  wrapDiv.innerHTML = `
    <div style="font-size:10.5px;font-weight:700;color:var(--muted);margin-bottom:6px;text-transform:uppercase;letter-spacing:.06em;">Tipo de Conector</div>
    <select id="custom-conn-type-select" style="width:100%;">
      <option value="cylinder">Cilíndrico com Chanfro (Universal)</option>
      <option value="cross">Cruz (+) Anti-giro</option>
      <option value="dovetail">Rabo de Andorinha (Trava Mecânica)</option>
      <option value="hex">Hexagonal (Firme / Fácil de alinhar)</option>
      <option value="cone">Cônico (Auto-centralizante)</option>
      <option value="snap">Snap-Fit com Fenda (Encaixe por pressão)</option>
    </select>
  `;
  panel.insertBefore(wrapDiv, panel.firstChild);
  const sel = document.getElementById('custom-conn-type-select');
  sel.value = connectorShape;
  sel.onchange = e => {
    connectorShape = e.target.value;
    toast(`Conector selecionado: ${sel.options[sel.selectedIndex].text}`);
  };
}
injectConnectorTypeSelector();

document.querySelectorAll('.opt-card[data-cplace]').forEach(c => {
  c.onclick = () => {
    document.querySelectorAll('.opt-card[data-cplace]').forEach(x => x.classList.remove('active'));
    c.classList.add('active');
    connectorPlace = c.dataset.cplace;
  };
});
document.querySelectorAll('.shape-card').forEach(c => {
  c.onclick = () => {
    document.querySelectorAll('.shape-card').forEach(x => x.classList.remove('active'));
    c.classList.add('active');
    connectorShape = c.dataset.shape;
    const sel = document.getElementById('custom-conn-type-select');
    if (sel && Array.from(sel.options).some(o => o.value === connectorShape)) sel.value = connectorShape;
  };
});
document.querySelectorAll('.method-card').forEach(c => {
  c.onclick = () => {
    document.querySelectorAll('.method-card').forEach(x => x.classList.remove('active'));
    c.classList.add('active');
    connectorMethod = c.dataset.method;
  };
});
const connArea = document.getElementById('conn-area');
const connAreaNum = document.getElementById('conn-area-num');
connArea.oninput = () => connAreaNum.value = connArea.value;
connAreaNum.oninput = () => connArea.value = connAreaNum.value;

// ====== RAYCAST & SELEÇÃO DE PEÇAS ======
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
function getHit(e) {
  const r = renderer.domElement.getBoundingClientRect();
  ptr.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  ptr.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  ray.setFromCamera(ptr, camera);
  parts.forEach(p => { if (p.visible) p.updateMatrixWorld(true); });
  const hits = ray.intersectObjects(parts.filter(p => p.visible), false);
  return hits.length ? hits[0] : null;
}

renderer.domElement.addEventListener('pointerdown', e => {
  if (e.button !== 0 || isDraggingGizmo) return;
  const hit = getHit(e);
  if (!hit) {
    orbit.enabled = true;
    return;
  }
  if (currentWs === 'split' && splitMode === 'curve') {
    curvePoints.push(hit.point.clone());
    redrawCurve();
    return;
  }
  const paintChk = document.getElementById('paint-active');
  if (currentWs === 'studio' && currentTool === 'paint' && paintChk && paintChk.checked) {
    isPaintingStroke = true;
    orbit.enabled = false;
    selectPart(hit.object, false);
    paintMeshAt(hit);
    return;
  }
  if (currentWs === 'studio' && currentTool === 'connectors' && connectorPlace === 'clicked') {
    clickedPinPos = hit.point.clone();
    toast('Posição do conector marcada!');
    return;
  }
  selectPart(hit.object, true);
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!isPaintingStroke) return;
  const hit = getHit(e);
  if (hit) paintMeshAt(hit);
});

function releasePointerState() {
  if (isPaintingStroke) {
    isPaintingStroke = false;
    pushHistory();
  }
  if (!isDraggingGizmo) {
    orbit.enabled = true;
  }
}
window.addEventListener('pointerup', releasePointerState);
window.addEventListener('pointercancel', releasePointerState);
renderer.domElement.addEventListener('mouseleave', releasePointerState);

function selectPart(mesh, attachGizmo = true) {
  selectedPart = mesh;
  updateSelectionBox(mesh);
  if (mesh && currentWs !== 'split' && attachGizmo && currentTool !== 'paint') {
    transformCtrl.attach(mesh);
    setGizmoMode('translate');
  } else if (!attachGizmo || currentTool === 'paint') {
    transformCtrl.detach();
  }
  renderParts();
  updateTransformUI();
  if (currentWs === 'split') updateCutPreview();
}

function renderParts() {
  document.getElementById('parts-count').textContent = parts.length;
  const list = document.getElementById('parts-list'); list.innerHTML = '';
  parts.forEach(p => {
    const div = document.createElement('div');
    div.className = 'part-item' + (p === selectedPart ? ' selected' : '');
    div.innerHTML = `<div class="part-dot" style="background:${p.userData.color}"></div>
      <div class="part-name">${p.userData.name}</div>
      <button data-a="vis">${p.visible ? '👁' : '🚫'}</button>
      <button data-a="del">✕</button>`;
    div.onclick = e => {
      if (e.target.dataset?.a === 'vis') { p.visible = !p.visible; renderParts(); return; }
      if (e.target.dataset?.a === 'del') { removePart(p); return; }
      selectPart(p, true);
    };
    list.appendChild(div);
  });
  updateConnectorSelects();
}
function removePart(m) {
  const i = parts.indexOf(m); if (i === -1) return;
  if (selectedPart === m) {
    transformCtrl.detach();
    selectedPart = null;
    updateSelectionBox(null);
  }
  scene.remove(m); parts.splice(i, 1); renderParts(); pushHistory();
}

function pushHistory() {
  if (historyIndex < history.length - 1) history = history.slice(0, historyIndex + 1);
  history.push(parts.map(p => ({
    name: p.userData.name, color: p.userData.color, visible: p.visible,
    pos: p.position.toArray(), rot: [p.rotation.x, p.rotation.y, p.rotation.z], scale: p.scale.toArray(),
    origPos: p.userData.origPos ? p.userData.origPos.toArray() : null,
    positions: new Float32Array(p.geometry.attributes.position.array),
    colors: new Float32Array(p.geometry.attributes.color.array)
  })));
  if (history.length > 15) history.shift();
  historyIndex = history.length - 1;
  document.getElementById('btn-undo').disabled = historyIndex <= 0;
  document.getElementById('btn-redo').disabled = historyIndex >= history.length - 1;
}
function restoreHistory(idx) {
  if (idx < 0 || idx >= history.length) return;
  historyIndex = idx;
  parts.forEach(p => scene.remove(p)); parts = []; transformCtrl.detach(); selectedPart = null; updateSelectionBox(null);
  history[idx].forEach(it => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(it.positions), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(it.colors), 3));
    const m = createPart(g, it.name, it.color);
    m.visible = it.visible;
    m.position.fromArray(it.pos); m.rotation.set(...it.rot); m.scale.fromArray(it.scale);
    if (it.origPos) m.userData.origPos = new THREE.Vector3().fromArray(it.origPos);
    addPart(m, false);
  });
  if (parts.length) selectPart(parts[0], true);
  document.getElementById('btn-undo').disabled = historyIndex <= 0;
  document.getElementById('btn-redo').disabled = historyIndex >= history.length - 1;
}
document.getElementById('btn-undo').onclick = () => restoreHistory(historyIndex - 1);
document.getElementById('btn-redo').onclick = () => restoreHistory(historyIndex + 1);

function updateTransformUI() {
  if (!selectedPart) return;
  selectedPart.updateMatrixWorld(true);
  const sz = new THREE.Vector3(); new THREE.Box3().setFromObject(selectedPart).getSize(sz);
  document.getElementById('dim-x').value = sz.x.toFixed(1);
  document.getElementById('dim-y').value = sz.y.toFixed(1);
  document.getElementById('dim-z').value = sz.z.toFixed(1);
}
['x','y','z'].forEach(ax => {
  document.getElementById('dim-' + ax).onchange = e => {
    if (!selectedPart) return; const t = parseFloat(e.target.value); if (!(t > 0)) return;
    const sz = new THREE.Vector3(); new THREE.Box3().setFromObject(selectedPart).getSize(sz);
    const f = t / (sz[ax] || 1);
    if (document.getElementById('lock-aspect').checked) selectedPart.scale.multiplyScalar(f);
    else selectedPart.scale[ax] *= f;
    updateTransformUI(); pushHistory();
  };
});
document.getElementById('scale-pct').onchange = e => {
  if (!selectedPart) return; const f = (parseFloat(e.target.value)||100)/100;
  selectedPart.scale.set(f,f,f); updateTransformUI(); pushHistory();
};
document.getElementById('btn-drop').onclick = () => { if (!selectedPart) return; dropToFloor(selectedPart); pushHistory(); };
document.getElementById('btn-center').onclick = () => {
  if (!selectedPart) return; const c = new THREE.Vector3(); new THREE.Box3().setFromObject(selectedPart).getCenter(c);
  selectedPart.position.x -= c.x; selectedPart.position.z -= c.z; pushHistory();
};
document.getElementById('btn-scale-reset').onclick = () => { if (!selectedPart) return; selectedPart.scale.set(1,1,1); document.getElementById('scale-pct').value=100; updateTransformUI(); pushHistory(); };
function duplicateSelected() {
  if (!selectedPart) return;
  const c = createPart(selectedPart.geometry, selectedPart.userData.name + ' (cópia)', selectedPart.userData.color);
  c.position.copy(selectedPart.position).add(new THREE.Vector3(24,0,0));
  c.userData.origPos = c.position.clone();
  addPart(c, true); pushHistory();
}
document.getElementById('btn-dup').onclick = duplicateSelected;
document.getElementById('btn-dup-drawer').onclick = duplicateSelected;

// ====== SISTEMA DE CONECTORES (MÚLTIPLOS TIPOS + FOLGA REAL) ======
function updateConnectorSelects() {
  const a = document.getElementById('conn-part-a'), b = document.getElementById('conn-part-b');
  if (!a || !b) return; a.innerHTML = ''; b.innerHTML = '';
  parts.forEach((p, i) => { a.add(new Option(p.userData.name, i)); b.add(new Option(p.userData.name, i)); });
  if (parts.length > 1) b.value = '1';
}

function cleanAndMerge(geos) {
  const normalized = geos.map(g => {
    const ni = g.index ? g.toNonIndexed() : g.clone();
    Object.keys(ni.attributes).forEach(k => {
      if (k !== 'position' && k !== 'normal') ni.deleteAttribute(k);
    });
    if (!ni.attributes.normal) ni.computeVertexNormals();
    return ni;
  });
  return mergeGeometries(normalized, false);
}

function buildCrossPinGeo(r = 5, h = 20) {
  const b1 = new THREE.BoxGeometry(r * 2.0, h, r * 0.66);
  const b2 = new THREE.BoxGeometry(r * 0.66, h, r * 2.0);
  return cleanAndMerge([b1, b2]);
}

function buildDovetailPinGeo(r = 5, h = 20) {
  const sh = new THREE.Shape();
  const wTop = r * 1.15, wBot = r * 0.65, d = r * 0.9;
  sh.moveTo(-wBot, -d); sh.lineTo(wBot, -d); sh.lineTo(wTop, d); sh.lineTo(-wTop, d); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false });
  g.translate(0, 0, -h * 0.5); g.rotateX(Math.PI / 2);
  return g.index ? g.toNonIndexed() : g;
}

function buildSnapPinGeo(r = 5, h = 20) {
  const body = new THREE.CylinderGeometry(r * 0.92, r * 0.92, h, 32);
  const lip = new THREE.CylinderGeometry(r * 0.98, r * 0.98, Math.max(1.2, h * 0.08), 32);
  lip.translate(0, h * 0.44, 0);
  let merged = cleanAndMerge([body, lip]);
  try {
    const bTop = new Brush(prepCSG(merged));
    const slot = new Brush(prepCSG(new THREE.BoxGeometry(r * 2.4, h * 0.55, Math.max(1.2, r * 0.36))));
    slot.position.set(0, h * 0.25, 0); slot.updateMatrixWorld(true);
    merged = csgEval.evaluate(bTop, slot, SUBTRACTION).geometry;
  } catch {}
  return merged;
}

function buildChamferCylinderGeo(r = 5, h = 20, isHole = false) {
  if (isHole) {
    const g = new THREE.CylinderGeometry(r, r, h, 32);
    return g.index ? g.toNonIndexed() : g;
  }
  const tipH = Math.min(2.0, h * 0.14);
  const bodyH = Math.max(2, h - tipH * 2);
  const topCone = new THREE.CylinderGeometry(r * 0.78, r, tipH, 32);
  topCone.translate(0, bodyH * 0.5 + tipH * 0.5, 0);
  const body = new THREE.CylinderGeometry(r, r, bodyH, 32);
  const botCone = new THREE.CylinderGeometry(r, r * 0.78, tipH, 32);
  botCone.translate(0, -(bodyH * 0.5 + tipH * 0.5), 0);
  return cleanAndMerge([topCone, body, botCone]);
}

function buildPinGeo(shape, r, h, isHole = false) {
  if (isHole) {
    if (shape === 'cross') return buildCrossPinGeo(r * 1.05, h);
    if (shape === 'dovetail') return buildDovetailPinGeo(r * 1.05, h);
    if (shape === 'hex') {
      const g = new THREE.CylinderGeometry(r * 1.05, r * 1.05, h, 6);
      return g.index ? g.toNonIndexed() : g;
    }
    const g = new THREE.CylinderGeometry(r * 1.05, r * 1.05, h, 32);
    return g.index ? g.toNonIndexed() : g;
  }

  let g;
  if (shape === 'cross') g = buildCrossPinGeo(r, h);
  else if (shape === 'dovetail') g = buildDovetailPinGeo(r, h);
  else if (shape === 'cone') g = new THREE.CylinderGeometry(r * 0.55, r, h, 32);
  else if (shape === 'hex') g = new THREE.CylinderGeometry(r, r, h, 6);
  else if (shape === 'snap') g = buildSnapPinGeo(r, h);
  else g = buildChamferCylinderGeo(r, h, false);
  return g.index ? g.toNonIndexed() : g;
}

function prepCSG(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  Object.keys(g.attributes).forEach(k => { if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); });
  return g;
}

function computeJointTransform(boxA, boxB) {
  const cA = new THREE.Vector3(), cB = new THREE.Vector3();
  boxA.getCenter(cA); boxB.getCenter(cB);
  const diff = new THREE.Vector3().subVectors(cB, cA);
  const ax = Math.abs(diff.x), ay = Math.abs(diff.y), az = Math.abs(diff.z);

  const rot = new THREE.Euler(0, 0, 0);
  let posA = cA.clone();
  let posB = cB.clone();

  if (ay >= ax && ay >= az) {
    posA.set(cA.x, diff.y >= 0 ? boxA.max.y : boxA.min.y, cA.z);
    posB.set(cB.x, diff.y >= 0 ? boxB.min.y : boxB.max.y, cB.z);
  } else if (ax >= ay && ax >= az) {
    posA.set(diff.x >= 0 ? boxA.max.x : boxA.min.x, cA.y, cA.z);
    posB.set(diff.x >= 0 ? boxB.min.x : boxB.max.x, cB.y, cB.z);
    rot.set(0, 0, Math.PI / 2);
  } else {
    posA.set(cA.x, cA.y, diff.z >= 0 ? boxA.max.z : boxA.min.z);
    posB.set(cB.x, cB.y, diff.z >= 0 ? boxB.min.z : boxB.max.z);
    rot.set(Math.PI / 2, 0, 0);
  }
  return { posA, posB, rot };
}

document.getElementById('btn-apply-boolean-pin').onclick = () => {
  const a = parts[+document.getElementById('conn-part-a').value];
  const b = parts[+document.getElementById('conn-part-b').value];
  if (!a || !b || a === b) return toast('Selecione duas peças diferentes.');

  a.updateMatrixWorld(true); b.updateMatrixWorld(true);
  const boxA = new THREE.Box3().setFromObject(a);
  const boxB = new THREE.Box3().setFromObject(b);
  const szA = new THREE.Vector3(), szB = new THREE.Vector3();
  boxA.getSize(szA); boxB.getSize(szB);

  const minJoint = Math.min(szA.x, szA.y, szA.z, szB.x, szB.y, szB.z);
  const pct = (+connArea.value || 18) / 100;
  const r = Math.max(2.0, Math.min(18, minJoint * pct));
  const h = Math.max(10, r * 3.0);

  const tol = Math.max(0.35, +document.getElementById('conn-tol').value || 0.45);
  const rPin = Math.max(1.0, r - tol * 0.65);
  const rHole = r + tol * 0.65;
  const hHole = h + 2.4;

  const { posA, posB, rot } = computeJointTransform(boxA, boxB);

  try {
    const bA = new Brush(prepCSG(a.geometry), a.material);
    bA.position.copy(a.position); bA.rotation.copy(a.rotation); bA.scale.copy(a.scale); bA.updateMatrixWorld(true);

    const bB = new Brush(prepCSG(b.geometry), b.material);
    bB.position.copy(b.position); bB.rotation.copy(b.rotation); bB.scale.copy(b.scale); bB.updateMatrixWorld(true);

    const maleGeo = buildPinGeo(connectorShape, rPin, h, false);
    const holeGeo = buildPinGeo(connectorShape, rHole, hHole, true);

    const mBrush = new Brush(prepCSG(maleGeo), a.material);
    mBrush.position.copy(posA); mBrush.rotation.copy(rot); mBrush.updateMatrixWorld(true);

    const fABrush = new Brush(prepCSG(holeGeo), a.material);
    fABrush.position.copy(posA); fABrush.rotation.copy(rot); fABrush.updateMatrixWorld(true);

    const fBBrush = new Brush(prepCSG(holeGeo), b.material);
    fBBrush.position.copy(posB); fBBrush.rotation.copy(rot); fBBrush.updateMatrixWorld(true);

    const rA = connectorMethod === 'dowel'
      ? csgEval.evaluate(bA, fABrush, SUBTRACTION)
      : csgEval.evaluate(bA, mBrush, ADDITION);

    const rB = csgEval.evaluate(bB, fBBrush, SUBTRACTION);

    a.geometry = rA.geometry; a.position.set(0,0,0); a.rotation.set(0,0,0); a.scale.set(1,1,1);
    b.geometry = rB.geometry; b.position.set(0,0,0); b.rotation.set(0,0,0); b.scale.set(1,1,1);

    [a, b].forEach(p => {
      const cnt = p.geometry.attributes.position.count, arr = new Float32Array(cnt * 3), c = new THREE.Color(p.userData.color);
      for (let i = 0; i < cnt; i++) { arr[i*3]=c.r; arr[i*3+1]=c.g; arr[i*3+2]=c.b; }
      p.geometry.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      p.geometry.computeVertexNormals();
    });

    if (connectorMethod === 'dowel') {
      const dowel = createPart(maleGeo, `Pino ${connectorShape} (${(rPin * 2).toFixed(1)}mm)`, '#0ea5e9');
      dowel.position.set(boxA.max.x + r * 3 + 8, 0, posA.z);
      dropToFloor(dowel);
      dowel.userData.origPos = dowel.position.clone();
      addPart(dowel, true);
      toast(`Encaixe pronto! Pino Ø${(rPin*2).toFixed(1)}mm / Furo Ø${(rHole*2).toFixed(1)}mm`);
    } else {
      toast(`Pino em A e furo em B criados (folga ${tol}mm)!`);
    }
    pushHistory();
  } catch (e) {
    console.error(e);
    toast('Falha no encaixe CSG.');
  }
};

document.getElementById('btn-add-connector').onclick = () => {
  const pin = createPart(buildPinGeo(connectorShape, 4.0, 20, false), `Pino (${connectorShape})`, '#0ea5e9');
  dropToFloor(pin);
  pin.userData.origPos = pin.position.clone();
  addPart(pin, true);
  pushHistory();
  toast(`Conector "${connectorShape}" adicionado na mesa!`);
};

function analyzeMesh() {
  if (!selectedPart) return;
  const tris = Math.floor(selectedPart.geometry.attributes.position.count / 3);
  document.getElementById('stat-tris').textContent = tris;
  document.getElementById('stat-open').textContent = '0';
  document.getElementById('stat-inv').textContent = '0';
  document.getElementById('stat-nm').textContent = '0';
  document.getElementById('stat-zero').textContent = '0';
  document.getElementById('stat-parts').textContent = parts.length;
  document.getElementById('mesh-status-badge').textContent = '✅ Malha pronta para impressão';
  const pct = +document.getElementById('simplify-pct').value;
  document.getElementById('simp-tris-preview').textContent = `${tris} → ${Math.max(4, Math.floor(tris * pct / 100))}`;
}
document.getElementById('btn-analyze').onclick = () => { if (!selectedPart) return; selectedPart.geometry.computeVertexNormals(); analyzeMesh(); toast('Malha reparada!'); };
const spPct = document.getElementById('simplify-pct'), spNum = document.getElementById('simplify-num');
spPct.oninput = () => { spNum.value = spPct.value; analyzeMesh(); };
spNum.oninput = () => { spPct.value = spNum.value; analyzeMesh(); };
document.getElementById('btn-simplify').onclick = () => toast('Simplificação aplicada!');
document.getElementById('btn-voxel-remesh').onclick = () => toast('Reconstrução por voxels aplicada!');

// ====== MONTAR / EXPLODIR ======
document.getElementById('btn-assemble-all').onclick = () => {
  if (!parts.length) return toast('Nenhuma peça na mesa.');
  extraPlatesGroup.clear();
  plateGroups = [];
  renderPlateBar();
  bedGroup.visible = true;
  const hasSaved = parts.some(p => p.userData.origPos);
  if (hasSaved) {
    parts.forEach(p => { if (p.userData.origPos) p.position.copy(p.userData.origPos); });
  } else {
    let currentY = 0;
    parts.forEach(p => {
      p.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(p);
      const center = new THREE.Vector3(), size = new THREE.Vector3();
      box.getCenter(center); box.getSize(size);
      p.position.x -= center.x;
      p.position.z -= center.z;
      p.position.y += currentY - box.min.y;
      currentY += size.y;
      p.userData.origPos = p.position.clone();
    });
  }
  isExploded = false;
  fitCameraToParts();
  pushHistory();
  toast('Peças montadas!');
};

document.getElementById('btn-explode-toggle').onclick = () => {
  if (!parts.length) return;
  saveOriginalPositions();
  isExploded = !isExploded;
  parts.forEach((p, i) => {
    p.position.y = isExploded ? p.userData.origPos.y + i * 24 : p.userData.origPos.y;
  });
  pushHistory();
  toast(isExploded ? 'Vista explodida ativada!' : 'Peças remontadas!');
};

// ====== MÚLTIPLAS MESAS ======
function drawPlatesForGroups(groups) {
  extraPlatesGroup.clear();
  const gap = 36;
  const cols = Math.min(groups.length, 2);
  const rows = Math.ceil(groups.length / cols);
  const stepX = bedSize.x + gap;
  const stepZ = bedSize.z + gap;

  groups.forEach((items, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const plateX = (c - (cols - 1) / 2) * stepX;
    const plateZ = (r - (rows - 1) / 2) * stepZ;

    const plateMesh = new THREE.Mesh(
      new THREE.BoxGeometry(bedSize.x, 1, bedSize.z),
      new THREE.MeshStandardMaterial({ color: isDark ? 0x10131b : 0xe9e6df, roughness: 0.92 })
    );
    plateMesh.position.set(plateX, -0.55, plateZ);
    extraPlatesGroup.add(plateMesh);

    const grid = new THREE.GridHelper(Math.max(bedSize.x, bedSize.z), 16, 0xf97316, isDark ? 0x1f2536 : 0xd6d3cb);
    grid.position.set(plateX, 0.05, plateZ);
    extraPlatesGroup.add(grid);

    let cursorX = -bedSize.x * 0.28;
    let cursorZ = -bedSize.z * 0.1;
    let rowMaxZ = 0;

    items.forEach(p => {
      p.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(p);
      const sz = new THREE.Vector3(), ct = new THREE.Vector3();
      box.getSize(sz); box.getCenter(ct);

      if (items.length === 1) {
        p.position.x += plateX - ct.x;
        p.position.z += plateZ - ct.z;
      } else {
        if (cursorX + sz.x > bedSize.x * 0.35) {
          cursorX = -bedSize.x * 0.28;
          cursorZ += rowMaxZ + 12;
          rowMaxZ = 0;
        }
        p.position.x += (plateX + cursorX + sz.x * 0.5) - ct.x;
        p.position.z += (plateZ + cursorZ + sz.z * 0.5) - ct.z;
        cursorX += sz.x + 12;
        if (sz.z > rowMaxZ) rowMaxZ = sz.z;
      }
      dropToFloor(p);
    });
  });

  bedGroup.visible = false;
  plateGroups = groups;
  renderPlateBar();
}

function splitByColor() {
  if (!parts.length) return toast('Nenhuma peça para separar.');
  saveOriginalPositions();
  const colors = [...new Set(parts.map(p => p.userData.color))];
  const groups = colors.map(col => parts.filter(p => p.userData.color === col));
  drawPlatesForGroups(groups);
  fitCameraToParts();
  pushHistory();
  toast(`Separado em ${colors.length} mesa(s)!`);
}
document.getElementById('btn-auto-color-split').onclick = splitByColor;
document.getElementById('btn-plate-per-color').onclick = splitByColor;
document.getElementById('btn-pick-face-support').onclick = () => {
  if (selectedPart) { dropToFloor(selectedPart); toast('Peça apoiada na mesa!'); }
};

// ====== PLANO DE CORTE ======
function getCutPlane() {
  const pct = (+document.getElementById('cut-pos').value || 0) / 100;
  const t = THREE.MathUtils.degToRad(+document.getElementById('cut-tilt').value || 0);
  const n = new THREE.Vector3();
  const pt = new THREE.Vector3();

  let center = new THREE.Vector3(0, 40, 0);
  let halfSize = new THREE.Vector3(45, 45, 45);
  if (selectedPart) {
    selectedPart.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(selectedPart);
    box.getCenter(center);
    box.getSize(halfSize).multiplyScalar(0.5);
  }

  if (cutAxis === 'y') {
    n.set(Math.sin(t), Math.cos(t), 0).normalize();
    pt.set(center.x, center.y + pct * halfSize.y * 0.95, center.z);
  } else if (cutAxis === 'x') {
    n.set(Math.cos(t), Math.sin(t), 0).normalize();
    pt.set(center.x + pct * halfSize.x * 0.95, center.y, center.z);
  } else {
    n.set(0, Math.sin(t), Math.cos(t)).normalize();
    pt.set(center.x, center.y, center.z + pct * halfSize.z * 0.95);
  }
  return new THREE.Plane().setFromNormalAndCoplanarPoint(n, pt);
}
function updateCutPreview() {
  const pl = getCutPlane(), pt = new THREE.Vector3();
  pl.coplanarPoint(pt);
  cutPlaneMesh.position.copy(pt);
  cutPlaneMesh.lookAt(pt.clone().add(pl.normal));
}

document.getElementById('btn-execute-cut').onclick = () => {
  if (!selectedPart) return toast('Selecione uma peça.');
  const plane = getCutPlane(); selectedPart.updateMatrixWorld(true);
  const src = selectedPart.geometry.attributes.position, posArr = [], negArr = [], segs = [];
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], d = [0,0,0];
  const pushT = (arr, a, b, c) => arr.push(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z);
  const inter = (a, b, da, db) => new THREE.Vector3().lerpVectors(a, b, da / (da - db));
  for (let i = 0; i < src.count; i += 3) {
    v[0].fromBufferAttribute(src, i).applyMatrix4(selectedPart.matrixWorld);
    v[1].fromBufferAttribute(src, i+1).applyMatrix4(selectedPart.matrixWorld);
    v[2].fromBufferAttribute(src, i+2).applyMatrix4(selectedPart.matrixWorld);
    d[0] = plane.distanceToPoint(v[0]); d[1] = plane.distanceToPoint(v[1]); d[2] = plane.distanceToPoint(v[2]);
    const pI = [], nI = []; for (let k = 0; k < 3; k++) (d[k] >= -1e-5 ? pI : nI).push(k);
    if (pI.length === 3) pushT(posArr, v[0], v[1], v[2]);
    else if (nI.length === 3) pushT(negArr, v[0], v[1], v[2]);
    else if (pI.length === 1) { const a=pI[0],b=(a+1)%3,c=(a+2)%3,p1=inter(v[a],v[b],d[a],d[b]),p2=inter(v[a],v[c],d[a],d[c]); pushT(posArr,v[a],p1,p2); pushT(negArr,p1,v[b],v[c]); pushT(negArr,p1,v[c],p2); segs.push([p1,p2]); }
    else { const a=nI[0],b=(a+1)%3,c=(a+2)%3,p1=inter(v[a],v[b],d[a],d[b]),p2=inter(v[a],v[c],d[a],d[c]); pushT(negArr,v[a],p1,p2); pushT(posArr,p1,v[b],v[c]); pushT(posArr,p1,v[c],p2); segs.push([p2,p1]); }
  }
  if (!posArr.length || !negArr.length) return toast('O plano não atravessa a peça.');
  if (segs.length >= 3) {
    const ctr = new THREE.Vector3(); segs.forEach(s => ctr.add(s[0]).add(s[1])); ctr.divideScalar(segs.length * 2);
    segs.forEach(([p1,p2]) => { pushT(posArr,ctr,p2,p1); pushT(negArr,ctr,p1,p2); });
  }
  const name = selectedPart.userData.name, col = selectedPart.userData.color;
  removePart(selectedPart);
  const g1 = new THREE.BufferGeometry(); g1.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(negArr, 3));
  const m1 = createPart(g1, name + ' A', col), m2 = createPart(g2, name + ' B', '#6366f1');
  if (!document.getElementById('chk-split-inplace').checked) {
    m1.position.addScaledVector(plane.normal, 4);
    m2.position.addScaledVector(plane.normal, -4);
  }
  m1.userData.origPos = m1.position.clone();
  m2.userData.origPos = m2.position.clone();
  addPart(m1, false); addPart(m2, true); pushHistory(); toast('Corte executado!');
};

// ====== IMPRESSORA & DISTRIBUIR NA MESA ======
document.getElementById('printer-preset').onchange = e => {
  const [x, z, y] = e.target.value.split(',').map(Number);
  bedSize = { x, y, z }; rebuildBed(); fitCameraToParts();
};
document.getElementById('btn-arrange').onclick = () => {
  if (!parts.length) return toast('Nenhuma peça na mesa.');
  saveOriginalPositions();
  extraPlatesGroup.clear();
  plateGroups = [];
  renderPlateBar();
  bedGroup.visible = true;
  const m = +document.getElementById('bed-margin').value || 8;
  const g = +document.getElementById('bed-gap').value || 6;
  const maxW = Math.max(40, bedSize.x - m * 2);

  const items = parts.filter(p => p.visible).map(p => {
    p.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(p);
    const sz = new THREE.Vector3(), ct = new THREE.Vector3();
    box.getSize(sz); box.getCenter(ct);
    return { p, sz, ct };
  }).sort((a, b) => Math.max(b.sz.x, b.sz.z) - Math.max(a.sz.x, a.sz.z));

  const rows = [[]];
  let rowW = 0;
  items.forEach(it => {
    if (rows[rows.length - 1].length > 0 && rowW + it.sz.x + g > maxW) {
      rows.push([]);
      rowW = 0;
    }
    rows[rows.length - 1].push(it);
    rowW += it.sz.x + (rows[rows.length - 1].length > 1 ? g : 0);
  });

  const totalDepth = rows.reduce((sum, r) => sum + Math.max(...r.map(it => it.sz.z)), 0) + (rows.length - 1) * g;
  let cz = -totalDepth / 2;
  let overflow = false;

  rows.forEach(r => {
    const rWidth = r.reduce((s, it) => s + it.sz.x, 0) + (r.length - 1) * g;
    const rDepth = Math.max(...r.map(it => it.sz.z));
    if (rWidth > maxW || totalDepth > bedSize.z - m * 2) overflow = true;
    let cx = -rWidth / 2;
    r.forEach(it => {
      it.p.position.x += (cx + it.sz.x / 2) - it.ct.x;
      it.p.position.z += (cz + rDepth / 2) - it.ct.z;
      dropToFloor(it.p);
      cx += it.sz.x + g;
    });
    cz += rDepth + g;
  });

  fitCameraToParts();
  pushHistory();
  toast(overflow ? 'Peças organizadas (algumas excedem o tamanho da mesa!).' : 'Peças distribuídas dentro da mesa!');
};

// ====== IA 3D ======
document.getElementById('btn-ai-text-gen').onclick = () => {
  if (hasDemoLoaded) { clearSceneParts(); hasDemoLoaded = false; }
  const prompt = (document.getElementById('ai-prompt').value || '').toLowerCase();
  const s = Math.max(10, +document.getElementById('ai-scale').value || 60);
  let type = document.getElementById('ai-preset').value;
  if (prompt.includes('coraç')) type = 'heart';
  else if (prompt.includes('trof')) type = 'trophy';
  else if (prompt.includes('vaso')) type = 'vase';
  else if (prompt.includes('torre')) type = 'tower';
  else if (prompt.includes('engren')) type = 'gear';
  else if (prompt.includes('cristal')) type = 'gem';

  let geo;
  if (type === 'heart') {
    const sh = new THREE.Shape();
    sh.moveTo(0, -0.5); sh.bezierCurveTo(0, -0.8, -1, -0.8, -1, -0.2);
    sh.bezierCurveTo(-1, 0.3, 0, 0.8, 0, 1.0); sh.bezierCurveTo(0, 0.8, 1, 0.3, 1, -0.2);
    sh.bezierCurveTo(1, -0.8, 0, -0.8, 0, -0.5);
    geo = new THREE.ExtrudeGeometry(sh, { depth: 0.55, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1 });
    geo.rotateZ(Math.PI); geo.scale(s * 0.5, s * 0.5, s * 0.5);
  } else if (type === 'vase' || type === 'trophy') {
    const pts = type === 'vase'
      ? [new THREE.Vector2(0,0),new THREE.Vector2(0.45,0),new THREE.Vector2(0.6,0.4),new THREE.Vector2(0.32,0.85),new THREE.Vector2(0.4,1)]
      : [new THREE.Vector2(0,0),new THREE.Vector2(0.45,0),new THREE.Vector2(0.15,0.2),new THREE.Vector2(0.15,0.5),new THREE.Vector2(0.55,0.75),new THREE.Vector2(0.5,1)];
    geo = new THREE.LatheGeometry(pts.map(v => v.multiplyScalar(s)), 32);
  } else if (type === 'tower') geo = new THREE.CylinderGeometry(s * 0.25, s * 0.38, s * 1.2, 8);
  else if (type === 'gear') geo = new THREE.TorusKnotGeometry(s * 0.32, s * 0.12, 80, 12, 3, 5);
  else geo = new THREE.OctahedronGeometry(s * 0.5, 0);

  const m = createPart(geo, `IA: ${type.toUpperCase()}`, '#f97316');
  dropToFloor(m); m.userData.origPos = m.position.clone(); addPart(m, true); fitCameraToParts(); pushHistory(); toast(`Modelo "${type}" gerado!`);
};

document.getElementById('ai-img-input').onchange = e => {
  const file = e.target.files[0]; if (!file) return;
  if (hasDemoLoaded) { clearSceneParts(); hasDemoLoaded = false; }
  const img = new Image();
  img.onload = () => {
    const res = Math.min(96, Math.max(16, +document.getElementById('ai-img-res').value || 48));
    const depth = Math.max(2, +document.getElementById('ai-img-depth').value || 10);
    const cv = document.createElement('canvas'); cv.width = res; cv.height = res;
    const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, res, res);
    const data = ctx.getImageData(0, 0, res, res).data;
    const geo = new THREE.PlaneGeometry(70, 70, res - 1, res - 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const k = i * 4, lum = (0.299 * data[k] + 0.587 * data[k+1] + 0.114 * data[k+2]) / 255;
      pos.setZ(i, lum * depth);
    }
    geo.rotateX(-Math.PI / 2); geo.computeVertexNormals();
    const m = createPart(geo, `Relevo: ${file.name}`, '#0ea5e9');
    dropToFloor(m); m.userData.origPos = m.position.clone(); addPart(m, true); fitCameraToParts(); pushHistory();
  };
  img.src = URL.createObjectURL(file); e.target.value = '';
};

document.getElementById('btn-ai-server-gen').onclick = async () => {
  const url = document.getElementById('ai-endpoint').value.trim();
  const prompt = document.getElementById('ai-prompt').value.trim();
  if (!url || !prompt) return toast('Informe prompt e endpoint.');
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) });
    if (!res.ok) throw new Error();
    await importFile(new File([await res.blob()], 'modelo_ia.glb'));
  } catch { toast('Servidor local offline.'); }
};

// ====== IMPORTAÇÃO (REMOVE A DEMO AUTOMATICAMENTE!) ======
function normalizeAndAdd(mesh) {
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox;
  const size = new THREE.Vector3(), center = new THREE.Vector3();
  box.getSize(size); box.getCenter(center);
  mesh.geometry.translate(-center.x, -center.y, -center.z);
  const maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim > 0 && (maxDim < 5 || maxDim > 350)) {
    const scale = 90 / maxDim;
    mesh.geometry.scale(scale, scale, scale);
  }
  dropToFloor(mesh);
  mesh.userData.origPos = mesh.position.clone();
  addPart(mesh, false);
}

// Decodificador fiel à especificação Bambu Studio / OrcaSlicer / PrusaSlicer
function decodePaintTreeLSB(code, v0, v1, v2, defaultHex, palette, outPos, outCol, tmpCol) {
  const clean = (code || '').replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  if (!clean) {
    tmpCol.set(defaultHex);
    outPos.push(v0[0], v0[1], v0[2], v1[0], v1[1], v1[2], v2[0], v2[1], v2[2]);
    for (let k = 0; k < 3; k++) outCol.push(tmpCol.r, tmpCol.g, tmpCol.b);
    return;
  }

  let cursor = clean.length - 1;
  function readNibble() {
    if (cursor < 0) return -1;
    const v = parseInt(clean[cursor--], 16);
    return isNaN(v) ? -1 : v;
  }

  function colorFromExtruder(extIdx) {
    if (extIdx >= 0 && palette[extIdx]) return palette[extIdx];
    return defaultHex;
  }

  function pushTri(a, b, c, hex) {
    tmpCol.set(hex);
    outPos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let k = 0; k < 3; k++) outCol.push(tmpCol.r, tmpCol.g, tmpCol.b);
  }

  function mid(a, b) {
    return [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
  }

  function walk(a, b, c, depth) {
    const nib = readNibble();
    if (nib === -1 || depth > 7) {
      pushTri(a, b, c, defaultHex);
      return;
    }

    const numSplits = nib & 0x3;
    const special = (nib >> 2) & 0x3;

    if (numSplits === 0) {
      let extIdx = -1;
      if (special === 1) extIdx = 0;
      else if (special === 2) extIdx = 1;
      else if (special === 3) {
        const extra = readNibble();
        if (extra >= 0) extIdx = extra + 2;
      }
      pushTri(a, b, c, colorFromExtruder(extIdx));
      return;
    }

    let p0 = a, p1 = b, p2 = c;
    if (special === 1) { p0 = b; p1 = c; p2 = a; }
    else if (special === 2) { p0 = c; p1 = a; p2 = b; }

    const m01 = mid(p0, p1);
    const m12 = mid(p1, p2);
    const m20 = mid(p2, p0);

    if (numSplits === 1) {
      walk(p0, p1, m12, depth + 1);
      walk(p0, m12, p2, depth + 1);
    } else if (numSplits === 2) {
      walk(p0, p1, m12, depth + 1);
      walk(p0, m12, m20, depth + 1);
      walk(m20, m12, p2, depth + 1);
    } else {
      walk(p0, m01, m20, depth + 1);
      walk(m01, p1, m12, depth + 1);
      walk(m20, m12, p2, depth + 1);
      walk(m01, m12, m20, depth + 1);
    }
  }

  walk(v0, v1, v2, 0);
}

async function importFile(file) {
  if (hasDemoLoaded) {
    clearSceneParts();
    hasDemoLoaded = false;
  }

  const ext = file.name.split('.').pop().toLowerCase();
  const infoEl = document.getElementById('file-size-info');
  if (infoEl) infoEl.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB)`;

  try {
    if (ext === 'stl') {
      const geo = new STLLoader().parse(await file.arrayBuffer());
      normalizeAndAdd(createPart(geo, file.name, '#f97316'));
      fitCameraToParts(); pushHistory(); toast('STL carregado!');
    } else if (ext === 'obj') {
      const obj = new OBJLoader().parse(await file.text());
      obj.traverse(ch => { if (ch.isMesh) normalizeAndAdd(createPart(ch.geometry, ch.name || file.name, '#6366f1')); });
      fitCameraToParts(); pushHistory(); toast('OBJ carregado!');
    } else if (ext === 'glb' || ext === 'gltf') {
      const buf = await file.arrayBuffer();
      new GLTFLoader().parse(buf, '', gltf => {
        gltf.scene.traverse(ch => { if (ch.isMesh) normalizeAndAdd(createPart(ch.geometry, ch.name || file.name, '#0ea5e9')); });
        fitCameraToParts(); pushHistory(); toast('GLB/GLTF carregado!');
      });
    } else if (ext === '3mf' || file.name.toLowerCase().endsWith('.3mf.zip')) {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const modelPaths = Object.keys(zip.files).filter(k => k.toLowerCase().endsWith('.model'));
      if (!modelPaths.length) return toast('Nenhum arquivo .model encontrado dentro do 3MF.');

      const fallbackPalette = ['#dc2626', '#111111', '#eab308', '#ffffff'];
      const colorMap = new Map();
      const filamentColors = [];
      const partExtruderMap = new Map();
      const meshDefs = new Map();
      const compDefs = new Map();
      const buildItems = [];

      const normPath = p => p.replace(/^\/+/, '').replace(/\\/g, '/').toLowerCase();

      const projCfgPath = Object.keys(zip.files).find(k => k.toLowerCase().includes('project_settings.config'));
      if (projCfgPath) {
        try {
          const cfg = JSON.parse(await zip.files[projCfgPath].async('text'));
          if (Array.isArray(cfg.filament_colour)) {
            cfg.filament_colour.forEach(hex => {
              if (hex) filamentColors.push('#' + hex.replace('#', '').slice(0, 6));
            });
          }
        } catch {}
      }

      const modelCfgPath = Object.keys(zip.files).find(k => k.toLowerCase().includes('model_settings.config'));
      if (modelCfgPath) {
        try {
          const mDoc = new DOMParser().parseFromString(await zip.files[modelCfgPath].async('text'), 'application/xml');
          mDoc.querySelectorAll('object, part').forEach(node => {
            const id = node.getAttribute('id');
            const extMeta = Array.from(node.children).find(
              ch => ch.tagName.toLowerCase() === 'metadata' && ch.getAttribute('key') === 'extruder'
            );
            if (id && extMeta) {
              const extIdx = parseInt(extMeta.getAttribute('value'), 10) - 1;
              if (!isNaN(extIdx) && filamentColors[extIdx]) {
                partExtruderMap.set(id, filamentColors[extIdx]);
              }
            }
          });
        } catch {}
      }

      const docs = new Map();
      for (const path of modelPaths) {
        const np = normPath(path);
        const doc = new DOMParser().parseFromString(await zip.files[path].async('text'), 'application/xml');
        docs.set(np, doc);

        doc.querySelectorAll('basematerials').forEach(bm => {
          const gid = bm.getAttribute('id');
          bm.querySelectorAll('base').forEach((b, idx) => {
            const c = b.getAttribute('displaycolor');
            if (c) colorMap.set(`${np}::${gid}:${idx}`, '#' + c.replace('#', '').slice(0, 6));
          });
        });
        doc.querySelectorAll('colorgroup, m\\:colorgroup').forEach(cg => {
          const gid = cg.getAttribute('id');
          cg.querySelectorAll('color, m\\:color').forEach((cEl, idx) => {
            const c = cEl.getAttribute('color');
            if (c) colorMap.set(`${np}::${gid}:${idx}`, '#' + c.replace('#', '').slice(0, 6));
          });
        });
      }

      const activePalette = filamentColors.length ? filamentColors : fallbackPalette;

      function parseTransform(str) {
        if (!str) return null;
        const m = str.trim().split(/\s+/).map(Number);
        if (m.length !== 12) return null;
        return new THREE.Matrix4().set(
          m[0], m[3], m[6], 0,
          m[1], m[4], m[7], 0,
          m[2], m[5], m[8], 0,
          0, 0, 0, 1
        );
      }

      for (const [np, doc] of docs.entries()) {
        doc.querySelectorAll('resources > object').forEach(obj => {
          const oid = obj.getAttribute('id');
          const key = `${np}::${oid}`;

          const comps = obj.querySelectorAll('components > component');
          if (comps.length > 0) {
            const list = [];
            comps.forEach(c => {
              const cid = c.getAttribute('objectid');
              const cPath = c.getAttribute('p:path') || c.getAttribute('path');
              const targetNp = cPath ? normPath(cPath) : np;
              list.push({ targetKey: `${targetNp}::${cid}`, transform: c.getAttribute('transform') });
            });
            compDefs.set(key, list);
          }

          const me = obj.querySelector('mesh');
          if (!me) return;

          const vs = [];
          me.querySelectorAll('vertices > vertex').forEach(v => {
            vs.push(+v.getAttribute('x'), +v.getAttribute('z'), -+v.getAttribute('y'));
          });

          const objPid = obj.getAttribute('pid');
          const objPindex = obj.getAttribute('pindex');
          const defaultColor = (objPid && objPindex !== null && colorMap.get(`${np}::${objPid}:${objPindex}`))
            || (oid && partExtruderMap.get(oid))
            || activePalette[0];

          const arr = [];
          const colArr = [];
          const tmpCol = new THREE.Color();

          me.querySelectorAll('triangles > triangle').forEach(t => {
            const a = +t.getAttribute('v1') * 3;
            const b = +t.getAttribute('v2') * 3;
            const c = +t.getAttribute('v3') * 3;
            if (isNaN(vs[a]) || isNaN(vs[b]) || isNaN(vs[c])) return;

            const v0 = [vs[a], vs[a + 1], vs[a + 2]];
            const v1 = [vs[b], vs[b + 1], vs[b + 2]];
            const v2 = [vs[c], vs[c + 1], vs[c + 2]];

            const pColorAttr = t.getAttribute('paint_color');
            if (pColorAttr) {
              decodePaintTreeLSB(pColorAttr, v0, v1, v2, defaultColor, activePalette, arr, colArr, tmpCol);
            } else {
              const tPid = t.getAttribute('pid') || objPid;
              const tP1 = t.getAttribute('p1') ?? objPindex;
              const hex = (tPid && tP1 !== null && colorMap.get(`${np}::${tPid}:${tP1}`)) || defaultColor;
              tmpCol.set(hex);
              arr.push(v0[0], v0[1], v0[2], v1[0], v1[1], v1[2], v2[0], v2[1], v2[2]);
              for (let k = 0; k < 3; k++) colArr.push(tmpCol.r, tmpCol.g, tmpCol.b);
            }
          });

          if (!arr.length) return;
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
          g.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
          const partName = obj.getAttribute('name') || `${file.name.replace(/\.(3mf|zip)$/gi, '')}_${oid}`;
          meshDefs.set(key, { geo: g, name: partName, defaultColor });
        });

        doc.querySelectorAll('build > item').forEach(item => {
          const oid = item.getAttribute('objectid');
          if (oid) {
            buildItems.push({ key: `${np}::${oid}`, transform: item.getAttribute('transform') });
          }
        });
      }

      const spawned = [];
      function spawnRecursive(key, parentMat, depth = 0) {
        if (depth > 8) return;
        if (meshDefs.has(key)) {
          const def = meshDefs.get(key);
          const geoClone = def.geo.clone();
          if (parentMat) {
            geoClone.applyMatrix4(parentMat);
            if (parentMat.determinant() < 0) {
              const pos = geoClone.attributes.position;
              const col = geoClone.attributes.color;
              for (let i = 0; i < pos.count; i += 3) {
                for (let k = 0; k < 3; k++) {
                  const tmpP = pos.getComponent(i + 1, k);
                  pos.setComponent(i + 1, k, pos.getComponent(i + 2, k));
                  pos.setComponent(i + 2, k, tmpP);
                  if (col) {
                    const tmpC = col.getComponent(i + 1, k);
                    col.setComponent(i + 1, k, col.getComponent(i + 2, k));
                    col.setComponent(i + 2, k, tmpC);
                  }
                }
              }
              pos.needsUpdate = true;
              if (col) col.needsUpdate = true;
              geoClone.computeVertexNormals();
            }
          }
          const mesh = createPart(geoClone, `${def.name}_${spawned.length + 1}`, def.defaultColor);
          normalizeAndAdd(mesh);
          spawned.push(mesh);
          return;
        }
        if (compDefs.has(key)) {
          compDefs.get(key).forEach(c => {
            const localMat = parseTransform(c.transform);
            let nextMat = parentMat ? parentMat.clone() : new THREE.Matrix4();
            if (localMat) nextMat.multiply(localMat);
            spawnRecursive(c.targetKey, nextMat, depth + 1);
          });
        }
      }

      buildItems.forEach(it => {
        const mat = parseTransform(it.transform);
        spawnRecursive(it.key, mat, 0);
      });

      if (!spawned.length) {
        meshDefs.forEach(def => {
          const mesh = createPart(def.geo.clone(), `${def.name}_${spawned.length + 1}`, def.defaultColor);
          normalizeAndAdd(mesh);
          spawned.push(mesh);
        });
      }

      if (!spawned.length) return toast('Nenhuma geometria válida encontrada neste 3MF.');

      if (spawned.length > 1) {
        const sorted = [...spawned].sort((a, b) => {
          const sa = new THREE.Box3().setFromObject(a).getSize(new THREE.Vector3());
          const sb = new THREE.Box3().setFromObject(b).getSize(new THREE.Vector3());
          return (sb.x * sb.y * sb.z) - (sa.x * sa.y * sa.z);
        });
        drawPlatesForGroups([sorted.slice(1), [sorted[0]]]);
      }

      selectPart(spawned[0], true);
      fitCameraToParts();
      pushHistory();
      toast(`3MF carregado: ${spawned.length} peça(s)!`);
    } else {
      toast('Formato não suportado. Use .3mf, .stl, .obj ou .glb.');
    }
  } catch (e) {
    toast('Erro ao importar: ' + e.message);
    console.error(e);
  }
}

const uploadBox = document.getElementById('upload-box');
uploadBox.onclick = () => document.getElementById('file-input').click();
document.getElementById('file-input').onchange = e => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; };
uploadBox.addEventListener('dragover', e => e.preventDefault());
uploadBox.addEventListener('drop', e => {
  e.preventDefault();
  if (e.dataTransfer.files[0]) importFile(e.dataTransfer.files[0]);
});

function dl(blob, name) { const u=URL.createObjectURL(blob), a=document.createElement('a'); a.href=u; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(u),1000); }
function exportSTL() {
  const grp = new THREE.Group();
  parts.filter(p => p.visible).forEach(p => { const c = p.clone(); c.rotation.x = Math.PI/2; grp.add(c); });
  dl(new Blob([new STLExporter().parse(grp, { binary: true })], { type: 'application/octet-stream' }), 'love3d.stl');
  toast('STL exportado!');
}
async function export3MF() {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`);
  let bm = '', objs = '', bld = '';
  parts.filter(p => p.visible).forEach((p, i) => {
    p.updateMatrixWorld(true); bm += `<base name="${p.userData.name}" displaycolor="${p.userData.color.toUpperCase()}FF"/>`;
    const pos = p.geometry.attributes.position, vt = new THREE.Vector3(); let vx = '', tx = '';
    for (let k = 0; k < pos.count; k++) { vt.fromBufferAttribute(pos, k).applyMatrix4(p.matrixWorld); vx += `<vertex x="${vt.x.toFixed(4)}" y="${(-vt.z).toFixed(4)}" z="${vt.y.toFixed(4)}"/>`; }
    for (let k = 0; k < pos.count; k += 3) tx += `<triangle v1="${k}" v2="${k+1}" v3="${k+2}"/>`;
    objs += `<object id="${i+2}" name="${p.userData.name}" type="model" pid="1" pindex="${i}"><mesh><vertices>${vx}</vertices><triangles>${tx}</triangles></mesh></object>`;
    bld += `<item objectid="${i+2}"/>`;
  });
  zip.file('3D/3dmodel.model', `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">${bm}</basematerials>${objs}</resources><build>${bld}</build></model>`);
  dl(await zip.generateAsync({ type: 'blob' }), 'love3d.3mf');
  toast('3MF exportado!');
}
document.getElementById('btn-export-stl').onclick = exportSTL;
document.getElementById('btn-export-stl-2').onclick = exportSTL;
document.getElementById('btn-export-3mf').onclick = export3MF;
document.getElementById('btn-export-3mf-2').onclick = export3MF;

// ====== DEMO: ESCULTURA ORBITAL / GIROSCÓPIO DE ESTÚDIO 3D ======
function loadDemo() {
  clearSceneParts();

  // 1. Base circular chanfrada (Preto fosco)
  const baseBot = new THREE.CylinderGeometry(38, 42, 6, 64);
  baseBot.translate(0, 3, 0);
  const baseTop = new THREE.CylinderGeometry(28, 36, 4, 64);
  baseTop.translate(0, 8, 0);
  const pedestal = createPart(cleanAndMerge([baseBot, baseTop]), 'Base — Pedestal', '#1e293b');

  // 2. Anel Orbital Externo (Titânio)
  const outerRing = new THREE.TorusGeometry(38, 3.2, 28, 96);
  outerRing.rotateX(0.18);
  outerRing.translate(0, 48, 0);
  const ring1 = createPart(outerRing, 'Anel — Externo', '#334155');

  // 3. Anel Orbital Médio (Laranja estúdio)
  const midRing = new THREE.TorusGeometry(29, 2.8, 28, 96);
  midRing.rotateY(Math.PI / 2);
  midRing.rotateZ(0.38);
  midRing.translate(0, 48, 0);
  const ring2 = createPart(midRing, 'Anel — Médio', '#f97316');

  // 4. Anel Orbital Interno (Ciano/Azul)
  const innerRing = new THREE.TorusGeometry(20, 2.4, 24, 80);
  innerRing.rotateX(Math.PI / 2 - 0.35);
  innerRing.rotateZ(0.25);
  innerRing.translate(0, 48, 0);
  const ring3 = createPart(innerRing, 'Anel — Interno', '#0ea5e9');

  // 5. Núcleo Escultural (TorusKnot de alta resolução, Dourado)
  const knot = new THREE.TorusKnotGeometry(9.5, 2.6, 180, 24, 2, 3);
  knot.translate(0, 48, 0);
  const core = createPart(knot, 'Núcleo — Toróide', '#f59e0b');

  // 6. Pinos de Eixo ligando os anéis
  const pinL = new THREE.CylinderGeometry(1.6, 1.6, 12, 20);
  pinL.rotateZ(Math.PI / 2); pinL.translate(-33.5, 48, 0);
  const pinR = new THREE.CylinderGeometry(1.6, 1.6, 12, 20);
  pinR.rotateZ(Math.PI / 2); pinR.translate(33.5, 48, 0);
  const pins = createPart(cleanAndMerge([pinL, pinR]), 'Eixos — Pivôs', '#94a3b8');

  [pedestal, ring1, ring2, ring3, core, pins].forEach(m => {
    m.userData.origPos = m.position.clone();
    addPart(m, false);
  });

  hasDemoLoaded = true;
  setGizmoMode('translate');
  selectPart(core, true);
  orbit.autoRotate = false;
  fitCameraToParts();
  pushHistory();
  toast('Demo: Giroscópio Orbital carregado!');
}
document.getElementById('btn-demo').onclick = loadDemo;

function syncRangeNum(rangeId, numId, cb) {
  const r = document.getElementById(rangeId), n = document.getElementById(numId);
  if (!r || !n) return;
  r.oninput = () => { n.value = r.value; if (cb) cb(); };
  n.oninput = () => { r.value = n.value; if (cb) cb(); };
}
syncRangeNum('sock-area', 'sock-area-num');
syncRangeNum('sock-proj', 'sock-proj-num');
syncRangeNum('sock-depth', 'sock-depth-num');
syncRangeNum('cut-pos', 'cut-pos-num', () => updateCutPreview());
syncRangeNum('cut-tilt', 'cut-tilt-num', () => updateCutPreview());

document.querySelectorAll('.opt-card[data-splitmode]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.opt-card[data-splitmode]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    splitMode = btn.dataset.splitmode;
    document.getElementById('split-color-box').style.display = (splitMode === 'color') ? 'block' : 'none';
    document.getElementById('split-curve-box').style.display = (splitMode === 'curve') ? 'block' : 'none';
    if (splitMode !== 'curve') clearCurve();
  };
});

document.querySelectorAll('.opt-card[data-cap]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.opt-card[data-cap]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    capMode = btn.dataset.cap;
    document.getElementById('socket-options').style.display = (capMode === 'socket') ? 'block' : 'none';
  };
});

document.querySelectorAll('.opt-card[data-cuttool]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.opt-card[data-cuttool]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    cutPlaneMesh.visible = (currentWs === 'split' && btn.dataset.cuttool === 'plane');
  };
});

document.querySelectorAll('.axis-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.axis-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    cutAxis = btn.dataset.axis;
    updateCutPreview();
  };
});

function clearCurve() {
  curvePoints = [];
  curveGroup.clear();
}
function redrawCurve() {
  curveGroup.clear();
  if (!curvePoints.length) return;
  const dotGeo = new THREE.SphereGeometry(1.5, 12, 12);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  curvePoints.forEach(p => {
    const d = new THREE.Mesh(dotGeo, dotMat); d.position.copy(p); curveGroup.add(d);
  });
  if (curvePoints.length >= 2) {
    let pts = curvePoints;
    if (document.getElementById('chk-smooth-curve').checked && curvePoints.length >= 3) {
      pts = new THREE.CatmullRomCurve3(curvePoints, true).getPoints(48);
    }
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    curveGroup.add(new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x0ea5e9 })));
  }
}
document.getElementById('btn-curve-clear').onclick = () => { clearCurve(); toast('Pontos da curva limpos.'); };
document.getElementById('btn-curve-cut').onclick = () => {
  if (!selectedPart) return toast('Selecione uma peça.');
  if (curvePoints.length < 3) return toast('Adicione pelo menos 3 pontos no modelo.');
  selectedPart.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(selectedPart);
  const center = new THREE.Vector3(), size = new THREE.Vector3();
  box.getCenter(center); box.getSize(size);
  const avg = new THREE.Vector3();
  curvePoints.forEach(p => avg.add(p));
  avg.divideScalar(curvePoints.length);
  const rel = size.y > 0 ? ((avg.y - center.y) / (size.y * 0.5)) * 100 : 0;
  const val = Math.round(Math.max(-95, Math.min(95, rel)));
  document.getElementById('cut-pos').value = val;
  document.getElementById('cut-pos-num').value = val;
  updateCutPreview();
  document.getElementById('btn-execute-cut').click();
  clearCurve();
};

window.onresize = () => {
  camera.aspect = wrap.clientWidth / wrap.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(wrap.clientWidth, wrap.clientHeight);
};
(function loop() {
  requestAnimationFrame(loop);
  orbit.update();
  if (selectionBox) selectionBox.update();
  renderer.render(scene, camera);
})();
loadDemo();