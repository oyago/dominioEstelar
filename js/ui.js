'use strict';
// ===================== INTERFAZ =====================

let S = null;           // estado de la partida
let curP = null;        // id del planeta seleccionado
let tab = 'planeta';
let gSys = 1;
let yardTab = 'ship';
let openReports = new Set();
let D = null;           // borrador de envío de flota

const $ = sel => document.querySelector(sel);
const TABS = [
  ['planeta', '🪐', 'Planeta'], ['edificios', '🏗️', 'Edificios'], ['investigacion', '🔬', 'Investigar'],
  ['astillero', '🚀', 'Astillero'], ['galaxia', '🌌', 'Galaxia'], ['flotas', '🛰️', 'Flotas'], ['informes', '📜', 'Informes'],
];

function fmt(n) {
  n = Math.floor(n || 0);
  const a = Math.abs(n);
  if (a >= 1e7) return (n / 1e6).toFixed(1).replace('.', ',') + 'M';
  if (a >= 1e6) return (n / 1e6).toFixed(2).replace('.', ',') + 'M';
  if (a >= 1e5) return Math.round(n / 1e3) + 'k';
  return n.toLocaleString('es-ES');
}
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}
function cur() { return planetById(S, curP); }
function myPlanets() { return planetsOf(S, 'player'); }
function orbStyle(p) {
  const hue = [8, 22, 38, 120, 160, 195, 215, 260][(p.pos - 1) % 8];
  const h2 = (hue + 40 + (p.id * 37) % 60) % 360;
  return `background: radial-gradient(circle at 32% 30%, hsl(${hue} 70% 68%), hsl(${h2} 55% 32%) 70%, hsl(${h2} 50% 14%))`;
}
function costHtml(c, p) {
  return RES.filter(r => c[r] > 0).map(r => `<span class="${p && p.res[r] < c[r] ? 'miss' : ''}">${RES_ICON[r]} ${fmt(c[r])}</span>`).join('');
}
function reqHtml(req, p) {
  if (!req || reqMet(S, p, req)) return '';
  const emp = S.empires.player;
  const parts = Object.keys(req).map(k => {
    const have = BUILDINGS[k] ? bLvl(p, k) : techLvl(emp, k);
    return `<span class="${have >= req[k] ? 'good' : ''}">${reqName(k)} ${req[k]}</span>`;
  });
  return `<div class="req">🔒 Requiere: ${parts.join(', ')}</div>`;
}
function unitsList(u) {
  const keys = Object.keys(u).filter(k => u[k] > 0);
  if (!keys.length) return '<span class="muted">Ninguna</span>';
  return keys.map(k => `${UNITS[k].icon} ${fmt(u[k])} ${UNITS[k].name}`).join(' · ');
}
function turnsTxt(n) { return n === 1 ? '1 turno' : `${n} turnos`; }

// ---------- guardado ----------
function save() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); return true; }
  catch (e) { toast('⚠️ No se pudo guardar la partida'); return false; }
}
function loadSave(key) {
  try { const raw = localStorage.getItem(key || SAVE_KEY); return raw ? JSON.parse(raw) : null; }
  catch (e) { return null; }
}
function act(res, okMsg) {
  if (res.ok) { if (okMsg) toast(okMsg); save(); renderAll(); }
  else toast(res.msg);
  return res.ok;
}

// ---------- render general ----------
function renderAll() {
  if (!S) return;
  if (!cur() || cur().owner !== 'player') curP = (myPlanets()[0] || {}).id;
  renderTop(); renderTabs(); renderView();
}

function renderTop() {
  const sel = $('#planetSel');
  sel.innerHTML = myPlanets().map(p => `<option value="${p.id}" ${p.id === curP ? 'selected' : ''}>${p.home ? '🏠' : '🪐'} ${esc(p.name)} [${p.sys}:${p.pos}]</option>`).join('');
  $('#turnChip').textContent = `Turno ${S.turn}`;
  const p = cur();
  if (!p) { $('#resBar').innerHTML = ''; return; }
  const prod = production(S, p), cap = storageCap(p), e = energyInfo(S, p);
  $('#resBar').innerHTML = RES.map(r => `<div class="res ${p.res[r] >= cap ? 'full' : ''}"><b>${RES_ICON[r]} ${fmt(p.res[r])}</b><small class="pos">+${fmt(prod[r])}</small></div>`).join('')
    + `<div class="res"><b>${RES_ICON.energia} ${fmt(e.prod - e.use)}</b><small class="${e.prod < e.use ? 'neg' : ''}">${fmt(e.prod)}/${fmt(e.use)}</small></div>`;
  const hostile = hostileIncoming(S, 'player').filter(f => f.mission === 'atacar');
  const ab = $('#alertBar');
  if (hostile.length) {
    const next = hostile.reduce((a, f) => Math.min(a, f.arriveTurn), Infinity);
    ab.hidden = false;
    ab.textContent = `⚠️ ${hostile.length} flota(s) hostil(es) en camino · la primera llega en ${turnsTxt(next - S.turn)}`;
  } else ab.hidden = true;
  $('#endTurn').disabled = !!S.over;
  $('#endTurn').textContent = S.over ? 'Partida terminada' : 'Terminar turno ▶';
}

function renderTabs() {
  const unread = S.reports.filter(r => !r.read).length;
  const hostile = hostileIncoming(S, 'player').length;
  $('#tabs').innerHTML = TABS.map(([id, ic, label]) => {
    let badge = '';
    if (id === 'informes' && unread) badge = `<i class="badge">${unread}</i>`;
    if (id === 'flotas' && hostile) badge = `<i class="badge">!</i>`;
    return `<button data-tab="${id}" class="${tab === id ? 'on' : ''}"><span>${ic}</span>${label}${badge}</button>`;
  }).join('');
}

function renderView() {
  const v = $('#view');
  const fn = { planeta: viewPlaneta, edificios: viewEdificios, investigacion: viewInvestigacion, astillero: viewAstillero, galaxia: viewGalaxia, flotas: viewFlotas, informes: viewInformes }[tab];
  v.innerHTML = cur() ? fn() : '<div class="card">No te quedan planetas.</div>';
}

// ---------- vista: planeta ----------
function viewPlaneta() {
  const p = cur(), emp = S.empires.player, ai = S.empires.ai;
  const prod = production(S, p), cap = storageCap(p), e = energyInfo(S, p);
  let h = `<div class="card"><div class="card-head">
      <div class="planet-orb" style="${orbStyle(p)}"></div>
      <div class="card-title"><b style="font-size:18px">${esc(p.name)}</b>
        <small>Coordenadas [${p.sys}:${p.pos}] ${p.home ? '· Planeta natal' : '· Colonia'}</small></div>
      <button class="icon-btn" data-act="rename" aria-label="Renombrar">✏️</button></div>`;
  if (e.factor < 1) h += `<div class="req">⚡ Energía insuficiente: tus minas producen al ${Math.round(e.factor * 100)}%. Mejora la Planta solar.</div>`;
  h += `<div style="margin-top:8px">` + RES.map(r => `<div class="list-line"><span>${RES_ICON[r]} ${RES_NAMES[r]}</span><span><span class="good">+${fmt(prod[r])}</span>/turno · <span class="${p.res[r] >= cap ? 'warn' : 'muted'}">${fmt(p.res[r])} / ${fmt(cap)}</span></span></div>`).join('')
    + `<div class="list-line"><span>⚡ Energía</span><span class="${e.prod < e.use ? 'bad' : 'good'}">${fmt(e.prod)} producida · ${fmt(e.use)} consumida</span></div></div></div>`;

  // en curso
  h += `<h3>En curso</h3><div class="card">`;
  if (p.bq) {
    const B = BUILDINGS[p.bq.id];
    h += `<div class="row"><span>${B.icon} ${B.name} → nivel ${p.bq.lvl}</span><span class="spacer"></span><span class="muted">${turnsTxt(p.bq.turnsLeft)}</span><button class="btn sec small" data-act="cancelBuild">✕</button></div>
      <div class="bar"><i style="width:${(p.bq.total - p.bq.turnsLeft) / p.bq.total * 100}%"></i></div>`;
  } else h += `<div class="row"><span class="muted">🏗️ Sin construcciones.</span><span class="spacer"></span><button class="btn small" data-tab="edificios">Construir</button></div>`;
  h += `<div style="height:10px"></div>`;
  if (emp.rq) {
    const T = TECHS[emp.rq.id], rp = planetById(S, emp.rq.planetId);
    h += `<div class="row"><span>${T.icon} ${T.name} → nivel ${emp.rq.lvl} <small class="muted">(${rp ? esc(rp.name) : '?'})</small></span><span class="spacer"></span><span class="muted">${turnsTxt(emp.rq.turnsLeft)}</span></div>
      <div class="bar"><i style="width:${(emp.rq.total - emp.rq.turnsLeft) / emp.rq.total * 100}%"></i></div>`;
  } else h += `<div class="row"><span class="muted">🔬 Sin investigación.</span><span class="spacer"></span><button class="btn small" data-tab="investigacion">Investigar</button></div>`;
  if (p.sq.length) {
    h += `<div style="height:10px"></div><div class="muted" style="font-size:13px">🚀 Astillero (≈ ${turnsTxt(shipyardTurnsEstimate(p))}):</div>`
      + p.sq.map(q => `<div class="list-line"><span>${UNITS[q.id].icon} ${q.n}× ${UNITS[q.id].name}</span></div>`).join('');
  }
  h += `</div>`;

  // flotas y defensas
  h += `<h3>Fuerzas en el planeta</h3><div class="card">
    <div class="list-line"><span>Naves</span></div><div style="font-size:14px;margin:4px 0 10px">${unitsList(p.ships)}</div>
    <div class="list-line"><span>Defensas</span></div><div style="font-size:14px;margin-top:4px">${unitsList(p.defs)}</div>
    <div class="row end" style="margin-top:10px"><button class="btn small" data-act="dispatch" data-sys="${p.sys}" data-pos="${p.pos}" ${unitCount(p.ships) ? '' : 'disabled'}>🛰️ Enviar flota</button></div></div>`;

  // imperio
  h += `<h3>Imperio</h3><div class="card">
    <div class="list-line"><span class="good">${esc(emp.name)}</span><span>${fmt(emp.points)} pts · ${myPlanets().length}/${maxPlanets(emp)} planetas</span></div>
    <div class="list-line"><span style="color:var(--ai)">${esc(ai.name)}</span><span>${fmt(ai.points)} pts · ${planetsOf(S, 'ai').length} planetas</span></div>
    <div class="muted" style="font-size:12px;margin-top:6px">Dificultad: ${AI_CFG[S.difficulty].label}. Objetivo: conquistar todos los planetas rivales con Naves de asalto.</div></div>`;

  // últimos eventos
  const ev = S.log.slice(-8).reverse();
  h += `<h3>Últimos eventos</h3><div class="card">` + (ev.length ? ev.map(l => `<div class="event ${l.kind}"><small class="muted">T${l.turn}</small> ${esc(l.text)}</div>`).join('') : '<span class="muted">Nada todavía.</span>') + `</div>`;
  return h;
}

// ---------- vista: edificios ----------
function buildingEffect(p, id) {
  const l = bLvl(p, id), n = l + 1;
  switch (id) {
    case 'mina': case 'refineria': case 'extractor': {
      const r = { mina: 'hierro', refineria: 'silicio', extractor: 'plasma' }[id];
      return `${RES_ICON[r]} ${fmt(mineOutput(S, p, id, l))} → ${fmt(mineOutput(S, p, id, n))} /turno · ⚡ −${fmt(energyUseOf(id, n) - energyUseOf(id, l))}`;
    }
    case 'solar': return `⚡ ${fmt(solarOutput(S, p, l))} → ${fmt(solarOutput(S, p, n))}`;
    case 'almacen': return `📦 Capacidad ${fmt(storageCap(p, l))} → ${fmt(storageCap(p, n))}`;
    case 'robotica': return `Construcción ${Math.round(100 / (1 + l))}% → ${Math.round(100 / (1 + n))}% del tiempo`;
    case 'astillero': return `Producción del astillero: ${fmt(shipyardCap(p))}/turno`;
    case 'laboratorio': return `Velocidad de investigación ×${1 + l} → ×${1 + n}`;
  }
  return '';
}
function viewEdificios() {
  const p = cur();
  let h = `<h2>🏗️ Edificios de ${esc(p.name)}</h2>`;
  if (p.bq) h += `<div class="card"><div class="row"><span>En construcción: <b>${BUILDINGS[p.bq.id].name} ${p.bq.lvl}</b></span><span class="spacer"></span><span class="muted">${turnsTxt(p.bq.turnsLeft)}</span><button class="btn sec small" data-act="cancelBuild">Cancelar</button></div><div class="bar"><i style="width:${(p.bq.total - p.bq.turnsLeft) / p.bq.total * 100}%"></i></div></div>`;
  for (const id in BUILDINGS) {
    const B = BUILDINGS[id], lvl = bLvl(p, id), cost = buildingCost(id, lvl + 1);
    const okReq = reqMet(S, p, B.req), afford = canAfford(p, cost);
    const busy = !!p.bq;
    const label = busy ? (p.bq.id === id ? 'En curso' : 'Cola ocupada') : !okReq ? 'Bloqueado' : !afford ? 'Faltan recursos' : `Mejorar a ${lvl + 1}`;
    h += `<div class="card ${okReq ? '' : 'locked'}"><div class="card-head"><div class="card-icon">${B.icon}</div>
      <div class="card-title"><b>${B.name}</b><small>${turnsTxt(buildTurns(cost, p))}</small></div><span class="lvl">Nv ${lvl}</span></div>
      <div class="desc">${B.desc}</div><div class="effect">${buildingEffect(p, id)}</div>${reqHtml(B.req, p)}
      <div class="row"><div class="cost">${costHtml(cost, p)}</div><span class="spacer"></span>
      <button class="btn small" data-act="build" data-id="${id}" ${busy || !okReq || !afford ? 'disabled' : ''}>${label}</button></div></div>`;
  }
  return h;
}

// ---------- vista: investigación ----------
function viewInvestigacion() {
  const p = cur(), emp = S.empires.player;
  let h = `<h2>🔬 Investigación</h2>`;
  if (emp.rq) {
    const rp = planetById(S, emp.rq.planetId);
    h += `<div class="card"><div class="row"><span>Investigando: <b>${TECHS[emp.rq.id].name} ${emp.rq.lvl}</b> <small class="muted">en ${rp ? esc(rp.name) : '?'}</small></span><span class="spacer"></span><span class="muted">${turnsTxt(emp.rq.turnsLeft)}</span><button class="btn sec small" data-act="cancelResearch">Cancelar</button></div><div class="bar"><i style="width:${(emp.rq.total - emp.rq.turnsLeft) / emp.rq.total * 100}%"></i></div></div>`;
  }
  if (bLvl(p, 'laboratorio') < 1) h += `<div class="card req">Este planeta no tiene Laboratorio. Construye uno para investigar desde aquí (los costes se pagan con los recursos de este planeta).</div>`;
  for (const id in TECHS) {
    const T = TECHS[id], lvl = techLvl(emp, id), cost = techCost(id, lvl + 1);
    const okReq = reqMet(S, p, T.req), afford = canAfford(p, cost), busy = !!emp.rq;
    const label = busy ? (emp.rq.id === id ? 'En curso' : 'Ocupado') : !okReq ? 'Bloqueado' : !afford ? 'Faltan recursos' : `Investigar ${lvl + 1}`;
    h += `<div class="card ${okReq ? '' : 'locked'}"><div class="card-head"><div class="card-icon">${T.icon}</div>
      <div class="card-title"><b>${T.name}</b><small>${bLvl(p, 'laboratorio') ? turnsTxt(researchTurns(cost, p)) : '—'}</small></div><span class="lvl">Nv ${lvl}</span></div>
      <div class="desc">${T.desc}</div>${reqHtml(T.req, p)}
      <div class="row"><div class="cost">${costHtml(cost, p)}</div><span class="spacer"></span>
      <button class="btn small" data-act="research" data-id="${id}" ${busy || !okReq || !afford ? 'disabled' : ''}>${label}</button></div></div>`;
  }
  return h;
}

// ---------- vista: astillero ----------
function viewAstillero() {
  const p = cur(), emp = S.empires.player;
  let h = `<h2>🚀 Astillero de ${esc(p.name)}</h2>`;
  if (bLvl(p, 'astillero') < 1) h += `<div class="card req">Necesitas construir un Astillero en este planeta (requiere Fábrica de drones 2).</div>`;
  else h += `<div class="muted" style="font-size:13px;margin:0 2px 8px">Capacidad: ${fmt(shipyardCap(p))} puntos de recursos por turno.</div>`;
  if (p.sq.length) {
    h += `<div class="card"><b>Cola (≈ ${turnsTxt(shipyardTurnsEstimate(p))})</b>` + p.sq.map((q, i) => {
      const uc = costSum(UNITS[q.id].cost);
      return `<div class="list-line"><span>${UNITS[q.id].icon} ${q.n}× ${UNITS[q.id].name}${i === 0 ? ` <small class="muted">(${Math.floor(q.progress / uc * 100)}% del siguiente)</small>` : ''}</span><button class="btn sec small" data-act="cancelQueue" data-i="${i}">✕</button></div>`;
    }).join('') + `</div>`;
  }
  h += `<div class="subtabs"><button data-act="yard" data-k="ship" class="${yardTab === 'ship' ? 'on' : ''}">Naves</button><button data-act="yard" data-k="def" class="${yardTab === 'def' ? 'on' : ''}">Defensas</button></div>`;
  for (const id of (yardTab === 'ship' ? SHIP_IDS : DEF_IDS)) {
    const U = UNITS[id], st = unitStats(id, emp);
    const okReq = reqMet(S, p, U.req) && bLvl(p, 'astillero') > 0;
    const have = (U.kind === 'ship' ? p.ships : p.defs)[id] || 0;
    const mx = Math.min(maxAffordable(p, U.cost), unitMaxLeft(p, id));
    h += `<div class="card ${okReq ? '' : 'locked'}"><div class="card-head"><div class="card-icon">${U.icon}</div>
      <div class="card-title"><b>${U.name}</b><small>Tienes ${fmt(have)}</small></div></div>
      <div class="desc">${U.desc}</div>
      <div class="stats"><span>⚔️ <b>${fmt(st.atk)}</b></span><span>🛡️ <b>${fmt(st.sh)}</b></span><span>❤️ <b>${fmt(st.hull)}</b></span>
      ${U.kind === 'ship' ? `<span>📦 <b>${fmt(U.cargo)}</b></span><span>💨 <b>${U.speed}</b></span><span>🧪 <b>${U.fuel}</b></span>` : ''}</div>
      ${reqHtml(U.req, p)}<div class="cost">${costHtml(U.cost, p)}</div>
      ${okReq ? `<div class="row"><input type="number" min="1" inputmode="numeric" id="q-${id}" value="${mx > 0 ? 1 : 0}">
        <button class="btn sec small" data-act="qmax" data-id="${id}">Máx (${fmt(mx)})</button><span class="spacer"></span>
        <button class="btn small" data-act="queue" data-id="${id}" ${mx > 0 ? '' : 'disabled'}>Construir</button></div>` : ''}</div>`;
  }
  return h;
}

// ---------- vista: galaxia ----------
function viewGalaxia() {
  const emp = S.empires.player;
  let h = `<h2>🌌 Galaxia</h2><div class="sys-nav">
    <button class="btn sec" data-act="gsys" data-d="-1">◀</button>
    <select class="inp" id="gsysSel">${Array.from({ length: GALAXY_SYSTEMS }, (_, i) => `<option value="${i + 1}" ${gSys === i + 1 ? 'selected' : ''}>Sistema ${i + 1}${myPlanets().some(p => p.sys === i + 1) ? ' ★' : ''}</option>`).join('')}</select>
    <button class="btn sec" data-act="gsys" data-d="1">▶</button></div>`;
  const p = cur();
  for (let pos = 1; pos <= SYSTEM_SLOTS; pos++) {
    const t = planetAt(S, gSys, pos);
    const sp = p ? fleetSpeed(S, 'player', { caza: 1 }) : 1;
    const dist = p ? `${turnsTxt(travelTurns(p.sys, gSys, sp))} (caza)` : '';
    let info, acts = '';
    if (!t) {
      info = `<b class="muted">Espacio libre</b><small class="muted">${dist}</small>`;
      acts = `<button class="btn sec" data-act="dispatch" data-sys="${gSys}" data-pos="${pos}" data-m="colonizar" title="Colonizar">🌱</button>`;
    } else if (t.owner === 'player') {
      info = `<b>${esc(t.name)}</b><span class="tag me">Tuyo</span>`;
      acts = t.id !== curP ? `<button class="btn sec" data-act="dispatch" data-sys="${gSys}" data-pos="${pos}" data-m="transportar" title="Transportar">📦</button>` : '';
    } else {
      const lastSpy = S.reports.find(r => r.kind === 'spy' && r.data.coords === `${gSys}:${pos}`);
      info = `<b>${esc(t.name)}</b><span class="tag ai">${esc(S.empires[t.owner].name)}</span> <small class="muted">${lastSpy ? `espiado T${lastSpy.turn}` : 'sin espiar'}</small>`;
      acts = `<button class="btn sec" data-act="dispatch" data-sys="${gSys}" data-pos="${pos}" data-m="espiar" title="Espiar">👁️</button><button class="btn danger" data-act="dispatch" data-sys="${gSys}" data-pos="${pos}" data-m="atacar" title="Atacar">⚔️</button>`;
    }
    h += `<div class="galaxy-row"><span class="pos">${pos}</span>${t ? `<div class="planet-orb sm" style="${orbStyle(t)}"></div>` : '<div class="slot-empty"></div>'}<div class="info">${info}</div><div class="acts">${acts}</div></div>`;
  }
  h += `<div class="muted" style="font-size:12px;margin-top:8px">Colonias: ${myPlanets().length}/${maxPlanets(emp)}. Las posiciones exteriores (7-8) producen más plasma.</div>`;
  return h;
}

// ---------- vista: flotas ----------
function fleetCard(f, hostile) {
  const M = MISSIONS[f.mission];
  const from = planetById(S, f.from);
  const when = f.returning ? f.returnTurn : f.arriveTurn;
  const tgt = planetAt(S, f.target.sys, f.target.pos);
  if (hostile) {
    return `<div class="card fleet hostile"><div class="row"><b>${M.icon} ${M.name} enemigo</b><span class="spacer"></span><span class="bad">Llega en ${turnsTxt(when - S.turn)} (T${when})</span></div>
      <div style="font-size:14px;margin-top:6px">Objetivo: ${tgt ? esc(tgt.name) : ''} [${f.target.sys}:${f.target.pos}] · ${unitCount(f.ships)} naves detectadas</div></div>`;
  }
  return `<div class="card fleet"><div class="row"><b>${M.icon} ${M.name}</b><span class="spacer"></span>
      <span class="${f.returning ? 'muted' : 'good'}">${f.returning ? '↩ Regresa' : '→ Llega'} en ${turnsTxt(Math.max(0, when - S.turn))} (T${when})</span></div>
    <div style="font-size:13px;margin:6px 0" class="muted">${from ? esc(from.name) : '?'} [${f.origin.sys}:${f.origin.pos}] → ${tgt ? esc(tgt.name) + ' ' : ''}[${f.target.sys}:${f.target.pos}]</div>
    <div style="font-size:14px">${unitsList(f.ships)}</div>
    ${costSum(f.cargo) ? `<div class="cost">📦 ${costHtml(f.cargo)}</div>` : ''}
    ${!f.returning ? `<div class="row end"><button class="btn sec small" data-act="recall" data-id="${f.id}">↩ Retirar</button></div>` : ''}</div>`;
}
function viewFlotas() {
  const mine = S.fleets.filter(f => f.owner === 'player');
  const hostile = hostileIncoming(S, 'player');
  let h = `<h2>🛰️ Flotas</h2><button class="btn block" data-act="dispatch" style="margin-bottom:12px">+ Enviar nueva flota desde ${esc(cur().name)}</button>`;
  if (hostile.length) h += `<h3 class="bad">Amenazas detectadas</h3>` + hostile.map(f => fleetCard(f, true)).join('');
  h += `<h3>Tus flotas en movimiento</h3>` + (mine.length ? mine.map(f => fleetCard(f, false)).join('') : '<div class="card muted">No hay flotas en vuelo.</div>');
  h += `<div class="muted" style="font-size:12px">Consejo: si se acerca un ataque que no puedes ganar, envía tus naves y recursos a otro planeta (despliegue o transporte) para salvarlos.</div>`;
  return h;
}

// ---------- vista: informes ----------
function unitTable(before, after) {
  const keys = Object.keys(before).filter(k => before[k] > 0);
  if (!keys.length) return '<div class="muted" style="font-size:13px">Sin unidades.</div>';
  return `<table class="unit-table"><tr><th>Unidad</th><th>Antes</th><th>Después</th></tr>` + keys.map(k => {
    const a = after[k] || 0, lost = before[k] - a;
    return `<tr><td>${UNITS[k].icon} ${UNITS[k].name}</td><td>${fmt(before[k])}</td><td>${fmt(a)} ${lost > 0 ? `<span class="lost">−${fmt(lost)}</span>` : ''}</td></tr>`;
  }).join('') + `</table>`;
}
function reportBody(r) {
  const d = r.data;
  if (r.kind === 'combat') {
    const iAtt = d.attOwner === 'player';
    const won = (d.winner === 'atacante') === iAtt && d.winner !== 'empate';
    const restored = Object.keys(d.restored || {}).map(k => `${d.restored[k]} ${UNITS[k].name}`).join(', ');
    return `<div class="${d.winner === 'empate' ? 'warn' : won ? 'good' : 'bad'}" style="font-weight:700;margin-bottom:6px">${d.winner === 'empate' ? 'Empate' : won ? 'Victoria' : 'Derrota'} · ${d.rounds} ronda(s)${d.captured ? ' · PLANETA CONQUISTADO' : ''}</div>
      <div><b>Atacante:</b> ${esc(d.attacker)}</div>${unitTable(d.before.att, d.after.att)}
      <div><b>Defensor:</b> ${esc(d.defender)}</div>${unitTable(d.before.def, d.after.def)}
      ${restored ? `<div class="muted" style="font-size:13px">🔧 Defensas reparadas: ${restored}</div>` : ''}
      <div style="font-size:13px">Pérdidas atacante: ${fmt(d.attLost)} · defensor: ${fmt(d.defLost)}</div>
      ${costSum(d.loot) ? `<div class="cost">Botín: ${costHtml(d.loot)}</div>` : ''}`;
  }
  if (r.kind === 'spy') {
    let h = `<div class="cost">${costHtml(d.res)}</div><div style="font-size:13px">Potencia militar estimada: <b>${fmt(d.power)}</b></div>
      <div style="margin-top:6px"><b>Naves:</b> ${unitsList(d.ships)}</div><div style="margin-top:6px"><b>Defensas:</b> ${unitsList(d.defs)}</div>`;
    if (d.b) h += `<div style="margin-top:6px;font-size:13px"><b>Edificios:</b> ${Object.keys(d.b).filter(k => d.b[k]).map(k => `${BUILDINGS[k].name} ${d.b[k]}`).join(', ') || 'ninguno'}</div>`;
    else h += `<div class="muted" style="font-size:12px;margin-top:6px">Tu tecnología de espionaje es inferior: no ves sus edificios.</div>`;
    if (d.tech) h += `<div style="margin-top:6px;font-size:13px"><b>Tecnologías:</b> ${Object.keys(d.tech).map(k => `${TECHS[k].name} ${d.tech[k]}`).join(', ') || 'ninguna'}</div>`;
    if (d.ownerKey !== 'player') h += `<div class="row end" style="margin-top:8px"><button class="btn danger small" data-act="dispatch" data-sys="${d.coords.split(':')[0]}" data-pos="${d.coords.split(':')[1]}" data-m="atacar">⚔️ Atacar</button></div>`;
    return h;
  }
  return '';
}
function viewInformes() {
  let h = `<div class="row"><h2 style="flex:1">📜 Informes</h2>${S.reports.length ? '<button class="btn sec small" data-act="clearReports">Borrar todos</button>' : ''}</div>`;
  if (!S.reports.length) return h + '<div class="card muted">Aún no hay informes de combate ni de espionaje.</div>';
  for (const r of S.reports) {
    const open = openReports.has(r.id);
    const title = r.kind === 'combat'
      ? `⚔️ Combate en ${esc(r.data.planet)} [${r.data.coords}]`
      : `👁️ Espionaje de ${esc(r.data.planet)} [${r.data.coords}]`;
    h += `<div class="card"><div class="report-head" data-act="report" data-id="${r.id}">${r.read ? '' : '<span class="dot"></span>'}<b style="flex:1">${title}</b><small class="muted">T${r.turn} ${open ? '▲' : '▼'}</small></div>${open ? `<div style="margin-top:8px">${reportBody(r)}</div>` : ''}</div>`;
  }
  return h;
}

// ---------- envío de flotas (modal) ----------
function openDispatch(sys, pos, mission) {
  const p = cur();
  D = { origin: p.id, sys: sys || p.sys, pos: pos || p.pos, mission: mission || null, ships: {}, cargo: zeroRes() };
  if (D.mission === 'espiar' && p.ships.sonda) D.ships.sonda = 1;
  if (D.mission === 'colonizar' && p.ships.colonizadora) D.ships.colonizadora = 1;
  renderDispatch();
}
function renderDispatch() {
  const p = planetById(S, D.origin);
  const target = planetAt(S, D.sys, D.pos);
  const missions = validMissions(S, p, target, 'player');
  if (!missions.includes(D.mission)) D.mission = missions[0] || null;
  const showCargo = ['transportar', 'desplegar', 'colonizar'].includes(D.mission);
  if (!showCargo) D.cargo = zeroRes();
  const tdesc = !target ? 'Espacio libre' : target.owner === 'player' ? `${esc(target.name)} <span class="tag me">Tuyo</span>` : `${esc(target.name)} <span class="tag ai">${esc(S.empires[target.owner].name)}</span>`;
  let h = `<h2>🛰️ Enviar flota</h2>
    <div class="field"><label>Origen</label><select class="inp" id="dOrigin" style="width:100%">${myPlanets().map(q => `<option value="${q.id}" ${q.id === D.origin ? 'selected' : ''}>${esc(q.name)} [${q.sys}:${q.pos}]</option>`).join('')}</select></div>
    <div class="field"><label>Destino</label><div class="row"><span>Sistema</span><input type="number" id="dSys" min="1" max="${GALAXY_SYSTEMS}" value="${D.sys}" style="width:70px"><span>Posición</span><input type="number" id="dPos" min="1" max="${SYSTEM_SLOTS}" value="${D.pos}" style="width:60px"></div>
      <div style="margin-top:6px;font-size:14px">${tdesc}</div></div>
    <div class="field"><label>Misión</label><div class="subtabs">${missions.length ? missions.map(m => `<button data-dm="${m}" class="${D.mission === m ? 'on' : ''}">${MISSIONS[m].icon} ${MISSIONS[m].name}</button>`).join('') : '<span class="muted">Elige otro destino.</span>'}</div></div>
    <div class="field"><label>Naves</label>`;
  const ids = SHIP_IDS.filter(id => p.ships[id] > 0);
  if (!ids.length) h += `<div class="muted">No hay naves en este planeta.</div>`;
  else {
    h += `<div class="row" style="margin-bottom:6px"><button class="btn sec small" data-dall="1">Todas</button><button class="btn sec small" data-dall="0">Ninguna</button></div>`;
    h += ids.map(id => `<div class="list-line"><span>${UNITS[id].icon} ${UNITS[id].name} <small class="muted">(${fmt(p.ships[id])})</small></span>
      <span class="row"><input type="number" min="0" inputmode="numeric" data-ds="${id}" value="${D.ships[id] || 0}" style="width:70px"><button class="btn sec small" data-dmax="${id}">Máx</button></span></div>`).join('');
  }
  h += `</div>`;
  if (showCargo) {
    h += `<div class="field"><label>Carga</label>` + RES.map(r => `<div class="list-line"><span>${RES_ICON[r]} ${RES_NAMES[r]} <small class="muted">(${fmt(p.res[r])})</small></span>
      <span class="row"><input type="number" min="0" inputmode="numeric" data-dc="${r}" value="${D.cargo[r] || 0}" style="width:90px"><button class="btn sec small" data-dcmax="${r}">Máx</button></span></div>`).join('') + `</div>`;
  }
  h += `<div class="card" id="dSummary"></div>
    <div class="row"><button class="btn sec" data-close="1">Cancelar</button><span class="spacer"></span><button class="btn" id="dSend">Enviar</button></div>`;
  showModal(h);
  updateDispatchSummary();
}
function updateDispatchSummary() {
  const p = planetById(S, D.origin);
  const plan = planFleet(S, p, D.ships, D.sys, D.pos, D.mission, D.cargo);
  const box = $('#dSummary'); if (!box) return;
  const has = unitCount(cleanUnits(Object.assign({}, D.ships))) > 0;
  box.innerHTML = has && plan.travel ? `<div class="list-line"><span>Duración (ida)</span><b>${turnsTxt(plan.travel)} · llega T${S.turn + plan.travel}</b></div>
    <div class="list-line"><span>Combustible</span><b>🧪 ${fmt(plan.fuel)}</b></div>
    <div class="list-line"><span>Capacidad de carga</span><b>${fmt(plan.cargoSum)} / ${fmt(plan.capacity)}</b></div>
    ${plan.ok ? '' : `<div class="req">${esc(plan.msg)}</div>`}` : `<span class="muted">${esc(plan.msg || 'Selecciona naves.')}</span>`;
  $('#dSend').disabled = !plan.ok || !D.mission;
}
function bindDispatch(box) {
  box.addEventListener('change', e => {
    const t = e.target;
    if (!D) return;
    if (t.id === 'dOrigin') { D.origin = +t.value; D.ships = {}; D.cargo = zeroRes(); renderDispatch(); }
    else if (t.id === 'dSys' || t.id === 'dPos') {
      D.sys = Math.max(1, Math.min(GALAXY_SYSTEMS, +$('#dSys').value || 1));
      D.pos = Math.max(1, Math.min(SYSTEM_SLOTS, +$('#dPos').value || 1));
      renderDispatch();
    }
  });
  box.addEventListener('input', e => {
    const t = e.target;
    if (!D) return;
    if (t.dataset.ds) { D.ships[t.dataset.ds] = Math.max(0, Math.floor(+t.value || 0)); updateDispatchSummary(); }
    if (t.dataset.dc) { D.cargo[t.dataset.dc] = Math.max(0, Math.floor(+t.value || 0)); updateDispatchSummary(); }
  });
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !D) return;
    const p = planetById(S, D.origin);
    if (b.dataset.dm) { D.mission = b.dataset.dm; renderDispatch(); }
    else if (b.dataset.dall !== undefined) {
      D.ships = {};
      if (b.dataset.dall === '1') for (const id of SHIP_IDS) if (p.ships[id] > 0 && !(D.mission === 'espiar' && id !== 'sonda')) D.ships[id] = p.ships[id];
      renderDispatch();
    } else if (b.dataset.dmax) { D.ships[b.dataset.dmax] = p.ships[b.dataset.dmax] || 0; renderDispatch(); }
    else if (b.dataset.dcmax) {
      const r = b.dataset.dcmax;
      const cap = fleetCapacity(cleanUnits(Object.assign({}, D.ships)));
      const used = costSum(D.cargo) - (D.cargo[r] || 0);
      let avail = p.res[r];
      if (r === 'plasma') avail -= fleetFuel(cleanUnits(Object.assign({}, D.ships)), p.sys, D.sys);
      D.cargo[r] = Math.max(0, Math.floor(Math.min(avail, cap - used)));
      renderDispatch();
    } else if (b.id === 'dSend') {
      const r = sendFleet(S, p, D.ships, D.sys, D.pos, D.mission, D.cargo);
      if (r.ok) { closeModal(); D = null; act(r, `Flota enviada · llega en ${turnsTxt(r.fleet.travel)}`); }
      else toast(r.msg);
    }
  });
}

// ---------- modales ----------
function showModal(html) {
  $('#modalBox').innerHTML = html;
  $('#modal').hidden = false;
}
function closeModal() { $('#modal').hidden = true; $('#modalBox').innerHTML = ''; D = null; }

function showTurnSummary(seqBefore) {
  const ev = S.log.filter(l => l.seq > seqBefore);
  if (S.over) return showGameOver();
  if (!ev.length || !S.settings.summary) return;
  showModal(`<h2>📡 Informe del turno ${S.turn}</h2>` + ev.map(l => `<div class="event ${l.kind}">${esc(l.text)}</div>`).join('')
    + `<div class="row" style="margin-top:12px"><label class="muted" style="font-size:13px"><input type="checkbox" id="sumToggle"> No mostrar más</label><span class="spacer"></span><button class="btn" data-close="1">Continuar</button></div>`);
}
function showGameOver() {
  const win = S.over.winner === 'player';
  showModal(`<div style="text-align:center"><div style="font-size:64px">${win ? '🏆' : '💀'}</div>
    <h2>${win ? '¡Victoria!' : 'Derrota'}</h2>
    <p>${win ? `Has aniquilado a la ${AI_EMPIRE_NAME} en el turno ${S.over.turn}.` : `Tu imperio ha caído en el turno ${S.over.turn}.`}</p>
    <p class="muted">Puntos: ${fmt(S.empires.player.points)} frente a ${fmt(S.empires.ai.points)}</p>
    <div class="row" style="justify-content:center;margin-top:14px"><button class="btn sec" data-close="1">Ver galaxia</button><button class="btn" data-menu="new">Nueva partida</button></div></div>`);
}

const HELP_HTML = `<div class="help">
  <p><b>Objetivo:</b> derrota a la ${AI_EMPIRE_NAME} conquistando todos sus planetas. Pierdes si te quedas sin planetas.</p>
  <p><b>Turnos:</b> todo se mide en turnos. Da tus órdenes (construir, investigar, enviar flotas) y pulsa <b>Terminar turno</b>. Entonces la IA actúa, se producen recursos, avanzan las colas y llegan las flotas.</p>
  <p><b>Guardado:</b> la partida se guarda automáticamente tras cada acción y cada turno. También se guarda una copia del turno anterior.</p>
  <p><b>Economía:</b> las minas producen hierro, silicio y plasma, pero consumen energía. Si la energía no llega, producen menos. Los almacenes limitan lo que puedes acumular.</p>
  <p><b>Planetas:</b> cada planeta tiene sus propios recursos, edificios, astillero y defensas. Solo puede construir un edificio a la vez. La investigación es común a todo el imperio.</p>
  <p><b>Flotas:</b> desde Galaxia o Flotas puedes espiar, atacar, colonizar, transportar o desplegar. Los viajes gastan plasma. Los atacantes vencedores se llevan hasta la mitad de los recursos del planeta, según la capacidad de carga.</p>
  <p><b>Combate:</b> dura hasta 6 rondas. Las armas, escudos y blindaje mejoran con la investigación. Tras un combate se repara cerca del 60% de las defensas destruidas.</p>
  <p><b>Conquista:</b> incluye Naves de asalto en un ataque. Si ganas y no queda ninguna nave ni defensa enemiga, el planeta pasa a ser tuyo.</p>
  <p><b>La IA</b> espía, construye, coloniza, saquea planetas débiles y evacúa su flota si va a perder. ¡Vigila las alertas rojas!</p></div>`;

function showMenu() {
  showModal(`<h2>☰ Menú</h2>
    <div class="muted" style="font-size:13px;margin-bottom:10px">💾 Guardado automático activo · Turno ${S.turn} · ${esc(S.empires.player.name)}</div>
    <button class="btn sec block" data-menu="help" style="margin-bottom:8px">❓ Cómo se juega</button>
    <button class="btn sec block" data-menu="export" style="margin-bottom:8px">⬇️ Exportar partida (archivo)</button>
    <button class="btn sec block" data-menu="import" style="margin-bottom:8px">⬆️ Importar partida</button>
    <button class="btn sec block" data-menu="undo" style="margin-bottom:8px">⏪ Volver al turno anterior</button>
    <button class="btn sec block" data-menu="toggleSum" style="margin-bottom:8px">📡 Resumen de turno: ${S.settings.summary ? 'activado' : 'desactivado'}</button>
    <button class="btn danger block" data-menu="new" style="margin-bottom:8px">🆕 Nueva partida</button>
    <button class="btn block" data-close="1">Cerrar</button>
    <input type="file" id="importFile" accept=".json,application/json" hidden>`);
}

function handleMenu(cmd) {
  if (cmd === 'help') showModal(`<h2>❓ Cómo se juega</h2>${HELP_HTML}<button class="btn block" data-close="1">Entendido</button>`);
  else if (cmd === 'export') {
    const blob = new Blob([JSON.stringify(S)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `dominio-estelar-turno${S.turn}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Partida exportada');
  } else if (cmd === 'import') $('#importFile').click();
  else if (cmd === 'undo') {
    const prev = loadSave(BACKUP_KEY);
    if (!prev) return toast('No hay copia del turno anterior.');
    if (!confirm(`¿Volver al turno ${prev.turn}? Se perderá el turno actual.`)) return;
    S = prev; save(); localStorage.removeItem(BACKUP_KEY); closeModal(); renderAll(); toast(`Restaurado el turno ${S.turn}`);
  } else if (cmd === 'toggleSum') { S.settings.summary = !S.settings.summary; save(); showMenu(); }
  else if (cmd === 'new') {
    if (!S.over && !confirm('¿Empezar una partida nueva? La actual se perderá (expórtala antes si quieres conservarla).')) return;
    closeModal(); showStart(true);
  }
}
function importFile(file) {
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const o = JSON.parse(rd.result);
      if (!o || !Array.isArray(o.planets) || !o.empires || !o.empires.player) throw new Error('formato');
      S = o; save(); closeModal(); startGameUI(); toast(`Partida importada (turno ${S.turn})`);
    } catch (e) { toast('Archivo no válido'); }
  };
  rd.readAsText(file);
}

// ---------- pantalla de inicio ----------
function showStart(forceNew) {
  const saved = forceNew ? null : loadSave();
  $('#app').hidden = true;
  const st = $('#start'); st.hidden = false;
  st.innerHTML = `<div class="start-box">
    <div style="font-size:64px">🪐</div><div class="logo">DOMINIO ESTELAR</div>
    <div class="muted" style="margin-bottom:18px">Estrategia espacial por turnos</div>
    ${saved ? `<button class="btn block" data-start="continue" style="margin-bottom:10px;padding:14px">▶ Continuar partida · turno ${saved.turn}</button>` : ''}
    <div class="card"><b>Nueva partida</b>
      <div class="field" style="margin-top:10px"><label>Nombre de tu imperio</label><input type="text" id="sName" maxlength="24" placeholder="Mi imperio"></div>
      <div class="field"><label>Nombre de tu planeta natal</label><input type="text" id="sPlanet" maxlength="20" placeholder="Nueva Esperanza"></div>
      <label class="muted" style="font-size:13px">Dificultad de la IA</label>
      <div class="diff">${Object.keys(AI_CFG).map(k => `<label><input type="radio" name="diff" value="${k}" ${k === 'normal' ? 'checked' : ''}>${AI_CFG[k].label}</label>`).join('')}</div>
      <button class="btn block" data-start="new">🚀 Comenzar</button></div>
    <details class="card" style="margin-top:4px"><summary>❓ Cómo se juega</summary>${HELP_HTML}</details>
  </div>`;
}
function startGameUI() {
  $('#start').hidden = true; $('#app').hidden = false;
  curP = (myPlanets().find(p => p.home) || myPlanets()[0] || {}).id;
  const p = cur(); gSys = p ? p.sys : 1;
  tab = 'planeta';
  renderAll();
  if (S.over) showGameOver();
}

// ---------- eventos ----------
function doEndTurn() {
  if (!S || S.over) return;
  const btn = $('#endTurn'); btn.disabled = true;
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify(S)); } catch (e) { /* sin copia */ }
  const seq = endTurn(S);
  save();
  renderAll();
  window.scrollTo({ top: 0 });
  showTurnSummary(seq);
  btn.disabled = !!S.over;
}

function onViewClick(e) {
  const b = e.target.closest('[data-act],[data-tab]');
  if (!b) return;
  if (b.dataset.tab && !b.dataset.act) { tab = b.dataset.tab; renderAll(); window.scrollTo({ top: 0 }); return; }
  const p = cur(), a = b.dataset.act;
  switch (a) {
    case 'build': act(startBuilding(S, p, b.dataset.id), 'Construcción iniciada'); break;
    case 'cancelBuild': if (confirm('¿Cancelar la construcción? Se devolverán los recursos.')) act(cancelBuilding(S, p), 'Construcción cancelada'); break;
    case 'research': act(startResearch(S, p, b.dataset.id), 'Investigación iniciada'); break;
    case 'cancelResearch': if (confirm('¿Cancelar la investigación? Se devolverán los recursos.')) act(cancelResearch(S, 'player'), 'Investigación cancelada'); break;
    case 'yard': yardTab = b.dataset.k; renderView(); break;
    case 'qmax': {
      const id = b.dataset.id, U = UNITS[id];
      $('#q-' + id).value = Math.min(maxAffordable(p, U.cost), unitMaxLeft(p, id));
      break;
    }
    case 'queue': {
      const id = b.dataset.id, n = +$('#q-' + id).value;
      act(queueUnits(S, p, id, n), `Añadido a la cola del astillero`);
      break;
    }
    case 'cancelQueue': if (confirm('¿Cancelar este pedido? Se devolverán los recursos.')) act(cancelQueueItem(S, p, +b.dataset.i), 'Pedido cancelado'); break;
    case 'gsys': gSys = ((gSys - 1 + (+b.dataset.d) + GALAXY_SYSTEMS) % GALAXY_SYSTEMS) + 1; renderView(); break;
    case 'dispatch': openDispatch(+b.dataset.sys || null, +b.dataset.pos || null, b.dataset.m || null); break;
    case 'recall': {
      const f = S.fleets.find(x => x.id === +b.dataset.id);
      if (f && confirm('¿Ordenar el regreso de la flota?')) act(recallFleet(S, f), 'La flota regresa');
      break;
    }
    case 'report': {
      const id = +b.dataset.id, r = S.reports.find(x => x.id === id);
      if (openReports.has(id)) openReports.delete(id); else openReports.add(id);
      if (r && !r.read) { r.read = true; save(); renderTabs(); }
      renderView(); break;
    }
    case 'clearReports': if (confirm('¿Borrar todos los informes?')) { S.reports = []; save(); renderAll(); } break;
    case 'rename': {
      const n = prompt('Nuevo nombre del planeta:', p.name);
      if (n && n.trim()) { p.name = n.trim().slice(0, 20); save(); renderAll(); }
      break;
    }
  }
}

function init() {
  $('#view').addEventListener('click', onViewClick);
  $('#view').addEventListener('change', e => { if (e.target.id === 'gsysSel') { gSys = +e.target.value; renderView(); } });
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; renderAll(); window.scrollTo({ top: 0 }); } });
  $('#planetSel').addEventListener('change', e => { curP = +e.target.value; const p = cur(); if (p) gSys = p.sys; renderAll(); });
  $('#menuBtn').addEventListener('click', showMenu);
  $('#endTurn').addEventListener('click', doEndTurn);
  $('#alertBar').addEventListener('click', () => { tab = 'flotas'; renderAll(); });
  const modal = $('#modal'), box = $('#modalBox');
  modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
  box.addEventListener('click', e => {
    const b = e.target.closest('button,[data-act]'); if (!b) return;
    if (b.dataset.close) {
      const t = $('#sumToggle'); if (t && t.checked) { S.settings.summary = false; save(); }
      closeModal();
    } else if (b.dataset.menu) handleMenu(b.dataset.menu);
    else if (b.dataset.act === 'dispatch') { closeModal(); openDispatch(+b.dataset.sys, +b.dataset.pos, b.dataset.m); }
  });
  box.addEventListener('change', e => { if (e.target.id === 'importFile' && e.target.files[0]) importFile(e.target.files[0]); });
  bindDispatch(box);
  // informes: el botón "Atacar" dentro de un informe está en #view
  $('#start').addEventListener('click', e => {
    const b = e.target.closest('[data-start]'); if (!b) return;
    if (b.dataset.start === 'continue') { S = loadSave(); if (S) startGameUI(); }
    else {
      const diff = (document.querySelector('input[name=diff]:checked') || {}).value || 'normal';
      S = newGame({ difficulty: diff, name: $('#sName').value, planetName: $('#sPlanet').value });
      localStorage.removeItem(BACKUP_KEY);
      save(); startGameUI();
      showModal(`<h2>🪐 Bienvenido, comandante</h2>${HELP_HTML}<button class="btn block" data-close="1">¡A conquistar la galaxia!</button>`);
    }
  });
  // guardar también al ocultar la app (cambio de app en el móvil)
  document.addEventListener('visibilitychange', () => { if (document.hidden && S) save(); });

  showStart(false);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
document.addEventListener('DOMContentLoaded', init);
