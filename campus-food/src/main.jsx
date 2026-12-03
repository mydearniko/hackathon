import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Utensils,
  UtensilsCrossed,
  Coffee,
  Sandwich,
  MapPin,
  Info,
  CalendarDays,
  ChevronDown,
  Play,
  Pause,
  X,
  University,
} from "lucide-react";
import {
  STATUS,
  START,
  END,
  STEP,
  clock,
  evaluate,
  fetchHistory,
  firstPeak,
} from "./load.js";
import { useLive } from "./useLive.js";
import { CampusMap, geo, nearbyPlaces } from "./map.jsx";
import "@fontsource-variable/inter/wght.css";
import "./style.css";

const icons = { canteen: UtensilsCrossed, entrance: Sandwich, coffee: Coffee };
const api = import.meta.env.VITE_LIVE_API_URL?.trim();
const minutes = Array.from(
  { length: (END - START) / STEP + 1 },
  (_, i) => START + i * STEP,
);
const dateLabel = (day) =>
  new Date(day + "T12:00:00+04:00")
    .toLocaleDateString("ru-RU", {
      timeZone: "Europe/Saratov",
      day: "numeric",
      month: "long",
      year: "numeric",
    })
    .replace(/\s*г\.$/, "");
function Badge({ status }) {
  return (
    <span className={"badge " + status}>
      <i />
      {STATUS[status]}
    </span>
  );
}

function Timeline({ history, day, minute, change }) {
  const values = useMemo(
    () =>
      minutes.map((t) => {
        const observed = evaluate(history, day, t).filter((p) => p.count != null);
        return {
          count: observed.reduce((sum, p) => sum + p.count, 0),
          coverage: observed.length,
        };
      }),
    [history, day],
  );
  const max = Math.max(1, ...values.map((v) => v.count));
  const selected = values[minutes.indexOf(minute)];
  const coverageLabel =
    selected.coverage === 3 ? "По всему кампусу" :
      selected.coverage ? `Данные по точкам: ${selected.coverage} из 3` : "Нет данных";
  return (
    <div className="timeline">
      <div className="reading">
        <div>
          <strong>Чеки за 15 минут</strong>
          <small>{coverageLabel}</small>
        </div>
        <span className="reading-count">{selected.coverage ? selected.count : "—"}</span>
      </div>
      <div className="plot">
        <div className="bars" aria-hidden="true">
          {values.map(({ count, coverage }, i) => (
            <i
              key={minutes[i]}
              style={{ height: coverage ? 4 + (count / max) * 96 + "%" : 0 }}
              className={minutes[i] === minute ? "selected" : ""}
            />
          ))}
        </div>
        <input
          type="range"
          min={START}
          max={END}
          step={STEP}
          value={minute}
          aria-label="Время на шкале загрузки"
          aria-valuetext={clock(minute)}
          onChange={(e) => change(Number(e.target.value))}
        />
      </div>
      <div className="ticks">
        <span>{clock(START)}</span>
        <span>Выбрано {clock(minute)}</span>
        <span>{clock(END)}</span>
      </div>
    </div>
  );
}
function DemoPanel({
  history,
  day,
  minute,
  setDay,
  setMinute,
  onPlay,
  playing,
  paused,
  error,
}) {
  const dates = Object.keys(history?.days ?? {}).sort();
  return (
    <aside className="panel demo-panel" id="demo-panel" aria-labelledby="archive-title">
      <div className="archive-heading">
        <h2 id="archive-title">Архив загрузки</h2>
        <p>Демо по историческим данным</p>
      </div>
      <div className="inputs">
        <label>
          Дата
          <div className="select-box">
            <select
              aria-label="Дата"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            >
              {dates.map((v) => (
                <option key={v} value={v}>
                  {dateLabel(v)}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </div>
        </label>
        <label>
          Время
          <div className="select-box">
            <select
              aria-label="Время"
              value={minute}
              onChange={(e) => setMinute(+e.target.value)}
            >
              {minutes.map((v) => (
                <option key={v} value={v}>
                  {clock(v)}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </div>
        </label>
      </div>
      <Timeline
        history={history}
        day={day}
        minute={minute}
        change={setMinute}
      />
      <button className="play" disabled={!history} onClick={onPlay}>
        {playing ? (
          <Pause size={16} aria-hidden="true" />
        ) : (
          <Play size={16} aria-hidden="true" />
        )}
        {playing
          ? "Пауза"
          : paused
            ? "Продолжить воспроизведение"
            : "Воспроизвести обеденный пик"}
      </button>
      <p className="step">
        {error
          ? "Не удалось загрузить архив"
          : !history
            ? "Загружаем чеки…"
            : "Шаг воспроизведения — 5 минут"}
      </p>
    </aside>
  );
}
function Card({ point, history, day, minute, show, live, selected }) {
  const Icon = icons[point.id];
  const series = live
    ? []
    : Array.from(
        { length: 12 },
        (_, i) =>
          evaluate(history, day, minute - (11 - i) * 5).find(
            (p) => p.id === point.id,
          )?.count,
      );
  const max = Math.max(1, ...series.map((v) => v ?? 0));
  return (
    <button
      className="place panel"
      onClick={() => show(point.id)}
      aria-pressed={selected}
      aria-label={
        `${point.name}. ${STATUS[point.status]}. Чеки за 15 минут: ${point.count ?? "нет данных"}. Показать на карте`
      }
    >
      <div className="place-top">
        <span className="food-icon">
          <Icon size={18} aria-hidden="true" />
        </span>
        <div>
          <h3>{point.name}</h3>
          <span className="place-type">{point.type}</span>
        </div>
        <MapPin className="card-pin" size={16} aria-hidden="true" />
      </div>
      <Badge status={point.status} />
      <div className="card-foot">
        <span>Чеки за 15 минут <strong>{point.count ?? "—"}</strong></span>
        {!live && (
          <div
            className="mini-bars"
            title="Динамика чеков за последний час"
            aria-hidden="true"
          >
            {series.map((n, i) => (
              <i
                key={i}
                style={{
                  height: n == null ? "1px" : 3 + (n / max) * 16 + "px",
                  opacity: n == null ? 0.18 : 1,
                }}
              />
            ))}
          </div>
        )}
      </div>
    </button>
  );
}
function Nearby() {
  const places = nearbyPlaces();
  return (
    <section className="nearby panel" aria-label="Где поесть рядом">
      <div className="near-title">
        <h2>Где поесть рядом</h2>
        <p>В выбранное время высокая загрузка во всех трёх точках.</p>
      </div>
      <div className="near-list">
        {places.map((p) => (
          <div key={p.name}>
            <strong>{p.name}</strong>
            <span>
              ≈ {Math.round(p.distance / 10) * 10} м от кампуса по прямой
            </span>
            <a href={p.url} target="_blank" rel="noreferrer">
              Открыть на карте
            </a>
          </div>
        ))}
      </div>
      {!places.length && (
        <a href={geo.searchUrl} target="_blank" rel="noreferrer">
          Найти еду рядом с кампусом
        </a>
      )}
    </section>
  );
}
function App() {
  const [history, setHistory] = useState(null),
    [error, setError] = useState(false);
  const [day, setDay] = useState("2026-11-20"),
    [minute, setMinute] = useState(725);
  const [playing, setPlaying] = useState(false),
    [paused, setPaused] = useState(false);
  const [focus, setFocus] = useState(null);
  const [selectedPoint, setSelectedPoint] = useState(null);
  const help = useRef(null),
    mapSection = useRef(null);
  const live = useLive(api);
  useEffect(() => {
    if (api) return;
    const controller = new AbortController();
    fetchHistory(controller.signal)
      .then((h) => {
        if (!Object.keys(h.days).length) throw new Error("Пустой архив");
        setHistory(h);
        setDay((d) => (h.days[d] ? d : Object.keys(h.days).sort()[0]));
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, []);
  const peak = useMemo(() => firstPeak(history, day), [history, day]);
  const peakEnd = Math.min(END, (peak ?? END) + 15);
  useEffect(() => {
    if (!playing) return;
    if (minute >= peakEnd) {
      setPlaying(false);
      setPaused(false);
      return;
    }
    const timer = setTimeout(
      () => setMinute((t) => Math.min(peakEnd, t + STEP)),
      1800,
    );
    return () => clearTimeout(timer);
  }, [playing, minute, peakEnd]);
  function play() {
    if (playing) {
      setPlaying(false);
      setPaused(true);
      return;
    }
    if (!paused) setMinute(peak == null ? START : Math.max(START, peak - 10));
    setPlaying(true);
    setPaused(false);
  }
  function select(setter, value) {
    setPlaying(false);
    setPaused(false);
    setter(value);
  }
  function show(id) {
    setFocus({ id });
    mapSection.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "center",
    });
  }
  const rows = api ? live.rows : evaluate(history, day, minute);
  return (
    <>
      <header className="top">
        <div className="wrap header-inner">
          <a className="brand" href="#overview" aria-label="Кампус Еда, обзор">
            <span className="logo">
              <Utensils size={18} aria-hidden="true" />
            </span>
            Кампус<span className="brand-light">Еда</span>
          </a>
          <nav aria-label="Разделы">
            <a className="active" href="#overview">
              Обзор кампуса
            </a>
            <button onClick={() => help.current?.showModal()}>
              О сервисе
            </button>
          </nav>
          <span className="city">
            <MapPin size={16} />
            Саратов
          </span>
        </div>
      </header>
      <main className="wrap" id="overview">
        <div className="page-intro">
          <div>
            <h1>Где поесть в СГТУ</h1>
            <p>Сравните загрузку столовой и кафе на карте кампуса</p>
          </div>
          {api ? <span className="snapshot">Данные касс</span> : (
            <a className="snapshot" href="#demo-panel">
              <CalendarDays size={16} aria-hidden="true" />
              <span>Архив · {dateLabel(day)} · {clock(minute)}</span>
            </a>
          )}
        </div>
        <div className="dashboard">
          <section
            className="map-panel panel"
            ref={mapSection}
            aria-label="Карта кампуса"
          >
            <div className="map-heading">
              <h2>Карта кампуса</h2>
              <span className="approx">
                <Info size={16} aria-hidden="true" />
                Расположение примерное
              </span>
            </div>
            <CampusMap
              rows={rows}
              focus={focus}
              demo={!api}
              onSelect={setSelectedPoint}
            />
            <div className="legend" aria-label="Условные обозначения">
              {Object.entries(STATUS).map(([key, v]) => (
                <span className={key} key={key}>
                  <i />
                  {v}
                </span>
              ))}
            </div>
          </section>
          {api ? (
            <aside className="panel live-panel">
              <h2>Живые данные</h2>
              <p>Обновление каждые 30 секунд</p>
              <p>
                {live.failed
                  ? "Источник временно недоступен."
                  : "Время наблюдения указано на метках."}
              </p>
            </aside>
          ) : (
            <DemoPanel
              history={history}
              day={day}
              minute={minute}
              setDay={(v) => select(setDay, v)}
              setMinute={(v) => select(setMinute, v)}
              onPlay={play}
              playing={playing}
              paused={paused}
              error={error}
            />
          )}
        </div>
        {rows.every((p) => p.status === "high") && <Nearby />}
        <section className="places">
          <div className="places-heading">
            <h2>Точки питания</h2>
            <span className="metric">Оценка загрузки по чекам</span>
          </div>
          <div className="cards">
            {rows.map((p) => (
              <Card
                point={p}
                history={history}
                day={day}
                minute={minute}
                show={show}
                selected={selectedPoint === p.id}
                live={!!api}
                key={p.id}
              />
            ))}
          </div>
        </section>
      </main>
      <footer className="wrap">
        <span>
          <University size={15} />
          СГТУ имени Гагарина Ю. А.
        </span>
        <span>Время саратовское · UTC+4</span>
      </footer>
      <dialog
        aria-labelledby="about-title"
        ref={help}
        onClick={(e) => {
          if (e.target === help.current) help.current.close();
        }}
      >
        <div className="dialog-head">
          <h2 id="about-title">О сервисе</h2>
          <button aria-label="Закрыть" onClick={() => help.current.close()}>
            <X />
          </button>
        </div>
        <p>
          Карта помогает сравнить столовую и два кафе Саратовского
          государственного технического университета имени Гагарина Ю. А.
        </p>
        <h3>Оценка загрузки по чекам</h3>
        <p>
          В демо каждый чек за последние 15 минут учитывается один раз. Поток
          сравнивается с обычным для этой точки. Серый цвет означает, что для
          выбранного времени данных не хватает.
        </p>
        <p>
          Архив содержит учебные чеки за 9–27 ноября 2026 года. Названия кафе
          учебные, расположение меток примерное.
        </p>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
