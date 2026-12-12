import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

describe("App", () => {
  it("mostra o título da página", () => {
    render(<App />);
    expect(
      screen.getByRole("heading", { level: 1, name: /esse link é golpe/i }),
    ).toBeInTheDocument();
  });
});
