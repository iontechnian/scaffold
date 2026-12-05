import { describe, expect, it, vi } from "vitest";
import { ApiError, AuthRequired } from "../src/api";
import { failureMessage } from "../src/api-failure";

describe("dialog failures (SCAFF-13)", () => {
  it("asks for sign-in on an expired session and shows nothing", () => {
    const signIn = vi.fn();
    expect(failureMessage(new AuthRequired("Sign in"), signIn)).toBeNull();
    expect(signIn).toHaveBeenCalledOnce();
  });

  it("shows the server's message with its hint otherwise", () => {
    const signIn = vi.fn();
    expect(failureMessage(new ApiError("No such space.", "Pick one from get_overview."), signIn)).toBe("No such space. Pick one from get_overview.");
    expect(failureMessage(new ApiError("Refused."), signIn)).toBe("Refused.");
    expect(failureMessage(new Error("Network down"), signIn)).toBe("Network down");
    expect(signIn).not.toHaveBeenCalled();
  });

  it("shows an expired session like any failure when there is no sign-in callback", () => {
    expect(failureMessage(new AuthRequired("Sign in required."))).toBe("Sign in required.");
  });
});
