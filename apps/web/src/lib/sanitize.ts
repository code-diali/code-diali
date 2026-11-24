/**
 * Sanitisation défensive du HTML rendu côté client (V1 M9).
 *
 * Le HTML riche (description produit, articles d'aide) est stocké côté admin
 * et rendu via `dangerouslySetInnerHTML` : la sanitisation neutralise
 * script/iframe/style/form et les attributs `on*`/`javascript:`/`srcdoc`
 * AVANT rendu. Elle est appliquée PARTOUT où du HTML admin est injecté —
 * un compte admin compromis ne doit pas pouvoir exécuter de script chez
 * les visiteurs.
 *
 * Implémentation DOM côté client ('use client' partout où elle sert) : le
 * navigateur parse le HTML dans un <template> inerte (aucune exécution),
 * puis on retire les éléments/attributs dangereux.
 */
export function sanitizeHtml(html: string): string {
  if (typeof document === 'undefined') return html;
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content
    .querySelectorAll('script, iframe, object, embed, style, link, meta, form, input, button')
    .forEach((n) => n.remove());
  template.content.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (
        name.startsWith('on') ||
        (name === 'href' && /^\s*javascript:/i.test(attr.value)) ||
        name === 'srcdoc'
      ) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return template.innerHTML;
}
