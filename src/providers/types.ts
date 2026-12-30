import type { FileEntry } from '../utils/fileSystem';

// A remote source exposes immutable file metadata and read operations. It never
// returns local file handles or an API capable of writing to the repository.
export interface DocumentWorkspace {
  name: string;
  entries: FileEntry[];
  initialFile: FileEntry | null;
  resolveLink(fromPath: string, href: string): { file: FileEntry; fragment?: string } | undefined;
}
