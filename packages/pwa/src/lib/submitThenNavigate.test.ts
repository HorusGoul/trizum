import { describe, expect, test, vi } from "vite-plus/test";
import { createSubmissionState, submitThenNavigate } from "./submitThenNavigate.ts";

function deferred() {
  let resolve!: () => void;

  const promise = new Promise<void>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

describe("submitThenNavigate", () => {
  test("ignores repeated taps while navigation is pending and after it finishes", async () => {
    const state = createSubmissionState<string>();
    const navigation = deferred();
    const submit = vi.fn<() => Promise<string>>(async () => "party-1");
    const navigate = vi.fn<(value: string) => Promise<void>>(() => navigation.promise);

    const first = submitThenNavigate(state, { submit, navigate });

    await expect(submitThenNavigate(state, { submit, navigate })).resolves.toBe("busy");
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    await expect(submitThenNavigate(state, { submit, navigate })).resolves.toBe("busy");

    navigation.resolve();

    await expect(first).resolves.toBe("navigated");
    await expect(submitThenNavigate(state, { submit, navigate })).resolves.toBe("busy");
    expect(submit).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledExactlyOnceWith("party-1");
  });

  test("unlocks after a failed submit so the user can try again", async () => {
    const state = createSubmissionState<string>();

    const submit = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("flush failed"))
      .mockResolvedValueOnce("party-1");

    const navigate = vi.fn<(value: string) => void>();

    await expect(submitThenNavigate(state, { submit, navigate })).rejects.toThrow("flush failed");
    expect(state).toEqual({ isBusy: false, completed: null });
    expect(navigate).not.toHaveBeenCalled();

    await expect(submitThenNavigate(state, { submit, navigate })).resolves.toBe("navigated");
    expect(submit).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("party-1");
  });

  test("retries only navigation after it fails, without submitting again", async () => {
    const state = createSubmissionState<string>();
    const submit = vi.fn<() => Promise<string>>(async () => "party-1");

    const navigate = vi
      .fn<(value: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error("navigation failed"))
      .mockResolvedValueOnce(undefined);

    await expect(submitThenNavigate(state, { submit, navigate })).rejects.toThrow(
      "navigation failed",
    );
    expect(state).toEqual({ isBusy: false, completed: { value: "party-1" } });

    await expect(submitThenNavigate(state, { submit, navigate })).resolves.toBe("navigated");
    expect(submit).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenLastCalledWith("party-1");
  });
});
