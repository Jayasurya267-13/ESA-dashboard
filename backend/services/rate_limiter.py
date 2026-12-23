"""
In-memory sliding-window rate limiter for brute-force login and OTP throttling.
Thread-safe for Uvicorn worker threads.
"""

import time
import threading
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
        """
        Check if request is allowed within window_seconds.
        Returns (allowed, retry_after_seconds).
        """
        now = time.monotonic()
        cutoff = now - window_seconds
        composite_key = (bucket, key)

        with self._lock:
            q = self._events[composite_key]
            while q and q[0] <= cutoff:
                q.popleft()

            if len(q) >= max_requests:
                retry_after = max(1, int(q[0] + window_seconds - now))
                return False, retry_after

            q.append(now)
            return True, 0

    def reset(self, bucket: str, key: str) -> None:
        with self._lock:
            self._events.pop((bucket, key), None)


rate_limiter = SlidingWindowRateLimiter()
