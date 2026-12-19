import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="container-page flex min-h-[60vh] flex-col items-start justify-center py-20">
      <p className="kicker">Page not found</p>
      <h1 className="mt-3 font-display text-4xl">We can't find that page.</h1>
      <p className="mt-4 max-w-prose text-ink/70">
        The link may be old or mistyped. Try one of these instead.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link to="/" className="btn-primary">
          Go to the home page
        </Link>
        <Link to="/programmes" className="btn-secondary">
          Browse programmes
        </Link>
      </div>
    </div>
  );
}
