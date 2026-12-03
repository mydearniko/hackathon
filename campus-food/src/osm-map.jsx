import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LocateFixed, Minus, Plus } from "lucide-react";
import geography from "./data/geography.json";
import { STATUS } from "./load.js";
import { pinGlyph } from "./pin-glyph.js";
import "./osm-map.css";

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const MAX_TILE_ERRORS = 3;

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );

function labelFor(item) {
  return item.alt ? item.place.name : item.point.name;
}

function ariaFor(item) {
  const label = labelFor(item);
  return item.alt
    ? label + ", альтернатива рядом с кампусом"
    : label + ", " + STATUS[item.point.status];
}

export default function OsmMap({
  points,
  alternatives,
  alternativesActive,
  selectedId,
  onSelect,
}) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const tilesRef = useRef(null);
  const markerLayerRef = useRef(null);
  const onSelectRef = useRef(onSelect);
  const tileErrors = useRef(0);
  const [ready, setReady] = useState(false);
  const [tileError, setTileError] = useState(false);
  const [initError, setInitError] = useState(false);
  onSelectRef.current = onSelect;

  const pointItems = useMemo(
    () =>
      points.map((point) => ({
        key: point.id,
        coords: geography.points[point.id],
        alt: false,
        point,
      })),
    [points],
  );
  const alternativeItems = useMemo(
    () =>
      alternatives.map((place) => ({
        key: "alt:" + place.name,
        coords: place.coordinates,
        alt: true,
        place,
      })),
    [alternatives],
  );
  const activeItems = useMemo(
    () =>
      alternativesActive
        ? [...pointItems, ...alternativeItems]
        : pointItems,
    [pointItems, alternativeItems, alternativesActive],
  );

  const fitActive = useCallback(
    (animate = false) => {
      const map = mapRef.current;
      if (!map) return;
      const coords = activeItems
        .map((item) => item.coords)
        .filter(Boolean);
      if (!coords.length) return;
      map.fitBounds(L.latLngBounds(coords), {
        padding: [44, 44],
        maxZoom: 17,
        animate,
      });
    },
    [activeItems],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let alive = true;
    let map;
    try {
      map = L.map(host, {
        center: geography.center,
        zoom: 16,
        zoomControl: false,
        attributionControl: false,
        minZoom: 3,
        maxZoom: 19,
        zoomSnap: 1,
        scrollWheelZoom: true,
        touchZoom: true,
        doubleClickZoom: true,
        boxZoom: false,
        keyboard: true,
      });
      mapRef.current = map;
      const tiles = L.tileLayer(TILE_URL, {
        minZoom: 3,
        maxZoom: 19,
        tileSize: 256,
        updateWhenIdle: false,
        keepBuffer: 2,
      });
      tilesRef.current = tiles;
      tiles.on("tileerror", () => {
        if (!alive) return;
        tileErrors.current += 1;
        if (tileErrors.current >= MAX_TILE_ERRORS) setTileError(true);
      });
      tiles.on("load", () => {
        if (!alive) return;
        tileErrors.current = 0;
        setTileError(false);
      });
      tiles.addTo(map);
      markerLayerRef.current = L.layerGroup().addTo(map);
      setReady(true);
      const observer = new ResizeObserver(() => {
        if (!alive) return;
        map.invalidateSize({ animate: false });
      });
      observer.observe(host);
      return () => {
        alive = false;
        observer.disconnect();
        map.remove();
        mapRef.current = null;
        tilesRef.current = null;
        markerLayerRef.current = null;
      };
    } catch {
      if (alive) setInitError(true);
      try {
        map?.remove();
      } catch {
        /* the map may not have been created */
      }
    }
  }, []);

  const fitSignature = `${alternativesActive ? "alt" : "points"}:${activeItems.length}`;
  const previousFit = useRef("");
  useEffect(() => {
    if (!ready || !activeItems.length) return;
    if (previousFit.current === fitSignature) return;
    previousFit.current = fitSignature;
    fitActive(false);
  }, [ready, activeItems.length, fitActive, fitSignature]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = markerLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    for (const item of activeItems) {
      if (!item.coords) continue;
      const label = labelFor(item);
      const status = item.alt ? "alt" : item.point.status;
      const glyph = item.alt ? "alt" : item.point.id;
      const selected = selectedId === item.key;
      const icon = L.divIcon({
        className:
          "osm-pin" +
          (item.alt ? " is-alt" : "") +
          (selected ? " is-selected" : ""),
        html:
          '<span class="pin-content ' +
          status +
          " pin-" +
          glyph +
          '">' +
          '<span class="pin-symbol">' +
          pinGlyph(glyph) +
          "</span>" +
          '<span class="pin-label">' +
          escapeHtml(label) +
          "</span></span>",
        iconSize: [34, 40],
        iconAnchor: [17, 40],
      });
      const marker = L.marker(item.coords, {
        icon,
        title: label,
        alt: label,
        keyboard: true,
        riseOnHover: true,
        zIndexOffset: selected ? 1000 : 0,
      });
      marker.on("click", () => {
        onSelectRef.current?.({
          id: item.key,
          name: label,
          alternative: item.alt,
        });
      });
      const decorate = () => {
        const element = marker.getElement();
        if (!element) return;
        element.setAttribute("role", "button");
        element.setAttribute("aria-label", ariaFor(item));
        element.setAttribute("aria-pressed", String(selected));
        element.setAttribute("aria-controls", "venue-menu");
      };
      marker.on("add", decorate);
      marker.addTo(layer);
      decorate();
    }
  }, [activeItems, selectedId]);

  function retryTiles() {
    tileErrors.current = 0;
    setTileError(false);
    tilesRef.current?.redraw();
  }

  if (initError) {
    return (
      <div className="osm-map">
        <div className="map-3d-fallback" role="status">
          <strong>Карта недоступна</strong>
          <span>Браузер не смог показать карту. Точки доступны в списке рядом.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="osm-map">
      <div
        ref={hostRef}
        className="osm-map-canvas"
        role="application"
        aria-label="Интерактивная карта OpenStreetMap с точками питания кампуса"
      />
      <div
        className="map-tools osm-map-tools"
        role="group"
        aria-label="Управление картой"
      >
        <div>
          <button
            type="button"
            aria-label="Приблизить карту"
            title="Приблизить"
            onClick={() => mapRef.current?.zoomIn()}
          >
            <Plus size={17} />
          </button>
          <button
            type="button"
            aria-label="Отдалить карту"
            title="Отдалить"
            onClick={() => mapRef.current?.zoomOut()}
          >
            <Minus size={17} />
          </button>
        </div>
        <button
          type="button"
          aria-label="Показать все точки"
          title="Показать все точки"
          onClick={() => fitActive(true)}
        >
          <LocateFixed size={17} />
        </button>
      </div>
      {tileError && (
        <div className="osm-map-error" role="status">
          <strong>Карта OpenStreetMap не загрузилась</strong>
          <span>Проверьте соединение с интернетом и попробуйте снова.</span>
          <button type="button" onClick={retryTiles}>
            Повторить
          </button>
        </div>
      )}
    </div>
  );
}
