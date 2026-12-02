"""Shared extension instances.

They are created here without an app and bound in :func:`app.factory.create_app`
so modules can import them without circular imports.
"""
from flask_socketio import SocketIO

socketio = SocketIO()
