import { File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';

export async function writeCacheFile(filename: string, content: string): Promise<File> {
  const file = new File(Paths.cache, filename);
  try {
    if (file.exists) file.delete();
  } catch {
    // ignore
  }
  file.create();
  await file.write(content);
  return file;
}

export async function shareTextFile(filename: string, content: string, mimeType: string): Promise<string> {
  const file = await writeCacheFile(filename, content);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: filename });
  }
  return file.uri;
}

export async function pickTextFile(): Promise<{ name: string; uri: string; text: string } | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets || result.assets.length === 0) return null;
  const asset = result.assets[0];
  const file = new File(asset.uri);
  const text = await file.text();
  return { name: asset.name, uri: asset.uri, text };
}

export async function pickCSVFile(): Promise<{ name: string; uri: string; text: string } | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'text/comma-separated-values', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets || result.assets.length === 0) return null;
  const asset = result.assets[0];
  const file = new File(asset.uri);
  const text = await file.text();
  return { name: asset.name, uri: asset.uri, text };
}

export interface PickedWorkoutFile {
  name: string;
  uri: string;
  size: number;
}

export async function pickWorkoutCSVFile(): Promise<PickedWorkoutFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'text/comma-separated-values', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets || result.assets.length === 0) return null;
  const asset = result.assets[0];
  const file = new File(asset.uri);
  let size = asset.size ?? 0;
  if (!size) {
    try {
      size = file.size;
    } catch {
      size = 0;
    }
  }
  return { name: asset.name, uri: asset.uri, size };
}

function nextTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Stream a file as UTF-8 text in fixed-size byte chunks. Decodes across chunk
 * boundaries and yields to the UI between chunks. Returns false when cancelled.
 */
export async function readTextFileChunks(
  uri: string,
  onChunk: (text: string, bytesRead: number) => void | Promise<void>,
  options: {
    chunkSize?: number;
    isCancelled?: () => boolean;
  } = {},
): Promise<boolean> {
  const file = new File(uri);
  const handle = file.open(FileMode.ReadOnly);
  const decoder = new TextDecoder('utf-8');
  const chunkSize = options.chunkSize ?? 32 * 1024;
  let bytesRead = 0;
  let cancelled = false;
  try {
    while (true) {
      if (options.isCancelled?.()) {
        cancelled = true;
        break;
      }
      const bytes = await handle.readBytes(chunkSize);
      if (bytes.length === 0) break;
      bytesRead += bytes.length;
      const text = decoder.decode(bytes, { stream: true });
      if (text) await onChunk(text, bytesRead);
      await nextTick();
      if (options.isCancelled?.()) {
        cancelled = true;
        break;
      }
    }
    if (!cancelled) {
      const tail = decoder.decode();
      if (tail) await onChunk(tail, bytesRead);
    }
  } finally {
    handle.close();
  }
  return !cancelled;
}
