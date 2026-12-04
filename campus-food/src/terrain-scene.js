import campusData from "./data/campus-map.json";
import elevationData from "./data/elevation.json";
import geography from "./data/geography.json" with { type: "json" };
import { sampleElevation } from "./elevation.js";
import { createMapHeat } from "./map-heat.js";

const DEG = Math.PI / 180;
const ORIGIN_LAT = geography.center[0];
const ORIGIN_LNG = geography.center[1];
const M_PER_LAT = 111132.92;
const M_PER_LNG = M_PER_LAT * Math.cos(ORIGIN_LAT * DEG);

// A fixed, slightly lowered view keeps the skyline legible while the map stays
// readable from directly above when zoomed in.
const PITCH = 52 * DEG;
const SIN_PITCH = Math.sin(PITCH);
const COS_PITCH = Math.cos(PITCH);

const MAX_DPR = 2;
const MAX_PIXELS = 4_500_000;
const MAX_SCALE = 8;
const RESET_MAX_SCALE = 3.2;
const MIN_FIT_SPAN = 280;
const TERRAIN_MARGIN = 520;
const TERRAIN_BUCKETS = 22;
const SHADE_BUCKETS = 6;
const LIGHT = normalize3(-0.52, 0.44, 0.73);
const CAMERA_MOTION_MS = 160;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

function nowMs() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function normalizeAngle(angle) {
  return (
    ((angle + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI
  );
}

// Matches the dashboard's --motion-ease curve without relying on CSS timers.
function easeMotion(t) {
  const x1 = 0.2;
  const y1 = 0.7;
  const x2 = 0.3;
  const y2 = 1;
  const sample = (a, b, u) =>
    3 * (1 - u) * (1 - u) * u * a + 3 * (1 - u) * u * u * b + u * u * u;
  let lo = 0;
  let hi = 1;
  let u = clamp(t, 0, 1);
  for (let i = 0; i < 8; i++) {
    const x = sample(x1, x2, u);
    if (Math.abs(x - t) < 1e-4) break;
    if (x < t) lo = u;
    else hi = u;
    u = (lo + hi) / 2;
  }
  return sample(y1, y2, u);
}

function normalize3(x, y, z) {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

function hash2(x, y) {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

function lonLatToWorld(lat, lng) {
  return { x: (lng - ORIGIN_LNG) * M_PER_LNG, y: (lat - ORIGIN_LAT) * M_PER_LAT };
}

function worldToLatLng(x, y) {
  return { lat: ORIGIN_LAT + y / M_PER_LAT, lng: ORIGIN_LNG + x / M_PER_LNG };
}

function readLatLng(value) {
  if (Array.isArray(value) && value.length >= 2) {
    const lat = Number(value[0]);
    const lng = Number(value[1]);
    return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
  }
  if (value && Array.isArray(value.coordinates)) return readLatLng(value.coordinates);
  if (value && Number.isFinite(Number(value.lat)) && Number.isFinite(Number(value.lng))) {
    return [Number(value.lat), Number(value.lng)];
  }
  return null;
}

function normalizePoints(points) {
  if (!Array.isArray(points)) return [];
  const out = [];
  for (const point of points) {
    const ll = readLatLng(point);
    if (ll) out.push(ll);
  }
  return out;
}

function hexToRgb(hex) {
  let value = String(hex || "#ddcfb8").replace("#", "");
  if (value.length === 3) value = value.replace(/./g, (c) => c + c);
  const n = Number.parseInt(value, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function scaleRgb(rgb, factor) {
  return [
    clamp(Math.round(rgb[0] * factor), 0, 255),
    clamp(Math.round(rgb[1] * factor), 0, 255),
    clamp(Math.round(rgb[2] * factor), 0, 255),
  ];
}

function rgbCss(rgb, alpha = 1) {
  return alpha >= 1
    ? `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`
    : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
}

function mixRgb(a, b, t) {
  return [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
  ];
}

function normalizeElevation(source) {
  const [[fallbackSouth, fallbackWest], [fallbackNorth, fallbackEast]] =
    geography.mapBounds;
  const rows = Number(source?.rows);
  const cols = Number(source?.cols);
  const south = Number(source?.south);
  const west = Number(source?.west);
  const north = Number(source?.north);
  const east = Number(source?.east);
  const meters = Array.isArray(source?.meters) ? source.meters : null;
  const valid =
    Number.isFinite(rows) &&
    Number.isFinite(cols) &&
    rows >= 2 &&
    cols >= 2 &&
    meters &&
    meters.length >= rows * cols &&
    [south, west, north, east].every(Number.isFinite) &&
    north > south &&
    east > west;

  if (!valid) {
    return {
      rows: 2,
      cols: 2,
      south: fallbackSouth,
      west: fallbackWest,
      north: fallbackNorth,
      east: fallbackEast,
      meters: [0, 0, 0, 0],
      min: 0,
      max: 0,
      valid: false,
    };
  }

  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < rows * cols; i++) {
    const v = Number(meters[i]);
    if (Number.isFinite(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    min = 0;
    max = 0;
  }
  return {
    rows,
    cols,
    south,
    west,
    north,
    east,
    meters,
    min,
    max,
    valid: true,
  };
}

function elevationAtWorld(elev, x, y) {
  const { lat, lng } = worldToLatLng(x, y);
  return sampleElevation(elev, lat, lng);
}

// Outside the sampled DEM there is no data to show. Rather than extruding a
// contour wall from the edge cells, settle into a quiet haze-coloured plateau.
function terrainElevationAtWorld(elev, x, y) {
  const { lat, lng } = worldToLatLng(x, y);
  const z = sampleElevation(elev, lat, lng);
  const outsideX =
    lng < elev.west
      ? (elev.west - lng) * M_PER_LNG
      : lng > elev.east
        ? (lng - elev.east) * M_PER_LNG
        : 0;
  const outsideY =
    lat < elev.south
      ? (elev.south - lat) * M_PER_LAT
      : lat > elev.north
        ? (lat - elev.north) * M_PER_LAT
        : 0;
  const distance = Math.hypot(outsideX, outsideY);
  if (distance <= 0) return z;
  const plateau = (elev.min + elev.max) / 2;
  const t = clamp(distance / 260, 0, 1);
  return lerp(z, plateau, t * t * (3 - 2 * t));
}

function signedArea(ring) {
  let area = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

function polygonCentroid(ring) {
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area) < 1e-6) {
    let x = 0;
    let y = 0;
    for (const p of ring) {
      x += p.x;
      y += p.y;
    }
    return { x: x / ring.length, y: y / ring.length };
  }
  return { x: cx / (3 * area), y: cy / (3 * area) };
}

function cleanRing(points) {
  const out = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.08) out.push(p);
  }
  if (
    out.length > 2 &&
    Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) < 0.1
  ) {
    out.pop();
  }
  return out;
}

function densifyRing(ring, maxStep, elev) {
  const out = [];
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / maxStep));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const x = lerp(a.x, b.x, t);
      const y = lerp(a.y, b.y, t);
      out.push({ x, y, z: elevationAtWorld(elev, x, y) });
    }
  }
  return out;
}

function densifyLine(coords, maxStep, elev) {
  const out = [];
  for (let i = 1; i < coords.length; i++) {
    const [lng1, lat1] = coords[i - 1];
    const [lng2, lat2] = coords[i];
    const steps = Math.max(
      1,
      Math.ceil(
        Math.hypot(
          (lng2 - lng1) * M_PER_LNG,
          (lat2 - lat1) * M_PER_LAT,
        ) / maxStep,
      ),
    );
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const lat = lerp(lat1, lat2, t);
      const lng = lerp(lng1, lng2, t);
      const p = lonLatToWorld(lat, lng);
      out.push({ x: p.x, y: p.y, z: sampleElevation(elev, lat, lng) });
    }
  }
  const [lng, lat] = coords[coords.length - 1];
  const p = lonLatToWorld(lat, lng);
  out.push({ x: p.x, y: p.y, z: sampleElevation(elev, lat, lng) });
  return out;
}

const WALL_COLORS = {
  university: "#dfe7ed",
  dormitory: "#dce4ea",
  apartments: "#dfe6ec",
  hospital: "#e7ecf0",
  kindergarten: "#dfe8ed",
  retail: "#e1e7eb",
  house: "#dfe5ea",
  garages: "#d4dce2",
  garage: "#d4dce2",
  shed: "#d8dfe5",
  service: "#dae1e6",
  yes: "#dde4e9",
};

const ROOF_COLORS = {
  university: "#9fb3c2",
  dormitory: "#99adbc",
  apartments: "#94a9b8",
  hospital: "#aab9c4",
  kindergarten: "#9fb3bd",
  retail: "#a9b7c0",
  house: "#9caeba",
  garages: "#8fa0ac",
  garage: "#8fa0ac",
  shed: "#96a6b1",
  service: "#9dabb6",
  yes: "#99aab7",
};

const BUILDING_HEIGHTS = {
  university: 15,
  dormitory: 14,
  hospital: 13,
  apartments: 18,
  kindergarten: 6.5,
  retail: 7,
  house: 6.5,
  garages: 3.1,
  garage: 3.1,
  shed: 2.8,
  service: 4.5,
  yes: 8.5,
};

const ROAD_WIDTHS = {
  primary: 16,
  secondary: 13,
  tertiary: 11,
  residential: 8,
  unclassified: 7,
  service: 4.5,
  footway: 2.4,
  steps: 2.2,
  secondary_link: 8,
};

const ROAD_STYLES = {
  primary: { casing: "#b7c6d1", fill: "#ffffff" },
  secondary: { casing: "#bccad4", fill: "#ffffff" },
  tertiary: { casing: "#c2cfd8", fill: "#ffffff" },
  residential: { casing: "#c7d3db", fill: "#ffffff" },
  unclassified: { casing: "#ccd7de", fill: "#fdfefe" },
  service: { casing: "#d2dce2", fill: "#fafcfd" },
  footway: { casing: "#d8e1e6", fill: "#f7fafb" },
  steps: { casing: "#d4dee4", fill: "#f4f8f9" },
  secondary_link: { casing: "#bccad4", fill: "#ffffff" },
};

const AREA_STYLES = {
  campus: {
    fill: "rgba(148,192,168,0.38)",
    stroke: "rgba(62,120,88,0.58)",
    width: 1.1,
    dash: [5, 4],
  },
  green: {
    fill: "rgba(150,201,162,0.62)",
    stroke: "rgba(92,150,108,0.45)",
    width: 0.7,
    dash: null,
  },
  pitch: {
    fill: "rgba(105,178,128,0.78)",
    stroke: "rgba(57,128,83,0.62)",
    width: 1,
    dash: null,
  },
};

function buildingHeight(props, subtype) {
  const direct = Number.parseFloat(String(props.height ?? "").replace(",", "."));
  if (Number.isFinite(direct) && direct > 1) return clamp(direct, 2.5, 60);
  const levels = Number.parseFloat(
    String(
      props["building:levels"] ?? props.levels ?? props["building:levels:aboveground"] ?? "",
    ),
  );
  if (Number.isFinite(levels) && levels > 0) return clamp(levels * 3.15 + 0.8, 3, 60);
  return BUILDING_HEIGHTS[subtype] ?? 8;
}

function shortenRoadName(name) {
  return String(name)
    .replace(/(^|\s)улица(?=\s|$)/g, "$1ул.")
    .replace(/(^|\s)проспект(?=\s|$)/g, "$1пр-т")
    .replace(/(^|\s)проезд(?=\s|$)/g, "$1пр-д")
    .replace(/(^|\s)переулок(?=\s|$)/g, "$1пер.")
    .replace(/(^|\s)площадь(?=\s|$)/g, "$1пл.");
}

function makeBuilding(ring, props, area, index, elev) {
  const subtype = props.subtype || "yes";
  const ground = ring.map((p) => elevationAtWorld(elev, p.x, p.y));
  let minGround = Infinity;
  let maxGround = -Infinity;
  for (const z of ground) {
    if (z < minGround) minGround = z;
    if (z > maxGround) maxGround = z;
  }
  const height = buildingHeight(props, subtype);
  const roofZ = maxGround + height;
  const variation = 0.96 + hash2(index * 1.7, 3.1) * 0.07;
  const wallBase = hexToRgb(WALL_COLORS[subtype] || WALL_COLORS.yes);
  const roofBase = hexToRgb(ROOF_COLORS[subtype] || ROOF_COLORS.yes);
  const wallColors = [
    rgbCss(scaleRgb(wallBase, 1.07 * variation)),
    rgbCss(scaleRgb(wallBase, 0.96 * variation)),
    rgbCss(scaleRgb(wallBase, 0.86 * variation)),
  ];
  const roofColor = rgbCss(scaleRgb(roofBase, (0.97 + hash2(index, 9.4) * 0.07) * variation));
  const roofEdge = rgbCss(scaleRgb(roofBase, 0.7 * variation));

  const winding = signedArea(ring) >= 0 ? 1 : -1;
  const groups = [[], [], []];
  for (let i = 0, n = ring.length; i < n; i++) {
    const j = (i + 1) % n;
    const dx = ring[j].x - ring[i].x;
    const dy = ring[j].y - ring[i].y;
    const len = Math.hypot(dx, dy);
    if (len < 0.05) continue;
    const nx = winding > 0 ? dy / len : -dy / len;
    const ny = winding > 0 ? -dx / len : dx / len;
    const dot = nx * LIGHT[0] + ny * LIGHT[1];
    const group = dot > 0.3 ? 0 : dot > -0.2 ? 1 : 2;
    groups[group].push([i, j]);
  }

  const centroid = polygonCentroid(ring);
  return {
    ring,
    ground,
    roofZ,
    minGround,
    maxGround,
    height,
    groups,
    wallColors,
    roofColor,
    roofEdge,
    centroid,
    area,
    label:
      props.name && String(props.name).trim().length > 1
        ? {
            text: String(props.name).trim(),
            x: centroid.x,
            y: centroid.y,
            z: roofZ + 1.2,
            area,
          }
        : null,
  };
}

function makeArea(kind, ring, area, elev) {
  const style = AREA_STYLES[kind];
  const centroid = polygonCentroid(ring);
  const dense = densifyRing(ring, 22, elev);
  return {
    kind,
    ring: dense,
    fill: style.fill,
    stroke: style.stroke,
    width: style.width,
    dash: style.dash,
    area,
    centroid,
  };
}

function terrainRamp(t) {
  const stops = [
    [0, [158, 184, 164]],
    [0.28, [170, 196, 175]],
    [0.52, [184, 207, 187]],
    [0.74, [198, 217, 198]],
    [0.9, [210, 223, 208]],
    [1, [219, 226, 214]],
  ];
  const x = clamp(t, 0, 1);
  for (let i = 1; i < stops.length; i++) {
    if (x <= stops[i][0]) {
      const a = stops[i - 1];
      const b = stops[i];
      return mixRgb(a[1], b[1], (x - a[0]) / (b[0] - a[0] || 1));
    }
  }
  return stops[stops.length - 1][1];
}

function buildTerrainMesh(elev, step, maxCells) {
  const elevBounds = {
    minX: (elev.west - ORIGIN_LNG) * M_PER_LNG,
    maxX: (elev.east - ORIGIN_LNG) * M_PER_LNG,
    minY: (elev.south - ORIGIN_LAT) * M_PER_LAT,
    maxY: (elev.north - ORIGIN_LAT) * M_PER_LAT,
  };
  const [[mapSouth, mapWest], [mapNorth, mapEast]] = geography.mapBounds;
  const mapBounds = {
    minX: (mapWest - ORIGIN_LNG) * M_PER_LNG,
    maxX: (mapEast - ORIGIN_LNG) * M_PER_LNG,
    minY: (mapSouth - ORIGIN_LAT) * M_PER_LAT,
    maxY: (mapNorth - ORIGIN_LAT) * M_PER_LAT,
  };
  const bounds = {
    minX: Math.min(elevBounds.minX, mapBounds.minX) - TERRAIN_MARGIN,
    maxX: Math.max(elevBounds.maxX, mapBounds.maxX) + TERRAIN_MARGIN,
    minY: Math.min(elevBounds.minY, mapBounds.minY) - TERRAIN_MARGIN,
    maxY: Math.max(elevBounds.maxY, mapBounds.maxY) + TERRAIN_MARGIN,
  };
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanY = Math.max(1, bounds.maxY - bounds.minY);
  const cols = clamp(Math.round(spanX / step) + 1, 24, maxCells);
  const rows = clamp(Math.round(spanY / step) + 1, 24, maxCells);
  const xs = new Float32Array(rows * cols);
  const ys = new Float32Array(rows * cols);
  const zs = new Float32Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    const y = bounds.minY + (r / (rows - 1)) * spanY;
    for (let c = 0; c < cols; c++) {
      const x = bounds.minX + (c / (cols - 1)) * spanX;
      const i = r * cols + c;
      xs[i] = x;
      ys[i] = y;
      zs[i] = terrainElevationAtWorld(elev, x, y);
    }
  }

  const dataMin = elev.valid ? elev.min : 0;
  const dataMax = elev.valid ? elev.max : 0;
  const range = Math.max(1, dataMax - dataMin);
  const cellW = cols - 1;
  const dx = spanX / cellW;
  const dy = spanY / (rows - 1);
  const bucketMap = new Map();
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cellW; c++) {
      const i0 = r * cols + c;
      const i1 = i0 + 1;
      const i3 = i0 + cols;
      const i2 = i3 + 1;
      const z00 = zs[i0];
      const z10 = zs[i1];
      const z01 = zs[i3];
      const z11 = zs[i2];
      const dzdx = (z10 + z11 - z00 - z01) / (2 * dx);
      const dzdy = (z01 + z11 - z00 - z10) / (2 * dy);
      const relief = 1.7;
      const nx = -dzdx * relief;
      const ny = -dzdy * relief;
      const nz = 1;
      const norm = Math.hypot(nx, ny, nz) || 1;
      const dot = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / norm;
      const slope = Math.hypot(dzdx, dzdy);
      const shade = clamp(0.76 + 0.34 * dot - clamp((slope - 0.03) * 0.18, 0, 0.07), 0.73, 1.11);
      const zAvg = (z00 + z10 + z01 + z11) / 4;
      let t = clamp((zAvg - dataMin) / range, 0, 1);
      t = clamp(t + (hash2(r, c) - 0.5) * 0.022, 0, 1);
      const tq = clamp(Math.round(t * (TERRAIN_BUCKETS - 1)), 0, TERRAIN_BUCKETS - 1);
      const sq = clamp(
        Math.round(((shade - 0.76) / 0.34) * (SHADE_BUCKETS - 1)),
        0,
        SHADE_BUCKETS - 1,
      );
      const key = sq * TERRAIN_BUCKETS + tq;
      let bucket = bucketMap.get(key);
      if (!bucket) {
        const base = terrainRamp(tq / (TERRAIN_BUCKETS - 1));
        const factor = 0.76 + (sq / (SHADE_BUCKETS - 1)) * 0.34;
        bucket = { color: rgbCss(scaleRgb(base, factor)), cells: [] };
        bucketMap.set(key, bucket);
      }
      bucket.cells.push(r * cellW + c);
    }
  }

  return {
    xs,
    ys,
    zs,
    rows,
    cols,
    bounds,
    buckets: [...bucketMap.values()],
    baseColor: rgbCss(scaleRgb(terrainRamp(0.5), 1)),
  };
}

function buildFeatures(elev) {
  const buildings = [];
  const areas = [];
  const roadGroups = new Map();
  const roadLabelCandidates = [];
  const buildingLabels = [];
  let campusLabel = null;
  let maxRing = 3;

  function addPolygonRing(ring, props) {
    const clean = cleanRing(ring);
    if (clean.length < 3) return;
    const area = Math.abs(signedArea(clean));
    if (area < 1) return;
    const kind = props.kind;
    if (kind === "building") {
      const building = makeBuilding(clean, props, area, buildings.length, elev);
      buildings.push(building);
      if (clean.length > maxRing) maxRing = clean.length;
      if (building.label) buildingLabels.push(building.label);
      return;
    }
    if (kind !== "campus" && kind !== "green" && kind !== "pitch") return;
    const areaFeature = makeArea(kind, clean, area, elev);
    areas.push(areaFeature);
    if (kind === "campus" && (!campusLabel || area > campusLabel.area)) {
      campusLabel = {
        text: "Территория СГТУ",
        x: areaFeature.centroid.x,
        y: areaFeature.centroid.y,
        z: elevationAtWorld(elev, areaFeature.centroid.x, areaFeature.centroid.y),
        area,
      };
    }
  }

  function addRoad(coords, props) {
    if (coords.length < 2) return;
    const subtype = props.subtype || "residential";
    const points = densifyLine(coords, 16, elev);
    if (points.length < 2) return;
    let group = roadGroups.get(subtype);
    if (!group) {
      const style = ROAD_STYLES[subtype] || ROAD_STYLES.residential;
      group = {
        subtype,
        widthMeters: ROAD_WIDTHS[subtype] ?? 6,
        casing: style.casing,
        fill: style.fill,
        roads: [],
      };
      roadGroups.set(subtype, group);
    }
    group.roads.push(points);

    if (props.name) {
      let best = null;
      for (let i = 1; i < coords.length; i++) {
        const [lng1, lat1] = coords[i - 1];
        const [lng2, lat2] = coords[i];
        const a = lonLatToWorld(lat1, lng1);
        const b = lonLatToWorld(lat2, lng2);
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (!best || length > best.length) {
          best = {
            name: String(props.name),
            text: shortenRoadName(props.name),
            a: { ...a, z: sampleElevation(elev, lat1, lng1) },
            b: { ...b, z: sampleElevation(elev, lat2, lng2) },
            length,
          };
        }
      }
      if (best && best.length > 25) roadLabelCandidates.push(best);
    }
  }

  for (const feature of campusData.features || []) {
    const geometry = feature.geometry;
    const props = feature.properties || {};
    if (!geometry) continue;
    if (geometry.type === "Polygon") {
      for (const ring of geometry.coordinates) {
        addPolygonRing(
          ring.map(([lng, lat]) => lonLatToWorld(lat, lng)),
          props,
        );
      }
    } else if (geometry.type === "MultiPolygon") {
      for (const polygon of geometry.coordinates) {
        for (const ring of polygon) {
          addPolygonRing(
            ring.map(([lng, lat]) => lonLatToWorld(lat, lng)),
            props,
          );
        }
      }
    } else if (geometry.type === "LineString") {
      addRoad(geometry.coordinates, props);
    } else if (geometry.type === "MultiLineString") {
      for (const line of geometry.coordinates) addRoad(line, props);
    }
  }

  const byName = new Map();
  for (const candidate of roadLabelCandidates) {
    const existing = byName.get(candidate.name);
    if (!existing || candidate.length > existing.length) {
      byName.set(candidate.name, candidate);
    }
  }
  const roadLabels = [...byName.values()].sort((a, b) => b.length - a.length);

  areas.sort((a, b) => {
    const order = { campus: 0, green: 1, pitch: 2 };
    return order[a.kind] - order[b.kind];
  });
  buildingLabels.sort((a, b) => b.area - a.area);

  const roads = [...roadGroups.values()].sort((a, b) => b.widthMeters - a.widthMeters);

  return { buildings, areas, roads, roadLabels, buildingLabels, campusLabel, maxRing };
}

function getWorld() {
  const elev = normalizeElevation(elevationData);
  const terrainNear = buildTerrainMesh(elev, 12, 220);
  const terrainFar = buildTerrainMesh(elev, 30, 120);
  const features = buildFeatures(elev);
  const [[south, west], [north, east]] = geography.mapBounds;
  const mapBounds = {
    minX: (west - ORIGIN_LNG) * M_PER_LNG,
    maxX: (east - ORIGIN_LNG) * M_PER_LNG,
    minY: (south - ORIGIN_LAT) * M_PER_LAT,
    maxY: (north - ORIGIN_LAT) * M_PER_LAT,
  };
  const cameraBounds = {
    minX: Math.min(mapBounds.minX, terrainNear.bounds.minX) - 80,
    maxX: Math.max(mapBounds.maxX, terrainNear.bounds.maxX) + 80,
    minY: Math.min(mapBounds.minY, terrainNear.bounds.minY) - 80,
    maxY: Math.max(mapBounds.maxY, terrainNear.bounds.maxY) + 80,
  };
  return { elev, terrainNear, terrainFar, mapBounds, cameraBounds, ...features };
}

let worldCache = null;
function world() {
  if (!worldCache) worldCache = getWorld();
  return worldCache;
}

function computeDpr(width, height) {
  const device = typeof globalThis.devicePixelRatio === "number" ? globalThis.devicePixelRatio : 1;
  let dpr = clamp(device, 1, MAX_DPR);
  while (dpr > 1 && width * height * dpr * dpr > MAX_PIXELS) dpr -= 0.25;
  return Math.max(1, dpr);
}

function minScaleFor(bounds, width, height) {
  const spanX = Math.max(200, bounds.maxX - bounds.minX);
  const spanY = Math.max(200, bounds.maxY - bounds.minY);
  const availW = Math.max(120, width - 100);
  const availH = Math.max(120, height - 150);
  const fit = Math.min(availW / spanX, availH / (spanY * SIN_PITCH));
  return clamp(fit * 0.95, 0.1, 1.6);
}

function paddingFor(width, height) {
  return {
    left: clamp(width * 0.07, 32, 64),
    right: clamp(width * 0.07, 32, 64),
    top: clamp(height * 0.16, 54, 86),
    bottom: clamp(height * 0.1, 40, 62),
  };
}

function roadScreenWidth(meters, scale) {
  return clamp(meters * 0.9 * Math.pow(scale, 0.62), 1, 16);
}

export function createCampusScene(canvas) {
  if (!canvas || typeof canvas.getContext !== "function") return null;
  let ctx = null;
  try {
    ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
  } catch {
    ctx = null;
  }
  if (!ctx) {
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
  }
  if (!ctx) return null;

  const data = world();
  const view = {
    width: 0,
    height: 0,
    dpr: 1,
    scale: 1,
    minScale: 0.25,
    cx: 0,
    cy: 0,
    z0: 0,
    yaw: 0,
    points: [],
  };
  const meshSize = Math.max(
    data.terrainNear.rows * data.terrainNear.cols,
    data.terrainFar.rows * data.terrainFar.cols,
  );
  const buildingOrder = data.buildings.slice();
  const meshX = new Float32Array(meshSize);
  const meshY = new Float32Array(meshSize);
  const bx = new Float32Array(Math.max(4, data.maxRing));
  const by = new Float32Array(Math.max(4, data.maxRing));
  const bz = new Float32Array(Math.max(4, data.maxRing));
  let orderYaw = NaN;
  let animation = null;
  let reducedMotion = false;

  function clampCenterOf(camera) {
    camera.cx = clamp(camera.cx, data.cameraBounds.minX, data.cameraBounds.maxX);
    camera.cy = clamp(camera.cy, data.cameraBounds.minY, data.cameraBounds.maxY);
  }

  function clampCenter() {
    clampCenterOf(view);
  }

  function cameraSnapshot() {
    return {
      scale: view.scale,
      cx: view.cx,
      cy: view.cy,
      z0: view.z0,
      yaw: view.yaw,
    };
  }

  function cameraTarget() {
    if (!animation) return cameraSnapshot();
    const to = animation.to;
    return { scale: to.scale, cx: to.cx, cy: to.cy, z0: to.z0, yaw: to.yaw };
  }

  function applyCamera(camera) {
    view.scale = camera.scale;
    view.cx = camera.cx;
    view.cy = camera.cy;
    view.z0 = camera.z0;
    view.yaw = camera.yaw;
  }

  function motionOptions(options) {
    const duration = Number(options?.duration);
    return {
      animate: options?.animate === true,
      duration: Number.isFinite(duration)
        ? Math.max(0, duration)
        : CAMERA_MOTION_MS,
    };
  }

  function animateTo(target, options) {
    const motion = motionOptions(options);
    target.scale = clamp(target.scale, view.minScale, MAX_SCALE);
    target.yaw = normalizeAngle(target.yaw);
    clampCenterOf(target);
    animation = null;
    const from = cameraSnapshot();
    const settled =
      Math.abs(from.scale - target.scale) < 1e-4 &&
      Math.abs(from.cx - target.cx) < 0.05 &&
      Math.abs(from.cy - target.cy) < 0.05 &&
      Math.abs(from.z0 - target.z0) < 0.01 &&
      Math.abs(normalizeAngle(target.yaw - from.yaw)) < 1e-4;
    if (!motion.animate || reducedMotion || motion.duration <= 0 || settled) {
      applyCamera(target);
      return false;
    }
    animation = {
      from,
      to: target,
      start: nowMs(),
      duration: motion.duration,
    };
    return true;
  }

  function advance() {
    if (!animation) return false;
    const elapsed = nowMs() - animation.start;
    const t = clamp(elapsed / animation.duration, 0, 1);
    if (t >= 1) {
      applyCamera(animation.to);
      animation = null;
      return false;
    }
    const e = easeMotion(t);
    const from = animation.from;
    const to = animation.to;
    view.scale = clamp(lerp(from.scale, to.scale, e), view.minScale, MAX_SCALE);
    view.cx = lerp(from.cx, to.cx, e);
    view.cy = lerp(from.cy, to.cy, e);
    view.z0 = lerp(from.z0, to.z0, e);
    view.yaw = normalizeAngle(from.yaw + normalizeAngle(to.yaw - from.yaw) * e);
    return true;
  }

  function cancelMotion() {
    animation = null;
  }

  function setReducedMotion(value) {
    reducedMotion = !!value;
    if (reducedMotion && animation) {
      const target = animation.to;
      animation = null;
      applyCamera(target);
    }
  }

  function projectWorld(x, y, z) {
    const dx = x - view.cx;
    const dy = y - view.cy;
    const cosY = Math.cos(view.yaw);
    const sinY = Math.sin(view.yaw);
    const u = dx * cosY - dy * sinY;
    const v = dx * sinY + dy * cosY;
    return {
      x: view.width / 2 + u * view.scale,
      y:
        view.height / 2 -
        (v * SIN_PITCH + (z - view.z0) * COS_PITCH) * view.scale,
    };
  }

  function projectCoordinates(coordinates) {
    const ll = readLatLng(coordinates);
    if (!ll) return { x: NaN, y: NaN };
    const p = lonLatToWorld(ll[0], ll[1]);
    return projectWorld(p.x, p.y, sampleElevation(data.elev, ll[0], ll[1]));
  }

  function coordinatesAt(screenX, screenY) {
    const u = (screenX - view.width / 2) / view.scale;
    const projectedY = (view.height / 2 - screenY) / view.scale;
    const cosYaw = Math.cos(view.yaw);
    const sinYaw = Math.sin(view.yaw);
    let low = data.elev.min;
    let high = data.elev.max;
    let coordinates;
    // Find where the screen ray meets the sampled terrain surface.
    for (let iteration = 0; iteration < 22; iteration++) {
      const z = (low + high) / 2;
      const v = (projectedY - (z - view.z0) * COS_PITCH) / SIN_PITCH;
      coordinates = worldToLatLng(
        view.cx + u * cosYaw + v * sinYaw,
        view.cy - u * sinYaw + v * cosYaw,
      );
      if (z < sampleElevation(data.elev, coordinates.lat, coordinates.lng)) low = z;
      else high = z;
    }
    return [coordinates.lat, coordinates.lng];
  }

  function resize(width, height) {
    const w = Number.isFinite(width) && width > 0 ? width : 1;
    const h = Number.isFinite(height) && height > 0 ? height : 1;
    view.width = w;
    view.height = h;
    view.dpr = computeDpr(w, h);
    const pw = Math.max(1, Math.round(w * view.dpr));
    const ph = Math.max(1, Math.round(h * view.dpr));
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    view.minScale = minScaleFor(data.mapBounds, w, h);
    view.scale = clamp(view.scale, view.minScale, MAX_SCALE);
    clampCenter();
    if (animation) {
      animation.to.scale = clamp(animation.to.scale, view.minScale, MAX_SCALE);
      clampCenterOf(animation.to);
    }
  }

  function reset(points, options) {
    const active = normalizePoints(points);
    view.points = active;
    orderYaw = NaN;

    let minX;
    let maxX;
    let minY;
    let maxY;
    if (active.length) {
      minX = Infinity;
      maxX = -Infinity;
      minY = Infinity;
      maxY = -Infinity;
      for (const [lat, lng] of active) {
        const p = lonLatToWorld(lat, lng);
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    } else {
      minX = data.mapBounds.minX;
      maxX = data.mapBounds.maxX;
      minY = data.mapBounds.minY;
      maxY = data.mapBounds.maxY;
    }

    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    if (maxX - minX < MIN_FIT_SPAN) {
      minX = midX - MIN_FIT_SPAN / 2;
      maxX = midX + MIN_FIT_SPAN / 2;
    }
    if (maxY - minY < MIN_FIT_SPAN) {
      minY = midY - MIN_FIT_SPAN / 2;
      maxY = midY + MIN_FIT_SPAN / 2;
    }

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const z0 = elevationAtWorld(data.elev, centerX, centerY);

    const corners = [
      [minX, minY],
      [maxX, minY],
      [maxX, maxY],
      [minX, maxY],
    ];
    let pMinX = Infinity;
    let pMaxX = -Infinity;
    let pMinY = Infinity;
    let pMaxY = -Infinity;
    for (const [x, y] of corners) {
      const z = elevationAtWorld(data.elev, x, y);
      const px = x - centerX;
      const py = -((y - centerY) * SIN_PITCH + (z - z0) * COS_PITCH);
      if (px < pMinX) pMinX = px;
      if (px > pMaxX) pMaxX = px;
      if (py < pMinY) pMinY = py;
      if (py > pMaxY) pMaxY = py;
    }

    const pad = paddingFor(view.width, view.height);
    const availW = Math.max(60, view.width - pad.left - pad.right);
    const availH = Math.max(60, view.height - pad.top - pad.bottom);
    const spanX = Math.max(1, pMaxX - pMinX);
    const spanY = Math.max(1, pMaxY - pMinY);
    const scale = clamp(
      Math.min(availW / spanX, availH / spanY) * 0.96,
      view.minScale,
      RESET_MAX_SCALE,
    );

    const projectedCenterX = (pMinX + pMaxX) / 2;
    const projectedCenterY = (pMinY + pMaxY) / 2;
    const targetX = pad.left + availW / 2;
    const targetY = pad.top + availH / 2;
    const shiftX = targetX - (view.width / 2 + projectedCenterX * scale);
    const shiftY = targetY - (view.height / 2 + projectedCenterY * scale);
    const uShift = shiftX / scale;
    const vShift = shiftY / (scale * SIN_PITCH);
    return animateTo(
      {
        scale,
        cx: centerX - uShift,
        cy: centerY + vShift,
        z0,
        yaw: 0,
      },
      options,
    );
  }

  function panBy(dx, dy, options) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;
    const animated = options?.animate === true;
    const base = animated ? cameraTarget() : cameraSnapshot();
    if (!base.scale) return false;
    const cosY = Math.cos(base.yaw);
    const sinY = Math.sin(base.yaw);
    const inv = 1 / base.scale;
    const side = dy / SIN_PITCH;
    return animateTo(
      {
        ...base,
        cx: base.cx + (-cosY * dx + sinY * side) * inv,
        cy: base.cy + (sinY * dx + cosY * side) * inv,
      },
      options,
    );
  }

  function zoomBy(factor, options) {
    if (!Number.isFinite(factor) || factor <= 0) return false;
    const animated = options?.animate === true;
    const base = animated ? cameraTarget() : cameraSnapshot();
    return animateTo(
      {
        ...base,
        scale: clamp(base.scale * factor, view.minScale, MAX_SCALE),
      },
      options,
    );
  }

  function rotateBy(degrees, options) {
    if (!Number.isFinite(degrees)) return false;
    const animated = options?.animate === true;
    const base = animated ? cameraTarget() : cameraSnapshot();
    return animateTo(
      { ...base, yaw: normalizeAngle(base.yaw - degrees * DEG) },
      options,
    );
  }

  function focusOn(coordinates, screenX, screenY, options) {
    const ll = readLatLng(coordinates);
    if (!ll || !Number.isFinite(screenX) || !Number.isFinite(screenY))
      return false;
    const animated = options?.animate === true;
    const base = animated ? cameraTarget() : cameraSnapshot();
    if (!base.scale) return false;
    const point = lonLatToWorld(ll[0], ll[1]);
    const z = sampleElevation(data.elev, ll[0], ll[1]);
    const u = (screenX - view.width / 2) / base.scale;
    const v =
      ((view.height / 2 - screenY) / base.scale -
        (z - base.z0) * COS_PITCH) /
      SIN_PITCH;
    const cosY = Math.cos(base.yaw);
    const sinY = Math.sin(base.yaw);
    return animateTo(
      {
        ...base,
        cx: point.x - (u * cosY + v * sinY),
        cy: point.y - (-u * sinY + v * cosY),
      },
      options,
    );
  }

  function drawTerrain() {
    const terrain = view.scale > 0.85 ? data.terrainNear : data.terrainFar;
    const { xs, ys, zs, rows, cols, buckets, baseColor } = terrain;
    const cosY = Math.cos(view.yaw);
    const sinY = Math.sin(view.yaw);
    const S = view.scale;
    const ox = view.width / 2;
    const oy = view.height / 2;
    const w = view.width;
    const h = view.height;
    const n = rows * cols;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - view.cx;
      const dy = ys[i] - view.cy;
      const u = dx * cosY - dy * sinY;
      const v = dx * sinY + dy * cosY;
      meshX[i] = ox + u * S;
      meshY[i] = oy - (v * SIN_PITCH + (zs[i] - view.z0) * COS_PITCH) * S;
    }

    const cellW = cols - 1;
    const margin = 8;
    for (const bucket of buckets) {
      ctx.beginPath();
      let any = false;
      for (const cell of bucket.cells) {
        const r = (cell / cellW) | 0;
        const c = cell - r * cellW;
        const i0 = r * cols + c;
        const i1 = i0 + 1;
        const i3 = i0 + cols;
        const i2 = i3 + 1;
        const x0 = meshX[i0];
        const y0 = meshY[i0];
        const x1 = meshX[i1];
        const y1 = meshY[i1];
        const x2 = meshX[i2];
        const y2 = meshY[i2];
        const x3 = meshX[i3];
        const y3 = meshY[i3];
        if (
          Math.max(x0, x1, x2, x3) < -margin ||
          Math.min(x0, x1, x2, x3) > w + margin ||
          Math.max(y0, y1, y2, y3) < -margin ||
          Math.min(y0, y1, y2, y3) > h + margin
        ) {
          continue;
        }
        const cx = (x0 + x1 + x2 + x3) / 4;
        const cy = (y0 + y1 + y2 + y3) / 4;
        const e = 1.014;
        ctx.moveTo(cx + (x0 - cx) * e, cy + (y0 - cy) * e);
        ctx.lineTo(cx + (x1 - cx) * e, cy + (y1 - cy) * e);
        ctx.lineTo(cx + (x2 - cx) * e, cy + (y2 - cy) * e);
        ctx.lineTo(cx + (x3 - cx) * e, cy + (y3 - cy) * e);
        ctx.closePath();
        any = true;
      }
      if (any) {
        ctx.fillStyle = bucket.color || baseColor;
        ctx.fill();
      }
    }
  }

  function traceArea(area) {
    const cosY = Math.cos(view.yaw);
    const sinY = Math.sin(view.yaw);
    const S = view.scale;
    const ox = view.width / 2;
    const oy = view.height / 2;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    ctx.beginPath();
    for (let i = 0; i < area.ring.length; i++) {
      const p = area.ring[i];
      const dx = p.x - view.cx;
      const dy = p.y - view.cy;
      const u = dx * cosY - dy * sinY;
      const v = dx * sinY + dy * cosY;
      const x = ox + u * S;
      const y = oy - (v * SIN_PITCH + (p.z - view.z0) * COS_PITCH) * S;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    ctx.closePath();
    return { minX, maxX, minY, maxY };
  }

  function drawAreas() {
    const w = view.width;
    const h = view.height;
    for (const area of data.areas) {
      const box = traceArea(area);
      if (box.maxX < -4 || box.minX > w + 4 || box.maxY < -4 || box.minY > h + 4) continue;
      ctx.fillStyle = area.fill;
      ctx.fill();
      if (area.stroke) {
        ctx.strokeStyle = area.stroke;
        ctx.lineWidth = area.width;
        if (area.dash) ctx.setLineDash(area.dash);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (
        area.kind === "pitch" &&
        view.scale > 0.55 &&
        box.maxX - box.minX > 40 &&
        box.maxY - box.minY > 34
      ) {
        ctx.save();
        traceArea(area);
        ctx.clip();
        const bw = box.maxX - box.minX;
        const bh = box.maxY - box.minY;
        const step = Math.max(9, Math.min(18, bw * 0.06));
        ctx.strokeStyle = "rgba(255,255,255,0.1)";
        ctx.lineWidth = Math.max(2, Math.min(7, bw * 0.03));
        for (let x = box.minX - bh; x < box.maxX + bh; x += step) {
          ctx.beginPath();
          ctx.moveTo(x, box.minY - 4);
          ctx.lineTo(x + bh, box.maxY + 4);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  function traceRoad(points, move) {
    const cosY = Math.cos(view.yaw);
    const sinY = Math.sin(view.yaw);
    const S = view.scale;
    const ox = view.width / 2;
    const oy = view.height / 2;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const dx = p.x - view.cx;
      const dy = p.y - view.cy;
      const u = dx * cosY - dy * sinY;
      const v = dx * sinY + dy * cosY;
      const x = ox + u * S;
      const y = oy - (v * SIN_PITCH + (p.z - view.z0) * COS_PITCH) * S;
      if (move && i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }

  function drawRoads() {
    const S = view.scale;
    for (const group of data.roads) {
      const width = roadScreenWidth(group.widthMeters, S);
      ctx.beginPath();
      for (const road of group.roads) traceRoad(road, true);
      ctx.lineWidth = width + 1.8;
      ctx.strokeStyle = group.casing;
      ctx.stroke();
    }
    for (const group of data.roads) {
      const width = roadScreenWidth(group.widthMeters, S);
      ctx.beginPath();
      for (const road of group.roads) traceRoad(road, true);
      ctx.lineWidth = width;
      ctx.strokeStyle = group.fill;
      if (group.subtype === "steps") ctx.setLineDash([2, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function ensureBuildingOrder() {
    if (orderYaw === view.yaw) return;
    const sinY = Math.sin(view.yaw);
    const cosY = Math.cos(view.yaw);
    for (const building of data.buildings) {
      building.depth = building.centroid.x * sinY + building.centroid.y * cosY;
    }
    buildingOrder.sort((a, b) => b.depth - a.depth);
    orderYaw = view.yaw;
  }

  function drawBuildings(footprintsOnly) {
    ensureBuildingOrder();
    const cosY = Math.cos(view.yaw);
    const sinY = Math.sin(view.yaw);
    const S = view.scale;
    const ox = view.width / 2;
    const oy = view.height / 2;
    const w = view.width;
    const h = view.height;
    const margin = 70;
    const drawWalls = !footprintsOnly && S >= 0.7;

    for (const building of buildingOrder) {
      const ring = building.ring;
      const n = ring.length;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      const roofY = oy - (building.roofZ - view.z0) * COS_PITCH * S;
      for (let i = 0; i < n; i++) {
        const p = ring[i];
        const dx = p.x - view.cx;
        const dy = p.y - view.cy;
        const u = dx * cosY - dy * sinY;
        const v = dx * sinY + dy * cosY;
        const x = ox + u * S;
        const groundZ = building.ground[i] - (footprintsOnly ? 0 : 0.55);
        const yb = oy - (v * SIN_PITCH + (groundZ - view.z0) * COS_PITCH) * S;
        const yr = footprintsOnly ? yb : roofY - v * SIN_PITCH * S;
        bx[i] = x;
        by[i] = yb;
        bz[i] = yr;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (yb < minY) minY = yb;
        if (yb > maxY) maxY = yb;
        if (yr < minY) minY = yr;
        if (yr > maxY) maxY = yr;
      }
      if (maxX < -margin || minX > w + margin || maxY < -margin || minY > h + margin) {
        continue;
      }

      if (!footprintsOnly && S >= 0.55 && building.height > 3) {
        const sx = Math.min(18, 7 * S);
        const sy = Math.min(12, 4.5 * S);
        ctx.beginPath();
        ctx.moveTo(bx[0] + sx, by[0] + sy);
        for (let i = 1; i < n; i++) ctx.lineTo(bx[i] + sx, by[i] + sy);
        ctx.closePath();
        ctx.fillStyle = "rgba(31, 52, 63, 0.14)";
        ctx.fill();
      }

      if (drawWalls) {
        for (let g = 0; g < 3; g++) {
          const pairs = building.groups[g];
          if (!pairs.length) continue;
          ctx.beginPath();
          for (let k = 0; k < pairs.length; k++) {
            const i = pairs[k][0];
            const j = pairs[k][1];
            ctx.moveTo(bx[i], by[i]);
            ctx.lineTo(bx[j], by[j]);
            ctx.lineTo(bx[j], bz[j]);
            ctx.lineTo(bx[i], bz[i]);
            ctx.closePath();
          }
          ctx.fillStyle = building.wallColors[g];
          ctx.fill();
        }
      }

      ctx.beginPath();
      ctx.moveTo(bx[0], bz[0]);
      for (let i = 1; i < n; i++) ctx.lineTo(bx[i], bz[i]);
      ctx.closePath();
      ctx.fillStyle = building.roofColor;
      ctx.fill();
      if (S > 0.65 && maxX - minX > 4 && maxY - minY > 4) {
        ctx.strokeStyle = building.roofEdge;
        ctx.lineWidth = 0.55;
        ctx.stroke();
      }
    }
  }

  function drawBackground() {
    const w = view.width;
    const h = view.height;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#eef4f8");
    sky.addColorStop(0.55, "#e7eff5");
    sky.addColorStop(1, "#dde8ef");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
  }

  function drawBackdrop() {
    const w = view.width;
    const h = view.height;
    const S = view.scale;
    const ox = w / 2;
    const oy = h / 2;
    const cosY = Math.cos(view.yaw);
    const sinY = Math.sin(view.yaw);
    const z = view.z0 - 3;
    const R = 12000;
    const corners = [
      [-R, -R],
      [R, -R],
      [R, R],
      [-R, R],
    ];
    const ground = ctx.createLinearGradient(0, 0, 0, h);
    ground.addColorStop(0, "#e3ecef");
    ground.addColorStop(0.4, "#d3e1da");
    ground.addColorStop(0.72, "#c4d7ce");
    ground.addColorStop(1, "#b3c9bf");
    ctx.beginPath();
    for (let i = 0; i < corners.length; i++) {
      const dx = corners[i][0];
      const dy = corners[i][1];
      const u = dx * cosY - dy * sinY;
      const v = dx * sinY + dy * cosY;
      const x = ox + u * S;
      const y = oy - (v * SIN_PITCH + (z - view.z0) * COS_PITCH) * S;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = ground;
    ctx.fill();
  }

  function drawHaze() {
    const h = view.height;
    const haze = ctx.createLinearGradient(0, 0, 0, Math.max(40, h * 0.42));
    haze.addColorStop(0, "rgba(232,241,246,0.32)");
    haze.addColorStop(0.55, "rgba(232,241,246,0.1)");
    haze.addColorStop(1, "rgba(232,241,246,0)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, view.width, Math.max(40, h * 0.42));
  }

  function boxFree(box, reserved, w, h) {
    if (box.x0 < 6 || box.y0 < 6 || box.x1 > w - 6 || box.y1 > h - 6) return false;
    for (const r of reserved) {
      if (!(box.x1 < r.x0 || box.x0 > r.x1 || box.y1 < r.y0 || box.y0 > r.y1)) {
        return false;
      }
    }
    return true;
  }

  function drawLabel(text, x, y, angle, font, color, reserved) {
    ctx.font = font;
    const width = ctx.measureText(text).width;
    const height = 13;
    const rad = angle * DEG;
    const hw =
      (Math.abs(Math.cos(rad)) * width + Math.abs(Math.sin(rad)) * height) / 2 + 4;
    const hh =
      (Math.abs(Math.sin(rad)) * width + Math.abs(Math.cos(rad)) * height) / 2 + 4;
    const box = { x0: x - hw, y0: y - hh, x1: x + hw, y1: y + hh };
    if (!boxFree(box, reserved, view.width, view.height)) return false;
    reserved.push(box);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rad);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = "rgba(255,255,255,0.94)";
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
    return true;
  }

  function drawLabels() {
    const w = view.width;
    const h = view.height;
    const reserved = [];
    for (const [lat, lng] of view.points) {
      const p = projectCoordinates([lat, lng]);
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      reserved.push({ x0: p.x - 48, y0: p.y - 52, x1: p.x + 48, y1: p.y + 20 });
    }
    reserved.push({ x0: 0, y0: 0, x1: w, y1: Math.min(58, h * 0.2) });
    reserved.push({ x0: w - 150, y0: h - 110, x1: w, y1: h });

    const campus = data.campusLabel;
    if (campus) {
      const p = projectWorld(campus.x, campus.y, campus.z);
      drawLabel(
        campus.text,
        p.x,
        p.y,
        0,
        '600 12.5px "Inter Variable", Inter, system-ui, sans-serif',
        "#245f43",
        reserved,
      );
    }

    let roads = 0;
    for (const candidate of data.roadLabels) {
      if (roads >= 6) break;
      const a = projectWorld(candidate.a.x, candidate.a.y, candidate.a.z);
      const b = projectWorld(candidate.b.x, candidate.b.y, candidate.b.z);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 42) continue;
      let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      const text = candidate.text;
      if (
        drawLabel(
          text,
          (a.x + b.x) / 2,
          (a.y + b.y) / 2,
          angle,
          '500 10.5px "Inter Variable", Inter, system-ui, sans-serif',
          "#536b78",
          reserved,
        )
      ) {
        roads++;
      }
    }

    if (view.scale > 1.7) {
      let buildings = 0;
      for (const candidate of data.buildingLabels) {
        if (buildings >= 2) break;
        if (candidate.area < 450) continue;
        const p = projectWorld(candidate.x, candidate.y, candidate.z);
        let text = candidate.text;
        if (text.length > 20) text = text.slice(0, 19).trimEnd() + "…";
        if (
          drawLabel(
            text,
            p.x,
            p.y,
            0,
            '500 10px "Inter Variable", Inter, system-ui, sans-serif',
            "#4b5f6c",
            reserved,
          )
        ) {
          buildings++;
        }
      }
    }
  }

  function drawWalkingRoute({ segments, directionOnly }) {
    function trace(parts) {
      ctx.beginPath();
      let previousEnd;
      for (const { from, to } of parts) {
        if (previousEnd !== from) {
          const start = projectCoordinates(from);
          ctx.moveTo(start.x, start.y);
        }
        const steps = Math.max(1, Math.ceil(Math.hypot(
          (to[0] - from[0]) * M_PER_LAT, (to[1] - from[1]) * M_PER_LNG,
        ) / 8));
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const point = projectCoordinates([lerp(from[0], to[0], t), lerp(from[1], to[1], t)]);
          ctx.lineTo(point.x, point.y);
        }
        previousEnd = to;
      }
    }

    ctx.save();
    trace(segments);
    if (directionOnly) {
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = "#784b2e";
      ctx.lineWidth = 3;
    } else {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = "#245c9e";
      ctx.lineWidth = 4;
    }
    ctx.stroke();
    ctx.restore();
  }

  const drawHeat = createMapHeat();

  function render(route, points) {
    if (!view.width || !view.height) return;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.imageSmoothingEnabled = true;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.setLineDash([]);
    drawBackground();
    drawBackdrop();
    drawTerrain();
    drawAreas();
    drawRoads();
    drawBuildings(Boolean(route?.segments.length && !route.directionOnly));
    drawHaze();
    const heat = drawHeat(ctx, points, projectCoordinates, view, nowMs(), reducedMotion);
    if (route) drawWalkingRoute(route);
    drawLabels();
    return heat;
  }

  const initialWidth = canvas.clientWidth || canvas.width || 800;
  const initialHeight = canvas.clientHeight || canvas.height || 600;
  resize(initialWidth, initialHeight);
  reset(Object.values(geography.points));

  function destroy() {
    animation = null;
    view.points = [];
  }

  return {
    resize,
    reset,
    panBy,
    zoomBy,
    rotateBy,
    focusOn,
    advance,
    cancelMotion,
    setReducedMotion,
    project: projectCoordinates,
    coordinatesAt,
    render,
    destroy,
  };
}
