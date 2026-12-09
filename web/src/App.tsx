import React, { Suspense, lazy, useEffect, useState } from 'react';
import { DemoBanner, DemoLang, useDemoRuntime } from './lib/demoRuntime';

const AdminPage = lazy(() => import('./AdminPage'));
const CheckoutPage = lazy(() => import('./CheckoutPage'));
const DemoLandingPage = lazy(() =>
  import('./DemoComponents').then((m) => ({ default: m.DemoLandingPage }))
);

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem('opg_theme') === 'dark' ? 'dark' : 'light'
  );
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
      <Suspense fallback={null}>
        {runtime && <DemoBanner runtime={runtime} lang={lang} />}
        <CheckoutPage
          token={token}
          theme={theme}
          onToggleTheme={toggleTheme}
          demoMode={demoMode}
          lang={lang}
          onToggleLang={toggleLang}
        />
      </Suspense>
    );
  }

  if (demoMode && (path === '/' || path === '')) {
    return (
      <Suspense fallback={null}>
        {runtime && <DemoBanner runtime={runtime} lang={lang} />}
        <DemoLandingPage
          runtime={runtime!}
          theme={theme}
          onToggleTheme={toggleTheme}
          lang={lang}
          onToggleLang={toggleLang}
        />
      </Suspense>
    );
  }

  if (loading && (path === '/' || path === '')) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      {runtime && <DemoBanner runtime={runtime} lang={lang} />}
      <AdminPage theme={theme} onToggleTheme={toggleTheme} demoMode={demoMode} />
    </Suspense>
  );
}
