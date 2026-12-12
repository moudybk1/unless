// The app can live on its own subdomain (app.example.com) while the landing page stays on the main
// domain. Setting both variables turns that on, and next.config.ts adds the matching redirects. With
// either one missing every link stays relative and one host serves everything, which is the local setup.
const on = !!process.env.NEXT_PUBLIC_APP_URL && !!process.env.NEXT_PUBLIC_SITE_URL;
const clean = (url?: string) => (on && url ? url.replace(/\/$/, "") : "");

/** Prefix for links to app pages: `${APP_URL}/markets`. */
export const APP_URL = clean(process.env.NEXT_PUBLIC_APP_URL);
/** Prefix for links to the landing page: `${SITE_URL}/#how`. */
export const SITE_URL = clean(process.env.NEXT_PUBLIC_SITE_URL);
