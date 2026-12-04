const GAP = 4;
const EPSILON = 1e-6;

function overlaps(a, b) {
  return (
    a.left < b.left + b.width + GAP - EPSILON &&
    a.left + a.width + GAP - EPSILON > b.left &&
    a.top < b.top + b.height + GAP - EPSILON &&
    a.top + a.height + GAP - EPSILON > b.top
  );
}

export function layoutMapPins(pins) {
  const occupied = [];
  return pins.map((pin) => {
    // Both rectangles move together around the center of the pin.
    const parts = [
      { left: -pin.width / 2, top: -pin.height, width: pin.width, height: pin.height },
      { left: -pin.labelWidth / 2, top: GAP, width: pin.labelWidth, height: pin.labelHeight },
    ];
    const boxesAt = (x, y) => parts.map((part) => ({
      ...part, left: part.left + x, top: part.top + y,
    }));
    let x = pin.x;
    let y = pin.y;
    let boxes = boxesAt(x, y);
    const fits = (candidate) =>
      candidate.every((box) => occupied.every((other) => !overlaps(box, other)));

    if (!fits(boxes)) {
      const xs = new Set([x]);
      const ys = new Set([y]);
      // Try the edges of occupied rectangles. The nearest free placement
      // lies at the original coordinate or against one of these edges.
      for (const other of occupied) {
        for (const part of parts) {
          xs.add(other.left - GAP - part.left - part.width);
          xs.add(other.left + other.width + GAP - part.left);
          ys.add(other.top - GAP - part.top - part.height);
          ys.add(other.top + other.height + GAP - part.top);
        }
      }
      let nearest = Infinity;
      for (const candidateX of xs) {
        for (const candidateY of ys) {
          const distance = (candidateX - pin.x) ** 2 + (candidateY - pin.y) ** 2;
          if (distance >= nearest - EPSILON) continue;
          const candidate = boxesAt(candidateX, candidateY);
          if (!fits(candidate)) continue;
          nearest = distance;
          x = candidateX;
          y = candidateY;
          boxes = candidate;
        }
      }
    }

    occupied.push(...boxes);
    const [symbol, label] = boxes;
    return { pin, symbol, label, x, y };
  });
}
