import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x110b1c);

const wrap = document.getElementById('viewport');
const camera = new THREE.PerspectiveCamera(45, wrap.clientWidth / wrap.clientHeight, 0.1, 5000);
camera.position.set(160, 145, 190);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(wrap.clientWidth, wrap.clientHeight);
wrap.appendChild(renderer.domElement);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;

// TransformControls SEMPRE disponível para mexer na peça
const transformCtrl = new TransformControls(camera, renderer.domElement);
transformCtrl.setSize(0.95);
let isDraggingGizmo = false;
transformCtrl.addEventListener('dragging-changed', e => {
  isDraggingGizmo = e.value;
  orbit.enabled = !e.value;
  if (!e.value) {
    updateTransformUI();
    pushHistory();
  }
});
transformCtrl.addEventListener('objectChange', updateTransformUI);
// Three.js 0.160: TransformControls ainda é um Object3D e deve ser adicionado diretamente à cena.
// getHelper() pertence à API de versões mais novas e não existe nesta versão.
const transformHelper = transformCtrl;
scene.add(transformCtrl);

// Iluminação gamer/romântica
scene.add(new THREE.HemisphereLight(0xffe4f0, 0x241438, 1.15));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.0);
keyLight.position.set(140, 220, 140);
scene.add(keyLight);
const pinkRim = new THREE.DirectionalLight(0xff3e8a, 0.65);
pinkRim.position.set(-150, 90, -100);
scene.add(pinkRim);
const purpleRim = new THREE.DirectionalLight(0xa855f7, 0.45);
purpleRim.position.set(120, 60, -140);
scene.add(purpleRim);

let bedSize = { x: 220, y: 250, z: 220 };
const bedGroup = new THREE.Group();
scene.add(bedGroup);
function rebuildBed() {
  bedGroup.clear();
  const grid = new THREE.GridHelper(Math.max(bedSize.x, bedSize.z), 22, 0xff3e8a, 0x2d1e46);
  bedGroup.add(grid);
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(bedSize.x, 1, bedSize.z),
    new THREE.MeshStandardMaterial({ color: 0x171026, roughness: 0.9, metalness: 0.15 })
  );
  plate.position.y = -0.55;
  bedGroup.add(plate);
  const box = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(bedSize.x, bedSize.y, bedSize.z)),
    new THREE.LineBasicMaterial({ color: 0xff3e8a, transparent: true, opacity: 0.25 })
  );
  box.position.y = bedSize.y / 2;
  bedGroup.add(box);
}
rebuildBed();

const cutPlaneMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(240, 240),
  new THREE.MeshBasicMaterial({ color: 0xff3e8a, side: THREE.DoubleSide, transparent: true, opacity: 0.28, depthWrite: false })
);
cutPlaneMesh.visible = false;
scene.add(cutPlaneMesh);

let parts = [];
let selectedPart = null;
let currentTool = 'color-split';
let gizmoMode = 'translate';
let capMethod = 'flat';
let history = [];
let historyIndex = -1;
let seq = 1;

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.style.display = 'none'; }, 2600);
}

function createPart(geo, name, color = '#ff3e8a') {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: 0.38,
    metalness: 0.12,
    side: THREE.DoubleSide
  }));
  mesh.userData.name = name || ('Peça ' + seq++);
  mesh.userData.color = color;
  mesh.userData.origPos = null;
  return mesh;
}

function addPart(mesh, sel = true) {
  scene.add(mesh);
  parts.push(mesh);
  renderParts();
  if (sel) selectPart(mesh);
}

function setGizmoMode(mode) {
  gizmoMode = mode;
  transformCtrl.setMode(mode);
  document.getElementById('mode-translate').classList.toggle('active-mode', mode === 'translate');
  document.getElementById('mode-rotate').classList.toggle('active-mode', mode === 'rotate');
  document.getElementById('mode-scale').classList.toggle('active-mode', mode === 'scale');
}

document.getElementById('mode-translate').onclick = () => setGizmoMode('translate');
document.getElementById('mode-rotate').onclick = () => setGizmoMode('rotate');
document.getElementById('mode-scale').onclick = () => setGizmoMode('scale');

window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  const k = e.key.toLowerCase();
  if (k === 'w') setGizmoMode('translate');
  else if (k === 'e') setGizmoMode('rotate');
  else if (k === 'r') setGizmoMode('scale');
  else if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); restoreHistory(historyIndex - 1); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); restoreHistory(historyIndex + 1); }
});

function selectPart(mesh) {
  selectedPart = mesh;
  if (mesh && currentTool !== 'cut') {
    transformCtrl.attach(mesh);
    transformCtrl.setMode(gizmoMode);
  } else {
    transformCtrl.detach();
  }
  renderParts();
  updateTransformUI();

  const box = document.getElementById('selected-regions-box');
  if (box) {
    if (mesh) {
      box.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;color:#fff;font-weight:600;">
        <span style="width:11px;height:11px;border-radius:3px;background:${mesh.userData.color};border:1px solid rgba(255,255,255,0.4);"></span>
        ${mesh.userData.name}
      </span>`;
    } else {
      box.textContent = 'Clique em uma peça no modelo 3D.';
    }
  }
}

function dropToFloor(m) {
  m.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m);
  m.position.y -= box.min.y;
}

function renderParts() {
  document.getElementById('parts-count').textContent = parts.length;
  const list = document.getElementById('parts-list');
  list.innerHTML = '';
  parts.forEach(p => {
    const div = document.createElement('div');
    div.className = 'part-item' + (p === selectedPart ? ' selected' : '');
    div.innerHTML = `<div class="part-dot" style="background:${p.userData.color}"></div>
      <div class="part-name" title="${p.userData.name}">${p.userData.name}</div>
      <button data-a="vis">${p.visible ? '👁' : '🚫'}</button>
      <button data-a="del">✕</button>`;
    div.onclick = e => {
      if (e.target.dataset?.a === 'vis') { p.visible = !p.visible; renderParts(); return; }
      if (e.target.dataset?.a === 'del') { removePart(p); return; }
      if (currentTool === 'paint') {
        const c = document.getElementById('paint-color').value;
        p.userData.color = c; p.material.color.set(c); renderParts(); pushHistory(); toast('Peça pintada!');
      }
      selectPart(p);
    };
    list.appendChild(div);
  });
}

function removePart(m) {
  const i = parts.indexOf(m);
  if (i === -1) return;
  if (selectedPart === m) { transformCtrl.detach(); selectedPart = null; }
  scene.remove(m); parts.splice(i, 1); renderParts(); pushHistory();
}

// Histórico
function pushHistory() {
  if (historyIndex < history.length - 1) history = history.slice(0, historyIndex + 1);
  history.push(parts.map(p => ({
    name: p.userData.name, color: p.userData.color, visible: p.visible,
    pos: p.position.toArray(), rot: [p.rotation.x, p.rotation.y, p.rotation.z], scale: p.scale.toArray(),
    positions: new Float32Array(p.geometry.attributes.position.array)
  })));
  if (history.length > 20) history.shift();
  historyIndex = history.length - 1;
  document.getElementById('btn-undo').disabled = historyIndex <= 0;
  document.getElementById('btn-redo').disabled = historyIndex >= history.length - 1;
}
function restoreHistory(idx) {
  if (idx < 0 || idx >= history.length) return;
  historyIndex = idx;
  parts.forEach(p => scene.remove(p));
  parts = []; transformCtrl.detach(); selectedPart = null;
  history[idx].forEach(it => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(it.positions), 3));
    const m = createPart(g, it.name, it.color);
    m.visible = it.visible; m.position.fromArray(it.pos); m.rotation.set(...it.rot); m.scale.fromArray(it.scale);
    addPart(m, false);
  });
  if (parts.length) selectPart(parts[0]);
  document.getElementById('btn-undo').disabled = historyIndex <= 0;
  document.getElementById('btn-redo').disabled = historyIndex >= history.length - 1;
}
document.getElementById('btn-undo').onclick = () => restoreHistory(historyIndex - 1);
document.getElementById('btn-redo').onclick = () => restoreHistory(historyIndex + 1);

// Troca de ferramentas (MANTENDO o gizmo de movimento ativo!)
document.querySelectorAll('.tool-card').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.tool-card').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentTool = btn.dataset.tool;
    document.querySelectorAll('.tpanel').forEach(p => p.style.display = 'none');
    document.getElementById('panel-' + currentTool).style.display = 'block';
    cutPlaneMesh.visible = currentTool === 'cut';
    if (selectedPart && currentTool !== 'cut') {
      transformCtrl.attach(selectedPart);
      transformCtrl.setMode(gizmoMode);
    } else {
      transformCtrl.detach();
    }
    if (currentTool === 'cut') updateCutPreview();
    if (currentTool === 'repair' && selectedPart) analyzeMesh();
  };
});

document.querySelectorAll('.cap-opt').forEach(opt => {
  opt.onclick = () => {
    document.querySelectorAll('.cap-opt').forEach(o => o.classList.remove('active'));
    opt.classList.add('active');
    capMethod = opt.dataset.cap;
  };
});

document.querySelectorAll('.mc-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.mc-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelector('.tool-card[data-tool="cut"]')?.click();
  };
});

// Seleção e arraste direto das peças sobre a mesa (além do gizmo W/E/R).
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let dPos = { x: 0, y: 0 };
let bedDrag = null;
const bedPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const dragPoint = new THREE.Vector3();
function setPointerRay(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  ptr.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  ptr.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  ray.setFromCamera(ptr, camera);
}
renderer.domElement.addEventListener('pointerdown', e => {
  dPos = { x: e.clientX, y: e.clientY };
  if (e.button !== 0 || transformCtrl.axis !== null) return;
  setPointerRay(e);
  const hits = ray.intersectObjects(parts.filter(p => p.visible), false);
  if (!hits.length) return;
  const hit = hits[0].object;
  selectPart(hit);
  if (currentTool === 'paint') return;
  if (ray.ray.intersectPlane(bedPlane, dragPoint)) {
    bedDrag = { mesh: hit, offsetX: hit.position.x - dragPoint.x, offsetZ: hit.position.z - dragPoint.z, moved: false };
    orbit.enabled = false;
    renderer.domElement.setPointerCapture?.(e.pointerId);
  }
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!bedDrag) return;
  setPointerRay(e);
  if (!ray.ray.intersectPlane(bedPlane, dragPoint)) return;
  bedDrag.mesh.position.x = dragPoint.x + bedDrag.offsetX;
  bedDrag.mesh.position.z = dragPoint.z + bedDrag.offsetZ;
  bedDrag.moved = true;
  updateTransformUI();
});
function finishBedDrag() {
  if (!bedDrag) return;
  const moved = bedDrag.moved;
  bedDrag = null;
  orbit.enabled = true;
  if (moved) { updateTransformUI(); pushHistory(); }
}
renderer.domElement.addEventListener('pointerup', finishBedDrag);
renderer.domElement.addEventListener('pointercancel', finishBedDrag);
renderer.domElement.addEventListener('pointerleave', finishBedDrag);
renderer.domElement.addEventListener('click', e => {
  if (bedDrag || isDraggingGizmo || Math.hypot(e.clientX - dPos.x, e.clientY - dPos.y) > 5) return;
  setPointerRay(e);
  const hits = ray.intersectObjects(parts.filter(p => p.visible), false);
  if (!hits.length) return;
  const hit = hits[0].object;
  if (currentTool === 'paint') {
    const c = paintInput.value;
    hit.userData.color = c; hit.material.color.set(c); renderParts(); pushHistory(); toast('Peça pintada!');
  }
  selectPart(hit);
});

// 1. Dividir por cor
document.getElementById('btn-auto-color-split').onclick = () => {
  if (!parts.length) return;
  const autoConn = document.getElementById('toggle-auto-connectors').checked;
  parts.forEach(p => { if (!p.userData.origPos) p.userData.origPos = p.position.clone(); });
  const colors = [...new Set(parts.map(p => p.userData.color))];
  const spacing = 85;
  colors.forEach((col, cIdx) => {
    const offsetX = (cIdx - (colors.length - 1) / 2) * spacing;
    parts.filter(p => p.userData.color === col).forEach(p => {
      p.position.x = offsetX;
      dropToFloor(p);
    });
  });
  if (autoConn && parts.length >= 2) {
    createConnectorMesh(0, 0, 'cylinder', 3.5, 10, 0.2);
  }
  pushHistory();
  toast(`Separado em ${colors.length} cor(es)!`);
};

// 2. Montar peças
document.getElementById('btn-assemble-all').onclick = () => {
  parts.forEach(p => {
    if (p.userData.origPos) p.position.copy(p.userData.origPos);
    else p.position.set(0, p.position.y, 0);
  });
  pushHistory();
  toast('Peças remontadas na posição original!');
};
document.getElementById('btn-explode-all').onclick = () => {
  parts.forEach((p, i) => {
    if (!p.userData.origPos) p.userData.origPos = p.position.clone();
    p.position.y += i * 18;
  });
  pushHistory();
  toast('Vista explodida aplicada!');
};

// 3. Impressora
document.getElementById('btn-apply-bed').onclick = () => {
  bedSize.x = parseFloat(document.getElementById('bed-x').value) || 220;
  bedSize.z = parseFloat(document.getElementById('bed-z').value) || 220;
  bedSize.y = parseFloat(document.getElementById('bed-y').value) || 250;
  rebuildBed(); toast('Mesa atualizada!');
};
document.getElementById('btn-arrange').onclick = () => {
  const m = parseFloat(document.getElementById('bed-margin').value) || 8;
  let cx = -bedSize.x / 2 + m, cz = -bedSize.z / 2 + m, row = 0;
  parts.forEach(p => {
    p.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(p);
    const sz = new THREE.Vector3(), ct = new THREE.Vector3();
    box.getSize(sz); box.getCenter(ct);
    if (cx + sz.x > bedSize.x / 2) { cx = -bedSize.x / 2 + m; cz += row + m; row = 0; }
    p.position.x += (cx + sz.x / 2) - ct.x;
    p.position.z += (cz + sz.z / 2) - ct.z;
    dropToFloor(p);
    cx += sz.x + m; row = Math.max(row, sz.z);
  });
  pushHistory(); toast('Peças organizadas na mesa!');
};

// 4. Pintar
document.getElementById('btn-apply-paint').onclick = () => {
  if (!selectedPart) return;
  const c = document.getElementById('paint-color').value;
  selectedPart.userData.color = c; selectedPart.material.color.set(c);
  renderParts(); pushHistory(); toast('Cor aplicada!');
};

// Pré-visualização imediata da cor: o modelo muda enquanto o seletor é arrastado.
const paintInput = document.getElementById('paint-color');
let paintPreviewOriginal = null;
paintInput.addEventListener('pointerdown', () => {
  paintPreviewOriginal = selectedPart ? selectedPart.userData.color : null;
});
paintInput.addEventListener('input', () => {
  if (!selectedPart) return;
  selectedPart.material.color.set(paintInput.value);
});
paintInput.addEventListener('change', () => {
  if (!selectedPart) return;
  selectedPart.userData.color = paintInput.value;
  renderParts(); pushHistory(); paintPreviewOriginal = null;
});
paintInput.addEventListener('keydown', e => {
  if (e.key === 'Escape' && selectedPart && paintPreviewOriginal) {
    selectedPart.material.color.set(paintPreviewOriginal);
    paintInput.value = paintPreviewOriginal;
  }
});

document.querySelectorAll('#color-swatches [data-color]').forEach(swatch => {
  const color = swatch.dataset.color;
  swatch.addEventListener('pointerenter', () => {
    if (selectedPart) selectedPart.material.color.set(color);
  });
  swatch.addEventListener('pointerleave', () => {
    if (selectedPart) selectedPart.material.color.set(selectedPart.userData.color);
  });
  swatch.addEventListener('click', () => {
    paintInput.value = color;
    if (!selectedPart) { toast('Selecione uma peça para aplicar a cor.'); return; }
    selectedPart.userData.color = color;
    selectedPart.material.color.set(color);
    renderParts(); pushHistory(); toast('Cor aplicada!');
  });
});

// 5. Transform UI
function updateTransformUI() {
  if (!selectedPart) return;
  selectedPart.updateMatrixWorld(true);
  const sz = new THREE.Vector3();
  new THREE.Box3().setFromObject(selectedPart).getSize(sz);
  document.getElementById('dim-x').value = sz.x.toFixed(1);
  document.getElementById('dim-y').value = sz.y.toFixed(1);
  document.getElementById('dim-z').value = sz.z.toFixed(1);
  document.getElementById('pos-x').value = selectedPart.position.x.toFixed(1);
  document.getElementById('pos-y').value = selectedPart.position.y.toFixed(1);
  document.getElementById('pos-z').value = selectedPart.position.z.toFixed(1);
}
['x', 'y', 'z'].forEach(ax => {
  document.getElementById('dim-' + ax).onchange = e => {
    if (!selectedPart) return;
    const t = parseFloat(e.target.value); if (!(t > 0)) return;
    const sz = new THREE.Vector3();
    new THREE.Box3().setFromObject(selectedPart).getSize(sz);
    const f = t / (sz[ax] || 1);
    if (document.getElementById('lock-aspect').checked) selectedPart.scale.multiplyScalar(f);
    else selectedPart.scale[ax] *= f;
    updateTransformUI(); pushHistory();
  };
  document.getElementById('pos-' + ax).onchange = e => {
    if (!selectedPart) return;
    selectedPart.position[ax] = parseFloat(e.target.value) || 0;
    pushHistory();
  };
});
document.getElementById('btn-center').onclick = () => {
  if (!selectedPart) return;
  const c = new THREE.Vector3();
  new THREE.Box3().setFromObject(selectedPart).getCenter(c);
  selectedPart.position.x -= c.x; selectedPart.position.z -= c.z;
  updateTransformUI(); pushHistory();
};
document.getElementById('btn-drop').onclick = () => {
  if (!selectedPart) return; dropToFloor(selectedPart); updateTransformUI(); pushHistory();
};
document.getElementById('btn-dup').onclick = () => {
  if (!selectedPart) return;
  const c = createPart(selectedPart.geometry, selectedPart.userData.name + ' (cópia)', selectedPart.userData.color);
  c.position.copy(selectedPart.position).add(new THREE.Vector3(24, 0, 0));
  c.rotation.copy(selectedPart.rotation); c.scale.copy(selectedPart.scale);
  addPart(c, true); pushHistory();
};

// 6. Repair
function analyzeMesh() {
  if (!selectedPart) return;
  const pos = selectedPart.geometry.attributes.position;
  const q = n => Math.round(n * 1000);
  const vk = i => `${q(pos.getX(i))},${q(pos.getY(i))},${q(pos.getZ(i))}`;
  const em = new Map();
  for (let i = 0; i < pos.count; i += 3) {
    const k = [vk(i), vk(i + 1), vk(i + 2)];
    [[k[0], k[1]], [k[1], k[2]], [k[2], k[0]]].forEach(([a, b]) => {
      const id = a < b ? a + '|' + b : b + '|' + a;
      em.set(id, (em.get(id) || 0) + 1);
    });
  }
  let open = 0, nm = 0;
  em.forEach(c => { if (c === 1) open++; else if (c > 2) nm++; });
  document.getElementById('stat-tris').textContent = Math.floor(pos.count / 3);
  document.getElementById('stat-verts').textContent = pos.count;
  document.getElementById('stat-open').textContent = open;
  document.getElementById('stat-nm').textContent = nm;
}
document.getElementById('btn-analyze').onclick = analyzeMesh;
document.getElementById('btn-repair-normals').onclick = () => {
  if (!selectedPart) return;
  selectedPart.geometry.computeVertexNormals();
  analyzeMesh();
  toast('Normais recalculadas!');
};

// 7. Conectores — agora totalmente funcionais e posicionáveis com gizmo!
function createConnectorMesh(x, z, shape, r, h, tol, yBase = null) {
  const effR = Math.max(0.6, r - tol);
  let g;
  if (shape === 'box') g = new THREE.BoxGeometry(effR * 2, h, effR * 2);
  else if (shape === 'hex') g = new THREE.CylinderGeometry(effR, effR, h, 6);
  else g = new THREE.CylinderGeometry(effR, effR, h, 24);
  const labelMap = { cylinder: 'Cilíndrico', box: 'Quadrado', hex: 'Sextavado' };
  const pin = createPart(g, `Pino ${labelMap[shape] || shape}`, '#2dd4bf');
  pin.position.set(x, yBase !== null ? yBase : h / 2, z);
  addPart(pin, true);
  setGizmoMode('translate');
  transformCtrl.attach(pin);
  transformCtrl.visible = true;
  return pin;
}

document.getElementById('btn-add-connector').onclick = () => {
  const shape = document.getElementById('conn-shape').value;
  const r = parseFloat(document.getElementById('conn-radius').value) || 3.5;
  const h = parseFloat(document.getElementById('conn-depth').value) || 12;
  const tol = parseFloat(document.getElementById('conn-tol').value) || 0.2;
  if (selectedPart) {
    selectedPart.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(selectedPart);
    const c = new THREE.Vector3();
    box.getCenter(c);
    createConnectorMesh(c.x, c.z, shape, r, h, tol, box.max.y + h / 2 - 0.5);
  } else {
    createConnectorMesh(0, 0, shape, r, h, tol, h / 2);
  }
  pushHistory();
  toast('Pino criado! Use as setas para posicionar.');
};

document.getElementById('btn-auto-place-pins').onclick = () => {
  if (!selectedPart) { toast('Selecione uma peça primeiro.'); return; }
  const shape = document.getElementById('conn-shape').value;
  const r = parseFloat(document.getElementById('conn-radius').value) || 3.5;
  const h = parseFloat(document.getElementById('conn-depth').value) || 12;
  const tol = parseFloat(document.getElementById('conn-tol').value) || 0.2;
  selectedPart.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(selectedPart);
  const c = new THREE.Vector3(), sz = new THREE.Vector3();
  box.getCenter(c); box.getSize(sz);
  const offset = Math.max(8, sz.x * 0.22);
  createConnectorMesh(c.x - offset, c.z, shape, r, h, tol, box.max.y + h / 2 - 0.5);
  createConnectorMesh(c.x + offset, c.z, shape, r, h, tol, box.max.y + h / 2 - 0.5);
  pushHistory();
  toast('2 pinos distribuídos na peça!');
};

// 8. Suavizar
document.getElementById('smooth-strength').oninput = e => {
  document.getElementById('smooth-val').textContent = e.target.value;
};
document.getElementById('btn-apply-smooth').onclick = () => {
  if (!selectedPart) return;
  const s = parseFloat(document.getElementById('smooth-strength').value) || 0.35;
  const pos = selectedPart.geometry.attributes.position;
  const sum = new Map(), cnt = new Map();
  const q = n => Math.round(n * 100);
  for (let i = 0; i < pos.count; i++) {
    const key = `${q(pos.getX(i))},${q(pos.getY(i))},${q(pos.getZ(i))}`;
    if (!sum.has(key)) { sum.set(key, new THREE.Vector3()); cnt.set(key, 0); }
    sum.get(key).x += pos.getX(i); sum.get(key).y += pos.getY(i); sum.get(key).z += pos.getZ(i);
    cnt.set(key, cnt.get(key) + 1);
  }
  const adj = new Map();
  const keyOf = i => `${q(pos.getX(i))},${q(pos.getY(i))},${q(pos.getZ(i))}`;
  for (let i = 0; i < pos.count; i += 3) {
    const k = [keyOf(i), keyOf(i + 1), keyOf(i + 2)];
    [[0,1],[1,2],[2,0]].forEach(([a,b]) => {
      if (!adj.has(k[a])) adj.set(k[a], new Set());
      if (!adj.has(k[b])) adj.set(k[b], new Set());
      adj.get(k[a]).add(k[b]); adj.get(k[b]).add(k[a]);
    });
  }
  const newPos = new Map();
  adj.forEach((nbs, key) => {
    const avg = new THREE.Vector3();
    nbs.forEach(nb => avg.add(sum.get(nb).clone().divideScalar(cnt.get(nb))));
    avg.divideScalar(nbs.size);
    const cur = sum.get(key).clone().divideScalar(cnt.get(key));
    newPos.set(key, cur.lerp(avg, s));
  });
  for (let i = 0; i < pos.count; i++) {
    const np = newPos.get(keyOf(i));
    if (np) pos.setXYZ(i, np.x, np.y, np.z);
  }
  pos.needsUpdate = true;
  selectedPart.geometry.computeVertexNormals();
  pushHistory(); toast('Suavização aplicada!');
};

// 9. Cut plane
function getCutPlane() {
  const axis = document.getElementById('cut-axis').value;
  const p = parseFloat(document.getElementById('cut-pos').value) || 0;
  const tilt = THREE.MathUtils.degToRad(parseFloat(document.getElementById('cut-tilt').value) || 0);
  const n = new THREE.Vector3(), pt = new THREE.Vector3();
  if (axis === 'y') { n.set(Math.sin(tilt), Math.cos(tilt), 0).normalize(); pt.set(0, p, 0); }
  else if (axis === 'x') { n.set(Math.cos(tilt), Math.sin(tilt), 0).normalize(); pt.set(p, 0, 0); }
  else { n.set(0, Math.sin(tilt), Math.cos(tilt)).normalize(); pt.set(0, 0, p); }
  return new THREE.Plane().setFromNormalAndCoplanarPoint(n, pt);
}
function updateCutPreview() {
  document.getElementById('cut-pos-val').textContent = document.getElementById('cut-pos').value + ' mm';
  document.getElementById('cut-tilt-val').textContent = document.getElementById('cut-tilt').value + '°';
  const pl = getCutPlane(), pt = new THREE.Vector3();
  pl.coplanarPoint(pt); cutPlaneMesh.position.copy(pt); cutPlaneMesh.lookAt(pt.clone().add(pl.normal));
}
['cut-axis','cut-pos','cut-tilt'].forEach(id => document.getElementById(id).oninput = updateCutPreview);

document.getElementById('btn-execute-cut').onclick = () => {
  if (!selectedPart) return;
  const plane = getCutPlane();
  selectedPart.updateMatrixWorld(true);
  const src = selectedPart.geometry.attributes.position;
  const posArr = [], negArr = [], segs = [];
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], d = [0,0,0];
  const pushT = (arr, a, b, c) => arr.push(a.x,a.y,a.z, b.x,b.y,b.z, c.x,c.y,c.z);
  const inter = (a,b,da,db) => new THREE.Vector3().lerpVectors(a,b, da/(da-db));
  for (let i = 0; i < src.count; i += 3) {
    v[0].fromBufferAttribute(src,i).applyMatrix4(selectedPart.matrixWorld);
    v[1].fromBufferAttribute(src,i+1).applyMatrix4(selectedPart.matrixWorld);
    v[2].fromBufferAttribute(src,i+2).applyMatrix4(selectedPart.matrixWorld);
    d[0]=plane.distanceToPoint(v[0]); d[1]=plane.distanceToPoint(v[1]); d[2]=plane.distanceToPoint(v[2]);
    const pI=[], nI=[];
    for(let k=0;k<3;k++) (d[k]>=-1e-5?pI:nI).push(k);
    if(pI.length===3) pushT(posArr,v[0],v[1],v[2]);
    else if(nI.length===3) pushT(negArr,v[0],v[1],v[2]);
    else if(pI.length===1){
      const a=pI[0],b=(a+1)%3,c=(a+2)%3,p1=inter(v[a],v[b],d[a],d[b]),p2=inter(v[a],v[c],d[a],d[c]);
      pushT(posArr,v[a],p1,p2); pushT(negArr,p1,v[b],v[c]); pushT(negArr,p1,v[c],p2); segs.push([p1,p2]);
    } else {
      const a=nI[0],b=(a+1)%3,c=(a+2)%3,p1=inter(v[a],v[b],d[a],d[b]),p2=inter(v[a],v[c],d[a],d[c]);
      pushT(negArr,v[a],p1,p2); pushT(posArr,p1,v[b],v[c]); pushT(posArr,p1,v[c],p2); segs.push([p2,p1]);
    }
  }
  if(!posArr.length || !negArr.length){ toast('O plano não atravessa a peça.'); return; }
  if(segs.length>=3){
    const ctr=new THREE.Vector3(); segs.forEach(s=>{ctr.add(s[0]).add(s[1]);}); ctr.divideScalar(segs.length*2);
    segs.forEach(([p1,p2])=>{ pushT(posArr,ctr,p2,p1); pushT(negArr,ctr,p1,p2); });
  }
  const name=selectedPart.userData.name, col=selectedPart.userData.color;
  removePart(selectedPart);
  const g1=new THREE.BufferGeometry(); g1.setAttribute('position',new THREE.Float32BufferAttribute(posArr,3));
  const g2=new THREE.BufferGeometry(); g2.setAttribute('position',new THREE.Float32BufferAttribute(negArr,3));
  const m1=createPart(g1,name+' A',col), m2=createPart(g2,name+' B','#a855f7');
  m1.position.addScaledVector(plane.normal,3); m2.position.addScaledVector(plane.normal,-3);
  addPart(m1,false); addPart(m2,true); pushHistory(); toast('Corte executado!');
};

// Import
async function importFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  try {
    if (ext === 'stl') {
      const geo = new STLLoader().parse(await file.arrayBuffer());
      const m = createPart(geo, file.name.replace(/\.stl$/i,''), '#ff3e8a');
      dropToFloor(m); addPart(m, true);
    } else if (ext === 'obj') {
      const grp = new OBJLoader().parse(await file.text());
      grp.traverse(ch => { if (ch.isMesh) { const m = createPart(ch.geometry, ch.name || file.name, '#a855f7'); dropToFloor(m); addPart(m, true); } });
    } else if (ext === '3mf') {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const entry = Object.keys(zip.files).find(k => k.toLowerCase().endsWith('.model'));
      const doc = new DOMParser().parseFromString(await zip.files[entry].async('text'), 'application/xml');
      const cMap = new Map();
      doc.querySelectorAll('basematerials').forEach(bm => {
        const id = bm.getAttribute('id');
        bm.querySelectorAll('base').forEach((b, i) => {
          const c = b.getAttribute('displaycolor');
          if (c) cMap.set(`${id}:${i}`, c.slice(0, 7));
        });
      });
      doc.querySelectorAll('resources > object').forEach((obj, idx) => {
        const me = obj.querySelector('mesh'); if (!me) return;
        const vs = [];
        me.querySelectorAll('vertices > vertex').forEach(v => vs.push(parseFloat(v.getAttribute('x')), parseFloat(v.getAttribute('z')), -parseFloat(v.getAttribute('y'))));
        const arr = [];
        me.querySelectorAll('triangles > triangle').forEach(t => {
          const a=parseInt(t.getAttribute('v1'))*3, b=parseInt(t.getAttribute('v2'))*3, c=parseInt(t.getAttribute('v3'))*3;
          arr.push(vs[a],vs[a+1],vs[a+2], vs[b],vs[b+1],vs[b+2], vs[c],vs[c+1],vs[c+2]);
        });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
        const col = cMap.get(`${obj.getAttribute('pid')}:${obj.getAttribute('pindex')}`) || '#ff3e8a';
        const m = createPart(g, obj.getAttribute('name') || `${file.name}_${idx+1}`, col);
        dropToFloor(m); addPart(m, true);
      });
    }
    pushHistory(); toast('Arquivo importado!');
  } catch (e) { toast('Erro: ' + e.message); }
}
document.getElementById('file-input').onchange = e => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; };

// Drag & Drop
const uploadBox = document.getElementById('upload-box');
uploadBox.addEventListener('dragover', e => { e.preventDefault(); uploadBox.style.borderColor = '#ff3e8a'; });
uploadBox.addEventListener('dragleave', () => { uploadBox.style.borderColor = ''; });
uploadBox.addEventListener('drop', e => {
  e.preventDefault(); uploadBox.style.borderColor = '';
  if (e.dataTransfer.files[0]) importFile(e.dataTransfer.files[0]);
});

// Export STL & 3MF
function dl(blob, name) {
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
}
document.getElementById('btn-export-stl').onclick = () => {
  const grp = new THREE.Group();
  parts.filter(p => p.visible).forEach(p => { const c = p.clone(); c.rotation.x = Math.PI/2; grp.add(c); });
  dl(new Blob([new STLExporter().parse(grp, { binary: true })], { type: 'application/octet-stream' }), 'love3d.stl');
  toast('STL exportado!');
};
document.getElementById('btn-export-3mf').onclick = async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`);
  let bm='', objs='', bld='';
  parts.filter(p => p.visible).forEach((p, i) => {
    p.updateMatrixWorld(true);
    bm += `<base name="${p.userData.name}" displaycolor="${p.userData.color.toUpperCase()}FF"/>`;
    const pos = p.geometry.attributes.position, vt = new THREE.Vector3();
    let vx='', tx='';
    for (let k=0;k<pos.count;k++){ vt.fromBufferAttribute(pos,k).applyMatrix4(p.matrixWorld); vx+=`<vertex x="${vt.x.toFixed(4)}" y="${(-vt.z).toFixed(4)}" z="${vt.y.toFixed(4)}"/>`; }
    for (let k=0;k<pos.count;k+=3){ tx+=`<triangle v1="${k}" v2="${k+1}" v3="${k+2}"/>`; }
    objs += `<object id="${i+2}" name="${p.userData.name}" type="model" pid="1" pindex="${i}"><mesh><vertices>${vx}</vertices><triangles>${tx}</triangles></mesh></object>`;
    bld += `<item objectid="${i+2}"/>`;
  });
  zip.file('3D/3dmodel.model', `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">${bm}</basematerials>${objs}</resources><build>${bld}</build></model>`);
  dl(await zip.generateAsync({ type: 'blob' }), 'love3d.3mf');
  toast('3MF exportado com cores!');
};

// Demo
function loadDemo() {
  const b = createPart(new THREE.BoxGeometry(64, 24, 64), 'Base Rosa Neon', '#ff3e8a');
  b.position.set(0, 12, 0); b.userData.origPos = b.position.clone(); addPart(b, false);
  const t = createPart(new THREE.CylinderGeometry(20, 24, 48, 32), 'Torre Roxo Gamer', '#a855f7');
  t.position.set(0, 48, 0); t.userData.origPos = t.position.clone(); addPart(t, true);
  const c = createPart(new THREE.ConeGeometry(22, 24, 32), 'Topo Ciano', '#2dd4bf');
  c.position.set(0, 84, 0); c.userData.origPos = c.position.clone(); addPart(c, false);
  pushHistory();
}
document.getElementById('btn-demo').onclick = loadDemo;

window.onresize = () => {
  camera.aspect = wrap.clientWidth / wrap.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(wrap.clientWidth, wrap.clientHeight);
};
(function loop() {
  requestAnimationFrame(loop);
  orbit.update();
  renderer.render(scene, camera);
})();
loadDemo();
