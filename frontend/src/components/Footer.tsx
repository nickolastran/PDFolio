import { Link } from "react-router";
import { SOURCE } from "../api";
import Logo from "./Logo";

const PAGES = [
  ["All Tools", "/"], ["Privacy Policy", "/privacy"], ["Terms of Service", "/terms"], ["Docs", "/docs"],
  ["Changelog", "/changelog"], ["About", "/about"], ["Contact", "/contact"],
];

export default function Footer() {
  return (
    <footer className="mt-16 border-t border-line text-sm text-muted">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-4 px-4 py-8 sm:px-6">
        <nav aria-label="Site" className="flex flex-wrap gap-x-6 gap-y-2">
          {PAGES.map(([label, to]) => <Link key={to} to={to} className="hover:text-fg">{label}</Link>)}
          {/* The AGPL license asks public sites to offer their source. */}
          <a href={SOURCE} target="_blank" rel="noreferrer" className="hover:text-fg">Source code</a>
        </nav>
        {/* ml-auto keeps it on the right, even when it wraps onto its own line. */}
        <p className="ml-auto flex items-center gap-2">
          <Logo size={16} />
          © {new Date().getFullYear()} Nickolas Tran · PDFolio
        </p>
      </div>
    </footer>
  );
}
