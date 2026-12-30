// 하루 데이터: localStorage["day:YYYY-MM-DD"] = { tasks: [{ priority, text, status }], schedule: { 시각: 내용 }, memo, note, read: { 읽은 장: true } }
// 월간 데이터: localStorage["month:YYYY-MM"] = { days: { 일: 내용 }, note }
// 가치 데이터: localStorage["values"] = { values, vision, mission, dreams }
const MARK = { 예정: "", 완료: "\u2713", 연기: "\u2192", 취소: "\u00d7", 위임: "\u2713", 진행: "\u25cf" };
const STATUS = Object.keys(MARK);
const PHONE = matchMedia("(max-width: 600px)");
const TASK_ROWS = 22;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const $ = id => document.getElementById(id);
let day, month, values, view = "day", face = 0; // face: 지배가치에서 펼친 면(0, 1)

// toISOString 은 UTC 라서 한국 아침에는 어제 날짜가 된다
const format = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
const store = (key, value) => { localStorage.setItem(key, JSON.stringify(value)); queueSync(); }; // queueSync: sync.js
const save = () => store("day:" + $("date").value, day);
const saveMonth = () => store("month:" + $("date").value.slice(0, 7), month);
const lunarFormat = new Intl.DateTimeFormat("ko-u-ca-dangi", { month: "numeric", day: "numeric" });
const lunar = d => lunarFormat.formatToParts(d).filter(p => p.type !== "literal").map(p => p.value).join(".");
const dayOfYear = d => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(d.getFullYear(), 0, 0)) / 864e5);

function element(tag, className, text) {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
}

// 선거일과 임시공휴일은 계산할 수 없어 직접 적는다
const EXTRA_HOLIDAYS = { "2026-06-03": "지방선거", "2028-04-12": "국회의원선거" };
const holidayCache = {};

// { "YYYY-MM-DD": 이름 }. 대체공휴일은 현행 규정으로 계산한다
function holidays(y) {
  if (holidayCache[y]) return holidayCache[y];
  const days = holidayCache[y] = {}, moved = [];
  // substitute: 이 요일이거나 다른 공휴일과 겹치면 대체공휴일이 생긴다
  const add = (m, n, name, substitute) => {
    const d = new Date(y, m - 1, n), key = format(d);
    if (substitute && (days[key] || substitute.includes(d.getDay()))) moved.push(d);
    days[key] = days[key] ? days[key] + ", " + name : name;
  };
  const weekend = [0, 6];
  for (let d = new Date(y, 0, 1); d.getFullYear() === y; d.setDate(d.getDate() + 1)) {
    const [m, n, moon] = [d.getMonth() + 1, d.getDate(), lunar(d)];
    if (moon === "4.8") add(m, n, "부처님오신날", weekend);
    const name = { "1.1": "설날", "8.15": "추석" }[moon];
    if (name) [-1, 0, 1].forEach(i => add(m, n + i, i ? name + " 연휴" : name, [0]));
  }
  add(1, 1, "신정");
  add(3, 1, "삼일절", weekend);
  if (y >= 2026) add(5, 1, "노동절", weekend);
  add(5, 5, "어린이날", weekend);
  add(6, 6, "현충일");
  if (y >= 2026) add(7, 17, "제헌절", weekend);
  add(8, 15, "광복절", weekend);
  add(10, 3, "개천절", weekend);
  add(10, 9, "한글날", weekend);
  add(12, 25, "성탄절", weekend);
  for (const key in EXTRA_HOLIDAYS) if (key.startsWith(y + "-")) days[key] = EXTRA_HOLIDAYS[key];
  for (const d of moved.sort((a, b) => a - b)) {
    do d.setDate(d.getDate() + 1); while (days[format(d)] || weekend.includes(d.getDay()));
    days[format(d)] = "대체공휴일";
  }
  return days;
}

const holiday = d => holidays(d.getFullYear())[format(d)] || "";
const dateColor = d => holiday(d) || d.getDay() === 0 ? " sun" : d.getDay() === 6 ? " sat" : "";

const CHAPTERS = BIBLE.flatMap(([book, abbr, code, counts]) => counts.map((verses, i) => ({ book, abbr, code, chapter: i + 1, verses })));

// 읽기표에서 그날의 칸("창 1-4", "돌아보기")을 찾는다. 일요일과 읽기표 앞뒤의 날은 ""
function planOf(date) {
  const start = new Date(date.getFullYear(), 0, 1);
  start.setDate(1 + (8 - start.getDay()) % 7); // 1월 첫째 월요일
  const n = dayOfYear(date) - dayOfYear(start);
  return READING_PLAN[Math.floor(n / 7)]?.[n % 7] || "";
}

// "창 1-4", "욜 1-암 3", "계 1" 을 장 목록으로 바꾼다
function chaptersOf(plan) {
  const [, abbr, first, lastAbbr, last] = plan.match(/^(\S+) (\d+)(?:-(?:(\S+) )?(\d+))?$/);
  const find = (book, chapter) => CHAPTERS.findIndex(c => c.abbr === book && c.chapter === Number(chapter));
  return CHAPTERS.slice(find(abbr, first), find(lastAbbr || abbr, last || first) + 1);
}

const unit = c => c.book === "시편" ? "편" : "장";

function renderBible(date) {
  const plan = planOf(date);
  if (!plan || plan === "돌아보기") {
    $("chapters").replaceChildren(element("p", "", plan ? "돌아보기: 그동안 읽지 못한 본문을 읽는 기간입니다." : "오늘은 정해진 읽기가 없습니다."));
    return renderText();
  }
  const chapters = chaptersOf(plan), key = c => c.abbr + c.chapter;
  if (day.read === true) day.read = Object.fromEntries(chapters.map(c => [key(c), true])); // 하루에 하나만 체크하던 이전 데이터
  const rows = chapters.map(c => {
    const row = element("div", "chapter", ""), check = element("input", "", ""), open = element("button", "", `${c.book} ${c.chapter}${unit(c)}`);
    check.type = "checkbox";
    check.checked = Boolean(day.read?.[key(c)]);
    check.setAttribute("aria-label", `${c.book} ${c.chapter}${unit(c)} 읽음`);
    check.onchange = () => { day.read = { ...day.read, [key(c)]: check.checked }; save(); };
    open.append(element("small", "", `1-${c.verses}절`));
    open.onclick = () => {
      select(row, c);
      if (matchMedia("(max-width: 1000px)").matches) $("textTitle").closest("article").scrollIntoView({ behavior: PHONE.matches ? "smooth" : "auto" }); // 본문 쪽으로 넘긴다
    };
    row.append(check, open);
    return row;
  });
  const select = (row, c) => {
    rows.forEach(r => r.classList.toggle("selected", r === row));
    renderText(c);
  };
  $("chapters").replaceChildren(...rows);
  select(rows[0], chapters[0]);
}

function renderText(c) {
  $("textTitle").textContent = c ? `${c.book} ${c.chapter}${unit(c)}` : "";
  const verses = c && bibleText[c.code]?.[c.chapter - 1];
  if (verses) {
    $("text").replaceChildren(...verses.flatMap((verse, i) => {
      let last = i;
      while (verses[last + 1] === "") last++; // 앞 절에 합쳐진 절
      let label = last > i ? `${i + 1}-${last + 1}` : i + 1;
      return verse.split(/<(.*?)>/).map((part, k) => {
        if (!part.trim()) return "";
        if (k % 2) return element("h3", "", part);
        const p = element("p", "", "");
        p.append(element("b", "", label), part.trim());
        label = "";
        return p;
      });
    }));
  } else if (c) {
    const link = element("a", "", "대한성서공회에서 읽기"), file = element("input", "", "");
    link.href = `https://www.bskorea.or.kr/bible/korbibReadpage.php?version=GAE&book=${c.code}&chap=${c.chapter}`;
    link.target = "_blank";
    link.rel = "noopener";
    file.type = "file";
    file.accept = ".json";
    file.setAttribute("aria-label", "본문 파일 고르기");
    file.onchange = () => chooseBibleFile(file.files[0]); // sync.js
    $("text").replaceChildren(
      element("p", "", "이 기기에 본문이 없습니다. 드라이브에 올려 두었으면 동기화를 눌러 받습니다."),
      element("p", "", "처음 한 번은 PC에서 bible_text.json 파일을 골라 넣습니다."), file, link);
  } else $("text").replaceChildren();
  $("text").closest("article").scrollTop = 0;
  showPage(0);
}

let page = 0;
function showPage(n) {
  const box = $("text"), step = box.getBoundingClientRect().width + 24; // 24: 단 사이 간격(style.css)
  const pages = Math.max(1, Math.round((box.scrollWidth + 24) / step));
  page = Math.min(Math.max(n, 0), pages - 1);
  box.scrollLeft = page * step;
  $("pager").style.visibility = pages > 1 ? "visible" : "hidden";
  $("textPage").textContent = `${page + 1} / ${pages}`;
  $("textPrev").disabled = page === 0;
  $("textNext").disabled = page === pages - 1;
}

function load(date) {
  $("date").value = date;
  day = { tasks: [], schedule: {}, memo: "", note: "", ...JSON.parse(localStorage.getItem("day:" + date)) };
  renderHeader(new Date(date + "T00:00"));
  renderTasks();
  document.querySelectorAll(".slot input").forEach(input => input.value = day.schedule[input.name] || "");
  $("memo").value = day.memo;
  $("note").value = day.note;
  renderMonth(new Date(date + "T00:00"));
  values = JSON.parse(localStorage.getItem("values")) || {};
  document.querySelectorAll("#values textarea").forEach(t => t.value = values[t.name] || "");
  if (view === "years") renderYears(new Date(date + "T00:00").getFullYear());
  if (view === "bible") renderBible(new Date(date + "T00:00"));
}

// 작년, 올해 / 내년, 후년
function renderYears(year) {
  const pages = $("years").children;
  pages[0].replaceChildren(yearBlock(year - 1), yearBlock(year));
  pages[1].replaceChildren(yearBlock(year + 1), yearBlock(year + 2));
  pages[0].lastChild.classList.add("current");
}

function yearBlock(y) {
  const block = element("section", "yearBlock", ""), grid = element("div", "yearGrid", "");
  for (let i = 0; i < 4; i++) {
    const week = element("div", "week", "");
    week.append(...[..."일월화수목금토"].map((w, j) => element("span", j === 0 ? "sun" : j === 6 ? "sat" : "", w)));
    grid.append(week);
  }
  MONTHS.forEach((name, m) => {
    const box = element("div", "miniMonth", ""), title = element("button", "name", name);
    title.onclick = () => { load(format(new Date(y, m, 1))); show("month"); };
    const cells = Array.from({ length: 35 }, () => element("span", "", ""));
    const first = new Date(y, m, 1).getDay();
    for (let i = 1; i <= new Date(y, m + 1, 0).getDate(); i++) {
      const date = new Date(y, m, i), b = element("button", dateColor(date), i);
      b.title = holiday(date);
      b.onclick = () => { load(format(date)); show("day"); };
      cells[(first + i - 1) % 35] = b;
    }
    box.append(title, ...cells);
    grid.append(box);
  });
  block.append(element("h1", "", y), grid);
  return block;
}

function show(name) {
  view = name;
  document.querySelectorAll("main").forEach(m => m.hidden = m.id !== view);
  document.body.className = view === "values" ? "undated" : ""; // 날짜가 없는 페이지에서는 날짜 메뉴를 숨긴다
  document.body.dataset.view = view;
  [...$("values").children].forEach((page, i) => page.hidden = i >> 1 !== face);
  $("prev").disabled = view === "values" && face === 0;
  $("next").disabled = view === "values" && face === 1;
  if (view === "years") renderYears(Number($("date").value.slice(0, 4)));
  if (view === "bible") renderBible(new Date($("date").value + "T00:00"));
  document.querySelectorAll("#views button").forEach(b => b.className = b.dataset.view === view ? "selected" : "");
  showDots();
}

// 휴대폰에서 지금 몇 번째 쪽인지 점으로 보여 준다
function showDots() {
  const main = $(view), now = Math.round(main.scrollLeft / main.clientWidth);
  $("dots").replaceChildren(...[...main.children].map((_, i) => element("span", i === now ? "selected" : "", "")));
}

function renderMonth(d) {
  const [y, m] = [d.getFullYear(), d.getMonth()];
  month = { days: {}, note: "", ...JSON.parse(localStorage.getItem("month:" + format(d).slice(0, 7))) };
  document.querySelectorAll(".monthNo").forEach(e => e.textContent = m + 1);
  document.querySelectorAll(".monthName").forEach(e => e.textContent = MONTHS[m]);
  document.querySelectorAll(".year").forEach(e => e.textContent = y + "년");
  [...$("months").children].forEach((b, i) => b.className = i === m ? "selected" : "");

  const cells = Array.from({ length: 35 }, (_, i) => element("div", "cell", ""));
  const first = new Date(y, m, 1).getDay();
  for (let i = 1; i <= new Date(y, m + 1, 0).getDate(); i++) {
    const date = new Date(y, m, i), moon = lunar(date);
    const top = element("div", "date" + dateColor(date), "");
    const open = element("button", "", i);
    open.title = "일간계획 열기";
    open.onclick = () => { load(format(date)); show("day"); };
    top.append(open, holiday(date), /\.(1|15)$/.test(moon) ? `(음${moon})` : "");
    const text = element("textarea", "", "");
    text.value = month.days[i] || "";
    text.setAttribute("aria-label", `${m + 1}월 ${i}일 계획`);
    text.oninput = () => { month.days[i] = text.value; saveMonth(); };
    cells[(first + i - 1) % 35].append(top, text); // 여섯째 주는 속지처럼 첫 주의 빈칸에 넣는다
  }
  const note = element("textarea", "", "");
  note.id = "monthNote";
  note.value = month.note;
  note.setAttribute("aria-label", "월간 Note");
  note.oninput = () => { month.note = note.value; saveMonth(); };
  const heads = WEEKDAYS.map((w, i) => element("div", "head" + (i === 0 ? " sun" : i === 6 ? " sat" : ""), w));
  $("monthLeft").replaceChildren(...heads.slice(0, 4), ...cells.filter((_, i) => i % 7 < 4));
  $("monthRight").replaceChildren(...heads.slice(4), element("div", "head", "Note"), ...cells.filter((_, i) => i % 7 > 3), note);
}

function renderHeader(d) {
  const [y, m, n] = [d.getFullYear(), d.getMonth(), d.getDate()];
  const fill = (selector, text) => document.querySelectorAll(selector).forEach(e => e.textContent = text);
  fill(".day", n);
  fill(".weekday", "일월화수목금토"[d.getDay()] + "요일");
  fill(".month", `${y}년 ${m + 1}월`);
  fill(".lunar", `${holiday(d)} (음${lunar(d)})`);
  // ISO 주 번호: 그 주의 목요일이 속한 해를 기준으로 센다
  const thursday = new Date(y, m, n + 4 - (d.getDay() || 7));
  fill(".count", `${dayOfYear(d)}일째 / ${dayOfYear(new Date(y, 11, 31)) - dayOfYear(d)}일 남음 / ${Math.ceil(dayOfYear(thursday) / 7)}주`);

  const [quote, author] = QUOTES[(dayOfYear(d) - 1) % QUOTES.length];
  fill(".quote", `${quote}\n- ${author}`);

  document.querySelectorAll(".calendar").forEach(calendar => {
    const cells = [..."일월화수목금토"].map(w => element("span", "", w));
    for (let i = new Date(y, m, 1).getDay(); i > 0; i--) cells.push(element("span", "", ""));
    for (let i = 1; i <= new Date(y, m + 1, 0).getDate(); i++) {
      const b = element("button", i === n ? "selected" : holiday(new Date(y, m, i)) ? "holiday" : "", i);
      b.onclick = () => load(format(new Date(y, m, i)));
      cells.push(b);
    }
    calendar.replaceChildren(...cells);
  });
}

// 일간은 하루씩, 월간은 한 달씩(1일로), 캘린더는 한 해씩, 지배가치는 한 면씩, 바이블은 읽기가 없는 날을 건너 하루씩 이동한다
function move(offset) {
  if (view === "values") {
    face += offset;
    return show(view);
  }
  const d = new Date($("date").value + "T00:00");
  if (view === "day") d.setDate(d.getDate() + offset);
  else if (view === "bible") do d.setDate(d.getDate() + offset); while (!planOf(d));
  else if (view === "years") d.setFullYear(d.getFullYear() + offset);
  else d.setMonth(d.getMonth() + offset, 1);
  load(format(d));
}

function mark(status) {
  return element("span", status === "위임" ? "ring" : "", MARK[status]);
}

const comparePriority = (a, b) => (a.priority || "Z").localeCompare(b.priority || "Z", "en", { numeric: true }); // A2 < A10
const nextPriority = letter => letter + (1 + Math.max(0, ...day.tasks.filter(t => t.priority[0] === letter).map(t => Number(t.priority.slice(1)))));

function renderTasks() {
  day.tasks = day.tasks.filter(t => t.text.trim() || t.priority);
  day.tasks.forEach(t => { if (t.priority.length === 1) t.priority = nextPriority(t.priority); }); // 번호 없이 저장된 이전 데이터
  day.tasks.sort(comparePriority);
  const rows = Math.max(TASK_ROWS, day.tasks.length + 1);
  $("tasks").replaceChildren(...Array.from({ length: rows }, (_, i) => taskRow(day.tasks[i])));
}

function taskRow(task) {
  const row = element("div", "task", ""), cell = element("div", "status", "");
  const status = element("select", "", ""), priority = element("input", "", ""), text = element("input", "", "");
  // 빈 줄에 처음 입력하면 할 일을 만든다
  const edit = (key, value) => {
    if (!task) day.tasks.push(task = row.task = { priority: "", text: "", status: STATUS[0] });
    task[key] = value;
    save();
  };
  const showStatus = () => {
    cell.replaceChildren(mark(status.value), status);
    row.classList.toggle("closed", ["완료", "취소"].includes(status.value));
  };
  row.task = task;

  status.append(...STATUS.map(s => new Option(MARK[s] ? MARK[s] + " " + s : "표시 없음", s)));
  status.value = task ? task.status : STATUS[0];
  status.setAttribute("aria-label", "상태");
  status.onchange = () => { edit("status", status.value); showStatus(); };
  showStatus();

  priority.value = task ? task.priority : "";
  priority.maxLength = 3;
  priority.autocapitalize = "characters";
  priority.setAttribute("aria-label", "중요도");
  priority.onchange = () => {
    // 한글 입력 상태에서 누른 a, b, c 도 받는다
    let value = priority.value.trim().toUpperCase().replace(/^[ㅁㅠㅊ]/, c => ({ ㅁ: "A", ㅠ: "B", ㅊ: "C" })[c]);
    if (/^[ABC]$/.test(value)) value = nextPriority(value);
    if (/^([ABC][1-9]\d?)?$/.test(value)) {
      edit("priority", value);
      setTimeout(() => moveRow(row)); // 다음 칸으로 포커스가 옮겨진 뒤에 줄을 옮긴다
    }
    priority.value = task ? task.priority : "";
  };
  priority.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) text.focus(); };

  text.value = task ? task.text : "";
  text.setAttribute("aria-label", "우선업무");
  text.oninput = () => edit("text", text.value);
  text.onchange = () => {
    if (text.value.trim()) return;
    day.tasks = day.tasks.filter(t => t !== task); // 내용을 지운 줄은 삭제한다
    save();
    row.replaceWith(taskRow());
  };
  text.onkeydown = e => {
    if (e.key !== "Enter" || e.isComposing) return; // 한글 조합 중의 Enter 는 무시
    text.blur();
    renderTasks();
    $("tasks").children[day.tasks.length].lastChild.focus();
  };
  row.append(cell, priority, text);
  return row;
}

// 다른 줄의 입력을 방해하지 않게 번호가 바뀐 줄만 제자리로 옮긴다
function moveRow(row) {
  if (!row.isConnected) return;
  day.tasks.sort(comparePriority);
  save();
  const focused = document.activeElement, i = day.tasks.indexOf(row.task);
  const rowOf = task => [...$("tasks").children].find(r => r.task === task);
  if (day.tasks[i + 1]) rowOf(day.tasks[i + 1]).before(row);
  else if (i > 0) rowOf(day.tasks[i - 1]).after(row);
  if (row.contains(focused)) focused.focus();
}

// 속지처럼 9~18시는 30분 단위, 앞(5~8시)과 뒤(19~22시)는 한 시간 단위. 9.5 = 9시 30분
for (let h = 5; h <= 22; h += h >= 9 && h < 19 ? 0.5 : 1) {
  const work = h >= 9 && h < 19, onHour = h % 1 === 0;
  const label = h === 5 ? "AM" : h === 22 ? "PM" : work && onHour ? (h > 12 ? h - 12 : h) : "";
  const time = `${Math.floor(h)}:${onHour ? "00" : "30"}`;
  const row = element("label", work && onHour ? "slot hour" : "slot", "");
  const input = element("input", "", "");
  input.name = h;
  input.title = time;
  input.setAttribute("aria-label", time);
  input.oninput = () => { day.schedule[h] = input.value; save(); };
  row.append(element("span", "", label), input);
  $("schedule").append(row);
}

for (const s of STATUS.slice(1)) {
  const item = element("span", "", "");
  item.append(mark(s), " " + s);
  $("legend").append(item);
}

for (let m = 1; m <= 12; m++) {
  const b = element("button", "", m + "월");
  b.onclick = () => {
    load(`${$("date").value.slice(0, 4)}-${String(m).padStart(2, "0")}-01`);
    if (view === "years") show("month");
  };
  $("months").append(b);
}
document.querySelectorAll("#views button").forEach(b => b.onclick = () => show(b.dataset.view));

document.querySelectorAll("#values textarea").forEach(t => t.oninput = () => {
  values[t.name] = t.value;
  store("values", values);
});
$("memo").oninput = () => { day.memo = $("memo").value; save(); };
$("note").oninput = () => { day.note = $("note").value; save(); };
document.querySelectorAll("main").forEach(m => m.onscroll = showDots);
$("textPrev").onclick = () => showPage(page - 1);
$("textNext").onclick = () => showPage(page + 1);
window.onresize = () => { if (view === "bible") showPage(page); };
$("prev").onclick = () => move(-1);
$("next").onclick = () => move(1);
$("today").onclick = () => load(format(new Date()));
$("date").onchange = () => load($("date").value || format(new Date()));
// 다른 탭에서 고친 내용을 옛 내용으로 덮어쓰지 않게 다시 읽는다
window.onstorage = () => load($("date").value);

load(format(new Date()));
show("day");
