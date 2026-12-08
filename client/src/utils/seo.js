import { useEffect } from 'react';

/**
 * Per-page titles, descriptions and Open Graph tags.
 *
 * The GO-LIVE brief noted the storefront had no robots/sitemap/meta story at
 * all. The utility exists so each page can state ONE specific identity a
 * crawler (or a WhatsApp link preview) can use - plain function, no dependency,
 * restores the previous document title on unmount so back-navigation cannot
 * strand a product name on the home tab.
 */
const setMeta = (selector, attr, value) => {
  if (!value) return;
  let tag = document.head.querySelector(selector);
  if (!tag) {
    tag = document.createElement('meta');
    const [key, val] = selector.replace('meta[', '').replace(']', '').split('=');
    tag.setAttribute(key, val.replace(/"/g, ''));
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', String(value));
};

export default function useSeo({ title, description, image }) {
  useEffect(() => {
    const prev = document.title;
    if (title) {
      document.title = title.includes('Apna Optician') ? title : `${title} | Apna Optician`;
      setMeta('meta[property="og:title"]', 'property', title);
    }
    if (description) {
      setMeta('meta[name="description"]', 'name', description);
      setMeta('meta[property="og:description"]', 'property', description);
    }
    if (image) setMeta('meta[property="og:image"]', 'property', image);
    setMeta('meta[property="og:url"]', 'property', window.location.href);
    return () => {
      document.title = prev;
    };
  }, [title, description, image]);
}
