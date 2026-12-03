import React from "react";
import { ChevronDown } from "lucide-react";
import { POINTS } from "./load.js";

export function PointSelect({ pointId, onPointChange }) {
  return (
    <label className="admin-filter admin-filter-point">
      <span>Заведение</span>
      <span className="admin-filter-control">
        <select
          value={pointId}
          onChange={(event) => onPointChange?.(event.target.value)}
          aria-label="Заведение"
        >
          {POINTS.map((item, index) => (
            <option key={item.id} value={item.id}>
              №{index + 1} · {item.name}
            </option>
          ))}
        </select>
        <ChevronDown size={16} aria-hidden="true" />
      </span>
    </label>
  );
}
