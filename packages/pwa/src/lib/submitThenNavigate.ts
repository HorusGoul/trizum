/**
 * Tracks one form submission that stores something and then navigates away. Keep it in a
 * ref: it changes synchronously, so a second tap before React re-renders is ignored.
 */
export interface SubmissionState<T> {
  /** Set from the first tap until navigation fails or the submission is rejected. */
  isBusy: boolean;
  /** The stored result, kept so a failed navigation is retried without storing again. */
  completed: { value: T } | null;
}

export function createSubmissionState<T>(): SubmissionState<T> {
  return { isBusy: false, completed: null };
}

/**
 * Runs `submit` at most once successfully, then `navigate` with its result.
 *
 * - Returns `"busy"` without doing anything while an earlier call is still running or has
 *   already navigated, so the form stays locked through a pending navigation.
 * - When `submit` throws, the form is unlocked and the error is rethrown.
 * - When `navigate` throws, the form is unlocked and the error is rethrown, but the result is
 *   kept: the next call only retries `navigate`.
 */
export async function submitThenNavigate<T>(
  state: SubmissionState<T>,
  {
    submit,
    navigate,
  }: {
    submit: () => Promise<T>;
    navigate: (value: T) => void | Promise<void>;
  },
): Promise<"busy" | "navigated"> {
  if (state.isBusy) return "busy";

  state.isBusy = true;

  try {
    if (!state.completed) state.completed = { value: await submit() };

    await navigate(state.completed.value);
  } catch (error) {
    state.isBusy = false;

    throw error;
  }

  return "navigated";
}
