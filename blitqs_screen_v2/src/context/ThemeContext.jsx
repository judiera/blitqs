import React, { createContext, useContext } from 'react';
import { useTheme as useThemeHook } from '../utils/useTheme';

/**
 * Theme Context for global access to display theme
 * Provides loading/error states and theme object
 */
const ThemeContext = createContext(null);

export const ThemeProvider = ({ children }) => {
  const { theme, loading, error } = useThemeHook();

  const value = {
    theme: theme || {},
    loading,
    error,
  };

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

/**
 * Hook to access theme context
 * Usage: const { theme, loading, error } = useAppTheme();
 */
export const useAppTheme = () => {
  const context = useContext(ThemeContext);
  
  if (!context) {
    console.warn('[useAppTheme] Used outside ThemeProvider, returning empty theme');
    return {
      theme: {},
      loading: false,
      error: null,
    };
  }
  
  return context;
};
