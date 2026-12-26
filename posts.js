// 갤러리와 로그 백업이 함께 쓰는 코드. <body data-kind="gallery"> 면 사진만, "logs" 면 글과 그림을 섞어 올린다.
// 올린 것은 waits 에 들어가고, 관리자가 확인하면 gallery 나 logs 로 옮겨져 모두에게 보인다.
import { $, S, F, db, connected, onChange, openLogin, el, ask, why, day, ban, countWaits, problem } from "./core.js";

const kind = document.body.dataset.kind, logs = kind === "logs", PAGE = 24, MAX = 6, BIG = 880000;      // 문서 하나는 1MB까지라 그림 한 장을 그 아래로 줄인다
const SAFE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
let posts = [], waits = [], last = null, more = false, blocks = [], busy = false;
const say = t => { $("p-status").textContent = t; };
const picture = (src, alt = "") => { const i = new Image(); i.alt = alt; i.decoding = "async"; if (SAFE.test(src)) i.src = src; return i; };
/** 대화 로그에서 자주 쓰는 *행동* 표시는 기울여 보여준다 */
const words = t => { const p = el("p", "text"); t.split(/(\*[^*\n]+\*)/).forEach(s => p.append(/^\*[^*\n]+\*$/.test(s) ? el("em", "", s.slice(1, -1)) : s)); return p; };

/* ---------- 목록 */
function card(d, wait) {
  const b = el("button", "post card" + (logs ? " ledge" : "")); b.type = "button"; b.onclick = () => read(d, wait);
  if (d.thumb) { const f = el("span", "thumb"); f.append(picture(d.thumb, logs ? "" : `${d.name}의 사진`)); if (d.n > 1) f.append(el("small", "", `${d.n}장`)); b.append(f); }
  const t = el("span", "about");
  if (logs) { t.append(el("b", "", d.title)); const x = d.blocks.find(q => q.t === "text"); if (x) t.append(el("span", "peek", x.v.replace(/\*/g, "").slice(0, 160))); }
  t.append(el("span", "by", `${d.name} · ${day(d.createdAt)}`)); b.append(t);
  return b;
}
function draw() {
  $("list").replaceChildren(...posts.map(d => card(d))); $("none").hidden = posts.length > 0; $("more").hidden = !more;
  $("wait").hidden = !waits.length; $("wait-t").textContent = S.admin ? "확인을 기다리는 글" : "관리자의 확인을 기다리고 있어요"; $("waits").replaceChildren(...waits.map(d => card(d, true)));
}
const plain = d => ({ id: d.id, ...d.data() });
async function load(next) {
  const q = [F.collection(db, kind), F.orderBy("okAt", "desc")]; if (next && last) q.push(F.startAfter(last)); q.push(F.limit(PAGE));
  const s = await F.getDocs(F.query(...q)); last = s.docs[s.docs.length - 1] || last; more = s.docs.length === PAGE;
  posts = next ? [...posts, ...s.docs.map(plain)] : s.docs.map(plain); draw();
}
async function loadWaits() {
  waits = [];
  if (S.user) {
    const c = F.collection(db, "waits"), s = await F.getDocs(S.admin ? F.query(c, F.orderBy("createdAt"), F.limit(50)) : F.query(c, F.where("uid", "==", S.user.uid)));
    waits = s.docs.map(plain).filter(d => d.kind === kind);
  }
  draw(); if (S.admin) countWaits();
}

/* ---------- 읽기 */
async function read(d, wait) {
  const box = $("view-in"), body = el("div", "body"), row = el("div", "row"), note = el("p", "err");
  const pic = i => { const f = el("div", "pic"); f.append(picture(d.thumb)); F.getDoc(F.doc(db, "pics", `${d.id}_${i}`)).then(s => { if (s.exists()) f.replaceChildren(picture(s.data().data, `${d.name}의 그림 ${i + 1}`)); }).catch(e => { note.textContent = why(e); }); return f; };
  if (logs) body.append(...d.blocks.map(q => q.t === "text" ? words(q.v) : pic(q.i))); else for (let i = 0; i < d.n; i++) body.append(pic(i));
  const fail = t => { note.textContent = t; }, done = () => { $("view").close(); return Promise.all([load(), loadWaits()]); };
  if (wait && S.admin) row.append(ask("올리기", "모두에게 보일까요?", () => approve(d).then(done), fail, ""));
  if (S.user && (S.admin || d.uid === S.user.uid)) row.append(ask("지우기", "정말 지울까요?", () => remove(d, wait).then(done), fail));
  if (S.admin && d.uid !== S.user.uid) row.append(ask("작성자 차단", "정말 차단할까요?", () => ban(d.uid, d.name), fail));
  const head = el("div", "vh"), x = el("button", "link", "닫기"), who = el("p", "who"); x.type = "button"; x.onclick = () => $("view").close();
  who.append(el("b", "", logs ? d.title : d.name), el("span", "", (logs ? d.name + " · " : "") + day(d.createdAt))); head.append(who, x);
  box.replaceChildren(head, body, row, note); $("view").showModal(); $("view").scrollTop = 0;
}
$("view").onclick = e => { if (e.target === $("view")) $("view").close(); };
function approve(d) {
  const w = F.writeBatch(db), { id, ...data } = d;
  w.set(F.doc(db, kind, id), { ...data, okAt: F.serverTimestamp() }); w.delete(F.doc(db, "waits", id));
  for (let i = 0; i < d.n; i++) w.update(F.doc(db, "pics", `${id}_${i}`), { open: true });
  return w.commit();
}
function remove(d, wait) {
  const w = F.writeBatch(db); w.delete(F.doc(db, wait ? "waits" : kind, d.id)); for (let i = 0; i < d.n; i++) w.delete(F.doc(db, "pics", `${d.id}_${i}`));
  return w.commit();
}

/* ---------- 그림 줄이기 */
async function shrink(file) {
  if (!/^image\//.test(file.type)) throw Error("그림 파일만 올릴 수 있어요.");
  const url = URL.createObjectURL(file), img = new Image();
  try { await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(Error("이 그림은 열 수 없어요. JPG나 PNG로 바꿔주세요.")); img.src = url; }); } finally { URL.revokeObjectURL(url); }
  const make = (w, q) => {
    const k = Math.min(1, w / img.naturalWidth, 9000 / img.naturalHeight), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext("2d"), draw = () => g.drawImage(img, 0, 0, c.width, c.height); draw();
    let s = c.toDataURL("image/webp", q);
    if (!s.startsWith("data:image/webp")) { g.fillStyle = "#171030"; g.fillRect(0, 0, c.width, c.height); draw(); s = c.toDataURL("image/jpeg", q); }      // 사파리는 webp 로 저장하지 못한다
    return s;
  };
  let data = ""; for (const [w, q] of [[1600, .88], [1600, .78], [1300, .78], [1080, .72], [900, .66], [720, .6], [540, .55]]) { data = make(w, q); if (data.length < BIG) break; }
  if (data.length >= BIG) throw Error("그림이 너무 커요. 나눠서 올려주세요.");
  // 목록에 쓸 작은 그림. 아주 긴 캡처는 윗부분만 쓴다
  const tw = Math.min(420, img.naturalWidth), th = Math.min(img.naturalHeight / img.naturalWidth, 1.6) * tw, c = document.createElement("canvas"); c.width = tw; c.height = th;
  const g = c.getContext("2d"); g.fillStyle = "#171030"; g.fillRect(0, 0, tw, th); g.drawImage(img, 0, 0, img.naturalWidth, th / tw * img.naturalWidth, 0, 0, tw, th);
  let thumb = ""; for (const q of [.75, .6, .4]) { thumb = c.toDataURL("image/webp", q); if (!thumb.startsWith("data:image/webp")) thumb = c.toDataURL("image/jpeg", q); if (thumb.length < 90000) break; }
  return { t: "img", data, thumb };
}

/* ---------- 올리기 */
const pics = () => blocks.filter(b => b.t === "img"), filled = () => blocks.some(b => b.t === "img" || b.v.trim());
function edit() {
  $("e-list").replaceChildren(...blocks.map((b, i) => {
    const li = el("li"), row = el("div", "row"), btn = (t, f, off) => { const x = el("button", "", t); x.type = "button"; x.disabled = off; x.onclick = f; return x; };
    if (b.t === "img") li.append(picture(b.thumb, "올릴 그림"));
    else { const a = el("textarea"); a.maxLength = 5000; a.value = b.v; a.placeholder = "대화를 붙여넣거나 적어주세요"; a.setAttribute("aria-label", "글"); a.oninput = () => { b.v = a.value; }; li.append(a); }
    const move = d => { [blocks[i], blocks[i + d]] = [blocks[i + d], blocks[i]]; edit(); };
    if (blocks.length > 1) row.append(btn("위로", () => move(-1), i === 0), btn("아래로", () => move(1), i === blocks.length - 1));
    const del = btn("빼기", () => { blocks.splice(i, 1); edit(); }); del.className = "warn"; row.append(del); li.append(row); return li;
  }));
  $("e-pic").disabled = pics().length >= MAX; if (logs) $("e-text").disabled = blocks.length >= 12;
}
async function addPics(files) {
  for (const f of files) {
    if (pics().length >= MAX || blocks.length >= 12) { $("e-err").textContent = `그림은 한 번에 ${MAX}장까지예요.`; break; }
    try { $("e-err").textContent = "그림을 줄이는 중이에요."; const p = await shrink(f); if (logs && blocks.length === 1 && blocks[0].t === "text" && !blocks[0].v.trim()) blocks = []; blocks.push(p); $("e-err").textContent = ""; } catch (e) { $("e-err").textContent = e.message; }
  }
  edit();
}
$("new").onclick = () => { if (!S.user) return openLogin(); if (!blocks.length && logs) blocks = [{ t: "text", v: "" }]; edit(); $("e-err").textContent = ""; $("edit").showModal(); };
$("e-close").onclick = () => $("edit").close();                      // 쓰던 내용은 닫아도 남는다
$("e-pic").onclick = () => $("e-file").click();
$("e-file").onchange = () => { addPics([...$("e-file").files]); $("e-file").value = ""; };
if (logs) $("e-text").onclick = () => { blocks.push({ t: "text", v: "" }); edit(); $("e-list").lastChild.querySelector("textarea").focus(); };
$("edit").addEventListener("paste", e => { const f = [...e.clipboardData.files].filter(q => /^image\//.test(q.type)); if (f.length) { e.preventDefault(); addPics(f); } });
$("e-form").onsubmit = async e => {
  e.preventDefault(); const err = t => { $("e-err").textContent = t; };
  if (busy || !S.profile) return; if (!filled()) return err(logs ? "글이나 그림을 하나 이상 넣어주세요." : "사진을 골라주세요.");
  busy = true; $("e-send").disabled = true; err("올리는 중이에요.");
  try {
    const ref = F.doc(F.collection(db, "waits")), w = F.writeBatch(db), use = blocks.filter(b => b.t === "img" || b.v.trim()); let n = 0;
    const list = use.map(b => b.t === "text" ? { t: "text", v: b.v.trim() } : { t: "img", i: n++ }), im = use.filter(b => b.t === "img");
    const d = { kind, uid: S.user.uid, name: S.profile.name, title: logs ? $("e-title").value.trim() : "", blocks: logs ? list : [], n, thumb: im.length ? im[0].thumb : "", createdAt: F.serverTimestamp() };
    w.set(ref, d); w.update(F.doc(db, "users", S.user.uid), { lastAt: F.serverTimestamp() });
    im.forEach((b, i) => w.set(F.doc(db, "pics", `${ref.id}_${i}`), { uid: S.user.uid, data: b.data, open: false }));
    await w.commit();
    if (S.admin) { const s = await F.getDoc(ref); await approve(plain(s)); }      // 관리자의 글은 확인 없이 바로 올린다
    blocks = []; if (logs) $("e-title").value = ""; $("edit").close(); say(S.admin ? "올렸어요." : "잘 받았어요. 관리자가 확인하면 모두에게 보여요."); await Promise.all([load(), loadWaits()]);
  } catch (x) { err(x.code === "permission-denied" ? "글은 30초에 하나씩 올릴 수 있어요. 잠시 뒤에 다시 해주세요." : why(x)); }
  busy = false; $("e-send").disabled = false;
};

/* ---------- 시작 */
const pet = window.pet = Shimeji.create({ ledges: ".ledge", wait: localOff() });
function localOff() { try { return localStorage.getItem("cosmos-pet") === "off"; } catch { return false; } }
pet.ready.catch(() => {});
connected.then(ok => {
  if (!ok) return say("아직 준비 중이에요.");
  $("new").hidden = false;
  onChange(async how => { $("new").disabled = S.user && (!S.profile || S.banned || !S.open); $("new").textContent = S.user ? "올리기" : "로그인하고 올리기"; if (problem) say(problem); else if (!S.open) say("지금은 새 글을 받지 않아요."); if (how === "renamed") load().catch(() => {}); });
  let who; onChange(() => { const k = S.user ? S.user.uid + S.admin + !!S.profile : ""; if (k !== who) { if (who) blocks = [];      // 쓰던 내용이 다른 계정으로 넘어가지 않게 한다
    who = k; loadWaits().catch(e => say(why(e))); } });
  return load().then(() => { if (location.hash === "#wait") setTimeout(() => $("wait").scrollIntoView(), 800); });
}).catch(e => say(e.code === "permission-denied" ? "Firestore 규칙이 아직 게시되지 않았어요. 콘솔의 규칙 탭을 확인해 주세요." : "연결하지 못했어요. 새로고침해 주세요."));
