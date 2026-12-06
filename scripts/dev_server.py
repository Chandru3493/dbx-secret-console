"""Minimal local SPA static server for apps/web with path-based route fallback."""

import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote


class SpaRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, directory: str, **kwargs):
        self.web_root = Path(directory).resolve()
        super().__init__(*args, directory=directory, **kwargs)

    def do_GET(self):
        clean_path = unquote(self.path.split("?", 1)[0].split("#", 1)[0]).lstrip("/")
        candidate = (self.web_root / clean_path).resolve()

        # Serve real static files inside web_root; fall back to index.html for SPA routes.
        is_inside_root = self.web_root == candidate or self.web_root in candidate.parents
        if clean_path and is_inside_root and candidate.is_file():
            return super().do_GET()

        # Reject missing static asset extensions with 404 instead of returning HTML.
        if "." in Path(clean_path).name:
            self.send_error(404, "File not found")
            return

        self.path = "/index.html"
        return super().do_GET()


def main():
    parser = argparse.ArgumentParser(description="Local SPA dev server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8788)
    parser.add_argument("--directory", default="apps/web/public")
    args = parser.parse_args()

    handler = lambda *a, **kw: SpaRequestHandler(*a, directory=args.directory, **kw)
    server = ThreadingHTTPServer((args.host, args.port), handler)
    print(f"Serving SPA at http://{args.host}:{args.port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
