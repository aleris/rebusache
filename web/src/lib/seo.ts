import { useEffect } from 'react';

export const DEFAULT_SEO_TITLE = 'Rebusache — Rebus de final de săptămână în limba română';
export const DEFAULT_SEO_DESCRIPTION =
  'Rebusache — rebus de final de săptămână în limba română: nivel ușor vineri, echilibrat sâmbătă și greu duminică. Diacritice corecte, punctaj și salvare automată. Gratuit, fără cont.';

interface SeoOptions {
  title?: string;
  description?: string;
}

function updateMeta(selector: string, content: string) {
  const element = document.head.querySelector<HTMLMetaElement>(selector);
  if (element) {
    element.setAttribute('content', content);
  }
}

function applyMeta(title: string, description: string) {
  document.title = title;
  updateMeta('meta[name="description"]', description);
  updateMeta('meta[property="og:title"]', title);
  updateMeta('meta[property="og:description"]', description);
  updateMeta('meta[name="twitter:title"]', title);
  updateMeta('meta[name="twitter:description"]', description);
}

/**
 * Updates the document title and description tags for the current route.
 * Restores the default landing metadata when the route unmounts.
 */
export function useSeo({ title, description }: SeoOptions = {}) {
  useEffect(() => {
    const resolvedTitle = title ? `${title} — Rebusache` : DEFAULT_SEO_TITLE;
    const resolvedDescription = description ?? DEFAULT_SEO_DESCRIPTION;

    applyMeta(resolvedTitle, resolvedDescription);

    return () => {
      applyMeta(DEFAULT_SEO_TITLE, DEFAULT_SEO_DESCRIPTION);
    };
  }, [title, description]);
}
