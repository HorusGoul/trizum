import type { Page } from "@playwright/test";

export async function mockPasswordSignIn(page: Page) {
  let signedIn = false;

  const user = {
    id: "password-login",
    name: "Alex",
    email: "alex@example.com",
    emailVerified: true,
    image: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await page.route("**/api/auth/get-session**", (route) =>
    route.fulfill({ json: signedIn ? { user, session: { userId: user.id } } : null }),
  );
  await page.route("**/api/auth/list-accounts", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/cloud-sync/settings", (route) =>
    route.fulfill({
      json: {
        settings:
          route.request().method() === "PUT"
            ? { ...route.request().postDataJSON(), updatedAt: Date.now() }
            : null,
      },
    }),
  );
  await page.route("**/api/auth/sign-in/email", (route) => {
    signedIn = true;

    return route.fulfill({ json: { user } });
  });

  return user;
}
