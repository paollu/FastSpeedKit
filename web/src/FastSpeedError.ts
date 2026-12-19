export type FastSpeedErrorCode = "invalidResponse" | "noTargets" | "failed";

export class FastSpeedError extends Error {
  readonly code: FastSpeedErrorCode;

  constructor(code: FastSpeedErrorCode, message: string) {
    super(message);
    this.name = "FastSpeedError";
    this.code = code;
    // Restore prototype chain when targeting ES2015 for older TV WebViews.
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static invalidResponse(message = "FAST target discovery failed"): FastSpeedError {
    return new FastSpeedError("invalidResponse", message);
  }

  static noTargets(
    message = "FAST did not return any usable download targets"
  ): FastSpeedError {
    return new FastSpeedError("noTargets", message);
  }

  static failed(message = "No download data was measured"): FastSpeedError {
    return new FastSpeedError("failed", message);
  }
}
