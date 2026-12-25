// =====================================================
// backend/sysPerfilCore.js · v0.2.0
// Wix Members es la fuente del avatar.

import wixData from 'wix-data';
import { mediaManager } from 'wix-media-backend';

import { members } from 'wix-members.v2';
import { elevate } from 'wix-auth';

const getMember = elevate(members.getMember);
const updateMember = elevate(members.updateMember);

const CMS_USR = 'SCaD_USR';
const OPTS = { suppressAuth: true };
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

function clean(value) {
    return String(value ?? '').trim();
}

// wix:image://v1/<id>/<nombre>#... → https://static.wixstatic.com/media/<id>
export function sysAvatarUrl(value) {
    const s = clean(value);
    if (!s) return '';
    if (s.startsWith('wix:image://v1/')) {
        const id = s.slice('wix:image://v1/'.length).split('/')[0];
        return id ? `https://static.wixstatic.com/media/${id}` : '';
    }
    return /^https?:\/\//i.test(s) ? s : '';
}

async function subirFoto(app, memberId, foto) {
    const mimeType = clean(foto?.mimeType).toLowerCase();
    if (!ALLOWED_TYPES.includes(mimeType)) {
        return { ok: false, mensaje: 'Formato de imagen no permitido (JPG, PNG o WEBP).' };
    }
    const base64 = String(foto?.base64 || '').replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length || buffer.length > MAX_BYTES) {
        return { ok: false, mensaje: 'La fotografía debe pesar máximo 5 MB.' };
    }
    const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const safeApp = clean(app).toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    const uploaded = await mediaManager.upload(
        `/sys/perfiles/${safeApp}`,
        buffer,
        `${safeApp}-${clean(memberId) || 'sin-member'}-${Date.now()}.${extension}`,
        {
            mediaOptions: { mimeType, mediaType: 'image' },
            metadataOptions: { isPrivate: false, isVisitorUpload: false }
        }
    );
    return { ok: true, fileUrl: clean(uploaded?.fileUrl) };
}

function memberAvatar(member) {
    const photo = member?.profile?.photo;
    return sysAvatarUrl(photo?.url || photo?.image?.url)
        || (photo?._id ? 'https://static.wixstatic.com/media/' + encodeURIComponent(photo._id) : '');
}

export async function actualizarAvatarWix(memberId, app, foto) {
    if (!foto?.base64) return { ok: false, mensaje: 'No se recibió la fotografía.' };
    if (!clean(memberId)) return { ok: false, mensaje: 'Miembro Wix no válido.' };
    const subida = await subirFoto(app, memberId, foto);
    if (!subida.ok) return subida;
    const url = sysAvatarUrl(subida.fileUrl);
    if (!url) throw new Error('Wix Media no devolvió una imagen utilizable.');
    const id = subida.fileUrl.startsWith('wix:image://v1/') ? subida.fileUrl.split('/')[3] : '';
    await updateMember(memberId, { profile: { photo: id ? { _id: id, url } : { url } } });
    const avatarUrl = memberAvatar(await getMember(memberId, { fieldsets: ['FULL'] }));
    if (!avatarUrl) throw new Error('Wix Members no confirmó la foto.');
    return { ok: true, avatar: avatarUrl, avatarUrl };
}

async function guardarEnUsr(usuario, { nombreVisible, telefono, foto } = {}) {
    const cambios = {};
    if (nombreVisible !== undefined) {
        const v = clean(nombreVisible);
        if (v.length > 80) return { ok: false, mensaje: 'El nombre visible excede 80 caracteres.' };
        cambios.nombreVisible = v;
    }
    if (telefono !== undefined) {
        const v = clean(telefono);
        if (v.length > 30) return { ok: false, mensaje: 'El teléfono excede 30 caracteres.' };
        cambios.telefono = v;
    }
    if (foto?.base64) return actualizarAvatarWix(usuario.memberId, usuario.app, foto);
    if (!Object.keys(cambios).length) return { ok: false, mensaje: 'No se recibieron cambios.' };

    const actualizado = await wixData.update(CMS_USR, { ...usuario, ...cambios }, OPTS);
    return {
        ok: true,
        usrId: clean(actualizado._id),
        nombreVisible: clean(actualizado.nombreVisible),
        telefono: clean(actualizado.telefono),
        avatar: clean(actualizado.avatar),
        avatarUrl: sysAvatarUrl(actualizado.avatar)
    };
}

// Perfil propio desde una app (identidad ya validada por el llamador).
// datos: { memberId, app, nombreVisible?, telefono?, foto? }  (undefined = no cambia)
export async function sysActualizarPerfil({ memberId, app, nombreVisible, telefono, foto } = {}) {
    const mid = clean(memberId);
    const appCode = clean(app).toUpperCase();
    if (!mid || !appCode) return { ok: false, mensaje: 'Faltan datos de identidad.' };

    if (appCode === 'CPC') {
        const member = await getMember(mid, { fieldsets: ['FULL'] });
        const profile = {};
        const nombre = nombreVisible === undefined ? undefined : clean(nombreVisible);
        const phone = telefono === undefined ? undefined : clean(telefono);
        if (nombre?.length > 80 || phone?.length > 30) return { ok: false, mensaje: 'Revisa la longitud del nombre y el teléfono.' };
        if (nombre !== undefined && nombre !== clean(member.profile?.nickname)) profile.nickname = nombre;
        const phones = member.contact?.phones || [];
        const changes = {};
        if (Object.keys(profile).length) changes.profile = profile;
        if (phone && phone !== phones[0]) changes.contact = { phones: [phone, ...phones.slice(1).filter(p => p !== phone)] };
        const photoResult = foto?.base64 ? await actualizarAvatarWix(mid, appCode, foto) : null;
        if (photoResult && !photoResult.ok) return photoResult;
        const saved = Object.keys(changes).length ? await updateMember(mid, changes) : member;
        return { ok: true, nombreVisible: clean(saved.profile?.nickname), telefono: clean(saved.contact?.phones?.[0]), avatarUrl: photoResult?.avatarUrl || memberAvatar(saved) };
    }

    const r = await wixData.query(CMS_USR).eq('memberId', mid).eq('app', appCode).limit(1).find(OPTS);
    const usuario = r.items?.[0];
    if (!usuario) return { ok: false, mensaje: `Usuario SYS no localizado para ${appCode}.` };
    return guardarEnUsr(usuario, { nombreVisible, telefono, foto });
}

// Avatar asignado por un administrador a un SCaD_USR concreto.
export async function sysActualizarAvatarUsr(usrId, foto) {
    const id = clean(usrId);
    if (!id) return { ok: false, mensaje: 'El usuario no tiene registro SYS.' };
    const usuario = await wixData.get(CMS_USR, id, OPTS);
    if (!usuario) return { ok: false, mensaje: 'Registro SYS no localizado.' };
    if (!foto?.base64) return { ok: false, mensaje: 'No se recibió la fotografía.' };
    if (!usuario.memberId) return { ok: false, mensaje: 'La ficha aún no está vinculada a Wix.' };
    return actualizarAvatarWix(usuario.memberId, usuario.app, foto);
}

// Perfil para mostrar. Busca por usrId o por memberId + app, con respaldo de
// avatar en otro registro SYS del mismo memberId.
export async function sysPerfilParaMostrar({ usrId = '', memberId = '', app = '' } = {}) {
    let usuario = null;
    const id = clean(usrId);
    if (id) usuario = await wixData.get(CMS_USR, id, OPTS).catch(() => null);
    const appCode = clean(app).toUpperCase();
    let mid = clean(memberId) || clean(usuario?.memberId);
    if (!usuario && mid && appCode) {
        const r = await wixData.query(CMS_USR).eq('memberId', mid).eq('app', appCode).limit(1).find(OPTS);
        usuario = r.items?.[0] || null;
    }

    const wixMember = mid ? await getMember(mid, { fieldsets: ['FULL'] }).catch(() => null) : null;
    const avatar = memberAvatar(wixMember);
    const avatarOrigen = avatar ? 'WIX' : '';
    return {
        usrId: clean(usuario?._id),
        nombreVisible: clean(usuario?.nombreVisible),
        telefono: clean(usuario?.telefono),
        avatar,
        avatarUrl: sysAvatarUrl(avatar),
        avatarOrigen
    };
}