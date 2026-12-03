import altair as alt
import pandas as pd
import streamlit as st

from report import WEEK, build

st.set_page_config(page_title="ОбедРядом · Аналитика", layout="wide")
st.title("ОбедРядом · Аналитика спроса")
data = build()
st.caption(f"Учебные чеки · {data['period'][0]} — {data['period'][1]}")
compare, manager = st.tabs(["Столовая и кафе", "Рекомендации для управляющего"])
with compare:
    cafe = st.selectbox("Кафе для сравнения", list(data["cafes"]))
    view = data["cafes"][cafe]
    max_count = max(v for matrix in view["heat"].values() for row in matrix for v in row if v is not None)
    for col, (name, matrix) in zip(st.columns(2), view["heat"].items()):
        with col:
            st.subheader(name)
            cells = [{"День": day, "Час": f"{hour}:00", "Чеки": value}
                     for day, line in zip(WEEK, matrix) for hour, value in zip(data["hours"], line)]
            base = alt.Chart(pd.DataFrame(cells)).encode(
                x=alt.X("Час:O"), y=alt.Y("День:O", sort=WEEK), tooltip=["День", "Час", "Чеки"])
            chart = base.mark_rect().encode(color=alt.Color("Чеки:Q", scale=alt.Scale(
                domain=[0, max_count], range=["#f2f7f5", "#69a69a"])))
            st.altair_chart(chart + base.mark_text().encode(text="Чеки:Q"), width="stretch")
    st.caption("Цвет и число в ячейке показывают среднее количество уникальных чеков за час.")
    st.metric("Медианный лаг начала пика кафе", f"{view['medianLag']:+g} мин")
    st.caption("От первого 15-минутного максимума столовой до начала непрерывной серии вокруг максимума кафе с потоком от 80% максимального. Положительный лаг означает более поздний пик кафе.")
    with st.expander("Пики по дням"):
        st.dataframe(pd.DataFrame(view["lags"]).rename(columns={
            "date": "Дата", "canteen": "Максимум столовой", "cafe": "Начало пика кафе", "lag": "Лаг, мин"}), hide_index=True)
    st.subheader("Топ блюд-заместителей")
    dishes = pd.DataFrame(view["dishes"]).rename(columns={"dish": "Аналог в кафе", "delta": "Разница",
                        "r": "Корреляция Пирсона", "source": "Блюдо столовой", "high": "При пике", "other": "В остальное время"})
    st.altair_chart(alt.Chart(dishes).mark_bar(color="#398d83").encode(
        x=alt.X("Разница:Q", title="Изменение продаж, порций за 15 минут"),
        y=alt.Y("Аналог в кафе:N", sort="-x"), tooltip=list(dishes.columns)), width="stretch")
    st.dataframe(dishes.round(2), hide_index=True)
    st.caption(f"Сравнение средних по парам menu_mapping: {view['samples'][0]} интервалов с потоком столовой от {data['threshold']} чеков и {view['samples'][1]} остальных. Общий обеденный пик тоже может влиять на продажи.")
with manager:
    st.subheader("Правила на следующую учебную неделю")
    rules = pd.DataFrame(data["rules"])
    rules["Действие"] = [f"{r['cafe']} · {r['dish']}" if r["transfers"] else "Обычный режим" for r in data["rules"]]
    st.dataframe(rules.reindex(columns=["date", "window", "Действие", "transfers", "revenue", "waste"]).rename(columns={
        "date": "Дата", "window": "Интервал", "transfers": "Переводов", "revenue": "Прирост кафе, ₽",
        "waste": "Базовые списания столовой, порц."}), hide_index=True)
    st.caption(f"Условие: в столовой ожидается от {data['threshold']} чеков за 15 минут. Направляем до 20% в кафе в пределах его исторического 80-го процентиля. Выбираем одно окно с максимальным числом переводов в день.")
    st.metric("Сценарный прирост выручки принимающих кафе", f"{rules.revenue.sum():g} ₽")
    st.caption("Каждый перевод даёт кафе одну продажу популярного для окна аналога по средней архивной цене. Базовые списания — среднее за тот же день недели до вмешательства.")
