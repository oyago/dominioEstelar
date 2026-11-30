'use strict';
// ===================== MOTOR DEL JUEGO =====================
// Lógica pura (sin DOM). Todo el estado de la partida vive en un objeto JSON
// serializable, que se guarda al final de cada turno y tras cada acción.

const SAVE_KEY = 'dominio_estelar_save_v1';
const BACKUP_KEY = 'dominio_estelar_prev_v1';

// ---------- utilidades ----------
function rint(n) { return Math.floor(Math.random() * n); }
function zeroRes() { return { hierro: 0, silicio: 0, plasma: 0 }; }
function costSum(c) { let s = 0; for (const r of RES) s += (c[r] || 0); return s; }
function scaleCost(base, f, lvl) {
  const m = Math.pow(f, lvl - 1), c = {};
  for (const r of RES) c[r] = Math.floor((base[r] || 0) * m);
  return c;
}
function mulCost(c, n) { const o = {}; for (const r of RES) o[r] = (c[r] || 0) * n; return o; }
function canAfford(p, c) { return RES.every(r => p.res[r] >= (c[r] || 0)); }
function pay(p, c) { for (const r of RES) p.res[r] -= (c[r] || 0); }
function addRes(dst, src) { if (!src) return; for (const r of RES) dst[r] = (dst[r] || 0) + (src[r] || 0); }
function maxAffordable(p, c) {
  let n = Infinity;
  for (const r of RES) if ((c[r] || 0) > 0) n = Math.min(n, Math.floor(p.res[r] / c[r]));
  return n === Infinity ? 0 : Math.max(0, n);
}
function addUnits(dst, src) { for (const k in src) if (src[k] > 0) dst[k] = (dst[k] || 0) + src[k]; }
function unitCount(u) { let s = 0; for (const k in u) s += u[k] || 0; return s; }
function cleanUnits(u) { for (const k in u) if (!(u[k] > 0)) delete u[k]; return u; }
function techLvl(emp, id) { return emp.tech[id] || 0; }
function bLvl(p, id) { return p.b[id] || 0; }
function ok(extra) { return Object.assign({ ok: true }, extra); }
function fail(msg) { return { ok: false, msg }; }
function enemyOf(owner) { return owner === 'ai' ? 'player' : 'ai'; }

// ---------- consultas de estado ----------
function planetById(s, id) { return s.planets.find(p => p.id === id) || null; }
function planetAt(s, sys, pos) { return s.planets.find(p => p.sys === sys && p.pos === pos) || null; }
function planetsOf(s, owner) { return s.planets.filter(p => p.owner === owner); }
function maxPlanets(emp) { return 1 + techLvl(emp, 'astrofisica'); }

function log(s, owner, text, kind) {
  if (owner !== 'player') return;
  s.logSeq = (s.logSeq || 0) + 1;
  s.log.push({ seq: s.logSeq, turn: s.turn, text, kind: kind || 'info' });
  if (s.log.length > 300) s.log.splice(0, s.log.length - 300);
}
function addReport(s, to, kind, data) {
  if (to !== 'player') return;
  s.reports.unshift({ id: s.nextId++, turn: s.turn, kind, data, read: false });
  if (s.reports.length > 80) s.reports.length = 80;
}

function reqMet(s, p, req) {
  if (!req) return true;
  const emp = s.empires[p.owner];
  for (const k in req) {
    const lvl = BUILDINGS[k] ? bLvl(p, k) : techLvl(emp, k);
    if (lvl < req[k]) return false;
  }
  return true;
}
function reqName(k) { return (BUILDINGS[k] || TECHS[k]).name; }

// ---------- creación ----------
function makePlanet(s, owner, sys, pos, name, home) {
  const p = {
    id: s.nextId++, name, sys, pos, owner, home: !!home,
    res: zeroRes(),
    b: { mina: 0, refineria: 0, extractor: 0, solar: 0, almacen: 0, robotica: 0, astillero: 0, laboratorio: 0 },
    ships: {}, defs: {}, bq: null, sq: [],
  };
  s.planets.push(p);
  return p;
}
function randomPlanetName(s) {
  const used = new Set(s.planets.map(p => p.name));
  const free = PLANET_NAMES.filter(n => !used.has(n));
  return free.length ? free[rint(free.length)] : 'Colonia ' + s.nextId;
}

function newGame(opts) {
  const difficulty = AI_CFG[opts.difficulty] ? opts.difficulty : 'normal';
  const s = {
    version: GAME_VERSION, turn: 1, difficulty, nextId: 1, logSeq: 0,
    planets: [], fleets: [], reports: [], log: [], over: null,
    settings: { summary: true },
    empires: {
      player: { name: (opts.name || '').trim() || 'Tu imperio', tech: {}, rq: null, points: 0, intel: {} },
      ai: { name: AI_EMPIRE_NAME, tech: {}, rq: null, points: 0, intel: {} },
    },
  };
  const pSys = 2 + rint(3), aSys = GALAXY_SYSTEMS - 1 - rint(3);
  const pp = makePlanet(s, 'player', pSys, 4 + rint(3), (opts.planetName || '').trim() || 'Nueva Esperanza', true);
  const ap = makePlanet(s, 'ai', aSys, 4 + rint(3), 'Vorthak Prime', true);
  for (const p of [pp, ap]) p.res = { hierro: 800, silicio: 500, plasma: 200 };
  log(s, 'player', `Bienvenido, comandante. Tu imperio comienza en ${pp.name} [${pp.sys}:${pp.pos}]. La ${AI_EMPIRE_NAME} acecha en algún lugar de la galaxia.`, 'info');
  log(s, 'player', 'Consejo: construye primero una Planta solar; las minas necesitan energía.', 'info');
  return s;
}

// ---------- economía ----------
function growth(l) { return l * Math.pow(1.1, l); }
function energyUseOf(id, l) {
  if (id === 'mina' || id === 'refineria') return Math.ceil(10 * growth(l));
  if (id === 'extractor') return Math.ceil(20 * growth(l));
  return 0;
}
function solarOutput(s, p, l) {
  const emp = s.empires[p.owner];
  return Math.floor(20 * growth(l) * (1 + 0.05 * techLvl(emp, 'energia')));
}
function energyInfo(s, p) {
  const prod = solarOutput(s, p, bLvl(p, 'solar'));
  const use = energyUseOf('mina', bLvl(p, 'mina')) + energyUseOf('refineria', bLvl(p, 'refineria')) + energyUseOf('extractor', bLvl(p, 'extractor'));
  return { prod, use, factor: use === 0 ? 1 : Math.min(1, prod / use) };
}
function prodMult(s, p) {
  return PROD_MULT * (p.owner === 'ai' ? (AI_CFG[s.difficulty] || AI_CFG.normal).prod : 1);
}
// producción bruta de una mina a un nivel (sin factor energético)
function mineOutput(s, p, id, l) {
  const m = prodMult(s, p);
  if (id === 'mina') return Math.floor(30 * growth(l) * m);
  if (id === 'refineria') return Math.floor(20 * growth(l) * m);
  if (id === 'extractor') return Math.floor(10 * growth(l) * (0.6 + 0.1 * p.pos) * m);
  return 0;
}
function production(s, p) {
  const f = energyInfo(s, p).factor, m = prodMult(s, p);
  return {
    hierro: Math.floor(30 * m + mineOutput(s, p, 'mina', bLvl(p, 'mina')) * f),
    silicio: Math.floor(15 * m + mineOutput(s, p, 'refineria', bLvl(p, 'refineria')) * f),
    plasma: Math.floor(mineOutput(s, p, 'extractor', bLvl(p, 'extractor')) * f),
  };
}
function storageCap(p, lvl) {
  const l = lvl === undefined ? bLvl(p, 'almacen') : lvl;
  return Math.floor(20000 * Math.pow(1.8, l));
}

// ---------- construcción ----------
function buildingCost(id, lvl) { return scaleCost(BUILDINGS[id].cost, BUILDINGS[id].f, lvl); }
function buildTurns(cost, p) { return Math.max(1, Math.ceil(costSum(cost) / (3000 * (1 + bLvl(p, 'robotica'))))); }

function startBuilding(s, p, id) {
  const B = BUILDINGS[id];
  if (!B) return fail('Edificio desconocido.');
  if (p.bq) return fail('Ya hay una construcción en curso en este planeta.');
  if (!reqMet(s, p, B.req)) return fail('No cumples los requisitos.');
  const lvl = bLvl(p, id) + 1, cost = buildingCost(id, lvl);
  if (!canAfford(p, cost)) return fail('Recursos insuficientes.');
  pay(p, cost);
  const t = buildTurns(cost, p);
  p.bq = { id, lvl, turnsLeft: t, total: t, cost };
  return ok();
}
function cancelBuilding(s, p) {
  if (!p.bq) return fail('No hay nada en construcción.');
  addRes(p.res, p.bq.cost);
  p.bq = null;
  return ok();
}

// ---------- investigación ----------
function techCost(id, lvl) { return scaleCost(TECHS[id].cost, TECHS[id].f, lvl); }
function researchTurns(cost, p) { return Math.max(1, Math.ceil(costSum(cost) / (2000 * (1 + bLvl(p, 'laboratorio'))))); }

function startResearch(s, p, id) {
  const T = TECHS[id], emp = s.empires[p.owner];
  if (!T) return fail('Tecnología desconocida.');
  if (emp.rq) return fail('Ya hay una investigación en curso.');
  if (bLvl(p, 'laboratorio') < 1) return fail('Este planeta no tiene laboratorio.');
  if (!reqMet(s, p, T.req)) return fail('No cumples los requisitos.');
  const lvl = techLvl(emp, id) + 1, cost = techCost(id, lvl);
  if (!canAfford(p, cost)) return fail('Recursos insuficientes.');
  pay(p, cost);
  const t = researchTurns(cost, p);
  emp.rq = { id, lvl, turnsLeft: t, total: t, cost, planetId: p.id };
  return ok();
}
function cancelResearch(s, owner) {
  const emp = s.empires[owner];
  if (!emp.rq) return fail('No hay investigación en curso.');
  const p = planetById(s, emp.rq.planetId);
  if (p && p.owner === owner) addRes(p.res, emp.rq.cost);
  emp.rq = null;
  return ok();
}

// ---------- astillero ----------
function shipyardCap(p) { return Math.floor(4000 * (1 + bLvl(p, 'astillero')) * (1 + 0.5 * bLvl(p, 'robotica'))); }
function queuedCount(p, id) { return p.sq.filter(q => q.id === id).reduce((a, q) => a + q.n, 0); }
function unitMaxLeft(p, id) {
  const U = UNITS[id];
  if (!U.max) return Infinity;
  return Math.max(0, U.max - (p.defs[id] || 0) - queuedCount(p, id));
}
function queueUnits(s, p, id, n) {
  const U = UNITS[id];
  n = Math.floor(Number(n) || 0);
  if (!U) return fail('Unidad desconocida.');
  if (n < 1) return fail('Indica una cantidad.');
  if (bLvl(p, 'astillero') < 1) return fail('Necesitas un astillero.');
  if (!reqMet(s, p, U.req)) return fail('No cumples los requisitos.');
  n = Math.min(n, unitMaxLeft(p, id));
  if (n < 1) return fail('Has alcanzado el máximo permitido.');
  const cost = mulCost(U.cost, n);
  if (!canAfford(p, cost)) return fail('Recursos insuficientes.');
  pay(p, cost);
  p.sq.push({ id, n, progress: 0 });
  return ok({ n });
}
function cancelQueueItem(s, p, idx) {
  const q = p.sq[idx];
  if (!q) return fail('No existe.');
  addRes(p.res, mulCost(UNITS[q.id].cost, q.n));
  p.sq.splice(idx, 1);
  return ok();
}
function shipyardTurnsEstimate(p) {
  const total = p.sq.reduce((a, q) => a + costSum(UNITS[q.id].cost) * q.n - q.progress, 0);
  return Math.max(1, Math.ceil(total / shipyardCap(p)));
}

// ---------- flotas ----------
function fleetSpeed(s, owner, ships) {
  const emp = s.empires[owner];
  let sp = Infinity;
  for (const id in ships) if (ships[id] > 0) sp = Math.min(sp, UNITS[id].speed);
  if (sp === Infinity) return 0;
  return sp * (1 + 0.1 * techLvl(emp, 'motor') + 0.2 * techLvl(emp, 'hiperespacio'));
}
function travelTurns(fromSys, toSys, speed) {
  const d = Math.abs(fromSys - toSys);
  if (d === 0) return 1;
  return 1 + Math.ceil(d / speed);
}
function fleetFuel(ships, fromSys, toSys) {
  const d = Math.abs(fromSys - toSys);
  let f = 0;
  for (const id in ships) f += (ships[id] || 0) * UNITS[id].fuel;
  return f > 0 ? Math.max(1, Math.ceil(f * (1 + d) / 4)) : 0;
}
function fleetCapacity(ships) {
  let c = 0;
  for (const id in ships) c += (ships[id] || 0) * (UNITS[id].cargo || 0);
  return c;
}
function validMissions(s, p, target, owner) {
  owner = owner || p.owner;
  if (!target) return ['colonizar'];
  if (target === p) return [];
  if (target.owner === owner) return ['transportar', 'desplegar'];
  return ['atacar', 'espiar'];
}

// planificar un envío sin ejecutarlo (para la interfaz)
function planFleet(s, p, ships, sys, pos, mission, cargo) {
  ships = cleanUnits(Object.assign({}, ships));
  const owner = p.owner;
  const out = { ok: false, msg: '', travel: 0, fuel: 0, capacity: 0, cargoSum: 0, speed: 0 };
  for (const id in ships) {
    ships[id] = Math.floor(ships[id]);
    if (ships[id] > (p.ships[id] || 0)) { out.msg = `No tienes suficientes ${UNITS[id].name}.`; return out; }
  }
  if (!unitCount(ships)) { out.msg = 'Selecciona al menos una nave.'; return out; }
  if (!(sys >= 1 && sys <= GALAXY_SYSTEMS && pos >= 1 && pos <= SYSTEM_SLOTS)) { out.msg = 'Coordenadas no válidas.'; return out; }
  if (sys === p.sys && pos === p.pos) { out.msg = 'El destino es el planeta de origen.'; return out; }
  out.speed = fleetSpeed(s, owner, ships);
  out.travel = travelTurns(p.sys, sys, out.speed);
  out.fuel = fleetFuel(ships, p.sys, sys);
  out.capacity = fleetCapacity(ships);
  const c = zeroRes();
  if (cargo) for (const r of RES) c[r] = Math.max(0, Math.floor(Number(cargo[r]) || 0));
  out.cargo = c;
  out.cargoSum = costSum(c);
  out.ships = ships;
  const target = planetAt(s, sys, pos);
  if (mission === 'colonizar') {
    if (target) { out.msg = 'La posición ya está ocupada.'; return out; }
    if (!(ships.colonizadora > 0)) { out.msg = 'Necesitas una Nave colonia.'; return out; }
    const emp = s.empires[owner];
    if (planetsOf(s, owner).length >= maxPlanets(emp)) { out.msg = 'Límite de colonias alcanzado: investiga Astrocartografía.'; return out; }
  } else if (mission === 'atacar') {
    if (!target || target.owner === owner) { out.msg = 'Objetivo no válido.'; return out; }
  } else if (mission === 'espiar') {
    if (!target || target.owner === owner) { out.msg = 'Objetivo no válido.'; return out; }
    if (Object.keys(ships).some(k => k !== 'sonda')) { out.msg = 'Solo puedes enviar sondas a espiar.'; return out; }
  } else if (mission === 'desplegar') {
    if (!target || target.owner !== owner) { out.msg = 'Solo puedes desplegar en tus planetas.'; return out; }
  } else if (mission === 'transportar') {
    if (target && target.owner !== owner) { out.msg = 'Solo puedes transportar a tus planetas.'; return out; }
  } else { out.msg = 'Misión desconocida.'; return out; }
  if (out.cargoSum > out.capacity) { out.msg = 'La carga supera la capacidad de la flota.'; return out; }
  for (const r of RES) if (c[r] > p.res[r]) { out.msg = `No tienes tanto ${RES_NAMES[r].toLowerCase()}.`; return out; }
  if (p.res.plasma < c.plasma + out.fuel) { out.msg = 'Plasma insuficiente para el combustible.'; return out; }
  out.ok = true;
  return out;
}

function sendFleet(s, p, ships, sys, pos, mission, cargo) {
  const plan = planFleet(s, p, ships, sys, pos, mission, cargo);
  if (!plan.ok) return fail(plan.msg);
  for (const id in plan.ships) { p.ships[id] -= plan.ships[id]; }
  cleanUnits(p.ships);
  pay(p, plan.cargo);
  p.res.plasma -= plan.fuel;
  const f = {
    id: s.nextId++, owner: p.owner, from: p.id, origin: { sys: p.sys, pos: p.pos },
    target: { sys, pos }, ships: plan.ships, cargo: plan.cargo, mission, fuel: plan.fuel,
    departTurn: s.turn, arriveTurn: s.turn + plan.travel, travel: plan.travel, returning: false, returnTurn: null,
  };
  s.fleets.push(f);
  // aviso al defensor
  const t = planetAt(s, sys, pos);
  if (t && t.owner && t.owner !== p.owner && mission === 'atacar') {
    log(s, t.owner, `⚠️ ¡Flota hostil (${unitCount(f.ships)} naves) rumbo a ${t.name} [${sys}:${pos}]! Llegará en el turno ${f.arriveTurn}.`, 'danger');
  }
  return ok({ fleet: f });
}

function recallFleet(s, f) {
  if (f.returning) return fail('La flota ya está regresando.');
  const elapsed = s.turn - f.departTurn;
  if (elapsed <= 0) {
    const home = planetById(s, f.from);
    if (home && home.owner === f.owner) {
      addUnits(home.ships, f.ships); addRes(home.res, f.cargo); home.res.plasma += f.fuel;
      s.fleets.splice(s.fleets.indexOf(f), 1);
      return ok();
    }
  }
  f.returning = true;
  f.returnTurn = s.turn + Math.max(1, elapsed);
  return ok();
}

// ---------- combate ----------
function unitStats(id, emp) {
  const U = UNITS[id];
  return {
    atk: U.atk * (1 + 0.1 * techLvl(emp, 'armas')),
    sh: U.sh * (1 + 0.1 * techLvl(emp, 'escudos')),
    hull: U.hull * (1 + 0.1 * techLvl(emp, 'blindaje')),
  };
}
// potencia aproximada (para comparar ejércitos)
function unitsPower(units, emp) {
  let a = 0, h = 0;
  for (const id in units) {
    const n = units[id] || 0; if (!n) continue;
    const st = unitStats(id, emp);
    a += n * st.atk; h += n * (st.hull + st.sh);
  }
  return Math.sqrt(a * h);
}
function planetPower(s, p) {
  return unitsPower(Object.assign({}, p.ships, p.defs), s.empires[p.owner]);
}

function simulateCombat(attUnits, attEmp, defUnits, defEmp) {
  const side = (units, emp) => Object.keys(units).filter(k => units[k] > 0)
    .map(id => Object.assign({ id, count: units[id], pool: 0 }, unitStats(id, emp)));
  const A = side(attUnits, attEmp), D = side(defUnits, defEmp);
  const alive = g => g.reduce((a, x) => a + x.count, 0);
  const totalAtk = g => g.reduce((a, x) => a + x.count * x.atk, 0);
  const hit = (dmgTotal, g) => {
    const w = g.map(x => x.count * (0.85 + Math.random() * 0.3));
    const ws = w.reduce((a, b) => a + b, 0);
    if (!ws) return;
    g.forEach((x, i) => {
      if (!x.count) return;
      let dmg = dmgTotal * w[i] / ws;
      dmg -= Math.min(dmg, x.sh * x.count);
      x.pool += dmg;
      const k = Math.min(x.count, Math.floor(x.pool / x.hull));
      x.count -= k; x.pool -= k * x.hull;
      if (!x.count) x.pool = 0;
    });
  };
  let rounds = 0;
  for (let r = 0; r < MAX_COMBAT_ROUNDS; r++) {
    if (!alive(A) || !alive(D)) break;
    rounds++;
    const aa = totalAtk(A), da = totalAtk(D);
    hit(aa, D); hit(da, A);
  }
  const toMap = g => { const m = {}; g.forEach(x => { if (x.count > 0) m[x.id] = x.count; }); return m; };
  const aAlive = alive(A) > 0, dAlive = alive(D) > 0;
  const winner = aAlive && !dAlive ? 'atacante' : (!aAlive && dAlive ? 'defensor' : 'empate');
  return { att: toMap(A), def: toMap(D), rounds, winner };
}

function doAttack(s, f, t) {
  const attEmp = s.empires[f.owner], defOwner = t.owner, defEmp = s.empires[defOwner];
  const defUnits = Object.assign({}, t.ships, t.defs);
  const before = { att: Object.assign({}, f.ships), def: Object.assign({}, defUnits) };
  const r = simulateCombat(f.ships, attEmp, defUnits, defEmp);
  f.ships = r.att;
  const newShips = {}, newDefs = {};
  for (const id in r.def) (UNITS[id].kind === 'ship' ? newShips : newDefs)[id] = r.def[id];
  t.ships = newShips;
  const loot = zeroRes();
  let captured = false;
  const restored = {};
  if (r.winner === 'atacante' && (f.ships.asalto || 0) > 0 && unitCount(r.def) === 0) {
    captured = true;
  } else {
    for (const id of DEF_IDS) {
      const lost = (before.def[id] || 0) - (newDefs[id] || 0);
      if (lost > 0) {
        const rep = Math.min(lost, Math.round(lost * DEFENSE_REPAIR * (0.8 + Math.random() * 0.4)));
        if (rep > 0) { newDefs[id] = (newDefs[id] || 0) + rep; restored[id] = rep; }
      }
    }
  }
  t.defs = newDefs;
  if (r.winner === 'atacante' && !captured) {
    const free = Math.max(0, fleetCapacity(f.ships) - costSum(f.cargo));
    const want = {}; for (const x of RES) want[x] = Math.floor(Math.max(0, t.res[x]) / 2);
    const tot = costSum(want), k = tot > free ? free / tot : 1;
    for (const x of RES) { loot[x] = Math.floor(want[x] * k); t.res[x] -= loot[x]; f.cargo[x] += loot[x]; }
  }
  const lostOf = (b, a) => { let v = 0; for (const id in b) v += ((b[id] || 0) - (a[id] || 0)) * costSum(UNITS[id].cost); return v; };
  const data = {
    coords: `${t.sys}:${t.pos}`, planet: t.name,
    attacker: attEmp.name, defender: defEmp.name, attOwner: f.owner, defOwner,
    before, after: { att: Object.assign({}, f.ships), def: Object.assign({}, t.ships, t.defs) },
    rounds: r.rounds, winner: r.winner, loot, captured, restored,
    attLost: lostOf(before.att, f.ships), defLost: lostOf(before.def, r.def),
  };
  // inteligencia de la IA
  if (f.owner !== 'player') attEmp.intel[t.id] = { turn: s.turn, power: planetPower(s, t), res: Object.assign({}, t.res) };

  if (captured) {
    const prevEmp = defEmp;
    t.owner = f.owner; t.home = false; t.bq = null; t.sq = [];
    if (prevEmp.rq && prevEmp.rq.planetId === t.id) prevEmp.rq = null;
    f.ships.asalto -= 1; cleanUnits(f.ships);
    addUnits(t.ships, f.ships); addRes(t.res, f.cargo);
    s.fleets.splice(s.fleets.indexOf(f), 1);
    delete attEmp.intel[t.id];
  } else if (!unitCount(f.ships)) {
    s.fleets.splice(s.fleets.indexOf(f), 1);
  } else {
    startReturn(f);
  }

  const res = r.winner === 'atacante' ? 'victoria' : r.winner === 'defensor' ? 'derrota' : 'empate';
  const resDef = r.winner === 'atacante' ? 'derrota' : r.winner === 'defensor' ? 'victoria' : 'empate';
  addReport(s, f.owner, 'combat', data);
  addReport(s, defOwner, 'combat', data);
  log(s, f.owner, `⚔️ Ataque a ${t.name} [${data.coords}]: ${res}.` + (captured ? ' ¡Planeta conquistado!' : (costSum(loot) ? ` Botín: ${costSum(loot).toLocaleString('es-ES')} recursos.` : '')), r.winner === 'atacante' ? 'good' : 'combat');
  log(s, defOwner, `⚔️ ${t.name} [${data.coords}] fue atacado: ${resDef}.` + (captured ? ' ¡Has perdido el planeta!' : (costSum(loot) ? ` Te robaron ${costSum(loot).toLocaleString('es-ES')} recursos.` : '')), r.winner === 'defensor' ? 'good' : 'danger');
}

function doSpy(s, f, t) {
  const attEmp = s.empires[f.owner], defEmp = s.empires[t.owner];
  const diff = techLvl(attEmp, 'espionaje') - techLvl(defEmp, 'espionaje');
  const full = diff >= 0;
  const data = {
    coords: `${t.sys}:${t.pos}`, planet: t.name, owner: defEmp.name, ownerKey: t.owner,
    res: Object.assign({}, t.res), ships: Object.assign({}, t.ships), defs: Object.assign({}, t.defs),
    b: full ? Object.assign({}, t.b) : null, tech: diff >= 2 ? Object.assign({}, defEmp.tech) : null,
    power: Math.round(planetPower(s, t)),
  };
  addReport(s, f.owner, 'spy', data);
  if (f.owner !== 'player') attEmp.intel[t.id] = { turn: s.turn, power: planetPower(s, t), res: Object.assign({}, t.res) };
  const chance = Math.min(0.9, 0.05 + 0.12 * Math.max(0, -diff) + (unitCount(t.ships) > 0 ? 0.05 : 0));
  const destroyed = Math.random() < chance;
  log(s, f.owner, `👁️ Informe de espionaje de ${t.name} [${data.coords}] recibido.` + (destroyed ? ' La sonda fue derribada.' : ''), 'spy');
  log(s, t.owner, `👁️ Actividad de espionaje detectada sobre ${t.name} [${data.coords}]` + (destroyed ? '. Tus defensas derribaron la sonda.' : '.'), 'danger');
  if (destroyed) s.fleets.splice(s.fleets.indexOf(f), 1);
  else startReturn(f);
}

function startReturn(f) {
  f.returning = true;
  f.returnTurn = f.arriveTurn + f.travel;
}

function arrive(s, f) {
  const t = planetAt(s, f.target.sys, f.target.pos);
  const emp = s.empires[f.owner];
  const coords = `[${f.target.sys}:${f.target.pos}]`;
  switch (f.mission) {
    case 'colonizar':
      if (!t && planetsOf(s, f.owner).length < maxPlanets(emp)) {
        const p = makePlanet(s, f.owner, f.target.sys, f.target.pos, randomPlanetName(s), false);
        f.ships.colonizadora -= 1; cleanUnits(f.ships);
        addUnits(p.ships, f.ships); addRes(p.res, f.cargo);
        s.fleets.splice(s.fleets.indexOf(f), 1);
        log(s, f.owner, `🌱 ¡Nueva colonia fundada: ${p.name} ${coords}!`, 'good');
      } else {
        log(s, f.owner, `🌱 La colonización de ${coords} falló (posición ocupada o límite de colonias). La flota regresa.`, 'fleet');
        startReturn(f);
      }
      break;
    case 'transportar':
      if (t && t.owner === f.owner) {
        addRes(t.res, f.cargo); f.cargo = zeroRes();
        log(s, f.owner, `📦 Carga entregada en ${t.name} ${coords}.`, 'fleet');
      }
      startReturn(f);
      break;
    case 'desplegar':
      if (t && t.owner === f.owner) {
        addUnits(t.ships, f.ships); addRes(t.res, f.cargo);
        s.fleets.splice(s.fleets.indexOf(f), 1);
        log(s, f.owner, `🏳️ Flota desplegada en ${t.name} ${coords}.`, 'fleet');
      } else startReturn(f);
      break;
    case 'espiar':
      if (t && t.owner !== f.owner) doSpy(s, f, t); else startReturn(f);
      break;
    case 'atacar':
      if (t && t.owner !== f.owner) doAttack(s, f, t);
      else if (t && t.owner === f.owner) { addUnits(t.ships, f.ships); addRes(t.res, f.cargo); s.fleets.splice(s.fleets.indexOf(f), 1); }
      else startReturn(f);
      break;
    default: startReturn(f);
  }
}

function returnHome(s, f) {
  let home = planetById(s, f.from);
  if (!home || home.owner !== f.owner) {
    const mine = planetsOf(s, f.owner);
    home = mine.sort((a, b) => Math.abs(a.sys - f.origin.sys) - Math.abs(b.sys - f.origin.sys))[0];
  }
  s.fleets.splice(s.fleets.indexOf(f), 1);
  if (!home) { log(s, f.owner, 'Una flota se perdió en el vacío: no quedaba ningún planeta al que regresar.', 'danger'); return; }
  addUnits(home.ships, f.ships); addRes(home.res, f.cargo);
  const c = costSum(f.cargo);
  log(s, f.owner, `🛰️ Flota de regreso en ${home.name}` + (c ? ` con ${c.toLocaleString('es-ES')} recursos.` : '.'), 'fleet');
}

function processFleets(s) {
  const when = f => f.returning ? f.returnTurn : f.arriveTurn;
  const list = s.fleets.slice().sort((a, b) => when(a) - when(b) || a.id - b.id);
  for (const f of list) {
    if (!s.fleets.includes(f)) continue;
    if (!f.returning && f.arriveTurn <= s.turn) arrive(s, f);
    else if (f.returning && f.returnTurn <= s.turn) returnHome(s, f);
  }
}

// ---------- avance de turno ----------
function advancePlanet(s, p) {
  const prod = production(s, p), cap = storageCap(p);
  for (const r of RES) if (p.res[r] < cap) p.res[r] = Math.min(cap, p.res[r] + prod[r]);
  const emp = s.empires[p.owner];
  if (p.bq) {
    p.bq.turnsLeft--;
    if (p.bq.turnsLeft <= 0) {
      p.b[p.bq.id] = p.bq.lvl;
      emp.points += costSum(p.bq.cost) / 1000;
      log(s, p.owner, `🏗️ ${BUILDINGS[p.bq.id].name} nivel ${p.bq.lvl} completado en ${p.name}.`, 'build');
      p.bq = null;
    }
  }
  let pts = shipyardCap(p);
  const built = {};
  while (p.sq.length && pts > 0) {
    const q = p.sq[0], uc = costSum(UNITS[q.id].cost);
    q.progress += pts; pts = 0;
    const n = Math.min(q.n, Math.floor(q.progress / uc));
    if (n > 0) {
      const U = UNITS[q.id];
      (U.kind === 'ship' ? p.ships : p.defs)[q.id] = ((U.kind === 'ship' ? p.ships : p.defs)[q.id] || 0) + n;
      built[q.id] = (built[q.id] || 0) + n;
      emp.points += uc * n / 1000;
      q.n -= n; q.progress -= n * uc;
    }
    if (q.n <= 0) { pts = q.progress; p.sq.shift(); }
  }
  const bl = Object.keys(built).map(id => `${built[id]}× ${UNITS[id].name}`);
  if (bl.length) log(s, p.owner, `🚀 Astillero de ${p.name}: ${bl.join(', ')}.`, 'ship');
}

function advanceResearch(s, owner) {
  const emp = s.empires[owner];
  if (!emp.rq) return;
  const p = planetById(s, emp.rq.planetId);
  if (!p || p.owner !== owner) { emp.rq = null; return; }
  emp.rq.turnsLeft--;
  if (emp.rq.turnsLeft <= 0) {
    emp.tech[emp.rq.id] = emp.rq.lvl;
    emp.points += costSum(emp.rq.cost) / 1000;
    log(s, owner, `🔬 Investigación completada: ${TECHS[emp.rq.id].name} nivel ${emp.rq.lvl}.`, 'research');
    emp.rq = null;
  }
}

function checkOver(s) {
  if (s.over) return;
  if (!planetsOf(s, 'ai').length) { s.over = { winner: 'player', turn: s.turn }; log(s, 'player', `🏆 ¡La ${AI_EMPIRE_NAME} ha caído! Has ganado la guerra.`, 'good'); }
  else if (!planetsOf(s, 'player').length) { s.over = { winner: 'ai', turn: s.turn }; log(s, 'player', '💀 Has perdido tu último planeta. Fin de la partida.', 'danger'); }
}

// Ejecuta un turno completo. Devuelve el seq de log previo para mostrar el resumen.
function endTurn(s) {
  const seqBefore = s.logSeq || 0;
  if (s.over) return seqBefore;
  aiTurn(s, 'ai');
  s.turn++;
  for (const p of s.planets.slice()) advancePlanet(s, p);
  for (const k in s.empires) advanceResearch(s, k);
  processFleets(s);
  checkOver(s);
  return seqBefore;
}

function hostileIncoming(s, owner) {
  const mine = new Set(planetsOf(s, owner).map(p => p.sys + ':' + p.pos));
  return s.fleets.filter(f => f.owner !== owner && !f.returning && (f.mission === 'atacar' || f.mission === 'espiar') && mine.has(f.target.sys + ':' + f.target.pos));
}

