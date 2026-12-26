// 별 방명록: 글 하나가 별 하나. 로그인, 글쓰기, 관리자 기능을 맡는다.
import { firebaseConfig, ID_DOMAIN } from "./firebase-config.js";

const $ = id => document.getElementById(id);
const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
const COLORS = { white: "#f1ecff", gold: "#ffd23f", violet: "#c39bff", blue: "#8fb4ff" };
const PAGE = 60;
let A, F, auth, db;                              // Firebase 모듈과 연결
let user = null, profile = null, admin = false, open = true, banned = false;
let notes = [], picked = null, limit = PAGE, stop = null, signup = false, color = "white", fresh = null;

const status = t => { $("g-status").textContent = t; };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

/* ---------- 별 */
/** 글마다 정해진 흔들림. 같은 글은 언제나 같은 자리에 뜬다. */
function jitter(id, n) { let h = 2166136261 ^ n; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; }
function drawStars() {
  const box = $("g-sky"), cols = box.clientWidth < 600 ? 5 : 12, list = [...notes].reverse(), rows = Math.max(3, Math.ceil(list.length / cols));
  box.style.height = rows * 66 + "px";
  // 순서대로 칸을 채우면 줄이 보이므로, 칸 번호를 건너뛰며 흩어 놓는다
  const cells = rows * cols, gcd = (a, b) => b ? gcd(b, a % b) : a;
  let step = Math.round(cells * .382); while (gcd(step, cells) > 1) step++;
  box.replaceChildren(...list.map((n, i) => {
    const c = (i * step + 5) % cells, b = el("button"), size = 15 + jitter(n.id, 3) * 11;
    b.type = "button"; b.style.cssText = `left:${(c % cols + .22 + jitter(n.id, 1) * .56) / cols * 100}%;top:${(Math.floor(c / cols) + .25 + jitter(n.id, 2) * .5) / rows * 100}%;--s:${size}px;--c:${COLORS[n.color] || COLORS.white}`;
    b.setAttribute("aria-label", `${n.name}의 별`); b.setAttribute("aria-pressed", picked === n.id);
    if (n.id === fresh) b.className = "born";
    b.onclick = () => pick(n.id);
    return b;
  }));
  box.classList.toggle("empty", !list.length);
  $("g-more").hidden = notes.length < limit;
}
/** 별을 누르면 글이 열리고, 같은 별을 다시 누르면 닫힌다 */
function pick(id) {
  picked = picked === id ? null : id; drawStars(); showNote();
}
function showNote() {
  const i = notes.findIndex(n => n.id === picked), n = notes[i], card = $("g-note");
  card.hidden = !n; if (!n) return;
  const when = n.createdAt && n.createdAt.toDate ? n.createdAt.toDate() : new Date();
  const head = el("p", "who"); head.append(el("b", "", n.name), el("span", "", when.toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" })));
  const row = el("div", "row");
  const move = (t, d) => { const b = el("button", "", t); b.type = "button"; b.disabled = !notes[i + d]; b.onclick = () => pick(notes[i + d].id); return b; };
  const shut = el("button", "", "닫기"); shut.type = "button"; shut.onclick = () => pick(n.id);
  row.append(move("이전 별", 1), move("다음 별", -1), shut);
  if (user && (admin || n.uid === user.uid)) row.append(ask("별 지우기", "정말 지울까요?", () => F.deleteDoc(F.doc(db, "notes", n.id))));
  if (admin && n.uid !== user.uid) row.append(ask("작성자 차단", "정말 차단할까요?", () => F.setDoc(F.doc(db, "bans", n.uid), { name: n.name, at: F.serverTimestamp() }).then(loadBans)));
  card.replaceChildren(head, el("p", "text", n.text), row);
}
/** 두 번 눌러야 실행되는 버튼 */
function ask(text, sure, run) {
  const b = el("button", "warn", text); b.type = "button"; let t;
  b.onclick = async () => {
    if (!t) { b.textContent = sure; t = setTimeout(() => { t = null; b.textContent = text; }, 3000); return; }
    clearTimeout(t); t = null; b.disabled = true;
    try { await run(); } catch (e) { b.disabled = false; b.textContent = text; status(why(e)); }
  };
  return b;
}
function watch() {
  if (stop) stop();
  stop = F.onSnapshot(F.query(F.collection(db, "notes"), F.orderBy("createdAt", "desc"), F.limit(limit)), s => {
    notes = s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    if (!notes.some(n => n.id === picked)) picked = null;      // 누르기 전에는 아무 글도 열지 않는다
    drawStars(); showNote();
  }, e => status(e.code === "permission-denied" ? "Firestore 규칙이 아직 게시되지 않았어요. 콘솔의 규칙 탭을 확인해 주세요." : why(e)));
}

/* ---------- 글쓰기 */
async function send(e) {
  e.preventDefault();
  const text = $("g-text").value.trim(); if (!text || !user) return;
  if (!profile) return status("코드네임을 불러오지 못했어요. 새로고침한 뒤 다시 해주세요.");
  $("g-send").disabled = true; status("");
  try {
    // 글과 마지막 작성 시각을 한 번에 저장한다. 규칙이 이 시각을 보고 30초 간격을 지킨다.
    const w = F.writeBatch(db), ref = F.doc(F.collection(db, "notes"));
    w.set(ref, { uid: user.uid, name: profile.name, text, color, createdAt: F.serverTimestamp() });
    w.update(F.doc(db, "users", user.uid), { lastAt: F.serverTimestamp() });
    fresh = ref.id; picked = null;
    await w.commit();
    $("g-text").value = ""; count(); status("별이 떠올랐어요.");
  } catch (err) { fresh = null; status(err.code === "permission-denied" ? "별은 30초에 하나씩 띄울 수 있어요. 잠시 뒤에 다시 해주세요." : why(err)); }
  $("g-send").disabled = false;
}
const count = () => { $("g-count").textContent = `${$("g-text").value.length}/200`; };

/* ---------- 로그인 */
function why(e) {
  return ({ "auth/invalid-credential": "아이디나 비밀번호가 맞지 않아요.", "auth/wrong-password": "아이디나 비밀번호가 맞지 않아요.", "auth/user-not-found": "아이디나 비밀번호가 맞지 않아요.",
    "auth/email-already-in-use": "이미 있는 아이디예요.", "auth/weak-password": "비밀번호를 8자 이상으로 해주세요.", "auth/too-many-requests": "여러 번 틀려서 잠시 막혔어요. 조금 뒤에 다시 해주세요.",
    "auth/network-request-failed": "인터넷 연결을 확인해 주세요.", "auth/unauthorized-domain": "Firebase에 이 사이트 주소가 등록되지 않았어요.", "auth/operation-not-allowed": "Firebase에서 이메일/비밀번호 로그인을 켜야 해요.",
    "auth/user-disabled": "사용이 중지된 계정이에요.", "permission-denied": "권한이 없어요.", "unavailable": "인터넷 연결을 확인해 주세요." })[e.code] || "문제가 생겼어요. 잠시 뒤에 다시 해주세요.";
}
function mode(s) {
  signup = s; $("l-title").textContent = s ? "계정 만들기" : "로그인"; $("l-go").textContent = s ? "만들기" : "들어가기";
  $("l-switch").textContent = s ? "이미 계정이 있어요" : "계정이 없어요"; $("l-namebox").hidden = $("l-note").hidden = !s; $("l-name").required = s;
  $("l-pw").autocomplete = s ? "new-password" : "current-password"; $("l-err").textContent = "";
}
async function login(e) {
  e.preventDefault();
  const id = $("l-id").value.trim().toLowerCase(), pw = $("l-pw").value, name = $("l-name").value.trim(), err = t => { $("l-err").textContent = t; };
  if (named) return name && name.length <= 12 ? named(name) : err("코드네임은 1~12자예요.");
  if (!/^[a-z0-9_]{4,20}$/.test(id)) return err("아이디는 영어 소문자, 숫자, 밑줄로 4~20자예요.");
  if (signup && pw.length < 8) return err("비밀번호를 8자 이상으로 해주세요.");
  if (signup && (!name || name.length > 12)) return err("코드네임은 1~12자예요.");
  $("l-go").disabled = true; err("");
  try {
    const mail = `${id}@${ID_DOMAIN}`;
    if (signup) { newName = name; await A.createUserWithEmailAndPassword(auth, mail, pw); } else await A.signInWithEmailAndPassword(auth, mail, pw);
    $("l-pw").value = ""; if (!named) $("login").close();
  } catch (x) { newName = null; err(why(x)); }
  $("l-go").disabled = false;
}
let newName = null, named = null;
/** 계정은 있는데 코드네임이 저장되지 않은 사람에게 코드네임만 묻는다 */
function askName() {
  return new Promise(ok => {
    mode(true); $("l-title").textContent = "코드네임 정하기"; $("l-go").textContent = "정하기";
    for (const i of ["l-id", "l-pw"]) { $(i).required = false; $(i).closest("label").hidden = true; }
    $("l-note").hidden = $("l-switch").hidden = true; $("l-name").value = "";
    named = name => { named = null; for (const i of ["l-id", "l-pw"]) { $(i).required = true; $(i).closest("label").hidden = false; } $("l-switch").hidden = false; $("login").close(); ok(name); };
    if (!$("login").open) $("login").showModal();
  });
}
async function changed(u) {
  user = u; profile = null; admin = banned = false;
  if (u) try {
    const ref = F.doc(db, "users", u.uid), id = u.email.split("@")[0];
    let d = await F.getDoc(ref);
    // 가입 직후면 정보를 만들고, 가입하다 끊겨 코드네임을 모르면 다시 묻는다
    if (!d.exists()) { const name = newName || await askName(); if (user !== u) return; await F.setDoc(ref, { id, name, createdAt: F.serverTimestamp() }); d = await F.getDoc(ref); }
    newName = null; if (user !== u) return;
    profile = d.data(); admin = (await F.getDoc(F.doc(db, "admins", u.uid))).exists();
    banned = (await F.getDoc(F.doc(db, "bans", u.uid))).exists(); if (banned) status("관리자가 글쓰기를 막은 계정이에요. 별을 읽을 수는 있어요.");
  } catch (e) { status(why(e)); }
  view(); showNote(); if (admin) loadBans();
}
function view() {
  $("g-in").hidden = !!user; $("g-out").hidden = !user; $("g-form").hidden = !user || banned || !open; $("g-admin").hidden = !admin;
  $("g-me").textContent = profile ? profile.name + (admin ? " (관리자)" : "") : "";
  $("g-closed").hidden = open; $("g-toggle").textContent = open ? "방명록 닫기" : "방명록 열기";
}

/* ---------- 관리자 */
async function loadBans() {
  if (!admin) return;
  const s = await F.getDocs(F.collection(db, "bans")), box = $("g-bans");
  box.replaceChildren(...(s.docs.length ? s.docs.map(d => { const li = el("li", "", d.data().name + " "); li.append(ask("차단 풀기", "정말 풀까요?", () => F.deleteDoc(d.ref).then(loadBans))); return li; }) : [el("li", "", "차단한 사람이 없어요.")]));
}

/* ---------- 시작 */
async function start() {
  if (!firebaseConfig.apiKey) return status("방명록은 아직 준비 중이에요.");
  let app;
  [app, A, F] = await Promise.all(["firebase-app.js", "firebase-auth.js", "firebase-firestore.js"].map(f => import(SDK + f)));
  const a = app.initializeApp(firebaseConfig); auth = A.getAuth(a); db = F.getFirestore(a);
  $("g-in").hidden = false; status("");
  $("g-in").onclick = () => { mode(false); $("login").showModal(); };
  $("g-out").onclick = () => A.signOut(auth);
  $("l-form").onsubmit = login; $("l-switch").onclick = () => mode(!signup); $("l-close").onclick = () => $("login").close();
  $("login").onclose = () => { if (named && !$("login").open) { named = null; A.signOut(auth).then(() => location.reload()); } };
  $("g-form").onsubmit = send; $("g-text").oninput = count;
  $("g-more").onclick = () => { limit += PAGE; watch(); };
  $("g-toggle").onclick = () => F.setDoc(F.doc(db, "settings", "site"), { open: !open }).catch(e => status(why(e)));
  for (const b of document.querySelectorAll("#g-colors button")) b.onclick = () => { color = b.dataset.c; for (const o of document.querySelectorAll("#g-colors button")) o.setAttribute("aria-pressed", o === b); };
  F.onSnapshot(F.doc(db, "settings", "site"), d => { open = !d.exists() || d.data().open === true; view(); }, () => {});
  A.onAuthStateChanged(auth, changed);
  watch();
  let w = innerWidth; addEventListener("resize", () => { if (innerWidth !== w) { w = innerWidth; drawStars(); } });
}
start().catch(() => status("방명록에 연결하지 못했어요. 새로고침해 주세요."));
