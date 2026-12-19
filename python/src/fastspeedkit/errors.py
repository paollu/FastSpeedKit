from __future__ import annotations

from enum import Enum


class FastSpeedErrorCode(str, Enum):
    INVALID_RESPONSE = "invalidResponse"
    NO_TARGETS = "noTargets"
    FAILED = "failed"


class FastSpeedError(Exception):
    def __init__(self, code: FastSpeedErrorCode, message: str) -> None:
        super().__init__(message)
        self.code = code

    @classmethod
    def invalid_response(
        cls, message: str = "FAST target discovery failed"
    ) -> FastSpeedError:
        return cls(FastSpeedErrorCode.INVALID_RESPONSE, message)

    @classmethod
    def no_targets(
        cls, message: str = "FAST did not return any usable download targets"
    ) -> FastSpeedError:
        return cls(FastSpeedErrorCode.NO_TARGETS, message)

    @classmethod
    def failed(cls, message: str = "No download data was measured") -> FastSpeedError:
        return cls(FastSpeedErrorCode.FAILED, message)
