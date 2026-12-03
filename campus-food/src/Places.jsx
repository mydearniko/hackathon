import React, { useState } from "react";
import { STATUS, clock } from "./load.js";
import { recommendation } from "./forecast.js";
import { cheapestLunch, fitsLunchBudget, formatRouteDistance, sortPlaces } from "./sort.js";
import "./places.css";

const sortOptions = [
  ["price", "Сначала дешевле"],
  ["distance", "По расстоянию"],
  ["load", "По загрузке"],
  ["arrival", "К прибытию"],
];

const budgets = [150, 200, 300];
const rubles = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  maximumFractionDigits: 0,
});

export function Places({ rows, menus, menuError, selectedId, onSelect, origin, routes, arrival }) {
  const [sort, setSort] = useState("arrival");
  const [budget, setBudget] = useState(null);
  const venues = rows.map((point) => ({
    ...point,
    lunch: cheapestLunch(menus?.[point.id]),
    distance: routes[point.id]?.distance ?? Infinity,
    arrivalStatus: arrival?.[point.id]?.status,
  }));
  const budgetAvailable = venues.some((point) => point.lunch);
  const places = sortPlaces(venues.filter((point) => fitsLunchBudget(point.lunch, budget)), sort);

  return (
    <section className="campus-places panel" aria-labelledby="places-title">
      <div className="campus-places-head">
        <h2 id="places-title" tabIndex={-1}>Точки питания</h2>
        <div className="campus-places-controls">
          <label className="lunch-budget">
            Бюджет на обед
            <select
              value={budget ?? ""}
              onChange={(event) => setBudget(event.target.value ? Number(event.target.value) : null)}
              disabled={!budgetAvailable}
              aria-describedby="lunch-budget-note"
            >
              <option value="">Любой</option>
              {budgets.map((limit) => <option value={limit} key={limit}>До {rubles.format(limit)}</option>)}
            </select>
          </label>
          <div className="campus-sort" role="group" aria-label="Сортировка точек питания">
            {sortOptions.map(([value, label]) => (
              <button type="button" key={value} aria-pressed={sort === value} onClick={() => setSort(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="lunch-budget-note" id="lunch-budget-note">
        {budgetAvailable ? "Цена «от» показывает, сколько стоит самое доступное сытное блюдо в архивном меню."
          : !menus && !menuError ? "Загружаем цены из меню…" : "Пока нет данных о ценах на обед."}
      </p>
      <div role="status" className="lunch-budget-result">
        {budget !== null && (places.length
          ? `Подходит ${places.length} из ${rows.length} заведений.`
          : "В этот бюджет ничего не нашлось. Выберите сумму побольше или «Любой».")}
      </div>
      {places.length > 0 && <>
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
                {point.lunch && (
                  <div className="place-lunch">
                    <span className="place-lunch-price">Обед от {rubles.format(point.lunch.price)}</span>
                    <span>{point.lunch.name}</span>
                  </div>
                )}
                <span className={"badge " + point.status}><i aria-hidden="true" />{STATUS[point.status]}</span>
                {arrival?.[point.id] && (
                  <span className={"arrival-note " + recommendation(point.status, arrival[point.id].status).tone}>
                    {recommendation(point.status, arrival[point.id].status).label} · к {clock(arrival[point.id].minute)}
                  </span>
                )}
                {point.synthetic && <span>Тестовые данные</span>}
                {routes[point.id] && <span>{formatRouteDistance(routes[point.id])}</span>}
              </button>
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}
