const measure = document.createElement("canvas").getContext("2d");

export function wrapTitle(title, width, fontSize) {
  measure.font = fontSize + "px Georgia, serif";
  const lines = [];
  for (const word of title.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last && measure.measureText(last + " " + word).width <= width)
      lines[lines.length-1] += " " + word;
    else lines.push(word);
  }
  return lines;
}

export function chooseTitle(names, width, fontSize, maxLines) {
  const full = names.join(" / ");
  if (names.length < 2 || wrapTitle(full,width,fontSize).length <= maxLines) return full;
  return names[0] + " +" + (names.length-1);
}
