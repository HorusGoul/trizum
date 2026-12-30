import { Collection, Tab, TabList, TabPanel, Tabs, type Key } from "react-aria-components";
import {
  LazyMotion,
  animate,
  domAnimation,
  m as motion,
  useMotionValue,
  useMotionValueEvent,
  useScroll,
  type AnimationPlaybackControls,
  type MotionValue,
} from "motion/react";
import { useLayoutEffect, useOptimistic, useRef } from "react";
import { useMediaQuery } from "./useMediaQuery.js";
import { usePressed } from "./usePressed.js";
import { cn, pressMotion } from "./utils.js";
import { Icon, type IconProps } from "./Icon.js";
import { useActionProp, type AsyncAction } from "./useActionProp.js";

const activeTabPanelAnimations = new WeakMap<HTMLDivElement, AnimationPlaybackControls>();

type IndicatorProperty = "offsetLeft" | "offsetWidth";

type TabBounds = Pick<HTMLElement, IndicatorProperty>;

interface AnimatedTabsProps {
  tabs: {
    id: Key;
    label: string;
    node: React.ReactNode;
    icon: IconProps["icon"];
    panelRef?: React.RefObject<HTMLDivElement | null>;
    panelClassName?: string;
  }[];
  tabListClassName?: string;
  variant?: "underline" | "floating";
  label?: string;
  selectedTab: Key;
  /** Optional normalized pager position for controls outside the tabs. */
  progress?: MotionValue<number>;
  onSelectedTabChange?: (tab: Key) => void;
  selectionChangeAction?: AsyncAction<[Key]>;
}

function getIndex(tabCount: number, scrollProgress: number) {
  return Math.max(0, Math.floor((tabCount - 1) * scrollProgress));
}

function getNearestIndex(tabCount: number, scrollProgress: number) {
  const lastIndex = Math.max(0, tabCount - 1);

  return Math.min(lastIndex, Math.max(0, Math.round(lastIndex * scrollProgress)));
}

function getIndicatorValue(
  tabElements: TabBounds[],
  scrollProgress: number,
  property: IndicatorProperty,
) {
  if (!tabElements.length) {
    return 0;
  }

  const index = getIndex(tabElements.length, scrollProgress);
  const currentTab = tabElements[index];
  const nextTab = tabElements[index + 1];
  const difference = nextTab ? nextTab[property] - currentTab[property] : currentTab.offsetWidth;
  const percent = (tabElements.length - 1) * scrollProgress - index;
  const value = currentTab[property] + difference * percent;

  // iOS scrolls weird when translateX is 0 for some reason.
  return value || 0.1;
}

function getSelectedProgress(tabs: AnimatedTabsProps["tabs"], selectedTab: Key) {
  const selectedIndex = tabs.findIndex((tab) => tab.id === selectedTab);

  return selectedIndex >= 0 && tabs.length > 1 ? selectedIndex / (tabs.length - 1) : 0;
}

export function AnimatedTabs({
  tabs,
  tabListClassName,
  variant = "underline",
  label,
  selectedTab,
  progress,
  onSelectedTabChange,
  selectionChangeAction,
}: AnimatedTabsProps) {
  const floating = variant === "floating";
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const tabListRef = useRef<HTMLDivElement>(null);
  const tabPanelsRef = useRef<HTMLDivElement>(null);
  const [optimisticSelectedTab, setOptimisticSelectedTab] = useOptimistic(selectedTab);

  const [isSelectionPending, runSelectionChangeAction] = useActionProp<[Key]>({
    action: selectionChangeAction
      ? (tab) => {
          setOptimisticSelectedTab(tab);

          return selectionChangeAction(tab);
        }
      : undefined,
    onAction: onSelectedTabChange,
  });

  // Track the scroll position of the tab panel container.
  const { scrollXProgress } = useScroll({
    container: tabPanelsRef,
  });

  // Find all the tab elements so we can use their dimensions.
  const tabElementsRef = useRef<TabBounds[]>([]);
  const x = useMotionValue(0.1);
  const width = useMotionValue(0);

  useLayoutEffect(() => {
    const tabList = tabListRef.current;

    if (!tabList) {
      return;
    }

    function measure(tabList: HTMLDivElement) {
      const tabElements = Array.from(
        tabList.querySelectorAll<HTMLElement>("[role=tab]"),
        ({ offsetLeft, offsetWidth }) => ({ offsetLeft, offsetWidth }),
      );

      const pager = tabPanelsRef.current;

      const selectedProgress =
        pager && pager.scrollWidth > pager.clientWidth
          ? pager.scrollLeft / (pager.scrollWidth - pager.clientWidth)
          : getSelectedProgress(tabs, optimisticSelectedTab);

      tabElementsRef.current = tabElements;
      x.set(getIndicatorValue(tabElements, selectedProgress, "offsetLeft"));
      width.set(getIndicatorValue(tabElements, selectedProgress, "offsetWidth"));
    }

    measure(tabList);
    const observer = new ResizeObserver(() => measure(tabList));
    observer.observe(tabList);

    return () => observer.disconnect();
  }, [optimisticSelectedTab, tabs, x, width]);

  const latest = useRef({ selectedTab: optimisticSelectedTab, tabs });

  useLayoutEffect(() => {
    latest.current = { selectedTab: optimisticSelectedTab, tabs };
  }, [optimisticSelectedTab, tabs]);

  function runSelectionChange(tab: Key) {
    if (tab === optimisticSelectedTab) {
      return;
    }

    runSelectionChangeAction?.(tab);
  }

  // Put the pager on the selected tab whenever the tabs are shown: on mount, and
  // again each time an <Activity> reveals them after hiding them. It must be the
  // tab selected now, not the one selected at first mount, or coming back to a
  // kept-alive screen would snap the pager to the first tab and select it.
  useLayoutEffect(() => {
    const tabPanel = tabPanelsRef.current;

    if (!tabPanel) {
      return;
    }

    const { selectedTab: currentTab, tabs: currentTabs } = latest.current;
    const index = currentTabs.findIndex((tab) => tab.id === currentTab);

    if (index >= 0) {
      tabPanel.scrollLeft = tabPanel.scrollWidth * (index / currentTabs.length);
      progress?.set(getSelectedProgress(currentTabs, currentTab));
    }
  }, [progress]);

  // When the user scrolls, update the selected key
  // so that the correct tab panel becomes interactive.
  useMotionValueEvent(scrollXProgress, "change", (scrollProgress) => {
    const tabElements = tabElementsRef.current;

    x.set(getIndicatorValue(tabElements, scrollProgress, "offsetLeft"));
    width.set(getIndicatorValue(tabElements, scrollProgress, "offsetWidth"));

    const tabPanel = tabPanelsRef.current;

    if (!tabPanel || activeTabPanelAnimations.has(tabPanel) || !tabElements.length) {
      return;
    }

    progress?.set(scrollProgress);
    const nextTab = tabs[getNearestIndex(tabElements.length, scrollProgress)];

    if (nextTab) {
      runSelectionChange(nextTab.id);
    }
  });

  // When the user clicks on a tab perform an animation of
  // the scroll position to the newly selected tab panel.
  const onSelectionChange = (selectedKey: Key) => {
    runSelectionChange(selectedKey);
    const tabPanel = tabPanelsRef.current;
    const existingAnimation = tabPanel ? activeTabPanelAnimations.get(tabPanel) : null;

    // Swipes update the selection directly in the scroll listener. Always honor
    // an explicit press, even if the previous scroll still reports velocity.
    const index = tabs.findIndex((tab) => tab.id === selectedKey);
    existingAnimation?.stop();

    if (!tabPanel) {
      return;
    }

    const destination = tabPanel.scrollWidth * (index / tabs.length);
    const range = tabPanel.scrollWidth - tabPanel.clientWidth;

    if (reducedMotion || tabListRef.current?.querySelector("[data-focus-visible]")) {
      tabPanel.scrollLeft = destination;
      progress?.set(getSelectedProgress(tabs, selectedKey));
      tabPanel.style.scrollSnapType = "";
      activeTabPanelAnimations.delete(tabPanel);

      return;
    }

    const nextAnimation = animate(tabPanel.scrollLeft, destination, {
      type: "spring",
      bounce: floating ? 0 : 0.2,
      duration: floating ? 0.22 : 0.6,
      onUpdate: (v) => {
        tabPanel.scrollLeft = v;

        // Keep the fallback on the same tick as a tap-driven scroll.
        if (range > 0) progress?.set(v / range);
      },
      onPlay: () => {
        // Disable scroll snap while the animation is going or weird things happen.
        tabPanel.style.scrollSnapType = "none";
      },
      onComplete: () => {
        tabPanel.style.scrollSnapType = "";
        activeTabPanelAnimations.delete(tabPanel);
      },
    });

    activeTabPanelAnimations.set(tabPanel, nextAnimation);
  };

  return (
    <LazyMotion features={domAnimation}>
      <Tabs
        className="relative flex h-full flex-1 flex-col"
        data-pending={isSelectionPending || undefined}
        selectedKey={optimisticSelectedTab}
        onSelectionChange={onSelectionChange}
      >
        <div
          className={
            floating
              ? "navigation-tab-bar pb-safe-or-3 px-safe-or-3.5 pointer-events-none absolute inset-x-0 bottom-0 z-10 container"
              : "relative"
          }
        >
          <div
            className={
              floating
                ? "navigation-glass pointer-events-auto relative isolate mx-auto h-16 w-fit max-w-full p-1"
                : undefined
            }
          >
            <TabList
              aria-label={label}
              ref={tabListRef}
              className={cn(
                floating ? "grid h-full auto-cols-fr grid-flow-col" : "flex w-full gap-2",
                tabListClassName,
              )}
              items={tabs}
            >
              {(tab) => <TabButton tab={tab} floating={floating} />}
            </TabList>
            {/* Selection indicator. */}
            <motion.span
              className={cn(
                "pointer-events-none absolute left-0 rounded-full",
                floating
                  ? "inset-y-1 -z-10 bg-neutral-950/5 dark:bg-white/15"
                  : "-bottom-2 z-10 h-0.5 bg-accent-500 dark:bg-accent-400",
                isSelectionPending && "animate-pulse",
              )}
              style={{ x, width }}
            />
          </div>
        </div>
        <div
          ref={tabPanelsRef}
          className={cn(
            "no-scrollbar flex h-full flex-1 snap-x snap-mandatory overflow-x-auto",
            floating && "[scroll-timeline:--navigation-tabs_inline]",
            !floating && "mt-2.5",
          )}
        >
          <Collection items={tabs}>
            {(tab) => (
              <TabPanel
                shouldForceMount
                className={cn(
                  "no-scrollbar focus-visible:outline-accent-500 dark:focus-visible:outline-accent-400 box-border flex w-full shrink-0 snap-start flex-col overflow-y-auto overscroll-y-contain rounded-lg outline-hidden -outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid",
                  tab.panelClassName,
                )}
                ref={tab.panelRef}
              >
                {tab.node}
              </TabPanel>
            )}
          </Collection>
        </div>
      </Tabs>
    </LazyMotion>
  );
}

function TabButton({
  tab,
  floating,
}: {
  tab: AnimatedTabsProps["tabs"][number];
  floating: boolean;
}) {
  const [pressing, onPressChange] = usePressed();

  return (
    <Tab
      id={tab.id}
      onPressChange={floating ? onPressChange : undefined}
      className={cn(
        "flex min-w-0 flex-1 cursor-pointer touch-none items-center justify-center rounded-full outline-hidden select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid",
        floating
          ? "px-6 text-xs font-semibold data-[selected]:text-accent-700 dark:data-[selected]:text-accent-300"
          : "px-4 py-2.5 text-lg leading-none text-neutral-600 data-[selected]:text-neutral-950 dark:text-neutral-400 dark:data-[selected]:text-neutral-50",
      )}
    >
      <span
        className={cn(
          "flex min-w-0 items-center justify-center",
          floating && ["flex-col gap-1", pressMotion],
          pressing && "motion-safe:scale-90 motion-reduce:opacity-70",
        )}
      >
        <Icon
          icon={tab.icon}
          aria-hidden="true"
          className={floating ? "size-[1.375rem]" : "mr-3 size-5"}
        />
        <span className="max-w-full truncate">{tab.label}</span>
      </span>
    </Tab>
  );
}
