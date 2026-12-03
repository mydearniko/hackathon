import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildWalkingNetwork, distanceTo, measureWalkingRoute, routesFrom } from "../src/routes.js";

const road = (points, subtype = "footway") => ({
  properties: { kind: "road", subtype },
  geometry: { type: "LineString", coordinates: points.map(([lat, lng]) => [lng, lat]) },
});

test("roads can be crossed perpendicularly via a mapped path, but not diagonally or along the road", () => {
  const network = buildWalkingNetwork([
    road([[51, 45], [51, 45.01]], "residential"),
    road([[50.999, 45.002], [51.001, 45.002]], "crossing"),
    road([[50.999, 45.003], [51.001, 45.006]], "crossing"),
    road([[51, 45.007], [51, 45.008]]),
  ]);
  assert.equal(network.edges.length, 1);
  const start = [50.9998, 45.002], end = [51.0002, 45.002];
  assert.deepEqual(routesFrom(network, null, { end }), {});
  const { end: route } = routesFrom(network, start, { end });
  assert.equal(route.segments.length, 1);
  assert.ok(Math.abs(route.distance - distanceTo(start, end)) < 0.01);
});

test("a mapped sidewalk parallel to a nearby road remains usable", () => {
  const start = [51.0001, 45.002], end = [51.0001, 45.004];
  const network = buildWalkingNetwork([
    road([[51, 45], [51, 45.01]], "primary"),
    road([start, end], "sidewalk"),
  ]);
  assert.equal(network.edges.length, 1);
  assert.ok(routesFrom(network, start, { end }).end);
});

test("the campus dataset supports a route to Khlebnitsa from the east-side paths", () => {
  const data = (file) => JSON.parse(readFileSync(new URL("../src/data/" + file, import.meta.url), "utf8"));
  const geo = data("geography.json");
  const network = buildWalkingNetwork(data("campus-map.json").features);
  const routes = routesFrom(network, [51.5305, 45.9805], {
    bakery: geo.nearby.find(({ name }) => name === "Хлебница").coordinates,
  });
  assert.ok(routes.bakery?.segments.length > 1);
});

test("fallback reaches the canteen in building 25 from across Polytechnic Street", async () => {
  const { buildApproximateWalkingMap } = await import("../src/walking-fallback.js");
  const data = (file) => JSON.parse(readFileSync(new URL("../src/data/" + file, import.meta.url), "utf8"));
  const geo = data("geography.json");
  const features = data("campus-map.json").features;
  const origin = [51.5299, 45.9799];
  const destination = geo.points.coffee;
  assert.equal(routesFrom(buildWalkingNetwork(features), origin, { destination }).destination, undefined);
  const route = buildApproximateWalkingMap(features, geo.center)(origin, destination);
  assert.ok(route?.approximate);
  assert.ok(distanceTo(route.segments[0].from, origin) < 0.01);
  assert.ok(route.stopsAtBuilding);
  assert.ok(distanceTo(route.segments.at(-1).to, destination) < 35);
  assert.ok(route.distance < 350);
});

test("fallback crosses a modeled road at a right angle", async () => {
  const { buildApproximateWalkingMap } = await import("../src/walking-fallback.js");
  const center = [51, 45];
  const route = buildApproximateWalkingMap([road([[50.995, 45], [51.005, 45]], "primary")], center)(
    [51.00011, 44.9996], [51.00021, 45.0004],
  );
  const crossing = route?.segments.find(({ from, to }) => (from[1] - 45) * (to[1] - 45) < 0);
  assert.ok(crossing);
  assert.ok(Math.abs(crossing.from[0] - crossing.to[0]) < 1e-8);
});

test("fallback leaves a starting point inside the road perpendicularly", async () => {
  const { buildApproximateWalkingMap } = await import("../src/walking-fallback.js");
  const center = [51, 45];
  const route = buildApproximateWalkingMap([road([[50.995, 45], [51.005, 45]], "primary")], center)(
    center, [51.0002, 45.0004],
  );
  assert.ok(route);
  const exit = route.segments[0];
  assert.ok(Math.abs(exit.from[0] - exit.to[0]) < 1e-8);
  assert.ok(Math.abs(exit.to[1] - exit.from[1]) > 0.0001);
});

test("the approximate network connects every displayed venue from the campus map area", async () => {
  const { buildApproximateWalkingMap } = await import("../src/walking-fallback.js");
  const data = (file) => JSON.parse(readFileSync(new URL("../src/data/" + file, import.meta.url), "utf8"));
  const geo = data("geography.json");
  const routeBetween = buildApproximateWalkingMap(data("campus-map.json").features, geo.center);
  const venues = [...Object.values(geo.points), ...geo.nearby
    .filter(({ pointId }) => !pointId)
    .map(({ coordinates }) => coordinates)
    .sort((a, b) => distanceTo(geo.center, a) - distanceTo(geo.center, b))
    .slice(0, 2)];
  for (const origin of [[51.5299, 45.9799], [51.5288, 45.9812]]) {
    for (const venue of venues) {
      const route = routeBetween(origin, venue);
      assert.ok(route?.segments.length, venue.join(", "));
      assert.ok(distanceTo(route.segments[0].from, origin) < 0.01);
      assert.ok(distanceTo(route.segments.at(-1).to, venue) < (route.stopsAtBuilding ? 35 : 0.01));
    }
  }
});

test("routes detour around buildings and stop outside a destination footprint", async () => {
  const { buildApproximateWalkingMap } = await import("../src/walking-fallback.js");
  const building = (west, east) => ({
    properties: { kind: "building" },
    geometry: { type: "Polygon", coordinates: [[
      [west, 50.9998], [east, 50.9998], [east, 51.0002],
      [west, 51.0002], [west, 50.9998],
    ]] },
  });
  const start = [51, 45], end = [51, 45.00105];
  const routeBetween = buildApproximateWalkingMap([building(45.0002, 45.0005), building(45.0009, 45.0012)], start);
  const route = routeBetween(start, end);
  assert.ok(route?.stopsAtBuilding);
  assert.ok(route.distance > distanceTo(start, end) - 15);
  for (const { from, to } of route.segments) {
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const lat = from[0] + (to[0] - from[0]) * t;
      const lng = from[1] + (to[1] - from[1]) * t;
      assert.ok(!(lat > 50.9998 && lat < 51.0002 &&
        ((lng > 45.0002 && lng < 45.0005) || (lng > 45.0009 && lng < 45.0012))));
    }
  }
  const badSegment = { segments: [{ from: start, to: [51, 45.0007] }] };
  assert.equal(routeBetween.joinMappedRoute(badSegment, start, [51, 45.0007]), null);
});

test("the route selector does not prefer the long mapped detour to Khlebnitsa", async () => {
  const { buildApproximateWalkingMap } = await import("../src/walking-fallback.js");
  const read = (file) => JSON.parse(readFileSync(new URL("../src/data/" + file, import.meta.url), "utf8"));
  const geo = read("geography.json");
  const features = read("campus-map.json").features;
  const origin = [51.5282, 45.9816];
  const destination = geo.nearby.find(({ name }) => name === "Хлебница").coordinates;
  const walkingMap = buildApproximateWalkingMap(features, geo.center);
  const mapped = routesFrom(buildWalkingNetwork(features), origin, { destination }).destination;
  const longRoute = walkingMap.joinMappedRoute(mapped, origin, destination);
  const chosen = walkingMap.shortest(origin, destination, mapped);
  assert.ok(longRoute.distance > 700);
  assert.ok(chosen.distance < 450);
});

test("walking distance sums the displayed route with its elevation changes", () => {
  const start = [51, 45], middle = [51.0005, 45], end = [51.001, 45];
  const route = { segments: [{ from: start, to: middle }, { from: middle, to: end }] };
  const climb = ([lat]) => lat <= 51.0005 ? (lat - 51) * 40000 : (51.001 - lat) * 40000;
  const measured = measureWalkingRoute(route, climb);
  const expected = Math.hypot(distanceTo(start, middle), 20) + Math.hypot(distanceTo(middle, end), 20);
  assert.ok(Math.abs(measured.distance - expected) < 0.001);
  assert.ok(measured.distance > distanceTo(start, end));
});
