import { wrapTitle } from "./tile-text.js";

const ns = "http://www.w3.org/2000/svg";

function stone(plot, cell, info, escape) {
  const [x,y,right,bottom] = cell;
  const w = right-x-1, h = bottom-y-0.8;
  let lines = [], size = 4.6;
  // Wrap in map units so the lettering scales uniformly with the source cells.
  for (; size >= 2; size -= 0.2) {
    lines = wrapTitle(info.title, w-5, size);
    if (lines.length <= 3 && (lines.length+1)*size*1.1 <= h*0.76) break;
  }
  const step = size*1.1, start = h*.63 - lines.length*step/2;
  const codeSize = Math.min(lines.length ? size*.8 : size, (w-5)/plot.id.length);
  const text = [...lines,plot.id].map((line,i) =>
    `<text x="${w/2}" y="${start+i*step}" font-size="${i===lines.length ? codeSize : size}">${escape(line)}</text>`).join("");
  return `<a data-plot="${plot.id}" href="${info.href}" aria-label="${escape(info.aria)}"
    transform="translate(${x+.5} ${y+.4})" class="ov-stone ${plot.status}">
    <path d="M0,${h} V${h*.38} C0,${-h*.12} ${w},${-h*.12} ${w},${h*.38} V${h} Z"/><svg width="${w}" height="${h}" class="stone-lettering">${text}</svg></a>`;
}

export function cemeteryMap(index, layout, tileInfo, escape) {
  // Fit the filled path separately from its fixed-size labels.
  const road = `<g class="overview-road" pointer-events="none" role="img"
      aria-label="Road around Section 1, open at the top toward Swartz Rd">
      <path fill="#cec8bd" d="M0 150 V1510 A44 44 0 0 0 44 1554 H492
        A44 44 0 0 0 536 1510 V150 H512 V1510 A20 20 0 0 1 492 1530
        H44 A20 20 0 0 1 24 1510 V150 Z"/>
      <g transform="translate(268 150)"><g class="overview-label">
        <text y="-6">Swartz Rd</text>
      </g></g>
      <g transform="translate(12 500) rotate(-90)"><g class="overview-label">
        <text class="road-caption" dominant-baseline="central" style="font-size: 10px; fill: #6f6a60">Road</text>
      </g></g>
    </g>`;
  const groups = index.sections.map(section => {
    const plots = index.plots.filter(p => p.section === section.id && layout[p.id]);
    const cells = plots.map(p => layout[p.id]);
    const edge = (k,fn) => fn(...cells.map(c => c[k]));
    const x=edge(0,Math.min)-2, y=edge(1,Math.min)-2;
    const width=edge(2,Math.max)-x+2, height=edge(3,Math.max)-y+2;
    const right = section.id === "3";
    const labelX = right ? x+width : 0; // Align the west labels outside the road.
    return `<g data-section="${section.id}">
      <a href="#/section/${section.id}" aria-label="${escape(section.label)}" class="section-outline">
        <rect x="${x}" y="${y}" width="${width}" height="${height}"/></a>
      ${plots.map(p => stone(p, layout[p.id], tileInfo(p, layout[p.id][2]-layout[p.id][0]-6, 4.6, 3), escape)).join("")}
      <g transform="translate(${labelX} ${y+height*.45})"><a class="overview-label"
        href="#/section/${section.id}" aria-label="${escape(section.label)}">
        <rect x="${right ? 4 : -66}" y="-19" width="62" height="38" rx="3"/>
        <text x="${right ? 35 : -35}" y="0" dominant-baseline="central">Section ${section.id}</text>
      </a></g></g>`;
  });
  return `<div class="overview-controls" aria-label="Map controls"><button data-zoom="in" aria-label="Zoom in">+</button>
    <button data-zoom="out" aria-label="Zoom out">−</button><button data-zoom="reset">Reset</button></div>
    <svg xmlns="${ns}" class="overview-panel" role="group" aria-label="Interactive cemetery map">
      <g id="cemetery-overview-v8">${road}${groups.join("")}</g><g class="plot-markers" aria-hidden="true" pointer-events="none"></g></svg>`;
}

export function bindOverview(panel, layout) {
  const world = panel.firstElementChild;
  const labels = [...world.querySelectorAll(".overview-label")];
  const roadCaption = world.querySelector(".road-caption");
  const bounds = [...world.querySelectorAll(".overview-road path, .section-outline rect")].map(r => r.getBBox());
  const left=Math.min(...bounds.map(b=>b.x)), top=Math.min(...bounds.map(b=>b.y));
  const right=Math.max(...bounds.map(b=>b.x+b.width)), bottom=Math.max(...bounds.map(b=>b.y+b.height));
  let scale, fit, x, y;
  const layer = panel.querySelector(".plot-markers");
  let markers = [];
  function positionMarkers() {
    for (const {node, cx, cy} of markers) {
      node.setAttribute("transform", `translate(${x + cx * scale} ${y + cy * scale})`);
    }
  }
  function mark(ids) {
    layer.replaceChildren();
    markers = [];
    for (const id of new Set(ids)) {
      const cell = layout[id];
      if (!cell) continue;
      const cx = (cell[0] + cell[2]) / 2, cy = (cell[1] + cell[3]) / 2;
      const node = document.createElementNS(ns, "g");
      node.setAttribute("class", "plot-marker");
      node.dataset.plot = id;
      const labelX = cx < (left + right) / 2 ? 46 : -46;
      node.innerHTML = `<circle class="marker-halo" r="15"/><circle r="15"/>
        <rect x="${labelX - 29}" y="-10" width="58" height="20" rx="6"/>
        <text x="${labelX}" y="4"></text>`;
      node.querySelector("text").textContent = id;
      layer.append(node);
      markers.push({node, cx, cy});
    }
    positionMarkers();
  }
  function draw() {
    world.setAttribute("transform", `translate(${x} ${y}) scale(${scale})`);
    positionMarkers();
    labels.forEach(label => label.setAttribute("transform", `scale(${1/scale})`));
    // Allow a pixel of clearance on either side of the lettering.
    roadCaption.style.display = 24*scale >= 12 ? "" : "none";
  }
  function reset() {
    const topPadding = 24, bottomPadding = 19;
    const availableHeight = panel.clientHeight-topPadding-bottomPadding;
    fit = Math.min((panel.clientWidth-140)/(right-left), availableHeight/(bottom-top));
    scale = Math.max(.01, fit);
    x = (panel.clientWidth-(left+right)*scale)/2;
    y = topPadding+(availableHeight-(top+bottom)*scale)/2;
    draw();
  }
  function zoom(factor, from, to=from) {
    const next = Math.max(fit, Math.min(12, scale*factor));
    x = to.x-(from.x-x)*next/scale;
    y = to.y-(from.y-y)*next/scale;
    scale = next;
    draw();
  }
  function point(e) {
    const r = panel.getBoundingClientRect();
    return {x:e.clientX-r.left, y:e.clientY-r.top};
  }
  const center = () => ({x:panel.clientWidth/2,y:panel.clientHeight/2});
  document.querySelectorAll("[data-zoom]").forEach(button => button.onclick = () => {
    if (button.dataset.zoom === "reset") reset();
    else zoom(button.dataset.zoom === "in" ? 1.8 : 1/1.8, center());
  });
  panel.addEventListener("wheel", e => {
    e.preventDefault();
    zoom(Math.exp(-Math.sign(e.deltaY)*.23),point(e));
  }, {passive:false});

  const pointers = new Map();
  let dragged = false, origin;
  const mid = (a,b) => ({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  panel.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    if (!pointers.size) { origin=point(e); dragged=false; }
    else dragged=true;
    pointers.set(e.pointerId,point(e));
    e.target.setPointerCapture(e.pointerId);
  });
  panel.addEventListener("pointermove", e => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId), next=point(e);
    const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      zoom(dist(next,other)/Math.max(1,dist(prev,other)),mid(prev,other),mid(next,other));
    } else if (dragged || dist(origin,next)>4) {
      const last = dragged ? prev : origin;
      dragged=true;
      x+=next.x-last.x; y+=next.y-last.y; draw();
    }
    pointers.set(e.pointerId,next);
  });
  panel.addEventListener("lostpointercapture", e => pointers.delete(e.pointerId));
  for (const type of ["pointerup","pointercancel"]) panel.addEventListener(type,e=>pointers.delete(e.pointerId));
  panel.addEventListener("click", e => {
    if (dragged && e.detail) { e.preventDefault(); e.stopPropagation(); }
  },true);
  panel.addEventListener("focusin", e => {
    if (!e.target.matches("a:focus-visible") || pointers.size) return;
    const rect=e.target.getBoundingClientRect(), viewport=panel.getBoundingClientRect();
    if (rect.left<viewport.left || rect.right>viewport.right || rect.top<viewport.top || rect.bottom>viewport.bottom) {
      x+=viewport.left+viewport.width/2-rect.left-rect.width/2;
      y+=viewport.top+viewport.height/2-rect.top-rect.height/2;
      draw();
    }
  });
  reset();
  const observer = new ResizeObserver(reset);
  observer.observe(panel);
  window.addEventListener("hashchange",()=>observer.disconnect(),{once:true});
  return mark;
}
