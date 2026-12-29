import { NavLink, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import WalletConnection from './WalletConnection';

const links = [
  ['/solo-create', 'Create art'],
  ['/storymint', 'Comics'],
  ['/collab-create', 'Collaborate'],
  ['/gallery', 'Gallery'],
];

export default function NavBar() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <header
      className={'mast' + (pathname === '/' ? ' mast-home' : '')}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <a className="skip" href="#content">
        Skip to content
      </a>
      <div className="mast-row">
        <NavLink className="wordmark" to="/" onClick={() => setOpen(false)}>
          <img src="/favicon.svg?v=2" alt="" width="38" height="38" />
          SynthaMint
        </NavLink>
        <button
          ref={toggle}
          className="menu-toggle"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen(!open)}
          aria-controls="site-nav"
          aria-expanded={open}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav id="site-nav" className={open ? 'open' : ''} aria-label="Main">
          {links.map(([to, label]) => (
            <NavLink to={to} key={to} onClick={() => setOpen(false)}>
              {label}
            </NavLink>
          ))}
        </nav>
        <WalletConnection />
      </div>
    </header>
  );
}
