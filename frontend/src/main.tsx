import { LayoutGrid } from "lucide-react";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router";
import { getTools, type ToolList } from "./api";
import Footer from "./components/Footer";
import Logo from "./components/Logo";
import ThemeToggle from "./components/ThemeToggle";
import "./index.css";
import Changelog from "./pages/Changelog";
import Home, { ToolGrid } from "./pages/Home";
import { About, Contact, Docs, Privacy, Terms } from "./pages/Info";
import ToolPage from "./pages/ToolPage";

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

function App() {
  const [server, setServer] = useState<ToolList | null>(null);
  useEffect(() => {
    getTools().then(setServer).catch(() => setServer({ tools: {}, limits: { file_mb: 0, total_mb: 0, files: 0 } }));
  }, []);

  return (
    <BrowserRouter>
      <ScrollToTop />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:p-2">Skip to content</a>
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
            <Logo />
            PDFolio
          </Link>
          <div className="flex items-center gap-2">
            <nav aria-label="Popular tools" className="mr-2 hidden items-center gap-5 text-sm md:flex">
              {[["Merge PDF", "/merge"], ["Split PDF", "/split"], ["Compress PDF", "/compress"]].map(([label, to]) => (
                <Link key={to} to={to} className="text-muted hover:text-fg">{label}</Link>
              ))}
            </nav>
            <button type="button" popoverTarget="tools-menu" className="flex h-9 items-center gap-2 rounded border border-line px-3 text-sm hover:bg-subtle">
              <LayoutGrid size={16} aria-hidden /> Tools
            </button>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <div
        id="tools-menu"
        popover="auto"
        aria-label="All tools"
        onClick={(e) => (e.target as HTMLElement).closest("a") && e.currentTarget.hidePopover()}
        className="inset-x-0 top-16 bottom-auto m-0 max-h-[calc(100vh-4rem)] w-full overflow-y-auto border-b border-line bg-bg text-fg shadow-lg backdrop:bg-black/30"
      >
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
          <ToolGrid server={server} menu />
        </div>
      </div>
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6">
        <Routes>
          <Route path="/" element={<Home server={server} />} />
          <Route path="/about" element={<About />} />
          <Route path="/changelog" element={<Changelog />} />
          <Route path="/docs" element={<Docs server={server} />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/:toolId" element={<ToolPage server={server} />} />
        </Routes>
      </main>
      <Footer />
    </BrowserRouter>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
