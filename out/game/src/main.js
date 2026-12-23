const cvs = document.getElementById('g');
const ctx = cvs.getContext('2d', { alpha: false });
const hud = document.getElementById('hud');
const msg = document.getElementById('msg');
const startBtn = document.getElementById('start');
const cover = document.getElementById('cover');

let W = innerWidth, H = innerHeight;
function sz(){ cvs.width = W = innerWidth; cvs.height = H = innerHeight; }
sz(); onresize = sz;

const LAPS = 3;
const ROAD = Math.min(W, H) * 0.30;        // road half-width base
const CENTER = { x: W / 2, y: H / 2 };

// ---------- track: closed loop ----------
const TRK_N = 44;
const trk = [];        // centerline points
for (let i = 0; i < TRK_N; i++) {
  const a = (i / TRK_N) * Math.PI * 2;
  const r = Math.min(W, H) * (0.27 + 0.06 * Math.sin(i * 1.1) * Math.cos(i * 0.9));
  trk.push({ x: CENTER.x + Math.cos(a) * r, y: CENTER.y + Math.sin(a) * r });
}
function trkAt(i){ return trk[(i + TRK_N) % TRK_N]; }
function trkPrev(i){ return trkAt(i - 1); }
function trkDir(i){
  const a = trkAt(i), b = trkPrev(i);
  const dx = a.x - b.x, dy = a.y - b.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: dx / d, y: dy / d };
}
function trkNormal(i){ const d = trkDir(i); return { x: -d.y, y: d.x }; }

// road half width at a point
function roadHalf(i){ return ROAD * (0.85 + 0.05 * Math.sin(i * 1.3)); }

// nearest centerline index to a point (local search around current index)
function nearestIndex(pt, from){
  let bi = from, bd = Infinity;
  for (let o = -3; o <= 3; o++){
    const p = trkAt(from + o);
    const d = Math.hypot(pt.x - p.x, pt.y - p.y);
    if (d < bd){ bd = d; bi = from + o; }
  }
  return bi;
}

// ---------- input ----------
const keys = {};
onkeydown = e => { keys[e.code] = true; if (e.code === 'Space' && STATE === 'TITLE') startBtn.click(); };
onkeyup = e => { keys[e.code] = false; };
startBtn.onclick = () => { STATE = 'PLAY'; cover.style.display = 'none'; msg.textContent = ''; };

// ---------- entities ----------
class Kart {
  constructor(id, color, ai){
    this.id = id; this.color = color; this.ai = !!ai;
    this.reset();
  }
  reset(){
    this.x = trk[0].x; this.y = trk[0].y;
    this.ang = Math.atan2(trk[1].y - trk[0].y, trk[1].x - trk[0].x);
    this.spd = 0; this.lap = 1; this.cp = 0; this.coins = 0;
    this.off = 0; this.drift = 0; this.finished = false; this.place = 0;
  }
  // target centerline point ahead
  ahead(n){
    let i = this.cp;
    let p = trkAt(i);
    let dist = 0;
    while (dist < n * 45 && i < this.cp + TRK_N * 3){
      i++; const c = trkAt(i); dist += Math.hypot(c.x - p.x, c.y - p.y); p = c;
    }
    return trkAt(i);
  }
  update(){
    if (this.finished) return;
    const target = this.ai ? this.ahead(2) : null;
    let turn = 0, acc = 0, brake = false;
    if (this.ai){
      const dx = target.x - this.x, dy = target.y - this.y;
      let da = Math.atan2(dy, dx) - this.ang;
      while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      turn = Math.max(-1, Math.min(1, da / 1.4));
      acc = Math.abs(da) < 1.0 ? 0.14 : 0.06;
      if (Math.abs(da) > 1.8) brake = true;
    } else {
      if (keys['ArrowLeft'] || keys['KeyA']) turn = -1;
      if (keys['ArrowRight'] || keys['KeyD']) turn = 1;
      if (keys['ArrowUp'] || keys['KeyW']) acc = 0.16;
      if (keys['ArrowDown'] || keys['KeyS']) brake = true;
    }
    // steering
    this.ang += turn * (0.055 + 0.035 * (this.spd / 6));
    // acceleration / friction
    const maxSpd = this.ai ? 5.2 : 6.4;
    if (brake){ this.spd *= 0.92; }
    else { this.spd += acc; }
    this.spd *= 0.985;
    if (this.spd > maxSpd) this.spd = maxSpd;
    if (this.spd < -2) this.spd = -2;
    // position
    this.x += Math.cos(this.ang) * this.spd;
    this.y += Math.sin(this.ang) * this.spd;
    // road-keep: nearest centerline + lateral offset
    const ni = nearestIndex({ x: this.x, y: this.y }, this.cp);
    const c = trkAt(ni);
    const n = trkNormal(ni);
    const lat = (this.x - c.x) * n.x + (this.y - c.y) * n.y;
    const rh = roadHalf(ni);
    this.off = lat;
    const onRoad = Math.abs(lat) < rh * 0.95;
    if (!onRoad){ this.spd *= 0.94; this.drift += 0.02; }
    else { this.drift *= 0.9; }
    // checkpoint / lap
    // progress along centerline
    const seg = Math.hypot(c.x - trkPrev(ni).x, c.y - trkPrev(ni).y) || 1;
    const dot = ((this.x - c.x) * trkDir(ni).x + (this.y - c.y) * trkDir(ni).y);
    let prog = this.cp * 1000 + (dot / seg) * 1000 + lat * 0;
    // lap crossing: detect passing the start line (index 0) going forward
    if (ni === 0 && dot > 0 && this.cp === 0 && this.spd > 0){
      // entering first segment
    }
    this.cp = ni;
    // lap: count when passing index 0 from behind
  }
}

// simpler lap logic handled globally via finish-line crossing per kart below

function initKarts(){
  karts = [];
  karts.push(new Kart(1, '#ffd166', false)); // player
  for (let i = 2; i <= 5; i++){
    const hue = (i * 77) % 360;
    karts.push(new Kart(i, `hsl(${hue},75%,55%)`, true));
  }
  // stagger AI karts behind on track
  for (let i = 1; i < karts.length; i++){
    const k = karts[i];
    const p = trkAt((TRK_N - i * 4) % TRK_N);
    k.x = p.x + trkNormal((TRK_N - i * 4) % TRK_N).x * (ROAD * 0.35);
    k.y = p.y + trkNormal((TRK_N - i * 4) % TRK_N).y * (ROAD * 0.35);
    k.ang = Math.atan2(trkAt((TRK_N - i * 4 + 1) % TRK_N).y - p.y, trkAt((TRK_N - i * 4 + 1) % TRK_N).x - p.x);
    k.spd = 3.5;
    k.cp = (TRK_N - i * 4) % TRK_N;
    k.lap = 1;
  }
}
let karts = [];
initKarts();

// ---------- coins ----------
const COIN_N = 26;
const coins = [];
function spawnCoins(){
  coins.length = 0;
  for (let i = 0; i < COIN_N; i++){
    const ti = (i * 7) % TRK_N;
    const c = trkAt(ti);
    const n = trkNormal(ti);
    const off = (Math.random() - 0.5) * roadHalf(ti) * 0.9;
    coins.push({ x: c.x + n.x * off, y: c.y + n.y * off, r: 7, t: 0, alive: true });
  }
}
spawnCoins();

// ---------- finish line ----------
const finish = trk[0];
let finishDir = trkDir(0);

// crossed finish line (segment-based): track last side of finish line
let crossed = karts.map(() => false);

function sideOfFinish(k){
  // cross product of finishDir with (k - finish)
  return (k.x - finish.x) * finishDir.y - (k.y - finish.y) * finishDir.x;
}

// ---------- state ----------
let STATE = 'TITLE'; // TITLE | PLAY | FINISH
let frame = 0;
let winner = null;

function dist(a, b){ return Math.hypot(a.x - b.x, a.y - b.y); }

// ---------- draw ----------
function drawRoad(){
  // draw track as filled polygon of outer/inner edges
  const ptsOuter = [], ptsInner = [];
  for (let i = 0; i < TRK_N; i++){
    const c = trkAt(i); const n = trkNormal(i); const rh = roadHalf(i);
    ptsOuter.push({ x: c.x + n.x * rh * 1.05, y: c.y + n.y * rh * 1.05 });
    ptsInner.push({ x: c.x + n.x * rh * 0.45, y: c.y + n.y * rh * 0.45 });
  }
  ctx.fillStyle = '#1f3a2f'; // grass
  ctx.fillRect(0, 0, W, H);
  // road
  ctx.fillStyle = '#3d3d3d';
  ctx.beginPath();
  for (const p of ptsOuter) ctx.lineTo(p.x, p.y);
  for (let i = TRK_N - 1; i >= 0; i--) ctx.lineTo(ptsInner[i].x, ptsInner[i].y);
  ctx.closePath(); ctx.fill();
  // borders
  ctx.strokeStyle = '#8a8a8a'; ctx.lineWidth = 4;
  ctx.beginPath();
  for (const p of ptsOuter) ctx.lineTo(p.x, p.y);
  ctx.closePath(); ctx.stroke();
  ctx.beginPath();
  for (const p of ptsInner) ctx.lineTo(p.x, p.y);
  ctx.closePath(); ctx.stroke();
  // centerline dashed
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2; ctx.setLineDash([14, 10]);
  ctx.beginPath();
  for (let i = 0; i < TRK_N; i++){ const p = trkAt(i); ctx.lineTo(p.x, p.y); }
  ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
  // finish line
  const n = trkNormal(0);
  ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 5; ctx.setLineDash([22, 10]);
  ctx.beginPath();
  ctx.moveTo(finish.x + n.x * rh() , finish.y + n.y * rh());
  ctx.lineTo(finish.x - n.x * rh(), finish.y - n.y * rh());
  ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#ff4d4d'; ctx.font = '14px monospace';
  ctx.fillText('FINISH', finish.x - 22, finish.y - rh() - 8);
  function rh(){ return roadHalf(0); }
}

function drawKart(k){
  ctx.save();
  ctx.translate(k.x, k.y);
  ctx.rotate(k.ang);
  const s = 0.9 + k.spd * 0.03;
  ctx.scale(s, s);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(-13, 7, 26, 14);
  // body
  ctx.fillStyle = k.color;
  ctx.fillRect(-12, -8, 24, 16);
  ctx.fillStyle = k.id === 1 ? '#fff' : 'rgba(255,255,255,0.5)';
  ctx.fillRect(-9, -7, 10, 6); // cabin
  // wheels
  ctx.fillStyle = '#222';
  ctx.fillRect(-10, 5, 5, 9);
  ctx.fillRect(5, 5, 5, 9);
  ctx.fillRect(-10, -12, 5, 9);
  ctx.fillRect(5, -12, 5, 9);
  // number
  ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(k.id, 0, 0);
  ctx.restore();
}

function drawCoin(c){
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(frame * 0.08 + c.t);
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.arc(0, 0, c.r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, c.r - 2, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

function drawHud(k){
  const speed = Math.round(k.spd * 14);
  let posLine = `LAP ${k.lap}/${LAPS}  SPEED ${speed}  COINS ${k.coins}`;
  // position among karts by progress
  const rank = 1 + karts.filter(o => o !== k && o.lap > k.lap).length
                 + karts.filter(o => o !== k && o.lap === k.lap && progressOf(o) > progressOf(k)).length;
  posLine += `  POS ${rank}/${karts.length}`;
  hud.textContent = posLine;
}
function progressOf(k){
  return k.lap * 100000 + k.cp * 1000;
}

function raceText(){
  const p = karts[0];
  const rank = 1 + karts.filter(o => o !== p && (o.lap > p.lap || (o.lap === p.lap && progressOf(o) > progressOf(p)))).length;
  return `Lap ${p.lap}/${LAPS}  Pos ${rank}/${karts.length}  Coins ${p.coins}`;
}

// ---------- main loop ----------
function tick(){
  frame++;
  drawRoad();
  if (STATE === 'PLAY'){
    for (const k of karts) k.update();
    // finish-line lap counting
    for (const k of karts){
      if (k.finished) continue;
      const s = sideOfFinish(k);
      if (crossed[k.id - 1] === undefined) crossed[k.id - 1] = s > 0;
      const prev = crossed[k.id - 1];
      const now = s > 0;
      if (prev !== now){
        crossed[k.id - 1] = now;
        if (prev < now && Math.abs(s) < 40){
          // crossed finish line
          k.lap++;
          if (k.lap > LAPS){
            k.lap = LAPS; k.finished = true;
            if (!winner) winner = k;
          }
        }
      }
    }
    // coins
    const p = karts[0];
    for (const c of coins){
      if (!c.alive) continue;
      if (dist(p, c) < c.r + 16){ c.alive = false; p.coins++; }
      c.t += 0.05;
    }
    // AI coins
    for (let i = 1; i < karts.length; i++){
      const k = karts[i];
      for (const c of coins){
        if (!c.alive) continue;
        if (dist(k, c) < c.r + 12){ c.alive = false; k.coins++; }
      }
    }
    // respawn coins
    if (coins.filter(c => c.alive).length < 8) spawnCoins();
    // draw coins
    for (const c of coins) if (c.alive) drawCoin(c);
    // draw karts sorted by y
    [...karts].sort((a, b) => a.y - b.y).forEach(drawKart);
    // finish message
    if (winner){
      STATE = 'FINISH';
      cover.style.display = 'flex';
      cover.querySelector('h1').textContent = winner.id === 1 ? 'YOU WIN!' : `KART ${winner.id} WINS`;
      cover.querySelector('p').textContent = raceText();
      cover.querySelector('.cta').textContent = 'Play again';
      cover.querySelector('.cta').onclick = () => { initKarts(); spawnCoins(); crossed = karts.map(() => false); winner = null; STATE = 'PLAY'; cover.style.display = 'none'; msg.textContent = ''; };
    }
    drawHud(p);
    msg.textContent = raceText();
  }
  if (STATE === 'TITLE'){
    // rotate a kart on title
    const tk = karts[0];
    tk.x = CENTER.x + Math.cos(frame * 0.02) * (Math.min(W,H)*0.30);
    tk.y = CENTER.y + Math.sin(frame * 0.02) * (Math.min(W,H)*0.30);
    tk.ang = frame * 0.02 + Math.PI / 2;
    drawKart(tk);
  }
  if (STATE === 'FINISH'){
    [...karts].sort((a, b) => a.y - b.y).forEach(drawKart);
  }
  requestAnimationFrame(tick);
}
tick();
