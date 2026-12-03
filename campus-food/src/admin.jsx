import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  ChartNoAxesColumn,
  ChefHat,
  Database,
  PackageOpen,
  ReceiptText,
  RefreshCw,
  Store,
  WalletCards,
} from "lucide-react";
import { POINTS } from "./load.js";
import { adminStats, fetchAdminData } from "./admin-data.js";
import "./admin.css";

const rubles = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const dateLabel = (day) =>
  new Date(day + "T12:00:00+04:00").toLocaleDateString("ru-RU", {
    timeZone: "Europe/Saratov",
    day: "numeric",
    month: "long",
  });
const hourLabel = (hour) => String(hour).padStart(2, "0") + ":00";

function Kpi({ icon: Icon, label, value, hint }) {
  return (
    <div className="admin-kpi">
      <span className="admin-kpi-icon">
        <Icon size={18} aria-hidden="true" />
      </span>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
        {hint && <small>{hint}</small>}
      </div>
    </div>
  );
}

function DailyChart({ daily, selectedDate, onSelect }) {
  const max = Math.max(1, ...daily.map((day) => day.revenue));
  return (
    <div className="admin-chart" role="group" aria-label="Выручка по дням">
      <div className="admin-bars">
        {daily.map((day, index) => (
          <button
            key={day.date}
            type="button"
            className={"admin-bar" + (day.date === selectedDate ? " is-current" : "")}
            style={{ "--bar-height": Math.max(4, (day.revenue / max) * 100) + "%" }}
            aria-label={dateLabel(day.date) + ": " + rubles.format(day.revenue)}
            aria-pressed={day.date === selectedDate}
            onClick={() => onSelect(day.date)}
          >
            <i aria-hidden="true" />
            {index % 3 === 0 && <span>{dateLabel(day.date)}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function HourlyChart({ hourly }) {
  const shown = hourly.filter((row) => row.hour >= 9 && row.hour <= 18);
  const max = Math.max(1, ...shown.map((row) => row.receipts));
  return (
    <div className="admin-hourly" role="group" aria-label="Чеки по часам">
      {shown.map((row) => (
        <div className="admin-hour" key={row.hour}>
          <div className="admin-hour-track">
            <i style={{ height: Math.max(3, (row.receipts / max) * 100) + "%" }} />
          </div>
          <strong>{row.receipts}</strong>
          <span>{hourLabel(row.hour)}</span>
        </div>
      ))}
    </div>
  );
}

function DishTable({ dishes }) {
  const max = Math.max(1, ...dishes.map((dish) => dish.quantity));
  return (
    <div className="admin-table-wrap">
      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col">Блюдо</th>
            <th scope="col">Порций</th>
            <th scope="col">Выручка</th>
          </tr>
        </thead>
        <tbody>
          {dishes.slice(0, 7).map((dish) => (
            <tr key={dish.name}>
              <th scope="row">
                <span>{dish.name}</span>
                <i
                  className="admin-dish-bar"
                  style={{ "--dish-width": (dish.quantity / max) * 100 + "%" }}
                  aria-hidden="true"
                />
              </th>
              <td>{dish.quantity}</td>
              <td>{rubles.format(dish.revenue)}</td>
            </tr>
          ))}
          {!dishes.length && (
            <tr>
              <td colSpan="3" className="admin-empty">
                За выбранный день чеков нет.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function ProductionPanel({ stats }) {
  return (
    <section className="admin-card" aria-labelledby="production-title">
      <div className="admin-card-head">
        <div>
          <p className="admin-card-kicker">Кухня</p>
          <h2 id="production-title">Производство и списания</h2>
        </div>
        <PackageOpen size={19} aria-hidden="true" />
      </div>
      <div className="admin-production-summary">
        <div>
          <span>Приготовлено</span>
          <strong>{stats.prepared} порц.</strong>
        </div>
        <div>
          <span>Списано</span>
          <strong>{stats.writtenOff} порц.</strong>
        </div>
        <div>
          <span>Стоимость списаний</span>
          <strong>{rubles.format(stats.wasteCost)}</strong>
        </div>
        <div>
          <span>Доля списаний</span>
          <strong>{Math.round(stats.writeoffRate * 100)}%</strong>
        </div>
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table admin-production-table">
          <thead>
            <tr>
              <th scope="col">Блюдо</th>
              <th scope="col">Готово</th>
              <th scope="col">Списано</th>
              <th scope="col">Себестоимость</th>
            </tr>
          </thead>
          <tbody>
            {stats.production.map((row) => (
              <tr key={row.dish}>
                <th scope="row">{row.dish}</th>
                <td>{row.prepared}</td>
                <td>{row.writtenOff}</td>
                <td>{rubles.format(row.writtenOff * row.unitCost)}</td>
              </tr>
            ))}
            {!stats.production.length && (
              <tr>
                <td colSpan="4" className="admin-empty">
                  За выбранный день нет данных о производстве.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {stats.production.length > 0 && (
        <p className="admin-card-note">
          Списания оценены по себестоимости порции из CSV производства.
        </p>
      )}
    </section>
  );
}

function MappingPanel({ menuMapping, pointId }) {
  const cafeView = pointId !== "canteen";
  return (
    <section className="admin-card" aria-labelledby="mapping-title">
      <div className="admin-card-head">
        <div>
          <p className="admin-card-kicker">Меню</p>
          <h2 id="mapping-title">
            {cafeView ? "Похожие блюда в столовой" : "Альтернативы в кафе"}
          </h2>
        </div>
        <ChefHat size={19} aria-hidden="true" />
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Столовая</th>
              <th scope="col">Кафе</th>
            </tr>
          </thead>
          <tbody>
            {menuMapping.map((row) => (
              <tr key={row.cafeteriaDish + row.cafeDish}>
                <th scope="row">{row.cafeteriaDish}</th>
                <td>{row.cafeDish}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="admin-card-note">
        Соответствия из CSV меню для выбранной точки.
      </p>
    </section>
  );
}

export default function AdminDashboard({ pointId, onPointChange, onExit }) {
  const point = POINTS.find((item) => item.id === pointId) ?? POINTS[0];
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [date, setDate] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setData(null);
    setError(false);
    fetchAdminData(controller.signal)
      .then((next) => {
        if (!active) return;
        setData(next);
        setDate((current) =>
          next.dates.includes(current) ? current : next.dates.at(-1) ?? "",
        );
      })
      .catch(() => {
        if (active && !controller.signal.aborted) setError(true);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [reload]);

  const stats = useMemo(
    () => (data && date ? adminStats(data, point.id, date) : null),
    [data, date, point.id],
  );

  return (
    <main className="admin-page">
      <header className="admin-header">
        <div className="admin-header-inner">
          <button type="button" className="admin-back" onClick={onExit}>
            <ArrowLeft size={16} aria-hidden="true" />
            На вход
          </button>
          <div className="admin-brand">
            <img
              src={import.meta.env.BASE_URL + "logo_small.svg"}
              alt="СГТУ имени Гагарина Ю. А."
            />
            <span>Кампус Еда · Кабинет заведения</span>
          </div>
          <span className="admin-role-badge">
            <Store size={13} aria-hidden="true" />
            Администратор
          </span>
        </div>
      </header>

      <div className="admin-shell">
        <section className="admin-title-row">
          <div>
            <p className="admin-kicker">Рабочая область</p>
            <h1>{point.name}</h1>
            <p className="admin-subtitle">{point.type}</p>
          </div>
          <div className="admin-filters">
            <label>
              <span>Заведение</span>
              <select
                value={point.id}
                onChange={(event) => onPointChange(event.target.value)}
              >
                {POINTS.map((item, index) => (
                  <option key={item.id} value={item.id}>
                    №{index + 1} · {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Дата</span>
              <select
                value={date}
                onChange={(event) => setDate(event.target.value)}
                disabled={!data}
              >
                {(data?.dates ?? []).map((day) => (
                  <option key={day} value={day}>
                    {dateLabel(day)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        {error ? (
          <section className="admin-error" role="alert">
            <Database size={22} aria-hidden="true" />
            <div>
              <h2>Не удалось загрузить данные</h2>
              <p>Проверьте, что CSV-файлы доступны в public/data.</p>
            </div>
            <button type="button" onClick={() => setReload((value) => value + 1)}>
              <RefreshCw size={15} aria-hidden="true" />
              Повторить
            </button>
          </section>
        ) : !stats ? (
          <section className="admin-loading" role="status">
            <RefreshCw size={18} className="admin-spinning" aria-hidden="true" />
            Загружаем чеки, производство и меню…
          </section>
        ) : (
          <>
            <section className="admin-kpis" aria-label="Показатели за день">
              <Kpi
                icon={WalletCards}
                label="Выручка"
                value={rubles.format(stats.revenue)}
                hint={dateLabel(date)}
              />
              <Kpi
                icon={ReceiptText}
                label="Чеков"
                value={stats.receipts}
                hint="уникальных за день"
              />
              <Kpi
                icon={ChartNoAxesColumn}
                label="Позиций"
                value={stats.items}
                hint="порций и блюд"
              />
              <Kpi
                icon={Store}
                label="Средний чек"
                value={rubles.format(stats.averageCheck)}
                hint={stats.receipts ? "на один чек" : "нет чеков"}
              />
            </section>

            <div className="admin-grid">
              <section className="admin-card admin-card-wide" aria-labelledby="daily-title">
                <div className="admin-card-head">
                  <div>
                    <p className="admin-card-kicker">Динамика</p>
                    <h2 id="daily-title">Выручка по дням</h2>
                  </div>
                  <CalendarDays size={19} aria-hidden="true" />
                </div>
                <DailyChart
                  daily={stats.daily}
                  selectedDate={date}
                  onSelect={setDate}
                />
                <p className="admin-card-note">
                  Нажмите на столбец, чтобы открыть показатели этого дня.
                </p>
              </section>

              <section className="admin-card" aria-labelledby="hourly-title">
                <div className="admin-card-head">
                  <div>
                    <p className="admin-card-kicker">Поток</p>
                    <h2 id="hourly-title">Чеки по часам</h2>
                  </div>
                  <ReceiptText size={19} aria-hidden="true" />
                </div>
                <HourlyChart hourly={stats.hourly} />
                <p className="admin-card-note">
                  Время чеков из архива, часовой пояс Саратова.
                </p>
              </section>

              <section className="admin-card" aria-labelledby="dishes-title">
                <div className="admin-card-head">
                  <div>
                    <p className="admin-card-kicker">Продажи</p>
                    <h2 id="dishes-title">Популярные блюда</h2>
                  </div>
                  <ChefHat size={19} aria-hidden="true" />
                </div>
                <DishTable dishes={stats.dishes} />
              </section>

              {(point.id === "canteen" || stats.production.length > 0) && (
                <ProductionPanel stats={stats} />
              )}
              <MappingPanel menuMapping={stats.menuMapping} pointId={point.id} />
            </div>

            <footer className="admin-source">
              <Database size={15} aria-hidden="true" />
              <span>
                Источник: {data.transactions.length} строк чеков,{" "}
                {data.production.length} строк производства,{" "}
                {Object.values(data.menuMappings ?? {}).reduce(
                  (sum, rows) => sum + rows.length,
                  0,
                )}{" "}
                соответствий меню. Учебный архив
                9–27 ноября 2026 года.
              </span>
            </footer>
          </>
        )}
      </div>
    </main>
  );
}
