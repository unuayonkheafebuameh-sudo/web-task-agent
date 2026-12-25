// ===== TASKS: run a task from start to finish (loads after research.js) =====
let sources = [], taskPages = [], reportCache = {}, runState = {}, showAllSources = {}, autoRun = null;
let formKeywords = "", formUrls = "";
const QUERY_CAP = { 1: 2, 2: 4, 3: 6, 4: 6 };
const PAGE_CAP = { 1: 3, 2: 6, 3: 8, 4: 8 };

STEPS[4] = "Cross-check the sources";

const taskStyle = document.createElement("style");
taskStyle.textContent = [
  ".cite{color:var(--orange-d);font-size:11px;margin-left:1px}",
  ".rep h3{font-size:17px;margin:18px 0 6px}",
  ".rep h4{font-size:15px;margin:14px 0 4px}",
  ".rep .ref{font-size:13px;color:#4b5563}",
  ".rep a{color:var(--orange-d);text-decoration:underline}",
  ".trk{list-style:none;margin:0;padding:0}",
  ".trk li{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid #f0f0f0;font-size:14px}",
  ".trk li:last-child{border-bottom:0}",
  ".trk .dot{flex:none;width:22px;height:22px;border-radius:50%;border:2px solid #d4d7dc;display:flex;align-items:center;justify-content:center;font-size:12px;color:#fff}",
  ".trk li.d .dot{background:var(--green);border-color:var(--green)}",
  ".trk em{margin-left:auto;font-style:normal;color:var(--muted);font-size:12.5px}",
  ".trk li.w .dot{border-color:var(--orange);color:var(--orange)}",
  ".rbar{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 4px}",
  ".flabel{display:block;font-weight:bold;font-size:13.5px;margin:16px 0 6px}",
  ".fin{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:8px;font-size:15px;font-family:inherit;background:#fff}"
].join("");
document.head.appendChild(taskStyle);

// ----- small helpers -----
function sourcesFor(id) { return sources.filter(function (s) { return s.task_id === id; }); }
function pagesFor(id) { return taskPages.filter(function (p) { return p.task_id === id; }); }
function pagesOkFor(id) { return pagesFor(id).filter(function (p) { return p.status === "ok"; }).length; }
function pagesFailedFor(id) { return pagesFor(id).filter(function (p) { return p.status === "failed"; }).length; }
function keepScroll() { const y = window.scrollY; render(); window.scrollTo(0, y); }
function addNote(st, msg) { if (st.note.indexOf(msg) < 0) st.note = st.note ? st.note + " " + msg : msg; }

// keywords: separated by commas, up to 8
function parseKeywords(raw) {
  const out = [];
  String(raw || "").split(/[,\n;]+/).forEach(function (x) {
    const k = x.replace(/\s+/g, " ").trim().slice(0, 40);
    if (k.length >= 2 && out.map(function (o) { return o.toLowerCase(); }).indexOf(k.toLowerCase()) < 0) out.push(k);
  });
  return out.slice(0, 8);
}
// start pages: web addresses separated by spaces, commas or new lines, up to 3
function parseUrls(raw) {
  const out = [], bad = [];
  String(raw || "").split(/[\s,]+/).forEach(function (x) {
    x = x.trim();
    if (!x) return;
    let u;
    try { u = new URL(/^https?:\/\//i.test(x) ? x : "https://" + x); } catch (e) { bad.push(x); return; }
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.hostname.indexOf(".") < 0) { bad.push(x); return; }
    u.hash = "";
    const s = u.toString();
    if (out.indexOf(s) < 0) out.push(s);
  });
  return { urls: out.slice(0, 3), bad: bad };
}

async function loadSources() {
  sources = [];
  if (!sb || !user) return;
  const r = await sb.from("task_sources")
    .select("id,task_id,query,title,url,snippet,authors,published,venue,doi,destination,retrieved_at,rank,relevant")
    .order("retrieved_at", { ascending: false }).limit(1000);
  if (!r.error && r.data) sources = r.data;
}
async function loadPages() {
  taskPages = [];
  if (!sb || !user) return;
  const r = await sb.from("task_pages")
    .select("task_id,requested_url,final_url,title,status,error,retrieved_at")
    .order("retrieved_at", { ascending: false }).limit(1000);
  if (!r.error && r.data) taskPages = r.data;
}
async function loadReport(taskId) {
  if (!sb || !user) return;
  const r = await sb.from("reports").select("id,title,body,created_at")
    .eq("task_id", taskId).order("created_at", { ascending: false }).limit(1);
  reportCache[taskId] = (!r.error && r.data && r.data.length) ? r.data[0] : null;
  paintReport(taskId);
}
async function callFn(payload) {
  const token = await getToken();
  const r = await fetch(SEARCH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token, "apikey": SUPABASE_KEY },
    body: JSON.stringify(payload)
  });
  let d = {};
  try { d = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error(d.error || "Something went wrong. Please try again.");
  return d;
}

// ----- hook into the app -----
const _loadData = loadData;
loadData = async function () { await _loadData(); await loadSources(); await loadPages(); };

const _setUser = setUser;
setUser = async function (u) {
  if (!u) { sources = []; taskPages = []; reportCache = {}; runState = {}; showAllSources = {}; autoRun = null; formKeywords = ""; formUrls = ""; }
  return _setUser(u);
};

stepsDone = function (t) {
  if (t.status === "completed") return 6;
  return 2 + (sourcesFor(t.id).length ? 1 : 0) + (pagesOkFor(t.id) ? 1 : 0);
};

flowHtml = function (t) {
  const done = stepsDone(t), p = t.plan || {};
  const nSrc = sourcesFor(t.id).length, nOk = pagesOkFor(t.id);
  let h = '<div class="flow">';
  h += nodeHtml("📝", "Your request", t.instruction.length > 140 ? t.instruction.slice(0, 140) + "..." : t.instruction, "d");
  STEPS.forEach(function (s, i) {
    const d = i < done;
    let sub = "Not started";
    if (d && i === 0) sub = p.objective || "Request understood";
    if (d && i === 1) sub = (p.queries ? p.queries.length : 0) + " search queries, " + (LEVELS[p.recommended_level] || "research").toLowerCase();
    if (d && i === 2) sub = nSrc + (nSrc === 1 ? " source saved" : " sources saved");
    if (d && i === 3) sub = nOk + (nOk === 1 ? " page read" : " pages read");
    if (d && i === 4) sub = "Compared in the report";
    if (d && i === 5) sub = "Report ready";
    h += '<div class="conn ' + (d ? "d" : "") + '"></div>' + nodeHtml(STEP_ICONS[i], s, sub, d ? "d" : "n");
  });
  const fin = t.status === "completed";
  h += '<div class="conn ' + (fin ? "d" : "") + '"></div>' + nodeHtml("🏁", "Task completed", fin ? "Result delivered" : "Not finished", fin ? "d" : "n");
  return h + '</div>';
};

// show the user's keywords and start pages under the plan
const _planHtml = planHtml;
planHtml = function (p) {
  let h = _planHtml(p);
  if (p && Array.isArray(p.keywords) && p.keywords.length) h += sec("Your keywords", chipsHtml(p.keywords));
  if (p && Array.isArray(p.start_urls) && p.start_urls.length) h += sec("Pages you asked WTA to start from", listHtml(p.start_urls));
  return h;
};

// ----- the New task form: keywords and start pages are both optional -----
renderTaskTab = function (card) {
  card.appendChild(el("h3", "What should WTA research or do?"));
  const ta = document.createElement("textarea");
  ta.className = "task-ta"; ta.id = "taskInput"; ta.maxLength = 2000;
  ta.style.marginTop = "10px";
  ta.placeholder = "Describe the task in plain English. Add numbers, places and the result you want.";
  ta.value = draft;
  ta.oninput = function () { draft = ta.value; };
  card.appendChild(ta);

  card.appendChild(el("label", "Keywords (optional)", "flabel"));
  const kw = document.createElement("input");
  kw.id = "taskKeywords"; kw.type = "text"; kw.className = "fin"; kw.maxLength = 200;
  kw.placeholder = "e.g. JAMB, UTME, registration 2027";
  kw.value = formKeywords;
  kw.oninput = function () { formKeywords = kw.value; };
  card.appendChild(kw);
  card.appendChild(el("div", "Separate with commas (up to 8). WTA searches for these words first and prefers sources that mention them. Short, specific words work best.", "hint"));

  card.appendChild(el("label", "Pages to start from (optional)", "flabel"));
  const ur = document.createElement("textarea");
  ur.id = "taskUrls"; ur.className = "fin"; ur.rows = 2; ur.maxLength = 600;
  ur.placeholder = "One web address per line, e.g. https://www.jamb.gov.ng";
  ur.value = formUrls;
  ur.oninput = function () { formUrls = ur.value; };
  card.appendChild(ur);
  card.appendChild(el("div", "If you already know an official page, add it (up to 3). WTA reads these first and uses them as sources. Leave this empty and WTA will search on its own.", "hint"));

  const chips = el("div", undefined, "chips");
  [
    { t: "Latest news on JAMB registration", k: "JAMB, UTME, registration", u: "https://www.jamb.gov.ng" },
    { t: "Find 10 private universities in Nigeria that offer Computer Science, with their admission requirements", k: "", u: "" },
    { t: "Research the latest developments in artificial intelligence and compare five of them", k: "", u: "" }
  ].forEach(function (ex) {
    const c = el("button", ex.t, "chip"); c.type = "button";
    c.onclick = function () {
      ta.value = ex.t; draft = ex.t;
      kw.value = ex.k; formKeywords = ex.k;
      ur.value = ex.u; formUrls = ex.u;
      ta.focus();
    };
    chips.appendChild(c);
  });
  card.appendChild(chips);

  const btn = el("button", planBusy ? "Planning..." : "Plan task", "btn");
  btn.id = "planBtn"; btn.disabled = planBusy;
  btn.onclick = planTask;
  card.appendChild(btn);
  const m = el("div", undefined, "msgline"); m.id = "planMsg";
  card.appendChild(m);
  card.appendChild(el("div", "WTA plans the work first and saves the plan under Tasks. Planning uses one of your daily messages.", "hint"));
};

// planning now carries the keywords and start pages into the saved plan
planTask = async function () {
  if (planBusy) return;
  const ta = document.getElementById("taskInput");
  const text = ta ? ta.value.trim() : "";
  if (!text) { setPlanUi("Describe what you want WTA to do."); return; }
  if (!workspace) { setPlanUi("Your workspace is still loading. Try again in a moment."); return; }
  const kwEl = document.getElementById("taskKeywords"), urEl = document.getElementById("taskUrls");
  if (kwEl) formKeywords = kwEl.value;
  if (urEl) formUrls = urEl.value;
  const keywords = parseKeywords(formKeywords);
  const pu = parseUrls(formUrls);
  if (pu.bad.length) { setPlanUi("This does not look like a web address: " + pu.bad[0] + ". Fix it or clear the box."); return; }
  draft = text; planBusy = true; setPlanUi("");
  try {
    const token = await getToken();
    const request = text.slice(0, 1700) + (keywords.length ? "\n\nKeywords to focus the searches on: " + keywords.join(", ") : "");
    const r = await fetch(PLAN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token, "apikey": SUPABASE_KEY },
      body: JSON.stringify({ request: request })
    });
    let data = {};
    try { data = await r.json(); } catch (e) {}
    if (!r.ok || !data.plan) throw new Error(data.error || "Something went wrong. Please try again.");
    const plan = data.plan;
    plan.keywords = keywords;
    plan.start_urls = pu.urls;
    const ins = await sb.from("tasks").insert({
      user_id: user.id, workspace_id: workspace.id,
      title: (plan.objective || text).slice(0, 190), instruction: text,
      plan: plan, level: plan.recommended_level, status: "planned"
    }).select("id").single();
    if (ins.error) throw new Error("The plan was made but could not be saved. Please try again.");
    draft = ""; formKeywords = ""; formUrls = ""; planBusy = false;
    await loadData();
    autoRun = ins.data.id;
    location.hash = "#task/" + ins.data.id;
  } catch (err) {
    planBusy = false;
    setPlanUi(err.message || "Something went wrong.");
  }
};

// ----- run a task end to end -----
function paintRun(taskId) {
  const c = document.getElementById("runCard");
  if (c && c.dataset.task === taskId) fillRun(c, taskId);
}
function paintReport(taskId) {
  const c = document.getElementById("repCard");
  if (c && c.dataset.task === taskId) fillReport(c, taskId);
}
function paintSources(taskId) {
  const c = document.getElementById("srcCard");
  if (c && c.dataset.task === taskId) fillSources(c, taskId);
}

async function runFull(taskId, again) {
  const cur = runState[taskId];
  if (cur && cur.active) return;
  const st = runState[taskId] = {
    active: true, stop: false, stage: "search", error: "", note: "",
    sourcesN: sourcesFor(taskId).length, ok: pagesOkFor(taskId), failed: pagesFailedFor(taskId), cap: 0
  };
  paintRun(taskId);
  try {
    const needSearch = again || !sourcesFor(taskId).length;

    // 0. pages the user asked WTA to start from (only on a first run or a fresh start)
    const t0 = tasks.find(function (x) { return x.id === taskId; });
    const seeds = (t0 && t0.plan && Array.isArray(t0.plan.start_urls)) ? t0.plan.start_urls.slice(0, 3) : [];
    if (seeds.length && needSearch) {
      st.stage = "read"; paintRun(taskId);
      const bad = [];
      for (let i = 0; i < seeds.length; i++) {
        if (st.stop) break;
        try { await callFn({ task_id: taskId, action: "add_url", url: seeds[i] }); }
        catch (e) { bad.push(seeds[i] + " (" + (e.message || "could not be read") + ")"); }
      }
      await loadSources(); await loadPages();
      st.sourcesN = sourcesFor(taskId).length; st.ok = pagesOkFor(taskId); st.failed = pagesFailedFor(taskId);
      if (bad.length) addNote(st, "These start pages could not be read: " + bad.join("; ") + ".");
      paintRun(taskId); paintSources(taskId);
    }

    // 1. search
    if (needSearch && !st.stop) {
      st.stage = "search"; paintRun(taskId);
      const s = await callFn({ task_id: taskId });
      await loadSources();
      st.sourcesN = sourcesFor(taskId).length;
      if (s.failed_destinations && s.failed_destinations.length) {
        addNote(st, "These sources did not answer: " + s.failed_destinations.map(function (d) { return DEST_LABEL[d] || d; }).join(", ") + ".");
      }
      if (!st.sourcesN) throw new Error("The searches found no sources. Try rewording the task or changing the keywords.");
      paintRun(taskId); paintSources(taskId);
    }

    // 2. read pages
    if (!st.stop) {
      st.stage = "read"; paintRun(taskId);
      for (let i = 0; i < 8; i++) {
        if (st.stop) break;
        const d = await callFn({ task_id: taskId, action: "read" });
        st.ok = d.ok_count; st.failed = d.failed_count; st.cap = d.cap;
        if (d.selection === "fallback") addNote(st, "The AI could not choose which sources to read (its daily limit was reached or the service was unavailable), so pages were read in search order. Use Start fresh later to choose again.");
        if (d.selection === "none") st.noneRelevant = true;
        if (d.limit) addNote(st, "The daily page-reading limit was reached.");
        paintRun(taskId);
        if (d.done) break;
      }
      await loadSources(); paintSources(taskId);
    }
    if (st.stop) {
      try { await callFn({ task_id: taskId, action: "mark", status: "paused" }); } catch (e) {}
      addNote(st, "Paused. Tap Continue to pick up where it stopped.");
    } else {
      if (!st.ok) throw new Error(st.noneRelevant
        ? "None of the sources found looked relevant to this task, so WTA did not read any. Try different keywords, or add a page to read in the box below, for example the official website."
        : "None of the pages could be read, so there is nothing to base a report on. Many publisher sites refuse automated readers. You can add a page to read yourself in the box below.");
      // 3. write the report
      st.stage = "report"; paintRun(taskId);
      await callFn({ task_id: taskId, action: "report" });
      st.stage = "done";
    }
  } catch (err) {
    st.error = err.message || "Something went wrong.";
    try { await callFn({ task_id: taskId, action: "mark", status: "failed" }); } catch (e) {}
  }
  st.active = false;
  try { await loadData(); await loadReport(taskId); } catch (e) {}
  keepScroll();
}

// delete the task's sources, pages and report, then run it again from the start
async function startFresh(taskId) {
  const st = runState[taskId] = { active: true, stop: false, stage: "search", error: "", note: "", sourcesN: 0, ok: 0, failed: 0, cap: 0 };
  paintRun(taskId);
  try {
    await callFn({ task_id: taskId, action: "reset" });
  } catch (e) {
    st.active = false; st.error = e.message || "The task could not be reset."; paintRun(taskId); return;
  }
  sources = sources.filter(function (s) { return s.task_id !== taskId; });
  taskPages = taskPages.filter(function (p) { return p.task_id !== taskId; });
  reportCache[taskId] = null;
  st.active = false;
  paintRun(taskId); paintSources(taskId); paintReport(taskId);
  runFull(taskId, true);
}

// read a page the user chose, then write the report again so it is included
async function addPageToTask(taskId, raw) {
  const url = String(raw || "").trim();
  const st = runState[taskId] = runState[taskId] || {};
  if (st.active) return;
  if (!url) { st.error = "Enter a web address to add."; paintRun(taskId); return; }
  st.active = true; st.stop = false; st.stage = "read"; st.error = ""; st.note = "";
  st.sourcesN = sourcesFor(taskId).length; st.ok = pagesOkFor(taskId); st.failed = pagesFailedFor(taskId);
  paintRun(taskId);
  try {
    await callFn({ task_id: taskId, action: "add_url", url: url });
    st.addDraft = "";
  } catch (err) {
    st.active = false; st.error = err.message || "The page could not be added.";
    try { await loadSources(); await loadPages(); } catch (e) {}
    paintRun(taskId); paintSources(taskId);
    return;
  }
  st.active = false;
  try { await loadSources(); await loadPages(); } catch (e) {}
  paintSources(taskId);
  runFull(taskId, false);
}

function fillRun(c, taskId) {
  const st = runState[taskId] || {};
  const t = tasks.find(function (x) { return x.id === taskId; });
  const active = !!st.active;
  const nSrc = active ? st.sourcesN : sourcesFor(taskId).length;
  const nOk = active ? st.ok : pagesOkFor(taskId);
  const nBad = active ? st.failed : pagesFailedFor(taskId);
  const hasReport = !!reportCache[taskId];
  c.dataset.task = taskId;
  c.innerHTML = "";

  const head = el("div", undefined, "head-row");
  head.appendChild(el("h3", "Run this task"));
  const btns = el("div");
  btns.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end";
  let label;
  if (active) label = st.stop ? "Stopping..." : "Stop";
  else if (hasReport) label = "Rewrite report";
  else if (t && (t.status === "running" || t.status === "paused" || t.status === "failed")) label = "Continue";
  else label = "Run task";
  const b = el("button", label, active ? "btn btn-r btn-s" : "btn btn-s");
  b.disabled = active && !!st.stop;
  b.onclick = function () {
    if (active) { st.stop = true; paintRun(taskId); }
    else runFull(taskId, false);
  };
  btns.appendChild(b);
  if (!active && (nSrc || nOk + nBad || hasReport)) {
    const f = el("button", "Start fresh", "btn btn-o btn-s");
    f.onclick = function () {
      if (!confirm("Start fresh? This deletes this task's saved sources, pages and report, then runs the task again from the beginning. It uses searches and AI messages from your daily limits.")) return;
      startFresh(taskId);
    };
    btns.appendChild(f);
  }
  head.appendChild(btns);
  c.appendChild(head);

  const stages = [
    ["Search sources", "search", nSrc > 0, nSrc ? nSrc + (nSrc === 1 ? " source saved" : " sources saved") : "Not started"],
    ["Read pages", "read", nOk + nBad > 0, (nOk + nBad) ? nOk + " read, " + nBad + " could not be read" : "Not started"],
    ["Write the report", "report", hasReport, hasReport ? "Ready" : "Not started"]
  ];
  const ol = el("ol", undefined, "trk");
  stages.forEach(function (s) {
    const working = active && st.stage === s[1];
    const li = el("li", undefined, working ? "w" : (s[2] ? "d" : ""));
    li.appendChild(el("span", working ? "…" : (s[2] ? "✓" : ""), "dot"));
    li.appendChild(el("span", s[0]));
    li.appendChild(el("em", working ? "Working..." : s[3]));
    ol.appendChild(li);
  });
  c.appendChild(ol);

  if (!active) {
    const add = el("div", undefined, "urlrow");
    add.style.marginTop = "14px";
    const inp = document.createElement("input");
    inp.type = "url"; inp.placeholder = "Add a page to read, e.g. the official website"; inp.maxLength = 2000;
    inp.setAttribute("autocapitalize", "none"); inp.setAttribute("autocorrect", "off");
    inp.value = (runState[taskId] && runState[taskId].addDraft) || "";
    inp.oninput = function () { (runState[taskId] = runState[taskId] || {}).addDraft = inp.value; };
    const ab = el("button", "Add and use", "btn btn-s");
    ab.onclick = function () { addPageToTask(taskId, inp.value); };
    add.appendChild(inp); add.appendChild(ab);
    c.appendChild(add);
    c.appendChild(el("div", "WTA reads the page you add, puts it first, and then writes the report again. Use the official source when you know it.", "hint"));
  }
  if (st.error) { const e = el("div", st.error, "errbox"); e.style.marginTop = "12px"; c.appendChild(e); }
  if (st.note) c.appendChild(el("div", st.note, "note"));
  if (!active && t && t.status === "running" && !st.error) {
    c.appendChild(el("div", "A previous run was interrupted. Tap Continue to pick it up.", "note"));
  }
  if (active) c.appendChild(el("div", "WTA is working. Keep this page open until it finishes.", "hint"));
  const lv = t ? t.level : 2;
  c.appendChild(el("div", "A full run uses up to " + (QUERY_CAP[lv] || 4) + " searches, " + (PAGE_CAP[lv] || 6) + " page reads and 2 AI messages from your daily limits. Rewrite report only writes the report again. Start fresh deletes this task's sources, pages and report and starts over. Only pages that were actually read are used in the report.", "hint"));
}

// ----- report card -----
function mdToHtml(md) {
  md = String(md || "").replace(/【\s*(\d{1,2})[^】]*】/g, "[$1]");
  const inline = function (s, noCite) {
    let h = esc(s);
    h = h.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    if (!noCite) h = h.replace(/\[(\d{1,2})\]/g, '<sup class="cite">[$1]</sup>');
    h = h.replace(/(https?:\/\/[^\s<]+)/g, function (m) {
      const t = m.replace(/[.,;:!?)]+$/, "");
      return '<a href="' + t + '" target="_blank" rel="noopener noreferrer nofollow">' + t + '</a>' + m.slice(t.length);
    });
    return h;
  };
  let html = "", list = false;
  const close = function () { if (list) { html += "</ul>"; list = false; } };
  md.split(/\r?\n/).forEach(function (ln) {
    const t = ln.trim();
    if (!t) { close(); return; }
    let m;
    if ((m = t.match(/^(#{1,3})\s+(.*)$/))) {
      close();
      const lv = Math.min(m[1].length + 1, 4);
      html += "<h" + lv + ">" + inline(m[2]) + "</h" + lv + ">";
    } else if ((m = t.match(/^[-*]\s+(.*)$/))) {
      if (!list) { html += '<ul class="feat">'; list = true; }
      html += "<li>" + inline(m[1]) + "</li>";
    } else if (/^\[\d{1,2}\]/.test(t)) {
      close(); html += '<p class="para ref">' + inline(t, true) + "</p>";
    } else {
      close(); html += '<p class="para">' + inline(t) + "</p>";
    }
  });
  close();
  return html;
}

function fillReport(c, taskId) {
  const rep = reportCache[taskId];
  c.dataset.task = taskId;
  c.innerHTML = "";
  const head = el("div", undefined, "head-row");
  head.appendChild(el("h3", "Report"));
  if (rep) head.appendChild(el("span", "Written by AI", "badge b-grey"));
  c.appendChild(head);
  if (!rep) {
    c.appendChild(emptyBlock("📄", "No report yet", "Tap Run task above. WTA will search, read the pages and write a cited report here."));
    return;
  }
  c.appendChild(el("h3", rep.title));
  c.lastChild.style.cssText = "font-size:19px;line-height:1.35;overflow-wrap:anywhere;margin-bottom:4px";
  c.appendChild(el("div", "Written " + new Date(rep.created_at).toLocaleString(), "hint"));
  c.lastChild.style.margin = "0 0 8px";

  const bar = el("div", undefined, "rbar");
  const full = rep.title + "\n\n" + rep.body;
  const cp = el("button", "Copy report", "btn btn-o btn-s");
  cp.onclick = function () {
    if (navigator.clipboard) navigator.clipboard.writeText(full).then(function () { cp.textContent = "Copied"; }, function () { alert("Could not copy. Try Download instead."); });
    else alert("Copying is not available here. Try Download instead.");
  };
  const dl = el("button", "Download", "btn btn-o btn-s");
  dl.onclick = function () {
    const blob = new Blob([full], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "wta-report.md";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  };
  bar.appendChild(cp); bar.appendChild(dl);
  c.appendChild(bar);

  const body = el("div", undefined, "rep");
  body.innerHTML = mdToHtml(rep.body);
  c.appendChild(body);
}

// ----- sources card -----
// 0 read and used, 1 could not read, 2 chosen but not read, 3 not judged yet, 4 skipped as not relevant
function srcGroup(x, pm) {
  const pg = pm[x.url];
  if (pg) return pg.status === "ok" ? 0 : 1;
  if (x.relevant === false) return 4;
  if (x.relevant === true) return 2;
  return 3;
}

function fillSources(c, taskId) {
  const all = sourcesFor(taskId);
  const pm = {};
  pagesFor(taskId).forEach(function (p) { pm[p.requested_url] = p; });
  c.dataset.task = taskId;
  c.innerHTML = "";
  const head = el("div", undefined, "head-row");
  head.appendChild(el("h3", "Sources (" + all.length + ")"));
  c.appendChild(head);
  if (!all.length) {
    c.appendChild(emptyBlock("🔎", "No sources yet", "They appear here when the task runs its searches."));
    return;
  }

  const n = [0, 0, 0, 0, 0];
  all.forEach(function (x) { n[srcGroup(x, pm)]++; });
  const parts = [];
  if (n[0]) parts.push(n[0] + " read and used");
  if (n[1]) parts.push(n[1] + " could not be read");
  if (n[2]) parts.push(n[2] + " chosen but not read");
  if (n[3]) parts.push(n[3] + " not judged yet");
  if (n[4]) parts.push(n[4] + " skipped as not relevant");
  const sum = el("div", parts.join(", ") + ".", "hint");
  sum.style.margin = "0 0 4px";
  c.appendChild(sum);
  c.appendChild(el("div", "Titles and snippets come from the source sites and are shown as data only.", "hint"));

  const list = all.slice().sort(function (a, b) {
    return (srcGroup(a, pm) - srcGroup(b, pm)) || ((a.rank == null ? 99 : a.rank) - (b.rank == null ? 99 : b.rank));
  });
  const shown = showAllSources[taskId] ? list : list.slice(0, 10);
  shown.forEach(function (x) {
    const g = srcGroup(x, pm);
    const d = el("div", undefined, "rcard");
    if (g === 4) d.style.opacity = "0.75";
    const top = el("div", undefined, "rtop");
    const t = el("div");
    t.innerHTML = linkHtml(x.url, x.title).replace("<a ", '<a class="rtitle" ');
    top.appendChild(t);
    top.appendChild(el("span", DEST_LABEL[x.destination] || x.destination, "badge b-grey"));
    d.appendChild(top);

    let m = "";
    const au = Array.isArray(x.authors) ? x.authors : [];
    if (au.length) m += "<span>" + esc(au.slice(0, 4).join(", ")) + (au.length > 4 ? " and others" : "") + "</span>";
    if (x.published) m += "<span>" + (x.destination === "wikipedia" ? "Last edited " + esc(String(x.published).slice(0, 10)) : x.destination === "news" ? "First seen " + esc(x.published) : "Published " + esc(x.published)) + "</span>";
    if (x.venue && x.destination !== "wikipedia") m += "<span>" + esc(x.venue) + "</span>";
    if (x.doi) m += "<span>DOI " + esc(x.doi) + "</span>";
    if (m) { const meta = el("div", undefined, "rmeta"); meta.innerHTML = m; d.appendChild(meta); }

    const pg = pm[x.url];
    const s = el("div");
    s.style.marginTop = "6px";
    if (g === 0) s.innerHTML = '<span class="badge b-green">Read and used</span>';
    else if (g === 1) s.innerHTML = '<span class="badge b-yellow">Could not read</span> <span class="hint">' + esc(pg.error || "") + '</span>';
    else if (g === 2) s.innerHTML = '<span class="badge b-orange">Chosen to read, not read yet</span>';
    else if (g === 4) s.innerHTML = '<span class="badge b-grey">Skipped: judged not relevant from its title and snippet</span>';
    else s.innerHTML = '<span class="badge b-grey">Not read</span>';
    d.appendChild(s);

    if (x.snippet) d.appendChild(el("p", x.snippet, "rsnip"));
    const f = el("div", (x.destination === "user" ? "Added by you" : "Found by the search: " + x.query) + ". Retrieved " + new Date(x.retrieved_at).toLocaleString(), "hint");
    f.style.margin = "6px 0 0";
    d.appendChild(f);

    const act = el("div", undefined, "ract");
    const rb = el("button", "Read this page", "btn btn-o btn-s");
    rb.type = "button";
    rb.onclick = function () { readUrl = x.url; go("research"); setTimeout(readPage, 200); };
    act.appendChild(rb);
    d.appendChild(act);
    c.appendChild(d);
  });
  if (list.length > 10) {
    const more = el("button", showAllSources[taskId] ? "Show fewer" : "Show all " + list.length + " sources", "mini");
    more.onclick = function () { showAllSources[taskId] = !showAllSources[taskId]; paintSources(taskId); };
    c.appendChild(more);
  }
}

// ----- add the new cards to the task page -----
const _renderTasks = renderTasks;
renderTasks = function (taskId) {
  _renderTasks(taskId);
  const dp = view.querySelector(".detailpane");
  if (!dp || !user || !dataLoaded) return;
  const sel = (taskId && tasks.find(function (x) { return x.id === taskId; })) || (!taskId ? tasks[0] : null);
  if (!sel) return;

  const flowCard = Array.prototype.slice.call(dp.children).find(function (c) {
    const h = c.querySelector("h3");
    return h && h.textContent === "Task flow";
  });

  const runCard = el("div", undefined, "card"); runCard.id = "runCard"; runCard.style.marginTop = "16px";
  const repCard = el("div", undefined, "card"); repCard.id = "repCard"; repCard.style.marginTop = "16px";
  const srcCard = el("div", undefined, "card"); srcCard.id = "srcCard"; srcCard.style.marginTop = "16px";
  let anchor = flowCard;
  [runCard, repCard, srcCard].forEach(function (card) {
    if (anchor) dp.insertBefore(card, anchor.nextSibling); else dp.appendChild(card);
    anchor = card;
  });
  fillRun(runCard, sel.id);
  fillReport(repCard, sel.id);
  fillSources(srcCard, sel.id);

  const note = flowCard ? flowCard.querySelector(".note") : null;
  if (note) note.remove();

  if (!Object.prototype.hasOwnProperty.call(reportCache, sel.id)) loadReport(sel.id);
  if (autoRun === sel.id) { autoRun = null; runFull(sel.id, false); }
};
