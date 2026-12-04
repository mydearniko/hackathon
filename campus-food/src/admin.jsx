import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, Database, Power, RefreshCw } from "lucide-react";
import { dayStats, dishDemand, fetchDashboard } from "./admin-data.js";
import { POINTS, fetchHistory } from "./load.js";
import { useSaleEnabled } from "./sale-settings.js";
import { ManagerReport } from "./manager-report.jsx";
import { FlowAdviceAdmin } from "./flow-advice.jsx";
import { PointSelect } from "./point-select.jsx";
import "./admin.css";

const calendar = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "UTC",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const dayLabel = (date) => calendar.format(new Date(date + "T00:00:00Z"));
const money = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 0,
});
const displayMoney = (value) => value === null ? "Нет данных" : money.format(value);
const salesShare = new Intl.NumberFormat("ru-RU", {
  style: "percent",
  maximumFractionDigits: 1,
});

function SmartSaleToggle() {
  const [enabled, setEnabled] = useSaleEnabled();
  return (
    <button
      type="button"
      className="admin-sale-toggle"
      data-on={enabled}
      aria-pressed={enabled}
      title={enabled ? "Выключить умную распродажу остатков" : "Включить умную распродажу остатков"}
      onClick={() => setEnabled(!enabled)}
    >
      <Power size={16} aria-hidden="true" />
      <span>Умная распродажа остатков</span>
      <strong>{enabled ? "Вкл" : "Выкл"}</strong>
    </button>
  );
}

function initialPair(pointId) {
  const base = POINTS.find((item) => item.id === pointId) ?? POINTS[0];
  const point = POINTS.find((item) => item.id !== base.id) ?? POINTS[0];
  return { a: base.id, b: point.id };
}

function FinancialSummary({ revenue, wasteCost }) {
  const revenueAfterWriteoffs = revenue === null || wasteCost === null ? null : revenue - wasteCost;
  return (
    <dl className="admin-metrics" aria-label="Денежные итоги" aria-live="polite">
      <div className="admin-card admin-metric">
        <dt>Выручка от продаж</dt>
        <dd className="admin-stat-value">{displayMoney(revenue)}</dd>
      </div>
      <div className="admin-card admin-metric admin-metric-loss">
        <dt>Себестоимость списанных блюд</dt>
        <dd className="admin-stat-value">{displayMoney(wasteCost)}</dd>
      </div>
      <div className="admin-card admin-metric admin-metric-total">
        <dt>Выручка за вычетом списаний</dt>
        <dd className="admin-stat-value">{displayMoney(revenueAfterWriteoffs)}</dd>
      </div>
    </dl>
  );
}

function DayMetrics({ stats }) {
  const count = (value) => (value === null || value === undefined ? "Нет данных" : value);
  return (
    <dl className="admin-day-metrics" aria-label="Показатели за день">
      <div>
        <dt>Чеков</dt>
        <dd>{count(stats.receipts)}</dd>
      </div>
      <div>
        <dt>Продано порций</dt>
        <dd>{count(stats.sold)}</dd>
        {stats.sold !== null && stats.preparedSold !== null &&
          stats.preparedSold < stats.sold && (
            <small>из них {stats.sold - stats.preparedSold} без записи о приготовлении</small>
          )}
      </div>
      <div>
        <dt>Средний чек</dt>
        <dd>{displayMoney(stats.averageCheck)}</dd>
      </div>
      <div>
        <dt>Приготовлено</dt>
        <dd>{stats.prepared === null ? "Нет данных" : stats.prepared + " порц."}</dd>
        {stats.prepared !== null && stats.preparedSold !== null &&
          stats.preparedSold !== stats.sold && (
            <small>из них продано {stats.preparedSold}</small>
          )}
      </div>
    </dl>
  );
}

function revenueScale(peak) {
  // Choose the closest rounded ceiling with four to six equally spaced intervals.
  const factors = [1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8, 10];
  let scale = { intervals: 4, step: 1, max: Infinity };
  for (const intervals of [4, 5, 6]) {
    const target = Math.max(1, peak / intervals);
    const magnitude = 10 ** Math.floor(Math.log10(target));
    const step = factors.map((factor) => factor * magnitude)
      .find((candidate) => candidate * intervals >= peak);
    const max = step * intervals;
    if (max < scale.max) scale = { intervals, step, max };
  }
  return scale;
}

function RevenuePanel({ stats }) {
  const [hovered, setHovered] = useState(null);
  const [focused, setFocused] = useState(null);
  const active = hovered ?? focused;
  const activeRow = stats.halfHourly.find(({ halfHour }) => halfHour === active);
  const peak = Math.max(0, ...stats.halfHourly.map(({ revenue }) => revenue));
  const { intervals, step, max } = revenueScale(peak);
  return (
    <section className="admin-card admin-revenue" aria-labelledby="revenue-title">
      <div className="admin-card-head">
        <div>
          <h2 id="revenue-title">Выручка</h2>
          <p>Сумма продаж за каждые полчаса, ₽</p>
        </div>
      </div>
      {stats.halfHourly.length === 0 ? (
        <p className="admin-chart-empty">
          {stats.revenue === null ? "За выбранный день нет данных о продажах." : "За выбранный день продаж не было."}
        </p>
      ) : (
        <div className="admin-revenue-scroll">
          <div className="admin-revenue-plot" style={{ "--revenue-columns": stats.halfHourly.length }}>
            <div className="admin-revenue-axis" aria-hidden="true">
              {Array.from({ length: intervals + 1 }, (_, index) => (
                <span key={index} style={{ bottom: (index / intervals) * 100 + "%" }}>
                  {money.format(step * index)}
                </span>
              ))}
            </div>
            <ul
              className="admin-bar-chart admin-revenue-chart"
              aria-label="Выручка за каждые 30 минут"
              onPointerLeave={() => setHovered(null)}
            >
              {stats.halfHourly.map(({ halfHour, revenue }) => {
                const hour = String(Math.floor(halfHour / 2)).padStart(2, "0");
                const label = hour + (halfHour % 2 === 0 ? ":00" : ":30");
                const values = `${label} · ${money.format(revenue)}`;
                const height = revenue / max * 100 + "%";
                return (
                  <li
                    key={halfHour}
                    tabIndex={0}
                    aria-label={values}
                    onPointerEnter={(event) => {
                      if (event.pointerType !== "touch") setHovered(halfHour);
                    }}
                    onFocus={() => setFocused(halfHour)}
                    onBlur={() => setFocused(null)}
                  >
                    <div className="admin-bar-track" aria-hidden="true">
                      <span className="admin-bar admin-sold" style={{ height }} />
                      {active === halfHour && (
                        <span className="admin-revenue-marker" style={{ bottom: height }}>
                          <span className="admin-revenue-tooltip" data-below={revenue / max > 0.72}>
                            {values}
                          </span>
                        </span>
                      )}
                    </div>
                    <span className="admin-hour-label" aria-hidden="true">{label}</span>
                  </li>
                );
              })}
            </ul>
            <div className="admin-revenue-grid" aria-hidden="true" style={{ "--intervals": intervals }}>
              {activeRow && <span className="admin-revenue-crosshair" style={{ bottom: activeRow.revenue / max * 100 + "%" }} />}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function PortionsPanel({ sold, discarded }) {
  const complete = sold !== null && discarded !== null;
  const total = complete ? sold + discarded : null;
  const share = total ? (sold / total) * 100 : 0;
  const roundedShare = Math.round(share);
  return (
    <section className="admin-card admin-portions" aria-labelledby="portions-title">
      <div className="admin-card-head">
        <h2 id="portions-title">Сколько порций продали и списали</h2>
      </div>
      <div
        className="admin-donut"
        data-empty={!total}
        style={{ "--sold-share": share + "%" }}
        aria-hidden="true"
      >
        <div>
          <strong>{total ?? "—"}</strong>
          {complete && <span>порций учтено</span>}
        </div>
      </div>
      <ul className="admin-portion-legend" aria-live="polite">
        <li className="admin-total">
          <span>Всего</span><strong>{total ?? "Нет данных"}</strong>
          <small>{total ? "100%" : "—"}</small>
        </li>
        <li className="admin-sold">
          <span>Продано</span><strong>{sold ?? "Нет данных"}</strong>
          <small>{total ? roundedShare + "%" : "—"}</small>
        </li>
        <li className="admin-discarded">
          <span>Списано</span><strong>{discarded ?? "Нет данных"}</strong>
          <small>{total ? (100 - roundedShare) + "%" : "—"}</small>
        </li>
      </ul>
    </section>
  );
}

function DishPortionsPanel({ stats }) {
  const sold = new Map(stats.soldByDish ?? []);
  const discarded = new Map(stats.discardedByDish ?? []);
  const names = [...new Set([...sold.keys(), ...discarded.keys()])]
    .sort((a, b) => a.localeCompare(b, "ru"));
  const max = Math.max(1, ...sold.values(), ...discarded.values());

  return (
    <section className="admin-card admin-dish-portions" aria-labelledby="dish-portions-title">
      <div className="admin-card-head">
        <div>
          <h2 id="dish-portions-title">Продажи и списания по блюдам</h2>
          <p>Все блюда за выбранный день · шт.</p>
        </div>
      </div>
      {names.length > 0 ? (
        <>
          <ul className="admin-chart-key" aria-label="Легенда">
            <li className="admin-sold">Продано</li>
            <li className="admin-discarded">Списано</li>
          </ul>
          <ul className="admin-bar-chart admin-dish-chart" aria-label="Порции по блюдам">
            {names.map((name) => {
              const series = [
                { label: "Продано", className: "admin-sold", value: stats.soldByDish ? sold.get(name) ?? 0 : null },
                { label: "Списано", className: "admin-discarded", value: discarded.get(name) ?? null },
              ];
              const details = series.map(({ label, value }) =>
                `${label}: ${value === null ? "нет данных" : value + " шт."}`,
              );
              const description = [name, ...details].join(" · ");
              return (
                <li key={name} aria-label={description} title={description}>
                  <div className="admin-bar-track" aria-hidden="true">
                    {series.map(({ label, className, value }) => (
                      <span key={label} className={`admin-bar ${className}`} style={{ height: ((value ?? 0) / max) * 100 + "%" }}>
                        <span className="admin-bar-value">{value ?? "—"}</span>
                      </span>
                    ))}
                  </div>
                  <span className="admin-dish-label" aria-hidden="true">{name}</span>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="admin-chart-empty">За выбранный день нет данных.</p>
      )}
    </section>
  );
}

function DemandSummary({ stats }) {
  const demand = dishDemand(stats.soldByDish, stats.discardedByDish);
  const groups = demand ? [
    { label: !demand.lowest.length && demand.leaders.length > 1 ? "Одинаковый спрос" : "Лидер продаж",
      dishes: demand.leaders },
    { label: "Покупали реже всего", dishes: demand.lowest },
  ].filter(({ dishes }) => dishes.length) : [];
  return (
    <section className="admin-card admin-summary" aria-labelledby="demand-summary-title">
      <h2 id="demand-summary-title">Какие блюда покупали чаще</h2>
      {demand ? (
        <div className="admin-demand-groups" aria-live="polite">
          {groups.map(({ label, dishes }) => (
            <div className="admin-demand-group" key={label}>
              <h3>{label}</h3>
              {dishes.map(({ name, sold }) => (
                <div className="admin-demand-dish" key={name}>
                  <strong>{name}</strong>
                  <dl>
                    <div><dt>Продано</dt><dd>{sold} шт.</dd></div>
                    <div><dt>Доля порций</dt><dd>{salesShare.format(sold / demand.totalSold)}</dd></div>
                  </dl>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <p>За выбранный день нет данных о продажах.</p>
      )}
    </section>
  );
}

export default function AdminDashboard({ pointId, section, onNavigate }) {
  const point = POINTS.find((item) => item.id === pointId) ?? POINTS[0];
  const [data, setData] = useState(null);
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const onPointChange = (id) => onNavigate(id, section);
  const [dish, setDish] = useState("");
  const [date, setDate] = useState("");
  const [pair, setPair] = useState(() => initialPair(pointId));

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetchDashboard(controller.signal),
      fetchHistory(controller.signal),
    ])
      .then(([result, archive]) => {
        if (!controller.signal.aborted) {
          setData(result);
          setHistory(archive);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    setDish("");
  }, [point.id]);

  const pointData = data?.points?.[point.id] ?? data;
  const dates = pointData?.dates ?? [];
  const dishes = pointData?.dishes ?? [];
  const selectedDate = dates.includes(date) ? date : dates.at(-1);
  const stats = useMemo(
    () => selectedDate ? dayStats(data, selectedDate, dish, point.id) : null,
    [data, selectedDate, dish, point.id],
  );
  function retry() {
    setError(false);
    setReload((value) => value + 1);
  }

  function changePair(next) {
    if (!next || next.a === next.b) return;
    if (!POINTS.some(({ id }) => id === next.a)) return;
    if (!POINTS.some(({ id }) => id === next.b)) return;
    setPair(next);
  }

  return (
    <main className="admin-page">
      <div className="admin-shell">
        <nav className="report-nav" aria-label="Разделы кабинета">
          {[["", "Заведение"], ["demand", "Сравнение спроса"], ["manager", "Рекомендации для управляющего"], ["flow", "Управление потоком"]].map(([key, item]) => (
            <button key={item} type="button" aria-pressed={section === key} onClick={() => onNavigate(point.id, key)}>
              {item}
            </button>
          ))}
        </nav>
        {section === "" && (
          <div className="admin-title-row">
            <div>
              <h1>{point.name}</h1>
              <p className="admin-subtitle">{point.type}</p>
              {data?.points[point.id]?.estimatedProduction && (
                <p className="admin-subtitle">Производство и списания · учебная оценка</p>
              )}
            </div>
            <div className="admin-filters">
              <PointSelect pointId={point.id} onPointChange={onPointChange} />
              {stats && (
                <>
                  <label className="admin-filter">
                    <span>Блюдо</span>
                    <span className="admin-filter-control">
                      <select value={dish} onChange={(event) => setDish(event.target.value)} aria-label="Блюдо">
                        <option value="">Все блюда</option>
                        {dishes.map((name) => <option key={name}>{name}</option>)}
                      </select>
                      <ChevronDown size={16} aria-hidden="true" />
                    </span>
                  </label>
                  <label className="admin-filter">
                    <span>Дата</span>
                    <span className="admin-filter-control">
                      <select value={selectedDate} onChange={(event) => setDate(event.target.value)} aria-label="Дата">
                        {dates.map((day) => (
                          <option key={day} value={day}>{dayLabel(day)}</option>
                        ))}
                      </select>
                      <ChevronDown size={16} aria-hidden="true" />
                    </span>
                  </label>
                </>
              )}
            </div>
          </div>
        )}
        {section === "" ? <>
        <div className="admin-sale-bar">
          <p>Скидки на блюда, которые иначе спишут, показываются студентам в меню заведений.</p>
          <SmartSaleToggle />
        </div>
        {error ? (
          <section className="admin-error" role="alert">
            <Database size={22} aria-hidden="true" />
            <div>
              <h2>Не удалось загрузить данные</h2>
              <p>Проверьте доступность файлов продаж и списаний.</p>
            </div>
            <button type="button" onClick={retry}>Повторить</button>
          </section>
        ) : !data ? (
          <p className="admin-loading" role="status">
            <RefreshCw size={18} className="admin-spinning" aria-hidden="true" />
            Загружаем продажи и списания…
          </p>
        ) : !stats ? (
          <p className="admin-loading" role="status">Пока нет записей.</p>
        ) : (
          <>
            <FinancialSummary revenue={stats.revenue} wasteCost={stats.wasteCost} />
            <DayMetrics stats={stats} />
            <div className="admin-charts">
              <RevenuePanel key={JSON.stringify([pointId, date, dish])} stats={stats} />
              <DemandSummary stats={stats} />
              <DishPortionsPanel stats={stats} />
              <PortionsPanel sold={stats.preparedSold ?? stats.sold} discarded={stats.discarded} />
            </div>
          </>
        )}
        </> : section === "flow" ? (
          <FlowAdviceAdmin key={point.id} pointId={point.id} onPointChange={onPointChange} history={history} loadingError={error} onRetry={retry} />
        ) : <ManagerReport
          pointId={point.id}
          onPointChange={onPointChange}
          history={history}
          data={data}
          recommendations={section === "manager"}
          pair={pair}
          onPairChange={changePair}
          dataError={error}
          onRetry={retry}
        />}
      </div>
    </main>
  );
}
