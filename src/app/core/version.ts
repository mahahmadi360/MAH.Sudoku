import packageJson from '../../../package.json';

/**
 * Application version shown next to the title, e.g. "Sudoku 1.0.0".
 *
 * It comes from the "version" field in package.json. Raise it in every release
 * (every change merged to master), for example with `npm version patch|minor|major`.
 */
export const APP_VERSION: string = packageJson.version;
