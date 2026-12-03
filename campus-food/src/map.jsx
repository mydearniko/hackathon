import React, { useCallback, useMemo, useState } from "react";
import { Store } from "lucide-react";
import geography from "./data/geography.json";
import CampusMap3D from "./map-3d.jsx";
import OsmMap from "./osm-map.jsx";
import "./map-3d.css";

export const geo = geography;

const EARTH_RADIUS = 6371000;
const RAD = Math.PI / 180;

function distanceTo(a, b) {
  const dLat = (b[0] - a[0]) * RAD;
  const dLng = (b[1] - a[1]) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(h));
}

export function nearbyPlaces() {
  return geo.nearby
    .map((p) => ({ ...p, distance: distanceTo(geo.center, p.coordinates) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3);
}

export function CampusMap({
  rows,
  focus,
  demo,
  selectedId,
  onSelect,
  mode = "3d",
  onModeChange,
}) {
  const [unavailable, setUnavailable] = useState(false);
  const fail = useCallback(() => setUnavailable(true), []);
  const altPlaces = useMemo(() => nearbyPlaces(), []);
  const alternativesActive =
    rows.length > 0 && rows.every((p) => p.status === "high");
  const normalMap = mode === "osm";

  return (
    <div className={"map-wrap" + (normalMap ? " is-osm" : "")}>
      {normalMap ? (
        <OsmMap
          points={rows}
          alternatives={altPlaces}
          alternativesActive={alternativesActive}
          selectedId={selectedId}
          onSelect={onSelect}
        />
      ) : unavailable ? (
        <div className="map-3d-fallback" role="status">
          <strong>3D-карта недоступна</strong>
          <span>
            Браузер не может показать трёхмерную сцену. Точки и альтернативы
            доступны на обычной карте.
          </span>
        </div>
      ) : (
        <CampusMap3D
          points={rows}
          alternatives={altPlaces}
          alternativesActive={alternativesActive}
          focus={focus}
          demo={demo}
          selectedId={selectedId}
          onSelect={onSelect}
          onFail={fail}
        />
      )}
      <div className="map-mode-switch" role="group" aria-label="Вид карты">
        <button
          type="button"
          aria-pressed={!normalMap}
          onClick={() => onModeChange?.("3d")}
        >
          3D
        </button>
        <button
          type="button"
          aria-pressed={normalMap}
          onClick={() => onModeChange?.("osm")}
        >
          Карта
        </button>
      </div>
      <span
        className="map-alternatives"
        data-visible={alternativesActive}
        aria-hidden={alternativesActive ? undefined : "true"}
      >
        <Store size={13} />
        Показаны альтернативы рядом
      </span>
      <div className="map-foot">
        <div className="map-sources">
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © участники OpenStreetMap
          </a>
          {!normalMap && (
            <a
              href="https://www.copernicus.eu/en/access-data/copernicus-dem"
              target="_blank"
              rel="noreferrer"
            >
              Copernicus GLO‑30
            </a>
          )}
          <details className="map-credit">
            <summary aria-label="Условия использования данных">
              Условия
            </summary>
            <div>
              <p>
                Карта и данные —{" "}
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                >
                  © участники OpenStreetMap
                </a>
                , лицензия ODbL 1.0.
              </p>
              {!normalMap && (
                <p>
                  produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014
                  and © Airbus Defence and Space GmbH 2014-2018 provided under
                  COPERNICUS by the European Union and ESA; all rights reserved.
                </p>
              )}
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
