import { expect, test } from "./harness/trizum.fixture";

test.describe("Reset password form", () => {
  test("requests a new link without leaving a missing-token page", async ({ harness, page }) => {
    const endpoint = "**/api/auth/request-password-reset";
    await page.route(endpoint, (route) => route.fulfill({ json: { status: true } }));
    await harness.goto("/reset-password");

    await expect(page.getByText("Password reset link is invalid or expired.")).toBeVisible();
    await page.getByRole("textbox", { name: "Email" }).fill("alex@example.com");
    const request = page.waitForRequest(endpoint);
    await page.getByRole("button", { name: "Send a new reset link" }).click();

    expect((await request).postDataJSON()).toEqual({
      email: "alex@example.com",
      redirectTo: "/reset-password",
    });
    await expect(page.getByText("Check your email for the password link")).toBeVisible();
    await expect(page).toHaveURL(/\/reset-password(?:\?|$)/);
  });

  test("a callback error takes precedence over a stale token", async ({ harness, page }) => {
    await harness.goto("/reset-password?error=INVALID_TOKEN&token=stale");

    await expect(page.getByRole("button", { name: "Send a new reset link" })).toBeVisible();
    await expect(page.getByLabel("New password")).toBeHidden();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeHidden();
  });

  test("recovers when the token expires on submit and retries a failed email", async ({
    harness,
    page,
  }) => {
    await page.route("**/api/auth/reset-password", (route) =>
      route.fulfill({ status: 400, json: { code: "INVALID_TOKEN" } }),
    );
    const endpoint = "**/api/auth/request-password-reset";
    await page.route(endpoint, (route) => route.fulfill({ json: { status: true } }));
    await page.route(endpoint, (route) => route.fulfill({ status: 503 }), { times: 1 });
    await harness.goto("/reset-password?token=expired");
    await page.getByLabel("New password").fill("example-test-password");
    await page.getByRole("button", { name: "Update password" }).click();

    await expect(page.getByText("Password reset link is invalid or expired.")).toBeVisible();
    await expect(page).not.toHaveURL(/token=/);
    await expect(page.getByLabel("New password")).toBeHidden();
    const email = page.getByRole("textbox", { name: "Email" });
    const send = page.getByRole("button", { name: "Send a new reset link" });
    await email.fill("alex@example.com");
    await send.click();
    await expect(page.getByText("Could not send password email")).toBeVisible();
    await expect(email).toHaveValue("alex@example.com");
    await send.click();
    await expect(page.getByText("Check your email for the password link")).toBeVisible();
  });

  test("keeps the password for a retry after an unrelated server error", async ({
    harness,
    page,
  }) => {
    const endpoint = "**/api/auth/reset-password";
    await page.route(endpoint, (route) => route.fulfill({ json: { status: true } }));
    await page.route(endpoint, (route) => route.fulfill({ status: 503 }), { times: 1 });
    await harness.goto("/reset-password?token=test-token");

    const password = page.getByLabel("New password");
    const update = page.getByRole("button", { name: "Update password" });
    await password.fill("example-test-password");
    await update.click();
    await expect(page.getByText("Could not reset password")).toBeVisible();
    await expect(password).toHaveValue("example-test-password");
    await update.click();
    await expect(page).toHaveURL(/\/settings(?:\?|$)/);
  });

  test("keeps the entered password when validation fails", async ({ harness, page }) => {
    const invalidPassword = "short";

    await harness.goto("/reset-password?token=test-token");
    await expect(page.getByRole("heading", { name: "Reset password" })).toBeVisible();

    const passwordField = page.getByLabel("New password");

    await passwordField.fill(invalidPassword);
    await page.getByRole("button", { name: "Update password" }).click();

    await expect(page).toHaveURL(/\/reset-password\?(?:.*&)?token=test-token(?:&.*)?$/);
    await expect(passwordField).toHaveValue(invalidPassword);
    await expect(page.getByText("Password must be at least 8 characters")).toBeVisible();
  });
});
