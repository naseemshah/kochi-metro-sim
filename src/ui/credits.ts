// SPDX-License-Identifier: GPL-3.0-or-later
//
// Everything the game is made with. Licences in full: THIRD_PARTY_LICENSES.md.

export interface Credit {
  name: string;
  url: string;
  /** What it does here. */
  use: string;
  /** Short name of the licence or terms. */
  terms: string;
  /** Packages of package.json that this stands for. */
  packages?: readonly string[];
}

export interface CreditGroup {
  title: string;
  note?: string;
  items: readonly Credit[];
}

export const CREDITS: readonly CreditGroup[] = [
  {
    title: 'In the game',
    items: [
      { name: 'Three.js', url: 'https://threejs.org/', use: 'Draws the 3D world', terms: 'MIT', packages: ['three'] },
      { name: 'Tailwind CSS', url: 'https://tailwindcss.com/', use: 'Styles the screens', terms: 'MIT', packages: ['tailwindcss', '@tailwindcss/vite'] },
    ],
  },
  {
    title: 'Maps and data',
    items: [
      { name: 'OpenStreetMap', url: 'https://www.openstreetmap.org/copyright', use: 'Tracks, roads, buildings, water and parks. © OpenStreetMap contributors', terms: 'ODbL 1.0' },
      { name: 'Microsoft Building Footprints', url: 'https://github.com/microsoft/GlobalMLBuildingFootprints', use: 'More building outlines', terms: 'ODbL 1.0' },
      { name: 'Copernicus GLO-30', url: 'https://registry.opendata.aws/copernicus-dem/', use: 'Height of the land. © DLR and Airbus', terms: 'Copernicus DEM licence' },
      { name: 'ESA WorldCover 2021', url: 'https://esa-worldcover.org/', use: 'Where there are trees, fields and water', terms: 'CC BY 4.0' },
      { name: 'Copernicus Sentinel-2', url: 'https://sentinels.copernicus.eu/', use: 'Satellite map. Contains modified Copernicus Sentinel data 2026', terms: 'Sentinel data terms' },
      { name: 'Open-Meteo', url: 'https://open-meteo.com/', use: 'Live weather in Kochi', terms: 'CC BY 4.0' },
      { name: 'Kochi Metro project reports', url: 'https://kochimetro.org/', use: 'Published distances, curves, gradients and train names', terms: 'Public documents' },
    ],
  },
  {
    title: 'Lettering',
    items: [
      { name: 'Manjari', url: 'https://smc.org.in/fonts/manjari', use: 'Malayalam and English, by Swathanthra Malayalam Computing', terms: 'OFL 1.1' },
      { name: 'Noto Sans Malayalam', url: 'https://github.com/notofonts/malayalam', use: 'Malayalam on signs', terms: 'OFL 1.1' },
      { name: 'Inter', url: 'https://rsms.me/inter/', use: 'Signs and driving display', terms: 'OFL 1.1' },
    ],
  },
  {
    title: 'People, pictures and sound',
    items: [
      { name: 'Blender', url: 'https://www.blender.org/', use: 'Passengers, guards and pictures', terms: 'GPL' },
      { name: 'OpenVDB', url: 'https://www.openvdb.org/', use: 'Shapes the people', terms: 'Apache 2.0' },
      { name: 'edge-tts', url: 'https://github.com/rany2/edge-tts', use: 'Fetches the spoken announcements', terms: 'LGPL 3.0' },
      { name: 'PyWorld', url: 'https://github.com/JeremyCCHsu/Python-Wrapper-for-World-Vocoder', use: 'Shapes the voices on the intercom', terms: 'MIT' },
      { name: 'FFmpeg', url: 'https://ffmpeg.org/', use: 'Mixes and saves the sound', terms: 'LGPL / GPL' },
    ],
  },
  {
    title: 'Building and testing',
    items: [
      { name: 'TypeScript', url: 'https://www.typescriptlang.org/', use: 'The language of the code', terms: 'Apache 2.0', packages: ['typescript'] },
      { name: 'Vite', url: 'https://vite.dev/', use: 'Puts the game together', terms: 'MIT', packages: ['vite'] },
      { name: 'Vitest', url: 'https://vitest.dev/', use: 'Runs the tests', terms: 'MIT', packages: ['vitest'] },
      { name: 'tsx', url: 'https://tsx.hirok.io/', use: 'Runs the map scripts', terms: 'MIT', packages: ['tsx'] },
      { name: 'DefinitelyTyped', url: 'https://github.com/DefinitelyTyped/DefinitelyTyped', use: 'Type descriptions', terms: 'MIT', packages: ['@types/three', '@types/node'] },
      { name: 'Node.js', url: 'https://nodejs.org/', use: 'Runs the build', terms: 'MIT' },
      { name: 'Python', url: 'https://www.python.org/', use: 'Runs the data and sound scripts', terms: 'PSF' },
      { name: 'NumPy', url: 'https://numpy.org/', use: 'Number work in those scripts', terms: 'BSD' },
      { name: 'uv', url: 'https://docs.astral.sh/uv/', use: 'Fetches what those scripts need', terms: 'Apache 2.0 / MIT' },
      { name: 'GDAL', url: 'https://gdal.org/', use: 'Cuts the land and satellite maps', terms: 'MIT' },
      { name: 'Overpass API', url: 'https://overpass-api.de/', use: 'Looks things up in OpenStreetMap', terms: 'AGPL 3.0' },
    ],
  },
  {
    title: 'Services',
    note: 'These are not open source.',
    items: [
      { name: 'Microsoft neural voices', url: 'https://learn.microsoft.com/azure/ai-services/speech-service/language-support', use: 'Speak the announcements', terms: 'Microsoft terms' },
      { name: 'Google Fonts', url: 'https://fonts.google.com/', use: 'Delivers the lettering', terms: 'Google terms' },
      { name: 'Cloudflare', url: 'https://workers.cloudflare.com/', use: 'Hosts the game and race rooms', terms: 'Cloudflare terms' },
      { name: 'GitHub', url: 'https://github.com/', use: 'Keeps the code', terms: 'GitHub terms' },
      { name: 'Google Analytics', url: 'https://marketingplatform.google.com/about/analytics/', use: 'Counts visits, if you agree', terms: 'Google terms' },
      { name: 'Microsoft Clarity', url: 'https://clarity.microsoft.com/', use: 'Shows how pages are used, if you agree', terms: 'Microsoft terms' },
    ],
  },
];

export function creditsHtml(codeUrl: string): string {
  const link = (url: string, text: string): string => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
  return /* html */ `
    <p class="credits-intro">The game's own code, 3D models and drawings are open source under GPL 3.0 or later. ${link(codeUrl, 'See the code')} or ${link(`${codeUrl}/blob/main/THIRD_PARTY_LICENSES.md`, 'the full licence list')}.</p>
    ${CREDITS.map(
      (g) => /* html */ `
      <section>
        <h3>${g.title}</h3>${g.note ? `<p class="credits-note">${g.note}</p>` : ''}
        <ul>${g.items
          .map((c) => `<li><span class="credits-what">${link(c.url, c.name)}<span>${c.use}</span></span><span class="credits-terms">${c.terms}</span></li>`)
          .join('')}</ul>
      </section>`
    ).join('')}`;
}
