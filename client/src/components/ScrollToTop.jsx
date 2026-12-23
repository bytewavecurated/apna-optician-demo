import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/*
 * Every route change starts at the top of the page.
 *
 * A single-page app keeps the scroll position across navigation, so following a
 * footer or navbar link landed you halfway down the next page - often past the
 * heading you clicked through to read. This resets on path change only: the hash
 * is left alone so in-page anchors still work.
 */
const ScrollToTop = () => {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) return;
    /* The console scrolls inside its content column, not the window, so both are
       reset - whichever shell the route belongs to. */
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.querySelectorAll('.pf-content, main').forEach((el) => {
      if (el.scrollTop > 0) el.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    });
  }, [pathname, hash]);

  return null;
};

export default ScrollToTop;
