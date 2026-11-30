# Project 02 — SQL Dashboard

A small web dashboard for the Project 02 portfolio risk and performance analysis.
It loads every input and output CSV for Project 02 into an in-memory DuckDB database
and lets you run any SQL query against them in the browser.

## Setup

Run these commands from this `dashboard/` folder:

```bash
pip install -r requirements.txt
uvicorn app:app --host 127.0.0.1 --port 8000
```

Then open <http://127.0.0.1:8000>.

The dashboard reads the CSVs in `../data/` and `../outputs/`. If you change those
files, restart the server to reload them. Run `../portfolio_risk_performance.py`
first if the `outputs/` folder is missing or out of date.

## Security warning

The `/api/query` endpoint runs **any SQL you send it** with no authentication and
no read-only restriction. It can also write or drop tables, although those changes
only affect the in-memory copy and are lost on restart.

Keep the server bound to `127.0.0.1` (the default in the command above). Do not
expose it on a public interface without adding authentication and read-only
enforcement.

## Tables

Each CSV becomes a table named after its file, in lower case.

| Table | Source | Contents |
|---|---|---|
| `processed_prices` | data | Daily closing prices for AAPL, MSFT, NVDA, GOOG, META and the S&P 500 |
| `final_test_returns` | data | Daily out-of-sample returns for the selected assets |
| `frozen_portfolios` | data | Weights of each frozen portfolio (one row per portfolio) |
| `final_oos_results` | data | Project 01's out-of-sample results for each portfolio |
| `selected_assets` | data | The assets chosen by Project 01 |
| `performance_comparison` | outputs | Return, volatility, Sharpe and drawdown for each portfolio |
| `risk_performance_summary` | outputs | Summary metrics for the benchmark and alternative portfolios |
| `portfolio_returns` | outputs | Daily returns of the equal-weight and Max_40 portfolios, and their active return |
| `daily_active_contribution` | outputs | Each asset's daily contribution to the active return |
| `active_weights` | outputs | Benchmark weight, alternative weight and active weight per asset |
| `performance_attribution` | outputs | Each asset's contribution to the active return over the test period |
| `risk_contribution` | outputs | Marginal and component risk contribution per asset |
| `oos_covariance_matrix` | outputs | Covariance matrix of asset returns over the test period |
| `tail_risk_comparison` | outputs | 95% historical VaR and Expected Shortfall per portfolio |

Column names are made SQL-safe: `%` becomes `_`, and `^GSPC` becomes `_GSPC`.
Unnamed index columns are called `label`. For example, the risk-contribution
percentage column is `Risk_Contribution__`.

## Example queries

```sql
SELECT * FROM performance_comparison;

SELECT label AS asset, Weight, Risk_Contribution__ AS risk_pct
FROM risk_contribution
ORDER BY risk_pct DESC;

SELECT * FROM tail_risk_comparison;
```

## Read these numbers carefully

- **The test window is short.** The out-of-sample period has 48 trading days.
  Annualised return, volatility and Sharpe are extrapolated from that window to
  a full year, so they are very noisy. Treat them as indicative, not as
  reliable estimates.
- **Sharpe uses the standard definition.** It is the mean daily return divided by
  the daily standard deviation, annualised by √252, with a risk-free rate of zero.
  Project 01 uses the same definition, so the two projects agree.
- **Equal weight beats Max_40 on Sharpe and return** over this window. Max_40
  has lower volatility and a smaller maximum drawdown.
