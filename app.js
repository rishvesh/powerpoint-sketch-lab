"use strict";

const TAU = Math.PI * 2;

class MT19937 {
  constructor(seed) {
    this.state = new Uint32Array(624);
    this.state[0] = seed >>> 0;
    for (let index = 1; index < 624; index += 1) {
      const previous = this.state[index - 1];
      this.state[index] = (
        Math.imul(1812433253, previous ^ (previous >>> 30)) + index
      ) >>> 0;
    }
    this.index = 0;
  }

  nextU32() {
    const index = this.index;
    const nextIndex = (index + 1) % 624;
    const farIndex = (index + 397) % 624;
    const mixed = (
      (this.state[index] & 0x80000000) |
      (this.state[nextIndex] & 0x7fffffff)
    ) >>> 0;

    let value = (this.state[farIndex] ^ (mixed >>> 1)) >>> 0;
    if ((mixed & 1) !== 0) value = (value ^ 0x9908b0df) >>> 0;
    this.state[index] = value;
    this.index = nextIndex;

    value = (value ^ (value >>> 11)) >>> 0;
    value = (value ^ ((value << 7) & 0x9d2c5680)) >>> 0;
    value = (value ^ ((value << 15) & 0xefc60000)) >>> 0;
    value = (value ^ (value >>> 18)) >>> 0;
    return value;
  }
}

function roundHalfAway(value) {
  return value >= 0 ? Math.floor(value + 0.5) : Math.ceil(value - 0.5);
}

function point(x, y) {
  return { x, y };
}

function lerpPoint(start, end, amount) {
  return point(
    roundHalfAway((1 - amount) * start.x + amount * end.x),
    roundHalfAway((1 - amount) * start.y + amount * end.y),
  );
}

function randomPair(rng, xRange, yRange) {
  const [xMin, xMax] = xRange;
  const [yMin, yMax] = yRange;
  return [
    xMin + (rng.nextU32() % (xMax - xMin + 1)),
    yMin + (rng.nextU32() % (yMax - yMin)),
  ];
}

function styleParameters(style, distance) {
  if (style === "curved") {
    const normalMin = Math.max(-0.09 * distance, -170000);
    const normalMax = Math.min(0.09 * distance, 170000);
    return {
      startTangent: [0.1 * distance, 0.5 * distance],
      startNormal: [normalMin, normalMax],
      endTangent: [-0.5 * distance, -0.1 * distance],
      endNormal: [normalMin, normalMax],
      mirror: false,
    };
  }

  if (style === "freehand") {
    return {
      startTangent: [0.2 * distance, 0.5 * distance],
      startNormal: [-0.05 * distance, 0.05 * distance],
      endTangent: [-0.5 * distance, -0.2 * distance],
      endNormal: [-0.05 * distance, 0.05 * distance],
      mirror: true,
    };
  }

  if (style === "scribble") {
    return {
      startTangent: [0.2 * distance, 0.5 * distance],
      startNormal: [-0.12 * distance, 0],
      endTangent: [-0.5 * distance, -0.2 * distance],
      endNormal: [0, 0.12 * distance],
      mirror: true,
    };
  }

  throw new Error(`Unsupported style: ${style}`);
}

function mapLocal(start, end, local, distance) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const [tangent, normal] = local;
  return [
    (tangent * dx) / distance + (normal * -dy) / distance,
    (tangent * dy) / distance + (normal * dx) / distance,
  ];
}

function sketchLineSegment(start, end, style, rng) {
  const originalDistance = Math.hypot(end.x - start.x, end.y - start.y);
  if (originalDistance < 10) {
    return [{ command: "L", points: [end] }];
  }

  let nominalCount;
  if (style === "curved") nominalCount = 1;
  else if (style === "freehand") nominalCount = Math.floor(originalDistance / 700000) + 1;
  else nominalCount = Math.floor(originalDistance / 600000) + 1;

  const increment = 1 / nominalCount;
  const terminalThreshold = 1 - 0.85 / nominalCount;
  const commands = [];
  let amount = 0;
  let current = start;
  let previousEndHandle = null;
  let guard = 0;

  while (amount < 1) {
    if (guard++ > 10000) throw new Error("Subdivision limit exceeded.");
    const jitter = style === "curved" ? 0 : ((rng.nextU32() % 6) - 3) / 100;
    let nextAmount = amount + increment + jitter;
    if (nextAmount > terminalThreshold) nextAmount = 1;

    const nextPoint = lerpPoint(start, end, nextAmount);
    const distance = Math.hypot(nextPoint.x - current.x, nextPoint.y - current.y);
    if (distance === 0) throw new Error("A zero-length generated subdivision was encountered.");

    const params = styleParameters(style, distance);
    const startHandle = params.mirror && previousEndHandle
      ? [-previousEndHandle[0], -previousEndHandle[1]]
      : randomPair(rng, params.startTangent, params.startNormal);
    const endHandle = randomPair(rng, params.endTangent, params.endNormal);
    previousEndHandle = endHandle;

    const startOffset = mapLocal(current, nextPoint, startHandle, distance);
    const endOffset = mapLocal(current, nextPoint, endHandle, distance);
    const control1 = point(
      roundHalfAway(current.x + startOffset[0]),
      roundHalfAway(current.y + startOffset[1]),
    );
    const control2 = point(
      roundHalfAway(nextPoint.x + endOffset[0]),
      roundHalfAway(nextPoint.y + endOffset[1]),
    );

    commands.push({ command: "C", points: [control1, control2, nextPoint] });
    current = nextPoint;
    amount = nextAmount;
  }

  return commands;
}

function sketchSquare(size, seed, style) {
  const corners = [point(0, 0), point(size, 0), point(size, size), point(0, size)];
  const rng = new MT19937(seed);
  const commands = [{ command: "M", points: [corners[0]] }];

  for (let index = 0; index < corners.length; index += 1) {
    const start = corners[index];
    const end = corners[(index + 1) % corners.length];
    commands.push(...sketchLineSegment(start, end, style, rng));
  }
  commands.push({ command: "Z", points: [] });
  return commands;
}

function commandsToSvg(commands) {
  return commands.map((entry) => {
    if (entry.command === "M" || entry.command === "L") {
      return `${entry.command} ${entry.points[0].x} ${entry.points[0].y}`;
    }
    if (entry.command === "C") {
      const [c1, c2, end] = entry.points;
      return `C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${end.x} ${end.y}`;
    }
    return "Z";
  }).join(" ");
}

function parseSeed(raw) {
  if (!/^\d+$/.test(raw.trim())) throw new Error("Seed must contain digits only.");
  const value = BigInt(raw.trim());
  if (value < 0n || value > 0xffffffffn) {
    throw new Error("Seed must be between 0 and 4,294,967,295.");
  }
  return Number(value);
}

function formatInteger(value) {
  return Number(value).toLocaleString("en-US", { maximumFractionDigits: 0 });
}

const seedInput = document.querySelector("#seed");
const styleInput = document.querySelector("#style");
const sizeInput = document.querySelector("#size");
const previewError = document.querySelector("#preview-error");
const preview = document.querySelector("#preview");
const originalSquare = document.querySelector("#original-square");
const sketchedPath = document.querySelector("#sketched-path");

function updatePreview() {
  try {
    const seed = parseSeed(seedInput.value);
    const style = styleInput.value;
    const size = Number(sizeInput.value);
    if (!Number.isFinite(size) || size < 10 || !Number.isInteger(size)) {
      throw new Error("Square size must be an integer of at least 10.");
    }

    const commands = sketchSquare(size, seed, style);
    const pathData = commandsToSvg(commands);
    const padding = Math.max(size * 0.14, 180000);
    preview.setAttribute(
      "viewBox",
      `${-padding} ${-padding} ${size + 2 * padding} ${size + 2 * padding}`,
    );
    originalSquare.setAttribute("x", "0");
    originalSquare.setAttribute("y", "0");
    originalSquare.setAttribute("width", String(size));
    originalSquare.setAttribute("height", String(size));
    sketchedPath.setAttribute("d", pathData);

    document.querySelector("#stat-seed").textContent = String(seed);
    document.querySelector("#stat-style").textContent = style;
    document.querySelector("#stat-cubics").textContent = String(
      commands.filter((entry) => entry.command === "C").length,
    );
    document.querySelector("#stat-viewport").textContent = `${formatInteger(size)}²`;
    document.querySelector("#path-output").textContent = pathData;
    previewError.hidden = true;
  } catch (error) {
    previewError.textContent = error.message;
    previewError.hidden = false;
  }
}

[seedInput, styleInput, sizeInput].forEach((control) => {
  control.addEventListener("input", updatePreview);
  control.addEventListener("change", updatePreview);
});

document.querySelector("#randomize").addEventListener("click", () => {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  seedInput.value = String(value[0]);
  updatePreview();
});

function descendantsByLocalName(root, localName) {
  return [...root.getElementsByTagName("*")].filter(
    (element) => element.localName === localName,
  );
}

function firstDescendant(root, localName) {
  return descendantsByLocalName(root, localName)[0] ?? null;
}

function hasAncestorLocalName(element, localName) {
  let current = element.parentElement;
  while (current) {
    if (current.localName === localName) return true;
    current = current.parentElement;
  }
  return false;
}

function parseXml(raw) {
  const parser = new DOMParser();
  let documentNode = parser.parseFromString(raw, "application/xml");
  if (documentNode.querySelector("parsererror")) {
    const fragment = raw.replace(/^\s*<\?xml[^>]*\?>/, "");
    const wrapped = `
      <root
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
        xmlns:ask="http://schemas.microsoft.com/office/drawing/2018/sketchyshapes">
        ${fragment}
      </root>`;
    documentNode = parser.parseFromString(wrapped, "application/xml");
  }
  const parseError = documentNode.querySelector("parsererror");
  if (parseError) throw new Error("The XML could not be parsed. Check for incomplete tags or unbound prefixes.");
  return documentNode;
}

function numericPoint(element) {
  const x = Number(element.getAttribute("x"));
  const y = Number(element.getAttribute("y"));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return point(x, y);
}

function cubicCoefficients(p0, c1, c2, p3) {
  return {
    x: {
      a: -p0.x + 3 * c1.x - 3 * c2.x + p3.x,
      b: 3 * p0.x - 6 * c1.x + 3 * c2.x,
      c: -3 * p0.x + 3 * c1.x,
      d: p0.x,
    },
    y: {
      a: -p0.y + 3 * c1.y - 3 * c2.y + p3.y,
      b: 3 * p0.y - 6 * c1.y + 3 * c2.y,
      c: -3 * p0.y + 3 * c1.y,
      d: p0.y,
    },
  };
}

function analyzePath(pathElement) {
  const cubics = [];
  let current = null;
  let subpathStart = null;

  for (const command of [...pathElement.children]) {
    if (command.localName === "moveTo") {
      const target = numericPoint(firstDescendant(command, "pt"));
      if (target) {
        current = target;
        subpathStart = target;
      }
    } else if (command.localName === "lnTo") {
      const target = numericPoint(firstDescendant(command, "pt"));
      if (target) current = target;
    } else if (command.localName === "cubicBezTo") {
      const points = descendantsByLocalName(command, "pt").map(numericPoint);
      if (current && points.length === 3 && points.every(Boolean)) {
        const [c1, c2, end] = points;
        cubics.push({
          index: cubics.length + 1,
          p0: current,
          c1,
          c2,
          p3: end,
          coefficients: cubicCoefficients(current, c1, c2, end),
        });
        current = end;
      }
    } else if (command.localName === "close" && subpathStart) {
      current = subpathStart;
    }
  }
  return cubics;
}

function detectStyle(props) {
  if (!props) return null;
  const names = [
    ["lineSketchCurved", "curved"],
    ["lineSketchFreehand", "freehand"],
    ["lineSketchScribble", "scribble"],
    ["lineSketchNone", "none"],
  ];
  return names.find(([tag]) => firstDescendant(props, tag))?.[1] ?? null;
}

function analyzeXml(raw) {
  const documentNode = parseXml(raw);
  const props = firstDescendant(documentNode, "lineSketchStyleProps");
  const seedRaw = props?.getAttribute("sd") ?? null;
  const seed = seedRaw !== null && /^\d+$/.test(seedRaw) ? Number(seedRaw) : null;
  const style = detectStyle(props);

  let geometry = "Unknown";
  const preset = props ? firstDescendant(props, "prstGeom") : firstDescendant(documentNode, "prstGeom");
  if (preset) geometry = `Preset: ${preset.getAttribute("prst") || "unknown"}`;
  else if (props && firstDescendant(props, "custGeom")) geometry = "Custom geometry";

  const customGeometries = descendantsByLocalName(documentNode, "custGeom");
  const mainGeometry = customGeometries.find(
    (element) => !hasAncestorLocalName(element, "lineSketchStyleProps"),
  );
  const path = mainGeometry
    ? firstDescendant(mainGeometry, "path")
    : firstDescendant(documentNode, "path");
  if (!path) throw new Error("No DrawingML path was found in the supplied XML.");

  const width = path.getAttribute("w");
  const height = path.getAttribute("h");
  const cubics = analyzePath(path);
  return { seed, style, geometry, width, height, cubics };
}

function coefficientLine(axis, values) {
  return `${axis}(t): a=${formatInteger(values.a)}  b=${formatInteger(values.b)}  c=${formatInteger(values.c)}  d=${formatInteger(values.d)}`;
}

let latestAnalysis = null;
const xmlInput = document.querySelector("#xml-input");
const xmlError = document.querySelector("#xml-error");
const xmlResults = document.querySelector("#xml-results");
const loadPreviewButton = document.querySelector("#load-preview");

function renderXmlAnalysis(analysis) {
  document.querySelector("#xml-seed").textContent = analysis.seed ?? "Not found";
  document.querySelector("#xml-style").textContent = analysis.style ?? "Not found";
  document.querySelector("#xml-geometry").textContent = analysis.geometry;
  document.querySelector("#xml-viewport").textContent = analysis.width && analysis.height
    ? `${formatInteger(analysis.width)} × ${formatInteger(analysis.height)}`
    : "Not specified";

  const list = document.querySelector("#coefficient-list");
  list.replaceChildren();
  if (analysis.cubics.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-result";
    empty.textContent = "No numeric cubicBezTo commands were found in this path.";
    list.append(empty);
  } else {
    for (const cubic of analysis.cubics) {
      const card = document.createElement("article");
      card.className = "coefficient-card";
      const label = document.createElement("p");
      label.textContent = `Cubic ${cubic.index}`;
      const code = document.createElement("code");
      code.textContent = [
        coefficientLine("x", cubic.coefficients.x),
        coefficientLine("y", cubic.coefficients.y),
      ].join("\n");
      card.append(label, code);
      list.append(card);
    }
  }

  loadPreviewButton.disabled = analysis.seed === null || !["curved", "freehand", "scribble"].includes(analysis.style);
  xmlResults.hidden = false;
}

function calculateXml() {
  try {
    if (!xmlInput.value.trim()) throw new Error("Paste some PowerPoint XML first.");
    latestAnalysis = analyzeXml(xmlInput.value);
    renderXmlAnalysis(latestAnalysis);
    xmlError.hidden = true;
  } catch (error) {
    latestAnalysis = null;
    xmlResults.hidden = true;
    loadPreviewButton.disabled = true;
    xmlError.textContent = error.message;
    xmlError.hidden = false;
  }
}

document.querySelector("#calculate").addEventListener("click", calculateXml);

loadPreviewButton.addEventListener("click", () => {
  if (!latestAnalysis) return;
  seedInput.value = String(latestAnalysis.seed);
  styleInput.value = latestAnalysis.style;
  const width = Number(latestAnalysis.width);
  const height = Number(latestAnalysis.height);
  if (Number.isInteger(width) && width >= 10 && width === height) {
    sizeInput.value = String(width);
  }
  updatePreview();
  document.querySelector("#preview-title").scrollIntoView({ behavior: "smooth", block: "start" });
});

function commandsToDrawingMl(commands, size, seed, style) {
  const tags = {
    curved: "lineSketchCurved",
    freehand: "lineSketchFreehand",
    scribble: "lineSketchScribble",
  };
  const commandXml = commands.map((entry) => {
    if (entry.command === "M") {
      const p = entry.points[0];
      return `<a:moveTo><a:pt x="${p.x}" y="${p.y}"/></a:moveTo>`;
    }
    if (entry.command === "L") {
      const p = entry.points[0];
      return `<a:lnTo><a:pt x="${p.x}" y="${p.y}"/></a:lnTo>`;
    }
    if (entry.command === "C") {
      return `<a:cubicBezTo>${entry.points.map((p) => `<a:pt x="${p.x}" y="${p.y}"/>`).join("")}</a:cubicBezTo>`;
    }
    return "<a:close/>";
  }).join("\n          ");

  return `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
      xmlns:ask="http://schemas.microsoft.com/office/drawing/2018/sketchyshapes">
  <p:spPr>
    <a:custGeom>
      <a:pathLst>
        <a:path w="${size}" h="${size}">
          ${commandXml}
        </a:path>
      </a:pathLst>
    </a:custGeom>
    <a:ln>
      <a:extLst><a:ext uri="{C807C97D-BFC1-408E-A445-0C87EB9F89A2}">
        <ask:lineSketchStyleProps sd="${seed}">
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <ask:type><ask:${tags[style]}/></ask:type>
        </ask:lineSketchStyleProps>
      </a:ext></a:extLst>
    </a:ln>
  </p:spPr>
</p:sp>`;
}

document.querySelector("#sample-xml").addEventListener("click", () => {
  try {
    const seed = parseSeed(seedInput.value);
    const style = styleInput.value;
    const size = Number(sizeInput.value);
    const commands = sketchSquare(size, seed, style);
    xmlInput.value = commandsToDrawingMl(commands, size, seed, style);
    calculateXml();
  } catch (error) {
    xmlError.textContent = error.message;
    xmlError.hidden = false;
  }
});

updatePreview();
