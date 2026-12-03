import React, { useEffect, useRef } from "react";
import { LocateFixed, Plus, Minus } from "lucide-react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import geography from "./data/geography.json";
import { STATUS } from "./load.js";
import { drawBase, mapView } from "./basemap.js";

export const geo = geography;
export function nearbyPlaces() {
  const center = L.latLng(geo.center);
  return geo.nearby
    .map((p) => ({ ...p, distance: center.distanceTo(p.coordinates) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3);
}

const glyphs = {
  canteen: '<path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18m12 0V3c-4 3-5 7-5 11h5"/>',
  entrance:
    '<path d="m3 12 7-8a3 3 0 0 1 4 0l7 8v3H3zM4 15l3 2 3-2 4 2 3-2 3 1M3 19h18"/>',
  coffee:
    '<path d="M3 9h13v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM16 10h2a3 3 0 1 1 0 6h-2M6 3l1 3m4-3 1 3"/>',
};
function markerIcon(p) {
  const root = document.createElement("div");
  root.className = "pin-content " + p.status + " pin-" + p.id;
  const symbol = document.createElement("div");
  symbol.className = "pin-symbol";
  symbol.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' +
    glyphs[p.id] +
    "</svg>";
  const label = document.createElement("span");
  label.className = "pin-label";
  label.textContent = p.name;
  root.append(symbol, label);
  return L.divIcon({
    className: "venue-marker",
    html: root,
    iconSize: [34, 40],
    iconAnchor: [17, 39],
    popupAnchor: [0, -38],
  });
}
function popup(p, demo) {
  const box = document.createElement("div");
  box.className = "venue-popup";
  const name = document.createElement("strong");
  name.textContent = p.name;
  const status = document.createElement("span");
  status.className = "badge " + p.status;
  status.append(document.createElement("i"), STATUS[p.status]);
  const time = document.createElement("small");
  time.textContent = p.updated
    ? (demo ? "Время оценки: " : "Наблюдение: ") + p.updated
    : "Время обновления неизвестно";
  box.append(name, status, time);
  if (demo && p.lastReceipt) {
    const receipt = document.createElement("small");
    receipt.textContent = "Последний чек: " + p.lastReceipt;
    box.append(receipt);
  }
  return box;
}

export function CampusMap({ rows, focus, demo, onSelect }) {
  const node = useRef(null),
    mapRef = useRef(null),
    markers = useRef({}),
    last = useRef({});
  useEffect(() => {
    const map = L.map(node.current, {
      zoomControl: false,
      attributionControl: true,
      scrollWheelZoom: false,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      minZoom: 15,
      maxZoom: 19,
      preferCanvas: true,
    });
    mapRef.current = map;
    map.attributionControl.setPrefix(false);
    drawBase(map);
    mapView(map);
    const resize = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      const openMarker = Object.values(markers.current).find((marker) =>
        marker.isPopupOpen(),
      );
      if (openMarker) openMarker.getPopup().update();
      else mapView(map);
    });
    resize.observe(node.current);
    return () => {
      resize.disconnect();
      map.remove();
      markers.current = {};
      last.current = {};
      mapRef.current = null;
    };
  }, []);
  useEffect(() => {
    const map = mapRef.current;
    for (const p of rows) {
      const key = [p.status, p.updated, p.lastReceipt].join("|");
      if (last.current[p.id] === key) continue;
      const coords = geo.points[p.id];
      let m = markers.current[p.id];
      if (!m) {
        m = L.marker(coords, {
          icon: markerIcon(p),
          alt: p.name,
          title: p.name,
          riseOnHover: true,
        }).addTo(map);
        m.bindPopup(popup(p, demo), {
          closeButton: true,
          autoPanPadding: [18, 15],
          maxWidth: 215,
        });
        m.on("popupopen", () => onSelect(p.id));
        m.on("popupclose", () => onSelect((current) => current === p.id ? null : current));
        markers.current[p.id] = m;
      } else {
        m.setIcon(markerIcon(p));
        m.setPopupContent(popup(p, demo));
      }
      const el = m.getElement();
      el.setAttribute("aria-label", p.name + ", " + STATUS[p.status]);
      last.current[p.id] = key;
    }
  }, [rows, demo, onSelect]);
  useEffect(() => {
    if (!focus) return;
    const m = markers.current[focus.id];
    if (m) {
      mapRef.current.panInside(m.getLatLng(), {
        padding: [65, 60],
        animate: false,
      });
      m.openPopup();
    }
  }, [focus]);
  return (
    <div className="map-wrap">
      <div
        ref={node}
        className="map-canvas"
        aria-label="Интерактивная карта кампуса СГТУ"
      />
      <div className="map-tools">
        <div>
          <button
            aria-label="Приблизить карту"
            title="Приблизить"
            onClick={() => mapRef.current.zoomIn()}
          >
            <Plus size={17} />
          </button>
          <button
            aria-label="Отдалить карту"
            title="Отдалить"
            onClick={() => mapRef.current.zoomOut()}
          >
            <Minus size={17} />
          </button>
        </div>
        <button
          aria-label="Показать весь кампус"
          title="Весь кампус"
          onClick={() => {
            mapRef.current.closePopup();
            mapView(mapRef.current);
          }}
        >
          <LocateFixed size={17} />
        </button>
      </div>
    </div>
  );
}
