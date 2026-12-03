import { distanceTo, ROAD_TYPES } from "./routes.js";

const STEP = 4;
const TILE = 30;
const BUILDING_CLEARANCE = 0.8;
const LAT_METERS = 111133;
const RAD = Math.PI / 180;
const widthByType = {
  primary: 16, primary_link: 9, secondary: 12, secondary_link: 7,
  tertiary: 10, trunk: 18, motorway: 20, service: 5,
};
const offsets = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const length = ([x, y]) => Math.hypot(x, y);
const delta = (a, b) => [b[0] - a[0], b[1] - a[1]];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

function squaredDistanceToSegment(point, a, b) {
  const edge = delta(a, b), relative = delta(a, point);
  const squaredLength = dot(edge, edge);
  if (!squaredLength) return dot(relative, relative);
  const fraction = Math.max(0, Math.min(1, dot(relative, edge) / squaredLength));
  const x = relative[0] - edge[0] * fraction, y = relative[1] - edge[1] * fraction;
  return x * x + y * y;
}

function intersectionFraction(a, b, c, d) {
  const ab = delta(a, b), cd = delta(c, d), ac = delta(a, c);
  const determinant = cross(ab, cd);
  if (Math.abs(determinant) < 1e-8) return null;
  const t = cross(ac, cd) / determinant, u = cross(ac, ab) / determinant;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

function intersects(a, b, c, d) {
  return intersectionFraction(a, b, c, d) !== null;
}

function touchesBuilding(a, b, ring) {
  const clearanceSquared = BUILDING_CLEARANCE ** 2;
  return inside(a, ring) || inside(b, ring) || ring.some((c, i) => {
    const d = ring[(i + 1) % ring.length];
    return intersects(a, b, c, d) ||
      squaredDistanceToSegment(c, a, b) < clearanceSquared ||
      squaredDistanceToSegment(a, c, d) < clearanceSquared ||
      squaredDistanceToSegment(b, c, d) < clearanceSquared;
  });
}

function inside(point, polygon) {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [x, y] = polygon[i], [previousX, previousY] = polygon[j];
    if ((y > point[1]) !== (previousY > point[1]) &&
        point[0] < (previousX - x) * (point[1] - y) / (previousY - y) + x) result = !result;
  }
  return result;
}

function makeIndex() {
  const tiles = new Map();
  function eachTile(a, b, padding, visit) {
    for (let y = Math.floor((Math.min(a[1], b[1]) - padding) / TILE);
      y <= Math.floor((Math.max(a[1], b[1]) + padding) / TILE); y++) {
      for (let x = Math.floor((Math.min(a[0], b[0]) - padding) / TILE);
        x <= Math.floor((Math.max(a[0], b[0]) + padding) / TILE); x++) visit(`${x},${y}`);
    }
  }
  return {
    add(a, b, padding, value) {
      eachTile(a, b, padding, (key) => {
        if (!tiles.has(key)) tiles.set(key, []);
        tiles.get(key).push(value);
      });
    },
    near(a, b) {
      const result = new Set();
      eachTile(a, b, 0, (key) => {
        for (const value of tiles.get(key) ?? []) result.add(value);
      });
      return result;
    },
  };
}

export function buildApproximateWalkingMap(features, center) {
  const metersPerLongitude = LAT_METERS * Math.cos(center[0] * RAD);
  const toXY = ([lat, lng]) => [(lng - center[1]) * metersPerLongitude, (lat - center[0]) * LAT_METERS];
  const toLatLng = ([x, y]) => [center[0] + y / LAT_METERS, center[1] + x / metersPerLongitude];
  const roadIndex = makeIndex(), buildingIndex = makeIndex(), roads = [];
  for (const { properties, geometry } of features) {
    const toMeters = ([lng, lat]) => toXY([lat, lng]);
    if (properties.kind === "building" && geometry.type === "Polygon") {
      const ring = geometry.coordinates[0].map(toMeters);
      const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
      buildingIndex.add([Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)], BUILDING_CLEARANCE, ring);
    }
    if (properties.kind !== "road" || !ROAD_TYPES.has(properties.subtype) || geometry.type !== "LineString") continue;
    const points = geometry.coordinates.map(toMeters);
    const radius = (widthByType[properties.subtype] ?? 8) / 2 + 0.6;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (length(delta(a, b)) < 0.1) continue;
      const road = { a, b, radius, canCross: !/^(motorway|trunk)/.test(properties.subtype) };
      roads.push(road);
      roadIndex.add(a, b, radius, road);
    }
  }

  const cells = new Map();
  function cell(x, y) {
    const key = `${x},${y}`;
    if (!cells.has(key)) {
      const point = [x * STEP, y * STEP];
      const blocked = [...roadIndex.near(point, point)].some(({ a, b, radius }) =>
        squaredDistanceToSegment(point, a, b) < radius ** 2) ||
        [...buildingIndex.near(point, point)].some((ring) => touchesBuilding(point, point, ring));
      cells.set(key, blocked ? null : { point, x, y, crossings: [] });
    }
    return cells.get(key);
  }

  function clear(a, b, crossedRoad) {
    for (const road of roadIndex.near(a, b)) {
      if (road === crossedRoad) continue;
      const r2 = road.radius ** 2;
      if (intersects(a, b, road.a, road.b) ||
          [a, b].some((point) => squaredDistanceToSegment(point, road.a, road.b) < r2) ||
          [road.a, road.b].some((point) => squaredDistanceToSegment(point, a, b) < r2)) return false;
    }
    return clearBuildings(a, b);
  }

  function clearBuildings(a, b) {
    return ![...buildingIndex.near(a, b)].some((ring) => touchesBuilding(a, b, ring));
  }

  // A marker can represent a place inside a building; start the walking
  // segment just outside its own walls, checking all other footprints.
  function outsideEndpoint(point, target) {
    const direction = delta(point, target);
    const span = length(direction);
    const occupants = [...buildingIndex.near(point, point)].filter((ring) =>
      touchesBuilding(point, point, ring));
    if (!occupants.length) return point;
    if (!span) return null;
    let exit = 0;
    for (const ring of occupants) {
      if (inside(target, ring)) return null;
      const crossings = ring.map((vertex, i) =>
        intersectionFraction(point, target, vertex, ring[(i + 1) % ring.length]))
        .filter((fraction) => fraction !== null);
      const uniqueCrossings = new Set(crossings.map((fraction) => Math.round(fraction * 1e8)));
      if (uniqueCrossings.size > 1 && inside(point, ring)) return null;
      exit = Math.max(exit, ...crossings);
    }
    for (let offset = BUILDING_CLEARANCE + 0.1; exit * span + offset <= span && offset <= 5; offset += 0.5) {
      const fraction = exit + offset / span;
      const outside = point.map((value, i) => value + direction[i] * fraction);
      if (clearBuildings(outside, target)) return outside;
    }
    return null;
  }

  function nearest(point, limit, trim = false) {
    const [gx, gy] = point.map((n) => Math.round(n / STEP));
    const radius = Math.ceil(limit / STEP);
    let best = null, shortest = limit;
    for (let y = gy - radius; y <= gy + radius; y++) {
      for (let x = gx - radius; x <= gx + radius; x++) {
        const node = cell(x, y);
        if (!node) continue;
        const distance = length(delta(point, node.point));
        if (distance >= shortest) continue;
        const outside = trim ? outsideEndpoint(point, node.point) : point;
        if (outside && clear(outside, node.point)) {
          best = { node, outside };
          shortest = distance;
        }
      }
    }
    return best;
  }

  for (const road of roads) {
    if (!road.canCross) continue;
    const [dx, dy] = delta(road.a, road.b), span = Math.hypot(dx, dy);
    const count = Math.max(1, Math.floor(span / 5));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const center = [road.a[0] + t * dx, road.a[1] + t * dy];
      const normal = [-dy / span, dx / span];
      const sides = [-1, 1].map((side) =>
        center.map((value, axis) => value + side * normal[axis] * (road.radius + 1.5)));
      if (!clear(...sides, road)) continue;
      const a = nearest(sides[0], 10)?.node, b = nearest(sides[1], 10)?.node;
      if (!a || !b || a === b) continue;
      a.crossings.push({ node: b, via: sides });
      b.crossings.push({ node: a, via: [...sides].reverse() });
    }
  }

  function smooth(points, anchors) {
    const costs = new Float64Array(points.length).fill(Infinity);
    const previous = new Int32Array(points.length);
    costs[0] = 0;
    for (let i = 0; i < points.length - 1; i++) {
      for (let j = i + 1; j < points.length && j <= i + 24; j++) {
        const distance = length(delta(points[i], points[j]));
        const cost = costs[i] + distance + 2.5;
        if (cost < costs[j] && (j === i + 1 || clear(points[i], points[j]))) {
          costs[j] = cost;
          previous[j] = i;
        }
        // Keep both ends of each perpendicular crossing and the building approaches.
        if (anchors.has(points[j])) break;
      }
    }
    const result = [];
    for (let i = points.length - 1; ; i = previous[i]) {
      result.push(points[i]);
      if (i === 0) break;
    }
    return result.reverse();
  }

  function buildRoute(points) {
    const segments = points.slice(1).map((to, i) => ({
      from: points[i], to, length: distanceTo(points[i], to),
    })).filter(({ length }) => length > 0.001);
    return { approximate: true, segments, distance: segments.reduce((sum, part) => sum + part.length, 0) };
  }

  function joinMappedRoute(route, origin, destination) {
    const first = route.segments[0]?.from;
    const last = route.segments.at(-1)?.to;
    if (!first || !last) return null;
    if (route.segments.some(({ from, to }) => !clearBuildings(toXY(from), toXY(to)))) return null;
    const approaches = [[origin, first], [destination, last]];
    const ends = [];
    for (const [from, to] of approaches) {
      const a = toXY(from), b = toXY(to);
      const outside = outsideEndpoint(a, b);
      if (!outside || distanceTo(from, to) > 30 || !clear(outside, b)) return null;
      ends.push(toLatLng(outside));
    }
    const joined = buildRoute([ends[0], first, ...route.segments.map(({ to }) => to), ends[1]]);
    joined.approximate = approaches.some(([from, to]) => distanceTo(from, to) > 2);
    joined.stopsAtBuilding = distanceTo(ends[1], destination) > 0.1;
    return joined;
  }

  function approximateRoute(origin, destination) {
    const from = toXY(origin), to = toXY(destination);
    function snap(point) {
      const direct = nearest(point, 35, true);
      if (direct) return { ...direct, via: [] };

      let best = null, bestDistance = Infinity;
      for (const road of roadIndex.near(point, point)) {
        if (!road.canCross || squaredDistanceToSegment(point, road.a, road.b) >= road.radius ** 2) continue;
        const axis = delta(road.a, road.b);
        const span = length(axis);
        const fraction = dot(delta(road.a, point), axis) / (span * span);
        if (fraction < 0 || fraction > 1) continue;
        const center = road.a.map((value, i) => value + fraction * axis[i]);
        const normal = [-axis[1] / span, axis[0] / span];
        for (const side of [-1, 1]) {
          const exit = center.map((value, i) => value + side * normal[i] * (road.radius + 1.5));
          const outside = outsideEndpoint(point, exit);
          if (!outside || !clear(outside, exit, road)) continue;
          const node = nearest(exit, 12)?.node;
          if (!node) continue;
          const distance = length(delta(point, exit)) + length(delta(exit, node.point));
          if (distance < bestDistance) {
            best = { node, outside, via: [exit] };
            bestDistance = distance;
          }
        }
      }
      return best;
    }

    const startSnap = snap(from), finishSnap = snap(to);
    if (!startSnap || !finishSnap) return null;
    const start = startSnap.node, finish = finishSnap.node;
    const margin = 220;
    const estimate = (node) => length(delta(node.point, finish.point));
    const costs = new Map([[start, 0]]), previous = new Map();
    const queue = [];
    let next = Math.floor(estimate(start));
    function enqueue(node, cost) {
      const bucket = Math.max(next, Math.floor(cost + estimate(node)));
      (queue[bucket] ??= []).push({ node, cost });
    }
    enqueue(start, 0);
    while (next < queue.length) {
      if (!queue[next]?.length) { next++; continue; }
      const { node, cost } = queue[next].pop();
      if (cost !== costs.get(node)) continue;
      if (node === finish) {
        const route = [finishSnap.outside, ...finishSnap.via, finish.point];
        const anchors = new Set([finish.point, start.point, ...finishSnap.via, ...startSnap.via]);
        for (let current = finish; current !== start;) {
          const { parent, via } = previous.get(current);
          for (const point of via) anchors.add(point);
          route.push(...[...via].reverse(), parent.point);
          current = parent;
        }
        route.push(...[...startSnap.via].reverse(), startSnap.outside);
        const result = buildRoute(smooth(route.reverse(), anchors).map(toLatLng));
        result.stopsAtBuilding = length(delta(finishSnap.outside, to)) > 0.1;
        return result;
      }
      const neighbors = [...node.crossings];
      for (const [dx, dy] of offsets) {
        const x = node.x + dx, y = node.y + dy;
        if ([x * STEP, y * STEP].some((value, axis) =>
          value < Math.min(from[axis], to[axis]) - margin ||
          value > Math.max(from[axis], to[axis]) + margin)) continue;
        const neighbor = cell(x, y);
        if (neighbor && clear(node.point, neighbor.point)) neighbors.push({ node: neighbor, via: [] });
      }
      for (const { node: neighbor, via } of neighbors) {
        const points = [node.point, ...via, neighbor.point];
        const distance = points.slice(1).reduce((sum, point, i) => sum + length(delta(points[i], point)), 0);
        const newCost = cost + distance;
        if (newCost >= (costs.get(neighbor) ?? Infinity)) continue;
        costs.set(neighbor, newCost);
        previous.set(neighbor, { parent: node, via });
        enqueue(neighbor, newCost);
      }
    }
    return null;
  }

  function shortest(origin, destination, mapped, measure = (route) => route) {
    const joined = mapped && joinMappedRoute(mapped, origin, destination);
    const modeled = approximateRoute(origin, destination);
    const candidates = [joined, modeled].filter(Boolean).map(measure);
    return candidates.reduce((shortest, route) =>
      !shortest || route.distance < shortest.distance ? route : shortest, null);
  }

  return Object.assign(approximateRoute, { joinMappedRoute, shortest });
}
