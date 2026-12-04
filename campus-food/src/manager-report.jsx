import React, { useEffect, useMemo, useState } from "react";
import { END, POINTS, START } from "./load.js";
import { PointSelect } from "./point-select.jsx";
import {
  buildManagerReport,
  buildPrepPlan,
  fetchMappings,
} from "./manager-data.js";
import "./manager-report.css";

const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт"];
const HOURS = [10, 11, 12, 13, 14, 15];
const EMPTY_PAIRS = [];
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

function Heatmap({ name, matrix, max, hours = HOURS }) {
  const peak = Math.max(...matrix.flat().filter((v) => v != null), 0);
  return (
    <section className="report-card">
      <div className="report-card-head">
        <h3>{name}</h3>
        <span>чеков за 15 мин</span>
      </div>
      <p className="report-hint">Темнее — больше. В клетке — среднее за 15 минут.</p>
      <div className="report-scroll">
        <table
          className="heat-grid"
          aria-label={`${name}: среднее число чеков за 15 минут`}
        >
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

function Rules({ point, prep }) {
  return (
    <>
      <div className="report-hero">
        <h1>Рекомендации для управляющего</h1>
        <p>{point?.name ?? "Заведение"}. Приготовление — по последним двум неделям.</p>
      </div>

      <PrepPlan prep={prep} point={point} />
    </>
  );
}

function PeakProfile({ base, point, lag, basePeak, pointPeak, lagText }) {
  const [activeMinute, setActiveMinute] = useState(null);
  const profiles = point.profiles ?? [];
  if (!profiles.length) {
    return (
      <section className="report-card peak-profile">
        <div className="report-card-head">
          <h2>Пики «{base.name}» и «{point.name}»</h2>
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
  const maxBase = Math.max(
    ...profiles.map((profile) => profile.base ?? 0),
    0,
  ) || 1;
  const maxPoint = Math.max(
    ...profiles.map((profile) => profile.point ?? 0),
    0,
  ) || 1;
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
  const baseX = basePeak ? x(minutesOf(basePeak)) : null;
  const pointX = pointPeak ? x(minutesOf(pointPeak)) : null;
  const band =
    baseX != null && pointX != null && Math.abs(lag ?? 0) >= 5
      ? {
          left: Math.min(baseX, pointX),
          width: Math.abs(pointX - baseX),
        }
      : null;
  const baseAtPeak = basePeak
    ? profiles.find((profile) => profile.minute === minutesOf(basePeak))?.base
    : null;
  const pointAtPeak = pointPeak
    ? profiles.find((profile) => profile.minute === minutesOf(pointPeak))
        ?.point
    : null;
  const ticks = [600, 660, 720, 780, 840, 930];

  const samples = profiles.filter(({ base, point }) => base != null || point != null);
  const active = samples.find(({ minute }) => minute === activeMinute);
  const activeX = active ? x(active.minute) : null;

  function snapToSample(event) {
    if (!samples.length) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientX - bounds.left) / bounds.width;
    const minute = START + fraction * (END - START);
    const nearest = samples.reduce((best, sample) =>
      Math.abs(sample.minute - minute) < Math.abs(best.minute - minute)
        ? sample
        : best,
    );
    setActiveMinute(nearest.minute);
  }

  function browseSamples(event) {
    if (event.key === "Escape") {
      setActiveMinute(null);
      return;
    }
    const index = samples.indexOf(active);
    let next;
    switch (event.key) {
      case "ArrowLeft":
        next = samples[Math.max(0, index - 1)];
        break;
      case "ArrowRight":
        next = samples[Math.min(samples.length - 1, index + 1)];
        break;
      case "Home":
        next = samples[0];
        break;
      case "End":
        next = samples.at(-1);
        break;
      default:
        return;
    }
    event.preventDefault();
    setActiveMinute(next?.minute ?? null);
  }

  return (
    <section className="report-card peak-profile">
      <div className="report-card-head">
        <h2>Пики «{base.name}» и «{point.name}»</h2>
        <span>доля от своего пика</span>
      </div>
      <p className="report-hint">
        Каждая линия нормирована к своему максимуму; абсолютные чеки — в
        теплокартах ниже.
      </p>
      <div className="profile-chart">
        <svg
          className="profile-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          tabIndex={samples.length ? 0 : undefined}
          onBlur={() => setActiveMinute(null)}
          onKeyDown={browseSamples}
          aria-label={`Профиль пиков: ${base.name} — ${
            basePeak ?? "—"
          }, ${point.name} — ${pointPeak ?? "—"}, разница ${signed(lag)} минут. Стрелки влево и вправо показывают значения.`}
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
          {baseX != null && (
            <line
              className="marker canteen"
              x1={baseX}
              x2={baseX}
              y1={margin.top}
              y2={margin.top + plotHeight}
            />
          )}
          {pointX != null && (
            <line
              className="marker cafe"
              x1={pointX}
              x2={pointX}
              y1={margin.top}
              y2={margin.top + plotHeight}
            />
          )}
          <path className="canteen" d={path("base", maxBase)} />
          <path className="cafe" d={path("point", maxPoint)} />
          {baseX != null && baseAtPeak != null && (
            <circle
              className="canteen"
              cx={baseX}
              cy={y(baseAtPeak, maxBase)}
              r="3.5"
            />
          )}
          {pointX != null && pointAtPeak != null && (
            <circle
              className="cafe"
              cx={pointX}
              cy={y(pointAtPeak, maxPoint)}
              r="3.5"
            />
          )}
          {lag != null && band && (
            <text
              className="lag-label"
              x={(baseX + pointX) / 2}
              y={margin.top - 6}
              textAnchor="middle"
            >
              {signed(lag)} мин
            </text>
          )}
          {active && (
            <g className="profile-snap" aria-hidden="true">
              <line x1={activeX} x2={activeX} y1={margin.top} y2={margin.top + plotHeight} />
              {active.base != null && (
                <circle className="canteen" cx={activeX} cy={y(active.base, maxBase)} r="4.5" />
              )}
              {active.point != null && (
                <circle className="cafe" cx={activeX} cy={y(active.point, maxPoint)} r="4.5" />
              )}
            </g>
          )}
          {samples.length > 0 && (
            <rect
              className="profile-hit-area"
              x={margin.left}
              y={margin.top}
              width={plotWidth}
              height={plotHeight}
              onPointerMove={snapToSample}
              onPointerDown={snapToSample}
              onPointerLeave={() => setActiveMinute(null)}
              onPointerCancel={() => setActiveMinute(null)}
            />
          )}
        </svg>
        {active && (
          <div
            className="profile-tooltip"
            role="status"
            data-side={activeX > width / 2 ? "left" : "right"}
            style={{ "--profile-snap-x": `${(activeX / width) * 100}%` }}
          >
            <strong>{clock(active.minute)}</strong>
            <div className="canteen">
              <span>{base.name}</span>
              <b>{active.base == null ? "Нет данных" : percent(active.base / maxBase)}</b>
            </div>
            <div className="cafe">
              <span>{point.name}</span>
              <b>{active.point == null ? "Нет данных" : percent(active.point / maxPoint)}</b>
            </div>
          </div>
        )}
      </div>
      <div className="profile-legend">
        <span>
          <i className="canteen" aria-hidden="true" />
          А · {base.name}
        </span>
        <span>
          <i className="cafe" aria-hidden="true" />
          Б · {point.name}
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
                <th>Максимум · {base.name}</th>
                <th>Начало пика · {point.name}</th>
                <th>Лаг, мин</th>
              </tr>
            </thead>
            <tbody>
              {(point.lags ?? []).map((value) => (
                <tr key={value.date}>
                  <td>{dateLabel(value.date)}</td>
                  <td>{value.base}</td>
                  <td>{value.point}</td>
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

function Comparison({ report, mappingStatus, onRetryMapping }) {
  const base = report.base;
  const point = report.point;
  const hours = report.hours ?? HOURS;
  const heatEntries = Object.entries(point.heat ?? {});
  const max = Math.max(
    ...heatEntries.flatMap(([, matrix]) =>
      matrix.flat().filter((v) => v != null),
    ),
    1,
  );
  const dishes = point.dishes ?? [];
  const maxDelta = Math.max(
    ...dishes.map((r) => Math.abs(r.delta ?? 0)),
    0.001,
  );
  const topDishes = dishes.slice(0, 3);
  const basePeak = medianClock(
    (point.lags ?? [])
      .map((v) => minutesOf(v.base))
      .filter((value) => Number.isFinite(value)),
  );
  const pointPeak = medianClock(
    (point.lags ?? [])
      .map((v) => minutesOf(v.point))
      .filter((value) => Number.isFinite(value)),
  );
  const lag = point.medianLag;
  const [highSamples = 0, otherSamples = 0] = point.samples ?? [];
  const period =
    report.period?.length === 2
      ? ` Период: ${dateLabel(report.period[0])}–${dateLabel(report.period[1])}.`
      : "";
  const lagText =
    lag == null
      ? `Недостаточно общих дней, чтобы сравнить пики ${base.name} и ${point.name}.`
      : lag > 0
        ? `${point.name} выходит на пик на ${number(
            lag,
            0,
          )} мин позже, чем ${base.name}. Это разница во времени пиков, а не доказательство перехода покупателей.`
        : lag < 0
          ? `${point.name} выходит на пик на ${number(
              Math.abs(lag),
              0,
            )} мин раньше, чем ${base.name}. Это разница во времени пиков, а не доказательство перехода покупателей.`
          : `Пики ${base.name} и ${point.name} совпадают по времени.`;
  return (
    <>
      <div className="report-hero">
        <h1>Сравнение спроса</h1>
        <p>
          Заведение А — {base.name}, заведение Б — {point.name}. Учебный
          архив, местное время.{period}
        </p>
      </div>

      <div
        className="report-kpis"
        role="group"
        aria-label={`Пики «${base.name}» и «${point.name}»`}
      >
        <div className="report-kpi">
          <span>Пик А · {base.name}</span>
          <strong>{basePeak ?? "—"}</strong>
          <small>когда больше всего чеков</small>
        </div>
        <div className="report-kpi">
          <span>Пик Б · {point.name}</span>
          <strong>{pointPeak ?? "—"}</strong>
          <small>начало пика</small>
        </div>
        <div
          className={
            "report-kpi" +
            (lag > 0 ? " is-accent" : lag < 0 ? " is-warning" : "")
          }
          aria-label={`Разница пиков «${base.name}» и «${point.name}»`}
        >
          <span>Разница пиков</span>
          <strong>{signed(lag)} мин</strong>
          <small>
            {lag == null
              ? "нет данных"
              : lag > 0
                ? `${point.name} позже, чем ${base.name}`
                : lag < 0
                  ? `${point.name} раньше, чем ${base.name}`
                  : "одновременно"}
          </small>
        </div>
      </div>
      <PeakProfile
        key={`${base.id}:${point.id}`}
        base={base}
        point={point}
        lag={lag}
        basePeak={basePeak}
        pointPeak={pointPeak}
        lagText={lagText}
      />

      <div className="heat-pair">
        {heatEntries.map(([name, matrix]) => (
          <Heatmap
            key={name}
            name={name}
            matrix={matrix}
            max={max}
            hours={hours}
          />
        ))}
      </div>

      <section className="report-card">
        <div className="report-card-head">
          <h2>Блюда «{point.name}» в пик «{base.name}»</h2>
          <span>топ-3</span>
        </div>
        {mappingStatus === "loading" ? (
          <p role="status">Загружаем таблицу соответствий блюд…</p>
        ) : mappingStatus === "error" ? (
          <section className="admin-error" role="alert">
            <div>
              <h2>Не удалось загрузить таблицу соответствий</h2>
              <p>Пики и теплокарты выше построены без неё.</p>
            </div>
            <button type="button" onClick={onRetryMapping}>
              Повторить
            </button>
          </section>
        ) : dishes.length > 0 ? (
          <>
            <p className="report-hint">
              Разница средних продаж за 15 минут в {point.name}: в пик{" "}
              «{base.name}» и в остальное время. Наблюдаемая разница не
              доказывает переход покупателей между заведениями.
            </p>
            <div className="report-dishes">
              {topDishes.map((r) => (
                <div className="report-dish" key={r.source + r.dish}>
                  <div>
                    <strong>{r.dish}</strong>
                    <small>
                      Пара к «{r.source}» · {base.name} → {point.name}
                    </small>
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
            {dishes.length > topDishes.length && (
              <p className="report-note">
                Показаны топ-3; остальные пары — в «Как считали».
              </p>
            )}
            <details className="report-details">
              <summary>Как считали</summary>
              <p>
                Сравниваем {highSamples} интервалов в пик «{base.name}» и{" "}
                {otherSamples} в остальное время. r — корреляция Пирсона между
                потоком «{base.name}» и продажами «{point.name}»; это связь, а
                не доказательство перехода покупателей.
              </p>
              <div className="report-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Блюдо · {point.name}</th>
                      <th>В пик · {base.name}</th>
                      <th>Обычно · {base.name}</th>
                      <th>r</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dishes.map((r) => (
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
              Разница может объясняться общим обеденным пиком и другими
              факторами; по этим данным нельзя утверждать, что гости переходят
              из «{base.name}» в «{point.name}».
            </p>
          </>
        ) : (
          <p>
            Для пары «{base.name}» и «{point.name}» нет таблицы соответствий
            блюд. Пики и теплокарты выше построены без неё.
          </p>
        )}
      </section>
    </>
  );
}

function Recommendations({
  pointId,
  onPointChange,
  data,
  dataError,
  onRetry,
}) {
  const point = POINTS.find((item) => item.id === pointId) ?? POINTS[0];
  const prep = useMemo(
    () => (data ? buildPrepPlan(data, pointId) : null),
    [data, pointId],
  );

  return (
    <div className="manager-report">
      <div className="report-toolbar">
        <PointSelect pointId={pointId} onPointChange={onPointChange} />
      </div>
      {dataError ? (
        <section className="admin-error" role="alert">
          <div>
            <h2>Не удалось загрузить данные</h2>
            <p>Проверьте доступность файлов продаж и списаний.</p>
          </div>
          {onRetry && (
            <button type="button" onClick={onRetry}>
              Повторить
            </button>
          )}
        </section>
      ) : !data ? (
        <p className="admin-loading" role="status">
          Загружаем данные отчёта…
        </p>
      ) : (
        <Rules point={point} prep={prep} />
      )}
    </div>
  );
}

function ComparisonPanel({
  pointId,
  pair,
  onPairChange,
  history,
  data,
  dataError,
  onRetry,
}) {
  const baseId = pair?.a ?? pointId ?? POINTS[0]?.id ?? "";
  const pointBId =
    pair?.b ??
    POINTS.find((item) => item.id !== baseId)?.id ??
    POINTS[0]?.id ??
    "";
  const reportKey = baseId + "|" + pointBId;
  const [mapping, setMapping] = useState({
    key: "",
    status: "idle",
    pairs: null,
  });
  const [mappingAttempt, setMappingAttempt] = useState(0);

  useEffect(() => {
    if (!baseId || !pointBId) return undefined;
    const controller = new AbortController();
    setMapping({ key: reportKey, status: "loading", pairs: null });
    fetchMappings(baseId, pointBId, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) {
          setMapping({
            key: reportKey,
            status: "ready",
            pairs: Array.isArray(rows) ? rows : [],
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMapping({ key: reportKey, status: "error", pairs: null });
        }
      });
    return () => controller.abort();
  }, [baseId, pointBId, reportKey, mappingAttempt]);

  const currentMapping = mapping.key === reportKey ? mapping : null;
  const mappingStatus =
    currentMapping?.status === "ready" || currentMapping?.status === "error"
      ? currentMapping.status
      : "loading";
  const pairsForReport =
    currentMapping?.status === "ready" && currentMapping.pairs?.length > 0
      ? currentMapping.pairs
      : EMPTY_PAIRS;
  const report = useMemo(() => {
    if (!history || !data || !baseId || !pointBId) {
      return null;
    }
    return buildManagerReport({
      history,
      dashboard: data,
      baseId,
      pointId: pointBId,
      pairs: pairsForReport,
    });
  }, [
    history,
    data,
    baseId,
    pointBId,
    pairsForReport,
  ]);

  const baseVenue = POINTS.find((item) => item.id === baseId) ?? POINTS[0];
  const pointVenue =
    POINTS.find((item) => item.id === pointBId) ?? POINTS[1] ?? POINTS[0];

  function changePairSide(side, id) {
    if (!onPairChange || !id || id === pair?.[side]) return;
    const other = side === "a" ? "b" : "a";
    if (id === pair?.[other]) {
      onPairChange({ a: pair.b, b: pair.a });
    } else {
      onPairChange({ ...pair, [side]: id });
    }
  }

  return (
    <div className="manager-report">
      <div
        className="report-toolbar"
        role="group"
        aria-label="Пара заведений для сравнения"
      >
        <PointSelect
          label="Заведение А"
          pointId={baseId}
          onPointChange={(id) => changePairSide("a", id)}
        />
        <PointSelect
          label="Заведение Б"
          pointId={pointBId}
          onPointChange={(id) => changePairSide("b", id)}
        />
      </div>
      {dataError ? (
        <section className="admin-error" role="alert">
          <div>
            <h2>Не удалось загрузить данные</h2>
            <p>Проверьте доступность файлов продаж и списаний.</p>
          </div>
          {onRetry && (
            <button type="button" onClick={onRetry}>
              Повторить
            </button>
          )}
        </section>
      ) : !history || !data ? (
        <>
          <h1>Сравнение спроса</h1>
          <p role="status">Загружаем данные отчёта…</p>
        </>
      ) : !report ? (
        <>
          <h1>Сравнение спроса</h1>
          <p>
            Для пары «{baseVenue.name}» и «{pointVenue.name}» нет общих дней с
            данными или данных по одному из заведений. Выберите другие
            заведения.
          </p>
        </>
      ) : (
        <Comparison
          report={report}
          mappingStatus={mappingStatus}
          onRetryMapping={() => setMappingAttempt((value) => value + 1)}
        />
      )}
    </div>
  );
}

export function ManagerReport({
  recommendations,
  pointId,
  onPointChange,
  history,
  data,
  pair,
  onPairChange,
  dataError,
  onRetry,
}) {
  return recommendations ? (
    <Recommendations
      pointId={pointId}
      onPointChange={onPointChange}
      data={data}
      dataError={dataError}
      onRetry={onRetry}
    />
  ) : (
    <ComparisonPanel
      pointId={pointId}
      pair={pair}
      onPairChange={onPairChange}
      history={history}
      data={data}
      dataError={dataError}
      onRetry={onRetry}
    />
  );
}
