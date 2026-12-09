import React, { useEffect, useState } from 'react';
import AdminPage from './AdminPage';
import CheckoutPage from './CheckoutPage';
import { DemoBanner, DemoLandingPage, DemoLang, useDemoRuntime } from './DemoComponents';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('opg_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [lang, setLang] = useState<DemoLang>(() => {
    const saved = localStorage.getItem('opg_lang') || localStorage.getItem('opg_admin_lang');
    if (saved === 'zh' || saved === 'en') return saved;
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  });
  const { runtime, loading } = useDemoRuntime();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('opg_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('opg_lang', lang);
    localStorage.setItem('opg_admin_lang', lang);
  }, [lang]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  const toggleLang = () => setLang((prev) => (prev === 'zh' ? 'en' : 'zh'));

  const path = window.location.pathname;
  const demoMode = Boolean(runtime?.demo_mode);

  if (path.startsWith('/checkout/')) {
    const token = path.replace('/checkout/', '').split('/')[0];
    return (
      <>
        {runtime && <DemoBanner runtime={runtime} lang={lang} />}
        <CheckoutPage
          token={token}
          theme={theme}
          onToggleTheme={toggleTheme}
          demoMode={demoMode}
          lang={lang}
          onToggleLang={toggleLang}
        />
      </>
    );
  }

  if (demoMode && (path === '/' || path === '')) {
    return (
      <>
        {runtime && <DemoBanner runtime={runtime} lang={lang} />}
        <DemoLandingPage
          runtime={runtime!}
          theme={theme}
          onToggleTheme={toggleTheme}
          lang={lang}
          onToggleLang={toggleLang}
        />
      </>
    );
  }

  if (loading && (path === '/' || path === '')) {
    return null;
  }

  return (
    <>
      {runtime && <DemoBanner runtime={runtime} lang={lang} />}
      <AdminPage theme={theme} onToggleTheme={toggleTheme} demoMode={demoMode} />
    </>
  );
}
