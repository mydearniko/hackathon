import React from "react";
import { UserRound } from "lucide-react";

export function SiteHeader({ onRoleChange }) {
  return (
    <header className="site-header">
      <div className="site-header-inner wrap">
        <p className="brand-name">Обед<span>Рядом</span></p>
        <p className="site-tagline">Все места для обеда на одной карте</p>
        <img
          src={import.meta.env.BASE_URL + "logo_small.svg"}
          alt="СГТУ имени Гагарина Ю. А."
          className="site-university-logo"
        />
        {onRoleChange && (
          <button type="button" className="role-exit" onClick={onRoleChange}>
            <UserRound size={15} aria-hidden="true" />
            Сменить роль
          </button>
        )}
      </div>
    </header>
  );
}
