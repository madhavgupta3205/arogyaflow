import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

const queryClient = new QueryClient();

// Placeholder only. Screens from PRD §11 are added in later steps.
function Placeholder() {
  return (
    <main className="p-6">
      <h1 className="text-lg font-semibold">AROGYAflow</h1>
      <p className="text-muted-foreground mt-1">Scaffold only. No screens yet.</p>
    </main>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="*" element={<Placeholder />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
