import { createContext, useContext } from "react";

/**
 * When true, Wrapped slides render immediately in their final settled state (`initial={false}`
 * on every Motion primitive) so DOM-to-PNG share capture never catches an element mid-fade.
 */
export const WrappedStaticContext = createContext(false);

export function useWrappedStatic() {
  return useContext(WrappedStaticContext);
}
