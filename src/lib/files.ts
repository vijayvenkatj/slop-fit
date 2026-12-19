import { File, Paths } from 'expo-file-system';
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
