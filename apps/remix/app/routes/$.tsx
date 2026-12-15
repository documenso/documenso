import { data } from 'react-router';

// React Router skips middleware and loaders when no route matches, so a 404 would render without
// the CSP nonce (blocking every inline script, including hydration) and without root loader data.
// Matching every path here makes the root middleware and loader run before the 404 is thrown.
export const loader = () => {
  throw data(null, { status: 404 });
};

// Without a default export this becomes a resource route and returns a bare 404 instead of the page.
export default function NotFoundRoute() {
  return null;
}
