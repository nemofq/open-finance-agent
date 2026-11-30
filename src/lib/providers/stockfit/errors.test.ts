import { describe, expect, it } from "vitest";
import { fixtureBody } from "./responses.fixture";
import { assertStockfitData, stockfitProblem } from "./errors";

describe("StockFit refusals", () => {
  it("passes data through", () => {
    expect(stockfitProblem(fixtureBody("financials_income_statement") ?? "")).toBeNull();
    expect(stockfitProblem(fixtureBody("price_history") ?? "")).toBeNull();
    expect(stockfitProblem("[]")).toBeNull();
  });

  it("reads an error envelope as a failure", () => {
    expect(stockfitProblem(JSON.stringify({ error: "Daily quota exceeded" }))).toBe("Daily quota exceeded");
    expect(stockfitProblem(JSON.stringify({ error: { code: 429, message: "Too many requests" } }))).toBe("Too many requests");
  });

  it("reads a short plain-text notice as a failure, and long text as data", () => {
    expect(stockfitProblem("Rate limit exceeded. Try again in 60 seconds.")).toBe("Rate limit exceeded. Try again in 60 seconds.");
    expect(stockfitProblem(`Item 1A. Risk factors. ${"Tariffs and import quota changes may affect margins. ".repeat(20)}`)).toBeNull();
    expect(stockfitProblem("Fixture Corp makes fixtures.")).toBeNull();
  });

  it("throws with the tool name, so the model sees a failed call", () => {
    expect(() => assertStockfitData("filings", '{"error":"quota exceeded"}')).toThrow("StockFit filings: quota exceeded");
    expect(() => assertStockfitData("filings", "[]")).not.toThrow();
  });
});
