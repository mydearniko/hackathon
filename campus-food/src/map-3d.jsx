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
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import geography from "./data/geography.json" with { type: "json" };
import { formatRouteDistance } from "./sort.js";
import { STATUS } from "./load.js";
import { VenueStatus } from "./venue-status.jsx";
import { VenueIcon } from "./venue-icon.jsx";
import { createCampusScene } from "./terrain-scene.js";
import { layoutMapPins } from "./map-pin-layout.js";
import "./map-3d.css";

const PIN_HEIGHT = 40;
const EDGE = 8;
const isBrief = (mode) => mode === "hover" || mode === "focus";

export default function CampusMap3D({
  points,
  lagWarmth,
  alternatives,
  altScale = 0.65,
  demo,
  preview,
  setPreview,
  onFail,
  origin,
  onPlaceOrigin,
  pickingOrigin,
  setPickingOrigin,
  route,
  arrival,
}) {
  const hostRef = useRef(null),
    canvasRef = useRef(null),
    popupRef = useRef(null),
    originMarkerRef = useRef(null),
    originControlRef = useRef(null),
    originRef = useRef(null),
    routeRef = useRef(null),
    pinsRef = useRef(new Map()),
    pinPositions = useRef(new Map()),
    sceneRef = useRef(null),
    failRef = useRef(onFail),
    dead = useRef(false),
    frame = useRef(0),
    itemsRef = useRef([]),
    popupItemRef = useRef(null),
    markerPointer = useRef(null),
    pointers = useRef(new Map()),
    drag = useRef(null),
    pinch = useRef(null);
  const [ready, setReady] = useState(false);
  const [hoverKey, setHoverKey] = useState(null);
  const [focusKey, setFocusKey] = useState(null);
  failRef.current = onFail;
  originRef.current = origin;
  routeRef.current = route;

  const pointItems = useMemo(
    () =>
      points.map((p) => ({
        key: p.id,
        coords: geography.points[p.id],
        alt: false,
        point: p,
        lagWarmth: lagWarmth?.[p.id] ?? 0,
      })),
    [points, lagWarmth],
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
  const pinItems = useMemo(
    () => [...pointItems, ...alternativeItems],
    [pointItems, alternativeItems],
  );
  const popupItem =
    hoverKey || focusKey
      ? pinItems.find((item) => item.key === (hoverKey ?? focusKey))
      : null;
  itemsRef.current = pinItems;
  popupItemRef.current = popupItem;

  const placePopup = useCallback((scene, width, height) => {
    const el = popupRef.current,
      item = popupItemRef.current;
    if (!el || !item) return;
    let pt = null;
    try {
      pt = pinPositions.current.get(item.key) ?? scene.project(item.coords);
    } catch {
      pt = null;
    }
    if (
      !pt ||
      pt.x < 0 ||
      pt.y < 0 ||
      pt.x > width ||
      pt.y > height ||
      !Number.isFinite(pt.x) ||
      !Number.isFinite(pt.y)
    ) {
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
    if (top < EDGE) top = pt.y + 26;
    top = Math.max(EDGE, Math.min(top, height - ph - 30));
    el.style.transform = "translate3d(" + left + "px," + top + "px,0)";
  }, []);

  const draw = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene || dead.current) return false;
    let moving = false;
    try {
      moving = scene.advance?.() === true;
      moving = scene.render(routeRef.current, itemsRef.current) || moving;
    } catch {
      failRef.current?.();
      return false;
    }
    const host = hostRef.current;
    if (!host) return moving;
    const width = host.clientWidth,
      height = host.clientHeight;
    // Include offscreen pins so crossing the viewport edge cannot rearrange neighbors.
    const projectedPins = [];
    for (const item of itemsRef.current) {
      const el = pinsRef.current.get(item.key);
      if (!el) continue;
      let pt = null;
      try {
        pt = scene.project(item.coords);
      } catch {
        pt = null;
      }
      const pinX = pt?.x;
      const pinY = pt?.y;
      if (!Number.isFinite(pinX) || !Number.isFinite(pinY)) {
        el.removeAttribute("data-visible");
        el.setAttribute("inert", "");
        continue;
      }
      const label = el.querySelector(".pin-label");
      projectedPins.push({
        key: item.key,
        el,
        x: pinX,
        y: pinY,
        width: el.offsetWidth,
        height: el.offsetHeight,
        labelWidth: label.offsetWidth,
        labelHeight: label.offsetHeight,
      });
    }
    pinPositions.current.clear();
    for (const { pin, x, y } of layoutMapPins(projectedPins)) {
      const { el } = pin;
      const visible = x >= 0 && x <= width && y >= 0 && y <= height;
      if (visible) pinPositions.current.set(pin.key, { x, y });
      el.toggleAttribute("data-visible", visible);
      el.toggleAttribute("inert", !visible);
      el.style.setProperty("--pin-x", x + "px");
      el.style.setProperty("--pin-y", y + "px");
      const dx = pin.x - x;
      const dy = pin.y - y;
      el.style.setProperty("--pin-connector-size", Math.hypot(dx, dy) + "px");
      el.style.setProperty("--pin-connector-angle", Math.atan2(dy, dx) + "rad");
    }
    const originMarker = originMarkerRef.current;
    if (originMarker && originRef.current) {
      const { x, y } = scene.project(originRef.current);
      originMarker.hidden = !(x >= 0 && x <= width && y >= 0 && y <= height);
      originMarker.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-100%)`;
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
        itemsRef.current.map((v) => v.coords),
        { animate: true, duration: motionDuration() },
      ),
    );
    setPreview(null);
    schedule();
  }, [act, schedule, motionDuration, setPreview]);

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
      scene.reset(itemsRef.current.map((v) => v.coords));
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

  useLayoutEffect(() => {
    if (!ready || !popupItem) return;
    const scene = sceneRef.current,
      host = hostRef.current;
    if (!scene || !host) return;
    placePopup(scene, host.clientWidth, host.clientHeight);
  }, [ready, popupItem, placePopup]);

  useLayoutEffect(() => {
    if (!ready || preview?.mode !== "list") return;
    const host = hostRef.current;
    const coords = geography.points[preview.id];
    if (!host || !coords) return;

    act((scene) => {
      const { clientWidth: width, clientHeight: height } = host;
      if (!width || !height) return;
      const margin = 52;
      const visible = (coordinates) => {
        const { x, y } = scene.project(coordinates);
        return x >= margin && x <= width - margin && y >= margin && y <= height - margin;
      };
      const motion = {
        animate: true,
        duration: motionDuration(),
      };
      if (route?.segments.length && window.matchMedia("(max-width: 700px)").matches) {
        const path = route.segments.flatMap(({ from, to }) => [from, to]);
        if (path.every(visible)) return;
        scene.fitCoordinates(path, motion);
      } else {
        if (visible(coords)) return;
        scene.focusOn(coords, width / 2, height / 2, motion);
      }
      schedule();
    });
  }, [ready, preview, route, act, motionDuration, schedule]);

  useEffect(() => {
    schedule();
  }, [origin, pinItems, route, schedule]);

  function pointerStart(event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const canvas = event.currentTarget;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      canPlaceOrigin: pickingOrigin && pointers.current.size === 0,
    });
    if (pointers.current.size > 1) {
      for (const pointer of pointers.current.values()) pointer.canPlaceOrigin = false;
    }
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
      if (!pickingOrigin) setPreview(null);
      canvas.focus({ preventScroll: true });
    } else {
      drag.current = null;
      pinch.current = null;
    }
  }
  function pointerMove(event) {
    const tracked = pointers.current.get(event.pointerId);
    if (!tracked) return;
    if (tracked.canPlaceOrigin) {
      if (Math.hypot(event.clientX - tracked.x, event.clientY - tracked.y) < 6) return;
      tracked.canPlaceOrigin = false;
    }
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
  function placeOrigin(x, y) {
    act((scene) => {
      scene.cancelMotion?.();
      onPlaceOrigin(scene.coordinatesAt(x, y));
    });
  }

  function pointerEnd(event) {
    const pointer = pointers.current.get(event.pointerId);
    if (pickingOrigin && event.type === "pointerup" && pointer?.canPlaceOrigin &&
        Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 6) {
      const bounds = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      if (x >= 0 && x <= bounds.width && y >= 0 && y <= bounds.height) placeOrigin(x, y);
    }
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
    if (pickingOrigin && key === "Escape") {
      setPickingOrigin(false);
      event.stopPropagation();
    } else if (key === "+" || key === "=" || key === "Add") zoom(1.25);
    else if (key === "-" || key === "_" || key === "Subtract") zoom(0.8);
    else if (key === "ArrowLeft") moveContent(48, 0, true);
    else if (key === "ArrowRight") moveContent(-48, 0, true);
    else if (key === "ArrowUp") moveContent(0, 48, true);
    else if (key === "ArrowDown") moveContent(0, -48, true);
    else if (key === "[") rotate(-15);
    else if (key === "]") rotate(15);
    else if (key === "Home" || key === "0") resetView();
    else handled = false;
    if (handled) event.preventDefault();
  }

  function openPreview(item, mode, trigger) {
    setPreview({ id: item.key, place: item.place, mode, trigger });
  }

  return (
    <div ref={hostRef} className="map-3d" data-picking-origin={pickingOrigin}>
      <canvas
        ref={canvasRef}
        className="map-3d-canvas"
        tabIndex={0}
        role="application"
        aria-label="Интерактивная 3D-карта. Стрелки — сдвиг, плюс и минус — масштаб, квадратные скобки — поворот, Home — сброс вида."
        onPointerDown={pointerStart}
        onPointerMove={pointerMove}
        onPointerUp={pointerEnd}
        onPointerCancel={pointerEnd}
        onKeyDown={keyDown}
      />
      {origin && (
        <button
          type="button"
          className="map-origin-marker"
          ref={originMarkerRef}
          aria-label="Удалить метку «Я здесь»"
          title="Удалить метку «Я здесь»"
          onClick={() => {
            onPlaceOrigin(null);
            originControlRef.current?.focus({ preventScroll: true });
          }}
          hidden
        >
          <span>Я здесь</span><MapPin size={22} aria-hidden="true" />
        </button>
      )}
      <div className="map-tools map-tools-3d map-origin-control">
        <button
          type="button"
          ref={originControlRef}
          disabled={!ready}
          aria-label="Я здесь"
          title="Я здесь"
          aria-pressed={pickingOrigin}
          onClick={() => {
            if (!pickingOrigin) canvasRef.current?.focus({ preventScroll: true });
            setPickingOrigin(!pickingOrigin);
          }}
        >
          <MapPin size={17} aria-hidden="true" />
        </button>
        {pickingOrigin && <p role="status">Нажмите на нужное место на карте.</p>}
      </div>
      <div className="map-3d-pins" inert={pickingOrigin} role="group" aria-label="Метки на 3D-карте">
        {pinItems.map((item) => {
          const label = item.alt ? item.place.name : item.point.name;
          const warming = item.point?.status === "free" && item.lagWarmth > 0;
          return (
            <button
              type="button"
              key={item.key}
              ref={(el) => {
                if (el) pinsRef.current.set(item.key, el);
                else pinsRef.current.delete(item.key);
              }}
              className={"map-3d-pin " + (item.alt ? "is-alt unknown" : item.point.status)}
              aria-controls="venue-menu"
              aria-expanded={
                preview?.id === item.key && !isBrief(preview.mode)
              }
              style={item.alt ? { "--alt-scale": altScale } : warming ? { "--lag-tint": `${item.lagWarmth * 100}%` } : undefined}
              aria-description={warming ? "Подсветка сценария обеденного пика" : undefined}
              aria-label={
                item.alt
                  ? label + ", " + STATUS.unknown
                  : label + ", " + STATUS[item.point.status] +
                    (arrival?.[item.point.id]?.status
                      ? ", к прибытию: " + STATUS[arrival[item.point.id].status]
                      : "")
              }
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse" && !event.buttons)
                  setHoverKey(item.key);
              }}
              onPointerLeave={() =>
                setHoverKey((current) => (current === item.key ? null : current))
              }
              onPointerDown={(event) => {
                markerPointer.current = event.pointerType;
              }}
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible"))
                  setFocusKey(item.key);
              }}
              onBlur={() =>
                setFocusKey((current) => (current === item.key ? null : current))
              }
              onClick={(event) => {
                if (event.detail === 0) {
                  openPreview(item, "keyboard", event.currentTarget);
                } else if (
                  markerPointer.current === "touch" ||
                  markerPointer.current === "pen"
                ) {
                  if (preview?.id === item.key && !isBrief(preview.mode))
                    setPreview(null);
                  else openPreview(item, "touch", event.currentTarget);
                } else if (
                  preview?.id === item.key &&
                  !isBrief(preview.mode)
                ) {
                  setPreview(null);
                } else {
                  openPreview(item, "mouse", event.currentTarget);
                }
              }}
            >
              <span className="pin-content">
                <span className="pin-symbol">
                  <VenueIcon venue={item.place ?? item.point} />
                </span>
              </span>
              <span className="pin-label">{label}</span>
            </button>
          );
        })}
      </div>
      {popupItem && (
        <div className="map-3d-popup" ref={popupRef} aria-hidden="true">
          <strong className="map-3d-popup-title">
            {popupItem.alt ? popupItem.place.name : popupItem.point.name}
          </strong>
          {popupItem.alt ? (
            <small>
              {popupItem.place.route
                ? formatRouteDistance(popupItem.place.route)
                : `≈ ${Math.round(popupItem.place.distance / 10) * 10} м от СГТУ по прямой`}
            </small>
          ) : (
            <VenueStatus
              point={popupItem.point}
              demo={demo}
              arrival={arrival?.[popupItem.point.id]}
            />
          )}
          <span className="map-3d-popup-hint">
            Нажмите, чтобы открыть карточку
          </span>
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
