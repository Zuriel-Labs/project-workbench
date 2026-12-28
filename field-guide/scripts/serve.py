#!/usr/bin/env python3
"""Loopback only; local preview, not production authentication."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import argparse, functools
p=argparse.ArgumentParser(); p.add_argument('--port',type=int,default=8765);p.add_argument('--fixtures',action='store_true');a=p.parse_args()
root=Path(__file__).resolve().parents[1]
folder=root if a.fixtures else root/'dist'
server=ThreadingHTTPServer(('127.0.0.1',a.port),functools.partial(SimpleHTTPRequestHandler,directory=str(folder)))
print('Open http://127.0.0.1:'+str(server.server_port),flush=True)
server.serve_forever()
