import { useEffect, useRef } from "react";

import type { FocusScopeLayer } from "@/lib/focus-scope";
import { focusScopeManager } from "@/lib/focus-scope";

export const useFocusScope = (
  layer: FocusScopeLayer,
  active: boolean
): void => {
  const scopeTokenRef = useRef<number | null>(null);

  useEffect(() => {
    if (active && scopeTokenRef.current === null) {
      scopeTokenRef.current = focusScopeManager.pushScope(layer);
    } else if (!active && scopeTokenRef.current !== null) {
      focusScopeManager.popScope(scopeTokenRef.current);
      scopeTokenRef.current = null;
    }

    return () => {
      if (scopeTokenRef.current !== null) {
        focusScopeManager.popScope(scopeTokenRef.current);
        scopeTokenRef.current = null;
      }
    };
  }, [active, layer]);
};
