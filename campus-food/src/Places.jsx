import React, { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { STATUS } from "./load.js";
import { cheapestLunch, fitsLunchBudget, formatRouteDistance, sortPlaces } from "./sort.js";
import "./places.css";

const sortOptions = [
  ["price", "Средний чек"],
  ["distance", "Расстояние"],
  ["load", "Загрузка"],
];
const budgets = [150, 200, 300];
const rubles = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function Places({
  rows, menus, averageChecks, budgetLoading, selectedId, onSelect, origin, routes,
}) {
  const [sort, setSort] = useState({ mode: "price", direction: "asc" });
  const [budgetInput, setBudgetInput] = useState("");
  const enteredBudget = budgetInput.trim();
  const invalidBudget = enteredBudget !== "" &&
    (!/^\d+$/.test(enteredBudget) || !Number.isSafeInteger(Number(enteredBudget)));
  const budget = enteredBudget && !invalidBudget ? Number(enteredBudget) : null;
  const venues = rows.map((point) => ({
    ...point,
    averageCheck: averageChecks?.[point.id],
    distance: routes[point.id]?.distance,
  }));
  const budgetAvailable = venues.some((point) => Number.isFinite(point.averageCheck));
  const places = sortPlaces(venues.filter((point) => budget === null ||
    (Number.isFinite(point.averageCheck) && point.averageCheck <= budget)), sort.mode, sort.direction);

  const showAlternatives = budget !== null && places.length === 0;
  const alternatives = showAlternatives
    ? venues.map((point) => ({ ...point, lunch: cheapestLunch(menus?.[point.id]) }))
        .filter((point) => fitsLunchBudget(point.lunch, budget))
    : [];
  const cards = showAlternatives ? sortPlaces(alternatives, sort.mode, sort.direction) : places;

  function changeSort(mode) {
    setSort((current) => ({
      mode,
      direction: current.mode === mode && current.direction === "asc" ? "desc" : "asc",
    }));
  }

  return (
    <section className="campus-places panel" aria-labelledby="places-title">
      <h2 id="places-title" tabIndex={-1}>Точки питания</h2>
      <div className="campus-places-controls">
        <div className="campus-sort" role="group" aria-label="Сортировка точек питания">
          {sortOptions.map(([mode, label]) => {
            const active = sort.mode === mode;
            const directionLabel = sort.direction === "asc" ? "по возрастанию" : "по убыванию";
            return (
              <button
                type="button"
                key={mode}
                aria-pressed={active}
                aria-label={active ? `${label}, ${directionLabel}` : label}
                disabled={mode === "distance" && !origin}
                aria-describedby={mode === "distance" && !origin ? "campus-distance-note" : undefined}
                onClick={() => changeSort(mode)}
              >
                <span>{label}</span>
                <span className="campus-sort-arrows" aria-hidden="true">
                  <ArrowUp size={12} data-current={active && sort.direction === "asc"} />
                  <ArrowDown size={12} data-current={active && sort.direction === "desc"} />
                </span>
              </button>
            );
          })}
        </div>
        <div className="lunch-budget">
          <label className="lunch-budget-label">
            Бюджет на обед
            <span className="lunch-budget-input">
              <input
                type="text"
                inputMode="numeric"
                aria-invalid={invalidBudget}
                aria-describedby={invalidBudget ? "lunch-budget-error" : "lunch-budget-note"}
                placeholder="Своя сумма"
                value={budgetInput}
                onChange={(event) => setBudgetInput(event.target.value)}
              />
              <span aria-hidden="true">₽</span>
            </span>
          </label>
          <div className="lunch-budget-presets" role="group" aria-label="Готовые лимиты бюджета">
            <button type="button" aria-pressed={enteredBudget === ""} onClick={() => setBudgetInput("")}>
              Любой
            </button>
            {budgets.map((limit) => (
              <button
                type="button"
                key={limit}
                aria-pressed={budget === limit}
                onClick={() => setBudgetInput(String(limit))}
              >
                До {rubles.format(limit)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="lunch-budget-note" id="lunch-budget-note">
        {budgetAvailable ? "Средний чек по покупкам из архива."
          : budgetLoading ? "Загружаем данные о покупках…" : "Нет данных о среднем чеке."}
      </p>
      {invalidBudget && <p className="lunch-budget-error" id="lunch-budget-error" role="status">Введите целую сумму в рублях.</p>}
      <p className="campus-places-origin" id="campus-distance-note">
        {origin ? "Расстояние от метки «Я здесь»."
          : "Поставьте метку «Я здесь» на карте, чтобы сравнить расстояния."}
      </p>
      <div role="status" className="lunch-budget-result">
        {budget !== null && (places.length > 0
          ? `Подходит ${places.length} из ${rows.length} заведений.`
          : alternatives.length > 0
            ? "Нет заведений со средним чеком в пределах лимита. Ниже — отдельные блюда по бюджету."
            : "По среднему чеку ничего не нашлось. Увеличьте бюджет или выберите «Любой».")}
      </div>
      {cards.length > 0 && (
        <ul className="campus-places-list" tabIndex={0} aria-labelledby="places-title">
          {cards.map((point) => (
            <li key={point.id}>
              <button
                type="button"
                aria-controls="venue-menu"
                aria-expanded={point.id === selectedId}
                onClick={(event) => onSelect(point.id, event.currentTarget)}
              >
                <strong>{point.name}</strong>
                {point.lunch && (
                  <span className="place-lunch-price">{point.lunch.name} · {rubles.format(point.lunch.price)}</span>
                )}
                {Number.isFinite(point.averageCheck) && (
                  <span className="place-check"><span>Средний чек</span> {rubles.format(point.averageCheck)}</span>
                )}
                <span className={"badge " + point.status}><i aria-hidden="true" />{STATUS[point.status]}</span>
                {routes[point.id] && <span>{formatRouteDistance(routes[point.id])}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
