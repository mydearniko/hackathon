import React from "react";
import { STATUS } from "./load.js";

export function VenueStatus({ point, demo }) {
  return (
    <div className="venue-status">
      <span className={"badge " + point.status}>
        <i aria-hidden="true" />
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
