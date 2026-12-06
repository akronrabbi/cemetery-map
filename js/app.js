import { CEMETERY_EMAIL, DATA_INDEX } from "./config.js";
import { searchIndex, normalizePlotId } from "./search.js";

const appEl = document.getElementById("app");
let index = null;
const blockCache = new Map();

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
  if (parts[0] === "sections") return { name: "sections" };
  if (parts[0] === "section" && parts[1]) return { name: "section", id: parts[1], focus: new URLSearchParams(raw.split("?")[1]).get("focus") };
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
  return (index.people || []).find((p) => p.plotId === id) || null;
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

async function loadSection(id) {
  if (blockCache.has(id)) return blockCache.get(id);
  const meta = (index.sections || []).find((b) => b.id === id);
  if (meta?.status !== "active") throw new Error("This section map is unavailable.");
  const file = meta.file;
  const res = await fetch(`./${file}`);
  if (!res.ok) throw new Error(`Could not load Section ${id}.`);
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
  return person.findagraveDates || "";
}

function portrait(person) {
  const words = person.nameEn.trim().split(/\s+/);
  const initials = words[0][0] + (words.length > 1 ? words.at(-1)[0] : "");
  const url = person.localPhoto;
  return `<div class="portrait"><span aria-hidden="true">${escapeHtml(initials)}</span>
    ${url ? `<img hidden data-local-photo="${escapeHtml(url)}" alt="Headstone record for ${escapeHtml(person.plotId)}">` : ""}</div>`;
}

function pilotNote() {
  return `<p class="pilot-note">${escapeHtml(index.pilotNote)}</p>`;
}

function siteHeader(active) {
  const nav = [
    ["#/", "Home", "home"],
    ["#/sections", "Sections", "sections"],
    ["#/background", "Background", "background"],
  ];
  const links = nav
    .map(([href, label, key]) => {
      const isActive = active === key || (key === "sections" && active === "section");
      return `<a href="${href}"${isActive ? ' aria-current="page"' : ""}>${label}</a>`;
    })
    .join("");
  return `
    <header class="site-header">
      <div class="brand">
        <a href="#/" class="site-title">Anshe Sfard Cemetery</a>
        <p class="site-sub">Akron, Ohio</p>
      </div>
      <nav class="site-nav" aria-label="Primary">${links}</nav>
    </header>
  `;
}

function askMailto(plotId) {
  const subject = `Question about plot ${plotId}`;
  const body = `Hello,\n\nI would like to ask about plot ${plotId} at Anshe Sfard Cemetery, 310 Swartz Rd, Akron, Ohio.\n\nThank you.\n`;
  return `mailto:${CEMETERY_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function searchBox(value = "", autofocus = false) {
  return `
    <form class="search-form" role="search" action="#/" method="get">
      <label class="search-label" for="q">Search cemetery records</label>
      <input id="q" name="q" class="search-input" type="search"
        placeholder="Name or plot ID" dir="auto"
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
    box.innerHTML = `<p class="empty">No matches for "${escapeHtml(q)}" in the pilot records.</p>`;
    return;
  }
  const peopleItems = people
    .map((p) => {
      const dates = dateLine(p);
      const he = p.nameHe
        ? `<span class="he" lang="he" dir="rtl">${escapeHtml(p.nameHe)}</span>`
        : "";
      return `<li>
        <a href="#/p/${encodeURIComponent(p.plotId)}">
          <span class="result-name">${escapeHtml(p.nameEn)} ${he}</span>
          <span class="result-meta">${escapeHtml(p.plotId)}${dates ? " · " + escapeHtml(dates) : ""}</span>
        </a>
      </li>`;
    })
    .join("");
  const plotItems = plots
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
        navigate(`#/p/${encodeURIComponent(results.people[0].plotId)}`);
      } else if (!results.people.length && results.plots.length === 1) {
        navigate(`#/plot/${results.plots[0].id}`);
      } else {
        run();
      }
    });
  }
  if (initial) run();
}

function viewHome() {
  const { name, nameHe, address } = index.cemetery;
  const active = index.sections.find(block => block.status === "active");
  return `${siteHeader("home")}
    <main class="page home">
      <div class="hero">
        <p class="location">Akron, Ohio</p>
        <h1>${escapeHtml(name)}</h1>
        <p class="hero-he" lang="he" dir="rtl">${escapeHtml(nameHe)}</p>
        ${searchBox()}
        <p class="address">${escapeHtml(address)}</p>
      </div>
      <a class="atlas" href="#/section/${active.id}">
        ${thumbnail(active)}
        <span><strong>Explore the section map</strong><small>${active.label} · ${active.columnsLabel} · ${active.plotCount} plots</small></span>
        <span aria-hidden="true">→</span>
      </a>
      ${pilotNote()}
    </main>`;
}

function thumbnail(block) {
  const plots = index.plots.filter(plot => plot.section === block.id);
  return `<div class="atlas-art" aria-hidden="true">${miniRows(block.columns, plots)}</div>`;
}

function viewSections() {
  const cards = index.sections.map(block => {
    const active = block.status === "active";
    const tag = active ? "a" : "div";
    return `<${tag} class="block-card"${active ? ` href="#/section/${block.id}"` : ""}>
      ${active ? thumbnail(block) : ""}<h2>${escapeHtml(block.label)}</h2><span>${active ? `${block.columnsLabel} · ${block.plotCount} plots →` : "Coming soon"}</span></${tag}>`;
  }).join("");
  return `${siteHeader("sections")}<main class="page"><h1>Sections</h1>
    <div class="block-grid">${cards}</div>${pilotNote()}</main>`;
}

function legend() {
  return `<ul class="legend" aria-label="Plot legend">
    <li><span class="swatch occupied"></span> Occupied</li>
    <li><span class="swatch open"></span> Open</li>
    <li><span class="swatch reserved"></span> Reserved</li>
    <li><span class="swatch unknown"></span> Unknown</li>
  </ul>`;
}

function rowPlots(plots, row) {
  return plots.filter(plot => plot.column === row).sort((a, b) => a.number - b.number);
}

function miniRows(rows, plots, selected) {
  return `<div class="mini-columns">${rows.map(column =>
    `<div class="mini-column"><span>${column}</span>${rowPlots(plots, column).map(plot =>
      `<i class="stone ${plot.status}${plot.id === selected ? " selected" : ""}"></i>`).join("")}</div>`
  ).join("")}</div>`;
}

function mapStage(section) {
  const columns = section.columns.map((column, i) => {
    const plots = rowPlots(section.plots, column);
    const cells = plots.map((plot, j) => {
      const route = plot.personIds.length ? "p" : "plot";
      return `<a class="stone ${plot.status}" href="#/${route}/${plot.id}" data-plot="${plot.id}"
        data-number="${plot.number}" tabindex="${i === 0 && j === 0 ? 0 : -1}"
        aria-label="${plot.id}, ${statusLabel(plot.status)}">${plot.number}</a>`;
    }).join("");
    return `<div class="map-column" role="group" aria-label="Column ${column}">
      <strong>Column ${column}</strong>${cells}</div>`;
  }).join("");
  return `${legend()}<p class="map-hint">Plot 1 is at the bottom of each column. Select a plot to open its record.</p>
    <div class="map-panel"><div class="map-scroll" role="region" aria-label="Section 2, columns E-G">
      <div class="map-stage">${columns}</div></div></div>`;
}

function viewSection(block) {
  return `${siteHeader("section")}<main class="page map-page">
    <nav class="breadcrumb" aria-label="Section location"><a href="#/sections">Sections</a> /
      <span aria-current="page">${block.label}</span></nav><h1>${block.label}</h1>
    ${mapStage(block)}${pilotNote()}</main>`;
}

function bindMap(focusId) {
  const scroller = appEl.querySelector(".map-scroll");
  const groups = [...scroller.querySelectorAll(".map-column")];
  const stones = groups.map(group => [...group.querySelectorAll("a")]);
  let current = stones[0][0];
  function select(link) {
    current.tabIndex = -1;
    current = link;
    current.tabIndex = 0;
  }
  function center(link) {
    link.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" });
  }
  function focus(link) {
    link.focus({ preventScroll: true });
    center(link);
  }
  scroller.addEventListener("focusin", event => {
    if (event.target.matches("a")) {
      select(event.target);
      if (event.target.matches(":focus-visible")) center(event.target);
    }
  });
  scroller.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const row = groups.indexOf(event.target.closest(".map-column"));
    if (row < 0) return;
    const links = stones[row];
    const col = links.indexOf(event.target);
    let next;
    switch (event.key) {
      case "ArrowDown": next = links[Math.max(0, col - 1)]; break;
      case "ArrowUp": next = links[Math.min(links.length - 1, col + 1)]; break;
      case "Home": next = links[0]; break;
      case "End": next = links.at(-1); break;
      case "ArrowLeft":
      case "ArrowRight": {
        const adjacent = stones[row + (event.key === "ArrowLeft" ? -1 : 1)];
        next = adjacent?.find(link => link.dataset.number === current.dataset.number)
          ?? adjacent?.at(-1) ?? current;
        break;
      }
      default: return;
    }
    event.preventDefault();
    focus(next);
  });
  scroller.addEventListener("click", event => {
    const link = event.target.closest("a");
    if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      history.replaceState(null, "", location.hash.split("?")[0] + "?focus=" + link.dataset.plot);
    }
  });
  const target = stones.flat().find(link => link.dataset.plot === focusId);
  if (target) focus(target);
  else scroller.scrollTop = scroller.scrollHeight;
}

function breadcrumb(plot) {
  return `<nav class="breadcrumb" aria-label="Plot location"><a href="#/sections">Sections</a> /
    <a href="#/section/${plot.section}?focus=${plot.id}">Section ${plot.section}</a> / <a href="#/plot/${plot.id}">${plot.id}</a></nav>`;
}

function primaryRecord(block, plot, requestedId) {
  const records = plot.personIds.map(id => block.people.find(person => person.id === id));
  return records.find(person => person.id === requestedId) || records[0];
}

function viewPerson(person, plot, block, requestedId) {
  const dates = dateLine(person);
  const dateSource = !person.birth && !person.death && dates ? " (Find a Grave)" : "";
  const heDate = person.deathHe
    ? `<p class="he-date" lang="he" dir="rtl">${escapeHtml(person.deathHe)}</p>`
    : "";
  const heName = person.nameHe
    ? `<p class="person-he" lang="he" dir="rtl">${escapeHtml(person.nameHe)}</p>`
    : "";
  const share = sharePersonUrl(plot.id);
  return `
    ${siteHeader("person")}
    <article class="page card-page">
      ${breadcrumb(plot)}
      <div class="person-layout">
        ${portrait(person)}
        <div class="person-body">
          <h1>${escapeHtml(person.nameEn)}</h1>
          ${heName}
          ${dates ? `<p class="dates">${escapeHtml(dates)}${dateSource}</p>` : ""}
          ${heDate}
          <p class="writeup" dir="auto">${escapeHtml(person.writeup)}</p>
          ${person.findagraveUrl ? `<p><a class="fag-link" href="${escapeHtml(person.findagraveUrl)}" rel="noopener noreferrer">Find a Grave</a></p>` : ""}
          <figure class="mini"><figcaption>Section ${plot.section} · Column ${plot.column} · Plot ${plot.id}</figcaption>
            <div aria-hidden="true">${miniRows(block.columns, block.plots, plot.id)}</div></figure>
          <div class="share">
            <label for="share-url">Share link</label>
            <div class="share-row">
              <input id="share-url" type="text" readonly value="${escapeHtml(share)}" />
              <button type="button" class="btn" data-copy="${escapeHtml(share)}">Copy link</button>
            </div>
          </div>
        </div>
      </div>
    </article>
  `;
}

function viewPlot(plot, block) {
  let body = "";
  if (plot.status === "open") {
    body = `
      <h1>Plot ${escapeHtml(plot.id)}</h1>
      <p class="status-pill open">Open</p>
      <p class="lede">This plot is open. There is no reservation or payment on this website. To ask about it, write to the shul and mention the plot ID.</p>
      <p><a class="btn btn-primary" href="${askMailto(plot.id)}">Ask about this plot</a></p>
    `;
  } else if (plot.status === "occupied") {
    const person = primaryRecord(block, plot);
    body = `<h1>${escapeHtml(person.nameEn)}</h1><p>Occupied · ${plot.id}</p>
      <p><a href="#/p/${plot.id}">View person record</a></p>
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
      <p class="lede">The status of this plot is still being checked.</p>
    `;
  }

  return `
    ${siteHeader("plot")}
    <article class="page card-page">
      ${breadcrumb(plot)}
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

function bindPage(route) {
  if (route.name === "section") bindMap(route.focus);
  const img = appEl.querySelector("[data-local-photo]");
  if (img) {
    img.onload = () => { img.hidden = false; };
    img.onerror = () => img.remove();
    img.src = img.dataset.localPhoto;
  }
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

let revision = 0;
async function render() {
  const current = ++revision;
  if (!appEl) return;
  try {
    await loadIndex();
    const route = parseRoute();
    let html = "";
    if (route.name === "home") html = viewHome();
    else if (route.name === "sections") html = viewSections();
    else if (route.name === "section") {
      const block = await loadSection(route.id);
      html = viewSection(block);
    } else if (route.name === "person") {
      const person = personById(route.id);
      if (person) {
        const plot = plotById(person.plotId);
        const block = await loadSection(plot.section);
        html = viewPerson(primaryRecord(block, plot, person.id), plot, block, person.id);
      } else html = viewError("That person was not found.");
    } else if (route.name === "plot") {
      const plot = plotById(route.id);
      html = plot ? viewPlot(plot, await loadSection(plot.section)) : viewError("That plot was not found.");
    } else if (route.name === "background") html = viewBackground();
    else html = viewHome();

    if (current !== revision) return;
    appEl.innerHTML = html;
    window.scrollTo({ top: 0, behavior: "instant" });
    bindPage(route);
  } catch (err) {
    if (current !== revision) return;
    appEl.innerHTML = viewError(err.message || "The preview could not be loaded.");
    console.error(err);
  }
}

const fallback = document.querySelector(".nojs-fallback");
if (fallback) fallback.hidden = true;
window.addEventListener("hashchange", render);
const personParam = new URLSearchParams(location.search).get("p");
if (personParam) history.replaceState(null, "", `${location.pathname}#/p/${encodeURIComponent(personParam)}`);
render();
