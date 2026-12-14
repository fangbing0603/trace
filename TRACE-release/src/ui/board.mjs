import { boardState } from "../game.mjs";
import { el } from "./dom.mjs";

export function boardPanel(data, state, ui) {
  const { layout, nodes, edges } = boardState(data, state);
  const canvas = el("div", {
    class: "board-surface",
    "data-layout": layout ? "layered" : null,
    "data-sparse": !layout && nodes.length <= 4 ? "true" : null,
    style: layout ? `--board-columns:${layout.columns};--board-lanes:${layout.lanes}` : null,
  }, nodes.map((node, index) => {
    const position = layout ? node.position : null;
    const placement = {
      "data-node-id": node.id,
      "data-position": position ? null : String(index % 4),
      style: position ? `--node-column:${position.column};--node-lane:${position.lane}` : null,
    };
    if (!node.confirmed) return el("div", { ...placement, class: "board-note", "data-node-state": "pending", "aria-hidden": "true" });
    const summary = node.summary ?? node.description;
    return el("article", {
      ...placement,
      class: "board-note" + (ui.newNodes.has(node.id) ? " just-pinned" : ""),
      "data-node-state": "confirmed",
      "data-role": position?.role,
    },
    el("span", { class: "pin", "aria-hidden": "true" }),
    position?.caption ? el("span", { class: "board-note-caption" }, position.caption) : null,
    el("strong", {}, node.shortLabel ?? node.label),
    summary ? el("small", {}, summary) : null);
  }));
  canvas.traceEdges = edges;
  canvas.newEdges = ui.newEdges;
  const labels = new Map(nodes.map(node => [node.id, node.label]));
  const found = nodes.filter(node => node.confirmed).length;
  return el("section", { class: "board", "aria-label": "线索板" },
    el("h2", { class: "panel-title" }, "线索板"),
    el("div", { class: "board-scroll", "data-scroll": "board", tabindex: "0", role: "group",
      "aria-label": `线索板图面，已发现 ${found} 条，共 ${nodes.length} 条` },
      canvas, edges.length ? el("ul", { class: "visually-hidden", "aria-label": "已确认关系" },
        ...edges.map(edge => el("li", {}, labels.get(edge.from), "，", edge.label, "，", labels.get(edge.to)))) : null));
}

function edgePoint(card, toward) {
  const dx = toward.x - card.x;
  const dy = toward.y - card.y;
  const scale = Math.min(card.width / (2 * Math.abs(dx)), card.height / (2 * Math.abs(dy)));
  return [card.x + dx * scale, card.y + dy * scale];
}

export function observeBoard(root) {
  const canvas = root.querySelector(".board:not([inert]) .board-surface");
  if (!canvas?.traceEdges.length) return () => {};
  const ns = "http://www.w3.org/2000/svg";
  const svg = (name, attrs) => {
    const node = document.createElementNS(ns, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };
  const layer = svg("svg", { class: "edge-layer", "aria-hidden": "true" });
  canvas.prepend(layer);
  const cards = new Map([...canvas.querySelectorAll('[data-node-state="confirmed"]')].map(node => [node.dataset.nodeId, node]));
  const layered = canvas.dataset.layout === "layered";
  let frameKey;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const onMotion = event => {
    if (event.matches) for (const edge of layer.querySelectorAll("line[mask]")) edge.removeAttribute("mask");
  };
  motion.addEventListener("change", onMotion);
  function draw() {
    const frame = canvas.getBoundingClientRect();
    const positions = new Map([...cards].map(([id, node]) => {
      const rect = node.getBoundingClientRect();
      // The pin-in animation scales the card around its center. Offset dimensions keep the line on its final edge.
      return [id, { x: rect.left + rect.width / 2 - frame.left, y: rect.top + rect.height / 2 - frame.top,
        width: node.offsetWidth, height: node.offsetHeight }];
    }));
    const key = JSON.stringify([frame.width, frame.height, ...positions.values()]);
    if (key === frameKey) return;
    const firstDraw = frameKey === undefined;
    frameKey = key;
    layer.setAttribute("viewBox", "0 0 " + frame.width + " " + frame.height);
    const defs = svg("defs", {});
    const lines = canvas.traceEdges.map((edge, index) => {
      const from = positions.get(edge.from);
      const to = positions.get(edge.to);
      const [x1, y1] = layered ? edgePoint(from, to) : [from.x, from.y];
      const [x2, y2] = layered ? edgePoint(to, from) : [to.x, to.y];
      const attrs = { x1, y1, x2, y2 };
      const line = svg("line", { ...attrs, "data-edge-id": edge.id, "data-kind": edge.kind ?? "investigation_path" });
      if (firstDraw && !motion.matches && canvas.newEdges.has(edge.id)) {
        const id = "reveal-edge-" + index;
        const mask = svg("mask", { id, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: frame.width, height: frame.height });
        const reveal = svg("line", { ...attrs, stroke: "white", "stroke-width": 9, pathLength: 1,
          "stroke-dasharray": 1, "stroke-dashoffset": 1 });
        reveal.append(svg("animate", { attributeName: "stroke-dashoffset", from: 1, to: 0, dur: "0.55s", fill: "freeze" }));
        mask.append(reveal);
        defs.append(mask);
        line.setAttribute("mask", "url(#" + id + ")");
      }
      return line;
    });
    layer.replaceChildren(defs, ...lines);
  }
  draw();
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  for (const card of cards.values()) observer.observe(card);
  return () => {
    observer.disconnect();
    motion.removeEventListener("change", onMotion);
  };
}
