import { isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Reject an output tree that the asset copier would visit as one of its own inputs. */
export function assertOutputPath(output: string, sourceRoot: string): void {
  const normalized = (path: string): string => {
    const full = resolve(path);
    return process.platform === 'win32' ? full.toLowerCase() : full;
  };
  const out = normalized(output), root = normalized(sourceRoot);
  const inside = (parent: string): boolean => {
    const tail = relative(parent, out);
    return tail === '' || (tail !== '..' && !tail.startsWith(`..${sep}`) && !isAbsolute(tail));
  };
  if (out === root || ['dashboard', 'screenshots'].some((name) => inside(join(root, name)))) {
    throw new Error('output must be separate from the source root and copied assets (dashboard/screenshots); use out/');
  }
}
