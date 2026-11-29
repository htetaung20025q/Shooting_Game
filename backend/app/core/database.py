import asyncio
import time
from collections.abc import AsyncGenerator

import redis.asyncio as aioredis
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import settings

_is_sqlite = settings.database_url.startswith("sqlite")
engine: AsyncEngine = create_async_engine(
    settings.database_url,
    future=True,
    pool_pre_ping=True,
    **({} if _is_sqlite else {"pool_size": 10, "max_overflow": 20}),
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_db_session() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session


class EphemeralTicketStore:
    """
    Production Redis-first atomic single-use ticket & lock store with automatic
    fallback to an asyncio.Lock-protected in-memory store when Redis is absent.
    """

    def __init__(self) -> None:
        self._redis: aioredis.Redis | None = None
        self._redis_checked = False
        self._lock = asyncio.Lock()
        self._named_locks: dict[str, asyncio.Lock] = {}
        self._memory: dict[str, tuple[str, float]] = {}

    def get_named_lock(self, key: str) -> asyncio.Lock:
        lock = self._named_locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            self._named_locks[key] = lock
        return lock

    async def _get_redis(self) -> aioredis.Redis | None:
        if self._redis_checked:
            return self._redis
        self._redis_checked = True
        try:
            client = aioredis.from_url(
                settings.redis_url,
                decode_responses=True,
                socket_connect_timeout=0.5,
            )
            await client.ping()
            self._redis = client
        except Exception:
            self._redis = None
        return self._redis

    async def store_single_use_ticket(self, ticket: str, payload: str, ttl_sec: int = 30) -> None:
        r = await self._get_redis()
        if r is not None:
            await r.setex(f"ws_ticket:{ticket}", ttl_sec, payload)
            return
        async with self._lock:
            now = time.monotonic()
            expired = [k for k, (_, exp) in self._memory.items() if exp <= now]
            for k in expired:
                self._memory.pop(k, None)
            self._memory[ticket] = (payload, now + ttl_sec)

    async def consume_single_use_ticket(self, ticket: str) -> str | None:
        r = await self._get_redis()
        if r is not None:
            val = await r.getdel(f"ws_ticket:{ticket}")
            return str(val) if val is not None else None
        async with self._lock:
            entry = self._memory.pop(ticket, None)
            if entry is None:
                return None
            payload, exp = entry
            if time.monotonic() > exp:
                return None
            return payload


ticket_store = EphemeralTicketStore()
