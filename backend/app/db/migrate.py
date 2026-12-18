"""Tiny schema guard.

`Base.metadata.create_all` creates missing *tables* but never touches an existing
one, so the columns added with the video studio (contents.provider) and the new
video_jobs / video_assets tables need a nudge on databases that were created
before this feature existed. Deliberately additive only: no drops, no renames.
"""

from __future__ import annotations

from sqlalchemy import inspect, text

from app.db.database import Base, engine


def ensure_schema() -> list[str]:
    """Create missing tables and add the new columns. Returns applied steps."""
    applied: list[str] = []
    try:
        Base.metadata.create_all(bind=engine)
        applied.append("create_all")
    except Exception as exc:  # pragma: no cover
        print(f"[migrate] create_all failed: {exc}")
        return applied

    dialect = engine.dialect.name
    try:
        existing = {
            table: {column["name"] for column in inspect(engine).get_columns(table)}
            for table in inspect(engine).get_table_names()
        }
    except Exception as exc:  # pragma: no cover
        print(f"[migrate] introspection failed: {exc}")
        return applied

    if "contents" in existing and "provider" not in existing["contents"]:
        sql = (
            "ALTER TABLE contents ADD COLUMN IF NOT EXISTS provider VARCHAR"
            if dialect == "postgresql"
            else "ALTER TABLE contents ADD COLUMN provider VARCHAR"
        )
        try:
            with engine.begin() as conn:
                conn.execute(text(sql))
            applied.append("contents.provider")
        except Exception as exc:
            print(f"[migrate] could not add contents.provider: {exc}")

    return applied
