(() => {
  const sqlBox = document.getElementById("sql");
  const runBtn = document.getElementById("run");
  const statusEl = document.getElementById("status");
  const metaEl = document.getElementById("result-meta");
  const resultEl = document.getElementById("result");
  const tablesEl = document.getElementById("tables");

  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));

  const fmt = (v) => {
    if (v === null || v === undefined) return '<span class="muted">NULL</span>';
    if (typeof v === "number") {
      if (Number.isInteger(v)) return esc(v.toLocaleString());
      return esc(v.toPrecision(6));
    }
    return esc(v);
  };

  function renderResult(data) {
    const head = "<thead><tr>" + data.columns.map((c) => `<th>${esc(c)}</th>`).join("") + "</tr></thead>";
    const body = "<tbody>" + data.rows.map(
      (r) => "<tr>" + r.map((v) => `<td>${fmt(v)}</td>`).join("") + "</tr>"
    ).join("") + "</tbody>";
    resultEl.innerHTML = head + body;
    metaEl.textContent = `${data.row_count} row(s) · ${data.columns.length} column(s)` +
      (data.truncated ? " · truncated — add a LIMIT or raise max rows" : "");
  }

  async function runQuery(sql) {
    const text = (sql ?? sqlBox.value).trim();
    if (!text) return;
    runBtn.disabled = true;
    statusEl.className = "muted";
    statusEl.textContent = "Running…";
    try {
      const res = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sql: text, max_rows: 1000 }),
      });
      const payload = await res.json();
      if (!res.ok) {
        statusEl.className = "error";
        statusEl.textContent = "Query failed";
        resultEl.innerHTML = "";
        metaEl.innerHTML = `<div class="pre-error">${esc(payload.detail ?? "Unknown error")}</div>`;
        return;
      }
      statusEl.textContent = "";
      renderResult(payload);
    } catch (err) {
      statusEl.className = "error";
      statusEl.textContent = "Request failed: " + err.message;
    } finally {
      runBtn.disabled = false;
    }
  }

  async function loadTables() {
    const res = await fetch("/api/tables");
    const tables = await res.json();
    tablesEl.innerHTML = tables.map((t) => `
      <button class="table-item" data-table="${esc(t.table)}">
        ${esc(t.table)} <span class="rows">${t.rows.toLocaleString()}</span>
        <span class="cols">${t.columns.map((c) => esc(c.name)).join(", ")}</span>
      </button>`).join("");
  }

  runBtn.addEventListener("click", () => runQuery());
  sqlBox.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") runQuery();
  });
  document.querySelectorAll(".sample").forEach((b) =>
    b.addEventListener("click", () => {
      sqlBox.value = b.dataset.sql;
      runQuery();
    })
  );
  tablesEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".table-item");
    if (!btn) return;
    sqlBox.value = `SELECT * FROM "${btn.dataset.table}" LIMIT 200;`;
    runQuery();
  });

  loadTables();
  runQuery();
})();
