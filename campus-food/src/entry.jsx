import React, { useState } from "react";
import {
  ArrowRight,
  ChefHat,
  Database,
  MapPin,
  ShieldCheck,
  UtensilsCrossed,
} from "lucide-react";
import { POINTS } from "./load.js";
import "./entry.css";

export default function EntryScreen({ onEnter }) {
  const [pointId, setPointId] = useState(POINTS[0].id);

  return (
    <main className="entry-page">
      <div className="entry-shell">
        <header className="entry-brand">
          <img
            src={import.meta.env.BASE_URL + "logo_small.svg"}
            alt="СГТУ имени Гагарина Ю. А."
          />
          <span>Кампус Еда</span>
        </header>

        <section className="entry-intro" aria-labelledby="entry-title">
          <p className="entry-kicker">
            <MapPin size={15} aria-hidden="true" />
            Навигатор питания СГТУ
          </p>
          <h1 id="entry-title">Кто вы?</h1>
          <p className="entry-lead">
            Выберите роль, чтобы открыть карту загрузки точек или кабинет
            заведения с отчётами по учебному архиву.
          </p>
        </section>

        <div className="entry-roles">
          <article className="entry-role entry-role-student">
            <div className="entry-role-icon">
              <UtensilsCrossed size={24} aria-hidden="true" />
            </div>
            <p className="entry-role-label">Гость сервиса</p>
            <h2>Я студент</h2>
            <p>
              Смотреть загрузку столовой и кафе на карте, выбирать место для
              обеда и открывать меню.
            </p>
            <button
              type="button"
              className="entry-primary"
              onClick={() => onEnter("#/student")}
            >
              Войти как студент
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          </article>

          <article className="entry-role entry-role-admin">
            <div className="entry-role-icon">
              <ShieldCheck size={24} aria-hidden="true" />
            </div>
            <p className="entry-role-label">Кабинет заведения</p>
            <h2>Я администратор заведения</h2>
            <p>
              Смотреть выручку, чеки, популярные блюда и списания по данным
              выбранной точки.
            </p>
            <label className="entry-select">
              <span>Заведение</span>
              <select
                value={pointId}
                onChange={(event) => setPointId(event.target.value)}
              >
                {POINTS.map((point, index) => (
                  <option key={point.id} value={point.id}>
                    №{index + 1} · {point.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="entry-primary entry-primary-admin"
              onClick={() => onEnter("#/admin/" + pointId)}
            >
              Открыть кабинет
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          </article>
        </div>

        <footer className="entry-note">
          <Database size={16} aria-hidden="true" />
          <span>
            В основе — учебный архив чеков, производства и меню за 9–27 ноября
            2026 года. Данные загружаются из CSV в проекте.
          </span>
          <ChefHat size={16} aria-hidden="true" />
        </footer>
      </div>
    </main>
  );
}
