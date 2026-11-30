(() => {
  // ---------- helpers ----------
  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));

  const fmt = (v) => {
    if (v === null || v === undefined) return '<span class="muted">NULL</span>';
    if (typeof v === "number") {
      if (Number.isInteger(v)) return esc(v.toLocaleString());
      if (Math.abs(v) < 1e-10 && v !== 0) return esc(v.toExponential(2));
      return esc(v.toPrecision(6));
    }
    return esc(v);
  };

  function renderTable(el, data) {
    const head = "<thead><tr>" + data.columns.map((c) => `<th>${esc(c)}</th>`).join("") + "</tr></thead>";
    const body = "<tbody>" + data.rows.map(
      (r) => "<tr>" + r.map((v) => `<td>${fmt(v)}</td>`).join("") + "</tr>"
    ).join("") + "</tbody>";
    el.innerHTML = head + body;
  }

  // Runs SQL through the API. Resolves with the payload, or rejects with the error text.
  async function query(sql, maxRows = 1000) {
    const res = await fetch("/api/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sql, max_rows: maxRows }),
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.detail ?? "Unknown error");
    return payload;
  }

  let LIBRARY = [];

  // ---------- 1. KPI scorecard (SQL: library query 0) ----------
  async function renderKpis() {
    const el = document.getElementById("kpis");
    try {
      const data = await query(LIBRARY[0].sql);
      const idx = Object.fromEntries(data.columns.map((c, i) => [c, i]));
      const pct = (v) => (v * 100).toFixed(2) + "%";
      const num = (v) => v.toFixed(3);
      el.innerHTML = data.rows.map((r) => {
        const g = (c) => r[idx[c]];
        return `
          <article class="kpi">
            <h3>${esc(g("portfolio_id").replace("_", " "))}</h3>
            <dl>
              <dt>Annualised return</dt><dd>${pct(g("ann_return"))}</dd>
              <dt>Annualised volatility</dt><dd>${pct(g("ann_vol"))}</dd>
              <dt>Sharpe ratio</dt><dd>${num(g("sharpe"))}</dd>
              <dt>Max drawdown</dt><dd>${pct(g("max_drawdown"))}</dd>
              <dt>95% VaR (daily)</dt><dd>${pct(g("var_95"))}</dd>
              <dt>95% expected shortfall</dt><dd>${pct(g("es_95"))}</dd>
            </dl>
          </article>`;
      }).join("") + `
        <p class="kpi-note muted small">
          Computed by SQL: a JOIN of <code>fact_portfolio_performance</code> to
          <code>fact_tail_risk</code>. Annualised figures come from a 48-day window,
          so treat them as indicative.
        </p>`;
    } catch (err) {
      el.innerHTML = `<p class="error">Could not load scorecard: ${esc(err.message)}</p>`;
    }
  }

  // ---------- 2. ER diagram ----------
  const ER_SOURCE = `erDiagram
  dim_asset ||--o{ fact_asset_prices : "asset_id"
  dim_asset ||--o{ fact_asset_returns : "asset_id"
  dim_asset ||--o{ fact_portfolio_weights : "asset_id"
  dim_asset ||--o{ fact_risk_contribution : "asset_id"
  dim_asset ||--o{ fact_active_weight : "asset_id"
  dim_portfolio ||--o{ fact_portfolio_weights : "portfolio_id"
  dim_portfolio ||--o{ fact_portfolio_daily : "portfolio_id"
  dim_portfolio ||--|| fact_portfolio_performance : "portfolio_id"
  dim_portfolio ||--|| fact_tail_risk : "portfolio_id"
  dim_portfolio ||--o{ fact_risk_contribution : "portfolio_id"
  dim_portfolio ||--o{ fact_active_weight : "portfolio_id"
  fact_asset_returns }o..o{ fact_portfolio_daily : "trade_date"
  fact_asset_prices }o..o{ fact_asset_returns : "trade_date"
  dim_asset {
    string asset_id PK
  }
  dim_portfolio {
    string portfolio_id PK
  }
  fact_asset_prices {
    date trade_date PK
    string asset_id PK, FK
    float close_price
  }
  fact_asset_returns {
    date trade_date PK
    string asset_id PK, FK
    float daily_return
  }
  fact_portfolio_weights {
    string portfolio_id PK, FK
    string asset_id PK, FK
    float weight
  }
  fact_portfolio_daily {
    date trade_date PK
    string portfolio_id PK, FK
    float daily_return
  }
  fact_portfolio_performance {
    string portfolio_id PK, FK
    float Annualized_Return
    float Sharpe_Ratio
    float Maximum_Drawdown
  }
  fact_tail_risk {
    string portfolio_id PK, FK
    float historical_var_95
    float expected_shortfall_95
  }
  fact_risk_contribution {
    string portfolio_id PK, FK
    string asset_id PK, FK
    float weight
    float risk_contribution_pct
  }
  fact_active_weight {
    string portfolio_id PK, FK
    string asset_id PK, FK
    float active_weight
  }`;

  async function renderEr() {
    const el = document.getElementById("er-diagram");
    if (!window.mermaid) {
      el.innerHTML = '<p class="muted small">Diagram unavailable: Mermaid did not load.</p>';
      return;
    }
    try {
      window.mermaid.initialize({
        startOnLoad: false,
        theme: "dark",
        securityLevel: "strict",
        er: { useMaxWidth: false },
      });
      const { svg } = await window.mermaid.render("er-diagram-svg", ER_SOURCE);
      el.innerHTML = svg;
    } catch (err) {
      el.innerHTML = `<p class="error">Diagram failed to render: ${esc(err.message)}</p>`;
    }
  }

  // ---------- 3. Query library ----------
  function renderLibrary() {
    const root = document.getElementById("library");
    root.innerHTML = LIBRARY.map((q, i) => `
      <article class="qcard" data-i="${i}">
        <div class="qhead">
          <h3>${esc(q.title)}</h3>
          <span class="concept">${esc(q.concept)}</span>
        </div>
        <p class="qexp">${esc(q.explanation)}</p>
        <pre class="qsql">${esc(q.sql)}</pre>
        <div class="qactions">
          <button class="btn-run" data-i="${i}">Run</button>
          <button class="btn-ghost" data-i="${i}">Edit in workbench</button>
        </div>
        <div class="qresult"></div>
      </article>`).join("");
  }

  document.getElementById("library").addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const q = LIBRARY[Number(btn.dataset.i)];
    const card = btn.closest(".qcard");
    if (btn.classList.contains("btn-ghost")) {
      document.getElementById("sql").value = q.sql;
      document.getElementById("sql").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const out = card.querySelector(".qresult");
    out.innerHTML = '<p class="muted small">Running…</p>';
    try {
      const data = await query(q.sql);
      out.innerHTML = `<p class="muted small">${data.row_count} row(s)${data.truncated ? " (truncated)" : ""}</p>
        <div class="table-wrap small-table"><table></table></div>`;
      renderTable(out.querySelector("table"), data);
    } catch (err) {
      out.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    }
  });

  // ---------- 4. Workbench ----------
  const sqlBox = document.getElementById("sql");
  const runBtn = document.getElementById("run");
  const statusEl = document.getElementById("status");
  const metaEl = document.getElementById("result-meta");
  const resultEl = document.getElementById("result");
  const tablesEl = document.getElementById("tables");

  async function runWorkbench(sql) {
    const text = (sql ?? sqlBox.value).trim();
    if (!text) return;
    runBtn.disabled = true;
    statusEl.className = "muted";
    statusEl.textContent = "Running…";
    try {
      const data = await query(text);
      statusEl.textContent = "";
      renderTable(resultEl, data);
      metaEl.textContent = `${data.row_count} row(s) · ${data.columns.length} column(s)` +
        (data.truncated ? " · truncated at 1,000 rows" : "");
    } catch (err) {
      statusEl.className = "error";
      statusEl.textContent = "Query failed";
      resultEl.innerHTML = "";
      metaEl.innerHTML = `<div class="pre-error">${esc(err.message)}</div>`;
    } finally {
      runBtn.disabled = false;
    }
  }

  async function loadTables() {
    const res = await fetch("/api/tables");
    const tables = await res.json();
    tablesEl.innerHTML = tables.map((t) => {
      const isView = t.source.startsWith("view");
      const colList = t.columns.map((c) => c.name).join(", ");
      return `
        <button class="table-item" data-table="${esc(t.table)}" title="${esc(t.table)} — ${esc(colList)}">
          <span class="tname">${esc(t.table)}</span>
          <span class="tbadge ${isView ? "view" : "raw"}">${isView ? "view" : "raw"}</span>
          <span class="rows">${t.rows.toLocaleString()}</span>
        </button>`;
    }).join("");
  }

  runBtn.addEventListener("click", () => runWorkbench());
  sqlBox.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") runWorkbench();
  });
  tablesEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".table-item");
    if (!btn) return;
    sqlBox.value = `SELECT * FROM "${btn.dataset.table}" LIMIT 200;`;
    runWorkbench();
  });

  // ---------- boot ----------
  async function boot() {
    try {
      const res = await fetch("/static/queries.json");
      LIBRARY = await res.json();
    } catch (err) {
      LIBRARY = [];
    }
    renderLibrary();
    loadTables();
    renderKpis();
    renderEr();
    runWorkbench();
  }
  boot();
})();
