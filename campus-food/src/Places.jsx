import React, { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { STATUS } from "./load.js";
import { cheapestLunch, fitsLunchBudget, formatRouteDistance, sortPlaces } from "./sort.js";
import { salePrice } from "./smart-sale.js";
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

function withSalePrices(menu, offers) {
  if (!menu?.length || !offers?.length) return menu;
  const discounts = new Map(offers.map(({ dish, discount }) => [dish, discount]));
  return menu.map((dish) => {
    const discount = discounts.get(dish.name);
    return discount
      ? { ...dish, basePrice: dish.price, price: salePrice(dish.price, discount), discount }
      : dish;
  });
}

export function Places({
  rows, menus, averageChecks, budgetLoading, selectedId, onSelect, origin, routes,
  offersByPoint = {},
}) {
  const [sort, setSort] = useState([{ mode: "price", direction: "asc" }]);
  const [budgetInput, setBudgetInput] = useState("");
  const activeSort = origin ? sort : sort.filter(({ mode }) => mode !== "distance");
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
  const places = venues.filter((point) => budget === null ||
    (Number.isFinite(point.averageCheck) && point.averageCheck <= budget));

  const showAlternatives = budget !== null && places.length === 0;
  const alternatives = showAlternatives
    ? venues.map((point) => ({
        ...point,
        lunch: cheapestLunch(withSalePrices(menus?.[point.id], offersByPoint[point.id])),
      })).filter((point) => fitsLunchBudget(point.lunch, budget))
    : [];
  const cards = sortPlaces(showAlternatives ? alternatives : places, activeSort);

  function changeSort(mode) {
    setSort((current) => {
      const criterion = current.find((item) => item.mode === mode);
      if (!criterion) return [{ mode, direction: "asc" }, ...current];
      if (criterion.direction === "desc") return current.filter((item) => item !== criterion);
      return current.map((item) => item === criterion ? { ...item, direction: "desc" } : item);
    });
  }

  return (
    <section className="campus-places panel" aria-labelledby="places-title">
      <h2 id="places-title" tabIndex={-1}>Точки питания</h2>
      <div className="campus-places-controls">
        <div className="campus-sort" role="group" aria-label="Сортировка точек питания" aria-describedby="campus-sort-note">
          {sortOptions.map(([mode, label]) => {
            const direction = activeSort.find((item) => item.mode === mode)?.direction;
            const active = Boolean(direction);
            const directionLabel = direction === "asc" ? "по возрастанию" : "по убыванию";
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
                  <ArrowUp size={12} data-current={direction === "asc"} />
                  <ArrowDown size={12} data-current={direction === "desc"} />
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
      <p className="campus-sort-note" id="campus-sort-note">
        Можно выбрать несколько критериев. Последний включённый становится главным. Нажмите ещё раз, чтобы сменить направление или отключить критерий.
      </p>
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
                  <span className="place-lunch-price">
                    {point.lunch.name} · {rubles.format(point.lunch.price)}
                    {point.lunch.discount ? ` · −${point.lunch.discount}%` : ""}
                  </span>
                )}
                {Number.isFinite(point.averageCheck) && (
                  <span className="place-check"><span>Средний чек</span> {rubles.format(point.averageCheck)}</span>
                )}
                {offersByPoint[point.id]?.length > 0 && (
                  <span className="place-sale">
                    Распродажа · до −{Math.max(...offersByPoint[point.id].map(({ discount }) => discount))}%
                  </span>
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
