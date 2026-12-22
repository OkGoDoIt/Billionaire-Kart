// The site build supplies the same destinations as both homepage menus.
const picker = document.querySelector('select#platform');
if (picker?.options.length > 1) {
  const current = [...picker.options].findIndex(option => option.defaultSelected);
  const reset = () => { picker.selectedIndex = current; };
  reset();
  window.addEventListener('pageshow', reset);
  picker.onchange = () => location.assign(picker.value);
  picker.hidden = false;
}
