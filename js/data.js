'use strict';
// ===================== DATOS DEL JUEGO =====================
// Dominio Estelar — estrategia espacial por turnos (1 jugador vs IA)

const GAME_VERSION = 1;
const RES = ['hierro', 'silicio', 'plasma'];
const RES_NAMES = { hierro: 'Hierro', silicio: 'Silicio', plasma: 'Plasma' };
const RES_ICON = { hierro: '⛏️', silicio: '💎', plasma: '🧪', energia: '⚡' };

const PROD_MULT = 4;          // multiplicador global de producción por turno
const GALAXY_SYSTEMS = 15;    // sistemas en la galaxia
const SYSTEM_SLOTS = 8;       // posiciones por sistema
const MAX_COMBAT_ROUNDS = 6;
const DEFENSE_REPAIR = 0.6;   // % de defensas destruidas que se reparan tras un combate

const AI_CFG = {
  facil:   { label: 'Fácil',   prod: 0.8,  attackRatio: 2.2,  raidTurn: 40, minTurn: 70, spend: 0.35 },
  normal:  { label: 'Normal',  prod: 1.0,  attackRatio: 1.6,  raidTurn: 25, minTurn: 45, spend: 0.5 },
  dificil: { label: 'Difícil', prod: 1.35, attackRatio: 1.25, raidTurn: 15, minTurn: 28, spend: 0.65 },
};

const AI_EMPIRE_NAME = 'Hegemonía Vorthan';

// req: claves de edificios (nivel en el planeta) o tecnologías (nivel del imperio)
const BUILDINGS = {
  mina:        { name: 'Mina de hierro',        icon: '⛏️', cost: { hierro: 60, silicio: 15 },               f: 1.5, desc: 'Extrae hierro, el material básico de toda construcción.' },
  refineria:   { name: 'Refinería de silicio',  icon: '💎', cost: { hierro: 48, silicio: 24 },               f: 1.6, desc: 'Produce silicio para electrónica y escudos.' },
  extractor:   { name: 'Extractor de plasma',   icon: '🧪', cost: { hierro: 225, silicio: 75 },              f: 1.5, desc: 'Obtiene plasma, combustible de las flotas. Rinde más en planetas exteriores (posición alta).' },
  solar:       { name: 'Planta solar',          icon: '☀️', cost: { hierro: 75, silicio: 30 },               f: 1.5, desc: 'Genera la energía que necesitan las minas. Sin energía suficiente la producción cae.' },
  almacen:     { name: 'Almacenes',             icon: '📦', cost: { hierro: 1000, silicio: 500 },            f: 2,   desc: 'Aumenta la cantidad máxima de cada recurso que puede guardar el planeta.' },
  robotica:    { name: 'Fábrica de drones',     icon: '🤖', cost: { hierro: 400, silicio: 120, plasma: 200 }, f: 2,  desc: 'Drones constructores: reducen los turnos de construcción y aceleran el astillero.' },
  astillero:   { name: 'Astillero',             icon: '🛠️', cost: { hierro: 400, silicio: 200, plasma: 100 }, f: 2,  desc: 'Construye naves y defensas. Más nivel = más producción por turno y nuevos modelos.', req: { robotica: 2 } },
  laboratorio: { name: 'Laboratorio',           icon: '🔬', cost: { hierro: 200, silicio: 400, plasma: 200 }, f: 2,  desc: 'Permite investigar tecnologías. Más nivel = investigación más rápida.' },
};

const TECHS = {
  energia:      { name: 'Tecnología de energía', icon: '⚡', cost: { silicio: 400, plasma: 200 },               f: 2,    req: { laboratorio: 1 },                       desc: '+5% de energía solar por nivel. Base de muchas tecnologías.' },
  motor:        { name: 'Motores de fusión',     icon: '🔥', cost: { hierro: 400, plasma: 600 },                f: 2,    req: { laboratorio: 1, energia: 1 },           desc: '+10% velocidad de las flotas por nivel.' },
  armas:        { name: 'Sistemas de armas',     icon: '🎯', cost: { hierro: 800, silicio: 200 },               f: 2,    req: { laboratorio: 2 },                       desc: '+10% de ataque de naves y defensas por nivel.' },
  blindaje:     { name: 'Blindaje compuesto',    icon: '🧱', cost: { hierro: 1000 },                            f: 2,    req: { laboratorio: 2 },                       desc: '+10% de estructura de naves y defensas por nivel.' },
  escudos:      { name: 'Escudos deflectores',   icon: '🛡️', cost: { hierro: 200, silicio: 600 },               f: 2,    req: { laboratorio: 3, energia: 2 },           desc: '+10% de escudos por nivel.' },
  espionaje:    { name: 'Espionaje',             icon: '👁️', cost: { hierro: 200, silicio: 1000, plasma: 200 }, f: 2,    req: { laboratorio: 2 },                       desc: 'Desbloquea sondas. Superar al rival da informes completos y menos riesgo de perder sondas.' },
  astrofisica:  { name: 'Astrocartografía',      icon: '🗺️', cost: { hierro: 4000, silicio: 8000, plasma: 4000 }, f: 1.75, req: { laboratorio: 3, espionaje: 2 },      desc: '+1 colonia máxima por nivel. Desbloquea la nave colonia.' },
  hiperespacio: { name: 'Salto hiperespacial',   icon: '🌀', cost: { silicio: 4000, plasma: 2000 },             f: 2,    req: { laboratorio: 5, motor: 4, energia: 4 }, desc: '+20% velocidad por nivel. Necesaria para naves pesadas.' },
};

// kind: ship | def
const UNITS = {
  // ---- naves ----
  caza:         { kind: 'ship', name: 'Caza',           icon: '🛩️', cost: { hierro: 3000, silicio: 1000 },                 atk: 50,   sh: 10,   hull: 400,   cargo: 50,   speed: 2.5, fuel: 20,   req: { astillero: 1 },                              desc: 'Nave de combate ligera y barata.' },
  corbeta:      { kind: 'ship', name: 'Corbeta',        icon: '🚀', cost: { hierro: 6000, silicio: 4000 },                 atk: 150,  sh: 25,   hull: 1000,  cargo: 100,  speed: 3,   fuel: 75,   req: { astillero: 3, armas: 2, blindaje: 2 },       desc: 'Nave de combate media, buena relación coste/potencia.' },
  crucero:      { kind: 'ship', name: 'Crucero',        icon: '🛸', cost: { hierro: 20000, silicio: 7000, plasma: 2000 },  atk: 400,  sh: 50,   hull: 2700,  cargo: 800,  speed: 4,   fuel: 300,  req: { astillero: 5, motor: 4, armas: 3 },          desc: 'Rápido y potente. Ideal para ataques lejanos.' },
  acorazado:    { kind: 'ship', name: 'Acorazado',      icon: '🛳️', cost: { hierro: 45000, silicio: 15000 },               atk: 1000, sh: 200,  hull: 6000,  cargo: 1500, speed: 3.5, fuel: 500,  req: { astillero: 7, hiperespacio: 2 },             desc: 'La columna vertebral de una gran armada.' },
  carguero:     { kind: 'ship', name: 'Carguero',       icon: '🚚', cost: { hierro: 2000, silicio: 2000 },                 atk: 5,    sh: 10,   hull: 400,   cargo: 5000, speed: 2,   fuel: 10,   req: { astillero: 2, motor: 1 },                    desc: 'Transporta recursos y se lleva el botín de los ataques.' },
  sonda:        { kind: 'ship', name: 'Sonda espía',    icon: '🛰️', cost: { silicio: 1000 },                               atk: 0,    sh: 0,    hull: 100,   cargo: 5,    speed: 8,   fuel: 1,    req: { astillero: 1, espionaje: 1 },                desc: 'Muy rápida. Espía planetas enemigos.' },
  colonizadora: { kind: 'ship', name: 'Nave colonia',   icon: '🌱', cost: { hierro: 10000, silicio: 20000, plasma: 10000 }, atk: 0,  sh: 100,  hull: 3000,  cargo: 7500, speed: 1.5, fuel: 1000, req: { astillero: 4, astrofisica: 1 },              desc: 'Funda una colonia en una posición libre. Se consume al llegar.' },
  asalto:       { kind: 'ship', name: 'Nave de asalto', icon: '🪖', cost: { hierro: 15000, silicio: 10000, plasma: 5000 }, atk: 20,  sh: 50,   hull: 2500,  cargo: 500,  speed: 2,   fuel: 400,  req: { astillero: 5, blindaje: 3, motor: 3 },       desc: 'Lleva tropas de invasión. Si ganas el ataque y no queda ninguna nave ni defensa enemiga, conquistas el planeta.' },
  // ---- defensas ----
  torreta:      { kind: 'def',  name: 'Torreta láser',  icon: '🔫', cost: { hierro: 2000 },                                atk: 80,   sh: 20,   hull: 200,   req: { astillero: 1 },                              desc: 'Defensa básica y barata.' },
  laserpesado:  { kind: 'def',  name: 'Láser pesado',   icon: '💥', cost: { hierro: 6000, silicio: 2000 },                 atk: 250,  sh: 100,  hull: 800,   req: { astillero: 3, armas: 2 },                    desc: 'Defensa de daño elevado.' },
  ionico:       { kind: 'def',  name: 'Cañón de iones', icon: '🔵', cost: { hierro: 5000, silicio: 3000 },                 atk: 150,  sh: 500,  hull: 800,   req: { astillero: 4, escudos: 2 },                  desc: 'Escudos enormes: aguanta mucho castigo.' },
  canonplasma:  { kind: 'def',  name: 'Cañón de plasma',icon: '☄️', cost: { hierro: 50000, silicio: 50000, plasma: 30000 }, atk: 3000, sh: 300, hull: 10000, req: { astillero: 8, armas: 6 },                    desc: 'La defensa definitiva.' },
  cupula:       { kind: 'def',  name: 'Cúpula de escudo',icon: '🔰', cost: { hierro: 10000, silicio: 10000 },              atk: 1,    sh: 2000, hull: 2000,  max: 1, req: { astillero: 2, escudos: 2 },           desc: 'Absorbe gran cantidad de daño. Máximo 1 por planeta.' },
};

const SHIP_IDS = Object.keys(UNITS).filter(k => UNITS[k].kind === 'ship');
const DEF_IDS = Object.keys(UNITS).filter(k => UNITS[k].kind === 'def');
const COMBAT_SHIPS = ['caza', 'corbeta', 'crucero', 'acorazado'];

const MISSIONS = {
  atacar:      { name: 'Atacar',      icon: '⚔️' },
  espiar:      { name: 'Espiar',      icon: '👁️' },
  transportar: { name: 'Transportar', icon: '📦' },
  desplegar:   { name: 'Desplegar',   icon: '🏳️' },
  colonizar:   { name: 'Colonizar',   icon: '🌱' },
};

const PLANET_NAMES = [
  'Aldara', 'Brisca', 'Caelum', 'Deneva', 'Eskar', 'Faros', 'Gaelis', 'Helion', 'Ithra', 'Jorvan',
  'Kesra', 'Lumen', 'Mirra', 'Nadir', 'Orbis', 'Pyra', 'Quorra', 'Rhoda', 'Sylas', 'Tarsis',
  'Umbra', 'Vela', 'Wyrm', 'Xandra', 'Yssa', 'Zephra', 'Anvil', 'Boreal', 'Cirro', 'Dusk',
];
