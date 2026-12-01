import { CEMETERY, CEMETERY_EMAIL, SAMPLE_BANNER, DATA_INDEX } from "./config.js";
import { searchIndex, normalizePlotId } from "./search.js";

const appEl = document.getElementById("app");
const yearEl = document.getElementById("year");
if (yearEl) yearEl.textContent = String(new Date().getFullYear());

let index = null;
const blockCache = new Map();

function baseUrl() {
  return `${location.pathname}${location.search ? "" : ""}`.replace(/\?.*$/, "");
}

function sharePersonUrl(id) {
  const url = new URL(location.href);
  url.hash = `#/p/${encodeURIComponent(id)}`;
  url.search = "";
  return url.href;
}

function navigate(hash, replace = false) {
  const target = hash.startsWith("#") ? hash : `#${hash}`;
  if (replace) history.replaceState(null, "", target);
  else location.hash = target;
}

function parseRoute() {
  const params = new URLSearchParams(location.search);
  const p = params.get("p");
  if (p) return { name: "person", id: p, fromQuery: true };

  const raw = (location.hash || "#/").replace(/^#/, "") || "/";
  const path = raw.split("?")[0];
  const parts = path.split("/").filter(Boolean);

  if (parts.length === 0 || parts[0] === "home") return { name: "home" };
  if (parts[0] === "blocks") return { name: "blocks" };
  if (parts[0] === "block" && parts[1]) return { name: "block", id: parts[1] };
  if (parts[0] === "p" && parts[1]) return { name: "person", id: decodeURIComponent(parts[1]) };
  if (parts[0] === "plot" && parts[1]) return { name: "plot", id: decodeURIComponent(parts[1]) };
  if (parts[0] === "background") return { name: "background" };
  return { name: "home" };
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function personById(id) {
  return (index.people || []).find((p) => p.id === id) || null;
}

function plotById(id) {
  const want = normalizePlotId(id);
  return (index.plots || []).find((p) => normalizePlotId(p.id) === want) || null;
}

async function loadIndex() {
  if (index) return index;
  const res = await fetch(DATA_INDEX);
  if (!res.ok) throw new Error(`Could not load cemetery data (${res.status}).`);
  index = await res.json();
  return index;
}

async function loadBlock(id) {
  if (blockCache.has(id)) return blockCache.get(id);
  const meta = (index.blocks || []).find((b) => b.id === id);
  const file = meta?.file || `data/blocks/${id}.json`;
  const res = await fetch(`./${file}`);
  if (!res.ok) throw new Error(`Could not load Block ${id}.`);
  const data = await res.json();
  blockCache.set(id, data);
  return data;
}

function statusLabel(status) {
  if (status === "occupied") return "Occupied";
  if (status === "open") return "Open";
  if (status === "reserved") return "Reserved";
  if (status === "unknown") return "Unknown";
  return status || "";
}

function dateLine(person) {
  const birth = person.birth || "";
  const death = person.death || "";
  if (birth && death) return `${birth} - ${death}`;
  if (death) return death;
  if (birth) return `Born ${birth}`;
  return "";
}

function initialsFor(person) {
  const name = person.nameEn || "";
  const m = name.match(/Sample\s+(.+?)\s+(\d+)$/i);
  if (m) {
    const words = m[1].split(/\s+/).filter(Boolean);
    const letters = words.map((w) => w[0]).join("").slice(0, 2).toUpperCase();
    return letters || "S";
  }
  const words = name.split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "S";
}

function monogramSvg(person) {
  const initials = escapeHtml(initialsFor(person));
  return `<div class="monogram" aria-hidden="true">
    <svg viewBox="0 0 160 200" role="img">
      <rect x="8" y="8" width="144" height="184" rx="4" fill="#efe8da" stroke="#8a8478" stroke-width="2"/>
      <rect x="18" y="18" width="124" height="164" rx="2" fill="none" stroke="#c9c1b0" stroke-width="1"/>
      <text x="80" y="112" text-anchor="middle" font-size="44" font-family="Frank Ruhl Libre, Source Serif 4, serif" fill="#5c574e">${initials}</text>
    </svg>
  </div>`;
}

function banner() {
  return `<div class="sample-banner" role="note">${escapeHtml(SAMPLE_BANNER)}</div>`;
}

function siteHeader(active) {
  const nav = [
    ["#/", "Home", "home"],
    ["#/blocks", "Blocks", "blocks"],
    ["#/background", "Background", "background"],
  ];
  const links = nav
    .map(([href, label, key]) => {
      const isActive = active === key || (key === "blocks" && active === "block");
      return `<a href="${href}"${isActive ? ' aria-current="page"' : ""}>${label}</a>`;
    })
    .join("");
  return `
    ${banner()}
    <header class="site-header">
      <div class="brand">
        <a href="#/" class="site-title">Anshe Sfard Cemetery</a>
        <p class="site-sub">Akron, Ohio</p>
      </div>
      <nav class="site-nav" aria-label="Primary">${links}</nav>
    </header>
  `;
}

function siteFooter() {
  return "";
}

function askMailto(plotId) {
  const subject = `Question about plot ${plotId}`;
  const body = `Hello,\n\nI would like to ask about plot ${plotId} at Anshe Sfard Cemetery, 310 Swartz Rd, Akron, Ohio.\n\nThank you.\n`;
  return `mailto:${CEMETERY_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function searchBox(value = "", autofocus = false) {
  return `
    <form class="search-form" role="search" action="#/" method="get">
      <label class="search-label" for="q">Search by name</label>
      <input id="q" name="q" class="search-input" type="search"
        placeholder="English or Hebrew name"
        autocomplete="off" spellcheck="false"
        value="${escapeHtml(value)}"
        ${autofocus ? "autofocus" : ""} />
    </form>
    <div id="search-results" class="search-results" hidden></div>
  `;
}

function renderSearchResults(results, q) {
  const box = document.getElementById("search-results");
  if (!box) return;
  if (!q.trim()) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  const people = results.people;
  const plots = results.plots;
  if (!people.length && !plots.length) {
    box.hidden = false;
    box.innerHTML = `<p class="empty">No matches for "${escapeHtml(q)}" in this sample.</p>`;
    return;
  }
  const peopleItems = people
    .map((p) => {
      const dates = dateLine(p);
      const he = p.nameHe
        ? `<span class="he" lang="he" dir="rtl">${escapeHtml(p.nameHe)}</span>`
        : "";
      return `<li>
        <a href="#/p/${encodeURIComponent(p.id)}">
          <span class="result-name">${escapeHtml(p.nameEn)} ${he}</span>
          <span class="result-meta">${escapeHtml(p.plotId)}${dates ? " · " + escapeHtml(dates) : ""}</span>
        </a>
      </li>`;
    })
    .join("");
  const plotItems = plots
    .filter((pl) => !people.some((p) => p.plotId === pl.id))
    .map((pl) => {
      const label =
        pl.status === "reserved"
          ? "Reserved"
          : pl.status === "open"
            ? "Open plot"
            : pl.status === "unknown"
              ? "Unknown"
              : "Plot";
      return `<li>
        <a href="#/plot/${encodeURIComponent(pl.id)}">
          <span class="result-name">${escapeHtml(pl.id)}</span>
          <span class="result-meta">${escapeHtml(label)}</span>
        </a>
      </li>`;
    })
    .join("");
  box.hidden = false;
  box.innerHTML = `
    ${people.length ? `<p class="result-kicker">People</p><ul class="result-list">${peopleItems}</ul>` : ""}
    ${plotItems ? `<p class="result-kicker">Plots</p><ul class="result-list">${plotItems}</ul>` : ""}
  `;
}

function bindSearch(initial = "") {
  const input = document.getElementById("q");
  const form = document.querySelector(".search-form");
  if (!input) return;
  const run = () => renderSearchResults(searchIndex(index, input.value), input.value);
  input.addEventListener("input", run);
  input.addEventListener("search", run);
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const results = searchIndex(index, input.value);
      if (results.people.length === 1 && results.plots.length <= 1) {
        navigate(`#/p/${encodeURIComponent(results.people[0].id)}`);
      } else {
        run();
      }
    });
  }
  if (initial) run();
}

function viewHome() {
  const blockLinks = (index.blocks || [])
    .map(
      (b) =>
        `<a class="text-link" href="#/block/${encodeURIComponent(b.id)}">${escapeHtml(b.label)}</a>
         <span class="quiet"> (${b.plotCount} plots in this preview)</span>`
    )
    .join("");
  return `
    ${siteHeader("home")}
    <section class="page home">
      <p class="eyebrow">Find a grave</p>
      <h1>Search the cemetery</h1>
      <p class="lede">Look up a name in English or Hebrew. This preview uses sample names only, so that the design can be tried before the real inventory is ready.</p>
      ${searchBox("", true)}
      <p class="address">${escapeHtml(CEMETERY.address)}</p>
      <p class="home-links">${blockLinks}. <a class="text-link" href="#/background">Background of the Cemetery</a>.</p>
    </section>
  `;
}

function viewBlocks() {
  const cards = (index.blocks || [])
    .map((b) => {
      return `<a class="block-card" href="#/block/${encodeURIComponent(b.id)}">
        <h2>${escapeHtml(b.label)}</h2>
        <p>${b.plotCount} plots</p>
        <p class="quiet">${b.occupied} occupied · ${b.open} open · ${b.reserved} reserved · ${b.unknown} unknown</p>
      </a>`;
    })
    .join("");
  return `
    ${siteHeader("blocks")}
    <section class="page">
      <p class="eyebrow">Index</p>
      <h1>Blocks</h1>
      <p class="lede">This preview includes the pilot block only. Every plot has a stable ID, including open and reserved plots.</p>
      <div class="block-grid">${cards}</div>
    </section>
  `;
}

function legend() {
  return `<ul class="legend" aria-label="Plot legend">
    <li><span class="swatch occupied"></span> Occupied</li>
    <li><span class="swatch open"></span> Open</li>
    <li><span class="swatch reserved"></span> Reserved</li>
    <li><span class="swatch unknown"></span> Unknown</li>
  </ul>`;
}

function viewBlock(block) {
  const w = 64;
  const h = 44;
  const gap = 6;
  const pad = 16;
  const cols = block.cols;
  const rows = block.rows;
  const width = pad * 2 + cols * w + (cols - 1) * gap;
  const height = pad * 2 + rows * h + (rows - 1) * gap + 28;

  const cells = (block.plots || [])
    .map((plot) => {
      const c = plot.number - 1;
      const r = plot.row - 1;
      const x = pad + c * (w + gap);
      const y = pad + 22 + r * (h + gap);
      const href =
        plot.status === "occupied" && plot.personId
          ? `#/p/${encodeURIComponent(plot.personId)}`
          : `#/plot/${encodeURIComponent(plot.id)}`;
      const label = plot.status === "reserved" ? "Reserved" : plot.id;
      return `<a href="${href}" class="plot-cell">
        <rect class="plot ${escapeHtml(plot.status)}" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>
        <text x="${x + w / 2}" y="${y + h / 2 + 4}" text-anchor="middle">${escapeHtml(plot.id)}</text>
      </a>`;
    })
    .join("");

  const rowLabels = Array.from({ length: rows }, (_, i) => {
    const y = pad + 22 + i * (h + gap) + h / 2 + 4;
    return ""; // plot IDs already include the row
  }).join("");

  return `
    ${siteHeader("block")}
    <section class="page">
      <p class="eyebrow"><a href="#/blocks">Blocks</a></p>
      <h1>${escapeHtml(block.label)}</h1>
      <p class="lede">Each square is a plot. Open plots can be browsed. Reserved plots are marked without a name. This grid is sample data.</p>
      ${legend()}
      <div class="map-stage" tabindex="0" aria-label="Block ${escapeHtml(block.id)} plot grid">
        <svg class="plot-map" viewBox="0 0 ${width} ${height}" role="img" aria-label="Plots in ${escapeHtml(block.label)}">
          ${cells}
          ${rowLabels}
        </svg>
      </div>
      <p class="map-hint">Swipe sideways to see the full row.</p>
    </section>
  `;
}

function viewPerson(person) {
  const dates = dateLine(person);
  const heDate = person.deathHe
    ? `<p class="he-date" lang="he" dir="rtl">${escapeHtml(person.deathHe)}</p>`
    : "";
  const heName = person.nameHe
    ? `<p class="person-he" lang="he" dir="rtl">${escapeHtml(person.nameHe)}</p>`
    : "";
  const share = sharePersonUrl(person.id);
  return `
    ${siteHeader("person")}
    <article class="page card-page">
      <p class="eyebrow"><a href="#/block/${encodeURIComponent((person.plotId || "A").split("-")[0])}">${escapeHtml(person.plotId || "")}</a></p>
      <div class="person-layout">
        ${monogramSvg(person)}
        <div class="person-body">
          <h1>${escapeHtml(person.nameEn)}</h1>
          ${heName}
          ${dates ? `<p class="dates">${escapeHtml(dates)}</p>` : ""}
          ${heDate}
          <p class="plot-ref">Plot <a href="#/plot/${encodeURIComponent(person.plotId)}">${escapeHtml(person.plotId)}</a></p>
          <div class="share">
            <label for="share-url">Share link</label>
            <div class="share-row">
              <input id="share-url" type="text" readonly value="${escapeHtml(share)}" />
              <button type="button" class="btn" data-copy="${escapeHtml(share)}">Copy link</button>
            </div>
            <p class="quiet">You can also open this card with ?p=${escapeHtml(person.id)}</p>
          </div>
        </div>
      </div>
    </article>
  `;
}

function viewPlot(plot) {
  const blockId = plot.block || plot.id.split("-")[0];
  if (plot.status === "occupied" && plot.personId) {
    const person = personById(plot.personId);
    if (person) return viewPerson(person);
  }

  let body = "";
  if (plot.status === "open") {
    body = `
      <h1>Plot ${escapeHtml(plot.id)}</h1>
      <p class="status-pill open">Open</p>
      <p class="lede">This plot is open. There is no reservation or payment on this website. To ask about it, write to the shul and mention the plot ID.</p>
      <p><a class="btn btn-primary" href="${askMailto(plot.id)}">Ask about this plot</a></p>
      <p class="quiet">The contact address is a placeholder until the shul email is set.</p>
    `;
  } else if (plot.status === "reserved") {
    body = `
      <h1>Reserved</h1>
      <p class="status-pill reserved">Reserved</p>
      <p class="lede">Plot ${escapeHtml(plot.id)} is reserved. The name is not shown here.</p>
    `;
  } else {
    body = `
      <h1>Plot ${escapeHtml(plot.id)}</h1>
      <p class="status-pill unknown">Unknown</p>
      <p class="lede">This plot is in the sample map, but its status has not been confirmed.</p>
    `;
  }

  return `
    ${siteHeader("plot")}
    <article class="page card-page">
      <p class="eyebrow"><a href="#/block/${encodeURIComponent(blockId)}">Block ${escapeHtml(blockId)}</a></p>
      ${body}
    </article>
  `;
}

const BACKGROUND_HTML = `
  <p>This is the cemetery of Anshe Sfard - Revere Road Synagogue, here in Akron, Ohio. You will find it at 310 Swartz Rd, Akron, Ohio. It sits on Swartz Road, next to other Jewish cemeteries, in a quiet corner of our city.</p>
  <p>It is a place of rest. It is also a place of memory.</p>
  <p>Our congregation was founded in 1915, on Raymond Street. Over the years the shul moved to Euclid Avenue and Copley Road, and in 1975 we dedicated our home on Revere Road. The cemetery came a bit later. Anshe Sfard established it in 1924.</p>
  <p>Among the earliest recorded burials is David Friedman, who died on May 13, 1924.</p>
  <p>The cemetery is still in use today. More than 600 memorials have been recorded here, and our families are still laid to rest in this ground.</p>
  <p>For the Akron Jewish community, this ground is holy. Generations of our families rest here. Many of them built our shul and our community.</p>
  <p>In October 2018, on Simchat Torah, Rabbi Mendy Sasonkin was laid to rest here. He led our shul from 1995.</p>
  <p>People come here to remember. They come on a yahrzeit. They come before the Yomim Noraim. They come on a quiet day, when they simply miss someone.</p>
  <p>When you stand at a loved one's grave, you feel the connection. Parents, grandparents, and children are all part of one family story.</p>
  <p>This website helps you find your loved ones and stay connected to them. It is a way to carry their memory forward.</p>
  <p>May their memory be a blessing, and may we continue what they started.</p>
`;

function viewBackground() {
  return `
    ${siteHeader("background")}
    <article class="page prose">
      <p class="eyebrow">About this ground</p>
      <h1>Background of the Cemetery</h1>
      ${BACKGROUND_HTML}
    </article>
  `;
}

function viewError(message) {
  return `
    ${siteHeader("home")}
    <section class="page">
      <h1>Something is missing</h1>
      <p>${escapeHtml(message)}</p>
      <p><a href="#/">Return to search</a></p>
    </section>
  `;
}

function bindPage() {
  const copyBtn = document.querySelector("[data-copy]");
  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      const value = copyBtn.getAttribute("data-copy") || "";
      try {
        await navigator.clipboard.writeText(value);
        copyBtn.textContent = "Copied";
        setTimeout(() => {
          copyBtn.textContent = "Copy link";
        }, 1600);
      } catch {
        const input = document.getElementById("share-url");
        if (input) {
          input.focus();
          input.select();
        }
      }
    });
  }
  bindSearch();
}

async function render() {
  if (!appEl) return;
  try {
    await loadIndex();
    const route = parseRoute();
    let html = "";
    if (route.name === "home") html = viewHome();
    else if (route.name === "blocks") html = viewBlocks();
    else if (route.name === "block") {
      const block = await loadBlock(route.id);
      html = viewBlock(block);
    } else if (route.name === "person") {
      const person = personById(route.id);
      html = person ? viewPerson(person) : viewError("That sample person was not found.");
    } else if (route.name === "plot") {
      const plot = plotById(route.id);
      html = plot ? viewPlot(plot) : viewError("That plot was not found.");
    } else if (route.name === "background") html = viewBackground();
    else html = viewHome();

    appEl.innerHTML = html;
    bindPage();
    window.scrollTo(0, 0);
  } catch (err) {
    appEl.innerHTML = viewError(err.message || "The preview could not be loaded.");
    console.error(err);
  }
}

window.addEventListener("hashchange", render);
document.documentElement.classList.add("js-ready");
const fallback = document.querySelector(".nojs-fallback");
if (fallback) fallback.hidden = true;
render();
