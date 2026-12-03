import { useRouter } from "@trizum/router";

/**
 * Goes back. With no history behind the screen, as after a deep link, it goes to the parent
 * the screen's route declares instead.
 */
export function useBackNavigation() {
  const router = useRouter();

  return function goBack() {
    router.back();
  };
}
