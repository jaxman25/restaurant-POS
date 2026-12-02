"""Graceful shutdown handling."""
import logging
import signal
import sys
import threading

from app.logging_config import logger

class GracefulShutdown:
    """Handle graceful shutdown of the Flask application"""
    
    def __init__(self, app):
        self.app = app
        self.shutdown_event = threading.Event()
        self._setup_signal_handlers()
    
    def _setup_signal_handlers(self):
        """Setup signal handlers for SIGINT and SIGTERM"""
        signal.signal(signal.SIGINT, self._handle_shutdown_signal)
        signal.signal(signal.SIGTERM, self._handle_shutdown_signal)
        logger.info("✅ Graceful shutdown handlers initialized")
    
    def _handle_shutdown_signal(self, signum, frame):
        """Handle shutdown signals"""
        signal_name = signal.Signals(signum).name
        logger.info(f"📡 Received {signal_name} signal, initiating graceful shutdown...")
        self.shutdown_event.set()
        self._graceful_shutdown()
    
    def _graceful_shutdown(self):
        """Perform graceful shutdown operations"""
        logger.info("🛑 Starting graceful shutdown...")
        
        # 1. Close all database connections
        self._close_db_connections()
        
        # 2. Flush any pending logs
        self._flush_logs()
        
        logger.info("✅ Graceful shutdown completed")
        sys.exit(0)
    
    def _close_db_connections(self):
        """Close all database connection pools"""
        try:
            from db import close_all_connections
            close_all_connections()
            logger.info("✅ Database connections closed")
        except Exception as e:
            logger.error(f"❌ Error closing database connections: {e}")
    
    def _flush_logs(self):
        """Flush all logging handlers"""
        try:
            for handler in logging.getLogger().handlers:
                handler.flush()
            logger.info("✅ Logs flushed")
        except Exception as e:
            logger.error(f"Error flushing logs: {e}")
    
    def is_shutting_down(self):
        """Check if shutdown is in progress"""
        return self.shutdown_event.is_set()


graceful_shutdown = None


def init_graceful_shutdown(app):
    """Initialize graceful shutdown for the application"""
    global graceful_shutdown
    graceful_shutdown = GracefulShutdown(app)
    return graceful_shutdown
