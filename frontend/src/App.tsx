import { lazy, Suspense } from 'react'
import { BrowserRouter, Link, Route, Routes } from 'react-router'
import AppShell from './components/AppShell'
import { EmptyState } from './components/ui'
import ScanPage from './features/scan/ScanPage'
import TestPage from './features/test/TestPage'
import BuildPage from './features/build/BuildPage'

// three.js and maplibre are heavy; load those pages on demand.
const WorkbenchPage = lazy(() => import('./features/workbench/WorkbenchPage'))
const CityPage = lazy(() => import('./features/city/CityPage'))
const DemoPage = lazy(() => import('./features/demo/DemoPage'))
const DialPage = lazy(() => import('./features/dial/DialPage'))

function NotFound() {
  return (
    <main className="rc-page">
      <EmptyState title="That page doesn't exist." action={<Link to="/">Start a scan</Link>} />
    </main>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<ScanPage />} />
          <Route path="test" element={<TestPage />} />
          <Route path="build" element={<BuildPage />} />
          <Route path="workbench" element={<WorkbenchPage />} />
          <Route path="city" element={<CityPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        {/* The demo runs full-screen, outside the app chrome. */}
        <Route
          path="demo"
          element={
            <Suspense fallback={null}>
              <DemoPage />
            </Suspense>
          }
        />
        {/* Self-contained dial demo that works even before the other steps are done. */}
        <Route
          path="dial"
          element={
            <Suspense fallback={null}>
              <DialPage />
            </Suspense>
          }
        />
      </Routes>
    </BrowserRouter>
  )
}
