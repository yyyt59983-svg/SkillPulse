"""In-process real-time hub.

Sync route handlers run in a worker thread, so ``broadcast`` hands the send to
the application event loop with ``call_soon_threadsafe``. One uvicorn worker
keeps every connected device in the same process.
"""

import asyncio
from collections import defaultdict
from typing import Any

from fastapi import WebSocket


class RealtimeHub:
    def __init__(self) -> None:
        self.loop: asyncio.AbstractEventLoop | None = None
        self.connections: dict[int, set[WebSocket]] = defaultdict(set)

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self.loop = loop

    async def connect(self, user_id: int, websocket: WebSocket) -> None:
        await websocket.accept()
        self.connections[user_id].add(websocket)

    def disconnect(self, user_id: int, websocket: WebSocket) -> None:
        sockets = self.connections.get(user_id)
        if sockets is not None:
            sockets.discard(websocket)
            if not sockets:
                self.connections.pop(user_id, None)

    async def send_user(self, user_id: int, event: dict[str, Any]) -> None:
        for websocket in list(self.connections.get(user_id, set())):
            try:
                await websocket.send_json(event)
            except Exception:  # noqa: BLE001 - a dead socket must not stop other sends
                self.disconnect(user_id, websocket)

    def broadcast(self, event: dict[str, Any], user_ids: list[int] | None = None) -> None:
        """Send an event to every connected client, or only to ``user_ids``."""
        loop = self.loop
        if loop is None or loop.is_closed():
            return
        targets = list(self.connections.keys()) if user_ids is None else list(user_ids)
        for user_id in targets:
            if user_id not in self.connections:
                continue
            loop.call_soon_threadsafe(asyncio.ensure_future, self.send_user(user_id, event))


hub = RealtimeHub()
