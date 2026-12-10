import { wanted, fits } from "./rank.js";
import { describe, scopeLabel } from "./release.js";
import { FILTERS, SORTS, view } from "./filters.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const size = (b) => !b ? "" : b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : (b / 1e6).toFixed(0) + " MB";
const ago = (d) => {
  const days = (Date.now() - Date.parse(d)) / 864e5;
  if (!(days >= 0)) return "";
  return days < 1 ? "today" : days < 31 ? `${Math.floor(days)} d ago` : days < 365 ? `${Math.floor(days / 30)} mo ago` : `${Math.floor(days / 365)} y ago`;
};
const api = async (path, body) => {
  const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data;
};
const titleOption = (m) => `${esc(m.title)}&nbsp;<small>${m.year ?? ""} · ${m.kind === "tv" ? "show" : "movie"}</small>`;

// --- search ---
let results = [], settings = {}, indexers = [], searchId = 0, rankQuery = "", want = null, showOther = false;
const state = { sort: SORTS[0].key };  // selected filter values and sort, see filters.js
const added = new Set();

function dedupe(rows) {
  const seen = new Map();
  for (const r of rows) {
    const key = r.hash || r.title.toLowerCase() + r.size;
    if (!seen.has(key) || seen.get(key).seeders < r.seeders) seen.set(key, r);
  }
  return [...seen.values()];
}

async function runSearch(text) {
  const id = ++searchId;
  results = []; rankQuery = text; want = wanted(text); showOther = false;
  const state = {};
  const report = () => {
    if (id !== searchId) return;
    $("#status").innerHTML = indexers.map((i) => `<span>${esc(i.name)} ${typeof state[i.id] === "number" ? `<b>${state[i.id]}</b>` : state[i.id] ?? "searching…"}</span>`).join("") + otherNote();
    render();
  };
  const fetchFrom = async (query, ix) => {
    try {
      const rows = await api(`/api/search?q=${encodeURIComponent(query)}&indexer=${ix.id}`);
      if (id !== searchId) return;
      for (const r of rows) r.d = describe(r.title);
      results = dedupe(results.concat(rows));
      state[ix.id] = (typeof state[ix.id] === "number" ? state[ix.id] : 0) + rows.length;
    } catch (e) {
      if (state[ix.id] === undefined) state[ix.id] = `<span class="error">${esc(e.message)}</span>`;
    }
    report();
  };
  if (!indexers.length) indexers = await api("/api/indexers").catch(() => []);
  report();
  const raw = indexers.map((ix) => fetchFrom(text, ix));
  // a typo finds nothing on the indexers, so also send the cleaned-up query
  api(`/api/suggest?q=${encodeURIComponent(text)}`).then((s) => {
    if (id !== searchId || !s.query || s.query === text.toLowerCase().trim()) return;
    rankQuery = s.query;
    for (const ix of indexers) fetchFrom(s.query, ix);
  }).catch(() => {});
  await Promise.all(raw);
}

function otherNote() {
  const hidden = want ? results.filter((r) => !fits(r, want)).length : 0;
  if (!hidden) return "";
  const what = want.episode == null ? `season ${want.season}` : `S${String(want.season).padStart(2, "0")}E${String(want.episode).padStart(2, "0")}`;
  return `<span>${hidden} not ${what} · <button type="button" class="linkish" id="other">${showOther ? "hide them" : "show them"}</button></span>`;
}

const visible = () => view(results.filter((r) => showOther || fits(r, want)), state, rankQuery);

function renderFilters() {
  const seg = (key, options) => `<div class="seg" role="group">${options.map(([v, label]) =>
    `<button type="button" class="${(state[key] ?? "") === v ? "on" : ""}" data-g="${key}" data-v="${esc(v)}" aria-pressed="${(state[key] ?? "") === v}">${esc(label)}</button>`).join("")}</div>`;
  $("#filters").innerHTML = FILTERS.map((f) => `<div class="group"><span>${f.label}</span>${seg(f.key, f.options(results, state[f.key] ?? ""))}</div>`).join("");
  $("#sort").innerHTML = `<span>Sort</span>${seg("sort", SORTS.map((s) => [s.key, s.label]))}`;
}

function applyDefaultFilters() {
  for (const f of FILTERS) if (f.setting) state[f.key] = settings.filters?.[f.setting] ?? "";
}

function resultRow(r, i) {
  const d = r.d;
  const quality = [d.res, d.codec, d.hdr, d.source].filter(Boolean)
    .map((t) => `<span class="tag ${t === "CAM" ? "bad" : ""}" ${t === "CAM" ? 'title="Filmed in a cinema: poor quality"' : ""}>${esc(t)}</span>`).join("");
  const langs = [d.audio.length && `<span class="langs">Audio <b>${d.audio.join(" ")}</b></span>`,
    d.subs.length && `<span class="langs">Subs <b>${d.subs.join(" ")}</b></span>`].filter(Boolean).join("");
  const scope = scopeLabel(r) || d.scope || "Movie";
  const eps = r.episodes?.length || 0;
  const health = r.seeders >= 20 ? "good" : r.seeders >= 5 ? "fair" : "";
  const done = added.has(r.url);
  return `<li class="${r.seeders ? "" : "dead"}">
    <div class="what">
      <div class="line1"><span class="scope ${scope === "Movie" ? "movie" : ""} ${want && !fits(r, want) ? "off" : ""}">${esc(scope)}</span><span class="name">${esc(r.title)}</span></div>
      <div class="facts">${quality ? `<span class="q">${quality}</span>` : ""}${langs}${d.group ? `<span class="group-name">${esc(d.group)}</span>` : ""}<span>${esc(r.indexer)}${r.date ? ` · ${ago(r.date)}` : ""}</span></div>
    </div>
    <span class="num size">${size(r.size)}${eps > 1 ? `<small>${size(r.size / eps)} / ep</small>` : ""}</span>
    <span class="num health ${health}" title="${r.seeders} seeders (have the whole file), ${r.leechers} leechers (still downloading)"><i></i>${r.seeders}<span>/ ${r.leechers}</span></span>
    <button class="dl ${done ? "added" : ""}" data-i="${i}" ${done ? "disabled" : ""}>${done ? "Added" : "Download"}</button>
  </li>`;
}

function render() {
  renderFilters();
  const rows = visible();
  $("#results").innerHTML = rows.slice(0, 200).map(resultRow).join("");
  $("#no-results").hidden = !(results.length && !rows.length);
  $("#results").onclick = async (e) => {
    const btn = e.target.closest(".dl");
    if (!btn) return;
    const r = rows[btn.dataset.i];
    btn.disabled = true; btn.textContent = "Adding…";
    try {
      await api("/api/jobs", { title: r.title, url: r.url, size: r.size, indexer: r.indexer });
      added.add(r.url); btn.textContent = "Added"; btn.classList.add("added");
      loadJobs();
    } catch (err) { btn.disabled = false; btn.textContent = "Retry"; alert(err.message); }
  };
}

$("#status").addEventListener("click", (e) => {
  if (e.target.id === "other") { showOther = !showOther; $("#status").querySelector("#other").textContent = showOther ? "hide them" : "show them"; render(); }
});
$("header").addEventListener("click", (e) => {
  const c = e.target.closest("button[data-g]");
  if (c) { state[c.dataset.g] = c.dataset.v; render(); }
});

// suggestions while typing (TMDB, typo-tolerant via the server)
let suggestTimer, suggestions = [], sel = -1;
$("#q").addEventListener("input", () => {
  clearTimeout(suggestTimer);
  const text = $("#q").value.trim();
  if (text.length < 3) return ($("#suggest").hidden = true);
  suggestTimer = setTimeout(async () => {
    const s = await api(`/api/suggest?q=${encodeURIComponent(text)}`).catch(() => null);
    if (!s || $("#q").value.trim() !== text) return;
    suggestions = s.matches.filter((m) => m.id); sel = -1;
    const tag = (text.match(/\b(s\d{1,2}(e\d{1,3})?)\b/i) || [""])[0].toUpperCase();
    suggestions.forEach((m) => (m.fill = `${m.title} ${tag}`.trim()));
    $("#suggest").innerHTML = suggestions.map((m, i) => `<button type="button" data-i="${i}">${titleOption({ ...m, title: m.fill })}</button>`).join("");
    $("#suggest").hidden = !suggestions.length;
  }, 250);
});
$("#q").addEventListener("keydown", (e) => {
  const items = [...$("#suggest").children];
  if ($("#suggest").hidden || !items.length || !["ArrowDown", "ArrowUp", "Escape"].includes(e.key)) return;
  e.preventDefault();
  if (e.key === "Escape") return ($("#suggest").hidden = true);
  sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
  items.forEach((b, i) => b.classList.toggle("sel", i === sel));
});
$("#suggest").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) { $("#q").value = suggestions[b.dataset.i].fill; submit(); }
});
function submit() {
  if (sel >= 0 && !$("#suggest").hidden) $("#q").value = suggestions[sel].fill;
  $("#suggest").hidden = true; sel = -1;
  const text = $("#q").value.trim();
  if (text) { history.replaceState(null, "", `?q=${encodeURIComponent(text)}`); runSearch(text); }
}
$("#form").addEventListener("submit", (e) => { e.preventDefault(); submit(); });
document.addEventListener("click", (e) => { if (!e.target.closest("#form")) $("#suggest").hidden = true; });

// --- jobs ---
let jobs = [], openDetails = new Set(), pickerFor = null;
const STATUS = { downloading: "Downloading", review: "Needs review", linked: "In Jellyfin", error: "Failed", cancelled: "Cancelled" };

function matchLine(j) {
  const m = j.match;
  if (!m) return `<div class="job-match">Identifying…</div>`;
  const what = m.id ? `${esc(m.title)}${m.year ? ` (${m.year})` : ""}${m.kind === "tv" && m.season != null ? ` · Season ${m.season}` : ""}` : "No match";
  const conf = j.confidence || m.confidence;
  return `<div class="job-match">${what}<span class="conf ${conf}">${conf}</span>${j.confirmed ? `<span class="conf high">confirmed</span>` : ""}</div>
    ${m.reasons?.length ? `<ul class="reasons">${m.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}`;
}

function filesTable(j) {
  if (!j.files) return "";
  const rows = j.files.filter((f) => f.skip !== "not a video");
  const problems = rows.filter((f) => !f.skip && f.confidence === "low").length;
  const tv = j.match?.kind === "tv";
  return `<details data-id="${j.id}" ${openDetails.has(j.id) || problems ? "open" : ""}>
    <summary>${rows.length} file${rows.length === 1 ? "" : "s"}${problems ? ` · <span class="error">${problems} need${problems === 1 ? "s" : ""} a fix</span>` : ""}</summary>
    <table>${rows.map((f) => `<tr>
      <td class="${f.skip ? "skip" : ""}">${esc(f.name.split("/").pop())}<br><small>${f.skip ? esc(f.skip) : f.dest ? "→ " + esc(f.dest) : `<span class="error">${esc(f.reason)}</span>`}</small></td>
      <td>${tv && !f.skip ? `S <input data-f="${esc(f.name)}" data-k="season" value="${f.season ?? ""}" aria-label="Season"> E <input data-f="${esc(f.name)}" data-k="episodes" value="${(f.episodes || []).join(",")}" aria-label="Episodes">` : ""}</td>
    </tr>`).join("")}</table>
    ${tv ? `<button data-a="fix" data-id="${j.id}" style="margin-top:6px">Save episode numbers</button>` : ""}
  </details>`;
}

function renderJobs() {
  const active = jobs.filter((j) => j.status === "downloading").length;
  const review = jobs.filter((j) => j.status === "review").length;
  $("#active").textContent = active || ""; $("#review").textContent = review || "";
  $("#jobs-summary").textContent = [active && `${active} downloading`, review && `${review} to review`].filter(Boolean).join(" · ");
  if (!jobs.length) return ($("#jobs").innerHTML = `<div class="empty">Nothing downloading yet. Search, then hit Download on a result.</div>`);
  $("#jobs").innerHTML = jobs.map((j) => {
    const pct = Math.round((j.status === "downloading" ? j.progress : j.status === "cancelled" ? 0 : 1) * 100);
    const info = j.status === "downloading"
      ? `${pct}%${j.speed ? ` · ${size(j.speed)}/s` : ""}${j.eta && j.eta < 8640000 ? ` · ${Math.round(j.eta / 60)} min left` : ""}${j.stalled_since ? " · stalled" : j.state === "metaDL" ? " · finding peers" : ""}${j.linked?.length ? ` · ${j.linked.length} in Jellyfin` : ""}`
      : STATUS[j.status];
    const canConfirm = j.match?.id && !j.confirmed && ["downloading", "review"].includes(j.status);
    const buttons = [
      canConfirm && `<button class="primary" data-a="confirm" data-id="${j.id}">Looks right</button>`,
      ["downloading", "review", "linked"].includes(j.status) && j.match && `<button data-a="pick" data-id="${j.id}">Change title</button>`,
      ["downloading", "review"].includes(j.status) && `<button class="danger" data-a="cancel" data-id="${j.id}">${j.status === "review" ? "Discard" : "Cancel"}</button>`,
      j.linked?.length && `<button class="danger" data-a="unlink" data-id="${j.id}">Delete from library</button>`,
      ["linked", "cancelled", "error"].includes(j.status) && `<button data-a="remove" data-id="${j.id}">Remove</button>`,
    ].filter(Boolean).join("");
    return `<div class="job ${j.status}" id="job-${j.id}">
      ${matchLine(j)}
      <div class="job-name">${esc(j.title)}</div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="job-meta"><span>${info}</span>${buttons}</div>
      ${j.error ? `<div class="error">${esc(j.error)}</div>` : ""}
      ${pickerFor === j.id ? `<div class="picker"><input placeholder="Search TMDB…" id="pick-q" value="${esc(j.match?.title || "")}"><div id="pick-results"></div></div>` : ""}
      ${filesTable(j)}
    </div>`;
  }).join("");
  if (pickerFor) $("#pick-q")?.focus();
}

async function loadJobs() {
  // don't redraw under the user's cursor while they edit episode numbers or pick a title
  if (document.activeElement?.closest?.("#jobs input")) return;
  try { jobs = await api("/api/jobs"); renderJobs(); } catch {}
}

$("#jobs").addEventListener("toggle", (e) => {
  const d = e.target; if (d.tagName !== "DETAILS") return;
  d.open ? openDetails.add(+d.dataset.id) : openDetails.delete(+d.dataset.id);
}, true);

$("#jobs").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-a], button[data-pick]");
  if (!b) return;
  const id = +b.dataset.id;
  try {
    if (b.dataset.pick) {
      const [kind, tmdb] = b.dataset.pick.split(":");
      await api(`/api/jobs/${pickerFor}/match`, { kind, id: +tmdb });
      pickerFor = null;
    } else if (b.dataset.a === "pick") {
      pickerFor = pickerFor === id ? null : id; renderJobs(); return;
    } else if (b.dataset.a === "fix") {
      const files = {};
      for (const inp of b.closest(".job").querySelectorAll("input[data-f]")) {
        const f = (files[inp.dataset.f] ??= { name: inp.dataset.f });
        f[inp.dataset.k] = inp.dataset.k === "episodes" ? inp.value.split(/[ ,-]+/).filter(Boolean).map(Number) : Number(inp.value);
      }
      const j = jobs.find((x) => x.id === id);
      const changed = Object.values(files).filter((f) => {
        const old = j.files.find((x) => x.name === f.name);
        return f.season && f.episodes?.length && (f.season !== old.season || f.episodes.join() !== (old.episodes || []).join());
      });
      await api(`/api/jobs/${id}/match`, { files: changed });
    } else {
      if (b.dataset.a === "unlink" && !confirm("Delete these files from the Jellyfin library?")) return;
      if (b.dataset.a === "cancel" && !confirm("Stop and delete this download?")) return;
      await api(`/api/jobs/${id}/${b.dataset.a}`, {});
    }
    b.blur(); loadJobs();
  } catch (err) { alert(err.message); }
});

let pickTimer;
$("#jobs").addEventListener("input", (e) => {
  if (e.target.id !== "pick-q") return;
  clearTimeout(pickTimer);
  pickTimer = setTimeout(async () => {
    const s = await api(`/api/suggest?q=${encodeURIComponent(e.target.value)}`).catch(() => ({ matches: [] }));
    $("#pick-results").innerHTML = s.matches.filter((m) => m.id).map((m) => `<button data-pick="${m.kind}:${m.id}">${titleOption(m)}</button>`).join("");
  }, 250);
});

$("#toggle-jobs").onclick = () => document.body.classList.toggle("show-jobs");
if (location.hash.startsWith("#job-")) document.body.classList.add("show-jobs");

// --- settings ---
async function loadSettings() {
  settings = await api("/api/settings");
  applyDefaultFilters();
}
$("#open-settings").onclick = () => {
  const f = $("#settings-form");
  f.link_policy.value = settings.link_policy; f.discord_webhook.value = settings.discord_webhook;
  for (const k of ["review", "stalled", "failed", "added"]) f["n_" + k].checked = settings.notify[k];
  f.stalled_hours.value = settings.stalled_hours; f.public_url.value = settings.public_url || location.origin;
  f.f_resolution.value = settings.filters.resolution; f.f_language.value = settings.filters.language;
  f.username.value = settings.username; f.password.value = "";
  $("#settings-error").textContent = ""; $("#test-result").textContent = "";
  $("#settings").showModal();
};
$("#test-hook").onclick = async () => {
  const out = $("#test-result");
  out.className = ""; out.textContent = "Sending…";
  try {
    await api("/api/settings/test-webhook", { url: $("#settings-form").discord_webhook.value });
    out.className = "ok"; out.textContent = "Sent. Check your Discord channel.";
  } catch (err) { out.className = "error"; out.textContent = err.message; }
};
$("#save").onclick = async (e) => {
  e.preventDefault();
  const f = $("#settings-form");
  try {
    settings = await api("/api/settings", {
      link_policy: f.link_policy.value, discord_webhook: f.discord_webhook.value, stalled_hours: f.stalled_hours.value,
      notify: Object.fromEntries(["review", "stalled", "failed", "added"].map((k) => [k, f["n_" + k].checked])),
      public_url: f.public_url.value, filters: { resolution: f.f_resolution.value, language: f.f_language.value },
      username: f.username.value, password: f.password.value,
    });
    applyDefaultFilters(); render();
    $("#settings").close();
  } catch (err) { $("#settings-error").textContent = err.message; }
};

api("/api/version").then(({ version }) => {
  $("#version").textContent = version;
  if (version !== "dev") $("#version").href += `/tag/${encodeURIComponent(version)}`;
}).catch(() => {});
await loadSettings().catch(() => {});
renderFilters();
loadJobs(); setInterval(loadJobs, 2000);
const initial = new URLSearchParams(location.search).get("q");
if (initial) { $("#q").value = initial; runSearch(initial); }
