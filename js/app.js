import { adminPage, bindAdminBar, bindAdminPage, isAdmin, applyReservations, loadReservations, loadOverrides, mergeOverrides, openEditor } from "./admin.js";
import { initMenu } from "./menu.js";
import { CEMETERY_EMAIL, DATA_INDEX, LOCATION_URLS } from "./config.js";
import { searchIndex, normalizePlotId } from "./search.js";

import { chooseTitle } from "./tile-text.js";
import { cemeteryMap, bindOverview } from "./overview.js";
import { namesTable, bindNames } from "./names.js";

const appEl = document.getElementById("app");
let index = null;
let staticIndex;
let layout;
let indexIsAdmin;
let peopleById, plotsById, publicIndex;
const blockCache = new Map();

function recordPath(person) {
  const plot = plotById(person.plotId);
  return `#/p/${plot.id}${plot.personIds.length > 1 ? "/" + person.id : ""}`;
}

function sharePersonUrl(person) {
  const url = new URL(location.href);
  url.hash = recordPath(person);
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
  if (parts[0] === "overview") {
    const query = new URLSearchParams(raw.split("?")[1]);
    return { name: "overview", focus: query.get("focus"), record: query.get("record") };
  }
  if (["names", "admin"].includes(parts[0])) return { name: parts[0] };
  if (path === "/location") return { name: "location" };
  if (parts[0] === "sections") return { name: "sections" };
  if (parts[0] === "section" && parts[1]) return { name: "section", id: parts[1], focus: new URLSearchParams(raw.split("?")[1]).get("focus") };
  if (parts[0] === "p" && parts[1]) return { name: "person", id: decodeURIComponent(parts[1]), record: parts[2] };
  if (parts[0] === "plot" && parts[1]) return { name: "plot", id: decodeURIComponent(parts[1]) };
  if (parts[0] === "dedication") return { name: "dedication" };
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

function personById(id, record) {
  return (index.people || []).find((p) => p.plotId === id && (!record || p.id === record)) || null;
}

function plotById(id) {
  const want = normalizePlotId(id);
  return plotsById.get(want) || null;
}

async function loadIndex(freshOverrides, refreshReservations = false) {
  const admin = isAdmin();
  if (!freshOverrides && index && indexIsAdmin === admin) return index;
  if (!staticIndex) {
    const res = await fetch(DATA_INDEX);
    if (!res.ok) throw new Error(`Could not load cemetery data (${res.status}).`);
    staticIndex = await res.json();
  }
  const overrides = freshOverrides ?? await loadOverrides();
  const merged = overrides.length ? mergeOverrides(structuredClone(staticIndex), overrides) : staticIndex;
  const reservations = admin ? await loadReservations(refreshReservations) : new Map();
  if (admin !== isAdmin()) return loadIndex();
  blockCache.clear();
  indexIsAdmin = admin;
  index = reservations.size ? applyReservations(structuredClone(merged), reservations) : merged;
  appEl?.classList.toggle("admin-wrap", overrides.length > 0 || reservations.size > 0);
  peopleById = new Map(index.people.map(p => [p.id, p]));
  plotsById = new Map(index.plots.map(p => [p.id, p]));
  publicIndex = overrides.length ? {
    ...merged, people: merged.people.filter(person => plotById(person.plotId)?.status !== "reserved")
  } : merged;
  return index;
}

export async function refreshData(required = false) {
  const overrides = await loadOverrides(true, required);
  index = null;
  blockCache.clear();
  return { index: await loadIndex(overrides, true), overrides };
}

export async function loadSection(id, freshOverrides) {
  const sourceIndex = index;
  if (!freshOverrides && blockCache.has(id)) return blockCache.get(id);
  const meta = (index.sections || []).find((b) => b.id === id);
  if (meta?.status !== "active") throw new Error("This section map is unavailable.");
  const file = meta.file;
  const res = await fetch(`./${file}`);
  if (!res.ok) throw new Error(`Could not load Section ${id}.`);
  const data = mergeOverrides(await res.json(), freshOverrides ?? await loadOverrides());
  if (isAdmin()) applyReservations(data, await loadReservations());
  if (!freshOverrides && sourceIndex === index) blockCache.set(id, data);
  return data;
}

function statusLabel(status) {
  if (status === "occupied") return "Occupied";
  if (status === "open") return "Open";
  if (status === "reserved") return "Reserved";
  if (status === "unknown") return "Unknown";
  return status || "";
}

const shortMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function displayDate(value) {
  const text = String(value ?? "");
  const timestamp = text.match(/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]) \d{2}:\d{2}:\d{2}$/);
  if (timestamp) {
    const [, year, month, day] = timestamp;
    return `${Number(day)} ${shortMonths[Number(month) - 1]} ${year}`;
  }
  return text.replace(/^(\d{4})\.0+$/, "$1");
}

function dateLine(person) {
  const birth = displayDate(person.birth);
  const death = displayDate(person.death);
  if (birth && death) return `${birth} - ${death}`;
  if (death) return death;
  if (birth) return `Born ${birth}`;
  return person.findagraveDates || "";
}

function portrait(person) {
  const words = person.nameEn.trim().split(/\s+/);
  const initials = (words[0][0] || "") + (words.length > 1 ? words.at(-1)[0] : "");
  const url = person.localPhoto;
  return `<div class="portrait"><span aria-hidden="true">${escapeHtml(initials)}</span>
    ${url ? `<img hidden data-local-photo="${escapeHtml(url)}" alt="Headstone record for ${escapeHtml(person.plotId)}">` : ""}</div>`;
}

function siteHeader(active) {
  const nav = [
    ["#/", "Home", ["home"]],
    ["#/overview", "Map", ["overview", "sections", "section", "plot"]],
    ["#/names", "Names", ["names", "person"]],
    ["#/location", "Location", ["location"]],
    ["#/background", "About", ["background", "dedication"]],
  ];
  const links = nav.map(([href, label, routes]) =>
    `<a href="${href}"${routes.includes(active) ? ' aria-current="page"' : ""}>${label}</a>`
  ).join("");
  return `
    <header class="site-header">
      <div class="brand">
        <a href="#/" class="site-title">Anshe Sfard Cemetery</a>
      </div>
      <button type="button" class="menu-toggle" aria-expanded="false" aria-controls="site-menu">Menu</button>
      <nav id="site-menu" class="site-nav" aria-label="Primary">${links}</nav>
    </header>
  `;
}

function askMailto(plotId) {
  const subject = `Question about plot ${plotId}`;
  const body = `Hello,\n\nI would like to ask about plot ${plotId} at Anshe Sfard Cemetery, 310 Swartz Rd, Akron, Ohio.\n\nThank you.\n`;
  return `mailto:${CEMETERY_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

const iconPaths = {
  search: '<circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>',
  map: '<path d="m2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17"/>',
  book: '<path d="M12 5Q7 2 2 4v15q5-2 10 1 5-3 10-1V4q-5-2-10 1Zm0 0v15"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/>',
};

function lineIcon(kind) {
  return `<svg aria-hidden="true" focusable="false" width="24" height="24" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${iconPaths[kind]}</svg>`;
}

function searchBox() {
  return `
    <form class="search-form" role="search" action="#/" method="get">
      <label class="search-label" for="q">Search burial records</label>
      <p class="search-hint" id="search-hint">For example: Haberman or 2-J-10</p>
      <div class="search-row">
        <div class="search-field">${lineIcon("search")}
          <input id="q" name="q" class="search-input" type="search" dir="auto" autocomplete="off"
            spellcheck="false" placeholder="Name or plot ID" aria-describedby="search-hint">
        </div>
        <button type="submit">Search</button>
      </div>
    </form>
    <div id="search-results" class="search-results" hidden></div>
  `;
}

function overviewPath(plotId, record) {
  const query = new URLSearchParams({ focus: plotId });
  if (record) query.set("record", record);
  return `#/overview?${query}`;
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
    box.innerHTML = `<p class="empty">No matches for "${escapeHtml(q)}" in the cemetery records.</p>`;
    return;
  }
  const peopleItems = people
    .map((p) => {
      const dates = dateLine(p);
      const he = p.nameHe
        ? `<span class="he" lang="he" dir="rtl">${escapeHtml(p.nameHe)}</span>`
        : "";
      return `<li>
        <a href="${escapeHtml(overviewPath(p.plotId, p.id))}">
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
        <a href="${escapeHtml(overviewPath(pl.id))}">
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

function bindSearch(onResults) {
  const input = document.getElementById("q");
  const form = document.querySelector(".search-form");
  if (!input) return;
  const run = () => {
    const results = searchIndex(publicIndex, input.value);
    renderSearchResults(results, input.value);
    onResults?.(results, input.value.trim());
    return results;
  };
  input.addEventListener("input", run);
  input.addEventListener("search", run);
  const resultBox = document.getElementById("search-results");
  resultBox.addEventListener("click", e => {
    const link = e.target.closest("a");
    if (link?.hash === location.hash && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      input.value = "";
      run();
      document.querySelector('[data-zoom="reset"]').click();
    }
  });
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const results = run();
      if (results.people.length + results.plots.length !== 1) return;
      resultBox.querySelector("a").click();
    });
  }
}

function viewHome() {
  const { name, nameHe } = index.cemetery;
  const cards = [
    ["#/overview", "map", "Cemetery Map", "See all sections and the road"],
    ["#/names", "book", "Burial Records", "Browse the list of names"],
    ["#/location", "pin", "Visit the Cemetery", "Address, map and directions"],
  ];
  return `${siteHeader("home")}
    <main class="page home">
      <section class="hero" aria-labelledby="cemetery-name">
        <p class="location">Akron, Ohio</p>
        <h1 id="cemetery-name">${escapeHtml(name)}</h1>
        <p class="hero-he" lang="he" dir="rtl">${escapeHtml(nameHe)}</p>
        ${searchBox()}
        <p class="address">310 Swartz Rd, Akron, OH 44319
          <a href="https://www.google.com/maps/dir/?api=1&amp;destination=310+Swartz+Rd+Akron+OH+44319"
            target="_blank" rel="noopener" aria-label="Directions (opens in a new tab)">Directions</a></p>
      </section>
      <nav class="quick-cards" aria-label="Explore the cemetery">
        ${cards.map(([href, icon, title, description]) => `<a href="${href}">
          ${lineIcon(icon)}<strong>${title}</strong><span>${description}</span></a>`).join("")}
      </nav>
      <nav class="section-links" aria-label="Cemetery sections">
        <a href="#/sections">Browse by section</a>
        ${index.sections.map(section => `<a href="#/section/${section.id}">${escapeHtml(section.label)}</a>`).join("")}
      </nav>
      <section class="memorial" aria-labelledby="memorial-name">
        <p class="eyebrow">In Loving Memory</p>
        <h2 id="memorial-name">David Rabinovitz, of blessed memory</h2>
        <p class="memorial-family">and his family</p>
        <a href="#/dedication">Read the dedication</a>
      </section>
    </main>`;
}

function thumbnail(block) {
  const plots = index.plots.filter(plot => plot.section === block.id);
  return `<div class="atlas-art" aria-hidden="true">${miniRows(block.columns, plots)}</div>`;
}

function sectionCards() {
  return `<div class="section-cards">${index.sections.map(section =>
    `<a class="section-card" href="#/section/${section.id}">
      ${thumbnail(section)}<strong>${escapeHtml(section.label)}</strong>
      <span>${section.columnsLabel} · ${section.plotCount} plots →</span></a>`
  ).join("")}</div>`;
}

function viewSections() {
  return `${siteHeader("sections")}<main class="page"><h1>Sections</h1>${sectionCards()}</main>`;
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
  return plots.filter(plot => plot.column === row).sort((a, b) => a.number.localeCompare(b.number, "en", { numeric: true }));
}

function miniRows(rows, plots, selected) {
  return `<div class="mini-columns">${rows.map(column =>
    `<div class="mini-column"><span>${column}</span>${rowPlots(plots, column).map(plot =>
      `<i class="stone ${plot.status}${plot.id === selected ? " selected" : ""}"></i>`).join("")}</div>`
  ).join("")}</div>`;
}

function tileInfo(plot, width = 114, size = 15, maxLines = 3) {
  const reservedFor = plot.status === "reserved" && isAdmin() && plot.reservedFor;
  const names = plot.status === "occupied"
    ? plot.personIds.map(id => peopleById.get(id).nameEn) : reservedFor ? [reservedFor] : [];
  const label = chooseTitle(names, width, size, maxLines);
  const route = !isAdmin() && plot.status === "occupied" && names.length === 1 ? "p" : "plot";
  return {
    title: label || (plot.status === "reserved" ? "Reserved" : ""),
    aria: [plot.id, reservedFor ? `Reserved for ${reservedFor}` : label, statusLabel(plot.status)].filter(Boolean).join(", "),
    href: `#/${route}/${plot.id}`
  };
}

function mapStage(section) {
  const columns = section.columns.map((column, i) => {
    const plots = rowPlots(section.plots, column);
    const cells = plots.map((plot, j) => {
      const tile = tileInfo(plot);
      return `<a class="stone ${plot.status}" href="${tile.href}" data-plot="${plot.id}"
        data-number="${plot.number}" tabindex="${i === 0 && j === 0 ? 0 : -1}"
        aria-label="${escapeHtml(tile.aria)}">${tile.title ? `<span class="tile-name">${escapeHtml(tile.title)}</span>` : ""}<small>${escapeHtml(plot.id)}</small></a>`;
    }).join("");
    return `<div class="map-column" role="group" aria-label="Column ${column}">
      <strong><span class="column-prefix">Column </span>${column}</strong>${cells}</div>`;
  }).join("");
  return `${legend()}<div class="column-picker" role="group" aria-label="Focus a column"><span>Go to column</span>
    ${section.columns.map(col => `<button type="button" data-column="${col}">${col}</button>`).join("")}</div><p class="map-hint">Plot 1 is at the bottom of each column. Select a plot to open its record.</p>
    <div class="map-panel"><div class="map-scroll" role="region" aria-label="${section.label}, columns ${section.columns.join(", ")}">
      <div class="map-stage">${columns}</div></div></div>`;
}

function viewSection(block) {
  return `${siteHeader("section")}<main class="page map-page">
    <nav class="breadcrumb" aria-label="Section location"><a href="#/sections">Sections</a> /
      <span aria-current="page">${block.label}</span></nav><h1>${block.label}</h1>
    ${mapStage(block)}</main>`;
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
  appEl.querySelectorAll("[data-column]").forEach((button, i) => {
    button.addEventListener("click", () => {
      const first = stones[i][0];
      history.replaceState(null, "", location.hash.split("?")[0] + "?focus=" + first.dataset.plot);
      focus(first);
    });
  });
  const target = stones.flat().find(link => link.dataset.plot === focusId);
  if (target) focus(target);
  else scroller.scrollTop = scroller.scrollHeight;
}

function breadcrumb(plot) {
  return `<nav class="breadcrumb" aria-label="Plot location"><a href="#/sections">Sections</a> /
    <a href="#/section/${plot.section}?focus=${plot.id}">Section ${plot.section}</a> / <a href="#/plot/${plot.id}">${plot.id}</a></nav>`;
}

function editButton() {
  return isAdmin() ? '<button type="button" class="admin-button" data-edit>Edit</button>' : "";
}

function notesLine(notes) {
  return notes?.trim() ? `<p class="admin-notes"><strong>Notes</strong> ${escapeHtml(notes)}</p>` : "";
}

function fullMap() {
  return cemeteryMap(index, layout, tileInfo, escapeHtml);
}

function locator(plot) {
  const id = escapeHtml(plot.id);
  return `<figure class="mini"><figcaption>Cemetery map · Plot ${id}</figcaption>
    ${layout[plot.id] ? fullMap() : `<p>Plot ${id} is not mapped.</p>`}</figure>`;
}

function viewOverview(route) {
  const plot = route.focus && plotById(route.focus);
  let selection = "";
  if (plot) {
    const person = route.record && plot.status !== "reserved" && personById(plot.id, route.record);
    const href = person ? recordPath(person) : `#/plot/${plot.id}`;
    const label = person ? `${person.nameEn} · Plot ${plot.id}` : `Plot ${plot.id}`;
    selection = `<p class="map-selection">${layout[plot.id] ? "" : "This plot is not mapped. "}
      <a href="${escapeHtml(href)}">View details for ${escapeHtml(label)}</a></p>`;
  }
  return `${siteHeader("overview")}<main class="page overview-page"><h1>All sections</h1>
    ${searchBox()}${legend()}${selection}${fullMap()}</main>`;
}

function viewPerson(person, plot, active = "person") {
  const dates = dateLine(person);
  const dateSource = !person.birth && !person.death && dates ? " (Find a Grave)" : "";
  const heDate = person.deathHe
    ? `<p class="he-date" lang="he" dir="rtl">${escapeHtml(person.deathHe)}</p>`
    : "";
  const heName = person.nameHe
    ? `<p class="person-he" lang="he" dir="rtl">${escapeHtml(person.nameHe)}</p>`
    : "";
  const share = sharePersonUrl(person);
  return `
    ${siteHeader(active)}
    <article class="page card-page">
      ${breadcrumb(plot)}
      <div class="person-layout">
        ${portrait(person)}
        <div class="person-body">
          <h1>${escapeHtml(person.nameEn)}</h1>${editButton()}
          ${notesLine(plot.notes)}${notesLine(person.notes)}
          ${heName}
          ${dates ? `<p class="dates">${escapeHtml(dates)}${dateSource}</p>` : ""}
          ${heDate}
          ${plot.status === "unknown" ? "<p>Plot status · Unknown</p>" : ""}
          ${person.writeup ? `<p class="writeup" dir="auto">${escapeHtml(person.writeup)}</p>` : ""}
          ${person.findagraveUrl ? `<p><a class="fag-link" href="${escapeHtml(person.findagraveUrl)}" rel="noopener noreferrer">Find a Grave</a></p>` : ""}
          <div class="share">
            <label for="share-url">Share link</label>
            <div class="share-row">
              <input id="share-url" type="text" readonly value="${escapeHtml(share)}" />
              <button type="button" class="btn" data-copy="${escapeHtml(share)}">Copy link</button>
            </div>
          </div>
        </div>
      </div>
      ${locator(plot)}
    </article>
  `;
}

function viewPlot(plot, block) {
  if (plot.status === "occupied" && plot.personIds.length === 1) {
    return viewPerson(block.people.find(person => person.id === plot.personIds[0]), plot, "plot");
  }
  let body = "";
  if (plot.status === "open") {
    body = `
      <h1>Plot ${escapeHtml(plot.id)}</h1>
      <p class="status-pill open">Open</p>
      <p class="lede">This plot is open. There is no reservation or payment on this website. To ask about it, write to the shul and mention the plot ID.</p>
      <p><a class="btn btn-primary" href="${askMailto(plot.id)}">Ask about this plot</a></p>
    `;
  } else if (plot.status === "occupied") {
    body = `<h1>Plot ${escapeHtml(plot.id)}</h1><p class="status-pill">Occupied</p>`;
  } else if (plot.status === "reserved") {
    body = `
      <h1>Reserved</h1>
      <p class="status-pill reserved">Reserved</p>
      ${isAdmin() && plot.reservedFor
        ? `<p><strong>Reserved for:</strong> ${escapeHtml(plot.reservedFor)} <small class="admin-private-note">Visible to admins only</small></p>`
        : `<p class="lede">Plot ${escapeHtml(plot.id)} is reserved. The name is not shown here.</p>`}
    `;
  } else {
    body = `
      <h1>Plot ${escapeHtml(plot.id)}</h1>
      <p class="status-pill unknown">Unknown</p>
      <p class="lede">The status of this plot is still being checked.</p>
    `;
  }

  const records = plot.personIds.map(id => block.people.find(person => person.id === id));
  if (records.length && plot.status !== "reserved") {
    body += `<ul>${records.map(person =>
      `<li><a href="${recordPath(person)}">${escapeHtml(person.nameEn)}</a></li>`
    ).join("")}</ul>`;
  }
  return `
    ${siteHeader("plot")}
    <article class="page card-page">
      ${breadcrumb(plot)}
      ${body.replace("</h1>", "</h1>" + editButton())}
      ${notesLine(plot.notes)}
      ${locator(plot)}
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
  <p><a class="article-link" href="#/dedication">Read the dedication</a></p>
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

function viewDedication() {
  return `
    ${siteHeader("dedication")}
    <article class="page prose dedication">
      <h1>In Memory of David Rabinovitz, of Blessed Memory, and His Family</h1>
      <p>We are honored to dedicate this website, and the Anshe Sfard Cemetery at 310 Swartz Rd in Akron, in memory of David Rabinovitz, of blessed memory, and his family.</p>
      <p>When you come to visit a loved one here, or look up a name on this site, we hope you'll remember David and his family too.</p>
      <p>May their memory be a blessing for all of us.</p>
      <p><em>Anshe Sfard - Revere Road Synagogue, Akron, Ohio</em></p>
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

function viewLocation() {
  return siteHeader("location") + `
    <main class="page">
      <h1>Location</h1>
      <p>Anshe Sfard Cemetery, 310 Swartz Rd, Akron, OH 44319</p>
      <div class="location-controls" role="group" aria-label="Map view">
        <button type="button" data-view="map" aria-pressed="true">Map</button>
        <button type="button" data-view="satellite" aria-pressed="false">Satellite</button>
      </div>
      <iframe class="location-map" src="${escapeHtml(LOCATION_URLS.map)}" title="Map of Anshe Sfard Cemetery"
        loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>
      <p class="location-links">
        <a href="${escapeHtml(LOCATION_URLS.open)}" target="_blank" rel="noopener">Open in Google Maps</a>
        <a href="${escapeHtml(LOCATION_URLS.directions)}" target="_blank" rel="noopener">Directions</a>
      </p>
    </main>`;
}

function bindLocation() {
  const frame = appEl.querySelector(".location-map");
  const buttons = appEl.querySelectorAll(".location-controls button");
  for (const button of buttons) {
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      const view = button.dataset.view;
      frame.title = view === "satellite" ? "Satellite view of Anshe Sfard Cemetery" : "Map of Anshe Sfard Cemetery";
      frame.src = LOCATION_URLS[view];
      for (const choice of buttons) choice.setAttribute("aria-pressed", String(choice === button));
    });
  }
}

function bindPage(route) {
  bindAdminBar(render);
  if (route.name === "admin") bindAdminPage(render);
  const edit = appEl.querySelector("[data-edit]");
  if (edit) {
    const plot = plotById(route.id);
    edit.onclick = () => openEditor(plot, plot.personIds.map(id => peopleById.get(id)), refreshData, () => {
      if (route.name === "person" && !personById(route.id, route.record) && parseRoute().name === "person")
        navigate(`#/plot/${plot.id}`, true);
      return render();
    });
  }
  if (route.name === "location") bindLocation();
  const panel = appEl.querySelector(".overview-panel");
  if (panel) {
    const mark = bindOverview(panel, layout);
    const plot = plotById(route.focus || route.id);
    const selected = plot ? [plot.id] : [];
    mark(selected);
    if (route.name === "overview") {
      const selection = appEl.querySelector(".map-selection");
      bindSearch(({people, plots}, query) => {
        if (selection) selection.hidden = Boolean(query);
        mark(query ? [...people.map(p => p.plotId), ...plots.map(p => p.id)] : selected);
      });
    }
  } else if (route.name === "home") bindSearch();
  if (route.name === "names") bindNames(publicIndex, plotById, recordPath, escapeHtml, statusLabel);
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
}

let revision = 0;
async function render() {
  const current = ++revision;
  if (!appEl) return;
  if (indexIsAdmin && !isAdmin()) {
    appEl.replaceChildren();
    index = peopleById = plotsById = null;
    blockCache.clear();
  }
  try {
    await loadIndex();
    const route = parseRoute();
    if (!layout && ["overview", "person", "plot"].includes(route.name)) {
      const response = await fetch("./data/layout.json");
      if (!response.ok) throw new Error("Could not load the cemetery map.");
      layout = await response.json();
    }
    let html = "";
    if (route.name === "home") html = viewHome();
    else if (route.name === "admin") html = siteHeader("admin") + adminPage();
    else if (route.name === "overview") html = viewOverview(route);
    else if (route.name === "names") html = siteHeader("names") + namesTable();
    else if (route.name === "location") html = viewLocation();
    else if (route.name === "sections") html = viewSections();
    else if (route.name === "section") {
      const block = await loadSection(route.id);
      html = viewSection(block);
    } else if (route.name === "person") {
      const person = personById(route.id, route.record);
      if (person) {
        const plot = plotById(person.plotId);
        const block = await loadSection(plot.section);
        html = plot.status === "reserved" ? viewPlot(plot, block)
          : viewPerson(block.people.find(record => record.id === person.id), plot);
      } else html = viewError("That person was not found.");
    } else if (route.name === "plot") {
      const plot = plotById(route.id);
      html = plot ? viewPlot(plot, await loadSection(plot.section)) : viewError("That plot was not found.");
    } else if (route.name === "background") html = viewBackground();
    else if (route.name === "dedication") html = viewDedication();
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

if (appEl) {
  initMenu();
  const fallback = document.querySelector(".nojs-fallback");
  if (fallback) fallback.hidden = true;
  window.addEventListener("hashchange", render);
  const personParam = new URLSearchParams(location.search).get("p");
  if (personParam) history.replaceState(null, "", `${location.pathname}#/p/${encodeURIComponent(personParam)}`);
  render();
}
