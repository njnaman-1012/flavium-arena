// Turns the drawings of the Android app into SVG, so both apps show the same ones.
//   node scripts/convert-pictures.mjs
// Run it again after a drawing in app/src/main/res/drawable has changed.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const from = new URL('../../app/src/main/res/drawable/', import.meta.url);
const pictures = new URL('../public/pictures/', import.meta.url);
const icons = {};

const colour = (value, icon) => {
  if (!value || /^#00/.test(value) && value.length === 9) return 'none';
  if (icon && value !== '#FFFFFF') return 'currentColor';
  return value.length === 9 ? `#${value.slice(3)}` : value;
};

for (const file of readdirSync(from).filter((name) => /^(ic|ill)_.*\.xml$/.test(name))) {
  const xml = readFileSync(new URL(file, from), 'utf8');
  const icon = file.startsWith('ic_');
  const [width, height] = ['Width', 'Height'].map((side) => new RegExp(`viewport${side}="([\\d.]+)"`).exec(xml)[1]);
  const paths = [...xml.matchAll(/<path([\s\S]*?)\/>/g)].map(([, attributes]) => {
    const get = (name) => new RegExp(`android:${name}="([^"]*)"`).exec(attributes)?.[1];
    const stroke = colour(get('strokeColor'), icon);
    return `<path d="${get('pathData').replace(/\s+/g, ' ').trim()}" fill="${colour(get('fillColor'), icon)}"`
      + (stroke === 'none' ? '' : ` stroke="${stroke}" stroke-width="${get('strokeWidth')}"`
        + ` stroke-linecap="${get('strokeLineCap')}" stroke-linejoin="${get('strokeLineJoin')}"`) + '/>';
  });
  if (icon) {
    icons[file.slice(3, -4)] = [...paths.join('').matchAll(/<path d="([^"]*)" fill="([^"]*)"/g)]
      .map(([, d, fill]) => (fill === 'none' ? { d } : { d, filled: true }));
  } else {
    writeFileSync(new URL(file.slice(4).replace('.xml', '.svg'), pictures),
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${paths.join('')}</svg>\n`);
  }
}
writeFileSync(new URL('../src/ui/icons.json', import.meta.url), `${JSON.stringify(icons, null, 1)}\n`);
