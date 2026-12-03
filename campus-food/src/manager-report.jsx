import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { POINTS } from "./load.js";
import { PointSelect } from "./point-select.jsx";
import { buildManagerReport, fetchMappings, mappingFile } from "./manager-data.js";
import "./manager-report.css";

const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт"];
const COMPARISON_CAFES = POINTS.filter(
  ({ id }) => mappingFile(id) === "menu_mapping.csv",
);
const number = (v, digits = 1) =>
  v == null || !Number.isFinite(v)
    ? "—"
    : v.toLocaleString("ru-RU", { maximumFractionDigits: digits });
const dateLabel = (iso) => iso.split("-").reverse().join(".");
const signed = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + number(v, 2));
const checks = (n) => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "чек";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "чека";
  return "чеков";
};

function Heatmap({ name, matrix, max, hours }) {
  return (
    <section className="report-card">
      <h3>{name}</h3>
      <div className="report-scroll">
        <table className="heat-grid">
          <caption>Средний поток чеков за 15 минут</caption>
          <thead>
            <tr>
              <th>День</th>
              {hours.map((h) => (
                <th key={h}>{h}:00</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.map((row, i) => (
              <tr key={i}>
                <th scope="row">{weekdays[i]}</th>
                {row.map((v, j) => (
                  <td
                    key={j}
                    style={{
                      backgroundColor:
                        v == null
                          ? undefined
                          : "rgba(57,141,131," +
                            (0.06 + (0.57 * v) / Math.max(1, max)) +
                            ")",
                    }}
                  >
                    {number(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Rules({ report, fromCanteen }) {
  const point = report.point;
  const total = point.rules.reduce((sum, r) => sum + r.revenue, 0);
  const hasDishes = point.dishes.length > 0;
  return (
    <>
      <h1>Рекомендации для управляющего</h1>
      <p>
        {fromCanteen ? report.canteen.name + " → " : ""}
        {point.name}: план на {dateLabel(point.rules[0].date)} –{" "}
        {dateLabel(point.rules.at(-1).date)} по средним потокам за тот же день
        недели.
      </p>
      <section className="report-card">
        <h2>План перенаправления</h2>
        <div className="report-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "День",
                  "Интервал",
                  "Действие",
                  "Чеков",
                  "Сценарный прирост выручки кафе",
                  "Базовый прогноз списаний столовой",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {point.rules.map((r) => (
                <tr key={r.date}>
                  <th scope="row">
                    {r.weekday} {dateLabel(r.date)}
                  </th>
                  <td>{r.window ?? "—"}</td>
                  <td>{r.dish ? r.dish : "Обычный режим"}</td>
                  <td>{r.transfers}</td>
                  <td>{number(r.revenue)} ₽</td>
                  <td>{number(r.waste)} порц.</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Суммарный сценарный прирост выручки {point.name} за неделю —{" "}
          <strong>{number(total)} ₽</strong>.
        </p>
      </section>
      <section className="report-card">
        <h2>Когда применять правило</h2>
        {hasDishes ? (
          <>
            <p>
              За 15 минут в столовой ожидается от {report.canteen.high}{" "}
              {checks(report.canteen.high)}. Перенаправляем до 20% потока, пока{" "}
              {point.name} укладывается в свой исторический 80-й процентиль —{" "}
              {point.limit} {checks(point.limit)} за интервал. Число переводов
              округляем вниз.
            </p>
            <p>
              Выбираем одно окно в день с наибольшим числом возможных переводов.
              При равенстве берём более загруженное для столовой окно, затем
              более раннее. Предлагаем самое продаваемое блюдо из таблицы
              аналогов для этой точки и окна.
            </p>
            <p>
              Сценарий предполагает покупку одной порции на каждый перевод по
              средней цене. Итог относится к принимающему кафе. В дни
              без подходящего окна сохраняется обычный режим.
            </p>
          </>
        ) : (
          <p>
            Для этой точки нет пар блюд в таблице соответствий, поэтому
            рекомендации по замещению не строятся. Тепловые карты и лаг пиков
            доступны во вкладке «Сравнение спроса».
          </p>
        )}
      </section>
    </>
  );
}

function Comparison({ report }) {
  const point = report.point;
  const max = Math.max(
    ...Object.values(point.heat).flat(2).filter((v) => v != null),
    1,
  );
  const maxDelta = Math.max(
    ...point.dishes.map((r) => Math.abs(r.delta)),
    0.001,
  );
  return (
    <>
      <h1>Сравнение спроса</h1>
      <p>
        Столовая и {point.name}. Сравнение по учебным чекам в местном времени.
      </p>
      <div className="heat-pair">
        {Object.entries(point.heat).map(([name, matrix]) => (
          <Heatmap
            key={name}
            name={name}
            matrix={matrix}
            max={max}
            hours={report.hours}
          />
        ))}
      </div>
      <section className="report-card">
        <h2>Лаг пика кафе · {signed(point.medianLag)} мин</h2>
        <p>
          Медиана по {point.lags.length} дням. Сравниваем первый 15-минутный
          максимум столовой с началом пика кафе — первой четвертью часа в
          непрерывной серии вокруг его максимума с потоком от 80% максимального.
          Знак «+» означает, что кафе достигло пика позже.
        </p>
        <details>
          <summary>Посмотреть интервалы по дням</summary>
          <div className="report-scroll">
            <table>
              <thead>
                <tr>
                  <th>Дата</th>
                  <th>Максимум столовой</th>
                  <th>Начало пика кафе</th>
                  <th>Лаг, мин</th>
                </tr>
              </thead>
              <tbody>
                {point.lags.map((v) => (
                  <tr key={v.date}>
                    <td>{dateLabel(v.date)}</td>
                    <td>{v.canteen}</td>
                    <td>{v.cafe}</td>
                    <td>{signed(v.lag)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <section className="report-card">
        <h2>Топ блюд-заместителей</h2>
        {point.dishes.length > 0 ? (
          <>
            <p>
              Изменение средних продаж аналога за 15 минут при высокой нагрузке
              столовой относительно остальных интервалов. Порог —{" "}
              {report.canteen.high} чеков. Сравниваем {point.samples[0]} пиковых
              и {point.samples[1]} остальных интервалов.
            </p>
            {point.dishes.map((r) => (
              <div className="dish-lift" key={r.source + r.dish}>
                <div>
                  <strong>{r.dish}</strong>
                  <small>Аналог блюда «{r.source}»</small>
                </div>
                <span className="lift-track" aria-hidden="true">
                  <i
                    style={{
                      width: 50 * Math.abs(r.delta) / maxDelta + "%",
                      [r.delta < 0 ? "right" : "left"]: "50%",
                      background: r.delta < 0 ? "#a66539" : "#398d83",
                    }}
                  />
                </span>
                <div>
                  <strong>{signed(r.delta)} порц.</strong>
                  <small>
                    {number(r.other, 2)} → {number(r.high, 2)}
                  </small>
                  <small>r = {number(r.r, 2)}</small>
                </div>
              </div>
            ))}
          </>
        ) : (
          <p>
            Для этой точки нет пар блюд в таблице соответствий. Тепловые карты и
            лаг пиков доступны выше.
          </p>
        )}
      </section>
    </>
  );
}

export function ManagerReport({
  pointId,
  onPointChange,
  history,
  data,
  recommendations,
}) {
  const [pairs, setPairs] = useState(null);
  const [pairsPoint, setPairsPoint] = useState(null);
  const [mappingError, setMappingError] = useState(false);
  const [compareId, setCompareId] = useState(COMPARISON_CAFES[0]?.id ?? "");
  const reportPointId = pointId === "canteen" ? compareId : pointId;

  useEffect(() => {
    const controller = new AbortController();
    setPairs(null);
    setPairsPoint(reportPointId);
    setMappingError(false);
    fetchMappings(reportPointId, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setPairs(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMappingError(true);
      });
    return () => controller.abort();
  }, [reportPointId]);

  const pointPairs = pairsPoint === reportPointId ? pairs : null;
  const report = useMemo(
    () =>
      history && data && pointPairs
        ? buildManagerReport({
            history,
            dashboard: data,
            pointId: reportPointId,
            pairs: pointPairs,
          })
        : null,
    [history, data, reportPointId, pointPairs],
  );

  return (
    <div className="manager-report">
      <div className="report-toolbar">
        <PointSelect pointId={pointId} onPointChange={onPointChange} />
        {pointId === "canteen" && (
          <label className="admin-filter">
            <span>Сравнить с кафе</span>
            <span className="admin-filter-control">
              <select
                value={compareId}
                onChange={(event) => setCompareId(event.target.value)}
                aria-label="Сравнить с кафе"
              >
                {COMPARISON_CAFES.map((cafe) => (
                  <option key={cafe.id} value={cafe.id}>{cafe.name}</option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>
        )}
      </div>
      {mappingError ? (
        <>
          <h1>Сравнение спроса</h1>
          <p>Не удалось загрузить таблицу соответствий блюд.</p>
        </>
      ) : !history || !data || !pointPairs ? (
        <>
          <h1>
            {recommendations
              ? "Рекомендации для управляющего"
              : "Сравнение спроса"}
          </h1>
          <p role="status">Загружаем данные отчёта…</p>
        </>
      ) : !report ? (
        <>
          <h1>Сравнение спроса</h1>
          <p>Для этой точки нет общих дней с столовой.</p>
        </>
      ) : recommendations ? (
        <Rules report={report} fromCanteen={pointId === "canteen"} />
      ) : (
        <Comparison report={report} />
      )}
    </div>
  );
}
