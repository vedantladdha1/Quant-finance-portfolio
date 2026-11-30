"""
Start the Project 02 SQL dashboard.

Run from VS Code with the "Project 02 SQL dashboard" launch configuration (F5),
or from a terminal in this folder:

    python run_dashboard.py            # http://127.0.0.1:8000
    python run_dashboard.py --reload   # restart automatically when code changes
    python run_dashboard.py --port 8100

The server binds to 127.0.0.1 only, so it is reachable from this machine alone.
"""

import argparse
import webbrowser

import uvicorn


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the Project 02 SQL dashboard.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (keep 127.0.0.1).")
    parser.add_argument("--port", type=int, default=8000, help="Port to serve on.")
    parser.add_argument("--reload", action="store_true", help="Reload on code changes.")
    parser.add_argument("--no-browser", action="store_true", help="Do not open a browser tab.")
    args = parser.parse_args()

    url = f"http://{args.host}:{args.port}/"
    print(f"Dashboard running at {url}  (Ctrl+C to stop)")

    if not args.no_browser:
        webbrowser.open(url)

    uvicorn.run("app:app", host=args.host, port=args.port, reload=args.reload)


if __name__ == "__main__":
    main()
