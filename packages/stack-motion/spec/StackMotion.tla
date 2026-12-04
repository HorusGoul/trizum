---- MODULE StackMotion ----
\* How the presenter (src/stackPresenter.tsx) and the stack (@trizum/router/stack) take turns.
\*
\* The stack decides what is on screen; the presenter animates it. They meet in four places:
\* the presenter's `sync`, which runs after every change of the stack, and the stack's
\* `finishTransition`, `popWithoutTransition` and the history pops that land later.
\*
\* What is modelled is the order of those events, not positions or springs: an animation is
\* a thing that is running until it is done.
EXTENDS Naturals

CONSTANTS
  MaxDepth,          \* how many screens the model lets the stack hold
  AbandonWhenStackMoves  \* FALSE: the presenter as it was before the fixes this model led to

VARIABLES
  depth,        \* screens on the stack
  transition,   \* the stack's unfinished transition: "none", "push" or "pop"
  leaving,      \* the stack still holds a screen that is animating out
  skip,         \* the stack was told the next pop was already animated by a gesture
  pops,         \* history pops requested and not landed yet; the browser applies them later
  dirty,        \* the stack changed and the presenter has not synced yet
  phase,        \* the presenter: "idle", "gesture", "settling", "push" or "pop"
  commitSettle, \* the settle in progress will pop when it finishes
  committed,    \* that settle finished and is waiting for its pop to land
  flashed,      \* a screen that was animated away was shown again before its pop landed
  moved,        \* the top of the stack changed since the gesture in progress began
  sheet,        \* a sheet is open over the top screen; it answers the next Back
  inside        \* since the gesture committed, the stack answered a Back that left the top in place

vars == <<depth, transition, leaving, skip, pops, dirty, phase, commitSettle, committed, flashed, moved, sheet, inside>>

TypeOK ==
  /\ depth \in 1..MaxDepth
  /\ transition \in {"none", "push", "pop"}
  /\ leaving \in BOOLEAN
  /\ skip \in BOOLEAN
  /\ pops \in 0..2
  /\ dirty \in BOOLEAN
  /\ phase \in {"idle", "gesture", "settling", "push", "pop"}
  /\ commitSettle \in BOOLEAN
  /\ committed \in BOOLEAN
  /\ flashed \in BOOLEAN
  /\ moved \in BOOLEAN
  /\ sheet \in BOOLEAN
  /\ inside \in BOOLEAN

Init ==
  /\ depth = 1
  /\ transition = "none"
  /\ leaving = FALSE
  /\ skip = FALSE
  /\ pops = 0
  /\ dirty = FALSE
  /\ phase = "idle"
  /\ commitSettle = FALSE
  /\ committed = FALSE
  /\ flashed = FALSE
  /\ moved = FALSE
  /\ sheet = FALSE
  /\ inside = FALSE

\* ---------------------------------------------------------------- the stack

\* The app navigates forward. A push is applied to the history at once.
Push ==
  /\ depth < MaxDepth
  /\ depth' = depth + 1
  /\ transition' = "push"
  /\ leaving' = FALSE
  /\ dirty' = TRUE
  /\ moved' = TRUE
  \* Any history event the stack answers uses up a pending request to skip a transition.
  /\ skip' = FALSE
  /\ UNCHANGED <<pops, phase, commitSettle, committed, flashed, sheet, inside>>

\* The user taps a back button. The browser applies it later.
TapBack ==
  /\ depth > 1
  /\ pops < 2
  /\ pops' = pops + 1
  /\ UNCHANGED <<depth, transition, leaving, skip, dirty, phase, commitSettle, committed, flashed, moved, sheet, inside>>

\* A requested pop lands. With nothing below, the browser has nowhere to go inside the app.
\* A pop does not always remove a screen: an open sheet takes it without the stack hearing of
\* it, and an overlay kept in the screen's URL takes it as a move inside the screen.
PopLands ==
  /\ pops > 0
  /\ pops' = pops - 1
  /\ IF sheet
       THEN \* The sheet closes. The stack sees nothing.
            /\ sheet' = FALSE
            /\ UNCHANGED <<depth, leaving, transition, skip, dirty, moved, inside>>
       ELSE IF depth > 1
         THEN \/ \* The top screen is removed.
                 /\ depth' = depth - 1
                 /\ leaving' = ~skip
                 /\ transition' = IF skip THEN "none" ELSE "pop"
                 /\ skip' = FALSE
                 /\ dirty' = TRUE
                 /\ moved' = TRUE
                 /\ UNCHANGED <<sheet, inside>>
              \/ \* The top screen answers it itself and stays. The stack still republishes,
                 \* and a pending request to skip a transition is used up.
                 /\ skip' = FALSE
                 /\ dirty' = TRUE
                 /\ inside' = TRUE
                 /\ UNCHANGED <<depth, leaving, transition, moved, sheet>>
         ELSE UNCHANGED <<depth, leaving, transition, skip, dirty, moved, sheet, inside>>
  /\ UNCHANGED <<phase, commitSettle, committed, flashed>>

\* A sheet opens over the top screen. Assumed not to happen in the instant between a gesture
\* committing and its pop landing: nothing the user can do opens one that fast.
SheetOpens ==
  /\ ~sheet
  /\ ~committed
  /\ sheet' = TRUE
  /\ UNCHANGED <<depth, transition, leaving, skip, pops, dirty, phase, commitSettle, committed, flashed, moved, inside>>

\* The screen below finished loading: the stack republishes, and so the presenter syncs.
Warm ==
  /\ depth > 1
  /\ dirty' = TRUE
  /\ UNCHANGED <<depth, transition, leaving, skip, pops, phase, commitSettle, committed, flashed, moved, sheet, inside>>

\* `finishTransition`: a no-op unless something is unfinished.
Finished(t, l) == IF t /= "none" \/ l THEN TRUE ELSE FALSE

\* ------------------------------------------------------------ the presenter

\* `begin`: a back gesture starts, on an idle stack or by catching a motion in flight.
GestureBegin ==
  /\ depth > 1
  /\ \/ phase = "idle"
     \/ phase = "push"
     \/ phase = "settling" /\ ~committed
  /\ phase' = "gesture"
  /\ commitSettle' = FALSE
  /\ moved' = FALSE
  /\ UNCHANGED <<depth, transition, leaving, skip, pops, dirty, committed, flashed, sheet, inside>>

\* `end`: the finger lifts, committing the back or not.
GestureEnd ==
  /\ phase = "gesture"
  /\ phase' = "settling"
  /\ commitSettle' \in BOOLEAN
  /\ UNCHANGED <<depth, transition, leaving, skip, pops, dirty, committed, flashed, moved, sheet, inside>>

\* The animation that is playing finishes.
AnimDone ==
  \/ \* A committed settle: hold the last frame and ask the stack to pop without animating.
     /\ phase = "settling" /\ commitSettle /\ ~committed
     /\ ~sheet
     /\ pops < 2
     /\ committed' = TRUE
     /\ skip' = TRUE
     /\ inside' = FALSE
     /\ pops' = pops + 1
     /\ UNCHANGED <<depth, transition, leaving, dirty, phase, commitSettle, flashed, moved, sheet>>
  \/ \* A committed settle with a sheet open: Back is the sheet's, so the screen returns to
     \* rest and the back is passed on without holding anything.
     /\ phase = "settling" /\ commitSettle /\ ~committed
     /\ sheet
     /\ pops < 2
     /\ phase' = "idle"
     /\ commitSettle' = FALSE
     /\ pops' = pops + 1
     /\ dirty' = (dirty \/ Finished(transition, leaving))
     /\ transition' = "none"
     /\ leaving' = FALSE
     /\ UNCHANGED <<depth, skip, committed, flashed, moved, sheet, inside>>
  \/ \* A cancelled settle, a push or a pop: back to idle, and the transition is closed out.
     /\ \/ phase = "settling" /\ ~commitSettle
        \/ phase \in {"push", "pop"}
     /\ phase' = "idle"
     /\ dirty' = (dirty \/ Finished(transition, leaving))
     /\ transition' = "none"
     /\ leaving' = FALSE
     /\ UNCHANGED <<depth, skip, pops, commitSettle, committed, flashed, moved, sheet, inside>>

\* Clearing a committed screen's styles shows it again when its own pop has not landed (`skip`
\* is still set) and nothing was pushed over it in the meantime.
ShownAgain == skip /\ transition /= "push"

\* `sync`: runs after every change of the stack.
Sync ==
  /\ dirty
  /\ IF AbandonWhenStackMoves
       THEN \* A gesture, its settle and a committed settle all belong to the screens that were on
            \* the stack when the gesture began. Once the top changes they are over.
            IF phase \in {"gesture", "settling"} /\ ~moved
              THEN IF committed /\ inside
                     THEN \* The pop the gesture asked for was answered and the screen is still
                          \* here: it returns to rest.
                          \* A push it had caught is closed out with it.
                          /\ committed' = FALSE
                          /\ phase' = "idle"
                          /\ transition' = "none"
                          /\ leaving' = FALSE
                          /\ dirty' = Finished(transition, leaving)
                          /\ UNCHANGED flashed
                     ELSE \* Some other republish, such as the screen below finishing its load: hold.
                          /\ dirty' = FALSE
                          /\ UNCHANGED <<committed, flashed, phase, transition, leaving>>
              ELSE IF committed
                THEN \* The hand-over. The screen is already out of view, so whatever transition
                     \* the stack still holds for it is closed out, not played.
                     /\ committed' = FALSE
                     /\ phase' = "idle"
                     /\ flashed' = (flashed \/ ShownAgain)
                     /\ transition' = "none"
                     /\ leaving' = FALSE
                     /\ dirty' = Finished(transition, leaving)
                ELSE \* Idle, a transition, or a gesture the stack moved under: follow the stack.
                     /\ phase' = IF transition = "none" THEN "idle" ELSE transition
                     /\ dirty' = FALSE
                     /\ UNCHANGED <<committed, flashed, transition, leaving>>
       ELSE \* The presenter before the fixes this model led to.
            /\ dirty' = FALSE
            /\ UNCHANGED <<transition, leaving>>
            /\ IF committed
                 THEN /\ committed' = FALSE
                      /\ phase' = "idle"
                      /\ flashed' = (flashed \/ ShownAgain)
                 ELSE /\ UNCHANGED <<committed, flashed>>
                      /\ IF phase \in {"gesture", "settling"}
                           THEN UNCHANGED phase
                           ELSE phase' = IF transition = "none" THEN "idle" ELSE transition
  /\ UNCHANGED <<depth, skip, pops, commitSettle, moved, sheet, inside>>

\* React re-renders and runs `sync` in the same task as the change of the stack that caused it,
\* so no input, landing pop or animation callback fits in between.
Next ==
  \/ Sync
  \/ ~dirty /\ (Push \/ TapBack \/ PopLands \/ SheetOpens \/ Warm \/ GestureBegin \/ GestureEnd \/ AnimDone)

Spec == Init /\ [][Next]_vars

\* --------------------------------------------------------------- properties

\* Nothing left to happen, and nobody touching the screen.
Settled == pops = 0 /\ ~dirty /\ phase = "idle"

\* A settled stack has no transition open and no screen still waiting to be removed.
NothingLeftOpen == Settled => (transition = "none" /\ ~leaving)

\* A settled stack does not remember a gesture: the next tap on Back animates.
NoStaleSkip == Settled => ~skip

\* A committed gesture always has its pop on the way, or a sync about to hand over.
CommitIsNeverStranded == committed => (pops > 0 \/ dirty)

\* A settled stack leaves the presenter free: the next gesture can begin.
NeverStuckSettling == (pops = 0 /\ ~dirty) => ~committed

\* A screen that was animated away is not shown again before its pop lands.
NeverFlashesBack == ~flashed
====
