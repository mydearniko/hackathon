import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  LocateFixed,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  X,
} from "lucide-react";
import geography from "./data/geography.json";
import { STATUS } from "./load.js";
import { createCampusScene } from "./terrain-scene.js";
import "./map-3d.css";

const glyphs = {
  canteen: '<path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18m12 0V3c-4 3-5 7-5 11h5"/>',
  entrance:
    '<path d="m3 12 7-8a3 3 0 0 1 4 0l7 8v3H3zM4 15l3 2 3-2 4 2 3-2 3 1M3 19h18"/>',
  coffee:
    '<path d="M3 9h13v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM16 10h2a3 3 0 1 1 0 6h-2M6 3l1 3m4-3 1 3"/>',
  alt: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
};
const PIN_HEIGHT = 40;
const EDGE = 8;

function pinGlyph(id) {
  return (
    '<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' +
    (glyphs[id] ?? glyphs.alt) +
    "</svg>"
  );
}
function PointBody({ point, demo }) {
  return (
    <div className="venue-popup">
      <strong>{point.name}</strong>
      <span className={"badge " + point.status}>
        <i />
        {STATUS[point.status]}
      </span>
      <small>
        {point.updated
          ? (demo ? "Время оценки: " : "Наблюдение: ") + point.updated
          : "Время обновления неизвестно"}
      </small>
      {demo && point.lastReceipt && (
        <small>Последний чек: {point.lastReceipt}</small>
      )}
    </div>
  );
}
function AlternativeBody({ place }) {
  return (
    <div className="venue-popup">
      <strong>{place.name}</strong>
      <small>Альтернатива рядом с кампусом</small>
      <small>
        ≈ {Math.round(place.distance / 10) * 10} м от кампуса по прямой
      </small>
      <a href={place.url} target="_blank" rel="noreferrer">
        Открыть на карте
      </a>
    </div>
  );
}

export default function CampusMap3D({
  points,
  alternatives,
  alternativesActive,
  focus,
  demo,
  selectedId,
  onSelect,
  onFail,
}) {
  const hostRef = useRef(null),
    canvasRef = useRef(null),
    popupRef = useRef(null),
    pinsRef = useRef(new Map()),
    sceneRef = useRef(null),
    failRef = useRef(onFail),
    dead = useRef(false),
    frame = useRef(0),
    activeItemsRef = useRef([]),
    pinItemsRef = useRef([]),
    popupItemRef = useRef(null),
    popupIdRef = useRef(null),
    pointers = useRef(new Map()),
    drag = useRef(null),
    pinch = useRef(null);
  const [ready, setReady] = useState(false),
    [popupId, setPopupId] = useState(null),
    [popupVisible, setPopupVisible] = useState(false),
    [retainedPopup, setRetainedPopup] = useState(null);
  failRef.current = onFail;
  popupIdRef.current = popupId;

  const pointItems = useMemo(
    () =>
      points.map((p) => ({
        key: p.id,
        coords: geography.points[p.id],
        alt: false,
        point: p,
      })),
    [points],
  );
  const alternativeItems = useMemo(
    () =>
      alternatives.map((p) => ({
        key: "alt:" + p.name,
        coords: p.coordinates,
        alt: true,
        place: p,
      })),
    [alternatives],
  );
  const altActive = alternativesActive;
  const pinItems = useMemo(
    () => [...pointItems, ...alternativeItems],
    [pointItems, alternativeItems],
  );
  const activeItems = altActive ? pinItems : pointItems;
  const popupItem = popupId
    ? activeItems.find((item) => item.key === popupId)
    : null;
  activeItemsRef.current = activeItems;
  pinItemsRef.current = pinItems;
  popupItemRef.current = popupItem;

  const placePopup = useCallback((scene, width, height) => {
    const el = popupRef.current,
      id = popupIdRef.current;
    if (!el || !id) return;
    const item = activeItemsRef.current.find((v) => v.key === id);
    if (!item) return;
    let pt = null;
    try {
      pt = scene.project(item.coords);
    } catch {
      pt = null;
    }
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      el.style.visibility = "hidden";
      return;
    }
    el.style.visibility = "";
    const pw = el.offsetWidth,
      ph = el.offsetHeight;
    const left = Math.max(
      EDGE,
      Math.min(pt.x - pw / 2, width - pw - EDGE),
    );
    let top = pt.y - PIN_HEIGHT - ph - EDGE;
    if (top < EDGE) top = pt.y + EDGE;
    top = Math.max(EDGE, Math.min(top, height - ph - 30));
    el.style.transform = "translate3d(" + left + "px," + top + "px,0)";
  }, []);

  const draw = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene || dead.current) return false;
    let moving = false;
    try {
      moving = scene.advance?.() === true;
      scene.render();
    } catch {
      failRef.current?.();
      return false;
    }
    const host = hostRef.current;
    if (!host) return moving;
    const width = host.clientWidth,
      height = host.clientHeight;
    for (const item of pinItemsRef.current) {
      const el = pinsRef.current.get(item.key);
      if (!el) continue;
      let pt = null;
      try {
        pt = scene.project(item.coords);
      } catch {
        pt = null;
      }
      if (
        !pt ||
        !Number.isFinite(pt.x) ||
        !Number.isFinite(pt.y) ||
        pt.x < -90 ||
        pt.y < -90 ||
        pt.x > width + 90 ||
        pt.y > height + 90
      ) {
        el.style.visibility = "hidden";
        continue;
      }
      el.style.visibility = "";
      const pinX = Math.max(EDGE + 17, Math.min(pt.x, width - EDGE - 17));
      const pinY = Math.max(PIN_HEIGHT + EDGE, Math.min(pt.y, height - EDGE));
      el.style.setProperty("--pin-x", pinX + "px");
      el.style.setProperty("--pin-y", pinY + "px");
      const label = el.querySelector(".pin-label");
      if (label) {
        const half = label.offsetWidth / 2 + 5;
        const shift =
          pinX - half < 4
            ? 4 - (pinX - half)
            : pinX + half > width - 4
              ? width - 4 - (pinX + half)
              : 0;
        el.style.setProperty("--label-shift", shift + "px");
      }
    }
    placePopup(scene, width, height);
    return moving;
  }, [placePopup]);

  const schedule = useCallback(() => {
    if (frame.current || dead.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (draw()) schedule();
    });
  }, [draw]);

  const act = useCallback((fn) => {
    const scene = sceneRef.current;
    if (!scene) return;
    try {
      fn(scene);
    } catch {
      failRef.current?.();
    }
  }, []);

  const motionDuration = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined" || !window.getComputedStyle)
      return 160;
    let raw = "";
    try {
      raw = window
        .getComputedStyle(canvas)
        .getPropertyValue("--motion-ui")
        .trim();
    } catch {
      return 160;
    }
    if (!raw) return 160;
    const value = Number.parseFloat(raw);
    if (!Number.isFinite(value)) return 160;
    let ms = value;
    if (/ms$/i.test(raw)) ms = value;
    else if (/s$/i.test(raw)) ms = value * 1000;
    return Math.max(0, Math.min(170, ms));
  }, []);

  const closePopup = useCallback(() => {
    if (popupItemRef.current) setRetainedPopup(popupItemRef.current);
    setPopupId(null);
    setPopupVisible(false);
  }, []);

  const showPopup = useCallback((key) => {
    if (!activeItemsRef.current.some((item) => item.key === key)) return;
    if (popupIdRef.current === key) return;
    setPopupId(key);
    setPopupVisible(false);
    setRetainedPopup(null);
  }, []);

  // panBy follows drag semantics: positive deltas move the scene content.
  const moveContent = useCallback(
    (dx, dy, animate = false) => {
      if (!dx && !dy) return;
      act((s) =>
        s.panBy(
          dx,
          dy,
          animate
            ? { animate: true, duration: motionDuration() }
            : undefined,
        ),
      );
      schedule();
    },
    [act, schedule, motionDuration],
  );
  const zoom = useCallback(
    (factor, animate = true) => {
      act((s) =>
        s.zoomBy(
          factor,
          animate
            ? { animate: true, duration: motionDuration() }
            : undefined,
        ),
      );
      schedule();
    },
    [act, schedule, motionDuration],
  );
  const rotate = useCallback(
    (degrees, animate = true) => {
      act((s) =>
        s.rotateBy(
          degrees,
          animate
            ? { animate: true, duration: motionDuration() }
            : undefined,
        ),
      );
      schedule();
    },
    [act, schedule, motionDuration],
  );
  const resetView = useCallback(() => {
    act((s) =>
      s.reset(
        activeItemsRef.current.map((v) => v.coords),
        { animate: true, duration: motionDuration() },
      ),
    );
    closePopup();
    schedule();
  }, [act, schedule, motionDuration, closePopup]);

  useEffect(() => {
    const host = hostRef.current,
      canvas = canvasRef.current;
    if (!host || !canvas) return;
    dead.current = false;
    let scene;
    try {
      scene = createCampusScene(canvas);
    } catch {
      failRef.current?.();
      return;
    }
    if (!scene || typeof scene.render !== "function") {
      failRef.current?.();
      return;
    }
    sceneRef.current = scene;
    const fit = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return false;
      try {
        scene.resize(rect.width, rect.height);
        return true;
      } catch {
        failRef.current?.();
        return false;
      }
    };
    fit();
    try {
      scene.reset(activeItemsRef.current.map((v) => v.coords));
    } catch {
      failRef.current?.();
      return;
    }
    setReady(true);
    draw();
    const observer = new ResizeObserver(() => {
      if (fit() && draw()) schedule();
    });
    observer.observe(host);
    return () => {
      dead.current = true;
      observer.disconnect();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      sceneRef.current = null;
      pinsRef.current.clear();
      try {
        scene.cancelMotion?.();
        scene.destroy?.();
      } catch {
        /* the scene may already be gone */
      }
    };
  }, [draw, schedule]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function")
      return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      sceneRef.current?.setReducedMotion?.(query.matches);
      schedule();
    };
    apply();
    if (typeof query.addEventListener === "function")
      query.addEventListener("change", apply);
    else query.addListener?.(apply);
    return () => {
      if (typeof query.removeEventListener === "function")
        query.removeEventListener("change", apply);
      else query.removeListener?.(apply);
    };
  }, [schedule]);

  const previousFraming = useRef({ altActive, demo });
  useEffect(() => {
    const previous = previousFraming.current;
    if (!ready || (previous.altActive === altActive && previous.demo === demo)) return;
    previousFraming.current = { altActive, demo };
    resetView();
  }, [altActive, demo, ready, resetView]);

  useEffect(() => {
    if (!focus || !ready) return;
    const item = activeItemsRef.current.find(
      (v) => !v.alt && v.key === focus.id,
    );
    if (!item) return;
    const host = hostRef.current;
    if (!host) return;
    const width = host.clientWidth,
      height = host.clientHeight;
    const targetX = width / 2,
      targetY = Math.max(110, Math.min(height - 90, height * 0.62));
    act((s) =>
      s.focusOn(item.coords, targetX, targetY, {
        animate: true,
        duration: motionDuration(),
      }),
    );
    showPopup(item.key);
    schedule();
  }, [focus, ready, act, schedule, motionDuration, showPopup]);

  useEffect(() => {
    if (!popupId || popupItem) return;
    setPopupId(null);
    setPopupVisible(false);
    setRetainedPopup(null);
  }, [popupId, popupItem]);

  useLayoutEffect(() => {
    if (!ready || !popupId || !popupItem) return;
    const scene = sceneRef.current,
      host = hostRef.current;
    if (!scene || !host) return;
    placePopup(scene, host.clientWidth, host.clientHeight);
  }, [ready, popupId, popupItem, placePopup]);

  useEffect(() => {
    if (!ready || !popupId || !popupItem) return;
    if (popupIdRef.current !== popupId) return;
    setPopupVisible(true);
  }, [ready, popupId, popupItem]);

  useEffect(() => {
    schedule();
  }, [pinItems, schedule]);

  function pointerStart(event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const canvas = event.currentTarget;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is optional */
    }
    sceneRef.current?.cancelMotion?.();
    if (pointers.current.size === 1) {
      drag.current = { x: event.clientX, y: event.clientY };
      pinch.current = null;
      canvas.classList.add("is-dragging");
      closePopup();
      canvas.focus({ preventScroll: true });
    } else {
      drag.current = null;
      pinch.current = null;
    }
  }
  function pointerMove(event) {
    const tracked = pointers.current.get(event.pointerId);
    if (!tracked) return;
    tracked.x = event.clientX;
    tracked.y = event.clientY;
    if (pointers.current.size > 1) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const prev = pinch.current;
      pinch.current = { distance, mid };
      if (!prev || prev.distance < 1) return;
      const ratio = Math.min(2, Math.max(0.5, distance / prev.distance));
      if (Math.abs(ratio - 1) > 0.01) act((s) => s.zoomBy(ratio));
      moveContent(mid.x - prev.mid.x, mid.y - prev.mid.y);
      schedule();
      return;
    }
    const last = drag.current;
    if (!last) return;
    const dx = event.clientX - last.x,
      dy = event.clientY - last.y;
    if (!dx && !dy) return;
    last.x = event.clientX;
    last.y = event.clientY;
    moveContent(dx, dy);
  }
  function pointerEnd(event) {
    pointers.current.delete(event.pointerId);
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      /* already released */
    }
    if (pointers.current.size < 2) pinch.current = null;
    if (!pointers.current.size) {
      drag.current = null;
      event.currentTarget.classList.remove("is-dragging");
    } else {
      const [only] = [...pointers.current.values()];
      drag.current = { x: only.x, y: only.y };
    }
  }
  function keyDown(event) {
    const key = event.key;
    let handled = true;
    if (key === "+" || key === "=" || key === "Add") zoom(1.25);
    else if (key === "-" || key === "_" || key === "Subtract") zoom(0.8);
    else if (key === "ArrowLeft") moveContent(48, 0, true);
    else if (key === "ArrowRight") moveContent(-48, 0, true);
    else if (key === "ArrowUp") moveContent(0, 48, true);
    else if (key === "ArrowDown") moveContent(0, -48, true);
    else if (key === "[") rotate(-15);
    else if (key === "]") rotate(15);
    else if (key === "Home" || key === "0") resetView();
    else if (key === "Escape") closePopup();
    else handled = false;
    if (handled) event.preventDefault();
  }

  const closingPopup =
    popupId === null &&
    retainedPopup &&
    activeItems.some((item) => item.key === retainedPopup.key)
      ? retainedPopup
      : null;
  const shownPopup = popupItem ?? closingPopup;
  const popupShown = !!popupItem && popupVisible;

  return (
    <div ref={hostRef} className="map-3d">
      <canvas
        ref={canvasRef}
        className="map-3d-canvas"
        tabIndex={0}
        role="application"
        aria-label="Интерактивная 3D-карта кампуса. Стрелки — сдвиг, плюс и минус — масштаб, квадратные скобки — поворот, Home — сброс вида."
        onPointerDown={pointerStart}
        onPointerMove={pointerMove}
        onPointerUp={pointerEnd}
        onPointerCancel={pointerEnd}
        onKeyDown={keyDown}
      />
      <div className="map-3d-pins" role="group" aria-label="Метки на 3D-карте">
        {pinItems.map((item) => {
          const label = item.alt ? item.place.name : item.point.name;
          const isActive = !item.alt || altActive;
          return (
            <button
              type="button"
              key={item.key}
              ref={(el) => {
                if (el) pinsRef.current.set(item.key, el);
                else pinsRef.current.delete(item.key);
              }}
              className={"map-3d-pin" + (item.alt ? " is-alt" : "")}
              data-visible={isActive}
              inert={!isActive}
              tabIndex={isActive ? 0 : -1}
              aria-hidden={isActive ? undefined : "true"}
              aria-controls="venue-menu"
              aria-pressed={selectedId === item.key}
              style={{ pointerEvents: isActive ? "auto" : "none" }}
              aria-label={
                item.alt
                  ? label + ", альтернатива рядом с кампусом"
                  : label + ", " + STATUS[item.point.status]
              }
              onClick={
                isActive
                  ? () => {
                      onSelect({
                        id: item.key,
                        name: label,
                        alternative: item.alt,
                      });
                      showPopup(item.key);
                      schedule();
                    }
                  : undefined
              }
            >
              <span
                className={
                  "pin-content" +
                  (item.alt
                    ? " alt pin-alt"
                    : " " + item.point.status + " pin-" + item.point.id)
                }
              >
                <span
                  className="pin-symbol"
                  dangerouslySetInnerHTML={{
                    __html: pinGlyph(item.alt ? "alt" : item.point.id),
                  }}
                />
                <span className="pin-label">{label}</span>
              </span>
            </button>
          );
        })}
      </div>
      {shownPopup && (
        <div
          className="map-3d-popup"
          ref={popupRef}
          data-visible={popupShown ? "true" : "false"}
          role="group"
          aria-hidden={popupShown ? undefined : "true"}
          inert={popupShown ? undefined : true}
          aria-label={
            shownPopup.alt
              ? "Альтернатива рядом с кампусом"
              : "Точка питания"
          }
          onTransitionEnd={(event) => {
            if (
              event.target !== event.currentTarget ||
              event.propertyName !== "opacity"
            )
              return;
            if (popupIdRef.current === null) setRetainedPopup(null);
          }}
        >
          <button
            type="button"
            className="map-3d-close"
            aria-label="Закрыть"
            tabIndex={popupShown ? 0 : -1}
            onClick={closePopup}
          >
            <X size={13} />
          </button>
          {shownPopup.alt ? (
            <AlternativeBody place={shownPopup.place} />
          ) : (
            <PointBody point={shownPopup.point} demo={demo} />
          )}
        </div>
      )}
      <div
        className="map-tools map-tools-3d"
        role="group"
        aria-label="Управление 3D-картой"
      >
        <div>
          <button
            type="button"
            aria-label="Приблизить 3D-карту"
            title="Приблизить"
            onClick={() => zoom(1.25)}
          >
            <Plus size={17} />
          </button>
          <button
            type="button"
            aria-label="Отдалить 3D-карту"
            title="Отдалить"
            onClick={() => zoom(0.8)}
          >
            <Minus size={17} />
          </button>
        </div>
        <div className="map-rotate">
          <button
            type="button"
            aria-label="Повернуть 3D-карту влево"
            title="Повернуть влево"
            onClick={() => rotate(-15)}
          >
            <RotateCcw size={16} />
          </button>
          <button
            type="button"
            aria-label="Повернуть 3D-карту вправо"
            title="Повернуть вправо"
            onClick={() => rotate(15)}
          >
            <RotateCw size={16} />
          </button>
        </div>
        <button
          type="button"
          aria-label="Сбросить вид 3D-карты"
          title="Сбросить вид"
          onClick={resetView}
        >
          <LocateFixed size={17} />
        </button>
      </div>
    </div>
  );
}
