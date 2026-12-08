import React, { useEffect, useState } from 'react';
import AdminPage from './AdminPage';
import CheckoutPage from './CheckoutPage';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('opg_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('opg_theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const path = window.location.pathname;
  if (path.startsWith('/checkout/')) {
    const token = path.replace('/checkout/', '').split('/')[0];
    return <CheckoutPage token={token} theme={theme} onToggleTheme={toggleTheme} />;
  }
  return <AdminPage theme={theme} onToggleTheme={toggleTheme} />;
}
