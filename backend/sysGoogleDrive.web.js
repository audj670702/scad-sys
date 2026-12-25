// =====================================================
// backend/sysGoogleDrive.web.js · v0.1.3
// Compatible con backend/sysGoogleDrive.js · v0.1.5
// =====================================================

import { Permissions, webMethod } from 'wix-web-module';
import { currentMember } from 'wix-members-backend';
import {
  sysDriveResolverAdmin,
  sysDriveUrlAutorizacion,
  sysDriveEstado,
  sysDriveDesconectar,
  sysDriveConfiguracionPicker
} from 'backend/sysGoogleDrive';

async function adminActual(app, codigoEO, opciones = {}) {
  let member = null;
  try {
    member = await currentMember.getMember();
  } catch (_) {
    member = null;
  }
  const memberId = String(member?._id || '').trim();
  if (!memberId) throw new Error('Debes iniciar sesión.');
  const ctx = await sysDriveResolverAdmin(
    app, codigoEO, memberId, opciones
  );
  return { ...ctx, memberId };
}

export const sysGoogleDriveEstado = webMethod(
  Permissions.SiteMember,
  async ({ app = '', codigoEO = '' } = {}) => {
    try {
      const ctx = await adminActual(app, codigoEO);
      return {
        ...(await sysDriveEstado(ctx.eo._id)),
        esPrincipal: ctx.esPrincipal === true,
        ok: true
      };
    } catch (error) {
      return {
        ok: false,
        code: error?.code || 'DRIVE_ERROR',
        mensaje: error?.message ||
          'No fue posible consultar Google Drive.'
      };
    }
  }
);

export const sysGoogleDriveConectar = webMethod(
  Permissions.SiteMember,
  async ({ app = '', codigoEO = '', retorno = '' } = {}) => {
    try {
      const ctx = await adminActual(
        app, codigoEO, { soloPrincipal: true }
      );
      const url = await sysDriveUrlAutorizacion({
        app: ctx.app,
        codigoEO: ctx.eo.codigoEO,
        memberId: ctx.memberId,
        retorno
      });
      return { ok: true, url };
    } catch (error) {
      return {
        ok: false,
        code: error?.code || 'DRIVE_ERROR',
        mensaje: error?.message ||
          'No fue posible iniciar la conexión con Google Drive.'
      };
    }
  }
);

export const sysGoogleDriveDesconectar = webMethod(
  Permissions.SiteMember,
  async ({ app = '', codigoEO = '' } = {}) => {
    try {
      const ctx = await adminActual(
        app, codigoEO, { soloPrincipal: true }
      );
      return {
        ...(await sysDriveDesconectar(ctx.eo._id)),
        esPrincipal: true,
        ok: true
      };
    } catch (error) {
      return {
        ok: false,
        code: error?.code || 'DRIVE_ERROR',
        mensaje: error?.message ||
          'No fue posible desconectar Google Drive.'
      };
    }
  }
);

export const sysGoogleDrivePickerConfig = webMethod(
  Permissions.SiteMember,
  async ({ app = '', codigoEO = '' } = {}) => {
    try {
      const ctx = await adminActual(
        app, codigoEO, { soloPrincipal: true }
      );
      const config = await sysDriveConfiguracionPicker({
        app: ctx.app,
        codigoEO: ctx.eo.codigoEO,
        memberId: ctx.memberId
      });
      return {
        ...config,
        projectNumber: config.appId,
        ok: true
      };
    } catch (error) {
      return {
        ok: false,
        code: error?.code || 'DRIVE_ERROR',
        mensaje: error?.message ||
          'No fue posible preparar el selector de Google Drive.'
      };
    }
  }
);