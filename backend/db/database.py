"""
SQLAlchemy database engine, session lifecycle, and lightweight schema initialization.
Configured for SQLite in local development and PostgreSQL compatibility in production.
"""

import logging
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import declarative_base, sessionmaker

from config.settings import settings

logger = logging.getLogger("esa_backend.db")

is_sqlite = settings.DATABASE_URL.startswith("sqlite")

connect_args = {"check_same_thread": False} if is_sqlite else {}

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=True,
    future=True,
)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _enable_sqlite_fk_and_wal(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
Base = declarative_base()


def get_db():
    """FastAPI dependency yielding a scoped SQLAlchemy session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """
    Create tables and run safe forward-compatible column checks.
    """
    import db.models  # noqa: F401
    Base.metadata.create_all(bind=engine)

    # Lightweight schema migration checks for SQLite/Postgres
    if is_sqlite:
        with engine.begin() as conn:
            cols = [row[1] for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()]
            if "shift" not in cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN shift VARCHAR(64) DEFAULT 'Shift A (07:00 - 15:30)'"))
            if "is_demo" not in cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN is_demo BOOLEAN DEFAULT 0"))
            if "last_login_at" not in cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN last_login_at DATETIME"))
            if "avatar" not in cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN avatar VARCHAR(8) DEFAULT 'OP'"))

    logger.info("Authentication database schema initialized (%s)", "SQLite" if is_sqlite else "External RDBMS")
