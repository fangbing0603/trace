export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (value !== null && value !== undefined && value !== false) {
      node.setAttribute(name, value === true ? "" : value);
    }
  }
  node.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined));
  return node;
}

export function button(text, onClick, attributes = {}) {
  return el("button", { type: "button", onclick: onClick, ...attributes }, text);
}

export const number = item => String(item.displayNumber).padStart(2, "0");

export function panel(title, ...children) {
  return el("section", { class: "panel" },
    el("header", { class: "panel-header" }, el("h2", {}, title)),
    ...children);
}
