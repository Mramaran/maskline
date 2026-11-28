// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Markdown } from "./Markdown";

afterEach(cleanup);

const values = { "[PERSON_1]": "Priya Raman" };

test("draws a heading, bold text and a list", () => {
  const { container } = render(<Markdown masked={"# Title\n\n**bold** and\n\n- one\n- two"} values={values} view="yours" />);
  expect(screen.getByRole("heading", { name: "Title" })).toBeInTheDocument();
  expect(container.querySelector("strong")).toHaveTextContent("bold");
  expect(container.querySelectorAll("li")).toHaveLength(2);
});

test("draws a GFM table with placeholders restored or peekable", () => {
  const md = "| a | b |\n|---|---|\n| [PERSON_1] | 2 |";
  const yours = render(<Markdown masked={md} values={values} view="yours" />);
  expect(yours.container.querySelector("table")).not.toBeNull();
  expect(yours.container.querySelector("td")).toHaveTextContent("Priya Raman");
  yours.unmount();
  const ai = render(<Markdown masked={md} values={values} view="ai" />);
  const ph = ai.container.querySelector("td .ph");
  expect(ph).toHaveTextContent("[PERSON_1]");
});

test("a placeholder inside bold restores inside <strong>", () => {
  const { container } = render(<Markdown masked={"**[PERSON_1]**"} values={values} view="yours" />);
  expect(container.querySelector("strong")).toHaveTextContent("Priya Raman");
});

test("placeholders inside inline code and code blocks restore", () => {
  const { container } = render(<Markdown masked={"`[PERSON_1]`\n\n```\nhello [PERSON_1]\n```"} values={values} view="yours" />);
  const codes = container.querySelectorAll("code");
  expect(codes).toHaveLength(2);
  codes.forEach((c) => expect(c).toHaveTextContent("Priya Raman"));
});

test("raw HTML is shown as text, never as elements", () => {
  const { container } = render(<Markdown masked={'<img src=x onerror="alert(1)"> <script>x</script>'} values={values} view="yours" />);
  expect(container.querySelector("img, script")).toBeNull();
  expect(container.textContent).toContain("<script>");
});

test("images are not drawn and a restored value never enters a URL", () => {
  const { container } = render(<Markdown masked={"![chart](http://x.test/[PERSON_1])"} values={values} view="yours" />);
  expect(container.querySelector("img")).toBeNull();
  expect(container.textContent).toContain("chart");
  expect(container.innerHTML).not.toContain("x.test/Priya");
});

test("links keep only http, https and mailto targets", () => {
  const { container } = render(<Markdown masked={"[a](javascript:alert(1)) [b](https://ok.test)"} values={values} view="yours" />);
  const b = screen.getByRole("link", { name: "b" });
  expect(b).toHaveAttribute("href", "https://ok.test");
  expect(b).toHaveAttribute("target", "_blank");
  expect(b).toHaveAttribute("rel", "noreferrer noopener");
  for (const el of container.querySelectorAll("[href]")) expect(el.getAttribute("href")!.startsWith("javascript")).toBe(false);
});
