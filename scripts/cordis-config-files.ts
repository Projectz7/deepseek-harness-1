/** Cordis Loader configuration file discovery. */

import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Return repository-relative Cordis Loader YAML paths under `root`.
 *
 * Translation consistency records are YAML sidecars, never Loader inputs.
 *
 * @param root Repository root to scan.
 * @returns Sorted repository-relative Loader configuration paths.
 */
export function cordisConfigFiles(root: string): string[] {
  return globSync(['**/*cordis*.yml', '**/*cordis*.yaml'], {
    cwd: root,
    exclude: ['.claude/**', 'node_modules/**', 'vendor/**', '**/*.i18n.yaml'],
  }).filter((file) => {
    // A symlink to another config is checked out as a one-line text pointer on
    // Windows (core.symlinks=false). Its target is scanned separately; the
    // pointer itself has no Loader entry array.
    const content = readFileSync(join(root, file), 'utf8').trim()
    return !/^\.{1,2}\/[^|\n]+$/.test(content)
  }).sort()
}
