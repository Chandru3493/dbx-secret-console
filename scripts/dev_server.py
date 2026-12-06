"""Minimal local SPA static server for apps/web/public with path-based route fallback."""

import argparse
import posixpath
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote


class SpaRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, directory: str, allowed_files: set[str], **kwargs):
        self.allowed_files = allowed_files
        super().__init__(*args, directory=directory, **kwargs)

    def do_GET(self):
        raw_path = unquote(self.path.split("?", 1)[0].split("#", 1)[0])
        normalized = posixpath.normpath("/" + raw_path).lstrip("/")

        if normalized in self.allowed_files:
            self.path = "/" + normalized
            return super().do_GET()

        if "." in posixpath.basename(normalized):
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

    web_root = Path(args.directory).resolve()
    allowed_files = {
        p.relative_to(web_root).as_posix()
        for p in web_root.rglob("*")
        if p.is_file()
    }

    handler = lambda *a, **kw: SpaRequestHandler(
        *a, directory=str(web_root), allowed_files=allowed_files, **kw
    )
    server = ThreadingHTTPServer((args.host, args.port), handler)
    print(f"Serving SPA at http://{args.host}:{args.port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
