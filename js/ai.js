'use strict';
// ===================== INTELIGENCIA ARTIFICIAL =====================
// La IA usa exactamente las mismas acciones que el jugador
// (startBuilding, startResearch, queueUnits, sendFleet...).

function aiTurn(s, owner) {
  if (s.over) return;
  const mine = planetsOf(s, owner);
  if (!mine.length) return;
  const cfg = AI_CFG[s.difficulty] || AI_CFG.normal;
  aiEvade(s, owner, mine);
  for (const p of mine) aiBuild(s, p);
  aiResearch(s, owner, mine);
  for (const p of mine) aiShipyard(s, owner, p, cfg);
  aiColonize(s, owner, mine);
  aiMilitary(s, owner, mine, cfg);
}

function aiCountAll(s, owner, id) {
  let n = 0;
  for (const p of planetsOf(s, owner)) n += (p.ships[id] || 0) + queuedCount(p, id);
  for (const f of s.fleets) if (f.owner === owner) n += f.ships[id] || 0;
  return n;
}

// ---------- economía ----------
function aiBuildWish(s, p) {
  const b = p.b, m = b.mina || 0, cands = [];
  const want = (id, cond) => { if (cond && reqMet(s, p, BUILDINGS[id].req)) cands.push(id); };
  want('mina', true);
  want('refineria', (b.refineria || 0) < Math.max(1, m - 2));
  want('extractor', m >= 4 && (b.extractor || 0) < m - 3);
  want('robotica', (b.robotica || 0) < Math.min(10, Math.floor(m / 3)));
  want('astillero', (b.astillero || 0) < Math.min(12, Math.floor(m / (p.home ? 2 : 4))));
  want('laboratorio', p.home && (b.laboratorio || 0) < Math.min(12, Math.floor(m / 2)));
  const cap = storageCap(p);
  want('almacen', RES.some(r => p.res[r] > cap * 0.7));
  let best = null, bc = Infinity;
  for (const id of cands) {
    let w = costSum(buildingCost(id, bLvl(p, id) + 1));
    if (id === 'almacen') w *= 0.4;
    if (id === 'astillero' || id === 'laboratorio') w *= 0.8;
    if (w < bc) { bc = w; best = id; }
  }
  if (best === 'mina' || best === 'refineria' || best === 'extractor') {
    const e = energyInfo(s, p);
    const delta = energyUseOf(best, bLvl(p, best) + 1) - energyUseOf(best, bLvl(p, best));
    if (e.prod - e.use - delta < 0) best = 'solar';
  }
  return best;
}

function aiBuild(s, p) {
  if (p.bq) return;
  const id = aiBuildWish(s, p);
  if (id) startBuilding(s, p, id);
}

function aiResearch(s, owner, mine) {
  const emp = s.empires[owner];
  if (emp.rq) return;
  let lab = null;
  for (const p of mine) if (bLvl(p, 'laboratorio') > 0 && (!lab || bLvl(p, 'laboratorio') > bLvl(lab, 'laboratorio'))) lab = p;
  if (!lab) return;
  const L = bLvl(lab, 'laboratorio');
  const targets = {
    energia: L, motor: L, armas: L + 1, blindaje: L + 1, escudos: L,
    espionaje: Math.min(L, 5), astrofisica: Math.min(L - 1, 5), hiperespacio: L - 4,
  };
  let best = null, bc = Infinity;
  for (const id in targets) {
    if (techLvl(emp, id) >= targets[id] || !reqMet(s, lab, TECHS[id].req)) continue;
    let c = costSum(techCost(id, techLvl(emp, id) + 1));
    if (id === 'astrofisica' || id === 'espionaje') c *= 0.7;
    if (c < bc) { bc = c; best = id; }
  }
  if (best) startResearch(s, lab, best);
}

function aiQueue(s, p, id, budget, share, cap) {
  const U = UNITS[id];
  if (!reqMet(s, p, U.req)) return 0;
  const sub = { res: {} };
  for (const r of RES) sub.res[r] = Math.floor(budget[r] * share);
  let n = Math.min(maxAffordable(sub, U.cost), cap === undefined ? Infinity : cap);
  if (n < 1) return 0;
  const r = queueUnits(s, p, id, n);
  if (r.ok) for (const k of RES) budget[k] -= (U.cost[k] || 0) * r.n;
  return r.ok ? r.n : 0;
}

function aiShipyard(s, owner, p, cfg) {
  if (bLvl(p, 'astillero') < 1 || p.sq.length >= 3) return;
  const emp = s.empires[owner];
  // nave colonia
  const colonizing = s.fleets.filter(f => f.owner === owner && f.mission === 'colonizar' && !f.returning).length;
  if (p.home && planetsOf(s, owner).length + colonizing + aiCountAll(s, owner, 'colonizadora') < maxPlanets(emp)
      && reqMet(s, p, UNITS.colonizadora.req) && canAfford(p, UNITS.colonizadora.cost)) {
    queueUnits(s, p, 'colonizadora', 1);
  }
  // sondas
  if (aiCountAll(s, owner, 'sonda') < 3 && reqMet(s, p, UNITS.sonda.req) && p.res.silicio > 3000) queueUnits(s, p, 'sonda', 1);
  if (s.turn < 6) return;

  const wish = p.bq ? null : aiBuildWish(s, p);
  const reserve = wish ? buildingCost(wish, bLvl(p, wish) + 1) : zeroRes();
  const budget = {};
  for (const r of RES) budget[r] = Math.max(0, Math.floor((p.res[r] - (reserve[r] || 0)) * cfg.spend));
  if (costSum(budget) < 2000) return;

  const shipPow = unitsPower(p.ships, emp), defPow = unitsPower(p.defs, emp);
  const defShare = defPow < shipPow * 0.6 ? 0.35 : 0.15;

  // defensas
  if (!(p.defs.cupula > 0)) aiQueue(s, p, 'cupula', budget, 1, 1);
  const defs = ['canonplasma', 'laserpesado', 'ionico', 'torreta'].filter(id => reqMet(s, p, UNITS[id].req));
  if (defs.length) {
    const pick = defs.length > 1 && Math.random() < 0.4 ? defs[1] : defs[0];
    aiQueue(s, p, pick, budget, defShare);
  }
  // asalto
  if (s.turn >= cfg.minTurn && aiCountAll(s, owner, 'asalto') < 2) aiQueue(s, p, 'asalto', budget, 1, 1);
  // cargueros: ~1 por cada 3 naves de combate
  const combat = COMBAT_SHIPS.reduce((a, id) => a + aiCountAll(s, owner, id), 0);
  if (aiCountAll(s, owner, 'carguero') < Math.max(2, combat / 3)) aiQueue(s, p, 'carguero', budget, 0.2);
  // naves de combate
  const avail = ['acorazado', 'crucero', 'corbeta', 'caza'].filter(id => reqMet(s, p, UNITS[id].req));
  if (avail.length) {
    aiQueue(s, p, avail[0], budget, 0.75);
    if (avail[1]) aiQueue(s, p, avail[1], budget, 1);
  }
}

// ---------- expansión ----------
function aiFindEmptySlot(s, owner, sys, exclude) {
  for (let d = 0; d < GALAXY_SYSTEMS; d++) {
    for (const sy of [sys - d, sys + d]) {
      if (sy < 1 || sy > GALAXY_SYSTEMS) continue;
      const order = [4, 5, 6, 3, 7, 2, 8, 1];
      for (const pos of order) {
        if (!planetAt(s, sy, pos) && !exclude.has(sy + ':' + pos)) return { sys: sy, pos };
      }
    }
  }
  return null;
}

function aiColonize(s, owner, mine) {
  const targeted = new Set(s.fleets.filter(f => f.mission === 'colonizar').map(f => f.target.sys + ':' + f.target.pos));
  for (const p of mine) {
    if (!(p.ships.colonizadora > 0)) continue;
    const slot = aiFindEmptySlot(s, owner, p.sys, targeted);
    if (!slot) return;
    const cargo = { hierro: Math.min(3000, Math.floor(p.res.hierro * 0.2)), silicio: Math.min(3000, Math.floor(p.res.silicio * 0.2)), plasma: 0 };
    const r = sendFleet(s, p, { colonizadora: 1 }, slot.sys, slot.pos, 'colonizar', cargo);
    if (!r.ok) sendFleet(s, p, { colonizadora: 1 }, slot.sys, slot.pos, 'colonizar', null);
    targeted.add(slot.sys + ':' + slot.pos);
  }
}

// ---------- militar ----------
function aiArmy(p, withAssault) {
  const a = {};
  for (const id of COMBAT_SHIPS.concat(['carguero'])) if (p.ships[id] > 0) a[id] = p.ships[id];
  if (withAssault && p.ships.asalto > 0) a.asalto = p.ships.asalto;
  return a;
}

function aiEvade(s, owner, mine) {
  const enemyEmp = s.empires[enemyOf(owner)], emp = s.empires[owner];
  for (const p of mine) {
    const hostile = s.fleets.filter(f => f.owner !== owner && !f.returning && f.mission === 'atacar'
      && f.target.sys === p.sys && f.target.pos === p.pos && f.arriveTurn === s.turn + 1);
    if (!hostile.length || !unitCount(p.ships)) continue;
    const hp = hostile.reduce((a, f) => a + unitsPower(f.ships, enemyEmp), 0);
    if (hp <= planetPower(s, p) * 1.1) continue;
    const ships = Object.assign({}, p.ships);
    const fuelEst = fleetFuel(ships, p.sys, p.sys + 1) * 2;
    const cap = fleetCapacity(ships);
    const avail = { hierro: p.res.hierro, silicio: p.res.silicio, plasma: Math.max(0, p.res.plasma - fuelEst) };
    const tot = costSum(avail), k = tot > cap ? cap / tot : 1;
    const cargo = {}; for (const r of RES) cargo[r] = Math.floor(avail[r] * k);
    const other = mine.filter(q => q !== p).sort((a, b) => Math.abs(a.sys - p.sys) - Math.abs(b.sys - p.sys))[0];
    let r = other ? sendFleet(s, p, ships, other.sys, other.pos, 'desplegar', cargo) : fail('');
    if (!r.ok) {
      const slot = aiFindEmptySlot(s, owner, p.sys, new Set());
      if (slot) {
        r = sendFleet(s, p, ships, slot.sys, slot.pos, 'transportar', cargo);
        if (!r.ok) r = sendFleet(s, p, ships, slot.sys, slot.pos, 'transportar', null);
      }
    }
  }
}

function aiMilitary(s, owner, mine, cfg) {
  const emp = s.empires[owner], enemy = enemyOf(owner);
  const targets = planetsOf(s, enemy);
  if (!targets.length) return;
  const home = mine.find(p => p.home) || mine[0];
  const dist = (a, b) => Math.abs(a.sys - b.sys);

  // espionaje
  const probing = s.fleets.some(f => f.owner === owner && f.mission === 'espiar' && !f.returning);
  if (!probing) {
    const stale = targets.filter(t => !emp.intel[t.id] || s.turn - emp.intel[t.id].turn > 6).sort((a, b) => dist(a, home) - dist(b, home))[0];
    if (stale) {
      const src = mine.filter(p => p.ships.sonda > 0).sort((a, b) => dist(a, stale) - dist(b, stale))[0];
      if (src) sendFleet(s, src, { sonda: 1 }, stale.sys, stale.pos, 'espiar', null);
    }
  }

  // ataque
  if (s.turn < cfg.raidTurn) return;
  if (s.fleets.some(f => f.owner === owner && f.mission === 'atacar' && !f.returning)) return;
  const src = mine.slice().sort((a, b) => unitsPower(aiArmy(b, true), emp) - unitsPower(aiArmy(a, true), emp))[0];
  const armyFull = aiArmy(src, true);
  const myPow = unitsPower(armyFull, emp);
  if (myPow <= 0) return;
  let best = null, bestScore = 0;
  for (const t of targets) {
    const it = emp.intel[t.id];
    if (!it || s.turn - it.turn > 8) continue;
    const def = it.power;
    const raid = def < 1 && s.turn >= cfg.raidTurn;
    const war = myPow >= def * cfg.attackRatio && s.turn >= cfg.minTurn;
    if (!raid && !war) continue;
    const canCapture = armyFull.asalto > 0 && myPow >= Math.max(1, def) * cfg.attackRatio * 1.3 && s.turn >= cfg.minTurn;
    const loot = (it.res.hierro + it.res.silicio + it.res.plasma) / 2;
    if (!canCapture && loot < 3000) continue;
    const travel = travelTurns(src.sys, t.sys, fleetSpeed(s, owner, armyFull));
    const score = (loot + (canCapture ? 1e6 : 0)) / travel;
    if (score > bestScore) { bestScore = score; best = { t, canCapture }; }
  }
  if (!best) return;
  const army = aiArmy(src, best.canCapture);
  if (!unitCount(army)) return;
  sendFleet(s, src, army, best.t.sys, best.t.pos, 'atacar', null);
}
