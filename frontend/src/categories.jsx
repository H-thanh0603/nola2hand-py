import { createContext, useContext } from 'react';
import { api } from './api';
import { useAsync } from './ui';

const CategoriesContext = createContext(null);

export function CategoriesProvider({ children }) {
  const state = useAsync(() => api('/categories', { auth: false }));

  return (
    <CategoriesContext.Provider value={state}>
      {children}
    </CategoriesContext.Provider>
  );
}

export const useCategoryState = () => useContext(CategoriesContext);
export function useCategories() {
  const { data } = useCategoryState();
  return Array.isArray(data) ? data : [];
}
