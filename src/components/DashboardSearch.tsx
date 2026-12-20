import { createContext, useContext } from "react";

export const DashboardSearchContext = createContext<{
  search: string;
  setSearch: (value: string) => void;
}>({ search: "", setSearch: () => {} });

export function useDashboardSearch() {
  return useContext(DashboardSearchContext);
}
