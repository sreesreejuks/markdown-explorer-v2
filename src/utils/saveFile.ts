/** Commit one user-selected target, and abort a failed write rather than reporting success. */
export async function writeLocalFile(handle: FileSystemFileHandle, content: string): Promise<void> {
  const writable = await handle.createWritable();
  try {
    await writable.write(content);
    await writable.close();
  } catch (error) {
    try { await writable.abort(); } catch { /* Preserve the original failure. */ }
    throw error;
  }
}
