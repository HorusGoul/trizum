// Development only: a panel for driving the stack by hand. Never rendered in a build.

import { useState, useSyncExternalStore, type ReactNode } from "react";
import type { AnyRouter } from "@trizum/router";
import type { Stack, StackEntry } from "@trizum/router/stack";
import type { BackGesture, StackPresenter } from "@trizum/stack-motion";

export function StackDebugPanel<Router extends AnyRouter>({
  coordinator,
  presenter,
  backGesture,
  initiallyOpen,
}: {
  coordinator: Stack<Router>;
  presenter: StackPresenter<Router>;
  backGesture: BackGesture;
  initiallyOpen: boolean;
}) {
  const stack = useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot);
  const state = useSyncExternalStore(presenter.subscribe, presenter.getState);
  const gesture = useSyncExternalStore(backGesture.subscribe, backGesture.getState);
  const [open, setOpen] = useState(initiallyOpen);

  const describe = (label: string, entry: StackEntry<Router> | undefined) =>
    entry
      ? `${label} #${entry.id} ${entry.presentation}${entry.synthetic ? "(backdrop)" : ""} @${entry.index}${entry.currentIndex > entry.index ? `..${entry.currentIndex}` : ""} y=${Math.round(entry.scrollY)} ${entry.location.href}`
      : `${label} —`;

  return (
    <div
      style={{
        position: "fixed",
        right: 8,
        // Clear of bottom sheets and of the close and menu buttons in the top corners.
        top: 96,
        zIndex: 2147483001,
        width: open ? 300 : "auto",
        padding: 8,
        borderRadius: 12,
        background: "rgb(20 20 20 / 0.92)",
        color: "#e5e5e5",
        font: "11px/1.4 ui-monospace, monospace",
      }}
    >
      <button type="button" onClick={() => setOpen(!open)} style={{ fontWeight: 700 }}>
        stack navigator {open ? "▾" : "▸"}
      </button>
      {open ? (
        <>
          <label style={{ display: "block", marginTop: 6 }}>
            back gesture progress (stand-in for Android predictive back)
            <input
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={gesture.progress}
              style={{ width: "100%" }}
              onChange={(event) => {
                backGesture.begin();
                backGesture.update(Number(event.currentTarget.value));
              }}
              onPointerUp={() => backGesture.end(backGesture.getState().progress > 0.5)}
            />
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "4px 0" }}>
            <PanelButton
              onClick={() => {
                backGesture.begin();
                backGesture.update(0.5);
              }}
            >
              hold 50%
            </PanelButton>
            <PanelButton onClick={() => backGesture.end(true)}>commit</PanelButton>
            <PanelButton onClick={() => backGesture.end(false)}>cancel</PanelButton>
            <PanelButton onClick={() => coordinator.history.back()}>history.back()</PanelButton>
          </div>
          <div style={{ display: "flex", gap: 6, margin: "4px 0" }}>
            <PanelButton
              onClick={() =>
                presenter.setSettings({ style: state.settings.style === "ios" ? "android" : "ios" })
              }
            >
              style: {state.settings.style}
            </PanelButton>
            <PanelButton
              onClick={() =>
                presenter.setSettings({
                  below: state.settings.below === "hidden" ? "warm" : "hidden",
                })
              }
            >
              below: {state.settings.below}
            </PanelButton>
          </div>
          <pre
            data-stack-debug-state
            style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-all" }}
          >
            {[
              `gesture target ${gesture.target ?? "—"}  progress ${gesture.progress.toFixed(2)}`,
              `stack phase ${state.phase}`,
              `reveal ${state.revealMs ?? "—"}ms  push wait ${state.pushWaitMs ?? "—"}ms  stall ${state.mainThreadStallMs ?? "—"}ms`,
              describe("top    ", stack.top),
              describe("below  ", stack.below),
              describe("leaving", stack.leaving),
              "",
              ...stack.log,
            ].join("\n")}
          </pre>
        </>
      ) : null}
    </div>
  );
}

function PanelButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ padding: "2px 6px", borderRadius: 6, background: "#404040" }}
    >
      {children}
    </button>
  );
}
