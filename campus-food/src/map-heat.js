import { distanceTo } from "./routes.js";

const LOAD = { free: 0.4, moderate: 0.73, high: 1 };
const FADE_MS = 1050;
const EXPANSION_MS = 2800;
const NEIGHBOR_EXPANSION_MS = 2050;
const NEIGHBOR_LIMIT = 270;
const NEIGHBOR_FULL_STRENGTH = 80;
const MIN_CONNECTION_DISTANCE = 205;
const MAX_CONNECTION_DISTANCE = 350;
const SAMPLE_SIZE = 3;
const GROUND_ASPECT = 0.8;
const PALETTE_STEPS = 1023;
const COLORS = [
  [0, 87, 161, 113],
  [0.2, 54, 145, 88],
  [0.4, 7, 129, 61],
  [0.53, 147, 161, 67],
  [0.67, 220, 154, 34],
  [0.78, 221, 115, 49],
  [0.9, 215, 72, 49],
  [1, 210, 38, 50],
];

function colorAt(heat) {
  const end = COLORS.findIndex(([stop]) => heat <= stop && stop > 0);
  const [low, ...from] = COLORS[end - 1];
  const [high, ...to] = COLORS[end];
  const fraction = (heat - low) / (high - low);
  return from.map((value, channel) => value + (to[channel] - value) * fraction);
}

const palette = Array.from({ length: PALETTE_STEPS + 1 }, (_, index) => {
  const heat = index / PALETTE_STEPS;
  // Smooth the joins between palette stops while keeping the endpoint colors.
  const smoothing = Math.min(0.055, heat, 1 - heat);
  const low = colorAt(heat - smoothing);
  const high = colorAt(heat + smoothing);
  return colorAt(heat).map((value, channel) => (low[channel] + 2 * value + high[channel]) / 4);
});

function animatedValue(source, now) {
  if (now - source.since >= source.duration) return source.to;
  return source.from + (source.to - source.from) * smoothProgress((now - source.since) / source.duration);
}

function smoothProgress(progress) {
  const t = Math.max(0, Math.min(1, progress));
  return t * t * (3 - 2 * t);
}

function updateSource(sources, id, target, now, reducedMotion, duration) {
  let source = sources.get(id);
  if (!source || source.to !== target || (reducedMotion && source.from !== target)) {
    const from = reducedMotion ? target : source ? animatedValue(source, now) : 0;
    source = { from, to: target, since: now, duration };
    sources.set(id, source);
  }
  return animatedValue(source, now);
}

function nearbyVenue(venue, venues) {
  let weight = 0;
  let neighbor;
  for (const candidate of venues) {
    if (candidate.id === venue.id) continue;
    const distance = distanceTo(venue.coords, candidate.coords);
    const closeness = Math.max(0, Math.min(1, (NEIGHBOR_LIMIT - distance) / (NEIGHBOR_LIMIT - NEIGHBOR_FULL_STRENGTH)));
    const influence = (0.27 * candidate.expansion + 0.73 * candidate.peak) * closeness ** 2 * (3 - 2 * closeness);
    if (influence > weight) {
      weight = influence;
      neighbor = candidate;
    }
  }
  return { weight, neighbor };
}

function warmFraction(load) {
  return Math.max(0, Math.min(1, (load - LOAD.free) / (LOAD.moderate - LOAD.free)));
}

function orangeLevel(load) {
  return load <= LOAD.moderate ? warmFraction(load) : (LOAD.high - load) / (LOAD.high - LOAD.moderate);
}

function haloRadius(size, expansion) {
  const width = 1 + 0.23 * warmFraction(expansion) + 0.09 * orangeLevel(expansion);
  return size * Math.min(1, expansion / LOAD.free) * (0.82 + 0.34 * expansion) * width;
}

export function createMapHeat() {
  const surface = document.createElement("canvas");
  const layer = surface.getContext("2d");
  const sources = new Map();
  const expansions = new Map();
  const neighborExpansions = new Map();
  let strongest;
  let total;
  let opacity;
  let image;

  function addArea({ x, y, length, radius, angle, heat, fronts }) {
    const { width, height } = image;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const extentX = Math.hypot(length * cos, radius * sin);
    const extentY = Math.hypot(length * sin, radius * cos) * GROUND_ASPECT;
    const left = Math.max(0, Math.ceil(x - extentX));
    const right = Math.min(width - 1, Math.floor(x + extentX));
    const top = Math.max(0, Math.ceil(y - extentY));
    const bottom = Math.min(height - 1, Math.floor(y + extentY));
    const centerOpacity = 166 * heat ** 0.57;
    const feathering = 0.45 + 0.5 * heat;
    for (let row = top; row <= bottom; row++) {
      const dy = (row - y) / GROUND_ASPECT;
      for (let column = left; column <= right; column++) {
        const dx = column - x;
        const alongAxis = dx * cos + dy * sin;
        const along = alongAxis / length;
        const across = (dy * cos - dx * sin) / radius;
        const falloff = Math.max(0, 1 - along ** 2 - across ** 2);
        if (falloff === 0) continue;
        let frontCoverage = 1;
        if (fronts) {
          const position = 0.5 + alongAxis / fronts.span;
          const leftEdge = smoothProgress((fronts.left - position + 0.14) / 0.28);
          const rightEdge = smoothProgress((fronts.right - (1 - position) + 0.14) / 0.28);
          frontCoverage = leftEdge + (1 - leftEdge) * rightEdge;
        }
        const sample = heat * falloff * (0.82 + 0.18 * falloff) * frontCoverage;
        const index = row * width + column;
        total[index] += sample;
        if (sample > strongest[index]) strongest[index] = sample;
        // Fade the edge by distance from this source, regardless of its hue.
        const distance = 1 - falloff;
        const coverage = centerOpacity * falloff * (1 - feathering * distance) * (1 - 0.35 * heat * distance) * frontCoverage;
        if (coverage > opacity[index]) opacity[index] = coverage;
      }
    }
  }

  return function drawHeat(ctx, items, project, view, now, reducedMotion) {
    if (!layer) return false;
    const venues = [];
    let animating = false;
    for (const { point, coords, lagWarmth = 0 } of items) {
      if (!point) continue;
      const observed = LOAD[point.status] ?? 0;
      const target = observed ? Math.max(observed, LOAD.free + (LOAD.moderate - LOAD.free) * lagWarmth) : 0;
      const value = updateSource(sources, point.id, target, now, reducedMotion, FADE_MS);
      const expansion = updateSource(expansions, point.id, target, now, reducedMotion, EXPANSION_MS);
      const forwardExpansion = updateSource(neighborExpansions, point.id, target, now, reducedMotion, NEIGHBOR_EXPANSION_MS);
      if (value !== target || expansion !== target || forwardExpansion !== target) animating = true;
      if (value === 0 || expansion === 0) continue;
      const peak = Math.max(0, (expansion - LOAD.moderate) / (LOAD.high - LOAD.moderate));
      const { x, y } = project(coords);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        venues.push({ id: point.id, coords, x: x / SAMPLE_SIZE, y: y / SAMPLE_SIZE, value, expansion, forwardExpansion, peak });
      }
    }
    if (venues.length === 0) return animating;

    const width = Math.ceil(view.width / SAMPLE_SIZE);
    const height = Math.ceil(view.height / SAMPLE_SIZE);
    if (!image || width !== surface.width || height !== surface.height) {
      surface.width = width;
      surface.height = height;
      strongest = new Float32Array(width * height);
      total = new Float32Array(width * height);
      opacity = new Float32Array(width * height);
      image = layer.createImageData(width, height);
    }
    strongest.fill(0);
    total.fill(0);
    opacity.fill(0);
    const size = Math.max(49, Math.min(122, view.scale * 116)) / SAMPLE_SIZE;
    for (const venue of venues) {
      const { weight, neighbor } = nearbyVenue(venue, venues);
      const reach = weight * (1 - 0.60 * venue.peak);
      const offsetX = neighbor ? neighbor.x - venue.x : 0;
      const offsetY = neighbor ? (neighbor.y - venue.y) / GROUND_ASPECT : 0;
      const angle = Math.atan2(offsetY, offsetX);
      const warmth = warmFraction(venue.expansion);
      const neighborPeak = neighbor?.peak ?? 0;
      const towardPeak = weight * neighborPeak * orangeLevel(venue.expansion);
      const radius = haloRadius(size, venue.expansion);
      // Extend the front toward the neighbor while the opposite edge keeps its pace.
      const extra = Math.max(0, haloRadius(size, venue.forwardExpansion) - radius) * weight
        + radius * 0.45 * towardPeak;
      const shift = Math.min(size * 0.20, Math.hypot(offsetX, offsetY) * 0.15) * reach + extra / 2;
      const orangeBoost = Math.min(Math.max(0, 0.79 - venue.value), orangeLevel(venue.value) * (0.04 + 0.02 * neighborPeak));
      addArea({
        x: venue.x + Math.cos(angle) * shift,
        y: venue.y + Math.sin(angle) * shift * GROUND_ASPECT,
        length: radius * (1 + (0.48 + 0.10 * warmth) * reach) + extra / 2,
        radius,
        angle,
        heat: venue.value + orangeBoost,
      });
    }
    // Cooler areas can join locally, while peak areas reach farther across the map.
    for (let i = 0; i < venues.length; i++) {
      const a = venues[i];
      for (let j = i + 1; j < venues.length; j++) {
        const b = venues[j];
        const peak = Math.max(a.peak, b.peak);
        const warm = Math.max(a.expansion, b.expansion);
        const range = MIN_CONNECTION_DISTANCE + (MAX_CONNECTION_DISTANCE - MIN_CONNECTION_DISTANCE)
          * Math.max(peak, (warm - LOAD.free) * 0.75);
        const distance = distanceTo(a.coords, b.coords);
        if (distance >= range) continue;
        const proximity = Math.min(1, (range - distance) / 135);
        const activity = Math.max(peak, 0.7 * Math.sqrt(a.expansion * b.expansion));
        const strength = activity * proximity ** 2 * (3 - 2 * proximity);
        const orangeInPeak = peak * Math.max(orangeLevel(a.expansion), orangeLevel(b.expansion));
        const dx = b.x - a.x;
        const dy = (b.y - a.y) / GROUND_ASPECT;
        const span = Math.hypot(dx, dy);
        const left = 0.9 * a.forwardExpansion;
        const right = 0.9 * b.forwardExpansion;
        addArea({
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          length: span * 0.5 + size * (0.36 + 0.48 * strength),
          radius: size * (0.48 + (0.64 + 0.22 * orangeInPeak) * strength),
          angle: Math.atan2(dy, dx),
          heat: (0.45 + 0.24 * Math.min(a.value, b.value)) * strength,
          fronts: span > 0 && left + right < 1.28 ? { span, left, right } : undefined,
        });
      }
    }
    for (let i = 0; i < strongest.length; i++) {
      const local = strongest[i];
      // Partial blending joins overlapping spots without filling the whole area red.
      const value = local + (1 - local) * Math.min(0.65, (total[i] - local) * 0.5);
      const color = palette[Math.round(PALETTE_STEPS * value)];
      const offset = i * 4;
      image.data[offset] = color[0];
      image.data[offset + 1] = color[1];
      image.data[offset + 2] = color[2];
      image.data[offset + 3] = opacity[i];
    }
    layer.putImageData(image, 0, 0);
    ctx.drawImage(surface, 0, 0, width * SAMPLE_SIZE, height * SAMPLE_SIZE);
    return animating;
  };
}
