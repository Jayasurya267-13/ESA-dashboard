"""
Lightweight thread-safe sliding-window rate limiter for public API protection.
Prevents spam/abuse on public predictive maintenance endpoints without requiring user login.
"""

import threading
import time
from collections import defaultdict, deque
from typing import Deque, Dict, Tuple


class SlidingWindowRateLimiter:
    def __init__(self):
        self._lock = threading.Lock()
        self._events: Dict[Tuple[str, str], Deque[float]] = defaultdict(deque)

    def check_and_record(
        self,
        bucket: str,
        key: str,
        max_requests: int,
        window_seconds: int,
    ) -> Tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - window_seconds
        composite = (bucket, key)

        with self._lock:
            q = self._events[composite]
            while q and q[0] <= cutoff:
                q.popleft()

            if len(q) >= max_requests:
                retry_after = max(1, int(q[0] + window_seconds - now))
                return False, retry_after

            q.append(now)
            return True, 0


rate_limiter = SlidingWindowRateLimiter()
