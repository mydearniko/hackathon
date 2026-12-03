import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Utensils,
  UtensilsCrossed,
  Coffee,
  Sandwich,
  MapPin,
  Info,
  SlidersHorizontal,
  CalendarDays,
  Clock3,
  ChevronDown,
  Play,
  Pause,
  Repeat2,
  ChartNoAxesColumnIncreasing,
  History,
  Map as MapIcon,
  X,
  University,
  Store,
  ChevronRight,
} from "lucide-react";
import {
  STATUS,
  START,
  END,
  STEP,
  clock,
  evaluate,
  fetchHistory,
  fetchMenus,
  firstPeak,
} from "./load.js";
import { useLive } from "./useLive.js";
import { log, installLogging } from "./logger.js";
import { CampusMap, geo, nearbyPlaces } from "./map.jsx";
import "@fontsource-variable/inter/wght.css";
import "./style.css";

const icons = { canteen: UtensilsCrossed, entrance: Sandwich, coffee: Coffee };
const api = import.meta.env.VITE_LIVE_API_URL?.trim();
const INITIAL_MINUTE = 725;
const DEMO_STEP_MS = 650;
const DEMO_PEAK_STEP_MS = 1700;
const timelineOffset = (minute) => `${((minute - START) / (END - START)) * 100}%`;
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
const rubles = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 0,
});

function VenueMenu({ selection, panelRef }) {
  const [menus, setMenus] = useState(null);
  const [error, setError] = useState(false);
  const needsMenu = Boolean(selection && !selection.alternative);
  useEffect(() => {
    if (!needsMenu || menus) return;
    const controller = new AbortController();
    setError(false);
    fetchMenus(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setMenus(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [needsMenu, menus]);

  const dishes = needsMenu ? menus?.[selection.id] : null;
  const Icon = (selection && icons[selection.id]) || Utensils;
  return (
    <aside id="venue-menu" className="venue-menu" ref={panelRef} aria-labelledby="venue-menu-title">
      <div className="section-title">
        <Icon size={20} aria-hidden="true" />
        <h2 id="venue-menu-title">Меню</h2>
      </div>
      <div aria-live="polite">
        {!selection ? (
          <p>Выберите точку на карте или в списке ниже.</p>
        ) : (
          <>
            <h3>{selection.name}</h3>
            {dishes?.length ? (
              <>
                <p>Блюда и цены по архиву учебных чеков.</p>
                <ul className="venue-dishes">
                  {dishes.map(({ name, price }) => (
                    <li key={name}>
                      <span>{name}</span>
                      <strong>{rubles.format(price)}</strong>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>
                {selection.alternative || dishes
                  ? "Для этой точки нет меню."
                  : error
                    ? "Не удалось загрузить меню."
                    : "Загружаем меню…"}
              </p>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

function Badge({ status }) {
  return (
    <span className={"badge " + status}>
      <i />
      {STATUS[status]}
    </span>
  );
}

function Timeline({ history, day, minute, playhead, change }) {
  const values = useMemo(
    () =>
      minutes.map((t) =>
        evaluate(history, day, t).reduce((sum, p) => sum + (p.count ?? 0), 0),
      ),
    [history, day],
  );
  const max = Math.max(1, ...values);
  return (
    <div className="timeline">
      <div className="bars" aria-hidden="true">
        {values.map((n, i) => (
          <i
            key={i}
            style={{ height: 6 + (n / max) * 86 + "%" }}
            className={minutes[i] <= minute ? "past" : ""}
          />
        ))}
      </div>
      <div className="playhead-track" aria-hidden="true">
        <span
          className="playhead"
          ref={playhead}
          style={{ left: timelineOffset(minute) }}
        />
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
      <div className="ticks">
        <span>{clock(START)}</span>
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
  speed,
  setSpeed,
  onPlay,
  playing,
  paused,
  playhead,
  error,
  onClose,
  panelRef,
  headingRef,
}) {
  const dates = Object.keys(history?.days ?? {}).sort();
  const ready = Boolean(history && day);
  return (
    <section
      className="panel demo-panel"
      id="demo-panel"
      ref={panelRef}
      aria-labelledby="demo-title"
    >
      <div className="demo-heading">
        <span className="square">
          <SlidersHorizontal size={20} aria-hidden="true" />
        </span>
        <h2 id="demo-title" ref={headingRef} tabIndex={-1}>
          Демо
        </h2>
        <span className="demo-label">
          <History size={15} aria-hidden="true" />
          Исторические данные
        </span>
        <button type="button" className="demo-close" onClick={onClose}>
          <X size={14} aria-hidden="true" />
          Скрыть демо
        </button>
      </div>
      {ready ? (
        <>
          <div className="inputs">
            <label>
              Дата
              <div className="select-box">
                <CalendarDays aria-hidden="true" />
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
                <Clock3 aria-hidden="true" />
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
          <div className="demo-chart">
            <div className="chart-label">
              <span>Поток чеков</span>
              <span>За день</span>
            </div>
            <Timeline
              history={history}
              day={day}
              minute={minute}
              playhead={playhead}
              change={setMinute}
            />
          </div>
          <div className="demo-playback">
            <label className="demo-speed">
              <span>Скорость</span>
              <div className="select-box">
                <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                  <option value="0.5">0,5×</option>
                  <option value="1">1×</option>
                  <option value="1.5">1,5×</option>
                  <option value="2">2×</option>
                </select>
                <ChevronDown aria-hidden="true" />
              </div>
            </label>
            <button type="button" className="play" onClick={onPlay}>
              <span className="play-icon" aria-hidden="true">
                <Pause
                  className={playing ? "is-on" : ""}
                  size={17}
                  fill="currentColor"
                />
                <Play
                  className={playing ? "" : "is-on"}
                  size={16}
                  fill="currentColor"
                />
              </span>
              {playing
                ? "Пауза"
                : paused
                  ? "Продолжить воспроизведение"
                  : "Запустить демо"}
            </button>
            <p className={playing ? "step loop active" : "step loop"}>
              <Repeat2 size={15} aria-hidden="true" />
              {paused ? "На паузе" : "По кругу"}
              <span aria-hidden="true">·</span>
              <span>
                {clock(START)}–{clock(END)}
              </span>
            </p>
          </div>
        </>
      ) : (
        <p className="step" role="status">
          {error ? (
            <>
              <Info size={14} aria-hidden="true" />
              Не удалось загрузить исторические данные. Закройте демо и
              откройте снова.
            </>
          ) : (
            <>
              <Clock3 size={14} aria-hidden="true" />
              Загружаем исторические данные…
            </>
          )}
        </p>
      )}
    </section>
  );
}
function Card({ point, history, day, minute, show, live }) {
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
      className={"place panel " + point.id}
      onClick={() => show(point.id)}
      aria-label={
        point.name + ", " + STATUS[point.status] + ". Показать на карте"
      }
    >
      <div className="place-top">
        <span className="food-icon">
          <Icon size={23} />
        </span>
        <div>
          <h3>{point.name}</h3>
          <span className="place-type">{point.type}</span>
        </div>
        <ChevronRight className="card-chevron" size={16} />
      </div>
      <Badge status={point.status} />
      <div className="card-foot">
        <span>
          Чеков за 15 мин <b>{point.count ?? "—"}</b>
        </span>
        {!live && (
          <div
            className={"mini-bars " + point.status}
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
        <span className="square">
          <Store />
        </span>
        <div>
          <h2>Где поесть рядом</h2>
          <p>Все три точки кампуса сейчас загружены.</p>
        </div>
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
class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    log.error("Ошибка интерфейса: " + error.message, {
      stack: error.stack,
      componentStack: info.componentStack,
    });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="fatal panel" role="alert">
        <h1>Что-то пошло не так</h1>
        <p>Ошибка записана в журнал. Обновите страницу, чтобы продолжить.</p>
        <button onClick={() => window.location.reload()}>Перезагрузить</button>
      </div>
    );
  }
}
function App() {
  const [mode, setMode] = useState("student");
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(false);
  const [day, setDay] = useState("2026-11-20");
  const [minute, setMinute] = useState(INITIAL_MINUTE);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [focus, setFocus] = useState(null);
  const [selectedPlace, setSelectedPlace] = useState(null);
  const help = useRef(null);
  const mapSection = useRef(null);
  const menuSection = useRef(null);
  const demoPanel = useRef(null);
  const demoHeading = useRef(null);
  const modeToggle = useRef(null);
  const returnFocus = useRef(false);
  const demoPosition = useRef(INITIAL_MINUTE);
  const playhead = useRef(null);
  const live = useLive(api);
  const demoMode = mode === "demo";
  const ready = Boolean(history && day);
  useEffect(() => {
    if (!demoMode || history) return;
    const controller = new AbortController();
    let active = true;
    setError(false);
    fetchHistory(controller.signal)
      .then((h) => {
        if (!active) return;
        const dates = Object.keys(h.days).sort();
        if (!dates.length) throw new Error("Пустой архив");
        setHistory(h);
        setDay((d) => (d && h.days[d] ? d : dates[0]));
      })
      .catch(() => {
        if (active && !controller.signal.aborted) setError(true);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [demoMode, history]);
  useEffect(() => {
    if (!demoMode) return;
    const heading = demoHeading.current;
    if (heading) heading.focus({ preventScroll: true });
    demoPanel.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "start",
    });
  }, [demoMode]);
  useEffect(() => {
    if (demoMode || !returnFocus.current) return;
    returnFocus.current = false;
    modeToggle.current?.focus();
  }, [demoMode]);
  const peak = useMemo(() => firstPeak(history, day), [history, day]);
  useEffect(() => {
    if (!playing || !demoMode || !ready) return;
    const cursor = playhead.current;
    if (!cursor) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let previous = performance.now();
    let frame;
    let shownMinute = Math.floor(demoPosition.current / STEP) * STEP;

    function advance(now) {
      if (!cursor.isConnected) return;
      const current = demoPosition.current;
      const atPeak = peak != null && current >= peak && current < peak + STEP;
      const elapsed = Math.min(100, Math.max(0, now - previous));
      const stepDuration = atPeak ? DEMO_PEAK_STEP_MS : DEMO_STEP_MS;
      let next = current + (elapsed * STEP * speed) / stepDuration;
      // Give the last sample the same screen time as any other five-minute slot.
      if (next >= END + STEP) next = START + next - END - STEP;
      previous = now;
      demoPosition.current = next;

      // The playhead moves each frame; receipts and the map use five-minute samples.
      const sample = Math.floor(next / STEP) * STEP;
      if (!reducedMotion.matches || sample !== shownMinute) {
        cursor.style.left = timelineOffset(
          reducedMotion.matches ? sample : Math.min(next, END),
        );
      }
      if (sample !== shownMinute) {
        shownMinute = sample;
        setMinute(sample);
      }
      frame = requestAnimationFrame(advance);
    }

    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing, demoMode, ready, peak, speed]);
  function toggleDemo() {
    if (demoMode) {
      closeDemo(false);
      return;
    }
    setPlaying(false);
    setError(false);
    demoPosition.current = minute;
    setFocus(null);
    setMode("demo");
  }
  function closeDemo(restoreFocus = true) {
    setPlaying(false);
    setPaused((p) => p || playing);
    demoPosition.current = minute;
    setFocus(null);
    returnFocus.current = restoreFocus;
    setMode("student");
  }
  function play() {
    if (!ready) return;
    if (playing) {
      setPlaying(false);
      setPaused(true);
      demoPosition.current = minute;
      if (playhead.current)
        playhead.current.style.left = timelineOffset(minute);
      return;
    }
    demoPosition.current = minute;
    if (playhead.current) playhead.current.style.left = timelineOffset(minute);
    setPlaying(true);
    setPaused(false);
  }
  function chooseMinute(value) {
    setPlaying(false);
    setPaused(false);
    demoPosition.current = value;
    if (playhead.current) playhead.current.style.left = timelineOffset(value);
    setMinute(value);
  }
  function chooseDay(value) {
    chooseMinute(minute);
    setDay(value);
  }
  function choosePlace(place, fromCard = false) {
    setSelectedPlace(place);
    const stacked = window.matchMedia("(max-width: 700px)").matches;
    const target = stacked ? menuSection.current : fromCard ? mapSection.current : null;
    target?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: stacked ? "nearest" : "center",
    });
  }
  const rows = demoMode ? evaluate(history, day, minute) : live.rows;
  function show(id) {
    const place = rows.find((row) => row.id === id);
    if (!place) return;
    setFocus({ id });
    choosePlace(place, true);
  }
  const allHigh = rows.every((p) => p.status === "high");
  return (
    <>
      <header className="top">
        <div className="wrap header-inner">
          <a className="brand" href="#overview" aria-label="Кампус Еда, обзор">
            <span className="logo">
              <Utensils size={23} />
            </span>
            Кампус<span className="brand-light">Еда</span>
          </a>
          <nav aria-label="Разделы">
            <a className="active" href="#overview">
              <MapIcon size={16} />
              Обзор кампуса
            </a>
            <button type="button" onClick={() => help.current?.showModal()}>
              <Info size={16} />О сервисе
            </button>
          </nav>
          <button
            ref={modeToggle}
            type="button"
            className="mode-toggle"
            aria-expanded={demoMode}
            aria-controls={demoMode ? "demo-panel" : undefined}
            onClick={toggleDemo}
          >
            <History size={16} aria-hidden="true" />
            Демо
          </button>
          <span className="city">
            <MapPin size={16} />
            Саратов
          </span>
        </div>
      </header>
      <main className="wrap" id="overview">
        <section className="hero">
          <div>
            <div className="eyebrow">
              <span />
              САРАТОВ · КАМПУС СГТУ
            </div>
            <h1>
              Где поесть в СГТУ<span className="title-dot">.</span>
            </h1>
            <p>Выберите, где пообедать, по загрузке точек на карте.</p>
          </div>
          <img src={import.meta.env.BASE_URL + "lunch.jpg"} alt="" className="hero-art" />
        </section>
        <div className={"demo-wrap" + (demoMode ? " open" : "")} inert={!demoMode}>
          <div className="demo-clip">
            <DemoPanel
              history={history}
              day={day}
              minute={minute}
              setDay={chooseDay}
              setMinute={chooseMinute}
              speed={speed}
              setSpeed={setSpeed}
              onPlay={play}
              playing={playing}
              paused={paused}
              playhead={playhead}
              error={error}
              onClose={() => closeDemo(true)}
              panelRef={demoPanel}
              headingRef={demoHeading}
            />
          </div>
        </div>
        <section
          className="map-panel panel"
          ref={mapSection}
          aria-label="Карта кампуса"
        >
          <div className="map-heading">
            <div className="section-title">
              <MapIcon size={21} />
              <h2>Карта кампуса</h2>
            </div>
            <span className="approx">
              <Info size={13} />
              Расположение примерное
            </span>
          </div>
          {!demoMode && (!api || live.failed) && (
            <p className="student-status" role="status">
              <Info size={13} aria-hidden="true" />
              {api
                ? "Источник живых данных недоступен. Показаны точки без оценки загрузки."
                : "Живые данные не подключены. Показаны точки без оценки загрузки."}
            </p>
          )}
          <div className="map-menu-layout">
            <div className="map-column">
              <CampusMap
                rows={rows}
                focus={focus}
                demo={demoMode}
                selectedId={selectedPlace?.id}
                onSelect={choosePlace}
              />
              <div className="legend" role="group" aria-label="Условные обозначения">
                {Object.entries(STATUS).map(([key, v]) => (
                  <span className={key} key={key}>
                    <i aria-hidden="true" />
                    {v}
                  </span>
                ))}
              </div>
            </div>
            <VenueMenu selection={selectedPlace} panelRef={menuSection} />
          </div>
        </section>
        <div
          className={"nearby-wrap" + (allHigh ? " open" : "")}
          inert={!allHigh}
          aria-hidden={!allHigh}
        >
          <div className="nearby-clip">
            <Nearby />
          </div>
        </div>
        <section className="places">
          <div className="places-heading">
            <div className="section-title">
              <h2>Точки питания</h2>
              <span className="counter">3</span>
            </div>
            <span className="metric">
              <ChartNoAxesColumnIncreasing size={16} />
              Оценка загрузки по чекам
            </span>
          </div>
          <div className="cards">
            {rows.map((p) => (
              <Card
                point={p}
                history={history}
                day={day}
                minute={minute}
                show={show}
                live={!demoMode || !ready}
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
        ref={help}
        onClick={(e) => {
          if (e.target === help.current) help.current.close();
        }}
      >
        <div className="dialog-head">
          <h2>О сервисе</h2>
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
installLogging();
createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
