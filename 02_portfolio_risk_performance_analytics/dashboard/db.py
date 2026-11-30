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
