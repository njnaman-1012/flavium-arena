/** More specific names first ("table tennis" before "tennis"), as in Ui.sportPicture. */
const PICTURES: [RegExp, string][] = [
  [/foot|soccer|futsal/, 'football'],
  [/cricket/, 'cricket'],
  [/badminton/, 'badminton'],
  [/table tennis|ping/, 'table_tennis'],
  [/tennis/, 'lawn_tennis'],
  [/squash/, 'squash'],
  [/swim/, 'swimming'],
  [/pool|snooker|billiard/, 'pool_8_ball'],
  [/carrom/, 'carrom'],
  [/chess/, 'chess'],
  [/athletic|track|race/, 'athletics'],
  [/volley|throwball/, 'volleyball'],
  [/tug/, 'tug_of_war'],
  [/basket|ball/, 'basketball'],
];

export function sportPicture(name: string): string {
  const wanted = name.toLowerCase();
  return `/pictures/${PICTURES.find(([words]) => words.test(wanted))?.[1] ?? 'medal'}.svg`;
}
