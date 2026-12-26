// 세 페이지가 함께 쓰는 것: Firebase 연결, 로그인, 왼쪽 위 메뉴, 관리자 기능
import { firebaseConfig, ID_DOMAIN } from "./firebase-config.js";

export const $ = id => document.getElementById(id);
const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
/** user 로그인한 사람, profile 코드네임이 든 정보, admin 관리자인지, open 새 글을 받는지, banned 글쓰기가 막혔는지 */
export const S = { user: null, profile: null, admin: false, open: true, banned: false, waits: 0 };
export let A, F, auth, db;
const listeners = [];
/** 로그인이나 권한이 바뀔 때마다 불린다 */
export const onChange = f => { listeners.push(f); f(); };
const tell = () => { view(); listeners.forEach(f => f()); };

export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
export const day = t => (t && t.toDate ? t.toDate() : new Date()).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });
/** 두 번 눌러야 실행되는 단추 */
export function ask(text, sure, run, fail = () => {}, cls = "warn") {
  const b = el("button", cls, text); b.type = "button"; let t;
  b.onclick = async () => {
    if (!t) { b.textContent = sure; t = setTimeout(() => { t = null; b.textContent = text; }, 3000); return; }
    clearTimeout(t); t = null; b.disabled = true;
    try { await run(); b.disabled = false; b.textContent = text; } catch (e) { b.disabled = false; b.textContent = text; fail(why(e)); }
  };
  return b;
}
export function why(e) {
  return ({ "auth/invalid-credential": "아이디나 비밀번호가 맞지 않아요.", "auth/wrong-password": "아이디나 비밀번호가 맞지 않아요.", "auth/user-not-found": "아이디나 비밀번호가 맞지 않아요.",
    "auth/email-already-in-use": "이미 있는 아이디예요.", "auth/weak-password": "비밀번호를 8자 이상으로 해주세요.", "auth/too-many-requests": "여러 번 틀려서 잠시 막혔어요. 조금 뒤에 다시 해주세요.",
    "auth/network-request-failed": "인터넷 연결을 확인해 주세요.", "auth/unauthorized-domain": "Firebase에 이 사이트 주소가 등록되지 않았어요.", "auth/operation-not-allowed": "Firebase에서 이메일/비밀번호 로그인을 켜야 해요.",
    "auth/user-disabled": "사용이 중지된 계정이에요.", "permission-denied": "권한이 없어요.", "unavailable": "인터넷 연결을 확인해 주세요.", "resource-exhausted": "오늘 쓸 수 있는 양을 다 썼어요. 내일 다시 해주세요." })[e.code] || "문제가 생겼어요. 잠시 뒤에 다시 해주세요.";
}

/* ---------- 메뉴와 로그인 창 */
document.body.insertAdjacentHTML("beforeend", `
<button id="burger" type="button" aria-label="메뉴 열기"></button>
<dialog id="menu" aria-label="메뉴">
  <div class="top"><b>COSMOS</b><button class="link" type="button" id="m-close">닫기</button></div>
  <nav><a href="index.html#who">프로필</a><a href="index.html#time">시간축</a><a href="index.html#guest">별 방명록</a><a href="gallery.html">갤러리</a><a href="logs.html">로그 백업</a></nav>
  <div id="m-account" hidden><h4 id="m-me">계정</h4><button class="item" type="button" id="m-in">로그인</button><button class="item" type="button" id="m-name">코드네임 바꾸기</button><button class="item" type="button" id="m-out">로그아웃</button></div>
  <div><h4>설정</h4><button class="item" type="button" id="m-music" hidden>테마곡 재생</button><button class="item" type="button" id="m-pet">백 윤 숨기기</button><button class="item" type="button" id="m-again" hidden>처음부터 다시 보기</button></div>
  <div id="m-admin" hidden><h4>관리</h4><button class="item" type="button" id="m-wait">확인할 글<span></span></button><button class="item" type="button" id="m-open">새 글 받지 않기</button><h4>차단한 사람</h4><ul id="m-bans"></ul><p class="err" id="m-err"></p></div>
</dialog>
<dialog id="login" aria-labelledby="l-title"><form id="l-form"><h3 id="l-title">로그인</h3>
  <label>아이디<input id="l-id" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="20"></label>
  <label>비밀번호<input id="l-pw" type="password" autocomplete="current-password" required></label>
  <label>코드네임<input id="l-name" maxlength="12" autocomplete="off"></label>
  <p class="fine" id="l-note">코드네임은 글에 함께 보여요. 아이디와 다르게 정해주세요. 이메일을 받지 않아서 비밀번호를 잊으면 찾아드릴 수 없어요. 다른 곳에서 쓰는 비밀번호는 쓰지 마세요.</p>
  <p class="err" id="l-err" role="alert"></p>
  <button id="l-go" class="btn main" style="width:100%">들어가기</button>
  <div class="row" style="justify-content:space-between;margin-top:6px"><button id="l-switch" type="button">계정이 없어요</button><button id="l-close" type="button">닫기</button></div>
</form></dialog>`);
const menu = $("menu"), win = $("login"), here = location.pathname.split("/").pop() || "index.html";
const site = () => window.cosmos || {};                 // 첫 페이지가 내어주는 것: 음악, 다시 보기
for (const a of menu.querySelectorAll("nav a")) {
  const [page, hash] = a.getAttribute("href").split("#");
  if (page === here && !hash) a.setAttribute("aria-current", "page");
  if (page === here && hash) a.onclick = e => { e.preventDefault(); menu.close(); $(hash).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
}
$("burger").onclick = () => { view(); menu.showModal(); };
$("m-close").onclick = () => menu.close();
menu.onclick = e => { if (e.target === menu && e.clientX > menu.offsetWidth) menu.close(); };
$("m-in").onclick = () => { menu.close(); openLogin(); };
$("m-out").onclick = () => { menu.close(); A.signOut(auth); };
$("m-name").onclick = () => { menu.close(); rename(); };
$("m-again").onclick = () => { menu.close(); site().again(); };
$("m-music").onclick = () => { site().music(); setTimeout(view, 300); };
$("m-pet").onclick = () => {
  const p = window.pet; if (!p || !p.layer) return;
  p.shown ? p.hide() : p.show(); try { localStorage.setItem("cosmos-pet", p.shown ? "on" : "off"); } catch {} view();
};
$("m-open").onclick = () => F.setDoc(F.doc(db, "settings", "site"), { open: !S.open }).catch(e => { $("m-err").textContent = why(e); });
$("m-wait").onclick = () => { location.href = S.kind === "logs" ? "logs.html#wait" : "gallery.html#wait"; if (S.kind + ".html" === here) location.reload(); };
function view() {
  $("m-account").hidden = !auth; $("m-in").hidden = !!S.user; $("m-out").hidden = $("m-name").hidden = !S.user; $("m-name").hidden = !S.profile;
  $("m-me").textContent = S.profile ? S.profile.name + (S.admin ? " (관리자)" : "") : "계정";
  $("m-admin").hidden = !S.admin; $("m-wait").lastChild.textContent = S.waits ? S.waits + "개" : "없음"; $("m-wait").disabled = !S.waits; $("burger").classList.toggle("new", S.admin && S.waits > 0);
  $("m-open").textContent = S.open ? "새 글 받지 않기" : "다시 새 글 받기";
  $("m-again").hidden = !site().again; $("m-music").hidden = !site().music; if (site().music) $("m-music").textContent = site().playing() ? "테마곡 멈추기" : "테마곡 재생";
  $("m-pet").textContent = window.pet && !window.pet.shown ? "백 윤 부르기" : "백 윤 숨기기";
}

/* ---------- 로그인. 창 하나로 로그인, 가입, 코드네임 정하기를 모두 한다 */
let how = "in", named = null, newName = null;
function mode(m) {
  how = m; const only = m === "name";
  $("l-title").textContent = { in: "로그인", up: "계정 만들기", name: "코드네임 정하기" }[m]; $("l-go").textContent = { in: "들어가기", up: "만들기", name: "정하기" }[m];
  for (const i of ["l-id", "l-pw"]) { $(i).required = !only; $(i).closest("label").hidden = only; }
  $("l-name").required = m !== "in"; $("l-name").closest("label").hidden = m === "in"; $("l-note").hidden = m !== "up";
  $("l-switch").hidden = only; $("l-switch").textContent = m === "up" ? "이미 계정이 있어요" : "계정이 없어요";
  $("l-pw").autocomplete = m === "up" ? "new-password" : "current-password"; $("l-err").textContent = "";
}
export function openLogin() { mode("in"); win.showModal(); }
const nameOk = (name, id) => !name || name.length > 12 ? "코드네임은 1~12자예요." : name.toLowerCase() === id.toLowerCase() ? "아이디가 드러나지 않게 다른 이름으로 해주세요." : "";
/** 코드네임만 묻는다. must 면 정하지 않고 닫을 때 로그아웃된다. */
function askName(must) {
  return new Promise(ok => { mode("name"); $("l-name").value = ""; named = { ok, must }; if (!win.open) win.showModal(); });
}
$("l-switch").onclick = () => mode(how === "up" ? "in" : "up");
$("l-close").onclick = () => win.close();
win.onclose = () => { if (named && !win.open) { const n = named; named = null; if (n.must) A.signOut(auth); n.ok(null); } };
$("l-form").onsubmit = async e => {
  e.preventDefault();
  const id = $("l-id").value.trim().toLowerCase(), pw = $("l-pw").value, name = $("l-name").value.trim(), err = t => { $("l-err").textContent = t; };
  if (named) { const bad = nameOk(name, S.user.email.split("@")[0]); if (bad) return err(bad); const n = named; named = null; win.close(); return n.ok(name); }
  if (!/^[a-z0-9_]{4,20}$/.test(id)) return err("아이디는 영어 소문자, 숫자, 밑줄로 4~20자예요.");
  if (how === "up" && pw.length < 8) return err("비밀번호를 8자 이상으로 해주세요.");
  if (how === "up" && nameOk(name, id)) return err(nameOk(name, id));
  $("l-go").disabled = true; err("");
  try {
    const mail = `${id}@${ID_DOMAIN}`;
    if (how === "up") { newName = name; await A.createUserWithEmailAndPassword(auth, mail, pw); } else await A.signInWithEmailAndPassword(auth, mail, pw);
    $("l-pw").value = ""; if (!named) win.close();
  } catch (x) { newName = null; err(why(x)); }
  $("l-go").disabled = false;
};
export let problem = "";
async function changed(u) {
  Object.assign(S, { user: u, profile: null, admin: false, banned: false, waits: 0 }); problem = "";
  if (u) try {
    const ref = F.doc(db, "users", u.uid), id = u.email.split("@")[0];
    let d = await F.getDoc(ref);
    // 가입 직후면 정보를 만들고, 가입하다 끊겨 코드네임을 모르면 다시 묻는다
    if (!d.exists()) { const name = newName || await askName(true); if (S.user !== u || !name) return; await F.setDoc(ref, { id, name, createdAt: F.serverTimestamp() }); d = await F.getDoc(ref); }
    newName = null;
    const [ad, ban] = await Promise.all([F.getDoc(F.doc(db, "admins", u.uid)), F.getDoc(F.doc(db, "bans", u.uid))]);
    if (S.user !== u) return;
    S.profile = d.data(); S.admin = ad.exists(); S.banned = ban.exists();
    if (S.banned) problem = "관리자가 글쓰기를 막은 계정이에요. 읽을 수는 있어요.";
  } catch (e) { problem = why(e); }
  tell(); if (S.admin) { loadBans(); countWaits(); }
}
/** 코드네임을 바꾸고, 전에 쓴 글의 이름도 함께 바꾼다 */
async function rename() {
  const u = S.user, name = await askName(false); if (!name || !u) return;
  try {
    await F.updateDoc(F.doc(db, "users", u.uid), { name }); S.profile = { ...S.profile, name }; tell();
    for (const c of ["notes", "gallery", "logs"]) for (const d of (await F.getDocs(F.query(F.collection(db, c), F.where("uid", "==", u.uid)))).docs) await F.updateDoc(d.ref, { name });
    listeners.forEach(f => f("renamed"));
  } catch (e) { problem = why(e); tell(); }
}

/* ---------- 관리자 */
export async function loadBans() {
  if (!S.admin) return;
  const s = await F.getDocs(F.collection(db, "bans"));
  $("m-bans").replaceChildren(...(s.docs.length ? s.docs.map(d => { const li = el("li"); li.append(el("span", "", d.data().name), ask("차단 풀기", "정말 풀까요?", () => F.deleteDoc(d.ref).then(loadBans), t => { $("m-err").textContent = t; })); return li; }) : [el("li", "fine", "없어요")]));
}
export const ban = (uid, name) => F.setDoc(F.doc(db, "bans", uid), { name, at: F.serverTimestamp() }).then(loadBans);
export async function countWaits() {
  if (!S.admin) return;
  const s = await F.getDocs(F.query(F.collection(db, "waits"), F.orderBy("createdAt"), F.limit(50))).catch(() => ({ docs: [] }));
  S.waits = s.docs.length; S.kind = s.docs[0] && s.docs[0].data().kind; view();
}

/* ---------- 시작 */
try { if (localStorage.getItem("cosmos-pet") === "off") window.petOff = true; } catch {}
export const connected = (async () => {
  if (!firebaseConfig.apiKey) return false;
  let app;
  [app, A, F] = await Promise.all(["firebase-app.js", "firebase-auth.js", "firebase-firestore.js"].map(f => import(SDK + f)));
  const a = app.initializeApp(firebaseConfig); auth = A.getAuth(a); db = F.getFirestore(a);
  F.onSnapshot(F.doc(db, "settings", "site"), d => { S.open = !d.exists() || d.data().open === true; tell(); }, () => {});
  A.onAuthStateChanged(auth, changed); view();
  return true;
})();
view();
