import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Utensils,
  UtensilsCrossed,
  Coffee,
  Sandwich,
  Info,
  SlidersHorizontal,
  CalendarDays,
  Clock3,
  ChevronDown,
  Play,
  Pause,
  Repeat2,
  History,
  Map as MapIcon,
  LogOut,
  X,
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
import { CampusMap } from "./map.jsx";
import EntryScreen from "./entry.jsx";
const AdminDashboard = lazy(() => import("./admin.jsx"));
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

function VenueMenu({ selection, panelRef, onClose }) {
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
    <aside
      id="venue-menu"
      className={"venue-menu" + (selection ? " is-open" : "")}
      ref={panelRef}
      aria-labelledby="venue-menu-title"
    >
      <div className="section-title">
        <Icon size={20} aria-hidden="true" />
        <h2 id="venue-menu-title">Меню</h2>
        <button
          type="button"
          className="venue-menu-close"
          aria-label="Закрыть меню"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div aria-live="polite">
        {!selection ? (
          <p>Выберите точку на карте.</p>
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
function App({ onExit }) {
  const [mode, setMode] = useState("student");
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(false);
  const [day, setDay] = useState("2026-11-20");
  const [minute, setMinute] = useState(INITIAL_MINUTE);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState(null);
  const [mapMode, setMapMode] = useState("3d");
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
    setMode("demo");
  }
  function closeDemo(restoreFocus = true) {
    setPlaying(false);
    setPaused((p) => p || playing);
    demoPosition.current = minute;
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
  function choosePlace(place) {
    setSelectedPlace(place);
  }
  const rows = demoMode ? evaluate(history, day, minute) : live.rows;
  return (
    <>
      <main className="wrap" id="overview">
        <section className="hero">
          <div>
            <h1>
              Где поесть в СГТУ<span className="title-dot">.</span>
            </h1>
            <p>Выберите, где пообедать, по загрузке точек на карте.</p>
          </div>
          <div className="hero-side">
            <button
              type="button"
              className="role-exit"
              onClick={onExit}
              aria-label="Сменить роль"
            >
              <LogOut size={14} aria-hidden="true" />
              <span>Сменить роль</span>
            </button>
            <button
              ref={modeToggle}
              type="button"
              role="switch"
              className="mode-toggle"
              aria-checked={demoMode}
              aria-controls="demo-panel"
              onClick={toggleDemo}
            >
              Демо
              <span className="mode-toggle-track" aria-hidden="true" />
            </button>
            <img
              src={import.meta.env.BASE_URL + "logo_small.svg"}
              alt="СГТУ имени Гагарина Ю. А."
              className="hero-art"
            />
          </div>
        </section>
        <div
          className={"demo-wrap" + (demoMode ? " open" : "")}
          inert={!demoMode}
          aria-hidden={!demoMode}
        >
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
          aria-label="Карта кампуса"
        >
          <div className="map-heading">
            <div className="section-title">
              <MapIcon size={21} />
              <h2>Карта кампуса</h2>
            </div>
            <div className="map-heading-actions">
              <span className="approx">
                <Info size={13} />
                Расположение примерное
              </span>
            </div>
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
                demo={demoMode}
                selectedId={selectedPlace?.id}
                onSelect={choosePlace}
                mode={mapMode}
                onModeChange={setMapMode}
              />
              <div
                className="legend"
                role="group"
                aria-label="Условные обозначения"
              >
                {Object.entries(STATUS).map(([key, v]) => (
                  <span className={key} key={key}>
                    <i aria-hidden="true" />
                    {v}
                  </span>
                ))}
              </div>
            </div>
            <VenueMenu
              selection={selectedPlace}
              panelRef={menuSection}
              onClose={() => setSelectedPlace(null)}
            />
          </div>
        </section>
      </main>
    </>
  );
}
function routeFromHash() {
  const route = window.location.hash.replace(/^#\/?/, "");
  if (route === "student") return { role: "student" };
  const admin = /^admin\/(canteen|entrance|coffee)$/.exec(route);
  if (admin) return { role: "admin", point: admin[1] };
  return null;
}

function Root() {
  const [route, setRoute] = useState(routeFromHash);
  useEffect(() => {
    const update = () => setRoute(routeFromHash());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const navigate = (next) => {
    if (window.location.hash === next) {
      setRoute(routeFromHash());
      return;
    }
    window.location.hash = next;
  };
  if (!route) return <EntryScreen onEnter={navigate} />;
  if (route.role === "admin") {
    return (
      <Suspense
        fallback={
          <div style={{ padding: 40, fontSize: 13, color: "#5f6a61" }}>
            Загрузка кабинета…
          </div>
        }
      >
        <AdminDashboard
          pointId={route.point}
          onPointChange={(point) => navigate("#/admin/" + point)}
          onExit={() => navigate("#/")}
        />
      </Suspense>
    );
  }
  return <App onExit={() => navigate("#/")} />;
}

installLogging();
createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <Root />
  </ErrorBoundary>,
);
