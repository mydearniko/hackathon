import React from "react";
import { STATUS, clock } from "./load.js";

export function VenueStatus({ point, demo, arrival }) {
  const forecast = Boolean(point.forecast);
  return (
    <div className="venue-status">
      <span className={"badge " + point.status}>
        <i aria-hidden="true" />
        {STATUS[point.status]}
      </span>
      {demo && point.count != null && (
        <small>
          {forecast ? "Ожидаемые чеки" : "Чеков"} за 15 минут: {point.count}
        </small>
      )}
      {arrival && arrival.status && (
        <small>
          К прибытию ({clock(arrival.minute)}): {STATUS[arrival.status]}
          {arrival.walkMinutes ? " · ~" + arrival.walkMinutes + " мин" : ""}
        </small>
      )}
      {arrival?.recommendation && (
        <small className={"arrival-" + arrival.recommendation.tone}>
          {arrival.recommendation.label}
        </small>
      )}
      {demo && point.lastReceipt && (
        <small>Последний чек: {point.lastReceipt}</small>
      )}
    </div>
  );
}
