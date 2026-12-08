import { createContext, ReactNode, useContext } from "react";
import type { ModuleCode, Plan } from "../types";
import { api } from "./api";
import { useResource } from "./useResource";

// Servicios contratados por el restaurante: lo no contratado no se muestra.
// Los cambia el operador; llegan en directo con «plan:updated».

type PlanState = { plan: Plan | null; error: string | null; reload: () => void };

const PlanContext = createContext<PlanState>({ plan: null, error: null, reload: () => {} });

export function PlanProvider({ children }: { children: ReactNode }) {
  const { data, error, reload } = useResource(api.plan, ["plan:updated", "devices:updated", "config:updated"]);
  return <PlanContext.Provider value={{ plan: data, error, reload }}>{children}</PlanContext.Provider>;
}

export function usePlan() {
  return useContext(PlanContext);
}

/** Mientras carga se da por contratado: así no parpadea en la mayoría de restaurantes. */
export function useHasModule(code: ModuleCode) {
  const { plan } = usePlan();
  return plan ? plan.modules[code].active : true;
}
