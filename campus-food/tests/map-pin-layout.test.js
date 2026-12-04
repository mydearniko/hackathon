import test from "node:test";
import assert from "node:assert/strict";
import { layoutMapPins } from "../src/map-pin-layout.js";

const pin = (x, y) => ({
  x, y, width: 34, height: 40, labelWidth: 140, labelHeight: 22,
});

function intersects(a, b) {
  return (
    a.left < b.left + b.width && a.left + a.width > b.left &&
    a.top < b.top + b.height && a.top + a.height > b.top
  );
}

function assertClearLayout(markers) {
  for (const { symbol, label } of markers) {
    assert.equal(label.left + label.width / 2, symbol.left + symbol.width / 2);
    assert.ok(label.top > symbol.top + symbol.height);
  }
  const boxes = markers.flatMap(({ symbol, label }) => [symbol, label]);
  for (const [index, box] of boxes.entries()) {
    assert.ok(boxes.slice(index + 1).every((other) => !intersects(box, other)));
  }
}

test("a caption stays below its marker when another marker is nearby", () => {
  const markers = layoutMapPins([pin(180, 130), pin(188, 175)]);
  assert.equal(markers[0].y, 130);
  assertClearLayout(markers);
});

test("coincident markers and their centered captions stay separated", () => {
  const markers = layoutMapPins([pin(12, 38), pin(12, 38), pin(12, 38)]);
  assertClearLayout(markers);
});

test("panning past the viewport edge shifts each marker by the same amount", () => {
  const pins = [pin(60, 65), pin(76, 80), pin(108, 88)];
  const before = layoutMapPins(pins);
  const after = layoutMapPins(pins.map((point) => ({
    ...point, x: point.x - 100.25, y: point.y - 90.75,
  })));
  assertClearLayout(after);
  for (const [index, marker] of after.entries()) {
    assert.equal(marker.x, before[index].x - 100.25);
    assert.equal(marker.y, before[index].y - 90.75);
  }
});
