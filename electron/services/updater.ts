import { t } from '../i18n';
import { app, dialog } from 'electron';
import { autoUpdater } from 'electron-updater';

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Downloads new GitHub releases in the background (installed version only; the portable
 * build cannot replace itself). `beforeRestart` must let the windows close.
 */
export function startAutoUpdate(beforeRestart: () => void): void {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return;

  autoUpdater.on('error', (err) => console.warn('[update]', err.message));
  autoUpdater.once('update-downloaded', async (info) => {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'ASIO',
      message: t('ASIO {0} is ready to install.', info.version),
      detail: t('Restart now, or it will be installed when you quit.'),
      buttons: [t('Restart now'), t('Later')],
      defaultId: 0,
      cancelId: 1
    });
    if (response !== 0) return;
    beforeRestart();
    autoUpdater.quitAndInstall();
  });

  const check = () => void autoUpdater.checkForUpdates().catch(() => undefined);
  check();
  setInterval(check, CHECK_INTERVAL_MS).unref();
}
