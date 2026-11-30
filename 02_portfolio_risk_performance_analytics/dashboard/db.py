"""
Loads Project 02 inputs and outputs into an in-memory DuckDB database.

Every CSV in data/ and outputs/ becomes a table. Table names are the file
stem; column names are made SQL-safe (e.g. '^GSPC' -> '_GSPC'). Unnamed
index columns are renamed to 'label' so they can be filtered on.
"""

import os
import re

import duckdb
import pandas as pd

PROJECT_PATH = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_PATH = os.path.join(PROJECT_PATH, "data")
OUTPUT_PATH = os.path.join(PROJECT_PATH, "outputs")


def _safe_name(name: str) -> str:
    name = str(name).strip()
    if name == "":
        return "label"
    safe = re.sub(r"[^0-9A-Za-z_]", "_", name)
    if safe[0].isdigit():
        safe = "_" + safe
    return safe


def _load_csv(path: str) -> pd.DataFrame:
    df = pd.read_csv(path)
    cols = []
    for c in df.columns:
        # pandas names blank headers "Unnamed: N"; these are unnamed index columns.
        if str(c).startswith("Unnamed:"):
            cols.append("label")
        else:
            cols.append(_safe_name(c))
    df.columns = cols
    return df


#
# Modelling layer
# ---------------
# The raw CSVs are wide (one column per asset or portfolio). The views below
# reshape them into a small star-like schema with explicit keys:
#
#   dim_asset, dim_portfolio            -- dimensions (keys)
#   fact_asset_prices                   -- (trade_date, asset_id) -> close price
#   fact_asset_returns                  -- (trade_date, asset_id) -> daily return
#   fact_portfolio_weights              -- (portfolio_id, asset_id) -> weight
#   fact_portfolio_daily                -- (trade_date, portfolio_id) -> return
#   fact_portfolio_performance          -- (portfolio_id) -> summary metrics
#   fact_tail_risk                      -- (portfolio_id) -> VaR, ES
#   fact_risk_contribution              -- (portfolio_id, asset_id) -> risk share
#   fact_active_weight                  -- (portfolio_id, asset_id) -> active weight
#
# Raw tables are kept, so the wide originals remain queryable.
#
MODEL_VIEWS = {
    "dim_asset": """
        SELECT DISTINCT asset_id
        FROM fact_asset_prices
    """,
    "dim_portfolio": """
        SELECT DISTINCT portfolio_id
        FROM fact_portfolio_performance
    """,
    "fact_asset_prices": """
        SELECT
            CAST(Date AS DATE) AS trade_date,
            CASE WHEN asset_id = '_GSPC' THEN 'SP500' ELSE asset_id END AS asset_id,
            close_price
        FROM (
            UNPIVOT processed_prices
            ON COLUMNS(* EXCLUDE (Date))
            INTO NAME asset_id VALUE close_price
        )
    """,
    "fact_asset_returns": """
        SELECT
            CAST(Date AS DATE) AS trade_date,
            asset_id,
            daily_return
        FROM (
            UNPIVOT final_test_returns
            ON COLUMNS(* EXCLUDE (Date))
            INTO NAME asset_id VALUE daily_return
        )
    """,
    "fact_portfolio_weights": """
        SELECT
            label AS portfolio_id,
            asset_id,
            weight
        FROM (
            UNPIVOT frozen_portfolios
            ON COLUMNS(* EXCLUDE (label))
            INTO NAME asset_id VALUE weight
        )
    """,
    "fact_portfolio_daily": """
        SELECT
            CAST(Date AS DATE) AS trade_date,
            portfolio_id,
            daily_return
        FROM (
            UNPIVOT portfolio_returns
            ON COLUMNS(* EXCLUDE (Date, Active_Return))
            INTO NAME portfolio_id VALUE daily_return
        )
    """,
    "fact_portfolio_performance": """
        SELECT
            Portfolio AS portfolio_id,
            Total_Return,
            Annualized_Return,
            Annualized_Volatility,
            Sharpe_Ratio,
            Maximum_Drawdown,
            Final_Wealth
        FROM performance_comparison
    """,
    "fact_tail_risk": """
        SELECT
            Portfolio AS portfolio_id,
            Historical_VaR_95_ AS historical_var_95,
            Expected_Shortfall_95_ AS expected_shortfall_95
        FROM tail_risk_comparison
    """,
    "fact_risk_contribution": """
        SELECT
            'Max_40' AS portfolio_id,
            label AS asset_id,
            Weight AS weight,
            Marginal_Risk_Contribution AS marginal_risk,
            Component_Risk_Contribution AS component_risk,
            Risk_Contribution__ AS risk_contribution_pct
        FROM risk_contribution
    """,
    "fact_active_weight": """
        SELECT
            'Max_40' AS portfolio_id,
            label AS asset_id,
            Benchmark_Weight AS benchmark_weight,
            Alternative_Weight AS alternative_weight,
            Active_Weight AS active_weight
        FROM active_weights
    """,
}


def create_model_views(con: duckdb.DuckDBPyConnection, sources: dict[str, str]) -> None:
    """
    Create the modelling views. Some views depend on others (dim_* read fact_*),
    so keep retrying until nothing more can be created. A view whose inputs are
    missing is skipped and reported, and the app keeps running.
    """
    pending = dict(MODEL_VIEWS)
    while pending:
        progress = False
        for name, sql in list(pending.items()):
            try:
                con.execute(f'CREATE VIEW "{name}" AS {sql}')
                sources[name] = "view (modelling layer)"
                del pending[name]
                progress = True
            except duckdb.Error:
                pass
        if not progress:
            break
    for name in pending:
        print(f"[db] skipped view {name}: inputs missing or invalid")


def build_database() -> tuple[duckdb.DuckDBPyConnection, dict[str, str]]:
    """Return an in-memory connection and a map of table -> source file."""
    con = duckdb.connect(database=":memory:")
    sources: dict[str, str] = {}

    for folder, label in ((DATA_PATH, "data"), (OUTPUT_PATH, "outputs")):
        if not os.path.isdir(folder):
            continue
        for fname in sorted(os.listdir(folder)):
            if not fname.endswith(".csv"):
                continue
            table = _safe_name(os.path.splitext(fname)[0]).lower()
            if table in sources:
                table = f"{table}_{label}"
            df = _load_csv(os.path.join(folder, fname))
            con.register("_tmp_df", df)
            con.execute(f'CREATE TABLE "{table}" AS SELECT * FROM _tmp_df')
            con.unregister("_tmp_df")
            sources[table] = f"{label}/{fname}"

    create_model_views(con, sources)
    return con, sources


def list_tables(con: duckdb.DuckDBPyConnection, sources: dict[str, str]) -> list[dict]:
    result = []
    for table, source in sorted(sources.items()):
        cols = con.execute(f'DESCRIBE "{table}"').fetchall()
        rows = con.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
        result.append(
            {
                "table": table,
                "source": source,
                "rows": rows,
                "columns": [{"name": c[0], "type": c[1]} for c in cols],
            }
        )
    return result
