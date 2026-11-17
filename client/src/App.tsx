import { lazy, Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

const queryClient = new QueryClient();

// Dev-only styleguide routes; tree-shaken out of production builds.
const Styleguide = import.meta.env.DEV ? lazy(() => import('./pages/dev/styleguide')) : null;
const StyleguidePublic = import.meta.env.DEV
  ? lazy(() => import('./pages/dev/styleguide-public'))
  : null;
const StyleguideTv = import.meta.env.DEV ? lazy(() => import('./pages/dev/styleguide-tv')) : null;

// Placeholder only. Screens from PRD §11 are added in later steps.
function Placeholder() {
  return (
    <main className="p-6">
      <h1 className="text-title font-semibold">AROGYAflow</h1>
      <p className="mt-1 text-muted-foreground">No screens yet.</p>
    </main>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Suspense fallback={null}>
          <Routes>
            {Styleguide && StyleguidePublic && StyleguideTv ? (
              <>
                <Route path="/dev/styleguide" element={<Styleguide />} />
                <Route path="/dev/styleguide/public" element={<StyleguidePublic />} />
                <Route path="/dev/styleguide/tv" element={<StyleguideTv />} />
              </>
            ) : null}
            <Route path="*" element={<Placeholder />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
