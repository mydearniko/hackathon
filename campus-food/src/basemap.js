import L from "leaflet";
import features from "./data/campus-map.json";
import geography from "./data/geography.json";

const surfaces = {
  campus: {
    fillColor: "#dfead7",
    color: "#9cb895",
    weight: 1.3,
    dashArray: "5 4",
  },
  green: { fillColor: "#c9dfbb", color: "#b8d2aa", weight: 0.65 },
  pitch: { fillColor: "#b9d1ac", color: "#9fbd92", weight: 1 },
  building: { fillColor: "#dddcd0", color: "#c6c7ba", weight: 0.9 },
};
function roadWidth(type, zoom) {
  const scale = 2 ** (zoom - 17);
  const widths = {
    primary: 14,
    secondary: 12,
    tertiary: 10,
    residential: 7,
    service: 4,
    footway: 2.1,
    steps: 2.1,
  };
  return Math.max(0.7, (widths[type] ?? 6) * scale);
}
export function mapView(map) {
  map.fitBounds(L.latLngBounds(Object.values(geography.points)), {
    paddingTopLeft: [Math.min(83, map.getSize().x * 0.18), 51],
    paddingBottomRight: [Math.min(85, map.getSize().x * 0.2), 50],
    maxZoom: 17.5,
    animate: false,
  });
}
function addLabels(map, roads) {
  const layer = L.layerGroup().addTo(map);
  function refresh() {
    layer.clearLayers();
    const size = map.getSize();
    const reserved = Object.values(geography.points).map((ll) => {
      const { x, y } = map.latLngToContainerPoint(ll);
      return [x - 57, y - 40, x + 57, y + 23];
    });
    const used = new Set();
    function label(name, pt, angle, klass) {
      const offset = map.latLngToContainerPoint(pt);
      const width = name.length * 5.7,
        hw = (Math.abs(Math.cos((angle * Math.PI) / 180)) * width) / 2 + 6,
        hh = (Math.abs(Math.sin((angle * Math.PI) / 180)) * width) / 2 + 6;
      const area = [offset.x - hw, offset.y - hh, offset.x + hw, offset.y + hh];
      if (
        area[0] < 2 ||
        area[1] < 4 ||
        area[2] > size.x - 4 ||
        area[3] > size.y - 12 ||
        reserved.some(
          (b) =>
            !(
              area[0] > b[2] ||
              area[2] < b[0] ||
              area[1] > b[3] ||
              area[3] < b[1]
            ),
        )
      )
        return false;
      const s = document.createElement("div");
      s.className = "carto-label";
      s.textContent = name;
      s.style.transform = "translate(-50%,-50%) rotate(" + angle + "deg)";
      L.marker(pt, {
        icon: L.divIcon({ className: klass, html: s, iconSize: [0, 0] }),
        interactive: false,
        keyboard: false,
        pane: "shadowPane",
      }).addTo(layer);
      reserved.push(area);
      return true;
    }
    const candidates = [];
    for (const f of roads) {
      const n = f.properties.name;
      if (!n) continue;
      const ll = f.geometry.coordinates;
      for (let i = 1; i < ll.length; i++) {
        const a = map.latLngToContainerPoint([ll[i - 1][1], ll[i - 1][0]]),
          b = map.latLngToContainerPoint([ll[i][1], ll[i][0]]);
        if (a.distanceTo(b) < 18) continue;
        // Anchor a street name inside the visible portion of a long segment.
        const clipped = L.LineUtil.clipSegment(
          a,
          b,
          L.bounds([10, 10], [size.x - 10, size.y - 10]),
        );
        if (!clipped) continue;
        const [start, end] = clipped;
        const pos = start.add(end).divideBy(2),
          angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        candidates.push({
          name: n.replace(" улица", " ул.").replace("улица ", "ул. "),
          point: map.containerPointToLatLng(pos),
          angle: angle > 90 ? angle - 180 : angle < -90 ? angle + 180 : angle,
          length: start.distanceTo(end),
        });
      }
    }
    candidates.sort((a, b) => b.length - a.length);
    for (const c of candidates)
      if (!used.has(c.name) && label(c.name, c.point, c.angle, "street-label"))
        used.add(c.name);
    label("Кампус СГТУ", geography.center, 0, "land-label");
  }
  map.on("moveend zoomend resize", refresh);
}
export function drawBase(map) {
  map.setView(geography.center, 17);
  map.setMaxBounds(geography.mapBounds);
  map.options.maxBoundsViscosity = 1;
  map.attributionControl.addAttribution(
    '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
  );
  const all = features.features;
  const roads = all.filter((f) => f.properties.kind === "road");
  for (const kind of ["campus", "green", "pitch", "building"]) {
    L.geoJSON(
      all.filter((f) => f.properties.kind === kind),
      {
        interactive: false,
        style: (f) => ({
          ...surfaces[kind],
          fillOpacity: 1,
          ...(f.properties.subtype === "university"
            ? { fillColor: "#d4d7c8", color: "#b8c2ad" }
            : {}),
        }),
      },
    ).addTo(map);
  }
  for (const outline of [true, false]) {
    const style = (f) => {
      const sub = f.properties.subtype;
      const path = ["steps", "footway"].includes(sub);
      const width = roadWidth(sub, map.getZoom());
      return {
        color: outline
          ? path
            ? "#d4d6c6"
            : "#d2d3c7"
          : path
            ? "#faf9ee"
            : "#fffef7",
        weight: width + (outline ? 1.8 : 0),
        opacity: 1,
        lineCap: "round",
        lineJoin: "round",
      };
    };
    const layer = L.geoJSON(roads, { style, interactive: false }).addTo(map);
    map.on("zoomend", () => layer.setStyle(style));
  }
  addLabels(map, roads);
}
