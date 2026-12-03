import React, { useState } from "react";
import report from "./data/manager-report.json";
import "./manager-report.css";

const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт"];
const number = (v, digits = 1) => v == null ? "—" : v.toLocaleString("ru-RU", { maximumFractionDigits: digits });
const dateLabel = (iso) => iso.split("-").reverse().join(".");

function peakTiming(minutes) {
  if (minutes === 0) return "В то же время";
  return `На ${number(Math.abs(minutes))} мин ${minutes < 0 ? "раньше" : "позже"}`;
}

function Heatmap({ name, matrix, max }) {
  return (
    <section className="report-card">
      <h3>{name}</h3>
      <div className="report-scroll">
        <table className="heat-grid">
          <caption>Среднее число чеков за час</caption>
          <thead><tr><th>День</th>{report.hours.map(h => <th key={h}>{h}:00</th>)}</tr></thead>
          <tbody>{matrix.map((row, i) => <tr key={i}><th scope="row">{weekdays[i]}</th>
            {row.map((v, j) => <td key={j} style={{ backgroundColor: v == null ? undefined :
              `rgba(57,141,131,${.06 + .57 * v / Math.max(1, max)})` }}>{number(v)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

function Rules() {
  const planned = report.rules.filter(rule => rule.transfers > 0);
  const total = planned.reduce((sum, rule) => sum + rule.revenue, 0);
  return (
    <>
      <h1>Рекомендации для управляющего</h1>
      <p>Учебный план на {dateLabel(report.rules[0].date)} – {dateLabel(report.rules.at(-1).date)}.</p>
      <section className="report-card">
        <h2>Что делать на неделе</h2>
        <p>Если в столовой 1 корпуса за 15 минут набралось от <strong>{report.threshold} чеков</strong>, предложите гостям указанное блюдо в другом заведении. Сначала убедитесь, что блюдо есть в наличии и заведение может принять гостей.</p>
        <div className="report-scroll"><table>
          <thead><tr>
            {["День и время", "Куда направить и что предложить", "Сколько гостей", "Выручка от этих заказов", "Ожидаемые списания столовой за день"].map(t => <th key={t} scope="col">{t}</th>)}
          </tr></thead>
          <tbody>{report.rules.map(rule => <tr key={rule.date}>
            <th scope="row">{rule.weekday} {dateLabel(rule.date)}{rule.window && <small>{rule.window}</small>}</th>
            <td>{rule.venue ? <><strong>{rule.venue}</strong><small>{rule.dish}</small></> : "Работайте в обычном режиме"}</td>
            <td>{rule.transfers || "—"}</td>
            <td>{rule.transfers ? `${number(rule.revenue)} ₽` : "—"}</td>
            <td>{rule.waste == null ? "—" : `Около ${number(Math.round(rule.waste))} порц.`}</td>
          </tr>)}</tbody>
        </table></div>
        {planned.length > 0 && (
          <p>Если гости закажут по одной предложенной порции, принимающие заведения получат <strong>около {number(total)} ₽ выручки за неделю</strong>.</p>
        )}
        <p>Списания показывают, сколько порций обычно остаётся в столовой в этот день недели при обычной работе.</p>
        <details>
          <summary>Как составлен план</summary>
          <p>По архивным чекам ищем время, когда в столовой много заказов, а другое заведение обычно менее загружено и продаёт похожее блюдо. Предлагаем перевести до 20% заказов столовой и выбираем одно подходящее время в день. Сумму считаем по средним ценам из чеков.</p>
        </details>
      </section>
    </>
  );
}

function DishSales({ data }) {
  if (!data.dishes.length) {
    return <p>В архиве пока нет списка похожих блюд для этого заведения.</p>;
  }
  const maxDelta = Math.max(...data.dishes.map(row => Math.abs(row.delta)), .001);
  return (
    <>
      <p>Средние продажи за 15 минут. В столовой считаем время загруженным, если за этот отрезок было от {report.threshold} чеков.</p>
      <div className="report-scroll">
        <table>
          <thead><tr>
            <th scope="col">Что можно предложить</th>
            <th scope="col">Обычно</th>
            <th scope="col">Когда столовая загружена</th>
            <th scope="col">Разница в порциях</th>
          </tr></thead>
          <tbody>{data.dishes.map(row => (
            <tr key={row.source + row.dish}>
              <th scope="row">{row.dish}<small>В столовой — {row.source.toLowerCase()}</small></th>
              <td>{number(row.other, 2)}</td>
              <td>{number(row.high, 2)}</td>
              <td>
                {row.delta > 0 ? "+" : ""}{number(row.delta, 2)}
                <span className="lift-track" aria-hidden="true">
                  <i style={{
                    width: `${50 * Math.abs(row.delta) / maxDelta}%`,
                    [row.delta < 0 ? "right" : "left"]: "50%",
                    backgroundColor: row.delta < 0 ? "#a66539" : "#398d83",
                  }} />
                </span>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <details>
        <summary>Как сравнивали продажи</summary>
        <p>Сравнили {data.samples[0]} таких отрезков и {data.samples[1]} более спокойных. Продажи могли вырасти и из-за общего обеденного времени.</p>
        <ul className="report-correlations">
          {data.dishes.map(row => <li key={row.source + row.dish}>{row.dish} · корреляция Пирсона {number(row.r, 2)}</li>)}
        </ul>
      </details>
    </>
  );
}

export function ManagerReport({ recommendations }) {
  const [venueId, setVenueId] = useState(Object.keys(report.venues)[0]);
  const data = report.venues[venueId];
  const max = Math.max(...Object.values(data.heat).flat(2));
  return (
    <div className="manager-report">{recommendations ? <Rules /> : (
      <>
        <h1>Сравнение заведений</h1>
        <p>Учебные чеки за {dateLabel(report.period[0])} – {dateLabel(report.period[1])}.</p>
        <label className="report-filter">Сравнить со столовой 1 корпуса
          <select value={venueId} onChange={event => setVenueId(event.target.value)}>
            {Object.entries(report.venues).map(([id, venue]) => (
              <option key={id} value={id}>{venue.name}</option>
            ))}
          </select>
        </label>
        {data.synthetic && <p>У заведения «{data.name}» смоделированные чеки.</p>}
        <section className="report-card">
          <h2>Когда начинается наплыв</h2>
          <p><strong>{peakTiming(data.medianLag)}</strong> по сравнению с самым загруженным временем столовой 1 корпуса. По чекам за {data.lags.length} дней.</p>
          <details>
            <summary>Посмотреть время по дням</summary>
            <div className="report-scroll"><table>
              <thead><tr><th>Дата</th><th>Самое людное время в столовой</th><th>Начало наплыва в выбранной точке</th><th>Разница</th></tr></thead>
              <tbody>{data.lags.map(day => <tr key={day.date}>
                <td>{dateLabel(day.date)}</td><td>{day.canteen}</td><td>{day.cafe}</td><td>{peakTiming(day.lag)}</td>
              </tr>)}</tbody>
            </table></div>
            <p>Считаем чеки по 15 минут. Для столовой берём время с наибольшим числом чеков. Для выбранной точки смотрим, когда её поток впервые достиг 80% от максимума в серии перед пиком. В сводке показываем медиану — середину списка дневных разниц.</p>
          </details>
        </section>
        <h2>Сколько заказов по дням и часам</h2>
        <p>Чем темнее ячейка, тем больше чеков. Цвет можно сравнивать между таблицами.</p>
        <div className="heat-pair">{Object.entries(data.heat).map(([name, matrix]) => (
          <Heatmap key={name} name={name} matrix={matrix} max={max} />
        ))}</div>
        <section className="report-card">
          <h2>Какие блюда берут, когда столовая загружена</h2>
          <DishSales data={data} />
        </section>
      </>
    )}</div>
  );
}
