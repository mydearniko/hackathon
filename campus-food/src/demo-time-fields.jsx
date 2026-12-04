import React from "react";
import { ChevronDown } from "lucide-react";
import { clock, START, END, STEP } from "./load.js";

export const minutes = Array.from(
  { length: (END - START) / STEP + 1 },
  (_, i) => START + i * STEP,
);
export const dateLabel = (day) =>
  new Date(day + "T12:00:00+04:00").toLocaleDateString("ru-RU", {
    timeZone: "Europe/Saratov",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

export function DemoTimeFields({ archiveDates, day, minute, setDay, setMinute }) {
  return (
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
  );
}
