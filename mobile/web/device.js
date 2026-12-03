import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const native = Capacitor.isNativePlatform();

export function prepareDevice() {
  if (!native) return;
  document.documentElement.dataset.native = Capacitor.getPlatform();
  void App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) window.dispatchEvent(new Event('focus'));
  });
  if (Capacitor.getPlatform() === 'android') {
    void App.addListener('backButton', ({ canGoBack }) => {
      const dialog = document.querySelector('dialog[open]');
      if (dialog) {
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
      } else if (canGoBack) {
        window.history.back();
      } else {
        void App.minimizeApp();
      }
    });
  }
}

export async function shareNativeFile(filename, contents) {
  if (!native) return false;
  const { uri } = await Filesystem.writeFile({
    directory: Directory.Cache,
    path: 'monthwell-exports/' + filename,
    data: contents,
    encoding: Encoding.UTF8,
    recursive: true,
  });
  await Share.share({ title: filename, files: [uri] });
  return true;
}
