"""python -m magpie: the web server and the job worker."""

import os
from http.server import ThreadingHTTPServer
from pathlib import Path

from magpie import app
from magpie.api.server import Handler

app.init(Path(os.environ.get("MAGPIE_DATA", Path(__file__).parents[1] / "data")))
app.worker.start()
port = int(os.environ.get("PORT", 8000))
print(f"http://localhost:{port}")
ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
