// Recipe Treasury list: instant search and collection filter.
// Without JavaScript the full list is shown.
const root = document.querySelector<HTMLElement>('[data-recipe-list]');

if (root) {
  const search = root.querySelector<HTMLInputElement>('#recipe-search')!;
  const collection = root.querySelector<HTMLSelectElement>('#recipe-collection');
  const items = [...root.querySelectorAll<HTMLElement>('[data-search]')];
  const countEl = root.querySelector<HTMLElement>('#recipe-count')!;
  const emptyEl = root.querySelector<HTMLElement>('#recipe-empty')!;
  const one = countEl.dataset.one!;
  const many = countEl.dataset.many!;

  const normalize = (text: string) =>
    text.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  const update = () => {
    const terms = normalize(search.value).split(/\s+/).filter(Boolean);
    const coll = collection?.value ?? '';
    let shown = 0;
    for (const item of items) {
      const haystack = item.dataset.search!;
      const match =
        (!coll || item.dataset.collection === coll) && terms.every((term) => haystack.includes(term));
      item.hidden = !match;
      if (match) shown++;
    }
    countEl.textContent = shown === 1 ? one : many.replace('{n}', String(shown));
    emptyEl.hidden = shown > 0;
  };

  // Pre-normalize the search text once.
  for (const item of items) item.dataset.search = normalize(item.dataset.search!);
  search.addEventListener('input', update);
  collection?.addEventListener('change', update);
  update();
}
