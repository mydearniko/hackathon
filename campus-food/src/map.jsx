import React, { useCallback, useMemo, useState } from "react";
import campusData from "./data/campus-map.json";
import { buildWalkingNetwork, distanceTo, measureWalkingRoute, routesFrom } from "./routes.js";
import { buildApproximateWalkingMap } from "./walking-fallback.js";
import geography from "./data/geography.json" with { type: "json" };
import elevation from "./data/elevation.json";
import { sampleElevation } from "./elevation.js";
import CampusMap3D from "./map-3d.jsx";
import "./map-3d.css";

export const geo = geography;

const walkingNetwork = buildWalkingNetwork(campusData.features);
const alternativePlaces = geo.nearby
  .map((place) => ({ ...place, distance: distanceTo(geo.center, place.coordinates) }))
  .sort((a, b) => a.distance - b.distance)
  .filter((place) => !place.pointId)
  .slice(0, 3);

const destinations = {
  ...geo.points,
  ...Object.fromEntries(alternativePlaces.map((place) => ["alt:" + place.name, place.coordinates])),
};
let approximateRoute;
const measure = (route) => measureWalkingRoute(route, ([lat, lng]) =>
  sampleElevation(elevation, lat, lng));

export function walkingRoutes(origin) {
  if (!origin) return {};
  const mapped = routesFrom(walkingNetwork, origin, destinations);
  approximateRoute ??= buildApproximateWalkingMap(campusData.features, geo.center);
  return Object.fromEntries(Object.entries(destinations).map(([id, destination]) => {
    const route = approximateRoute.shortest(origin, destination, mapped[id], measure);
    if (route) return [id, route];
    const distance = distanceTo(origin, destination);
    return [id, { directionOnly: true, distance, segments: [{ from: origin, to: destination }] }];
  }));
}

export function CampusMap({
  rows, lagWarmth, demo, preview, setPreview, origin, onPlaceOrigin,
  pickingOrigin, setPickingOrigin, routes, route, arrival,
}) {
  const [unavailable, setUnavailable] = useState(false);
  const fail = useCallback(() => {
    setUnavailable(true);
    setPreview(null);
    setPickingOrigin(false);
  }, [setPreview, setPickingOrigin]);
  const altPlaces = useMemo(() => alternativePlaces.map((place) => ({
    ...place,
    route: routes["alt:" + place.name],
  })), [routes]);
  let observed = 0;
  let total = 0;
  for (const point of rows) {
    if (point.status === "unknown") continue;
    observed++;
    total += point.status === "high" ? 1 : point.status === "moderate" ? 0.5 : 0;
  }
  const load = observed ? total / observed : 0;
  const altScale = 0.55 + load * 0.35;

  return (
    <div className="map-wrap">
      {unavailable ? (
        <div className="map-3d-fallback" role="status">
          <strong>3D-карта недоступна</strong>
          <span>
            Браузер не может показать трёхмерную сцену. Попробуйте обновить
            страницу или открыть её в другом браузере.
          </span>
        </div>
      ) : (
        <CampusMap3D
          points={rows}
          lagWarmth={lagWarmth}
          alternatives={altPlaces}
          altScale={altScale}
          demo={demo}
          preview={preview}
          setPreview={setPreview}
          onFail={fail}
          origin={origin}
          onPlaceOrigin={onPlaceOrigin}
          pickingOrigin={pickingOrigin}
          setPickingOrigin={setPickingOrigin}
          route={route}
          arrival={arrival}
        />
      )}
      <span className="map-mode-badge">{route?.segments.length && !route.directionOnly ? "План маршрута" : "OSM 3D"}</span>
      <div className="map-foot">
        <div className="map-sources">
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © участники OpenStreetMap
          </a>
          <a
            href="https://www.copernicus.eu/en/access-data/copernicus-dem"
            target="_blank"
            rel="noreferrer"
          >
            Copernicus GLO‑30
          </a>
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
              <p>
                produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and
                © Airbus Defence and Space GmbH 2014-2018 provided under
                COPERNICUS by the European Union and ESA; all rights reserved.
              </p>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
