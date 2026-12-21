// @vitest-environment jsdom

import { I18nProvider } from "@lingui/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { toast } from "sonner";
import { expect, test, vi } from "vite-plus/test";
import { initializeI18n } from "#src/lib/i18n.ts";
import { createDeferred } from "#src/lib/testing/createDeferred.ts";
import type { NativeAppUpdateState, performNativeAppUpdate } from "#src/lib/nativeAppUpdate.ts";
import { PwaUIProvider } from "../PwaUIProvider.tsx";
import { UpdateControllerNative } from "../UpdateControllerNative.tsx";
import { UpdateRow } from "./UpdateRow.tsx";

test("reports a manual store check and offers the available update without installing it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const pending = createDeferred<NativeAppUpdateState>();

  const check = vi
    .fn<() => Promise<NativeAppUpdateState>>()
    .mockResolvedValue({ updateAction: null });

  const install = vi.fn<typeof performNativeAppUpdate>().mockResolvedValue({ status: "canceled" });
  vi.spyOn(toast, "loading").mockReturnValue("checking");
  vi.spyOn(toast, "success").mockReturnValue("success");

  try {
    await act(async () =>
      root.render(
        <I18nProvider i18n={initializeI18n("es")}>
          <PwaUIProvider>
            <UpdateControllerNative
              subscribeToAppState={async () => ({ remove: async () => {} })}
              updates={{
                getNativeAppUpdateState: check,
                performNativeAppUpdate: install,
                resumeNativeAppUpdate: async () => ({ status: "unavailable" }),
              }}
            >
              <UpdateRow />
            </UpdateControllerNative>
          </PwaUIProvider>
        </I18nProvider>,
      ),
    );
    expect(toast.loading).not.toHaveBeenCalled();
    const button = () => container.querySelector("button")!;
    check.mockReturnValueOnce(pending.promise);
    await act(async () => button().click());
    expect(button().disabled).toBe(true);
    expect(button().textContent).toContain("Comprobando actualizaciones");
    await act(async () => pending.resolve({ updateAction: null }));
    expect(toast.success).toHaveBeenCalledWith("No hay actualizaciones disponibles", {
      id: "checking",
    });
    expect(button().disabled).toBe(false);

    check.mockResolvedValueOnce({ updateAction: "install" });
    await act(async () => button().click());
    expect(toast.success).toHaveBeenCalledWith("Actualización disponible", { id: "checking" });
    expect(button().textContent).toContain("Actualizar");
    expect(install).not.toHaveBeenCalled();
    await act(async () => button().click());
    expect(install).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
