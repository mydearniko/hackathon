import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { clock } from "./load.js";
import { geo, walkingRoutes } from "./map.jsx";
import { formatRouteDistance } from "./sort.js";
import { readDemoClock, setDemoClock, useDemoClock } from "./demo-clock.js";
import { DemoTimeFields, dateLabel } from "./demo-time-fields.jsx";
import { PointSelect } from "./point-select.jsx";
import { FLOW_ADVICE_KEY, demoTimestamp, flowAdviceKey, planFlowRedirect, readActiveFlowAdvice, startFlowAdvice } from "./flow-advice.js";

const displayExpiry = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Saratov", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

function readAdvice() {
  try {
    return readActiveFlowAdvice(window.localStorage, Date.now(), demoTimestamp(readDemoClock()));
  } catch {
    return [];
  }
}

function useFlowAdvice(demoNow) {
  const [notices, setNotices] = useState(readAdvice);

  useEffect(() => {
    let timer;
    function refresh() {
      window.clearTimeout(timer);
      const current = readAdvice();
      setNotices(current);
      if (current.length) {
        const earliest = Math.min(...current.map(notice => notice.expiresAt));
        timer = window.setTimeout(refresh, Math.min(60 * 60_000, earliest - Date.now()));
      }
    }
    function onStorage(event) {
      if (event.key === null || event.key === FLOW_ADVICE_KEY ||
          event.key.startsWith(FLOW_ADVICE_KEY + ".")) refresh();
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener(FLOW_ADVICE_KEY, refresh);
    refresh();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(FLOW_ADVICE_KEY, refresh);
    };
  }, [demoNow]);

  return notices;
}

export function FlowAdviceNotice({ onOpenVenue }) {
  const notices = useFlowAdvice(demoTimestamp(useDemoClock()));
  if (!notices.length) return null;
  const multiple = notices.length > 1;
  const rows = notices.map(advice => (
    <aside key={advice.source.id} className={multiple ? "flow-notice" : "panel flow-notice"}
      aria-label={`Рекомендация администратора для «${advice.source.name}»`}>
      <div>
        {!multiple && <strong>Рекомендация администратора</strong>}
        <p>Если вы собирались в «{advice.source.name}», рассмотрите «{advice.target.name}».</p>
      </div>
      <button type="button" onClick={(event) => onOpenVenue(advice.target.id, event.currentTarget)}>
        Открыть заведение
      </button>
    </aside>
  ));
  if (!multiple) return rows;
  return (
    <details className="panel flow-notices">
      <summary>
        Рекомендации администратора
        <span>{notices.length}</span>
        <ChevronDown size={20} aria-hidden="true" />
      </summary>
      {rows}
    </details>
  );
}

export function FlowAdviceAdmin({ pointId, onPointChange, history, loadingError, onRetry }) {
  const { day, minute } = useDemoClock();
  const notices = useFlowAdvice(demoTimestamp({ day, minute }));
  const activeForPoint = notices.some(notice => notice.source.id === pointId);
  const [durationOption, setDurationOption] = useState("15");
  const [customMinutes, setCustomMinutes] = useState("");
  const [error, setError] = useState(false);
  const routes = useMemo(() => walkingRoutes(geo.points[pointId]), [pointId]);
  const plan = useMemo(() => history && planFlowRedirect(history, pointId, day, minute, routes),
    [history, pointId, day, minute, routes]);
  const targetId = plan?.target?.id;
  const minutes = Number(durationOption === "custom" ? customMinutes : durationOption);
  const canStart = !loadingError && Boolean(startFlowAdvice(pointId, targetId, minutes));

  function saveAdvice(key, next) {
    try {
      if (next) window.localStorage.setItem(key, JSON.stringify(next));
      else window.localStorage.removeItem(key);
      window.dispatchEvent(new Event(FLOW_ADVICE_KEY));
      setError(false);
    } catch {
      setError(true);
    }
  }

  function applyPlan(event) {
    event.preventDefault();
    const current = readDemoClock();
    if (!canStart || current.day !== day || current.minute !== minute) return;
    const next = startFlowAdvice(pointId, targetId, minutes);
    if (next) {
      const existing = readAdvice().find(notice => notice.source.id === pointId);
      saveAdvice(existing?.key ?? flowAdviceKey(pointId), { ...next, demoIssuedAt: demoTimestamp(current) });
    }
  }

  return (
    <section className="manager-report flow-with-advice" aria-labelledby="flow-title">
      <div className="report-hero"><h1 id="flow-title">Управление потоком</h1></div>
      <form className="report-card" onSubmit={applyPlan}>
        <PointSelect pointId={pointId} label="Какую точку разгрузить" onPointChange={onPointChange} />
        <details className="flow-demo">
          <summary>Время · {dateLabel(day)}, {clock(minute)}</summary>
          <DemoTimeFields archiveDates={Object.keys(history?.days ?? {}).sort()} day={day} minute={minute}
            setDay={value => setDemoClock({ day: value })} setMinute={value => setDemoClock({ minute: value })} />
        </details>
        {loadingError ? <p role="alert">Архив не загрузился. <button type="button" onClick={onRetry}>Повторить</button></p>
          : !history ? <p role="status">Подбираем маршрут…</p> : (
            <div className="flow-plan" role="status">
              {plan.action === "redirect" ? <>
                <h2>Направить в «{plan.target.name}»</h2>
                <p>{formatRouteDistance(plan.target.route)} от «{plan.source.name}». Это ближайшая точка с низкой загрузкой и свободным резервом.</p>
                <p>Резерв — {plan.target.reserve} чеков. {plan.visitors > 0 && `Рекомендуем направить до ${plan.visitors} чел. за 15 минут.`}</p>
              </> : <h2>{plan.action === "none" ? "Свободной точки с резервом на это время нет" : "На выбранное время демо недостаточно данных"}</h2>}
            </div>
          )}
        <div className="flow-fields">
          <label className="admin-filter">Срок действия
            <span className="admin-filter-control">
              <select value={durationOption} onChange={event => setDurationOption(event.target.value)}>
                <option value="15">15 минут</option>
                <option value="30">30 минут</option>
                <option value="60">1 час</option>
                <option value="custom">Другое</option>
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>
          {durationOption === "custom" && (
            <label className="admin-filter">Количество минут
              <span className="admin-filter-control">
                <input type="number" min="1" step="1" required value={customMinutes}
                  onChange={event => setCustomMinutes(event.target.value)} />
              </span>
            </label>
          )}
        </div>
        <div className="flow-actions">
          <button type="submit" className="flow-primary" disabled={!canStart}>
            {activeForPoint ? "Обновить уведомление" : "Добавить уведомление"}
          </button>
        </div>
        {error && <p role="alert">Не удалось сохранить изменение в браузере.</p>}
        <p>Рекомендация сразу появится в студенческом режиме этого браузера. Она отключится по истечении срока или при выходе демо за выбранный период.</p>
      </form>
      <aside className="report-card" aria-labelledby="flow-active-title">
        <h2 id="flow-active-title">Действующие рекомендации</h2>
        {notices.length ? (
          <ul className="flow-active-list">
            {notices.map(advice => (
              <li key={advice.source.id}>
                <p><strong>{advice.source.name} → {advice.target.name}</strong></p>
                <p>{advice.demoExpiresAt ? "В демо до " : "Действует до "}{displayExpiry.format(advice.demoExpiresAt ?? advice.expiresAt)} по Саратову.</p>
                <div className="flow-actions">
                  <button type="button" aria-label={`Снять рекомендацию для «${advice.source.name}»`}
                    onClick={() => saveAdvice(advice.key, null)}>Снять рекомендацию</button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p>Активных уведомлений пока нет.</p>}
      </aside>
    </section>
  );
}
