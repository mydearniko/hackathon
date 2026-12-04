import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { clock } from "./load.js";
import { geo, walkingRoutes } from "./map.jsx";
import { formatRouteDistance } from "./sort.js";
import { readDemoClock, setDemoClock, useDemoClock } from "./demo-clock.js";
import { DemoTimeFields, dateLabel } from "./demo-time-fields.jsx";
import { PointSelect } from "./point-select.jsx";
import { FLOW_ADVICE_KEY, demoTimestamp, planFlowRedirect, parseFlowAdvice, startFlowAdvice } from "./flow-advice.js";

const displayExpiry = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Saratov", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

function readAdvice() {
  try {
    return parseFlowAdvice(window.localStorage.getItem(FLOW_ADVICE_KEY), Date.now(), demoTimestamp(readDemoClock()));
  } catch {
    return null;
  }
}

function useFlowAdvice(demoNow) {
  const [advice, setAdvice] = useState(readAdvice);

  useEffect(() => {
    let timer;
    function refresh() {
      window.clearTimeout(timer);
      const current = readAdvice();
      setAdvice(current);
      if (!current) {
        try {
          const raw = window.localStorage.getItem(FLOW_ADVICE_KEY);
          if (raw && !parseFlowAdvice(raw, Date.now(), demoTimestamp(readDemoClock()))) window.localStorage.removeItem(FLOW_ADVICE_KEY);
        } catch { /* Reading or clearing a notice can be unavailable in private mode. */ }
      }
      if (current) {
        const delay = Math.min(60 * 60_000, current.expiresAt - Date.now());
        timer = window.setTimeout(refresh, delay);
      }
    }
    function onStorage(event) {
      if (event.key === FLOW_ADVICE_KEY || event.key === null) refresh();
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

  return advice;
}

export function FlowAdviceNotice({ onOpenVenue }) {
  const advice = useFlowAdvice(demoTimestamp(useDemoClock()));
  if (!advice) return null;
  return (
    <aside className="panel flow-notice" aria-label="Рекомендация администратора">
      <div>
        <strong>Рекомендация администратора</strong>
        <p>Если вы собирались в «{advice.source.name}», рассмотрите «{advice.target.name}».</p>
      </div>
      <button type="button" onClick={(event) => onOpenVenue(advice.target.id, event.currentTarget)}>
        Открыть заведение
      </button>
    </aside>
  );
}

export function FlowAdviceAdmin({ pointId, onPointChange, history, loadingError, onRetry }) {
  const { day, minute } = useDemoClock();
  const advice = useFlowAdvice(demoTimestamp({ day, minute }));
  const [durationOption, setDurationOption] = useState("15");
  const [customMinutes, setCustomMinutes] = useState("");
  const [error, setError] = useState(false);
  const routes = useMemo(() => walkingRoutes(geo.points[pointId]), [pointId]);
  const plan = useMemo(() => history && planFlowRedirect(history, pointId, day, minute, routes),
    [history, pointId, day, minute, routes]);
  const targetId = plan?.target?.id;
  const minutes = Number(durationOption === "custom" ? customMinutes : durationOption);
  const canStart = !loadingError && Boolean(startFlowAdvice(pointId, targetId, minutes));

  function saveAdvice(next) {
    try {
      if (next) window.localStorage.setItem(FLOW_ADVICE_KEY, JSON.stringify(next));
      else window.localStorage.removeItem(FLOW_ADVICE_KEY);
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
    if (next) saveAdvice({ ...next, demoIssuedAt: demoTimestamp(current) });
  }

  return (
    <section className={advice ? "manager-report flow-with-advice" : "manager-report"} aria-labelledby="flow-title">
      <div className="report-hero"><h1 id="flow-title">Управление потоком</h1></div>
      <form className="report-card" onSubmit={applyPlan}>
        <PointSelect pointId={pointId} label="Какую точку разгрузить" onPointChange={onPointChange} />
        <details className="flow-demo">
          <summary>Время демо · {dateLabel(day)}, {clock(minute)}</summary>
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
            {advice ? "Заменить и включить сейчас" : "Включить сейчас"}
          </button>
        </div>
        {error && <p role="alert">Не удалось сохранить изменение в браузере.</p>}
        <p>Рекомендация сразу появится в студенческом режиме этого браузера. Она отключится по истечении срока или при выходе демо за выбранный период.</p>
      </form>
      {advice && <div className="report-card">
        <div role="status">
          <h2>Действующая рекомендация</h2>
          <p><strong>{advice.source.name} → {advice.target.name}</strong></p>
          <p>{advice.demoExpiresAt ? "В демо до " : "Действует до "}{displayExpiry.format(advice.demoExpiresAt ?? advice.expiresAt)} по Саратову.</p>
        </div>
        <div className="flow-actions"><button type="button" onClick={() => saveAdvice(null)}>Снять рекомендацию</button></div>
      </div>}
    </section>
  );
}
