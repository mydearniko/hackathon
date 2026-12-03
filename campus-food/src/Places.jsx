import React, { useState } from "react";
import { STATUS } from "./load.js";
import { formatRouteDistance, sortPlaces } from "./sort.js";
import "./places.css";

const sortOptions = [
  ["distance", "По расстоянию"],
  ["load", "По загрузке"],
];

export function Places({ rows, selectedId, onSelect, origin, routes }) {
  const [sort, setSort] = useState("load");
  const places = sortPlaces(rows.map((point) => ({
    ...point,
    distance: routes[point.id]?.distance ?? Infinity,
  })), sort);

  return (
    <section className="campus-places panel" aria-labelledby="places-title">
      <div className="campus-places-head">
        <h2 id="places-title" tabIndex={-1}>Точки питания</h2>
        <div className="campus-sort" role="group" aria-label="Сортировка точек питания">
          {sortOptions.map(([value, label]) => (
            <button type="button" key={value} aria-pressed={sort === value} onClick={() => setSort(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="campus-places-origin">{origin
          ? "Пешком от метки «Я здесь»"
          : "Поставьте метку «Я здесь», чтобы увидеть расстояния и маршруты."}</p>
      <ul className="campus-places-list" tabIndex={0} aria-labelledby="places-title">
        {places.map((point) => (
          <li key={point.id}>
            <button
              type="button"
              aria-controls="venue-menu"
              aria-expanded={point.id === selectedId}
              onClick={(event) => onSelect(point.id, event.currentTarget)}
            >
              <strong>{point.name}</strong>
              <span className={"badge " + point.status}><i aria-hidden="true" />{STATUS[point.status]}</span>
              {point.synthetic && <span>Тестовые данные</span>}
              {routes[point.id] && <span>{formatRouteDistance(routes[point.id])}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
