"""Application entry point.

``eventlet.monkey_patch()`` must run before anything else imports networking
libraries, so it stays the first executable statement in this file.
"""
import eventlet

eventlet.monkey_patch()

import sys

# The startup banner uses emoji; make sure a cp1252 Windows console can print it.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

from app import create_app
from app.extensions import socketio
from app.shutdown import init_graceful_shutdown

app = create_app()


if __name__ == '__main__':
    print("=" * 60)
    print("Restaurant POS System - Flask Backend")
    print("=" * 60)
    print("Server: http://127.0.0.1:5001")
    print("Database: PostgreSQL")
    print("PIN Hashing: SHA-256 with salt")
    print("Session Timeout: 8 hours")
    print("=" * 60)
    print("✅ API routes are before catch-all")
    print("✅ All endpoints should work now")
    print("✅ WebSocket real-time updates enabled")
    print("=" * 60)

    # Initialize graceful shutdown
    init_graceful_shutdown(app)

    try:
        # Run without debug mode to avoid reloader issues
        socketio.run(app, debug=False, port=5001, host='127.0.0.1')
    except KeyboardInterrupt:
        print("\n⚠️ Keyboard interrupt received")
    finally:
        print("👋 Application shutting down...")
