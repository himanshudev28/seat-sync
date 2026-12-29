import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import AuthCallback from "../AuthCallback";
import { OAUTH_ERRORS } from "@/components/authErrors";

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ refresh: vi.fn() }) }));
afterEach(() => window.history.replaceState(null, "", "/"));

const open = (code: string) => {
  window.history.replaceState(null, "", `/auth/callback?error=${encodeURIComponent(code)}`);
  render(<MemoryRouter><AuthCallback /></MemoryRouter>);
};

describe("AuthCallback errors", () => {
  it.each(Object.entries(OAUTH_ERRORS))("keeps the message for %s", (code, message) => {
    open(code);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
  });

  it.each(["Call 1800-000 to unlock your account", "toString", "__proto__"])("never shows the unknown value %s", (code) => {
    open(code);
    expect(screen.getByRole("alert")).toHaveTextContent("Sign-in didn't complete. Please try again.");
    expect(document.body).not.toHaveTextContent(code);
  });
});
