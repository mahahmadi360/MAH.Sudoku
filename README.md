# Sudoku

This Sudoku application is entirely written by AI. You can play it online at [Sudoku](https://mahahmadi360.github.io/MAH.Sudoku/).

This project is built with Angular 21.

## Development server

To start a local development server, run:

```bash
npm start
```

or

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Building

To build the project, run:

```bash
npm run build
```

This will compile your project and store the build artifacts in the `dist/` directory.

## Versioning and app updates

The app version is shown next to the title (for example "Sudoku 1.0.0"). It comes from the
`version` field in `package.json`. **Raise it in every release** (every change merged to
`master`), for example with `npm version patch --no-git-tag-version`, so users can see which
version they are running.

The production build includes an Angular service worker (`ngsw-config.json`). When a
new version is deployed, the installed PWA downloads it in the background and an
**Update** button appears in the toolbar. Tapping it switches to the new version and
reloads the app. The app checks for updates on start, when it comes back to the
foreground, and every 30 minutes.

## Scripts

Available npm scripts in this repository:

- `npm start` / `ng serve` — start the development server
- `npm run build` — build the application
- `npm run watch` — build in watch mode for development
- `npm test` — generate puzzles for every difficulty and verify them (`npm test -- 100` for more)

## Difficulty levels

Each difficulty allows a fixed set of solving techniques, and every generated puzzle needs at least one technique of its level:

| Difficulty | Techniques allowed |
| --- | --- |
| Easy | Full house, naked single, hidden single |
| Medium | + Pointing, claiming, naked/hidden pair, naked triple |
| Hard | + Hidden triple, naked/hidden quad, X-Wing, Skyscraper, 2-String Kite |
| Expert | + Swordfish, XY-Wing, Simple Coloring, Empty Rectangle |

The generator (`src/app/core/sudoku/`) digs holes in a random solved grid one cell at a time. After each hole it checks that the techniques of the chosen level can still solve the puzzle; if not, the digit goes back. A puzzle solved by these sound techniques also has exactly one solution, so no separate brute-force uniqueness check is needed.

## Additional Resources

For more information on using the Angular CLI, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
