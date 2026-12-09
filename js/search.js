/** Name and plot search with Hebrew, English, and transliteration variants. */

function stripMarks(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Fold Latin transliterations so Moshe/Moses/Moishe, Ch/Kh/H, and -berg/-burg match.
 * Hebrew characters are kept as-is (lowercasing does not affect them).
 */
export function fold(s) {
  let t = stripMarks(s).toLowerCase();
  t = t.replace(/[’ʻʹ`'ʾʿ]/g, "");
  t = t.replace(/moishe|moyshe|moish/g, "moshe");
  t = t.replace(/\bmoses\b/g, "moshe");
  t = t.replace(/burg\b/g, "berg");
  t = t.replace(/khaim/g, "chaim");
  t = t.replace(/\bhaim\b/g, "chaim");
  t = t.replace(/kh/g, "ch");
  t = t.replace(/ch/g, "h");
  t = t.replace(/[^a-z0-9\u0590-\u05ff]+/g, " ");
  return t.replace(/\s+/g, " ").trim();
}

function parsePlotCode(input) {
  const compact = input.replace(/[^0-9A-Z]/g, "");
  const match = compact.match(/^([123])?(HS)?([A-M])0*(\d{1,3})([A-Z]?)$/);
  if (!match) return null;
  const [, section, hillside, column, number, suffix] = match;
  if (!section && !hillside) return null;
  if (hillside && ((section && section !== "1") || column > "G")) return null;
  return `${section || "1"}-${column}-${Number(number)}${suffix}`;
}

export function normalizePlotId(s) {
  const input = String(s || "").trim().toUpperCase();
  return parsePlotCode(input) ?? input;
}

function haystackForPerson(person) {
  const parts = [
    person.nameEn,
    person.nameHe,
    person.id,
    ...(person.aliases || []),
  ];
  return fold(parts.filter(Boolean).join(" "));
}

export function searchIndex(index, rawQuery) {
  const q = String(rawQuery || "").trim();
  if (!q) return { people: [], plots: [] };

  const folded = fold(q);
  const plotGuess = parsePlotCode(q.toUpperCase());
  const exact = plotGuess && index.plots?.find(plot => plot.id === plotGuess);
  if (exact) return { people: [], plots: [exact] };
  const people = [];
  const plots = [];

  for (const person of index.people || []) {
    const hay = haystackForPerson(person);
    if (
      (folded && hay.includes(folded)) ||
      (person.nameHe && q && person.nameHe.includes(q))
    ) {
      people.push(person);
    }
  }

  // A complete but unlisted code falls back to names, even if a longer plot ID starts with it.
  if (plotGuess) return { people, plots };
  for (const plot of index.plots || []) {
    const plotId = normalizePlotId(plot.id);
    const foldedId = fold(plot.id);
    if (folded && (foldedId.includes(folded) || plotId.includes(q.toUpperCase()))) {
      plots.push(plot);
    }
  }

  return { people, plots };
}
