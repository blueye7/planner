// 구글 드라이브 동기화: 플래너 내용을 드라이브의 planner.json 하나로 PC 와 아이폰이 함께 쓴다
const CLIENT_ID = "1072484704685-htureua01f4k4olki77105kfamtv375i.apps.googleusercontent.com";
const SCOPE = "https://www.googleapis.com/auth/drive.file"; // 이 앱이 만든 파일만 볼 수 있는 권한
const isPlannerKey = key => /^(day:|month:|values$)/.test(key);
let syncing = false, syncTimer;

const localData = () => Object.fromEntries(Object.keys(localStorage).filter(isPlannerKey).map(k => [k, localStorage.getItem(k)]));
const showSync = text => $("sync").textContent = text;

function savedToken() {
  const saved = JSON.parse(sessionStorage.getItem("token"));
  return saved && saved.expires > Date.now() ? saved.token : null;
}

// 구글 로그인 창을 연다. 브라우저가 창을 막지 않게 버튼을 눌렀을 때만 부른다
function requestToken() {
  return new Promise((resolve, reject) => {
    if (!window.google) return reject(new Error("구글에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요."));
    google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      prompt: "",
      callback: r => {
        if (r.error || !google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return reject(new Error("구글 드라이브 권한을 받지 못했습니다."));
        sessionStorage.setItem("token", JSON.stringify({ token: r.access_token, expires: Date.now() + (r.expires_in - 60) * 1000 }));
        resolve();
      },
      error_callback: () => reject(new Error("구글 로그인 창이 닫혔거나 열리지 않았습니다.")),
    }).requestAccessToken();
  });
}

async function drive(path, options = {}) {
  const r = await fetch("https://www.googleapis.com/" + path, { ...options, headers: { Authorization: "Bearer " + savedToken(), ...options.headers } });
  if (r.status === 401) sessionStorage.removeItem("token");
  if (!r.ok) throw new Error(`구글 드라이브 오류 (${r.status})`);
  return r;
}

async function findFile(name) {
  const query = encodeURIComponent(`name = '${name}' and trashed = false`);
  const { files } = await (await drive(`drive/v3/files?q=${query}&orderBy=createdTime&fields=files(id)`)).json();
  return files[0]?.id;
}

const readFile = async id => (await drive(`drive/v3/files/${id}?alt=media`)).text();

// id 가 없으면 새 파일을 만든다
async function writeFile(name, id, text) {
  const headers = { "Content-Type": "application/json" };
  id ||= (await (await drive("drive/v3/files", { method: "POST", headers, body: JSON.stringify({ name }) })).json()).id;
  await drive(`upload/drive/v3/files/${id}?uploadType=media`, { method: "PATCH", headers, body: text });
}

// base(지난번 동기화 때 내용)와 비교해 한쪽만 바뀐 것은 바뀐 쪽을, 양쪽이 다르게 바뀐 것은 물어서 고른다
function merge(local, remote, base) {
  const merged = { ...local };
  for (const key of Object.keys(remote)) {
    if (local[key] === remote[key]) continue;
    const localChanged = key in local && local[key] !== base[key], remoteChanged = remote[key] !== base[key];
    if (!localChanged || remoteChanged && !confirm(`${key.replace(/^\w+:/, "").replace("values", "지배가치")} 내용이 다른 기기에서도 바뀌었습니다.\n\n확인: 이 기기의 내용을 남김\n취소: 드라이브의 내용을 가져옴`)) merged[key] = remote[key];
  }
  return merged;
}

// 성경 본문은 저작권 때문에 앱에 넣지 않는다. PC 에서 고른 파일을 본인 드라이브에 올리고 다른 기기는 거기서 받는다
// 형식: { 책 코드(bible.js): [[1장 1절, 1장 2절, ...], ...] }. <소제목> 은 본문 앞에 붙고, 앞 절에 합쳐진 절은 빈 칸이다
let bibleText = {};

function useBible(text) {
  bibleText = JSON.parse(text);
  if (view === "bible") load($("date").value);
}

async function keepBible(text) {
  useBible(text);
  await (await caches.open("bible")).put("bible_text.json", new Response(text)); // localStorage 에는 너무 크다
}

async function chooseBibleFile(file) {
  try {
    await keepBible(await file.text());
    localStorage.removeItem("sync:bible");
    queueSync();
  } catch {
    alert("본문 파일을 읽지 못했습니다. bible_text.json 파일인지 확인해 주세요.");
  }
}

// "sync:bible": 이 기기의 본문이 드라이브와 같다는 표시
async function syncBible() {
  const here = Object.keys(bibleText).length > 0;
  if (here && localStorage.getItem("sync:bible")) return;
  const id = await findFile("bible_text.json");
  if (here) await writeFile("bible_text.json", id, JSON.stringify(bibleText));
  else if (id) await keepBible(await readFile(id));
  else return;
  localStorage.setItem("sync:bible", "1");
}

async function sync() {
  if (syncing) return queueSync();
  syncing = true;
  clearTimeout(syncTimer);
  showSync("동기화 중");
  try {
    const id = await findFile("planner.json"), text = id && await readFile(id), remote = text ? JSON.parse(text) : {};
    const local = localData(), merged = merge(local, remote, JSON.parse(localStorage.getItem("sync:base")) || {});
    const changed = Object.keys(merged).filter(k => merged[k] !== local[k]);
    changed.forEach(k => localStorage.setItem(k, merged[k]));
    if (changed.length) load($("date").value);
    if (Object.keys(merged).some(k => merged[k] !== remote[k])) await writeFile("planner.json", id, JSON.stringify(merged));
    localStorage.setItem("sync:base", JSON.stringify(merged));
    await syncBible();
    showSync("동기화됨");
    if (Object.entries(localData()).some(([k, v]) => v !== merged[k])) queueSync(); // 올리는 동안 고친 내용
  } catch (e) {
    showSync("동기화 필요");
    throw e;
  } finally {
    syncing = false;
  }
}

// 내용을 고치면 5초 뒤에 올린다. 구글 연결이 끊겨 있으면 버튼으로 알린다
function queueSync() {
  clearTimeout(syncTimer);
  showSync("동기화 필요");
  if (savedToken()) syncTimer = setTimeout(() => sync().catch(() => {}), 5000);
}

$("sync").onclick = async () => {
  try {
    if (!savedToken()) await requestToken();
    await sync();
  } catch (e) {
    alert(e.message);
  }
};
// 앱으로 돌아오면 최신 내용을 받고, 떠날 때는 남은 내용을 올린다
document.addEventListener("visibilitychange", () => { if (savedToken()) sync().catch(() => {}); });
// 저장해 둔 본문을 먼저 읽고, 구글에 연결되어 있으면 동기화한다
(async () => {
  const saved = await (await caches.open("bible")).match("bible_text.json");
  if (saved) useBible(await saved.text());
})().catch(() => {}).then(() => { if (savedToken()) sync().catch(() => {}); });

if (navigator.serviceWorker) navigator.serviceWorker.register("sw.js");
