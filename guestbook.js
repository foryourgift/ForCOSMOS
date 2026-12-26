// 별 방명록: 글 하나가 별 하나
import { $, S, F, db, connected, onChange, openLogin, el, ask, why, day, ban, problem } from "./core.js";

const COLORS = { white: "#f1ecff", gold: "#ffd23f", violet: "#c39bff", blue: "#8fb4ff" };
const PAGE = 60;
let notes = [], picked = null, limit = PAGE, stop = null, color = "white", fresh = null;
const status = t => { $("g-status").textContent = t; };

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
function pick(id) { picked = picked === id ? null : id; drawStars(); showNote(); }
function showNote() {
  const i = notes.findIndex(n => n.id === picked), n = notes[i], card = $("g-note");
  card.hidden = !n; if (!n) return;
  const head = el("p", "who"); head.append(el("b", "", n.name), el("span", "", day(n.createdAt)));
  const row = el("div", "row");
  const move = (t, d) => { const b = el("button", "", t); b.type = "button"; b.disabled = !notes[i + d]; b.onclick = () => pick(notes[i + d].id); return b; };
  const shut = el("button", "", "닫기"); shut.type = "button"; shut.onclick = () => pick(n.id);
  row.append(move("이전 별", 1), move("다음 별", -1), shut);
  if (S.user && (S.admin || n.uid === S.user.uid)) row.append(ask("별 지우기", "정말 지울까요?", () => F.deleteDoc(F.doc(db, "notes", n.id)), status));
  if (S.admin && n.uid !== S.user.uid) row.append(ask("작성자 차단", "정말 차단할까요?", () => ban(n.uid, n.name), status));
  card.replaceChildren(head, el("p", "text", n.text), row);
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
const count = () => { $("g-count").textContent = `${$("g-text").value.length}/200`; };
$("g-form").onsubmit = async e => {
  e.preventDefault();
  const text = $("g-text").value.trim(); if (!text || !S.profile) return;
  $("g-send").disabled = true; status("");
  try {
    // 글과 마지막 작성 시각을 한 번에 저장한다. 규칙이 이 시각을 보고 30초 간격을 지킨다.
    const w = F.writeBatch(db), ref = F.doc(F.collection(db, "notes"));
    w.set(ref, { uid: S.user.uid, name: S.profile.name, text, color, createdAt: F.serverTimestamp() });
    w.update(F.doc(db, "users", S.user.uid), { lastAt: F.serverTimestamp() });
    fresh = ref.id; picked = null;
    await w.commit();
    $("g-text").value = ""; count(); status("별이 떠올랐어요.");
  } catch (err) { fresh = null; status(err.code === "permission-denied" ? "글은 30초에 하나씩 올릴 수 있어요. 잠시 뒤에 다시 해주세요." : why(err)); }
  $("g-send").disabled = false;
};
$("g-text").oninput = count;
for (const b of document.querySelectorAll("#g-colors button")) b.onclick = () => { color = b.dataset.c; for (const o of document.querySelectorAll("#g-colors button")) o.setAttribute("aria-pressed", o === b); };
$("g-in").onclick = openLogin;
$("g-more").onclick = () => { limit += PAGE; watch(); };

connected.then(ok => {
  if (!ok) return status("방명록은 아직 준비 중이에요.");
  let was;
  onChange(() => {
    $("g-in").hidden = !!S.user; $("g-form").hidden = !S.profile || S.banned || !S.open; $("g-closed").hidden = S.open;
    $("g-me").textContent = S.profile ? S.profile.name + (S.admin ? " (관리자)" : "") : "";
    if (was !== S.user || problem) status(problem); was = S.user; showNote();
  });
  watch();
  let w = innerWidth; addEventListener("resize", () => { if (innerWidth !== w) { w = innerWidth; drawStars(); } });
}).catch(() => status("방명록에 연결하지 못했어요. 새로고침해 주세요."));
