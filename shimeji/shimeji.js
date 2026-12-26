/* 웹 시메지. 사용법:
     <script src="shimeji/shimeji.js"></script>
     <script>Shimeji.create({ ledges: ".card" })</script>
   ledges 로 고른 요소의 윗변이 발판이 된다. 그림과 대사는 이 파일 옆의 images, sprites.json, lines.json 에서 읽는다.
   일이 생기면 window 에 "shimeji" 이벤트가 온다. detail.type: ready walk pet lift throw perch talk */
(() => {
const HERE = document.currentScript ? document.currentScript.src.replace(/[^/]*$/, "") : "shimeji/";
const STAND = 392;                              // 그림 속에서 서 있는 키
const GRAVITY = 1700, HOLD_MS = 240, SLOP = 7;
const FIRST = ["walk1", "walk2", "walk3", "walk4", "front_head", "front_body", "front_leg_l", "front_leg_r", "front_blink"];
const LATER = ["pose_hang", "pose_fall", "pose_land", "pose_dust", "pet_front_head", "blush_front_head",
  "pose_sit", "pose_sit_blink", "pet_pose_sit", "blush_pose_sit", "side", "side_blink",
  "walk1_blink", "walk2_blink", "walk3_blink", "walk4_blink",
  "pose_tea", "pose_tea_blink", "pet_pose_tea", "blush_pose_tea",
  "pose_prone", "pose_prone_blink", "pet_pose_prone", "blush_pose_prone",
  "pose_think", "pose_think_blink", "pose_sleep", "blush_pose_sleep", "pose_stretch",
  "pose_hello", "pose_hello_blink", "pose_read", "pose_read_blink", "pose_desk", "pose_desk_blink",
  "pose_watch", "pose_watch_blink", "pose_bed", "pose_wake", "pose_wake_blink"];
const BORN = ["u_fall", "u_land"];
// 제복. sprites.json 에 없는 galaxy 는 변신할 때 몸을 감싸는 망토 무늬
const WEAR = ["u_body", "u_walk1", "u_walk2", "u_walk3", "u_walk4", "u_walk1_blink", "u_walk2_blink", "u_walk3_blink", "u_walk4_blink",
  "u_side", "u_side_blink", "u_hang", "u_hang_blink", "u_fall", "u_land", "u_fall_blink", "u_land_blink", "pose_power", "pose_power_blink"];
const FRONTAL = ["dust", "stretch", "think", "read", "desk", "watch", "hello"];   // 좌우로 뒤집지 않는 자세
const PETTABLE = ["", "sit", "tea", "sleep", "bed", "prone"];
const ASLEEP = ["sleep", "bed"], LYING = ["bed", "prone"];
const CLICKABLE = "a,button,input,textarea,select,label,summary,[role=button],[contenteditable]";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const any = list => list[Math.floor(Math.random() * list.length)];
const RAD = Math.PI / 180;

const CSS = `
.shimeji-layer{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:2147483000}
.shimeji-page{position:absolute;left:0;top:0;width:100%;height:0;overflow:hidden;pointer-events:none;z-index:2147483000}
.shimeji-layer canvas,.shimeji-page canvas{position:absolute;left:0;top:0;max-width:none;pointer-events:none}
.shimeji-bubble{position:absolute;left:0;top:0;width:max-content;max-width:min(260px,calc(100vw - 16px));padding:9px 14px;
  border:1.5px solid #1f242b;border-radius:10px;background:#fff;color:#1f242b;font-size:15px;line-height:1.5;
  text-align:center;word-break:keep-all;overflow-wrap:break-word;visibility:hidden}
.shimeji-skin{position:absolute;left:0;top:0}
.shimeji-skin i{position:absolute;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;touch-action:none}
.shimeji-skin.on i{pointer-events:auto}
.shimeji-over,.shimeji-over *{cursor:grab!important}
.shimeji-hold,.shimeji-hold *{cursor:grabbing!important}
.shimeji-press,.shimeji-press *{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important}`;

class Pet {
  constructor(o) {
    this.o = Object.assign({ base: HERE, ledges: "[data-shimeji-ledge]", height: 0, calm: null }, o);
    this.media = matchMedia("(prefers-reduced-motion: reduce)");
    this.img = {}; this.recent = []; this.stars = []; this.turns = []; this.trail = [];
    this.mode = "idle"; this.pose = ""; this.outfit = "vest"; this.bits = [];
    Object.assign(this, { t: 0, clock: 0, until: 2, dir: 1, phase: 0, x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0, lx: 0,
      poseEnd: 0, poseT: 0, high: 0, thrown: false, kneel: false,
      perch: null, perchEnd: 0, jump: null, skip: null, goal: null, nextClimb: 12, tops: new Map(),
      cur: null, curT: -9, notice: null, lookUntil: 0, lookRest: 0, gx: 0, gy: 0, head: 0, side: false, sideT: -9,
      petting: false, petFrom: 0, petMove: 0, petSaid: 0, petRest: 0, rubX: null, rubRun: 0, blush: 0, nuzzle: 0, starT: 0,
      sayLeft: 0, nextMutter: rand(45, 90), press: null, lastTouch: -1e9, blockClick: 0, shown: true, away: 0, glide: 0 });
  }

  /* ---------- 준비 */
  async start() {
    const get = f => fetch(this.o.base + f).then(r => { if (!r.ok) throw Error(f); return r.json(); });
    [this.sheet, this.lines] = await Promise.all([get("sprites.json"), get("lines.json")]);
    await this.load(this.o.wait ? [...FIRST, ...BORN] : FIRST);
    this.build();
    this.x = this.W * 0.5; this.y = this.floor;
    this.listen();
    this.last = performance.now();
    this.frame = requestAnimationFrame(n => this.tick(n));
    if (this.o.wait && !this.born) this.hide(); else if (!this.born) setTimeout(() => this.greet(), 900);
    this.emit("ready");
    if (this.born) this.birth(...this.born);
    await this.load(LATER);
    await this.loadEyes();
    await this.load(WEAR.filter(n => !this.img[n]));
    this.img.galaxy = await this.one("galaxy.webp");
    return this;
  }
  one(file) {
    return new Promise(ok => {
      const i = new Image();
      i.onload = () => (i.decode ? i.decode().catch(() => {}) : Promise.resolve()).then(() => ok(i));
      i.onerror = () => ok(null);               // 한 장이 빠져도 나머지는 움직인다
      i.src = this.o.base + "images/" + file;
    });
  }
  load(names) {
    return Promise.all(names.map(async n => { const i = await this.one(this.sheet.sprites[n].file); if (i) this.img[n] = i; }));
  }
  async loadEyes() {
    const eyes = {};
    for (const [name, g] of Object.entries(this.sheet.gaze)) {
      const list = await Promise.all(g.eyes.map(async e => {
        const [blank, iris, mask] = await Promise.all([e.blank, e.iris, e.mask].map(q => this.one(q.file)));
        const c = document.createElement("canvas"); c.width = e.blank.w; c.height = e.blank.h;
        return { blank, iris, mask, c, at: e.blank };
      }));
      if (list.every(e => e.blank && e.iris && e.mask)) {
        const s = this.sheet.sprites[name], c = document.createElement("canvas");
        c.width = s.w; c.height = s.h;
        eyes[name] = { range: g.range, list, c, key: "" };
      }
    }
    this.eyes = eyes;
  }
  build() {
    const el = (t, c) => { const e = document.createElement(t); e.className = c; e.setAttribute("aria-hidden", "true"); return e; };
    this.style = document.createElement("style"); this.style.textContent = CSS; document.head.append(this.style);
    this.layer = el("div", "shimeji-layer"); this.page = el("div", "shimeji-page");
    this.canvas = el("canvas", ""); this.bubble = el("div", "shimeji-bubble");
    // 폰에서만 켜는 투명한 살갗. 손가락이 뒤의 글자에 닿으면 꾹 누를 때 글자 선택이 터치를 가로채기 때문에 필요하다.
    // 누르는 중에 옮겨 붙이면 터치가 끊기므로 카드에 올라가도 늘 이 층에 둔다.
    this.skin = el("div", "shimeji-skin"); this.skinHead = document.createElement("i"); this.skinBody = document.createElement("i");
    this.skinHead.style.borderRadius = "50%"; this.skin.append(this.skinHead, this.skinBody);
    this.skin.classList.toggle("on", matchMedia("(pointer: coarse)").matches);
    this.layer.append(this.canvas, this.bubble, this.skin);
    document.documentElement.append(this.page, this.layer);
    this.g = this.canvas.getContext("2d");
    this.measure();
    this.watch = new ResizeObserver(() => this.measure());
    this.watch.observe(this.layer); this.watch.observe(document.body);
  }
  /** 화면 크기가 바뀌거나 주소창이 접히면 바닥을 다시 잡는다. */
  measure() {
    const old = this.floor;
    this.W = this.layer.clientWidth; this.floor = this.layer.clientHeight;
    this.H = this.o.height || (this.W < 700 ? 140 : 180);
    this.k = this.H / 280;
    if (!this.perch && old && Math.abs(this.y - old) < 2) this.y = this.floor;
    const d = Math.min(devicePixelRatio || 1, STAND * 1.1 / this.H);
    const w = Math.round(this.H * 2.6 * d), h = Math.round(this.H * 1.75 * d);
    if (this.canvas.width !== w || this.canvas.height !== h || this.dpr !== d) {
      this.canvas.width = w; this.canvas.height = h; this.dpr = d;
      this.canvas.style.width = w / d + "px"; this.canvas.style.height = h / d + "px";
    }
    this.ax = this.H * 1.3; this.ay = this.H * 1.4;
    this.fitPage();
  }
  /** 카드 위에 있을 때 쓰는 층. 문서와 같은 크기로 두어야 가로 스크롤이 생기지 않는다. */
  fitPage() {
    this.page.style.height = "0";
    if (this.perch) this.page.style.height = document.documentElement.scrollHeight + "px";
  }
  get calm() { return this.o.calm ?? this.media.matches; }
  emit(type) { dispatchEvent(new CustomEvent("shimeji", { detail: { type, pet: this } })); }

  greet() {
    const h = new Date().getHours();
    if (this.sayLeft > 0 || !["idle", "walk"].includes(this.mode)) return;
    const day = this.o.special && this.o.special();         // 특별한 날이면 그날의 대사 묶음 이름
    this.say(day ? this.pick(day) : this.pick(h >= 6 && h < 18 ? "켰을 때 아침낮" : "켰을 때 저녁밤"));
    this.setPose("hello", this.sayLeft);             // 손을 흔들며 맞이한다
  }

  /* ---------- 바깥에서 부르는 것 */
  /** wait: true 로 만들었을 때, (x, y) 에서 제복 차림으로 태어나 천천히 내려온다. */
  birth(x, y) {
    this.born = [x, y]; this.outfit = "vest";
    if (!this.layer) return;                       // 아직 그림을 받는 중이면 받은 뒤에 태어난다
    this.show(); this.x = x; this.y = y + this.H / 2; this.vy = 0;
    if (this.calm) { this.y = this.floor; this.setMode("idle"); this.until = 6; return this.greet(); }
    this.setMode("birth");
  }
  show() { this.shown = true; this.layer.style.display = this.page.style.display = ""; this.last = performance.now(); this.measure(); }
  hide() { this.cancel(); this.shown = false; this.layer.style.display = this.page.style.display = "none"; }
  /** 은하수 망토에 휘감겨 옷을 갈아입는다. 조끼와 제복을 오간다. */
  change() {
    if (!this.shown || !this.img.galaxy || !this.img.u_body || !["idle", "walk"].includes(this.mode)) return false;
    this.swapped = false; this.sayLeft = 0; this.setPose(""); this.setMode("change"); this.emit("change");
    return true;
  }
  swap() { if (!this.swapped) { this.swapped = true; this.outfit = this.outfit === "vest" ? "uniform" : "vest"; } }
  setHeight(h) { this.o.height = h; this.measure(); }
  setCalm(v) { this.o.calm = v; }
  /** 가까운 카드로 부른다. 갈 곳이 없으면 false. */
  call() {
    if (this.perch) return true;
    if (this.mode !== "idle" && this.mode !== "walk") return false;
    this.setPose("");
    return this.climb();
  }
  destroy() {
    cancelAnimationFrame(this.frame); this.off.abort(); this.watch.disconnect();
    document.documentElement.classList.remove("shimeji-over", "shimeji-hold", "shimeji-press");
    this.layer.remove(); this.page.remove(); this.style.remove();
  }

  /* ---------- 말 */
  pick(...keys) {
    const pool = keys.flatMap(k => this.lines[k] || []);      // 여러 상황을 주면 한데 섞어 고른다
    const fresh = pool.filter(t => !this.recent.includes(t));
    const t = any(fresh.length ? fresh : pool) || "";
    this.recent = [...this.recent, t].slice(-14);
    return t;
  }
  say(text, secs = 0, keep = false) {
    if (!text) return;
    this.bubble.textContent = text;
    this.bw = this.bubble.offsetWidth; this.bh = this.bubble.offsetHeight;
    this.sayLeft = secs || clamp(1.8 + text.length * 0.09, 2.5, 12);
    if (!keep && ["think", "sleep", "read", "watch", "hello"].includes(this.pose)) this.setPose("");
    if (this.mode === "walk") this.setMode("idle");
  }
  talk() {
    this.emit("talk"); this.away = 0;
    if (this.mode === "idle" && ASLEEP.includes(this.pose)) {
      if (this.pose === "bed") this.setPose("wake", 4); else this.setPose("stretch", 3);
      return this.say(this.pick("깼을 때"));
    }
    this.lookUntil = Math.max(this.lookUntil, this.clock + 4);
    const h = new Date().getHours();
    const part = h < 6 ? "새벽" : h < 12 ? "아침" : h < 18 ? "낮" : "저녁";
    this.say(this.perch && Math.random() < 0.3 ? this.pick("카드 위에서") : this.pick(...(this.o.special && this.o.special() && Math.random() < 0.4 ? [this.o.special()] : ["평소", "혼잣말", part])));
  }
  react(key) { this.say(this.pick(key), 2.8, true); }
  mutter() {
    if (this.clock < this.nextMutter || this.sayLeft > 0 || this.mode !== "idle" || this.petting) return;
    this.nextMutter = this.clock + rand(60, 140);
    this.say(this.pick({ tea: "차 마실 때", think: "생각할 때", sleep: "잠꼬대", bed: "잠꼬대" }[this.pose] || (this.perch ? "카드 위에서" : "혼잣말")), 0, true);
  }

  /* ---------- 상태 */
  setMode(m) {
    if (this.mode === "change" && m !== "change") this.swap();      // 도중에 끌려가도 옷은 마저 갈아입은 것으로
    this.mode = m; this.t = 0;
    if (m === "fall") { this.high = this.y; this.tops.clear(); }
    if (m === "fall" || m === "drag") this.leave();
    if (m === "drag") this.jump = this.skip = this.goal = null;
    if (m !== "walk") this.goal = null;
    if (m !== "idle") this.pose = "";
  }
  setPose(name, secs = 0) {
    if (name && (!this.img["pose_" + name] || (name === "power") !== (this.outfit === "uniform"))) return;
    this.pose = name; this.poseEnd = this.clock + secs; this.poseT = this.clock;
  }
  walk() { this.setMode("walk"); this.until = rand(4, 10); this.emit("walk"); }
  rest() {
    const h = new Date().getHours(), r = Math.random();
    if (this.outfit === "uniform") return r < 0.5 ? this.setPose("power", rand(7, 13)) : undefined;
    const nap = this.away > 300 || h < 6 || h >= 23 ? 0.15 : 0.04;
    const room = !this.perch && this.x > this.H * 0.55 && this.x < this.W - this.H * 0.55;      // 책상과 이불은 바닥에 넓은 자리가 있을 때만
    if (r < nap) return room && Math.random() < 0.65 ? this.setPose("bed", rand(50, 120)) : this.setPose("sleep", rand(30, 80));
    if (r < 0.48) return this.settle();
    if (r < 0.62) return this.setPose("read", rand(20, 45));
    if (r < 0.74 && room) return this.setPose("desk", rand(30, 60));
    if (r < 0.82) return this.setPose("watch", rand(6, 10));
    if (r < 0.92) this.setPose("think", rand(6, 12));
  }
  settle() {
    const r = this.perch && this.perch.el.getBoundingClientRect();
    this.setPose(any(!r || r.width > 330 * this.k ? ["sit", "tea", "prone"] : ["sit", "tea"]), rand(20, 45));
  }

  /* ---------- 카드 */
  ledges() {
    const out = [];
    for (const el of document.querySelectorAll(this.o.ledges)) {
      const r = el.getBoundingClientRect();
      const l = Math.max(r.left, 0), rr = Math.min(r.right, this.W);
      if (rr - l < 110 * this.k) continue;
      if (r.top < this.H * 0.8 || r.top > this.floor - 40 * this.k) continue;     // 머리가 화면 밖으로 나가는 높이는 뺀다
      out.push({ el, y: r.top, l, r: rr });
    }
    return out;
  }
  landOn(q) {
    const r = q.el.getBoundingClientRect();
    this.perch = { el: q.el, left: r.left, docTop: r.top + scrollY };
    this.y = r.top; this.jump = this.skip = null;
    this.perchEnd = this.clock + rand(35, 80);
    this.page.append(this.canvas, this.bubble);     // 카드와 한 몸으로 스크롤되도록 문서 쪽 층으로 옮긴다
    this.fitPage();
    this.emit("perch");
  }
  leave() {
    if (!this.perch) return;
    this.perch = null;
    this.layer.append(this.canvas, this.bubble);
    this.fitPage();
  }
  ride() {
    const p = this.perch, r = p.el.getBoundingClientRect(), k = this.k;
    const jumpX = r.left - p.left, jumpY = r.top + scrollY - p.docTop;
    if (!p.el.isConnected || r.width < 60 * k || Math.abs(jumpX) > 260 * k || Math.abs(jumpY) > 170 * k) return this.slip();
    p.left = r.left; p.docTop = r.top + scrollY;
    this.x += jumpX; this.y = r.top;
    if (this.y < this.H * 0.4 || this.y > this.floor) this.slip();
  }
  slip() {
    this.skip = this.perch.el; this.vx = this.vy = 0;
    this.y = clamp(this.y, 0, this.floor);
    this.setMode("fall");
    if (this.sayLeft <= 0 && Math.random() < 0.6) this.react("카드에서 떨어질 때");
  }
  hopDown() {
    const r = this.perch.el.getBoundingClientRect();
    this.dir = this.x - r.left < r.right - this.x ? -1 : 1;
    this.skip = this.perch.el; this.vx = this.dir * 170 * this.k; this.vy = -420 * this.k;
    this.setMode("fall");
  }
  spot(q) { const m = Math.min(45 * this.k, (q.r - q.l) / 2); return clamp(this.x + rand(-60, 60) * this.k, q.l + m, q.r - m); }
  /** 뛸 만한 카드로 뛰어오른다. 옆으로 멀면 먼저 그 아래까지 걸어간다. */
  climb(only) {
    const near = [], far = [];
    for (const q of this.ledges()) {
      if (only && q.el !== only || this.y - q.y < 70 * this.k) continue;
      const to = this.spot(q);
      (Math.abs(to - this.x) < 240 ? near : far).push({ el: q.el, to, y: q.y });
    }
    if (near.length) {
      this.jump = any(near); this.dir = this.jump.to >= this.x ? 1 : -1;
      this.setMode("ready");
      return true;
    }
    if (!far.length || only) return false;
    const f = far.sort((a, b) => Math.abs(a.to - this.x) - Math.abs(b.to - this.x))[0];
    this.walk(); this.goal = f.el; this.until = 12; this.dir = f.to > this.x ? 1 : -1;
    return true;
  }
  leap() {
    const j = this.jump, r = j.el.getBoundingClientRect();
    if (Math.abs(r.top - j.y) > 60 || !j.el.isConnected) { this.jump = null; this.setMode("idle"); this.until = 2; return; }
    const peak = 55 * this.k, v = Math.sqrt(2 * GRAVITY * Math.max(this.y - r.top + peak, peak));
    this.setMode("fall");
    this.vx = (j.to - this.x) / (v / GRAVITY + Math.sqrt(2 * peak / GRAVITY)); this.vy = -v;
  }
  /** 떨어지는 중에 카드 윗변을 지나쳤으면 그 위에 선다. */
  catch(before) {
    const seen = new Map(); let hit = null;
    for (const q of this.ledges().sort((a, b) => a.y - b.y)) {
      const was = this.tops.get(q.el) ?? q.y;
      seen.set(q.el, q.y);
      if (hit || this.vy <= 0 || q.el === this.skip || this.jump && q.el !== this.jump.el) continue;
      if (before <= was + 1 && this.y >= q.y && this.x >= q.l + 8 * this.k && this.x <= q.r - 8 * this.k) hit = q;
    }
    this.tops = seen;
    if (hit) this.landOn(hit);
    return !!hit;
  }

  /* ---------- 시간 */
  tick(now) {
    this.frame = requestAnimationFrame(n => this.tick(n));
    const d = clamp((now - this.last) / 1000, 0, 0.05);      // 탭을 떠났다 와도 순간이동하지 않는다
    this.last = now;
    if (!this.shown) return;
    if (Math.abs(this.glide) > 20) {                     // 훑은 뒤 미끄러지며 멈추는 느낌
      scrollBy({ top: this.glide * d, behavior: "instant" }); this.glide *= Math.exp(-3.2 * d);
    }
    this.step(d); this.place(); this.paint();
  }
  step(d) {
    this.t += d; this.clock += d; this.away += d;
    if (this.sayLeft > 0) this.sayLeft -= d;
    this.look(d); this.pat(d); this.mutter();
    if (this.perch) this.ride();
    const k = this.k;
    let g = this.floor, left = 55 * k, right = this.W - 55 * k;
    if (this.perch) {
      const r = this.perch.el.getBoundingClientRect(), edge = Math.min(30 * k, r.width / 2);
      g = this.y; left = Math.max(left, r.left + edge); right = Math.min(right, r.right - edge);
      if (left > right) left = right = (left + right) / 2;
    }
    const m = this.mode;
    if (m === "walk" || m === "idle" || m === "land") {
      if (this.y < g - 2) { this.vx = this.vy = 0; this.setMode("fall"); } else this.y = g;
    }
    if (m === "walk") {
      this.phase += d * 5.2;
      this.x += this.dir * this.H * 0.375 * d;
      if (this.x >= right) this.dir = -1; else if (this.x <= left) this.dir = 1;
      if (this.goal && this.climb(this.goal)) return;
      if (this.mode === "walk" && this.t > this.until) {
        this.setMode("idle"); this.until = rand(3, 9);
        if (this.perch && this.clock > this.perchEnd) { this.nextClimb = this.clock + rand(50, 120); this.hopDown(); }
        else if (!this.perch && this.clock > this.nextClimb && this.climb()) this.nextClimb = this.clock + rand(50, 120);
        else this.rest();
      }
    } else if (m === "ready") {
      if (this.t > 0.32) this.leap();
    } else if (m === "idle") {
      if (this.pose === "bed" && this.clock >= this.poseEnd) this.setPose("wake", 4);      // 부스스 일어난다
      else if (this.pose && this.clock >= this.poseEnd) { this.setPose(""); this.until = this.t + rand(2, 5); }
      else if (!this.pose && this.t > this.until && this.sayLeft <= 0) {
        if (this.calm) { this.until = this.t + rand(15, 40); this.rest(); }
        else { if (Math.random() < 0.4) this.dir *= -1; this.walk(); }
      }
    } else if (m === "change") {
      this.y = g;
      if (this.t > 0.62 && !this.swapped) {
        this.swap();
        if (!this.calm) for (let i = 0; i < 26; i++) { const a = rand(0, 7), v = rand(0.25, 0.95); this.bits.push([this.clock, Math.cos(a) * v, Math.sin(a) * v - 0.25, rand(0.6, 1.3), rand(-0.3, 0.3), rand(0.15, 0.95)]); }
      }
      if (this.t > 1.3) { this.setMode("idle"); this.until = rand(3, 6); this.setPose("power", 8); }
    } else if (m === "birth") {
      this.vy = Math.min(this.vy + 420 * d, 460); this.y += this.vy * d;
      if (this.y >= g) { this.y = g; this.setMode("kneel"); this.emit("land"); }
    } else if (m === "kneel") {
      this.y = g;
      if (this.t > 1.5) { this.changed = this.clock; this.setMode("idle"); this.until = 6; this.greet(); }
    } else if (m === "fall") {
      const before = this.y;
      this.vy += GRAVITY * d; this.y += this.vy * d; this.x += this.vx * d;
      this.high = Math.min(this.high, this.y);
      if (Math.abs(this.vx) > 80) this.dir = this.vx > 0 ? 1 : -1;
      if (this.x < left || this.x > right) { this.x = clamp(this.x, left, right); this.vx *= -0.4; }
      if (this.catch(before)) g = this.y;
      if (this.y >= g) {
        this.y = g; this.jump = this.skip = null;
        this.setMode("land");
        this.kneel = g - this.high > this.H * 0.4;
      }
    } else if (m === "land" && this.t > (this.thrown && this.kneel ? 1 : 0.6)) {
      this.setMode("idle"); this.until = rand(1, 3);
      if (this.thrown) {
        this.thrown = false;
        if (this.kneel) { this.setPose("dust", 2.4); this.until = 3.5; }
        if (this.sayLeft <= 0 && Math.random() < 0.6) this.react("던져졌을 때");
      } else if (this.perch) {
        this.settle();
        if (this.sayLeft <= 0 && Math.random() < 0.5) this.react("카드 위에서");
      }
    }
    if (this.mode === "drag") {
      const v = clamp((this.x - this.lx) / Math.max(d, 0.008), -900, 900) * (this.calm ? 0.3 : 1);
      this.vr += (-this.rot * 60 - this.vr * 4 + v * 1.3) * d;
      this.rot = clamp(this.rot + this.vr * d, -40, 40);
    } else {
      this.rot *= Math.exp(-8 * d); this.vr = 0;
      this.x = clamp(this.x, left, right);
    }
    this.lx = this.x;
  }
  tall() {
    const s = this.sheet.poseHeight[this.pose];
    return this.mode === "idle" && this.pose && s ? s * this.H / STAND : this.H;
  }
  headX() { return this.mode === "idle" && LYING.includes(this.pose) ? this.sheet.lyingHeadX[this.pose] * this.H / STAND * this.dir : 0; }
  headAt(x, y) {
    return [(x - this.x - this.headX()) / (this.H * 0.29), (y - (this.y - this.tall() + this.H * 0.27)) / (this.H * 0.27)];
  }
  onHead(x, y, room = 1.15) { const [u, v] = this.headAt(x, y); return u * u + v * v < room; }
  onBody(x, y) {
    if (!this.shown) return false;
    if (this.onHead(x, y)) return true;
    const half = this.H * (LYING.includes(this.pose) ? 0.41 : this.pose === "desk" ? 0.3 : this.pose === "sit" || this.pose === "tea" ? 0.24 : 0.17);
    return Math.abs(x - this.x) < half && y < this.y && y > this.y - this.tall() * (LYING.includes(this.pose) ? 0.5 : 0.75);
  }

  /** 머리 위에서 좌우로 문지르면 쓰다듬기. PC는 누르지 않고, 터치는 손가락으로. */
  pat(d) {
    const c = this.clock, rub = this.press && this.press.kind === "rub";
    const cur = this.cur || { x: -1e4, y: -1e4 }, [u] = this.headAt(cur.x, cur.y);
    const ok = (this.mode === "walk" || this.mode === "idle") && PETTABLE.includes(this.pose)
      && (!this.press || rub) && this.onHead(cur.x, cur.y, rub ? 2.6 : 1.15);
    const dx = this.rubX === null ? 0 : cur.x - this.rubX;
    this.rubX = cur.x;
    if (ok && dx) {
      this.petMove = c;
      if (dx * this.rubRun < 0) {
        if (Math.abs(this.rubRun) >= this.H * 0.04) this.turns.push(c);
        this.rubRun = 0;
      }
      this.rubRun += dx;
    } else if (!ok) this.rubRun = 0;
    this.turns = this.turns.filter(t => c - t < 1.6);
    if (!this.petting) {
      if (ok && this.turns.length >= (rub ? 2 : 3)) {
        this.petting = true; this.petFrom = c; this.petSaid = 0; this.side = false; this.away = 0;
        if (this.mode === "walk") this.setMode("idle");
        this.emit("pet");
      }
    } else if (c - this.petMove > 0.9 || this.mode !== "idle" || !PETTABLE.includes(this.pose)) {
      this.petting = false; this.turns = []; this.petRest = c + 8;
    }
    if (this.petting) {
      this.until = Math.max(this.until, this.t + 2);
      if (this.pose) this.poseEnd = Math.max(this.poseEnd, c + 3);
      this.petTalk(c - this.petFrom);
      if (c > this.starT && !this.calm) { this.starT = c + rand(0.35, 0.6); this.stars.push([c, rand(-0.3, 0.3), rand(0.7, 1.2)]); }
    }
    this.stars = this.stars.filter(q => c - q[0] < 1.4);
    this.blush = clamp(this.blush + d * (this.petting ? 1.6 : -0.3), 0, 1);
    this.nuzzle += ((this.petting ? clamp(u, -1, 1) : 0) - this.nuzzle) * (1 - Math.exp(-7 * d));
  }
  petTalk(secs) {
    if (this.sayLeft > 0 || this.petSaid === 0 && this.petRest > this.clock) return;
    if (this.petSaid === 0 && secs > 1) {
      this.petSaid = 1; this.say(this.pick(ASLEEP.includes(this.pose) ? "졸 때 쓰다듬으면" : "쓰다듬었을 때"), 0, true);
    } else if (this.petSaid === 1 && secs > 9 && !ASLEEP.includes(this.pose)) {
      this.petSaid = 2; this.say(this.pick("오래 쓰다듬으면"), 0, true);
    }
  }
  /** 가까이 온 커서를 한 박자 늦게 잠시 바라보고, 다시 제 할 일로 돌아간다. */
  look(d) {
    const c = this.clock, k = this.k, cur = this.cur;
    const can = !!cur && this.mode === "idle" && ["", "sit", "tea"].includes(this.pose) && !this.petting;
    const dx = cur ? cur.x - this.x : 0, dy = cur ? cur.y - (this.y - this.tall() + this.H * 0.3) : 0;
    const dist = Math.hypot(dx, dy), near = 200 + 200 * k;
    const on = can && c < this.lookUntil && dist < near * 2;
    if (can && !on) {
      if (dist < near && c - this.curT < 2 && c > this.lookRest) {
        if (this.notice === null) this.notice = c;
        else if (c - this.notice > 0.35) {
          this.lookUntil = c + rand(4, 8); this.lookRest = this.lookUntil + rand(6, 14); this.notice = null;
        }
      } else this.notice = null;
    }
    if (on) this.until = Math.max(this.until, this.t + 0.5);
    const tx = on ? clamp(dx / (130 * k + 40), -1, 1) : 0, ty = on ? clamp(dy / (200 * k + 60), -1, 1) : 0;
    const e = 1 - Math.exp(-9 * d);
    this.gx += (tx - this.gx) * e; this.gy += (ty - this.gy) * e;
    this.head += (tx - this.head) * (1 - Math.exp(-4 * d));
    const want = on && !this.pose && !!this.img.side && Math.abs(dx) > near * (this.side ? 0.55 : 0.75) && Math.abs(dx) > Math.abs(dy);
    if (want !== this.side && (c - this.sideT > 0.7 || !can)) { this.side = want; this.sideT = c; }
    if (this.side && want) this.dir = dx > 0 ? 1 : -1;
  }

  /* ---------- 그리기 */
  place() {
    const px = v => Math.round(v * this.dpr) / this.dpr;
    const ox = this.perch ? scrollX : 0, oy = this.perch ? scrollY : 0;
    this.canvas.style.transform = `translate(${px(this.x - this.ax + ox)}px,${px(this.y - this.ay + oy)}px)`;
    this.placeSkin();
    const b = this.bubble.style;
    if (this.sayLeft > 0) {
      const bx = clamp(this.x - this.bw / 2, 6, Math.max(6, this.W - this.bw - 6));
      const by = Math.max(6, this.y - this.tall() * (this.mode === "drag" ? 1.03 : 1) - this.bh - 8);
      b.transform = `translate(${Math.round(bx + ox)}px,${Math.round(by + oy)}px)`; b.visibility = "visible";
    } else b.visibility = "hidden";
  }
  placeSkin() {
    const H = this.H, tall = this.tall(), lie = LYING.includes(this.pose), low = lie || this.pose === "sit" || this.pose === "tea";
    this.skin.style.transform = `translate(${this.x}px,${this.y}px)`;
    const key = [H, this.mode, this.pose, this.dir].join(); if (key === this.skinKey) return; this.skinKey = key;
    const box = (e, l, t, w, h) => { e.style.cssText = `${e === this.skinHead ? "border-radius:50%;" : ""}left:${l}px;top:${t}px;width:${w}px;height:${h}px`; };
    box(this.skinHead, this.headX() - H * 0.31, -tall - H * 0.02, H * 0.62, H * 0.58);
    const half = H * (lie ? 0.41 : this.pose === "desk" ? 0.3 : low ? 0.24 : 0.17), up = tall * (lie ? 0.5 : 0.75);
    box(this.skinBody, -half, -up, half * 2, up);
  }
  put(name, pic) {
    const q = this.sheet.sprites[name], i = pic || this.img[name];
    if (i) this.g.drawImage(i, q.dx, q.dy, q.w, q.h);
  }
  /** 눈동자를 옮긴 그림. 눈 칸만 바꾸므로 얼굴이 튀지 않는다. */
  gazed(name, flip = 1) {
    const e = this.eyes && this.eyes[name]; if (!e) return null;
    const a = Math.round(this.gx * flip * 6), b = Math.round(this.gy * 2);
    if (!a && !b) return null;
    if (e.key !== a + "," + b) {
      e.key = a + "," + b;
      const s = this.sheet.sprites[name], g = e.c.getContext("2d");
      g.clearRect(0, 0, s.w, s.h); g.drawImage(this.img[name], 0, 0, s.w, s.h);
      for (const q of e.list) {
        const { w, h } = q.at, x = Math.round(q.at.dx - s.dx), y = Math.round(q.at.dy - s.dy), t = q.c.getContext("2d");
        t.globalCompositeOperation = "source-over"; t.clearRect(0, 0, w, h);
        t.drawImage(q.iris, a / 6 * e.range[0], b / 2 * e.range[1], w, h);
        t.globalCompositeOperation = "destination-in"; t.drawImage(q.mask, 0, 0, w, h);
        g.clearRect(x, y, w, h); g.drawImage(q.blank, x, y, w, h); g.drawImage(q.c, x, y);
      }
    }
    return e.c;
  }
  blushOn(name) {
    if (this.blush < 0.02 || !this.img["blush_" + name]) return;
    this.g.globalAlpha = this.blush; this.put("blush_" + name); this.g.globalAlpha = 1;
  }
  paint() {
    const g = this.g, s = this.H / STAND, z = this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.imageSmoothingQuality = "high";
    g.setTransform(z * s, 0, 0, z * s, this.ax * z, this.ay * z);      // 여기부터 단위는 그림 픽셀, 원점은 발바닥
    if (this.press && this.press.armed) g.scale(1.04, 1.04);           // 꾹 누른 것이 통했다는 표시
    this.body(g);
    g.setTransform(z, 0, 0, z, this.ax * z, this.ay * z);
    if (this.mode === "idle" && ASLEEP.includes(this.pose)) this.zzz(g);
    this.sparkle(g);
    if (this.mode === "change") this.cloak(g);
    this.burst(g);
    // 제복에서 조끼로 갈아입는 순간의 빛
    const lit = this.mode === "kneel" ? clamp((this.t - 1.15) / 0.35, 0, 1) : this.changed ? clamp(1 - (this.clock - this.changed) / 0.7, 0, 1) : 0;
    if (lit > 0) {
      const H = this.H, q = g.createRadialGradient(0, -H * 0.4, 0, 0, -H * 0.4, H * 0.85);
      q.addColorStop(0, `rgba(255,250,235,${lit})`); q.addColorStop(0.45, `rgba(190,150,255,${lit * 0.75})`); q.addColorStop(1, "rgba(120,80,230,0)");
      g.fillStyle = q; g.fillRect(-H * 1.3, -H * 1.4, H * 2.6, H * 1.75);
    }
  }
  body(g) {
    const c = this.clock, t = this.t, m = this.mode, dir = this.dir, has = n => !!this.img[n], wave = this.calm ? 0 : 1;
    const shut = this.petting && c - this.petFrom > 0.2 || c % 3.7 < 0.13 || m === "land" && t < 0.25;
    const lid = n => shut && has(n + "_blink") ? n + "_blink" : n;
    if (this.outfit === "uniform" && this.uniform(g, lid, wave)) return;
    if (m === "walk") {
      const i = Math.floor(this.phase) % 4;
      g.translate(0, i % 2 ? -2.8 : 0); g.scale(dir, 1);
      return this.put(lid("walk" + (i + 1)));
    }
    if (m === "drag" && has("pose_hang")) {
      g.translate(0, -STAND + 19.6); g.rotate((this.rot + Math.sin(c * 3) * 2 * wave) * RAD);
      return this.put("pose_hang");
    }
    if (m === "birth") {
      const n = clamp(t / 1.1, 0, 1), q = 0.08 + 0.92 * (1 - (1 - n) ** 3);
      g.globalAlpha = Math.min(1, t * 3); g.translate(0, -196); g.scale(q, q); g.rotate(Math.sin(t * 1.7) * 3 * RAD); g.translate(0, 196);
      this.put("u_fall"); g.globalAlpha = 1; return;
    }
    if (m === "kneel") {
      const q = Math.exp(-t * 7) * Math.cos(t * 15);
      g.scale(1 + 0.08 * q, 1 - 0.13 * q);
      return this.put("u_land");
    }
    if (m === "fall" && has("pose_fall")) {
      const mid = this.sheet.poseHeight.fall / 2;
      g.translate(0, -mid); g.rotate((clamp(this.vx * 0.015, -18, 18) + Math.sin(c * 9) * 2.5 * wave) * RAD);
      g.scale(dir, 1); g.translate(0, mid);
      return this.put("pose_fall");
    }
    if (m === "ready" && has("pose_land")) {
      g.scale(dir * 1.03, 0.95 - 0.06 * Math.sin(Math.min(t / 0.32, 1) * Math.PI));
      return this.put("pose_land");
    }
    if (m === "land" && this.kneel && has("pose_land")) {
      const q = Math.exp(-t * 8) * Math.cos(t * 17);
      g.scale(dir * (1 + 0.12 * q), 1 - 0.18 * q);
      return this.put("pose_land");
    }
    if (m === "idle" && this.pose) {
      const n = this.pose, slow = ASLEEP.includes(n), face = "pose_" + n, side = FRONTAL.includes(n) ? 1 : dir;
      const breath = wave * (slow ? Math.sin(c * 1.6) * 0.012 : Math.sin(c * 2.4) * 0.006);
      const pop = 1 - 0.07 * Math.exp(-(c - this.poseT) * 9);
      g.rotate(this.nuzzle * 2 * RAD); g.scale(side * (2 - pop), pop * (1 + breath));
      const smile = this.petting && c - this.petFrom > 0.2 && has("pet_" + face);
      this.put(smile ? "pet_" + face : lid(face), shut ? null : this.gazed(face, side));
      if (n === "power") this.orb(g);
      return this.blushOn(face);
    }
    if (m === "idle" && this.side) {
      const pop = 1 - 0.05 * Math.exp(-(c - this.sideT) * 10);
      g.scale(dir * (2 - pop), pop * (1 + wave * Math.sin(t * 2.6) * 0.007));
      return this.put(lid("side"));
    }
    this.front(g, shut, wave);
  }
  /** 제복 그림. 정면으로 서 있을 때는 false 를 돌려주어 front 가 조립하게 한다. */
  uniform(g, lid, wave) {
    const m = this.mode, t = this.t, c = this.clock, dir = this.dir;
    if (m === "drag") { g.translate(0, -STAND + 19.6); g.rotate((this.rot + Math.sin(c * 3) * 2 * wave) * RAD); this.put(lid("u_hang")); return true; }
    if (m === "fall") {
      const flap = Math.sin(c * 15) * 0.018 * wave;
      g.translate(0, -196); g.rotate((clamp(this.vx * 0.015, -18, 18) + Math.sin(c * 9) * 2.5 * wave) * RAD); g.scale(dir * (1 + flap), 1 - flap); g.translate(0, 196);
      this.put(lid("u_fall")); return true;
    }
    if (m === "ready" || m === "land" && this.kneel) {
      const q = Math.exp(-t * 8) * Math.cos(t * 17);
      if (m === "ready") g.scale(dir * 1.03, 0.95 - 0.06 * Math.sin(Math.min(t / 0.32, 1) * Math.PI)); else g.scale(dir * (1 + 0.12 * q), 1 - 0.18 * q);
      this.put(lid("u_land")); return true;
    }
    if (m === "walk" || m === "idle" && this.side && !this.pose) {
      const i = Math.floor(this.phase) % 4;
      if (m === "walk") { g.translate(0, i % 2 ? -2.8 : 0); g.scale(dir, 1); } else g.scale(dir, 1 + wave * Math.sin(t * 2.6) * 0.007);
      this.put(lid(m === "walk" ? "u_walk" + (i + 1) : "u_side")); return true;
    }
    return false;
  }
  /** 손바닥 위에 떠 있는 검은 구체 */
  orb(g) {
    const c = this.clock, [x, y] = this.sheet.orb;
    let n = clamp((c - this.poseT - 0.25) / 0.5, 0, 1) * clamp((this.poseEnd - c) / 0.4, 0, 1); if (n <= 0) return;
    n = n * n * (3 - 2 * n) * 0.658;
    g.save(); g.translate(x, y + Math.sin(c * 2.6) * 3.3); g.scale(n, n);
    const b = 44 * (1 + 0.07 * Math.sin(c * 5)); let q = g.createRadialGradient(0, 0, 0, 0, 0, b);
    for (const [at, a] of [[0, 0.9], [0.42, 0.86], [0.6, 0.43], [1, 0]]) q.addColorStop(at, `rgba(164,70,240,${a})`);
    const ball = r => { g.beginPath(); g.arc(0, 0, r, 0, 7); };
    g.fillStyle = q; ball(b); g.fill();
    for (let i = 0; i < 5; i++) {                      // 빨려 드는 작은 별
      const u = (c * 0.55 + i / 5) % 1, a = i * 2.4 + c * 1.8, d = 50 * (1 - u) + 14;
      g.fillStyle = `rgba(225,200,255,${0.9 * Math.sin(u * Math.PI)})`; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d * 0.75, 2.6, 0, 7); g.fill();
    }
    q = g.createRadialGradient(-5, -6, 0, -5, -6, 24); q.addColorStop(0, "#261a3e"); q.addColorStop(1, "#080610");
    g.fillStyle = q; g.strokeStyle = "#964ad6"; g.lineWidth = 2.6; ball(19); g.fill(); g.stroke(); g.restore();
  }
  /** 은하수 망토가 왼쪽에서 휘감아 덮었다가 오른쪽으로 풀린다. */
  cloak(g) {
    const t = this.t, H = this.H, k = this.k, ease = v => v * v * (3 - 2 * v);
    const cover = ease(clamp(t / 0.5, 0, 1)), leave = ease(clamp((t - 0.72) / 0.5, 0, 1));
    if (cover <= 0 || leave > 0.86) return;
    const wide = H * 0.73 * (1 - 0.1 * Math.sin(clamp((t - 0.42) / 0.4, 0, 1) * Math.PI)), tall = H * (1.06 + 0.02 * Math.sin(t * 12));
    const w = wide / 2, full = wide * 0.62, a = -full + 2 * full * leave, b = -full + 2 * full * cover, d = wide * 0.22;
    const body = new Path2D(), cut = new Path2D();
    body.moveTo(0, -tall); body.bezierCurveTo(w * .75, -tall, w, -tall * .72, w * .86, -tall * .42); body.bezierCurveTo(w * .8, -tall * .25, w * 1.05, -tall * .1, w * 1.12, 0);
    body.quadraticCurveTo(w * .55, tall * .035, 0, 0); body.quadraticCurveTo(-w * .55, tall * .035, -w * 1.12, 0);
    body.bezierCurveTo(-w * 1.05, -tall * .1, -w * .8, -tall * .25, -w * .86, -tall * .42); body.bezierCurveTo(-w, -tall * .72, -w * .75, -tall, 0, -tall); body.closePath();
    cut.moveTo(a, -tall * 1.1); cut.bezierCurveTo(a + d, -tall * .7, a - d, -tall * .35, a, tall * .1); cut.lineTo(b, tall * .1);
    cut.bezierCurveTo(b - d, -tall * .35, b + d, -tall * .7, b, -tall * 1.1); cut.closePath();
    g.save(); g.clip(cut); g.save(); g.clip(body);
    const i = this.img.galaxy, s = tall * 1.15 / i.height;
    g.drawImage(i, (-i.width / 2 + 60 * Math.sin(t * 2.4)) * s, -i.height * 0.93 * s, i.width * s, i.height * s);
    for (let n = -2; n < 4; n++) {                     // 휘감기는 주름
      const x = wide * (n * 0.27 + 0.27 * (t * 1.7 % 1)) - wide * 0.2;
      for (const [o, c, l] of [[0, "rgba(12,12,40,.5)", 5], [3.4 * k, "rgba(170,160,255,.35)", 1.6]]) {
        g.strokeStyle = c; g.lineWidth = l * k; g.beginPath(); g.moveTo(x * .55 + o, -tall); g.bezierCurveTo(x + d + o, -tall * .65, x - d * .6 + o, -tall * .35, x * 1.25 + o, 0); g.stroke();
      }
    }
    g.strokeStyle = "#15161f"; g.lineWidth = 3 * k; g.stroke(cut); g.restore();
    g.strokeStyle = "#15161f"; g.lineWidth = 2.2 * k; g.stroke(body); g.restore();
  }
  burst(g) {
    this.bits = this.bits.filter(b => this.clock - b[0] < 1.1);
    const H = this.H, k = this.k; g.lineWidth = 0.9 * k; g.strokeStyle = "#4a3f96";
    for (const [born, vx, vy, size, x, y] of this.bits) {
      const q = (this.clock - born) / 1.1, e = 1 - (1 - q) ** 2;
      g.globalAlpha = Math.min(1, (1 - q) * 2.2); g.fillStyle = size > 1 ? "#ffe27a" : "#dcd6ff";
      this.star(g, (x + vx * 0.62 * e) * H, (-y + vy * 0.45 * e + 0.12 * q * q) * H, 8 * size * k * Math.min(1, q * 8));
    }
    g.globalAlpha = 1;
  }
  /** 정면: 왼다리, 오른다리, 몸통, 머리 순서로 조립한다. */
  front(g, shut, wave) {
    const t = this.t, S = this.sheet, idle = this.mode === "idle";
    let sx = 1, sy = 1, tilt = 0;
    if (idle) {
      sy = 1 + wave * Math.sin(t * 2.6) * 0.007;
      tilt = wave * Math.sin(t * 1.3) * 1.6 * (1 - 0.7 * Math.max(Math.abs(this.head), this.blush)) + this.head * 3.5 + this.nuzzle * 5;
    } else if (this.mode === "land") {
      const q = Math.exp(-t * 7) * Math.cos(t * 19);
      sx = 1 + 0.11 * q; sy = 1 - 0.16 * q; tilt = 5 * q;
    }
    g.translate(0, -STAND); g.rotate(this.rot * RAD); g.translate(0, STAND); g.scale(sx, sy);
    if (this.outfit === "uniform") { this.put("u_body"); g.translate(idle ? this.head * 3.5 : 0, -S.uniformNeckAboveFoot); }
    else {
    g.translate(0, -S.hipAboveFoot);
    ["front_leg_l", "front_leg_r"].forEach((n, i) => { g.save(); g.translate(S.legX[i], 0); this.put(n); g.restore(); });
    this.put("front_body");
    g.translate(idle ? this.head * 3.5 : 0, S.hipAboveFoot - S.neckAboveFoot);
    }
    g.rotate(tilt * RAD);
    const smile = this.petting && this.clock - this.petFrom > 0.2 && this.img.pet_front_head;
    this.put(smile ? "pet_front_head" : shut ? "front_blink" : "front_head", shut || !idle ? null : this.gazed("front_head"));
    this.blushOn("front_head");
  }
  star(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = Math.PI / 4 * i, q = i % 2 ? r * 0.36 : r; g.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q); }
    g.closePath(); g.fill(); g.stroke();
  }
  sparkle(g) {
    const k = this.k, H = this.H;
    g.fillStyle = "#ffd94d"; g.strokeStyle = "#8a6a12"; g.lineWidth = 0.9 * k; g.lineJoin = "round";
    for (const [born, x, size] of this.stars) {
      const q = (this.clock - born) / 1.4;
      g.globalAlpha = Math.min(1, (1 - q) * 2.5);
      this.star(g, this.headX() + x * H + Math.sin(q * 4 + x * 9) * 4 * k, -this.tall() + (0.06 + Math.abs(x) * 0.35 - 0.2 * q) * H, 8 * size * k * Math.min(1, q * 6));
    }
    g.globalAlpha = 1;
  }
  zzz(g) {
    const k = this.k;
    g.fillStyle = "#fff"; g.strokeStyle = "#5c6b86"; g.lineWidth = 2.4 * k; g.lineJoin = "round";
    for (let i = 0; i < 3; i++) {
      const q = ((this.calm ? 0 : this.clock * 0.35) + i / 3 + 0.1) % 1;
      g.font = `bold ${Math.max(7, (9 + 13 * q) * k)}px Arial,sans-serif`; g.globalAlpha = Math.min(1, q * 5, (1 - q) * 3);
      const x = this.dir * ((this.pose === "bed" ? 118 : 62) + 34 * q) * k + Math.sin(q * 7) * 3 * k, y = -((this.pose === "bed" ? 118 : 95) + 75 * q) * k;
      g.strokeText("z", x, y); g.fillText("z", x, y);
    }
    g.globalAlpha = 1;
  }

  /* ---------- 손과 마우스
     그림은 클릭을 받지 않고(pointer-events: none) 문서 전체에서 듣는다. 그래서 뒤에 있는 버튼이 그대로 눌린다. */
  listen() {
    this.off = new AbortController();
    const on = (n, f, o = {}) => document.addEventListener(n, f.bind(this), { signal: this.off.signal, capture: true, ...o });
    on("mousemove", this.mouseMove); on("mousedown", this.mouseDown); on("mouseup", this.mouseUp);
    // 손짓은 포인터 신호로 읽고, 터치 신호는 막는 데만 쓴다. 처음 닿을 때 막아야 폰의 꾹 누르기(글자 선택, 메뉴)가 켜지지 않는다.
    // 안드로이드 앱 안의 화면에서는 그 동작이 한 번 켜지면 뒤로 터치가 아예 오지 않았다.
    const finger = f => e => { if (e.pointerType !== "mouse") f.call(this, e); };
    on("pointerdown", finger(this.touchStart)); on("pointermove", finger(this.touchMove));
    on("pointerup", finger(this.touchEnd));
    on("pointercancel", finger(e => { this.lastTouch = performance.now(); if (this.press && this.press.id === e.pointerId) this.cancel(); }));
    const stop = e => { if (e.cancelable && (this.skin.contains(e.target) || this.press && this.press.touch)) e.preventDefault(); };
    for (const n of ["touchstart", "touchmove", "touchend"]) on(n, stop, { passive: false });
    on("selectstart", stop);
    on("wheel", () => { this.glide = 0; }, { passive: true });
    on("click", e => { if (performance.now() < this.blockClick) { e.preventDefault(); e.stopPropagation(); this.blockClick = 0; } });
    on("contextmenu", e => { if (this.touched() || this.press && this.press.touch || this.skin.contains(e.target)) e.preventDefault(); });
    on("dragstart", e => { if (this.press) e.preventDefault(); });
    document.documentElement.addEventListener("mouseleave", () => { if (!this.press) this.cur = null; }, { signal: this.off.signal });
    addEventListener("blur", () => { if (this.press && !this.press.touch) this.cancel(); }, { signal: this.off.signal });
  }
  flag(name, v) { document.documentElement.classList.toggle("shimeji-" + name, v); }
  point(x, y) { this.cur = { x, y }; this.curT = this.clock; }
  touched() { return performance.now() - this.lastTouch < 900; }     // 터치 뒤에 따라오는 가짜 마우스 신호는 무시

  mouseDown(e) {
    if (e.target.closest("dialog") || e.button || this.touched() || !this.onBody(e.clientX, e.clientY)) return;
    const link = e.target.closest && e.target.closest(CLICKABLE);
    this.press = { kind: "wait", x: e.clientX, y: e.clientY, link };
    if (!link) e.preventDefault();               // 글자가 끌려 선택되지 않게
  }
  mouseMove(e) {
    if (this.touched()) return;
    this.point(e.clientX, e.clientY);
    const p = this.press;
    if (p && !(e.buttons & 1)) return this.mouseUp(e);
    if (p) {
      if (p.kind === "wait" && Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) >= SLOP) this.lift();
      if (p.kind === "drag") this.carry(e.clientX, e.clientY);
      return;
    }
    this.flag("over", this.onBody(e.clientX, e.clientY) && !(e.target.closest && e.target.closest(CLICKABLE)));
  }
  mouseUp() {
    const p = this.press;
    if (!p || p.touch) return;
    if (p.kind === "drag") { this.blockClick = performance.now() + 60; this.release(); }
    else { this.press = null; if (!p.link) this.talk(); }
  }

  /** 살갗 뒤에 있는 누를 수 있는 것 */
  behind(x, y) {
    const e = document.elementsFromPoint(x, y).find(n => !this.skin.contains(n));
    return e && e.closest(CLICKABLE);
  }
  touchStart(e) {
    if (e.target.closest("dialog")) return;              // 로그인 창 위에서는 손을 떼고 있는다
    const now = this.lastTouch = performance.now(), x = e.clientX, y = e.clientY;
    this.skin.classList.add("on"); this.glide = 0;
    if (this.shown && now - this.last > 600) {           // 움직임이 멎어 있으면 다시 돌린다
      cancelAnimationFrame(this.frame); this.last = now; this.frame = requestAnimationFrame(n => this.tick(n));
    }
    const old = this.press, pair = old && old.touch && now - old.seen < 500;
    this.cancel();                                       // 지난 손짓이 끝나지 않은 채 남아 있으면 정리
    if (pair) return;                                    // 두 손가락이면 아무것도 하지 않는다
    if (this.mode === "drag") this.setMode("fall");
    this.point(x, y); this.rubX = null;
    if (!this.skin.contains(e.target) && !this.onBody(x, y)) return;
    const p = this.press = { kind: "wait", touch: true, id: e.pointerId, x, y, armed: false, seen: now,
      head: this.onHead(x, y, 1.3), link: this.behind(x, y) };
    this.flag("press", true);
    p.timer = setTimeout(() => {
      if (this.press !== p || p.kind !== "wait") return;
      p.armed = true;
      try { navigator.vibrate && navigator.vibrate(10); } catch {}
    }, HOLD_MS);
  }
  touchMove(e) {
    const now = this.lastTouch = performance.now();
    const p = this.press; if (!p || !p.touch || p.id !== e.pointerId) return;
    const x = e.clientX, y = e.clientY, dx = Math.abs(x - p.x), dy = Math.abs(y - p.y);
    p.seen = now;
    if (p.kind === "wait") {
      if (p.armed) { if (dx + dy < SLOP) return; this.lift(); }
      else {
        if (dx + dy < 5) return;
        clearTimeout(p.timer);
        p.kind = p.head && (dx > dy || this.petting) ? "rub" : "pan";
        p.path = [[now, p.y]];
      }
    }
    this.point(x, y);
    if (p.kind === "drag") this.carry(x, y);
    if (p.kind === "pan") {                              // 훑은 것이면 화면을 대신 스크롤한다
      scrollBy({ top: p.path[p.path.length - 1][1] - y, behavior: "instant" });
      p.path = p.path.filter(q => now - q[0] < 100); p.path.push([now, y]);
    }
  }
  touchEnd(e) {
    const now = this.lastTouch = performance.now();
    const p = this.press; if (!p || !p.touch || p.id !== e.pointerId) return;
    clearTimeout(p.timer); this.flag("press", false);
    if (p.kind === "drag") return this.release();
    this.press = null;
    if (p.kind === "pan") {
      const q = p.path.filter(a => now - a[0] < 100), a = q[0], b = q[q.length - 1];
      if (q.length > 1 && b[0] > a[0]) this.glide = clamp((a[1] - b[1]) / (b[0] - a[0]) * 1000, -3500, 3500);
    }
    if (p.kind !== "wait") return;
    if (p.link && !p.armed) { p.link.focus({ preventScroll: true }); p.link.click(); }      // 톡 누른 것은 뒤의 버튼에 넘긴다
    else this.talk();
  }
  cancel() {
    const p = this.press; if (!p) return;
    clearTimeout(p.timer); this.flag("press", false);
    if (p.kind === "drag") { this.trail = []; this.release(); } else this.press = null;
  }
  lift() {
    this.press.kind = "drag"; this.press.armed = false; this.trail = []; this.away = 0; this.sayLeft = 0;
    this.setMode("drag"); this.flag("over", false); this.flag("hold", true);
    if (this.sayLeft <= 0 && Math.random() < 0.4) this.react("들렸을 때");
    this.emit("lift");
  }
  carry(x, y) {
    const now = performance.now();
    this.x = x; this.y = y - 14 * this.k + this.H;
    this.trail = this.trail.filter(q => now - q[0] < 120); this.trail.push([now, x, y]);
  }
  release() {
    this.press = null; this.flag("hold", false);
    const now = performance.now(), tr = this.trail.filter(q => now - q[0] < 120), a = tr[0], b = tr[tr.length - 1];
    this.vx = this.vy = 0;
    if (tr.length > 1 && b[0] - a[0] > 10) {
      const s = (b[0] - a[0]) / 1000;
      this.vx = clamp((b[1] - a[1]) / s, -1400, 1400); this.vy = clamp((b[2] - a[2]) / s, -1200, 900);
    }
    const speed = Math.hypot(this.vx, this.vy);
    this.thrown = speed > (this.W < 700 ? 500 : 700);
    this.y = Math.min(this.y, this.floor);
    if (speed < 300) {                            // 살살 내려놓았으면 발이 조금 파묻혀도 카드 위로 올려준다
      const q = this.ledges().find(l => this.x > l.l && this.x < l.r && this.y > l.y && this.y - l.y < this.H * 0.45);
      if (q) { this.y = q.y - 1; this.vx = this.vy = 0; }
    }
    this.setMode("fall");
    if (this.thrown) this.emit("throw");
  }
}

window.Shimeji = { create(options) { const p = new Pet(options || {}); p.ready = p.start(); return p; } };
})();
