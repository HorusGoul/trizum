// TanStack refreshes defaults from sync until the first touch. Compare edits
// with the last values actually shown, even if a newer sync arrives during editing.
export function trackUntouchedValues<T>(
  form: {
    readonly state: { isTouched: boolean; values: T };
    readonly store: { subscribe(listener: () => void): { unsubscribe(): void } };
  },
  onBaseline: (values: T) => void,
) {
  function update() {
    if (!form.state.isTouched) onBaseline(form.state.values);
  }

  update();
  const subscription = form.store.subscribe(update);

  return () => subscription.unsubscribe();
}
