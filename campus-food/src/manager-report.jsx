import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { END, POINTS, START } from "./load.js";
import { PointSelect } from "./point-select.jsx";
import {
  buildManagerReport,
  buildPrepPlan,
  fetchMappings,
  mappingFile,
} from "./manager-data.js";
import "./manager-report.css";

const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт"];
const COMPARISON_CAFES = POINTS.filter(
  ({ id }) => mappingFile(id) === "menu_mapping.csv",
);
const number = (v, digits = 1) =>
  v == null || !Number.isFinite(v)
    ? "—"
    : v.toLocaleString("ru-RU", { maximumFractionDigits: digits });
const percent = (v) =>
  v == null || !Number.isFinite(v)
    ? "—"
    : Math.round(v * 100).toLocaleString("ru-RU") + "%";
const dateLabel = (iso) => iso.split("-").reverse().join(".");
const signed = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + number(v, 2));
const clock = (minute) =>
  String(Math.floor(minute / 60)).padStart(2, "0") +
  ":" +
  String(minute % 60).padStart(2, "0");
const minutesOf = (time) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};
const medianClock = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return clock(
    sorted.length % 2
      ? sorted[mid]
      : Math.round((sorted[mid - 1] + sorted[mid]) / 2),
  );
};
const plural = (n, one, few, many) => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};
const checks = (n) => plural(n, "чек", "чека", "чеков");
const transfers = (n) => plural(n, "перевод", "перевода", "переводов");

function Heatmap({ name, matrix, max, hours }) {
  const peak = Math.max(...matrix.flat().filter((v) => v != null), 0);
  return (
    <section className="report-card">
      <div className="report-card-head">
        <h3>{name}</h3>
        <span>чеков за 15 мин</span>
      </div>
      <p className="report-hint">Темнее — больше. В клетке — среднее за 15 минут.</p>
      <div className="report-scroll">
        <table className="heat-grid">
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
                    className={v === peak && peak > 0 ? "is-peak" : undefined}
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
      <div className="report-legend">
        <span>меньше</span>
        <i aria-hidden="true" />
        <span>больше</span>
      </div>
    </section>
  );
}

const PREP_LABEL = {
  less: "Меньше",
  more: "Больше",
  ok: "Норма",
  check: "Проверить",
  "no-data": "Нет данных",
};

function PrepPlan({ prep, point }) {
  if (!prep) {
    return (
      <section className="report-card report-prep">
        <div className="report-card-head">
          <h2>Что готовить</h2>
          <span>{point?.name ?? "точка"}</span>
        </div>
        <p>
          Для этой точки нет данных о производстве: нельзя сравнить
          приготовленное и списанное.
        </p>
      </section>
    );
  }

  const less = prep.rows.filter((row) => row.recommendation === "less");
  const more = prep.rows.filter((row) => row.recommendation === "more");
  const sum = (rows, key) =>
    rows.reduce((total, row) => total + row[key], 0);
  const lessDelta = sum(less, "delta");
  const lessEffect = sum(less, "effectRub");
  const moreDelta = sum(more, "delta");
  const moreEffect = sum(more, "effectRub");

  return (
    <section className="report-card report-prep">
      <div className="report-card-head">
        <h2>Что готовить</h2>
        <span>
          {point?.name ?? prep.pointId} · {dateLabel(prep.period[0])}–
          {dateLabel(prep.period[1])}
        </span>
      </div>
      <p className="report-hint">
        Окно — последние {prep.days} учебных дней. Норма — до{" "}
        {percent(prep.target)} списаний. Сравниваем приготовленное, проданное
        и списанное по блюдам.
      </p>
      {prep.estimated && (
        <p className="report-note">
          Производство для этой точки — оценка: приготовление восстановлено по
          продажам, а не из журнала кухни. Рекомендация — ориентир.
        </p>
      )}
      {point?.synthetic && (
        <p className="report-note">
          Точка использует синтетические тестовые данные: рекомендация —
          демонстрационная.
        </p>
      )}
      {prep.rows.length > 0 ? (
        <div className="report-scroll">
          <table className="prep-table">
            <thead>
              <tr>
                <th>Блюдо</th>
                <th>Готовили/день</th>
                <th>Продали/день</th>
                <th>Списали/день</th>
                <th>Списания</th>
                <th>Рекомендация</th>
                <th>Δ/день</th>
                <th>Эффект/день</th>
              </tr>
            </thead>
            <tbody>
              {prep.rows.map((row) => (
                <tr key={row.dish}>
                  <td>
                    <strong>{row.dish}</strong>
                    <small>{row.reason}</small>
                  </td>
                  <td>{number(row.prepared)}</td>
                  <td>{number(row.sold)}</td>
                  <td>{number(row.written)}</td>
                  <td>{percent(row.rate)}</td>
                  <td>
                    <span className={"prep-badge " + row.recommendation}>
                      {PREP_LABEL[row.recommendation]}
                    </span>
                  </td>
                  <td>
                    {row.delta
                      ? (row.recommendation === "less" ? "−" : "+") + row.delta
                      : "—"}
                  </td>
                  <td>{row.effectRub ? number(row.effectRub) + " ₽" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>Нет блюд с данными о производстве.</p>
      )}
      <div className="report-prep-summary">
        {less.length > 0 && (
          <p>
            <strong>Снизить:</strong> −{lessDelta} порц./день, ~
            {number(lessEffect)} ₽/день экономии; за {prep.days} дней ~
            {number(lessEffect * prep.days)} ₽.
          </p>
        )}
        {more.length > 0 && (
          <p>
            <strong>Увеличить:</strong> +{moreDelta} порц./день, ~
            {number(moreEffect)} ₽/день выручки; за {prep.days} дней ~
            {number(moreEffect * prep.days)} ₽.
          </p>
        )}
        {less.length === 0 && more.length === 0 && (
          <p>Все блюда в норме или без данных: менять приготовление не нужно.</p>
        )}
      </div>
      <p className="report-note report-method">
        <strong>Как считали.</strong> «Меньше» — избыток списаний сверх{" "}
        {percent(prep.target)} от приготовленного. «Больше» — только если
        списаний не было и продано всё приготовленное; если продано меньше,
        ставим «Проверить данные». Эффект — оценка: экономия себестоимости для
        «меньше», выручка по средней цене для «больше». Это не гарантия на
        каждый день.
      </p>
    </section>
  );
}

function Rules({ report, fromCanteen, prep, prepPoint }) {
  const point = report.point;
  const actions = point.rules.filter((r) => r.window);
  const main = [...actions].sort(
    (a, b) => b.transfers - a.transfers || b.revenue - a.revenue,
  )[0];
  const hasDishes = point.dishes.length > 0;
  return (
    <>
      <div className="report-hero">
        <h1>Рекомендации для управляющего</h1>
        <p>
          {fromCanteen ? report.canteen.name + " → " : ""}
          {point.name}. Приготовление — по последним двум неделям.
          Перенаправление в кафе — вторичный сценарий.
        </p>
      </div>

      <PrepPlan prep={prep} point={prepPoint} />

      {hasDishes ? (
        <details className="report-details report-redirect">
          <summary>Перенаправление в кафе — вторичный сценарий</summary>
          <div className="report-redirect-body">
            <p className="report-note">
              Зачем: если в пик столовой у кафе есть свободный запас, часть
              студентов можно перевести туда, а кафе — продвигать
              блюдо-заместитель. В этом архиве кафе в пик уже загружено,
              поэтому правило срабатывает редко. Основной рычаг —
              приготовление выше.
            </p>
            {main ? (
              <section className="report-action">
                <span className="report-action-kicker">Перенаправление</span>
                <h2>
                  {main.weekday}, {main.window}
                </h2>
                <p>Блюдо-заместитель: «{main.dish}»</p>
                <div className="report-action-meta">
                  <span>
                    <strong>{main.transfers}</strong>{" "}
                    {transfers(main.transfers)}
                  </span>
                  <span>
                    <strong>{number(main.revenue)} ₽</strong> выручка кафе
                  </span>
                </div>
                <p className="report-note">
                  Столовая выше нормы, у кафе есть запас. Это рекомендация
                  кафе, что продвигать: студент увидит блюдо в меню, отдельного
                  push-уведомления нет. {number(main.revenue)} ₽ — выручка
                  кафе, а не дополнительная выгода: столовая теряет этот чек.
                </p>
              </section>
            ) : (
              <section className="report-action is-empty">
                <span className="report-action-kicker">Перенаправление</span>
                <h2>На этой неделе перенаправление не требуется</h2>
                <p>
                  Ни одно окно не прошло проверку: кафе уже загружено в пик
                  столовой или столовая не выше порога.
                </p>
              </section>
            )}

            <section className="report-card">
              <div className="report-card-head">
                <h2>Неделя</h2>
                <span>одно окно в день</span>
              </div>
              <ul className="report-week">
                {point.rules.map((r) => (
                  <li key={r.date} className={r.window ? "has-action" : ""}>
                    <span className="report-day">
                      {r.weekday}
                      <small>{dateLabel(r.date)}</small>
                    </span>
                    <span className="report-status">
                      {r.window ? `${r.window} · ${r.dish}` : "Обычный режим"}
                    </span>
                    <span className="report-count">
                      {r.window
                        ? `${r.transfers} ${transfers(r.transfers)} · ${number(r.revenue)} ₽`
                        : "—"}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="report-note">
                Правило срабатывает, только если столовая выше порога, а кафе
                ниже своего 80-го перцентиля хотя бы на один чек. Иначе
                перенаправление создало бы очередь в кафе.
              </p>
            </section>

            <p className="report-note">
              Столовая выше {report.canteen.high}{" "}
              {checks(report.canteen.high)} за 15 минут; кафе ниже{" "}
              {point.limit} {checks(point.limit)} (80-й перцентиль). Переводим
              до 20% потока, округляя вниз; выбираем одно окно в день; 1
              перевод = 1 порция по средней цене. Итог — выручка кафе.
            </p>
          </div>
        </details>
      ) : (
        <section className="report-card">
          <h2>Нет пар блюд</h2>
          <p>
            Для этой точки нет таблицы соответствий, поэтому правило замещения
            не строится. Теплокарты и лаг — во вкладке «Сравнение спроса».
          </p>
        </section>
      )}
    </>
  );
}

function PeakProfile({ point, lag, canteenPeak, cafePeak, lagText }) {
  const profiles = point.profiles ?? [];
  if (!profiles.length) {
    return (
      <section className="report-card peak-profile">
        <div className="report-card-head">
          <h2>Окно между пиками</h2>
          <span>нет данных</span>
        </div>
        <p>Недостаточно общих дней, чтобы построить профиль.</p>
      </section>
    );
  }

  const width = 720;
  const height = 260;
  const margin = { top: 18, right: 18, bottom: 30, left: 42 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const x = (minute) =>
    margin.left + ((minute - START) / (END - START)) * plotWidth;
  const y = (value, max) =>
    margin.top + plotHeight - (value / max) * plotHeight;
  const maxCanteen = Math.max(
    ...profiles.map((profile) => profile.canteen ?? 0),
    1,
  );
  const maxCafe = Math.max(
    ...profiles.map((profile) => profile.cafe ?? 0),
    1,
  );
  const path = (key, max) => {
    let d = "";
    let open = false;
    for (const profile of profiles) {
      const value = profile[key];
      if (value == null) {
        open = false;
        continue;
      }
      d += `${open ? "L" : "M"}${x(profile.minute).toFixed(1)} ${y(
        value,
        max,
      ).toFixed(1)} `;
      open = true;
    }
    return d.trim();
  };
  const canteenX = canteenPeak ? x(minutesOf(canteenPeak)) : null;
  const cafeX = cafePeak ? x(minutesOf(cafePeak)) : null;
  const band =
    canteenX != null && cafeX != null && Math.abs(lag ?? 0) >= 5
      ? {
          left: Math.min(canteenX, cafeX),
          width: Math.abs(cafeX - canteenX),
        }
      : null;
  const canteenAtPeak = canteenPeak
    ? profiles.find((profile) => profile.minute === minutesOf(canteenPeak))
        ?.canteen
    : null;
  const cafeAtPeak = cafePeak
    ? profiles.find((profile) => profile.minute === minutesOf(cafePeak))?.cafe
    : null;
  const ticks = [600, 660, 720, 780, 840, 930];

  return (
    <section className="report-card peak-profile">
      <div className="report-card-head">
        <h2>Окно между пиками</h2>
        <span>доля от своего пика</span>
      </div>
      <p className="report-hint">
        Каждая линия нормирована к своему максимуму; абсолютные чеки — в
        теплокартах ниже.
      </p>
      <svg
        className="profile-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Профиль пиков: столовая ${canteenPeak ?? "—"}, кафе ${
          cafePeak ?? "—"
        }, разница ${signed(lag)} минут`}
      >
        {[0, 0.5, 1].map((value) => (
          <g key={value}>
            <line
              className="grid"
              x1={margin.left}
              x2={width - margin.right}
              y1={y(value, 1)}
              y2={y(value, 1)}
            />
            <text x={margin.left - 8} y={y(value, 1) + 4} textAnchor="end">
              {Math.round(value * 100)}%
            </text>
          </g>
        ))}
        {ticks.map((tick) => (
          <text
            key={tick}
            x={x(tick)}
            y={height - 8}
            textAnchor={tick === 600 ? "start" : tick === 930 ? "end" : "middle"}
          >
            {clock(tick)}
          </text>
        ))}
        {band && (
          <rect
            className="lag-band"
            x={band.left}
            y={margin.top}
            width={band.width}
            height={plotHeight}
          />
        )}
        {canteenX != null && (
          <line
            className="marker canteen"
            x1={canteenX}
            x2={canteenX}
            y1={margin.top}
            y2={margin.top + plotHeight}
          />
        )}
        {cafeX != null && (
          <line
            className="marker cafe"
            x1={cafeX}
            x2={cafeX}
            y1={margin.top}
            y2={margin.top + plotHeight}
          />
        )}
        <path className="canteen" d={path("canteen", maxCanteen)} />
        <path className="cafe" d={path("cafe", maxCafe)} />
        {canteenX != null && canteenAtPeak != null && (
          <circle
            className="canteen"
            cx={canteenX}
            cy={y(canteenAtPeak, maxCanteen)}
            r="3.5"
          />
        )}
        {cafeX != null && cafeAtPeak != null && (
          <circle
            className="cafe"
            cx={cafeX}
            cy={y(cafeAtPeak, maxCafe)}
            r="3.5"
          />
        )}
        {lag != null && band && (
          <text
            className="lag-label"
            x={(canteenX + cafeX) / 2}
            y={margin.top - 6}
            textAnchor="middle"
          >
            {signed(lag)} мин
          </text>
        )}
      </svg>
      <div className="profile-legend">
        <span>
          <i className="canteen" aria-hidden="true" />
          Столовая
        </span>
        <span>
          <i className="cafe" aria-hidden="true" />
          Кафе
        </span>
      </div>
      <p className="report-note">{lagText}</p>
      <details className="report-details">
        <summary>Интервалы по дням</summary>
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
              {point.lags.map((value) => (
                <tr key={value.date}>
                  <td>{dateLabel(value.date)}</td>
                  <td>{value.canteen}</td>
                  <td>{value.cafe}</td>
                  <td>{signed(value.lag)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function Comparison({ report }) {
  const point = report.point;
  const max = Math.max(
    ...Object.values(point.heat).flat(2).filter((v) => v != null),
    1,
  );
  const maxDelta = Math.max(
    ...point.dishes.map((r) => Math.abs(r.delta ?? 0)),
    0.001,
  );
  const topDishes = point.dishes.slice(0, 3);
  const canteenPeak = medianClock(point.lags.map((v) => minutesOf(v.canteen)));
  const cafePeak = medianClock(point.lags.map((v) => minutesOf(v.cafe)));
  const lag = point.medianLag;
  const lagText =
    lag == null
      ? "Недостаточно данных, чтобы сравнить пики."
      : lag > 0
        ? `Кафе выходит на пик на ${number(lag, 0)} мин позже столовой — это окно для перераспределения.`
        : lag < 0
          ? `Кафе пикует на ${number(Math.abs(lag), 0)} мин раньше столовой — перераспределение в это окно рискованно.`
          : "Пики совпадают — свободного окна для перераспределения нет.";
  return (
    <>
      <div className="report-hero">
        <h1>Сравнение спроса</h1>
        <p>Столовая и {point.name}. Учебный архив, местное время.</p>
      </div>

      <div className="report-kpis">
        <div className="report-kpi">
          <span>Пик столовой</span>
          <strong>{canteenPeak ?? "—"}</strong>
          <small>когда больше всего чеков</small>
        </div>
        <div className="report-kpi">
          <span>Пик кафе</span>
          <strong>{cafePeak ?? "—"}</strong>
          <small>начало пика</small>
        </div>
        <div
          className={
            "report-kpi" +
            (lag > 0 ? " is-accent" : lag < 0 ? " is-warning" : "")
          }
        >
          <span>Разница</span>
          <strong>{signed(lag)} мин</strong>
          <small>
            {lag == null
              ? "нет данных"
              : lag > 0
                ? "кафе позже"
                : lag < 0
                  ? "кафе раньше"
                  : "одновременно"}
          </small>
        </div>
      </div>
      <PeakProfile
        point={point}
        lag={lag}
        canteenPeak={canteenPeak}
        cafePeak={cafePeak}
        lagText={lagText}
      />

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
        <div className="report-card-head">
          <h2>Топ блюд-заместителей</h2>
          <span>топ-3 · что растёт в пик столовой</span>
        </div>
        {point.dishes.length > 0 ? (
          <>
            <p className="report-hint">
              Разница средних продаж за 15 минут: в пик столовой vs в остальное
              время.
            </p>
            <div className="report-dishes">
              {topDishes.map((r) => (
                <div className="report-dish" key={r.source + r.dish}>
                  <div>
                    <strong>{r.dish}</strong>
                    <small>вместо «{r.source}»</small>
                  </div>
                  <span className="lift-track" aria-hidden="true">
                    <i
                      style={{
                        width:
                          (50 * Math.abs(r.delta ?? 0)) / maxDelta + "%",
                        [r.delta < 0 ? "right" : "left"]: "50%",
                        background: r.delta < 0 ? "#a66539" : "#398d83",
                      }}
                    />
                  </span>
                  <strong className="report-dish-delta">
                    {signed(r.delta)} порц.
                  </strong>
                </div>
              ))}
            </div>
            {point.dishes.length > topDishes.length && (
              <p className="report-note">
                Показаны топ-3; остальные пары — в «Как считали».
              </p>
            )}
            <details className="report-details">
              <summary>Как считали</summary>
              <p>
                Сравниваем {point.samples[0]} пиковых и {point.samples[1]}{" "}
                остальных интервалов. r — корреляция Пирсона; это связь, а не
                доказательство перехода.
              </p>
              <div className="report-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Блюдо</th>
                      <th>В пик</th>
                      <th>Обычно</th>
                      <th>r</th>
                    </tr>
                  </thead>
                  <tbody>
                    {point.dishes.map((r) => (
                      <tr key={r.dish}>
                        <td>{r.dish}</td>
                        <td>{number(r.high, 2)}</td>
                        <td>{number(r.other, 2)}</td>
                        <td>{number(r.r, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <p className="report-note">
              Общий обеденный пик тоже влияет на продажи; переход отдельных
              покупателей по чекам не доказать.
            </p>
          </>
        ) : (
          <p>Для этой точки нет пар блюд в таблице соответствий.</p>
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
  const prepPoint = POINTS.find((item) => item.id === pointId) ?? POINTS[0];
  const prep = useMemo(
    () => (data ? buildPrepPlan(data, pointId) : null),
    [data, pointId],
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
                  <option key={cafe.id} value={cafe.id}>
                    {cafe.name}
                  </option>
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
        <Rules
          report={report}
          fromCanteen={pointId === "canteen"}
          prep={prep}
          prepPoint={prepPoint}
        />
      ) : (
        <Comparison report={report} />
      )}
    </div>
  );
}
