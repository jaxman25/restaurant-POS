"""Logging configuration shared by the app and the admin tools."""
import logging
import os
import sys
from datetime import datetime
from logging.handlers import RotatingFileHandler

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Same logger name the app used before the split, so log lines are unchanged.
logger = logging.getLogger('app')

_configured = False


def configure_logging():
    """Set up rotating + daily file handlers and console output (idempotent)."""
    global _configured
    if _configured:
        return logger

    # Emoji end up in log lines and startup output; a cp1252 Windows console
    # would otherwise raise UnicodeEncodeError and abort pool setup.
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding='utf-8', errors='replace')
        except Exception:
            pass

    logs_dir = os.path.join(BASE_DIR, 'logs')
    if not os.path.exists(logs_dir):
        os.makedirs(logs_dir)

    formatter = logging.Formatter('%(asctime)s - %(name)s - %(levelname)s - %(message)s')

    # Create rotating file handler (10MB, 10 backups)
    rotating_handler = RotatingFileHandler(
        os.path.join(logs_dir, 'app.log'),
        maxBytes=10 * 1024 * 1024,
        backupCount=10,
        encoding='utf-8'
    )
    rotating_handler.setFormatter(formatter)

    # Create daily log file handler (for easy daily review)
    daily_handler = logging.FileHandler(
        os.path.join(logs_dir, f'app_{datetime.now().strftime("%Y%m%d")}.log'),
        encoding='utf-8'
    )
    daily_handler.setFormatter(formatter)

    logging.basicConfig(
        level=logging.DEBUG,
        handlers=[rotating_handler, daily_handler, logging.StreamHandler(sys.stdout)]
    )

    _configured = True
    logger.info("Restaurant POS System starting up...")
    return logger
