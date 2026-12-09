import { formatName } from "./name-format.js";
import { searchIndex } from "./search.js";

const fields = ["Name", "Section", "Plot ID", "Status"];
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export function compareSortKeys(left, right, direction = 1) {
  if (!left || !right) return Number(!left) - Number(!right);
  const leftParts = left.split("|");
  const rightParts = right.split("|");
  const sharedLength = Math.min(leftParts.length, rightParts.length);
  for (let i = 0; i < sharedLength; i++) {
    const order = collator.compare(leftParts[i], rightParts[i]);
    if (order) return direction * order;
  }
  return direction * (leftParts.length - rightParts.length);
}

export function namesTable() {
  return `<main class="page names-page"><h1>Names</h1>
    <label class="search-label" for="names-query">Search cemetery records</label>
    <input type="search" id="names-query" class="search-input" placeholder="Name or plot ID" dir="auto">
    <p id="names-count" aria-live="polite"></p>
    <table><thead><tr>${fields.map((f,i) =>
      `<th scope="col"><button type="button" data-sort="${i}">${f}</button></th>`).join("")}
    </tr></thead><tbody></tbody></table></main>`;
}

export function bindNames(index, plotById, recordPath, escape, statusLabel) {
  const root = document.querySelector(".names-page");
  const input = root.querySelector("input");
  const buttons = [...root.querySelectorAll("[data-sort]")];
  let field = 0, direction = 1;
  function makeRow(person) {
    const plot = plotById(person.plotId);
    const { display, sortKey } = formatName(person.nameEn);
    return { person, sortKey, cells: [display, plot.section, plot.id, statusLabel(plot.status)] };
  }
  function update() {
    let people = index.people;
    if (input.value.trim()) {
      const matches = searchIndex(index, input.value);
      const plotIds = new Set(matches.plots.map(p => p.id));
      const records = new Set(matches.people);
      people = people.filter(p => records.has(p) || plotIds.has(p.plotId));
    }
    const rows = people.map(makeRow);
    rows.sort((a, b) => {
      if (field === 0) return compareSortKeys(a.sortKey, b.sortKey, direction);
      return direction * collator.compare(a.cells[field], b.cells[field])
        || compareSortKeys(a.sortKey, b.sortKey);
    });
    root.querySelector("tbody").innerHTML = rows.map(({person, cells}) =>
      `<tr><td><a href="${recordPath(person)}">${escape(cells[0])}</a></td>${cells.slice(1).map(c =>
        `<td>${escape(c)}</td>`).join("")}</tr>`).join("");
    root.querySelector("#names-count").textContent = rows.length + (rows.length === 1 ? " name" : " names");
    buttons.forEach((b,i) => {
      if (i === field) b.parentElement.setAttribute("aria-sort", direction === 1 ? "ascending" : "descending");
      else b.parentElement.removeAttribute("aria-sort");
    });
  }
  buttons.forEach((b,i) => b.onclick = () => {
    direction = field === i ? -direction : 1;
    field = i;
    update();
  });
  input.addEventListener("input", update);
  update();
}
