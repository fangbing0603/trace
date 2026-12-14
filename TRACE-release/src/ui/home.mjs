import { button, el } from "./dom.mjs";

const artSize = [3840, 2152];
// Pixel coordinates in the approved background, clockwise from the upper-left.
const glass = [[403, 359], [2022, 568], [2073, 1345], [449, 1441]];
// The inset uses gentler perspective to keep the wordmark and hit targets legible.
const menuCorners = [[500, 475], [1933, 604], [1975, 1296], [543, 1348]];
const planeSize = [800, 455];

function project([[x0, y0], [x1, y1], [x2, y2], [x3, y3]], [width, height]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const determinant = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / determinant;
  const h = (dx1 * dy3 - dx3 * dy1) / determinant;
  return `matrix3d(${[
    (x1 - x0 + g * x1) / width, (y1 - y0 + g * y1) / width, 0, g / width,
    (x3 - x0 + h * x3) / height, (y3 - y0 + h * y3) / height, 0, h / height,
    0, 0, 1, 0,
    x0, y0, 0, 1,
  ].join(",")})`;
}

function emblemGlow(id, className) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("viewBox", "0 0 776 242");
  svg.setAttribute("class", "home-emblem-glow " + className);
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(namespace, "use");
  path.setAttribute("href", "./assets/home-logo.svg#" + id);
  path.setAttribute("fill", "#e0f2fa");
  svg.append(path);
  return svg;
}

export function homeMenu(actions, motion) {
  const background = el("img", {
    class: "home-background", src: "./assets/home-background.png",
    width: artSize[0], height: artSize[1], alt: "", fetchpriority: "high", draggable: "false",
  });
  const resume = button("继续游戏", actions.resume, { "data-focus": "resume" });
  const navigation = el("nav", { class: "home-actions", "aria-label": "主菜单" },
    button("开始游戏", actions.start, { "data-focus": "start" }),
    button("设置", () => actions.openPanel("settings"), { "data-focus": "settings" }),
    resume);
  const scan = el("span", { class: "home-flicker" });
  const coordinates = el("div", { class: "home-coordinates" },
    el("div", { class: "home-screen-ground", "aria-hidden": "true" }),
    el("div", { class: "home-glass", "aria-hidden": "true" }, scan),
    el("div", { class: "home-corners", "aria-hidden": "true" },
      ...Array.from({ length: 4 }, () => el("span"))),
    el("div", { class: "home-screen" },
      el("h1", { class: "home-logo" },
        el("img", { src: "./assets/home-logo.svg", alt: "TRACE：未完成的共识", width: 776, height: 242 }),
        emblemGlow("stepped-ring", "home-ring-glow"),
        el("span", { class: "home-signal-glow", "aria-hidden": "true" },
          emblemGlow("letter-e-and-signal", "home-wave-glow"))),
      navigation),
    el("div", { class: "home-blackout", "aria-hidden": "true" }));
  coordinates.style.setProperty("--home-glass", `polygon(${glass.map(([x, y]) => `${x}px ${y}px`).join(",")})`);
  coordinates.style.setProperty("--home-perspective", project(menuCorners, planeSize));
  const frame = el("div", { class: "home-frame" }, background, coordinates);
  const view = el("section", { class: "home-view", "aria-label": "游戏首页" }, frame);

  // The same retained home element owns the observer and its initial power-on animation.
  const size = new ResizeObserver(([entry]) => {
    if (!entry.contentRect.width) return;
    coordinates.style.setProperty("--home-scale", entry.contentRect.width / artSize[0]);
    coordinates.setAttribute("data-positioned", "");
  });
  size.observe(frame);
  if (!motion.matches) view.setAttribute("data-boot", "");
  const finishBoot = () => view.removeAttribute("data-boot");
  navigation.addEventListener("animationend", finishBoot);
  navigation.addEventListener("animationcancel", finishBoot);
  navigation.addEventListener("focusin", finishBoot, { once: true });
  let visible = false;
  let scanTimer;
  function queueScan() {
    scanTimer = setTimeout(() => {
      scan.setAttribute("data-sweeping", "");
      queueScan();
    }, 4000 + Math.random() * 4000);
  }
  scan.addEventListener("animationend", () => scan.removeAttribute("data-sweeping"));
  function syncAmbient() {
    const running = visible && !document.hidden && !motion.matches;
    if (running === view.hasAttribute("data-ambient")) return;
    view.toggleAttribute("data-ambient", running);
    clearTimeout(scanTimer);
    scan.removeAttribute("data-sweeping");
    if (running) queueScan();
  }
  document.addEventListener("visibilitychange", syncAmbient);
  motion.addEventListener("change", syncAmbient);
  function setVisible(value) {
    visible = value;
    syncAmbient();
  }
  return { view, resume, finishBoot, setVisible };
}
