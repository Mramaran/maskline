// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { createMasker } from "./lib/masker";

// The real model is 12 MB; these tests only need to know whether a page asks for it.
vi.mock("./lib/masker", () => ({ createMasker: vi.fn(() => new Promise(() => {})) }));

// Braces matter: a function returned from beforeEach (mockClear returns the mock) would be run as cleanup.
beforeEach(() => {
  vi.mocked(createMasker).mockClear();
});
afterEach(cleanup);

const open = (path: string) => {
  window.history.replaceState(null, "", path);
  render(<App />);
};

test.each(["/", "/verify", "/terms", "/privacy"])("%s says this is a hackathon demo, not a commercial product", (path) => {
  open(path);
  expect(within(screen.getByRole("contentinfo")).getByText(/not a commercial product/i)).toBeInTheDocument();
});
test.each([
  ["Terms and conditions", "/terms"],
  ["Privacy policy", "/privacy"],
])("the footer's %s link opens in a new tab, so an open chat or paid retry is kept", (name, href) => {
  open("/");
  const link = within(screen.getByRole("contentinfo")).getByRole("link", { name });
  expect(link).toHaveAttribute("href", href);
  expect(link).toHaveAttribute("target", "_blank");
});
test.each([
  ["/terms", "Terms and conditions"],
  ["/privacy", "Privacy policy"],
])("%s opens without loading the masking model", (path, heading) => {
  open(path);
  expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
  expect(createMasker).not.toHaveBeenCalled();
});
