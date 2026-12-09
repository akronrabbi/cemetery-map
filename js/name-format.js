const surnameOnlyParticles = new Set("van von de del di da du der den ter ten la le".split(" "));
const particles = new Set([...surnameOnlyParticles, ..."della dos das el al st st. san bar bat ben ibn".split(" ")]);
const suffix = /^(?:jr|sr|ii|iii|iv|v|esq|md|m\.d|dds|phd)\.?,?$/i;
const honorific = /^(?:rabbi|rev|reverend|cantor|dr|mr|mrs|ms|hon)\.?$/i;

function key(...parts) {
  return parts.join("|").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export function formatName(nameEn) {
  const input = (nameEn ?? "").trim().replace(/\s+/gu, " ");
  if (!/\p{Script=Latin}/u.test(input)) return { display: input, sortKey: "" };

  const comma = input.indexOf(",");
  if (comma >= 0) {
    const rest = input.slice(comma + 1).trim();
    const suffixes = rest.split(/[\s,]+/).filter(Boolean);
    // A comma within a trailing suffix group does not mark an inverted name.
    const trailingSuffixComma = comma === input.length - 1 &&
      suffix.test(input.split(" ").at(-1));
    if (!trailingSuffixComma && !(suffixes.length && suffixes.every(word => suffix.test(word)))) {
      return { display: input, sortKey: key(input.slice(0, comma).trim(), rest, "", "") };
    }
  }

  if (/ (?:&|and) /i.test(input)) {
    const lastSpace = input.lastIndexOf(" ");
    return { display: input, sortKey: key(input.slice(lastSpace + 1), input.slice(0, lastSpace)) };
  }

  const nicknames = [];
  const plain = input.replace(/,(?=\S)/gu, ", ").replace(/\([^()]*\)|"[^"]*"|“[^”]*”/gu, group => {
    nicknames.push(group);
    return " ";
  }).trim();
  const words = plain ? plain.split(/\s+/u) : [];
  const suffixes = [];
  while (words.length > 1 && suffix.test(words.at(-1))) {
    suffixes.unshift(words.pop());
    if (!suffix.test(words.at(-1))) words[words.length - 1] = words.at(-1).replace(/,$/, "");
  }
  if (!words.length) return { display: input, sortKey: key(input) };

  const titles = [];
  while (words.length > 1 && honorific.test(words[0])) titles.push(words.shift());
  let start = words.length - 1;
  while (start > 1 && particles.has(words[start - 1].toLowerCase())) start--;
  if (words.length === 2 && surnameOnlyParticles.has(words[0].toLowerCase())) start = 0;

  const surname = words.slice(start).join(" ");
  const given = [...titles, ...words.slice(0, start)].join(" ");
  const nick = nicknames.join(" ");
  const ending = suffixes.join(" ");
  const display = [given ? surname + "," : surname, given, nick, ending].filter(Boolean).join(" ");
  return { display, sortKey: words.length === 1 && !given && !nick && !ending
    ? key(surname) : key(surname, given, nick, ending) };
}
