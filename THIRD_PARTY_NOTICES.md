# Third-Party Notices

Wakaply uses open-source software and public reference assets. The project license is in `LICENSE`; third-party components remain under their own licenses.

## Runtime and development dependencies

| Component | License |
| --- | --- |
| Next.js | MIT |
| React / React DOM | MIT |
| TypeScript | Apache-2.0 |
| Tailwind CSS / PostCSS integration | MIT |
| next-intl | MIT |
| Drizzle ORM | Apache-2.0 |
| postgres.js | Unlicense |
| Zod | MIT |
| lucide-react | ISC |
| Playwright (development) | Apache-2.0 |
| ESLint / eslint-config-next (development) | MIT |

Refer to each package's own `LICENSE` file in `node_modules` for the complete text. Dependency versions are pinned in `package-lock.json`.

## Geographic boundaries

`src/evidence/world-miller.json` contains SVG country boundary paths derived from jVectorMap World (Miller projection), distributed by `@react-jvectormap/world`. The full attribution and MIT license text are preserved in `public/world-map-notice.txt`.

The map is a generalized basemap and is not a statement about borders.

## CPV vocabulary

`src/external/cpv.ts` contains a limited set of CPV 2008 main vocabulary division titles from the European Commission. Source, attribution and reuse notes are in `public/cpv-vocabulary-notice.txt`. Wakaply's six broad theme labels are original translations, not official CPV terminology. Review current European Commission reuse terms before redistributing derived classifications.

## TED procurement data

TED procurement observations are attributed to **TED · Publications Office of the European Union**. Official notice links and reuse terms are shown in the administrator interface. Review <https://ted.europa.eu/en/legal-notice> before enabling live synchronization or redistributing data.

## Fireworks AI

Fireworks AI is an optional external inference provider. Model names, pricing, token limits and provider terms must be reviewed by the operator before enabling AI. No Fireworks credentials or paid inference are included in this repository.
