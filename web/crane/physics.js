// Pure, fixed-step simulation. Angles are measured clockwise from down in screen coordinates.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CranePhysics = api;
})(globalThis, function () {
  'use strict';
  const DT = 1 / 120, W = 960, H = 490, PIVOT = 65, DECK = 384, HW = 48, HH = 28;
  const END = DECK - HH, ROUNDS = 6, DWELL = 1.55, G = 880;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const valid = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
  function rules(round, lab = null) {
    return {
      gravity: lab ? lab.gravity : G,
      rope: lab ? lab.rope : [140, 162, 146, 170, 130, 154][round],
      speed: lab ? lab.speed : [.36, .48, .55, .62, .69, .82][round],
      range: lab ? 140 : [64, 96, 128, 154, 185, 224][round],
      half: lab ? 109 : [121, 114, 108, 103, 99, 95][round]
    };
  }
  function setup(round) {
    const side = round % 2 ? -1 : 1;
    return {x: 480 - side * [117,126,168,142,155,130][round], v: 0,
      a: .27 * side, w: 0, phase: [.88,3.64,2.1,4.5,.7,5.7][round]};
  }
  function start(lab = false) {
    return {stage:'aim', lab: lab ? {gravity:G, rope:140, speed:.55} : null, cart:setup(0),
      t:0, rounds:[], last:null};
  }
  function settings(s) {return rules(Math.min(ROUNDS-1, s.rounds.length), s.lab)}
  function boat(cart, r, time = 0) {return 480 + r.range * Math.sin(cart.phase + r.speed * time)}
  function swing(c, r, direction) {
    // Throttle accelerates the trolley. A moving suspension point excites the pendulum.
    const previous = c.v;
    c.v += clamp(direction * 188 - c.v, -6, 6);
    c.x += c.v * DT;
    if (c.x < 133 || c.x > 827) {c.x = clamp(c.x, 133, 827); c.v = 0}
    const da = -(r.gravity * Math.sin(c.a) + (c.v - previous) * Math.cos(c.a) / DT) / r.rope;
    c.w += (da - .62 * c.w) * DT;
    c.a += c.w * DT;
    if (Math.abs(c.a) > .64) {c.a = Math.sign(c.a) * .64; c.w *= -.24}
    c.phase = (c.phase + DT * r.speed) % (2 * Math.PI);
  }
  function position(c, r, t = 0) {
    const dx = r.rope * Math.sin(c.a), dy = r.rope * Math.cos(c.a);
    const vx = c.v + dy * c.w, vy = -dx * c.w;
    return {x:c.x + dx + vx*t, y:PIVOT + dy + vy*t + .5*r.gravity*t*t, vx, vy};
  }
  function predict(c, r) {
    const p = position(c,r);
    const flight = (Math.sqrt(p.vy*p.vy + 2*r.gravity*(END-p.y)) - p.vy) / r.gravity;
    const x = p.x + p.vx*flight, target = boat(c,r,flight);
    const error = x - target, size = Math.abs(error);
    // A landing exactly on the edge can differ by ~1e-13 px after subtraction.
    return {flight,x,target,error,hit:size <= r.half-HW+1e-9,perfect:size <= 12+1e-9};
  }
  function score(rounds) {
    let total = 0, chain = 0, hits = 0, perfect = 0, bonus = 0;
    rounds.forEach((c,i) => {
      const p = predict(c, rules(i));
      bonus = p.hit ? (p.perfect ? 150 : 100) + chain * 10 : 0;
      total += bonus;
      chain = p.hit ? chain+1 : 0;
      hits += +p.hit;
      perfect += +p.perfect;
    });
    return {total, chain, hits, perfect, bonus};
  }
  function drop(s) {
    if (s.stage !== 'aim') return false;
    s.stage = 'air'; s.t = 0;
    return true;
  }
  function advance(s, direction = 0) {
    if (s.stage === 'done') return;
    const r = settings(s);
    if (s.stage === 'aim') {swing(s.cart,r,clamp(direction,-1,1)); return}
    s.t += DT;
    if (s.stage === 'air' && s.t >= predict(s.cart,r).flight) {
      s.stage = 'result';
      return 'land';
    }
    if (s.stage === 'result' && s.t >= predict(s.cart,r).flight + DWELL) {
      if (s.lab) s.last = {cart:{...s.cart},lab:{...s.lab}};
      else s.rounds.push({...s.cart});
      if (s.rounds.length === ROUNDS) {s.stage='done'; return 'done'}
      s.t = 0; s.stage = 'aim'; s.cart = setup(s.rounds.length);
      return 'next';
    }
  }
  function replay(s) {
    if (!s.lab || !s.last || s.stage !== 'aim') return false;
    s.cart = {...s.last.cart};
    return drop(s);
  }
  function points(s) {
    return score(!s.lab && s.stage === 'result' ? s.rounds.concat(s.cart) : s.rounds);
  }
  // Only the challenge persists. Never trust cached scores, timers or physics constants.
  function pack(s) {
    if (s.lab || s.stage === 'done') throw Error('当前没有可保存的挑战');
    return JSON.stringify({version:1,stage:s.stage,rounds:s.rounds,t:s.t,cart:s.cart});
  }
  function restore(raw) {
    if (!raw || typeof raw !== 'string' || raw.length > 3200) return null;
    const clean = c => {
      const {x,v,a,w,phase} = c;
      if (!valid(x,133,827) || !valid(v,-188,188) || !valid(a,-.64,.64) ||
          !valid(w,-8,8) || !valid(phase,0,2*Math.PI)) throw Error('进度不完整');
      return {x,v,a,w,phase};
    };
    try {
      const {version,stage,rounds,t,cart} = JSON.parse(raw);
      if (version!==1 || !['aim','air','result'].includes(stage) || !Array.isArray(rounds) ||
        rounds.length >= ROUNDS || !valid(t,0,4)) return null;
      const state = {...start(),stage,t,cart:clean(cart),rounds:rounds.map(clean)};
      const {flight} = predict(state.cart,settings(state));
      if ((stage==='aim' && t!==0) || (stage==='air' && t>=flight) ||
          (stage==='result' && (t<flight || t>=flight+DWELL))) return null;
      return state;
    } catch {return null}
  }
  return {DT,W,H,DECK,PIVOT,HW,HH,ROUNDS,DWELL,G,clamp,start,settings,boat,position,predict,
    score,drop,advance,points,replay,pack,restore};
});
