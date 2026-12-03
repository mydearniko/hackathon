import React, { useState } from "react";
import report from "./data/manager-report.json";
import "./manager-report.css";

const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт"];
const number = (v, digits = 1) => v == null ? "—" : v.toLocaleString("ru-RU", { maximumFractionDigits: digits });
const dateLabel = (iso) => iso.split("-").reverse().join(".");
const signed = (v) => (v > 0 ? "+" : "") + number(v, 2);

function Heatmap({ name, matrix, max }) {
  return <section className="report-card">
    <h3>{name}</h3>
    <div className="report-scroll"><table className="heat-grid">
      <caption>Среднее число чеков за час</caption>
      <thead><tr><th>День</th>{report.hours.map(h => <th key={h}>{h}:00</th>)}</tr></thead>
      <tbody>{matrix.map((row, i) => <tr key={i}><th scope="row">{weekdays[i]}</th>
        {row.map((v, j) => <td key={j} style={{ backgroundColor: v == null ? undefined :
          'rgba(57,141,131,' + (.06 + .57 * v / Math.max(1, max)) + ')' }}>{number(v)}</td>)}
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function Rules() {
  const total = report.rules.reduce((sum, r) => sum + r.revenue, 0);
  return <>
    <h1>Рекомендации для управляющего</h1>
    <p>План на {dateLabel(report.rules[0].date)} – {dateLabel(report.rules.at(-1).date)} по средним потокам за тот же день недели.</p>
    <section className="report-card"><h2>План перенаправления</h2>
      <div className="report-scroll"><table><thead><tr>
        {["День", "Интервал", "Действие", "Чеков", "Прирост выручки кафе", "Списания столовой¹"].map(t => <th key={t}>{t}</th>)}
      </tr></thead><tbody>{report.rules.map(r => <tr key={r.date}>
        <th scope="row">{r.weekday} {dateLabel(r.date)}</th><td>{r.window ?? "—"}</td>
        <td>{r.cafe ? r.cafe + " · " + r.dish : "Обычный режим"}</td><td>{r.transfers}</td>
        <td>{number(r.revenue)} ₽</td><td>{number(r.waste)} порц.</td>
      </tr>)}</tbody></table></div>
      <p>Суммарный сценарный прирост выручки принимающих кафе за неделю — <strong>{number(total)} ₽</strong>.</p>
      <p>¹ Базовый прогноз списаний за весь день — среднее по соответствующему дню недели в архиве до перенаправления потока.</p>
    </section>
    <section className="report-card"><h2>Когда применять правило</h2>
      <p>За 15 минут в столовой ожидается от {report.threshold} чеков. Перенаправляем до 20% потока, пока кафе укладывается в свой исторический 80-й процентиль по чекам за интервал. Число переводов округляем вниз.</p>
      <p>Выбираем одно окно в день с наибольшим числом возможных переводов. При равенстве берём более загруженное для столовой окно, затем более раннее. Предлагаем самое продаваемое блюдо из таблицы аналогов для этого кафе и окна.</p>
      <p>Сценарий предполагает покупку одной порции на каждый перевод по средней архивной цене. Итог относится к принимающему кафе. В дни без подходящего окна сохраняется обычный режим.</p>
    </section>
  </>;
}

export function ManagerReport({ recommendations }) {
  const [cafe, setCafe] = useState(Object.keys(report.cafes)[0]);
  const data = report.cafes[cafe];
  const max = Math.max(...Object.values(data.heat).flat(2));
  const maxDelta = Math.max(...data.dishes.map(r => Math.abs(r.delta)), .001);
  return <div className="manager-report">{recommendations ? <Rules /> : <>
    <h1>Столовая и кафе</h1>
    <p>Архив с {dateLabel(report.period[0])} по {dateLabel(report.period[1])}. Сравнение по учебным чекам в местном времени.</p>
    <label className="report-filter">Кафе для сравнения
      <select value={cafe} onChange={e => setCafe(e.target.value)}>
        {Object.keys(report.cafes).map(v => <option key={v}>{v}</option>)}
      </select>
    </label>
    <div className="heat-pair">{Object.entries(data.heat).map(([name, matrix]) =>
      <Heatmap key={name} name={name} matrix={matrix} max={max} />)}</div>
    <section className="report-card"><h2>Лаг пика кафе · {signed(data.medianLag)} мин</h2>
      <p>Медиана по {data.lags.length} дням. Сравниваем первый 15-минутный максимум столовой с началом пика кафе — первой четвертью часа в непрерывной серии вокруг его максимума с потоком от 80% максимального. Знак «+» означает, что кафе достигло пика позже.</p>
      <details><summary>Посмотреть интервалы по дням</summary><div className="report-scroll"><table><thead><tr>
        <th>Дата</th><th>Максимум столовой</th><th>Начало пика кафе</th><th>Лаг, мин</th>
      </tr></thead><tbody>{data.lags.map(v => <tr key={v.date}><td>{dateLabel(v.date)}</td><td>{v.canteen}</td><td>{v.cafe}</td><td>{signed(v.lag)}</td></tr>)}</tbody></table></div></details>
    </section>
    <section className="report-card"><h2>Топ блюд-заместителей</h2>
      <p>Изменение средних продаж аналога за 15 минут при высокой нагрузке столовой относительно остальных интервалов. Порог — {report.threshold} чеков. Сравниваем {data.samples[0]} пиковых и {data.samples[1]} остальных интервалов.</p>
      {data.dishes.map(r => <div className="dish-lift" key={r.source + r.dish}>
        <div><strong>{r.dish}</strong><small>Аналог блюда «{r.source}»</small></div>
        <span className="lift-track" aria-hidden="true"><i style={{width: 50 * Math.abs(r.delta) / maxDelta + "%", [r.delta < 0 ? "right" : "left"]: "50%", background: r.delta < 0 ? "#a66539" : "#398d83"}} /></span>
        <div><strong>{signed(r.delta)} порц.</strong><small>{number(r.other, 2)} → {number(r.high, 2)}</small><small>r = {number(r.r, 2)}</small></div>
      </div>)}
      <p>Коэффициент r показывает корреляцию Пирсона между потоком чеков столовой и количеством проданных порций аналога в кафе. Связь в архиве может объясняться общим обеденным временем. Переход отдельных покупателей между заведениями по чекам установить нельзя.</p>
    </section>
  </>}</div>;
}
