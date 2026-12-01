import { expect, test } from "@playwright/test";

test("Robinhood shows masked account choices and saves only explicitly selected accounts", async ({ page }) => {
  await page.route("**/api/settings/modules/robinhood/sign-in", (route) =>
    route.fulfill({ json: { signedIn: true } }));
  await page.route("**/api/settings/robinhood/accounts", (route) =>
    route.fulfill({ json: { signedIn: true, accounts: [
      { value: "individual-choice", type: "Individual", lastFour: "2345" },
      { value: "crypto-choice", type: "Individual · Crypto", lastFour: "0123" },
    ] } }));
  await page.goto("/settings/providers");

  const picker = page.getByRole("group", { name: "Accounts the agent can read" });
  const brokerage = picker.getByRole("checkbox", { name: /Individual · ••••2345/ });
  const crypto = picker.getByRole("checkbox", { name: /Individual · Crypto · ••••0123/ });
  await expect(brokerage).not.toBeChecked();
  await expect(crypto).not.toBeChecked();
  await brokerage.check();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Robinhood saved")).toBeVisible();

  await page.reload();
  await expect(brokerage).toBeChecked();
  await expect(crypto).not.toBeChecked();
});
