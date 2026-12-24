/** Every page of a list in App Store Connect, as one answer. */
export async function pages(apple, path) {
  const all = { data: [], included: [] };
  for (let next = path, left = 20; next; left--) {
    const page = await apple('GET', next);
    if (!Array.isArray(page?.data) || !left) throw new Error(`App Store Connect gave no usable list for ${path.split('?')[0]}`);
    all.data.push(...page.data); all.included.push(...page.included || []);
    next = page.links?.next?.replace(/^https:\/\/[^/]+(\/v1(?=\/))?/, '');
  }
  return all;
}
