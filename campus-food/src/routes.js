const EARTH_RADIUS = 6371000;
const RAD = Math.PI / 180;
const MAX_SNAP_DISTANCE = 60;
const MAX_CROSSING_COSINE = Math.sin(15 * RAD);
export const ROAD_TYPES = new Set([
  "living_street", "service", "residential", "unclassified", "tertiary",
  "tertiary_link", "secondary", "secondary_link", "primary", "primary_link",
  "trunk", "trunk_link", "motorway", "motorway_link",
]);
const WALKABLE = new Set(["footway", "sidewalk", "pedestrian", "path", "steps", "crossing"]);

export function distanceTo(a, b) {
  const dLat = (b[0] - a[0]) * RAD;
  const dLng = (b[1] - a[1]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function measureWalkingRoute(route, heightAt) {
  const segments = route.segments.map(({ from, to }) => {
    const horizontal = distanceTo(from, to);
    const steps = Math.max(1, Math.ceil(horizontal / 8));
    let length = 0;
    let previous = from;
    let previousHeight = heightAt(from);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const coords = from.map((value, axis) => value + t * (to[axis] - value));
      const height = heightAt(coords);
      length += Math.hypot(distanceTo(previous, coords), height - previousHeight);
      previous = coords;
      previousHeight = height;
    }
    return { from, to, length };
  });
  return { ...route, segments, distance: segments.reduce((sum, segment) => sum + segment.length, 0) };
}

const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

function crossesAtBadAngle(a, b, [c, d]) {
  const scale = Math.cos(a[1] * RAD);
  const vector = (from, to) => [(to[0] - from[0]) * scale, to[1] - from[1]];
  const pedestrian = vector(a, b);
  const road = vector(c, d);
  const offset = vector(a, c);
  const determinant = cross(pedestrian, road);
  const magnitude = Math.hypot(...pedestrian) * Math.hypot(...road);
  if (!magnitude) return false;

  if (Math.abs(determinant) < magnitude * 1e-8) {
    // Collinear overlap follows the road instead of crossing it.
    if (Math.abs(cross(offset, pedestrian)) > 1e-14) return false;
    const axis = Math.abs(pedestrian[0]) >= Math.abs(pedestrian[1]) ? 0 : 1;
    return Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis])) <
      Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis]));
  }
  const alongPath = cross(offset, road) / determinant;
  const alongRoad = cross(offset, pedestrian) / determinant;
  if (alongPath < -1e-8 || alongPath > 1 + 1e-8 ||
      alongRoad < -1e-8 || alongRoad > 1 + 1e-8) return false;
  const dot = pedestrian[0] * road[0] + pedestrian[1] * road[1];
  return Math.abs(dot) / magnitude > MAX_CROSSING_COSINE;
}

export function buildWalkingNetwork(features) {
  const nodes = [];
  const edges = [];
  const byCoordinate = new Map();
  function nodeAt([lng, lat]) {
    const key = `${lat},${lng}`;
    if (!byCoordinate.has(key)) {
      const node = { index: nodes.length, coords: [lat, lng], neighbors: [] };
      byCoordinate.set(key, node);
      nodes.push(node);
    }
    return byCoordinate.get(key);
  }
  const lines = features.filter(({ properties, geometry }) =>
    properties.kind === "road" && geometry.type === "LineString");
  const roads = lines
    .filter(({ properties }) => ROAD_TYPES.has(properties.subtype))
    .flatMap(({ geometry: { coordinates } }) =>
      coordinates.slice(1).map((end, index) => [coordinates[index], end]));

  for (const { properties, geometry: { coordinates } } of lines) {
    if (!WALKABLE.has(properties.subtype)) continue;
    for (let i = 1; i < coordinates.length; i++) {
      const start = coordinates[i - 1], end = coordinates[i];
      if (roads.some((road) => crossesAtBadAngle(start, end, road))) continue;
      const a = nodeAt(start), b = nodeAt(end);
      if (a === b) continue;
      const length = distanceTo(a.coords, b.coords);
      const edge = { a, b, length };
      edges.push(edge);
      a.neighbors.push({ node: b, edge });
      b.neighbors.push({ node: a, edge });
    }
  }
  return { nodes, edges };
}

function snap(network, point) {
  let nearest = null;
  const longitudeScale = Math.cos(point[0] * RAD);
  for (const edge of network.edges) {
    const { a, b } = edge;
    const dy = b.coords[0] - a.coords[0];
    const dx = (b.coords[1] - a.coords[1]) * longitudeScale;
    const fraction = Math.max(0, Math.min(1, (
      (point[0] - a.coords[0]) * dy + (point[1] - a.coords[1]) * longitudeScale * dx
    ) / (dx * dx + dy * dy)));
    const coords = [
      a.coords[0] + fraction * dy,
      a.coords[1] + fraction * (b.coords[1] - a.coords[1]),
    ];
    const approach = distanceTo(point, coords);
    if (!nearest || approach < nearest.approach) nearest = { edge, fraction, coords, approach };
  }
  return nearest?.approach <= MAX_SNAP_DISTANCE ? nearest : null;
}

function endpoints({ edge, fraction }) {
  return [
    { node: edge.a, length: edge.length * fraction },
    { node: edge.b, length: edge.length * (1 - fraction) },
  ];
}

function search(network, start) {
  const distances = new Float64Array(network.nodes.length).fill(Infinity);
  const previous = new Map();
  const frontier = new Set();

  function relax(node, cost, parent) {
    if (cost >= distances[node.index]) return;
    distances[node.index] = cost;
    previous.set(node, parent);
    frontier.add(node);
  }

  for (const { node, length } of endpoints(start)) relax(node, length, null);
  while (frontier.size) {
    let next;
    for (const candidate of frontier) {
      if (!next || distances[candidate.index] < distances[next.index]) next = candidate;
    }
    frontier.delete(next);
    for (const { node, edge } of next.neighbors) {
      relax(node, distances[next.index] + edge.length, { node: next, edge });
    }
  }

  return function routeTo(end) {
    const [a, b] = endpoints(end);
    const cost = ({ node, length }) => distances[node.index] + length;
    const finish = cost(a) <= cost(b) ? a : b;
    const direct = start.edge === end.edge
      ? Math.abs(start.fraction - end.fraction) * end.edge.length : Infinity;
    if (!Number.isFinite(Math.min(direct, cost(finish)))) return null;

    const segments = [];
    function addSegment(from, to, length) {
      if (length > 0) segments.push({ from, to, length });
    }
    if (direct <= cost(finish)) {
      addSegment(start.coords, end.coords, direct);
    } else {
      let node = finish.node;
      addSegment(node.coords, end.coords, finish.length);
      for (let parent = previous.get(node); parent; parent = previous.get(node)) {
        addSegment(parent.node.coords, node.coords, parent.edge.length);
        node = parent.node;
      }
      const startLength = node === start.edge.a ? start.fraction : 1 - start.fraction;
      addSegment(start.coords, node.coords, startLength * start.edge.length);
      segments.reverse();
    }
    return {
      distance: segments.reduce((sum, segment) => sum + segment.length, 0),
      segments,
    };
  };
}

export function routesFrom(network, origin, destinations) {
  if (!origin) return {};
  const start = snap(network, origin);
  if (!start) return {};
  const routeTo = search(network, start);
  const routes = {};
  for (const [id, destination] of Object.entries(destinations)) {
    const end = snap(network, destination);
    const route = end && routeTo(end);
    if (route) routes[id] = route;
  }
  return routes;
}
