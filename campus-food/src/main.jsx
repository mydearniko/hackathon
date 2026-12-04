import React, { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  BadgePercent,
  Utensils,
  Info,
  MousePointer2,
  SlidersHorizontal,
  Clock3,
  ChevronDown,
  Play,
  Pause,
  Map as MapIcon,
  MapPin,
  X,
} from "lucide-react";
import {
  STATUS,
  POINTS,
  START,
  END,
  STEP,
  clock,
  fetchHistory,
  fetchMenus,
  firstPeak,
} from "./load.js";
import {
  arrivalMinutes,
  forecastRows,
  recommendation,
  rowsFor,
} from "./forecast.js";
import { fetchSaleData, saleOffers, salePrice } from "./smart-sale.js";
import { useSaleEnabled } from "./sale-settings.js";
import { log, installLogging } from "./logger.js";
import { CampusMap, walkingRoutes } from "./map.jsx";
import { lunchLagWarmth } from "./map-lag.js";
import { formatRouteDistance } from "./sort.js";
import { Places } from "./Places.jsx";
import { VenueStatus } from "./venue-status.jsx";
import { VenueIcon } from "./venue-icon.jsx";
import { SiteHeader } from "./brand.jsx";
import EntryScreen from "./entry.jsx";
const AdminDashboard = lazy(() => import("./admin.jsx"));
import "@fontsource-variable/inter/wght.css";
import "./style.css";


// 14:30 — после обеденного пика: к этому времени уже видна умная распродажа остатков.
const INITIAL_MINUTE = 14 * 60 + 30;
const DEMO_STEP_MS = 650;
const DEMO_PEAK_STEP_MS = 1700;
const timelineOffset = (minute) => `${((minute - START) / (END - START)) * 100}%`;
const minutes = Array.from(
  { length: (END - START) / STEP + 1 },
  (_, i) => START + i * STEP,
);
const dateLabel = (day) =>
  new Date(day + "T12:00:00+04:00").toLocaleDateString("ru-RU", {
    timeZone: "Europe/Saratov",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
const rubles = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 0,
});

function VenueMenu({ selection, preview, mapHeading, onClose, route, pickingOrigin, menus, menuError, arrival, offers = [] }) {
  const panelRef = useRef(null);
  const mode = preview?.mode;
  const pinned = Boolean(mode) && mode !== "hover" && mode !== "focus";
  useLayoutEffect(() => {
    if (preview?.mode === "list") {
      if (window.matchMedia("(max-width: 700px)").matches) {
        mapHeading.current?.scrollIntoView({ block: "start" });
        mapHeading.current?.focus({ preventScroll: true });
        return;
      }
      panelRef.current?.scrollIntoView({ block: "nearest" });
    }
    if (preview?.mode === "keyboard" || preview?.mode === "list")
      panelRef.current?.focus({ preventScroll: true });
  }, [preview, mapHeading]);
  const place = selection?.place;
  const venueLabel = place ? "Альтернатива" : selection?.type;
  const dishes = selection && !place ? menus?.[selection.id] : null;
  const offersByDish = new Map(offers.map((offer) => [offer.dish, offer]));
  // Блюда со скидкой показываем первыми: распродажа должна быть видна сразу.
  const orderedDishes = dishes && offers.length
    ? [...dishes].sort(
        (a, b) => Number(offersByDish.has(b.name)) - Number(offersByDish.has(a.name)),
      )
    : dishes;
  return (
    <aside
      id="venue-menu"
      className={
        "venue-menu" +
        (selection ? " is-open" : "") +
        (pinned ? " is-pinned" : "")
      }
      ref={panelRef}
      tabIndex={pinned ? -1 : undefined}
      aria-labelledby="venue-menu-title"
    >
      <header className="venue-menu-header">
        <span className="venue-menu-icon">
          <VenueIcon venue={place ?? selection} size={22} />
        </span>
        <div>
          {venueLabel && (
            <p className="venue-eyebrow">
              {selection.inUniversityBuilding ? `СГТУ · ${venueLabel}` : venueLabel}
            </p>
          )}
          <h3 id="venue-menu-title">{selection?.name ?? "О заведении"}</h3>
        </div>
        {pinned && (
          <button
            type="button"
            className="venue-menu-close"
            aria-label="Закрыть сведения о точке"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </header>
      {selection && (
        <p className="venue-walking-distance">
          {route
            ? formatRouteDistance(route)
            : pickingOrigin
              ? "Укажите новое место на карте."
              : "Сначала поставьте метку «Я здесь», затем выберите заведение."}
        </p>
      )}
      {!selection ? (
        <div className="venue-menu-empty">
          <MousePointer2 size={19} aria-hidden="true" />
          <p>Выберите метку на карте, чтобы посмотреть меню и подробности.</p>
        </div>
      ) : place ? (
        <section className="venue-menu-card" aria-label="Сведения о заведении">
          {pinned && !route && (
            <p>≈ {Math.round(place.distance / 10) * 10} м от СГТУ по прямой</p>
          )}
          <p>Для этой точки нет данных о загрузке и меню.</p>
          {pinned && (
            <a
              className="venue-map-link"
              href={place.url}
              target="_blank"
              rel="noreferrer"
            >
              Открыть на карте <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          )}
        </section>
      ) : (
        <>
          {pinned && <VenueStatus point={selection} demo arrival={arrival} />}
          <dl className="venue-facts">
            {[
              [Clock3, "Часы работы", selection.hours],
              [MapPin, "Адрес", selection.address],
              [Utensils, "Особенности", selection.features],
            ].map(
              ([FactIcon, title, value]) =>
                value && (
                  <div key={title}>
                    <dt>
                      <FactIcon size={15} aria-hidden="true" />
                      {title}
                    </dt>
                    <dd>{value}</dd>
                  </div>
                ),
            )}
          </dl>
          <section className="venue-menu-card" aria-labelledby="venue-dishes-title">
            <div className="venue-menu-subhead">
              <h4 id="venue-dishes-title">Меню</h4>
            </div>
            {offers.length > 0 && (
              <p className="venue-sale-note">
                <BadgePercent size={14} aria-hidden="true" />
                Умная распродажа до {clock(offers[0].closingMinute)}: скидки на блюда, которые иначе спишут.
              </p>
            )}
            {orderedDishes?.length ? (
              <ul className="venue-dishes">
                {orderedDishes.map(({ name, price }) => {
                  const offer = offersByDish.get(name);
                  const discounted = offer ? salePrice(price, offer.discount) : null;
                  return (
                    <li key={name} className={offer ? "is-sale" : undefined}>
                      <span>{name}</span>
                      {offer ? (
                        <span className="venue-dish-price">
                          <s>{rubles.format(price)}</s>
                          <strong>{rubles.format(discounted)}</strong>
                          <span className="venue-sale-badge">−{offer.discount}%</span>
                        </span>
                      ) : (
                        <strong>{rubles.format(price)}</strong>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>
                {menuError
                  ? "Не удалось загрузить меню."
                  : menus
                    ? "Для этой точки нет меню."
                    : "Загружаем меню…"}
              </p>
            )}
          </section>
        </>
      )}
    </aside>
  );
}
function Timeline({ history, day, minute, playhead, change }) {
  const values = useMemo(
    () =>
      minutes.map((t) =>
        rowsFor(history, day, t).reduce(
          (sum, p) => (p.count === null ? sum : (sum ?? 0) + p.count),
          null,
        ),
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
            style={{ height: n === null || n === 0 ? 0 : 6 + (n / max) * 86 + "%" }}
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
  open,
  onToggle,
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
}) {
  const archiveDates = Object.keys(history?.days ?? {}).sort();
  const ready = Boolean(history && day);
  const triggerRef = useRef(null);
  return (
    <div
      className="demo-menu"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        onToggle();
        triggerRef.current?.focus({ preventScroll: true });
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="demo-trigger"
        aria-expanded={open}
        aria-controls="demo-controls"
        onClick={onToggle}
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        Демо
      </button>
      <div className="demo-slot">
        <section
          id="demo-controls"
          className="panel demo-panel"
          aria-label="Демонстрационный режим"
          hidden={!open}
        >
          <div className="demo-content">
            {ready ? (
              <>
                <div className="inputs">
                  <label>
                    Дата
                    <div className="select-box">
                      <select
                        aria-label="Дата"
                        value={day}
                        onChange={(e) => setDay(e.target.value)}
                      >
                        <optgroup label="Архив">
                          {archiveDates.map((v) => (
                            <option key={v} value={v}>
                              {dateLabel(v)}
                            </option>
                          ))}
                        </optgroup>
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
                <div className="demo-chart">
                  <div className="chart-label">
                    <span>Поток чеков</span>
                    <span>Сумма по точкам с данными</span>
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
                      <select
                        value={speed}
                        onChange={(e) => setSpeed(Number(e.target.value))}
                      >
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
                </div>
              </>
            ) : (
              <p className="step" role="status">
                {error ? (
                  <>
                    <Info size={14} aria-hidden="true" />
                    Не удалось загрузить исторические данные. Обновите страницу.
                  </>
                ) : (
                  <>
                    <Clock3 size={14} aria-hidden="true" />
                    Загружаем исторические данные…
                  </>
                )}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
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
function App({ onRoleChange }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(false);
  const [day, setDay] = useState("2026-11-20");
  const [minute, setMinute] = useState(INITIAL_MINUTE);
  const [speed, setSpeed] = useState(1);
  const [demoMode, setDemoMode] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [preview, setPreview] = useState(null);
  const [origin, setOrigin] = useState(null);
  const [menus, setMenus] = useState(null);
  const [menuError, setMenuError] = useState(false);
  const [saleData, setSaleData] = useState(null);
  const [saleEnabled] = useSaleEnabled();
  const [pickingOrigin, setPickingOrigin] = useState(false);
  const demoPosition = useRef(INITIAL_MINUTE);
  const playhead = useRef(null);
  const mapHeading = useRef(null);
  const ready = Boolean(history && day);
  useEffect(() => {
    if (history) return;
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
  }, [history]);
  useEffect(() => {
    const controller = new AbortController();
    fetchMenus(controller.signal)
      .then(setMenus)
      .catch(() => {
        if (!controller.signal.aborted) setMenuError(true);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetchSaleData(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSaleData(result);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const peak = useMemo(() => firstPeak(history, day, rowsFor), [history, day]);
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
  function play() {
    if (!ready || !demoMode) return;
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
  function toggleDemo() {
    if (demoMode && playing) play();
    setDemoMode(!demoMode);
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
  function dismissPreview() {
    if (preview?.mode === "list") {
      if (!origin) setPickingOrigin(false);
      preview.trigger.focus();
    }
    if (preview?.mode === "keyboard")
      preview.trigger.focus({ preventScroll: true });
    setPreview(null);
  }
  const rows = useMemo(
    () => rowsFor(history, day, minute),
    [history, day, minute],
  );
  const lagWarmth = useMemo(() => lunchLagWarmth(history, day, minute), [history, day, minute]);
  const offersByPoint = useMemo(() => {
    if (!saleData || !saleEnabled) return {};
    return Object.fromEntries(
      POINTS.map(({ id }) => [id, saleOffers(saleData, id, day, minute)]),
    );
  }, [saleData, saleEnabled, day, minute]);
  const routes = useMemo(() => walkingRoutes(origin), [origin]);
  const arrival = useMemo(() => {
    const result = {};
    for (const point of rows) {
      const walkMinutes = arrivalMinutes(routes[point.id]);
      const at = minute + walkMinutes;
      const forecast = forecastRows(history, day, at).find(
        (row) => row.id === point.id,
      );
      result[point.id] = {
        ...forecast,
        minute: at,
        walkMinutes,
        estimated: !routes[point.id],
        recommendation: recommendation(point.status, forecast?.status),
      };
    }
    return result;
  }, [history, day, minute, rows, routes]);
  const detailed =
    preview && preview.mode !== "hover" && preview.mode !== "focus";
  const selection = !detailed
    ? undefined
    : preview.place
      ? { id: preview.id, name: preview.place.name, place: preview.place }
      : rows.find((row) => row.id === preview.id);
  const route = !pickingOrigin && selection ? routes[selection.id] : undefined;
  function placeOrigin(coordinates) {
    setOrigin(coordinates);
    if (!coordinates || preview?.mode !== "list") setPreview(null);
    setPickingOrigin(false);
  }
  function selectFromList(id, trigger) {
    setPickingOrigin(!origin);
    setPreview({ id, mode: "list", trigger });
  }
  return (
    <>
      <SiteHeader
        onRoleChange={onRoleChange}
        demo={
          <DemoPanel
            open={demoMode}
            onToggle={toggleDemo}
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
          />
        }
      />
      <main className="wrap" id="overview">
      <section
        className={"map-panel panel" + (preview?.mode === "list" ? " map-panel--list-selection" : "")}
        aria-labelledby="map-title"
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !preview) return;
          event.preventDefault();
          dismissPreview();
        }}
      >
        <div className="map-heading">
          <div className="section-title">
            <MapIcon size={21} aria-hidden="true" />
            <h1 id="map-title" ref={mapHeading} tabIndex={-1}>Места поблизости</h1>
          </div>
          {ready && (
            <p className="map-snapshot">
              <time dateTime={day + "T" + clock(minute) + ":00+04:00"}>
                {dateLabel(day)}, {clock(minute)}
              </time>
            </p>
          )}
        </div>
        <div className="map-menu-layout">
          <div className="map-column">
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
            <CampusMap
              rows={rows}
              lagWarmth={lagWarmth}
              demo
              preview={preview}
              setPreview={setPreview}
              origin={origin}
              onPlaceOrigin={placeOrigin}
              pickingOrigin={pickingOrigin}
              setPickingOrigin={setPickingOrigin}
              routes={routes}
              route={route}
              arrival={arrival}
            />
          </div>
          <VenueMenu
            selection={selection}
            preview={preview}
            mapHeading={mapHeading}
            onClose={dismissPreview}
            route={route}
            pickingOrigin={pickingOrigin}
            arrival={selection ? arrival[selection.id] : null}
            menus={menus}
            menuError={menuError}
            offers={selection && !selection.place ? offersByPoint[selection.id] ?? [] : []}
          />
        </div>
      </section>
      <Places
        rows={rows}
        menus={menus}
        averageChecks={history?.averageChecks}
        budgetLoading={!history && !error}
        selectedId={selection?.id}
        routes={routes}
        origin={origin}
        onSelect={selectFromList}
        offersByPoint={offersByPoint}
      />
    </main>
    </>
  );
}
function routeFromHash() {
  const route = window.location.hash.replace(/^#\/?/, "");
  if (route === "student") return { role: "student" };
  const admin = /^admin\/([^/]+)$/.exec(route);
  if (admin && POINTS.some(({ id }) => id === admin[1])) return { role: "admin", point: admin[1] };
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
  const role = route?.role ?? "entry";
  if (role === "student") {
    return (
      <div key={role} className="app-shell app-shell--student">
        <App onRoleChange={() => navigate("#/")} />
      </div>
    );
  }
  return (
    <div key={role} className={`app-shell app-shell--${role}`}>
      <SiteHeader onRoleChange={route ? () => navigate("#/") : undefined} />
      {role === "entry" && <EntryScreen onEnter={navigate} />}
      {role === "admin" && (
        <Suspense fallback={<main className="admin-loading" role="status">Загрузка кабинета…</main>}>
          <AdminDashboard
            pointId={route.point}
            onPointChange={(point) => navigate("#/admin/" + point)}
          />
        </Suspense>
      )}
    </div>
  );
}

installLogging();
createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <Root />
  </ErrorBoundary>,
);
