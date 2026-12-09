import { isAdmin } from "./admin.js";

const labels = { occupied: "Buried", reserved: "Reserved", open: "Open", unknown: "Unknown" };
const colors = { occupied: "#366887", reserved: "#477453", open: "#fffdf6", unknown: "#ece9e3" };
const scripts = new Map();

function loadVendor(format) {
  const sheet = format === "xlsx";
  const available = () => sheet ? globalThis.XLSX : globalThis.jspdf?.jsPDF;
  if (available()) return Promise.resolve();
  if (!scripts.has(format)) {
    const script = document.createElement("script");
    script.src = new URL(sheet ? "./vendor/xlsx.mini.min.js" : "./vendor/jspdf.umd.min.js", import.meta.url);
    const ready = new Promise((resolve, reject) => {
      script.onload = () => available() ? resolve() : reject(new Error("Library unavailable."));
      script.onerror = reject;
      document.head.append(script);
    });
    scripts.set(format, ready.catch(error => {
      scripts.delete(format);
      script.remove();
      throw error;
    }));
  }
  return scripts.get(format);
}

export function downloadButtons() {
  return '<button type="button" class="admin-button" data-download="xlsx">Download spreadsheet</button> ' +
    '<button type="button" class="admin-button" data-download="pdf">Download map (PDF)</button>' +
    '<span role="status" data-download-error></span>';
}

export function bindDownloads(container) {
  for (const button of container.querySelectorAll("[data-download]")) {
    button.onclick = async () => {
      if (!isAdmin() || button.disabled) return;
      const format = button.dataset.download;
      const caption = button.textContent;
      const message = container.querySelector("[data-download-error]");
      message.textContent = "";
      button.disabled = true;
      button.textContent = "Preparing...";
      try {
        const [data] = await Promise.all([collectExportData(), loadVendor(format)]);
        if (!isAdmin()) throw new Error("Session expired.");
        if (format === "xlsx") {
          globalThis.XLSX.writeFile(buildWorkbook(data), `anshe-sfard-cemetery-${data.date}.xlsx`);
        } else {
          buildMapPdf(data).save(`anshe-sfard-cemetery-map-${data.date}.pdf`);
        }
      } catch {
        message.textContent = " Could not prepare the download. Try again.";
      } finally {
        button.disabled = false;
        button.textContent = caption;
      }
    };
  }
}

export async function collectExportData() {
  const { refreshData, loadSection } = await import("./app.js");
  const { index, overrides } = await refreshData(true);
  const [response, ...sections] = await Promise.all([
    fetch(new URL("../data/layout.json", import.meta.url)),
    ...index.sections.map(section => loadSection(section.id, overrides))
  ]);
  if (!response.ok) throw new Error("Could not load map layout.");
  const plots = new Map(index.plots.map(plot => [plot.id, plot]));
  const people = new Map(index.people.map(person => [person.id, person]));
  for (const section of sections) {
    for (const plot of section.plots) plots.set(plot.id, { ...plots.get(plot.id), ...plot });
    for (const person of section.people) people.set(person.id, { ...people.get(person.id), ...person });
  }
  const today = new Date();
  const pad = value => String(value).padStart(2, "0");
  return {
    plots: [...plots.values()], people: [...people.values()], layout: await response.json(),
    edited: new Set(overrides.map(record => record.plotId)),
    date: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
  };
}

function peopleByPlot(data) {
  const groups = new Map();
  for (const person of data.people) {
    if (!groups.has(person.plotId)) groups.set(person.plotId, []);
    groups.get(person.plotId).push(person);
  }
  for (const plot of data.plots) {
    const order = new Map(plot.personIds.map((id, i) => [id, i]));
    groups.get(plot.id)?.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  }
  return groups;
}

export function buildWorkbook(data) {
  const { utils } = globalThis.XLSX;
  const workbook = utils.book_new();
  function addSheet(name, header, rows, widths) {
    const sheet = utils.aoa_to_sheet([header, ...rows]);
    sheet["!cols"] = widths.map(wch => ({ wch }));
    utils.book_append_sheet(workbook, sheet, name);
  }
  const groups = peopleByPlot(data);
  const plots = new Map(data.plots.map(plot => [plot.id, plot]));
  for (const id of groups.keys()) {
    if (plots.has(id)) continue;
    const [section, column, number] = (id || "").split("-");
    plots.set(id, { id, section, column, number, status: "unknown" });
  }
  const compare = new Intl.Collator("en", { numeric: true }).compare;
  const sorted = [...plots.values()].sort((a, b) => compare(a.section, b.section) ||
    compare(a.column, b.column) || compare(a.number, b.number));
  addSheet("Plots", ["Section", "Column", "Plot number", "Full code", "Status", "Name(s)", "Reserved for",
    "Hebrew name(s)", "Birth", "Death", "Hebrew date of death", "Find a Grave dates",
    "Find a Grave URL", "Plot notes", "Person notes", "Person IDs", "Edited", "On overview map"],
    sorted.map(plot => {
      const people = groups.get(plot.id) || [];
      const join = field => people.map(person => person[field] ?? "").join("; ");
      return [plot.section, plot.column, plot.number, plot.id, labels[plot.status] || "Unknown",
        join("nameEn"), plot.reservedFor || "", ...["nameHe", "birth", "death", "deathHe", "findagraveDates", "findagraveUrl"].map(join),
        plot.notes || "", join("notes"), join("id"), data.edited.has(plot.id) ? "Yes" : "No",
        Object.hasOwn(data.layout, plot.id) ? "Yes" : "No"];
    }), [10, 10, 14, 15, 12, 36, 36, 36, 24, 24, 26, 34, 60, 42, 42, 22, 10, 19]);
  const fields = [...new Set(["id", "plotId", "nameEn", "nameHe", "birth", "death", "deathHe",
    "findagraveDates", "findagraveUrl", "aliases", "writeup", "notes", ...data.people.flatMap(Object.keys)])];
  addSheet("People", [...fields, "Plot status"], data.people.map(person => [
    ...fields.map(key => Array.isArray(person[key]) ? person[key].join("; ") : person[key] ?? ""),
    labels[plots.get(person.plotId).status] || "Unknown"
  ]), [...fields.map(key => ({ id: 12, plotId: 15, findagraveUrl: 60, writeup: 70 }[key] || 32)), 14]);
  return workbook;
}

function bounds(cells) {
  return [Math.min(...cells.map(c => c[0])), Math.min(...cells.map(c => c[1])),
    Math.max(...cells.map(c => c[2])), Math.max(...cells.map(c => c[3]))];
}

function drawRoad(doc, x, y) {
  // The overview's U has concentric quarter circles of radius 44 and 20.
  const k = 4 * (Math.SQRT2 - 1) / 3;
  const line = (a, b) => doc.lineTo(x(a), y(b));
  const curve = (a, b, c, d, e, f) => doc.curveTo(x(a), y(b), x(c), y(d), x(e), y(f));
  doc.setFillColor("#cec8bd").moveTo(x(0), y(150));
  line(0, 1510);
  curve(0, 1510 + 44*k, 44 - 44*k, 1554, 44, 1554);
  line(492, 1554);
  curve(492 + 44*k, 1554, 536, 1510 + 44*k, 536, 1510);
  line(536, 150);
  line(512, 150);
  line(512, 1510);
  curve(512, 1510 + 20*k, 492 + 20*k, 1530, 492, 1530);
  line(44, 1530);
  curve(44 - 20*k, 1530, 24, 1510 + 20*k, 24, 1510);
  line(24, 150);
  doc.close().fill();
}

function tileLine(doc, value, center, baseline, width, size) {
  let text = value.replace(/[\u0590-\u05ff\ufb1d-\ufb4f]/gu, "").replace(/\s+/g, " ").trim();
  if (!text) return;
  doc.setFontSize(size);
  size = Math.max(3.5, Math.min(size, size * width / doc.getTextWidth(text)));
  doc.setFontSize(size);
  if (doc.getTextWidth(text) > width) {
    while (text && doc.getTextWidth(text + "...") > width) text = text.slice(0, -1);
    text += "...";
  }
  doc.text(text, center, baseline, { align: "center" });
}

export function buildMapPdf(data) {
  const doc = new globalThis.jspdf.jsPDF({ orientation: "landscape", unit: "pt", format: [1224, 792] });
  const cells = Object.values(data.layout);
  const [left, top, right, bottom] = bounds([...cells, [0, 150, 536, 1554]]);
  const scale = Math.min((1224 - 2*(36 + 72))/(right-left), (722-86)/(bottom-top));
  const x = value => 612 + (value - (left+right)/2)*scale;
  const y = value => 404 + (value - (top+bottom)/2)*scale;
  const ink = "#302e2b";
  doc.setTextColor(ink).setFont("helvetica", "bold").setFontSize(20);
  doc.text("Anshe Sfard Cemetery - 310 Swartz Rd, Akron, OH 44319", 36, 48);
  doc.setFont("helvetica", "normal").setFontSize(10);
  doc.text("Generated " + data.date, 1188, 48, { align: "right" });

  doc.text("Detailed section pages follow.", 36, 64);

  drawRoad(doc, x, y);
  const plots = new Map(data.plots.map(plot => [plot.id, plot]));
  const groups = peopleByPlot(data);
  const sections = new Map();
  doc.setDrawColor("#514c45").setLineWidth(.15);
  for (const [id, cell] of Object.entries(data.layout)) {
    const plot = plots.get(id);
    const section = plot?.section || id.split("-")[0];
    if (!sections.has(section)) sections.set(section, []);
    sections.get(section).push([id, cell]);
    const status = plot?.status || "unknown";
    const [l, t, r, b] = cell;
    const width = (r-l)*scale, height = (b-t)*scale;
    doc.setFillColor(colors[status] || colors.unknown).rect(x(l), y(t), width, height, "FD");
    doc.setTextColor(status === "occupied" || status === "reserved" ? "#ffffff" : ink);
    const name = status === "reserved" ? (plot.reservedFor || "Reserved") :
      (groups.get(id) || []).map(person => person.nameEn).filter(Boolean).join("; ");
    const size = Math.max(3.5, height * .44);
    const center = x((l+r)/2);
    tileLine(doc, id, center, y(t) + height*.44, width-.6, size);
    tileLine(doc, name, center, y(t) + height*.93, width-.6, size);
  }
  doc.setTextColor(ink).setFontSize(10);
  doc.text("Swartz Rd", x(268), y(150)-6, { align: "center" });
  doc.setTextColor("#6f6a60").setFontSize(9);
  doc.text("Road", x(12)+3, y(500)+doc.getTextWidth("Road")/2, { angle: 90 });
  doc.setTextColor(ink).setFont("helvetica", "bold").setFontSize(14);
  for (const [section, sectionCells] of sections) {
    const [, t, r, b] = bounds(sectionCells.map(([, cell]) => cell));
    const east = section === "3";
    doc.text("Section " + section, east ? x(r+2)+35 : x(0)-35, y(t-2+(b-t+4)*.45)+4,
      { align: "center" });
  }
  function drawFooter(legendY, dedicationY) {
    doc.setTextColor(ink).setFont("helvetica", "normal").setFontSize(10);
    let legendX = 36;
    for (const [status, label] of Object.entries(labels)) {
      doc.setFillColor(colors[status]).rect(legendX, legendY, 11, 9, "FD");
      doc.text(label, legendX + 16, legendY + 8);
      legendX += 32 + doc.getTextWidth(label);
    }
    doc.text('Dedicated in memory of David Rabinovitz, z"l, and his family.', 36, dedicationY);
    doc.setTextColor("#6f6a60").setFontSize(8);
    doc.text("Admin copy - includes reserved-for names. Do not publish.", 36, dedicationY - 10);
  }

  function detailLine(text, center, baseline, width, size) {
    if (!text) return;
    doc.setFontSize(size);
    const fitted = Math.max(5, Math.min(size, size * width / doc.getTextWidth(text)));
    doc.setFontSize(fitted);
    if (doc.getTextWidth(text) > width) {
      while (text && doc.getTextWidth(text + "...") > width) text = text.slice(0, -1);
      text += "...";
    }
    doc.text(text, center, baseline, { align: "center" });
  }

  drawFooter(732, 762);
  const margin = 36;
  const pageWidth = 792;
  for (const section of ["1", "2", "3"]) {
    doc.addPage([792, 1224], "portrait");
    doc.setTextColor(ink).setFont("helvetica", "bold").setFontSize(20);
    doc.text("Section " + section + " - Anshe Sfard Cemetery", margin, 52);
    doc.setFont("helvetica", "normal").setFontSize(10);
    doc.text("Generated " + data.date, pageWidth - margin, 52, { align: "right" });
    const entries = sections.get(section) || [];
    if (entries.length) {
      const boxes = entries.map(([, cell]) => cell);
      // Include the U in Section 1's available area so both arms remain visible.
      if (section === "1") boxes.push([0, 150, 536, 1554]);
      const [l, t, r, b] = bounds(boxes);
      const gridTop = 102;
      const sx = (pageWidth - 2 * margin) / (r - l);
      const sy = (1144 - gridTop) / (b - t);
      const mapX = value => margin + (value - l) * sx;
      const mapY = value => gridTop + (value - t) * sy;

      if (section === "1") {
        drawRoad(doc, mapX, mapY);
        doc.text("Swartz Rd", mapX(268), gridTop - 19, { align: "center" });
      }
      const columns = new Map();
      for (const [id, [left, top, right, bottom]] of entries) {
        const column = plots.get(id)?.column || id.split("-")[1];
        const center = mapX((left + right) / 2);
        if (!columns.has(column) || top < columns.get(column).top) columns.set(column, { center, top });
        const width = (right - left) * sx - 1.5;
        const height = (bottom - top) * sy - 1.5;
        const tileTop = mapY(top) + .75;
        const plot = plots.get(id);
        const status = plot?.status || "unknown";
        doc.setFillColor(colors[status] || colors.unknown)
          .rect(mapX(left) + .75, tileTop, width, height, "FD");
        doc.setTextColor(status === "occupied" || status === "reserved" ? "#ffffff" : ink);
        const name = status === "reserved" ? (plot.reservedFor || "Reserved") :
          (groups.get(id) || []).map(person => person.nameEn).filter(Boolean).join(" & ");
        const singleSize = Math.min(9, height * .62);
        if (height >= 2.2 * singleSize) {
          const size = Math.min(9, height * .42);
          detailLine(id, center, tileTop + height * .44, width - 2, size);
          detailLine(name, center, tileTop + height * .93, width - 2, size);
        } else {
          detailLine(name ? id + "  " + name : id, center, tileTop + (height + singleSize * .7) / 2,
            width - 2, singleSize);
        }
      }
      doc.setTextColor(ink).setFont("helvetica", "bold").setFontSize(10);
      for (const [column, { center }] of columns) {
        doc.text(section === "1" ? "hs" + column : column, center, gridTop - 4, { align: "center" });
      }
    }
    drawFooter(1158, 1188);
  }
  return doc;
}
