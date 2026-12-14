const palette = ["#b5d9eb", "#d9ba7d", "#7195ad", "#eee2c8"];
const random = (min, max) => min + Math.random() * (max - min);
const ramp = (time, start, span) => Math.min(1, Math.max(0, (time - start) / span));

function spawnParticles(count, ribbons) {
  const perSide = count / 2;
  return Array.from({ length: count }, (_, index) => {
    const side = index < perSide ? -1 : 1;
    const laneIndex = index % perSide;
    const shape = laneIndex < ribbons / 2 ? "ribbon" : index % 3 === 0 ? "pixel" : "paper";
    const nearWord = laneIndex < ribbons / 2 + 3;
    const trailing = laneIndex >= perSide * .74;
    const angle = Math.PI / 4 + random(nearWord ? -.04 : -.19, nearWord ? .13 : .19);
    const speed = trailing ? random(1.1, 1.6) : random(1.53, 2.23);
    const delay = trailing ? random(85, 200) : random(0, 108);
    return {
      side, shape, nearWord,
      color: palette[index % palette.length],
      offset: random(-6, 6),
      vx: side * speed * Math.cos(angle),
      vy: -speed * Math.sin(angle),
      delay: laneIndex < 2 ? 0 : delay,
      width: random(4, 11.5),
      angle: random(0, Math.PI * 2),
      spin: random(-5.8, 5.8),
      phase: random(0, Math.PI * 2),
      length: random(20, 39) * 1.1,
    };
  });
}

function drawCurl(context, particle, time, unit) {
  const { length, width, phase } = particle;
  context.lineWidth = Math.max(1, width * unit * .32);
  context.strokeStyle = particle.color;
  context.lineCap = "round";
  context.beginPath();
  for (let point = 0; point <= 18; point++) {
    const fraction = point / 18;
    const x = Math.sin(fraction * Math.PI * 4.5 + time * 3 + phase) * width * unit * .85;
    const y = (fraction - .5) * length * unit;
    if (point === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();
}

function drawLauncher(context, side, { width, height, tipX, tipY }, opacity) {
  const length = height * .043 * 1.18;
  context.save();
  context.globalAlpha = opacity;
  context.translate(side < 0 ? tipX : width - tipX, tipY);
  context.rotate(side * Math.PI / 4);
  context.scale(length, length);
  context.beginPath();
  context.moveTo(-.23, .07);
  context.lineTo(.23, .07);
  context.lineTo(.13, .94);
  context.lineTo(-.11, 1);
  context.lineTo(-.19, .9);
  context.closePath();
  context.fillStyle = "#15374b";
  context.fill();
  context.strokeStyle = "#819baa";
  context.lineWidth = .042;
  context.stroke();
  context.fillStyle = "#d9ba7d";
  context.fillRect(-.28, -.04, .56, .13);
  context.fillStyle = "#09131e";
  context.fillRect(-.18, -.036, .36, .046);
  context.fillStyle = "#7195ad";
  context.fillRect(-.18, .62, .346, .07);
  context.restore();
}

function drawSide(context, burst, side, foreground, edge) {
  const { particles, geometry, age, tail } = burst;
  const { width, height, unit, tipX, tipY, reach, letterWidth } = geometry;
  context.save();
  context.beginPath();
  context.rect(side < 0 ? 0 : width - edge, 0, edge, height);
  context.clip();
  for (const particle of particles) {
    if (particle.side !== side || particle.nearWord !== foreground) continue;
    const elapsed = age - particle.delay;
    if (elapsed <= 0) continue;
    const seconds = elapsed / 1000;
    const travel = (1 - Math.exp(-seconds * .72)) / .72;
    const sway = (Math.sin(seconds * 5 + particle.phase) - Math.sin(particle.phase)) * height * .018;
    const x = (side < 0 ? tipX : width - tipX) + particle.vx * reach * travel + sway;
    const y = tipY + particle.offset * unit + particle.vy * reach * seconds + height * .18 * seconds ** 2;
    const frameEdge = Math.min(x, width - x, y, height - y);
    const letterEdge = edge - (side < 0 ? x : width - x);
    const visibility = ramp(Math.min(frameEdge / (height * .058), letterEdge / (letterWidth * .15)), 0, 1);
    if (!visibility) continue;

    context.save();
    context.globalAlpha = tail * ramp(elapsed, 0, 65) * visibility * .94;
    context.translate(x, y);
    context.rotate(particle.angle + seconds * particle.spin);
    if (particle.shape === "ribbon") drawCurl(context, particle, seconds, unit);
    else {
      context.fillStyle = particle.color;
      const pixel = particle.shape === "pixel";
      const size = particle.width * unit;
      const length = pixel ? size : size * 1.65;
      const tumble = pixel ? 1 : .24 + .76 * Math.abs(Math.cos(particle.phase + seconds * 5));
      context.fillRect(-size * tumble / 2, -length / 2, size * tumble, length);
    }
    context.restore();
  }
  context.restore();
}

export function createCelebration(view, stack, heading, timing) {
  const canvases = ["rear", "front"].map(layer => {
    const canvas = document.createElement("canvas");
    canvas.className = "mission-particles";
    canvas.dataset.layer = layer;
    canvas.setAttribute("aria-hidden", "true");
    return canvas;
  });
  const contexts = canvases.map(canvas => canvas.getContext("2d"));
  const [rear, front] = contexts;
  if (!rear || !front) return { draw() {}, dispose() {} };
  const [rearCanvas, frontCanvas] = canvases;
  stack.before(rearCanvas);
  stack.after(frontCanvas);
  const burst = {};
  let scale;
  let count;
  function resize() {
    const { clientWidth: width, clientHeight: height } = view;
    if (!width || !height) {
      burst.geometry = null;
      return;
    }
    const wordEdge = (width - heading.offsetWidth) / 2;
    const letterWidth = heading.offsetWidth / heading.textContent.length;
    const wordBottom = (height - stack.offsetHeight) / 2 + heading.offsetTop + heading.offsetHeight;
    const tipX = wordEdge + letterWidth * 1.16;
    const tipY = wordBottom + height * .08;
    const reach = Math.min(tipX - width * .06, tipY - height * .06);
    burst.geometry = { width, height, unit: height / 600, wordEdge, letterWidth, tipX, tipY, reach };
    const style = getComputedStyle(view);
    const particleCount = Number(style.getPropertyValue("--mission-particle-count"));
    if (count !== particleCount) {
      count = particleCount;
      burst.particles = spawnParticles(count, Number(style.getPropertyValue("--mission-ribbon-count")));
    }
    scale = Math.min(window.devicePixelRatio || 1, 1.5);
    for (const canvas of canvases) {
      const pixelWidth = Math.round(width * scale);
      const pixelHeight = Math.round(height * scale);
      if (canvas.width === pixelWidth && canvas.height === pixelHeight) continue;
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(view);

  return {
    draw(elapsed) {
      const launcherIn = timing.burst - 152;
      const geometry = burst.geometry;
      if (!geometry || elapsed < launcherIn) return;
      for (const context of contexts) {
        context.resetTransform();
        context.clearRect(0, 0, context.canvas.width, context.canvas.height);
        context.setTransform(scale, 0, 0, scale, 0, 0);
      }
      burst.age = elapsed - timing.burst;
      burst.tail = 1 - ramp(elapsed, timing.fade, timing.end - timing.fade - 25);
      const opacity = (1 - (1 - ramp(elapsed, launcherIn, 152)) ** 3) *
        (1 - ramp(elapsed, timing.button - 270, 430));
      const { tipX, letterWidth, wordEdge } = geometry;
      for (const side of [-1, 1]) {
        drawLauncher(rear, side, geometry, opacity);
        drawSide(rear, burst, side, false, tipX + letterWidth * .22);
        // In front of the type, only the outer edges of C and E are exposed.
        drawSide(front, burst, side, true, wordEdge + letterWidth * .4);
      }
    },
    dispose() {
      observer.disconnect();
      for (const canvas of canvases) {
        canvas.width = 0;
        canvas.height = 0;
        canvas.remove();
      }
    },
  };
}
