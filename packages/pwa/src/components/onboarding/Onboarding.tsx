import { useLingui } from "@lingui/react/macro";
import { useCanGoBack, useNavigate } from "@trizum/router";
import { ModalSheetNavigationContext } from "@trizum/ui/modalSheetNavigation";
import { useBackTarget, useStackCovered, useStackIsAnimated } from "@trizum/router/stack";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { useMediaQuery } from "@trizum/ui/useMediaQuery";
import {
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useAppSession } from "#src/lib/auth-client.ts";
import { useStories } from "./stories.ts";
import { illustration, type Scene } from "./illustration.ts";
import neighborhood from "./neighborhood.svg?url";
import "./onboarding.css";

function slideStyle(step: number): CSSProperties & { "--step": number } {
  return { "--step": step };
}

// Isolate the SVG paint servers and animation styles from other stack entries.
// All artwork is local. The scene generator escapes the translated text nodes.
function StoryArt({ scene, compact }: { scene: Scene; compact: boolean }) {
  const { t } = useLingui();
  const host = useRef<HTMLDivElement>(null);

  const labels = {
    You: t`You`,
    Lily: t`Lily`,
    Max: t`Max`,
    Jo: t`Jo`,
    Jess: t`Jess`,
    Sam: t`Sam`,
    Leo: t`Leo`,
    Ava: t`Ava`,
    "Hey, could you…": t`Hey, could you…`,
    "€16": t`€16`,
  };

  const markup = illustration(scene, compact, labels);
  useLayoutEffect(() => {
    const node = host.current;

    if (!node) return;
    const root = node.shadowRoot ?? node.attachShadow({ mode: "open" });
    const svg = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;
    svg.setAttribute("width", "100%");
    svg.setAttribute("height", "100%");
    root.replaceChildren(svg);
  }, [markup]);

  return <div ref={host} aria-hidden="true" className="intro-landscape" />;
}

export function Onboarding({ onSkip, replay = false }: { onSkip: () => void; replay?: boolean }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();
  const session = useAppSession();
  const compact = useMediaQuery("(max-height:730px)");
  const [selection, select] = useState<number | null>(null);
  const [step, setStep] = useState(-1);
  const [treat, setTreat] = useState(false);
  const stories = useStories(treat);
  const story = selection === null ? null : stories[selection];
  const open = step >= 0;
  const active = !useStackCovered() && open;
  const animated = useStackIsAnimated();
  const navigation = use(ModalSheetNavigationContext);
  const needsChoice = story?.scene === "dinner" && step <= 2;
  const panel = useRef<HTMLDivElement>(null);
  const start = useRef<number | null>(null);

  function choose(index: number) {
    select(index);
    setStep(0);
  }

  function move(n: number, answered = false) {
    if (needsChoice && !answered && n > 2) n = 2;

    if (n <= 2) setTreat(false);
    setStep(Math.max(-1, Math.min(4, n)));
  }

  function back() {
    move(step - 1);
  }

  // Both the Android back dispatcher and direct drags scrub the same layers.
  // Remove the drag override and change steps in the same frame on release.
  function preview(progress: number) {
    const node = panel.current;

    if (!node) return;
    node.dataset.dragging = "true";

    const distance = Math.max(
      step === 4 || (needsChoice && step === 2) ? 0 : -1,
      Math.min(1, progress),
    );

    node.style.setProperty("--drag", String(step === 0 ? Math.min(0, distance) : distance));
    node.style.setProperty("--reveal", String(step === 0 ? Math.max(0, distance) : 0));
  }

  function settle() {
    const node = panel.current;

    if (!node) return;
    delete node.dataset.dragging;
    node.style.removeProperty("--drag");
    node.style.removeProperty("--reveal");
    start.current = null;
  }

  // Reuse the browser guard so Back works even at history index zero.
  // Keep the guard until we reach the picker, without adding one URL per slide.
  const browserBack = useEffectEvent(() => {
    back();

    return step === 0;
  });

  const releaseBrowserBack = useRef<(() => void) | undefined>(undefined);

  function unregisterBrowserBack() {
    releaseBrowserBack.current?.();
    releaseBrowserBack.current = undefined;
  }

  useEffect(() => {
    if (!active || animated || !navigation) return;

    releaseBrowserBack.current = navigation.register(() => browserBack());

    return unregisterBrowserBack;
  }, [active, animated, navigation]);

  function skipStory() {
    // Let a history Back leave replay. At a direct entry the router replaces
    // the URL instead, and the blocker must release its guard before that.
    if (replay && canGoBack) unregisterBrowserBack();
    onSkip();
  }

  useBackTarget(active && animated, {
    begin: () => {
      start.current = null;
    },
    update: preview,
    cancel: settle,
    commit: () => {
      settle();
      back();
    },
  });

  function enter(to: "/new" | "/join" | "/settings/cloud-sync") {
    if (to !== "/new") {
      void navigate({ to });

      return;
    }

    const scene = open ? story?.scene : undefined;
    const preset = scene === "home" ? "flatmates" : scene === "group" ? "trip" : scene;

    if (!replay) onSkip();
    void navigate({ to, search: { preset }, replace: replay });
  }

  const join = () => enter("/join");

  const signIn = !session.data?.user && (
    <button type="button" onClick={() => enter("/settings/cloud-sync")}>{t`Sign in`}</button>
  );

  const links = (
    <div className="intro-links">
      <button type="button" onClick={join}>{t`Join a party`}</button>
      {signIn}
    </div>
  );

  const skip = <button type="button" onClick={skipStory}>{t`Skip`}</button>;

  const map = (
    <div className="intro-map" inert={open} aria-hidden={open}>
      <img src={neighborhood} alt="" />
      <header>
        <strong>trizum</strong>
        {skip}
      </header>
      <div className="intro-question">
        <h1>{t`What brings you to trizum?`}</h1>
        <p>{t`Try an example or start without an account.`}</p>
      </div>
      <div className="intro-places">
        {stories.map((item, index) => (
          <button type="button" key={item.scene} onClick={() => choose(index)}>
            <span>{item.name}</span>
          </button>
        ))}
      </div>
      <footer>
        <button
          type="button"
          className="intro-create"
          onClick={() => enter("/new")}
        >{t`Create a Party`}</button>
        {links}
      </footer>
    </div>
  );

  if (!story) return <main className="intro-screen">{map}</main>;

  const dessert = story.scene === "dinner" && step === 2;

  return (
    <main className="intro-screen intro-deck">
      {map}
      <div
        className="intro-page intro-story"
        inert={!open}
        aria-hidden={!open}
        ref={panel}
        data-open={open}
        style={slideStyle(Math.max(0, step))}
      >
        <div
          className="intro-panel"
          onPointerDown={(event) => {
            if (
              !event.isPrimary ||
              event.button !== 0 ||
              event.clientX < 22 ||
              event.clientX > window.innerWidth - 22 ||
              (event.target instanceof Element && Boolean(event.target.closest("button")))
            )
              return;
            start.current = event.clientX;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (start.current !== null)
              preview((event.clientX - start.current) / event.currentTarget.clientWidth);
          }}
          onPointerCancel={() => {
            if (start.current !== null) settle();
          }}
          onPointerUp={(event) => {
            if (start.current === null) return;
            const dx = event.clientX - start.current;
            settle();

            if (Math.abs(dx) > 50) move(step + (dx > 0 ? -1 : 1));
          }}
        >
          <div className="intro-art" data-treat={treat}>
            <StoryArt scene={story.scene} compact={compact} />
            {story.steps.map((page, index) => {
              const total = page.title.match(/€[0-9]+|[0-9]+\s*€/u)?.[0];

              return (
                <div
                  key={page.title}
                  className="intro-frame"
                  inert={index !== step}
                  aria-hidden={index !== step}
                  data-current={index === step}
                >
                  {page.balances ? (
                    <div className="intro-finale">
                      <h1 aria-label={page.title}>
                        {total
                          ? page.title.replace(total, "").replace(/  +/g, " ").trim()
                          : page.title}
                        <strong>{total}</strong>
                      </h1>
                      <div aria-hidden="true" className="intro-sparks">
                        {Array.from({ length: 8 }, (_, i) => (
                          <i key={i} />
                        ))}
                      </div>
                    </div>
                  ) : (
                    <strong className="intro-chip">{page.amount}</strong>
                  )}
                </div>
              );
            })}
            <header>
              <button type="button" onClick={back}>
                <Icon icon="lucide.chevron-left" width={16} height={16} />
                {t`Back`}
              </button>
              {skip}
            </header>
          </div>
          <nav aria-label={t`Story progress`}>
            {story.steps.map((item, n) => (
              <button
                type="button"
                key={item.title}
                aria-label={item.title}
                aria-current={step === n ? "step" : undefined}
                disabled={needsChoice && n > 2}
                onClick={() => move(n)}
              >
                <span />
              </button>
            ))}
          </nav>
          <div className="intro-captions" aria-live="polite">
            {story.steps.map((page, index) => (
              <div
                key={page.title}
                className="intro-copy"
                inert={index !== step}
                aria-hidden={index !== step}
              >
                {index === 0 && <small>{t`Split expenses with trizum`}</small>}
                {page.balances ? (
                  <div className="intro-result">
                    {[0, 2].map((n) => (
                      <div key={n}>
                        <span>{page.balances[n]}</span>
                        <b>{page.balances[n + 1]}</b>
                      </div>
                    ))}
                  </div>
                ) : (
                  <h1>{page.title}</h1>
                )}
                <p>{page.body}</p>
              </div>
            ))}
          </div>
        </div>
        <footer>
          <div className="intro-actions" data-result={step === 4}>
            <button
              type="button"
              onClick={() => (step === 4 ? enter("/new") : move(step + 1, dessert))}
            >
              {step === 4
                ? t`Create a Party`
                : step === 3
                  ? t`See who owes what`
                  : step === 2
                    ? story.action
                    : t`Continue`}
            </button>
            {step === 4 && (
              <Button color="transparent" size="lg" className="intro-join" onPress={join}>
                {t`Join a party`}
              </Button>
            )}
            {dessert && (
              <button
                type="button"
                onClick={() => {
                  setTreat(true);
                  move(3, true);
                }}
              >{t`My treat`}</button>
            )}
          </div>
          {step === 4 ? signIn && <div className="intro-links">{signIn}</div> : links}
        </footer>
      </div>
    </main>
  );
}
