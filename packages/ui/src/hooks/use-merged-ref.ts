import type { Ref, RefCallback } from "react";
import { useCallback } from "react";

const noop = (): void => {
  // No cleanup needed for unset refs.
};

const assignRef = <T>(
  ref: Ref<T> | undefined,
  node: T | null
): (() => void) => {
  if (typeof ref === "function") {
    const cleanup = ref(node);
    if (typeof cleanup === "function") {
      return () => {
        cleanup();
      };
    }
    return () => {
      ref(null);
    };
  }
  if (ref !== undefined && ref !== null) {
    ref.current = node;
    return () => {
      ref.current = null;
    };
  }
  return noop;
};

/**
 * Combines up to four callback or object refs into a single React 19 ref callback
 * that propagates cleanup functions when the element unmounts.
 */
export const useMergedRef = <T>(
  first?: Ref<T>,
  second?: Ref<T>,
  third?: Ref<T>,
  fourth?: Ref<T>
): RefCallback<T> =>
  useCallback(
    (node: T | null) => {
      const cleanups = [
        assignRef(first, node),
        assignRef(second, node),
        assignRef(third, node),
        assignRef(fourth, node),
      ];
      return () => {
        for (const cleanup of cleanups) {
          cleanup();
        }
      };
    },
    [first, second, third, fourth]
  );
