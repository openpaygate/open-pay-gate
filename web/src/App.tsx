import React, { useEffect, useState } from 'react';
import AdminPage from './AdminPage';
import CheckoutPage from './CheckoutPage';
import { DemoBanner, DemoLandingPage, useDemoRuntime } from './DemoComponents';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('opg_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const { runtime, loading } = useDemoRuntime();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('opg_theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const path = window.location.pathname;
  const demoMode = Boolean(runtime?.demo_mode);

  if (path.startsWith('/checkout/')) {
    const token = path.replace('/checkout/', '').split('/')[0];
    return (
      <>
        {runtime && <DemoBanner runtime={runtime} />}
        <CheckoutPage token={token} theme={theme} onToggleTheme={toggleTheme} demoMode={demoMode} />
      </>
    );
  }

  if (demoMode && (path === '/' || path === '')) {
    return (
      <>
        {runtime && <DemoBanner runtime={runtime} />}
        <DemoLandingPage runtime={runtime!} theme={theme} onToggleTheme={toggleTheme} />
      </>
    );
  }

  if (loading && (path === '/' || path === '')) {
    return null;
  }

  return (
    <>
      {runtime && <DemoBanner runtime={runtime} />}
      <AdminPage theme={theme} onToggleTheme={toggleTheme} demoMode={demoMode} />
    </>
  );
}
