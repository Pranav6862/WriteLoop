"""Test bootstrap.

These are unit tests for pure logic; they must not need Postgres, a GPU or a
network. The env is set before anything imports ``app.core.config``, because
settings are read once at import time.
"""

import os

os.environ.setdefault("DATABASE_URL", "sqlite:///./writeloop_test.db")
os.environ.setdefault("VIDEO_STUB", "true")
os.environ.setdefault("AGENT_STUB", "false")
