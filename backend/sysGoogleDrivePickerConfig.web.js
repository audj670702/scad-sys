// backend/sysGoogleDrivePickerConfig.web.js · v0.1.1
// Configuración de Picker para CPC; autorización por sesión Wix y admPrincipal.
import { Permissions, webMethod } from 'wix-web-module';
import { currentMember } from 'wix-members-backend';
import { sysDriveConfiguracionPicker } from 'backend/sysGoogleDrive';

async function configuracion(app, codigoEO) {
  const member = await currentMember.getMember();
  const memberId = String(member?._id || '').trim();
  if (!memberId) throw new Error('Debes iniciar sesión.');
  const config = await sysDriveConfiguracionPicker({ app, codigoEO, memberId });
  return { ...config, projectNumber: config.appId };
}

export const cpcClientDrivePickerConfig = webMethod(
  Permissions.SiteMember,
  async (codigoEO = '') => configuracion('CPC', codigoEO)
);

export const sysGoogleDrivePickerConfig = webMethod(
  Permissions.SiteMember,
  async ({ app = '', codigoEO = '' } = {}) => {
    try { return { ...(await configuracion(app, codigoEO)), ok: true }; }
    catch (error) { return { ok: false, code: error?.code || 'DRIVE_ERROR', mensaje: error?.message || 'No fue posible preparar el selector de Google Drive.' }; }
  }
);
