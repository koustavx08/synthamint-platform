import { Link, useLocation } from 'react-router-dom';
export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <main className="wrap studio" id="content" data-title="lost">
      <h1>Page Not Found</h1>
      <p>There’s no page at {pathname}.</p>
      <div className="actions">
        <Link to="/" className="action">
          Return home
        </Link>
        <Link to="/gallery" className="action secondary">
          Browse gallery
        </Link>
      </div>
    </main>
  );
}
