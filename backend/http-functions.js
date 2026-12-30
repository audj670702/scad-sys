import { cpcClienteDeEnlace, cpcMiPersonalReportes } from "backend/cpcMiPersonal";
import { ok, badRequest, forbidden, notFound, serverError, response } from 'wix-http-functions';
import { obtenerHtmlPublico, mrdHtmlDocument } from 'backend/mrdEditorialCore';
import { members } from 'wix-members.v2';
import { elevate } from 'wix-auth';
import wixData from 'wix-data';
import { nexusAuth, signNexusToken, verifyNexusToken } from 'backend/nexusAuth';
import { mrdContexto, mrdOpciones, mrdRenovarToken } from 'backend/mrdSesionCore';
import { contextoApp as redesContextoApp } from 'backend/redesCore';
import { cpcVerificarSesionApp, cpcPrimeraEntrada } from 'backend/cpcAccesosCore';
import { cpcInstructorHttp } from 'backend/cpcInstructorHttp';
import { actualizarAvatarWix, sysActualizarPerfil, sysPerfilParaMostrar } from 'backend/sysPerfilCore';
import { sysConstanciaVigentePorOrigen } from 'backend/sysConstanciasCore';
import { sysVideollamadaUsuario, sysVideollamadaResponder } from 'backend/sysVideollamadasCore';
import { mediaManager } from 'wix-media-backend';
import {
  cambiarEstatusUsuarioResidencial,
  actualizarPermisoModuloResidencial,
  consultarAccesoModuloResidencial,
  listarReportesPropiosResidencial,
  crearReporteResidencial,
  listarReportesAdminResidencial,
  cambiarEstatusReporteAdminResidencial,
  actualizarPerfilResidencial
} from "backend/resResidencial.jsw";

import {
  obtenerBandeja,
  obtenerPendientes,
  obtenerUsuarios,
  crearConversacion,
  obtenerMensajes,
  enviarMensaje,
  marcarLeidos,
  eliminarConversacion
} from "backend/resMensajeria.js";

import {
  gymMensajeriaBandeja,
  gymMensajeriaMensajes,
  gymMensajeriaEnviar,
  gymMensajeriaMarcarLeida,
  gymMensajeriaPendientes
} from "backend/gymMensajeria.jsw";

import {
  obtenerUsuarioPwa,
  obtenerDocumentosPwa,
  obtenerActividadesPwa,
  obtenerMultimediaPwa,
  obtenerPerfilMensajesPwa,
  buscarContactosMensajesPwa,
  obtenerConversacionesPwa,
  abrirConversacionPwa,
  obtenerMensajesConversacionPwa,
  enviarMensajePwa,
  obtenerPendientesMensajesPwa,
  marcarConversacionLeidaPwa,
  obtenerAvisosSistemaPwa,
  obtenerContactosRegularesPwa,
  agregarContactoRegularPwa,
  eliminarContactoRegularPwa,
  actualizarAliasContactoPwa
} from "backend/morPwaApi";

import {
  mnsInit,
  mnsGetDirectory,
  mnsGetInbox,
  mnsOpenDirect,
  mnsOpenAdmin,
  mnsOpenSystem,
  mnsOpenRole,
  mnsGetMessages,
  mnsSendMessage,
  mnsMarkConversationRead,
  mnsSearchUserExact,
} from "backend/mnsCore.web";

import {
  scadGetPwaContext
} from "backend/sys.web";

import {
  sysBitacoraGetAppState,
  sysBitacoraRegisterEvent,
  sysBitacoraPrepareEvidenceUpload,
  sysBitacoraFinalizeEvidence,
  sysBitacoraAddFollowup,
  sysBitacoraTakeFollowup,
  sysBitacoraReleaseFollowup,
  sysBitacoraMarkFollowupAttended,
  sysBitacoraReassignFollowup,
sysBitacoraUnassignFollowupAdmin,
sysCteGetState,
sysCteRegisterEvent
} from "backend/sysBitacora.web.js";

const elevatedGetMember = elevate(members.getMember);

const HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

const CONTACT_REQUEST_COLLECTIONS = ["MS_ContactRequests", "MS_ContactRequest"];
let CONTACT_REQUEST_COLLECTION_CACHE = "";

async function getContactRequestsCollection() {
  if (CONTACT_REQUEST_COLLECTION_CACHE) return CONTACT_REQUEST_COLLECTION_CACHE;

  let lastError = null;

  for (const collectionName of CONTACT_REQUEST_COLLECTIONS) {
    try {
      await wixData
        .query(collectionName)
        .limit(1)
        .find({ suppressAuth: true });

      CONTACT_REQUEST_COLLECTION_CACHE = collectionName;
      return collectionName;
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(
    "No encuentro la colección de solicitudes MS. Crea MS_ContactRequests o ajusta CONTACT_REQUEST_COLLECTIONS. " +
    (lastError?.message || "")
  );
}

function normalizeScadCodeInput(value) {
  const raw = String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[–—]/g, "-");

  const match = raw.match(/SCAD-[A-Z0-9]{6}/);
  return match ? match[0] : raw;
}

function normalizeSearchText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function buildMemberSearchText(profile) {
  return normalizeSearchText([
    profile?.displayName,
    profile?.email,
    profile?.scadCode
  ].filter(Boolean).join(" "));
}

function generateScadCode() {
  return `SCAD-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
}

function getDisplayName(profile, fallback = "Usuario SCaD") {
  return (
    profile?.displayName ||
    profile?.fullName ||
    profile?.name ||
    profile?.title ||
    profile?.nombre ||
    profile?.scadCode ||
    fallback
  );
}

async function getWixMemberData(memberId) {
  try {
    const member = await elevatedGetMember(memberId);

    const firstName = member?.contact?.firstName || "";
    const lastName = member?.contact?.lastName || "";
    const fullName = `${firstName} ${lastName}`.trim();

    const email = member?.loginEmail || "";

    const displayName =
      fullName ||
      member?.profile?.nickname ||
      email ||
      "Usuario SCaD";

    const photo =
      member?.profile?.photo?.url ||
      "";

    return {
      displayName,
      email,
      photo
    };

  } catch (err) {
    console.warn("No se pudo obtener perfil Wix:", err);

    return {
      displayName: "Usuario SCaD",
      email: "",
      photo: ""
    };
  }
}

async function getMSMemberProfile(memberId) {
  if (!memberId) return null;

  const result = await wixData
    .query("MS_Members")
    .eq("memberId", memberId)
    .limit(1)
    .find({ suppressAuth: true });

  return result.items[0] || null;
}

function publicMember(profile) {
  return {
    memberId: profile.memberId,
    memberId: profile.memberId,
    displayName: getDisplayName(profile),
    scadCode: profile.scadCode || "",
    photo: profile.photo || profile.profilePhoto || profile.image || ""
  };
}

async function hasBlocked(blockedByMemberId, blockedMemberId) {
  if (!blockedByMemberId || !blockedMemberId) return false;

  const result = await wixData
    .query("MS_Contacts")
    .eq("ownerMemberId", blockedByMemberId)
    .eq("contactMemberId", blockedMemberId)
    .eq("blocked", true)
    .limit(1)
    .find({ suppressAuth: true });

  return result.items.length > 0;
}

async function assertCanStartOrSend(sendermemberId, receivermemberId) {
  if (!sendermemberId) throw new Error("Falta memberId");
  if (!receivermemberId) throw new Error("Falta contactmemberId");

  if (sendermemberId === receivermemberId) {
    throw new Error("No puedes iniciar conversación contigo mismo.");
  }

  const sender = await getMSMemberProfile(sendermemberId);

  if (!sender || sender.status !== "active") {
    throw new Error("Tu perfil de Mensajería SCaD no está activo.");
  }

  const receiver = await getMSMemberProfile(receivermemberId);

  if (!receiver || receiver.status !== "active") {
    throw new Error(
      "Contacto no disponible en Mensajería SCaD. El usuario requiere entrar primero a la App SCaD para activar su mensajería."
    );
  }

  const receiverBlockedSender = await hasBlocked(receivermemberId, sendermemberId);

  if (receiverBlockedSender) {
    throw new Error(
      "Por el momento no es posible iniciar conversación con este usuario."
    );
  }

  return {
    sender,
    receiver
  };
}

async function ensureDirectContactIndex(ownerMemberId, contactMemberId, sourceRequestId = "DIRECT") {
  const profile = await getMSMemberProfile(contactMemberId);

  if (!profile) {
    throw new Error("El usuario destino no tiene perfil MS.");
  }

  const existing = await wixData
    .query("MS_Contacts")
    .eq("ownerMemberId", ownerMemberId)
    .eq("contactMemberId", contactMemberId)
    .limit(1)
    .find({ suppressAuth: true });

  const now = new Date();

  const payload = {
    ownerMemberId,
    contactMemberId,
    displayName: getDisplayName(profile),
    scadCode: profile.scadCode || "",
    photo: profile.photo || profile.profilePhoto || profile.image || "",
    status: "accepted",
    blocked: false,
    sourceRequestId,
    acceptedAt: now,
    updatedAt: now
  };

  if (existing.items.length) {
    const item = existing.items[0];

    if (item.blocked === true || item.status === "blocked") {
      return item;
    }

    const aliasActual = item.contactAlias || "";

    Object.assign(item, payload);

    item.contactAlias = aliasActual;

    return await wixData.update("MS_Contacts", item, {
      suppressAuth: true
    });
  }

  return await wixData.insert("MS_Contacts", {
    ...payload,
    createdAt: now
  }, {
    suppressAuth: true
  });
}

async function ensureAcceptedContact(ownerMemberId, contactMemberId, sourceRequestId = "") {
  return await ensureDirectContactIndex(ownerMemberId, contactMemberId, sourceRequestId || "DIRECT");
}

async function getRequestItem(collectionName, requestId, requestItemId) {
  if (requestItemId) {
    return await wixData.get(collectionName, requestItemId, { suppressAuth: true });
  }

  const result = await wixData
    .query(collectionName)
    .eq("requestId", requestId)
    .limit(1)
    .find({ suppressAuth: true });

  return result.items[0] || null;
}

async function getConversationForDelete(conversationId, memberId) {
  const result = await wixData
    .query("MS_Conversations")
    .eq("conversationId", conversationId)
    .limit(1)
    .find({ suppressAuth: true });

  const conversation = result.items[0] || null;

  if (!conversation) throw new Error("Conversación no encontrada");

  const allowed = conversation.participantA === memberId || conversation.participantB === memberId;
  if (!allowed) throw new Error("No tienes acceso a esta conversación");

  return conversation;
}

async function deleteMessagesByConversationId(conversationId) {
  if (!conversationId) return 0;

  let deleted = 0;

  while (true) {
    const res = await wixData
      .query("MS_Messages")
      .eq("conversationId", conversationId)
      .limit(1000)
      .find({ suppressAuth: true });

    if (!res.items.length) break;

    const ids = res.items.map(item => item._id);

    await wixData.bulkRemove("MS_Messages", ids, {
      suppressAuth: true
    });

    deleted += ids.length;

    if (res.items.length < 1000) break;
  }

  return deleted;
}

async function findDirectConversation(memberId, contactmemberId) {
  const resA = await wixData
    .query("MS_Conversations")
    .eq("participantA", memberId)
    .eq("participantB", contactmemberId)
    .eq("type", "direct")
    .limit(1)
    .find({ suppressAuth: true });

  if (resA.items.length) return resA.items[0];

  const resB = await wixData
    .query("MS_Conversations")
    .eq("participantA", contactmemberId)
    .eq("participantB", memberId)
    .eq("type", "direct")
    .limit(1)
    .find({ suppressAuth: true });

  return resB.items[0] || null;
}

async function resetConversationPreview(conversation) {
  if (!conversation || !conversation._id) return;

  conversation.lastMessage = "";
  conversation.lastSendermemberId = "";
  conversation.lastMessageAt = new Date();
  conversation.updatedAt = new Date();

  await wixData.update("MS_Conversations", conversation, {
    suppressAuth: true
  });
}

/* PING */

export function get_ping(request) {
  return ok({
    headers: HEADERS,
    body: {
      ok: true,
      message: "PING OK"
    }
  });
}

/* MS CONTACTOS */

export function options_mscontacts(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_mscontacts(request) {
  try {
    const memberId = request.query.memberId;

    if (!memberId) {
      return ok({
        headers: HEADERS,
        body: {
          ok: false,
          reason: "FALTA_MEMBER_ID",
          contacts: []
        }
      });
    }

    const contactsResult = await wixData
      .query("MS_Contacts")
      .eq("ownerMemberId", memberId)
      .eq("status", "accepted")
      .find({ suppressAuth: true });

    const contacts = (contactsResult.items || []).filter((contact) => {
      return contact.blocked !== true;
    });

    const enrichedContacts = [];

    for (let i = 0; i < contacts.length; i++) {
      const contact = contacts[i];

      const contactMemberId =
        contact.contactMemberId ||
        contact.contactmemberId ||
        "";

      if (!contactMemberId) {
        continue;
      }

      let profile = null;

      const profileResult = await wixData
        .query("MS_Members")
        .eq("memberId", contactMemberId)
        .limit(1)
        .find({ suppressAuth: true });

      profile = profileResult.items[0] || null;

      const firstLastName =
        profile?.firstName && profile?.lastName
          ? `${profile.firstName} ${profile.lastName}`
          : "";

      const displayName =
        contact.displayName ||
        profile?.displayName ||
        profile?.fullName ||
        profile?.name ||
        profile?.title ||
        profile?.nombre ||
        firstLastName ||
        contact.scadCode ||
        profile?.scadCode ||
        `Contacto ${i + 1}`;

      enrichedContacts.push({
        _id: contact._id,
        ownerMemberId: contact.ownerMemberId || contact.ownermemberId || memberId,
        contactMemberId,
        status: contact.status,
        blocked: contact.blocked === true,
        sourceRequestId: contact.sourceRequestId || "",
        acceptedAt: contact.acceptedAt || null,
        createdAt: contact.createdAt || null,
        updatedAt: contact.updatedAt || contact._updatedDate || null,
        contactAlias: contact.contactAlias || "",
        displayName,
        scadCode: contact.scadCode || profile?.scadCode || "",
        photo: contact.photo || profile?.photo || profile?.profilePhoto || profile?.image || ""
      });
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        memberId,
        total: enrichedContacts.length,
        contacts: enrichedContacts
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message
      }
    });
  }
}

/* MS BUSCAR MIEMBRO */

export function options_mssearchmember(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_mssearchmember(request) {
  try {
    const memberId = request.query.memberId;
    const q = String(request.query.q || "").trim();

    if (!memberId) throw new Error("Falta memberId");
    if (!q) throw new Error("Falta búsqueda");

    const normalizedCode = normalizeScadCodeInput(q);
    const normalizedSearch = normalizeSearchText(q);

    const seen = {};
    let found = [];

    async function addResults(queryBuilder) {
      const result = await queryBuilder
        .limit(20)
        .find({ suppressAuth: true });

      for (const item of result.items || []) {
        const itemmemberId = item.memberId;

        if (!itemmemberId) continue;
        if (itemmemberId === memberId) continue;
        if (item.status && item.status !== "active") continue;
        if (item.smsEnabled === false) continue;
        if (seen[itemmemberId]) continue;

        seen[itemmemberId] = true;
        found.push(item);
      }
    }

    await addResults(
      wixData.query("MS_Members").contains("searchText", normalizedSearch)
    );

    await addResults(
      wixData.query("MS_Members").eq("scadCode", normalizedCode)
    );

    await addResults(
      wixData.query("MS_Members").contains("displayName", q)
    );

    await addResults(
      wixData.query("MS_Members").contains("email", q)
    );

    await addResults(
      wixData.query("MS_Members").eq("memberId", q)
    );

    const users = found.map(publicMember);
    const foundAny = users.length > 0;

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        found: foundAny,
        users,
        user: users[0] || null,
        message: foundAny
          ? "Usuario disponible en Mensajería SCaD."
          : "Contacto no disponible en Mensajería SCaD. El usuario requiere entrar primero a la App SCaD para activar su mensajería."
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message
      }
    });
  }
}

/* MS ENVIAR SOLICITUD */

export function options_mssendrequest(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_mssendrequest(request) {
  try {
    const body = await request.body.json();

    const fromMemberId = body.memberId || body.fromMemberId;
    const toMemberId = body.toMemberId || body.contactMemberId;

    if (!fromMemberId) throw new Error("Falta memberId");
    if (!toMemberId) throw new Error("Falta toMemberId");

    const conversation = await getOrCreateConversation(fromMemberId, toMemberId);

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        mode: "direct",
        message: "Conversación iniciada.",
        contactMemberId: toMemberId,
        conversation
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message,
        message: err.message
      }
    });
  }
}

/* MS SOLICITUDES RECIBIDAS */

export function options_msincomingrequests(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_msincomingrequests(request) {
  try {
    const memberId = request.query.memberId;
    if (!memberId) throw new Error("Falta memberId");

    const collectionName = await getContactRequestsCollection();

    const result = await wixData
      .query(collectionName)
      .eq("tomemberId", memberId)
      .eq("status", "pending")
      .descending("createdAt")
      .find({ suppressAuth: true });

    const requests = [];

    for (const item of result.items || []) {
      const profile = await getMSMemberProfile(item.frommemberId);

      requests.push({
        _id: item._id,
        requestId: item.requestId,
        frommemberId: item.frommemberId,
        tomemberId: item.tomemberId,
        displayName: getDisplayName(profile, "Contacto"),
        scadCode: profile?.scadCode || "",
        photo: profile?.photo || profile?.profilePhoto || profile?.image || "",
        message: item.message || "",
        createdAt: item.createdAt
      });
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        memberId,
        total: requests.length,
        requests
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message
      }
    });
  }
}

/* MS ACEPTAR SOLICITUD */

export function options_msacceptrequest(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_msacceptrequest(request) {
  try {
    const body = await request.body.json();
    const memberId = body.memberId;
    const requestId = body.requestId;
    const requestItemId = body.requestItemId || body._id;

    if (!memberId) throw new Error("Falta memberId");
    if (!requestId && !requestItemId) throw new Error("Falta requestId");

    const collectionName = await getContactRequestsCollection();
    const requestItem = await getRequestItem(collectionName, requestId, requestItemId);

    if (!requestItem) throw new Error("Solicitud no encontrada");
    if (requestItem.tomemberId !== memberId) throw new Error("Solicitud no válida para este usuario");
    if (requestItem.status !== "pending") throw new Error("Esta solicitud ya fue procesada");

    const senderProfile = await getMSMemberProfile(requestItem.frommemberId);
    const receiverProfile = await getMSMemberProfile(requestItem.tomemberId);

    if (!senderProfile) {
      throw new Error("No se puede aceptar: el perfil MS del solicitante no existe en MS_Members.");
    }

    if (!receiverProfile) {
      throw new Error("No se puede aceptar: tu perfil MS no existe en MS_Members.");
    }

    const now = new Date();
    requestItem.status = "accepted";
    requestItem.respondedAt = now;
    requestItem.updatedAt = now;

    await wixData.update(collectionName, requestItem, { suppressAuth: true });

    await ensureAcceptedContact(requestItem.tomemberId, requestItem.frommemberId, requestItem.requestId);
    await ensureAcceptedContact(requestItem.frommemberId, requestItem.tomemberId, requestItem.requestId);

    const conversation = await getOrCreateConversation(requestItem.tomemberId, requestItem.frommemberId);

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        message: "Solicitud aceptada.",
        contactmemberId: requestItem.frommemberId,
        conversationId: conversation.conversationId
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message
      }
    });
  }
}

/* MS RECHAZAR SOLICITUD */

export function options_msrejectrequest(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_msrejectrequest(request) {
  try {
    const body = await request.body.json();
    const memberId = body.memberId;
    const requestId = body.requestId;
    const requestItemId = body.requestItemId || body._id;

    if (!memberId) throw new Error("Falta memberId");
    if (!requestId && !requestItemId) throw new Error("Falta requestId");

    const collectionName = await getContactRequestsCollection();
    const requestItem = await getRequestItem(collectionName, requestId, requestItemId);

    if (!requestItem) throw new Error("Solicitud no encontrada");
    if (requestItem.tomemberId !== memberId) throw new Error("Solicitud no válida para este usuario");
    if (requestItem.status !== "pending") throw new Error("Esta solicitud ya fue procesada");

    const now = new Date();
    requestItem.status = "rejected";
    requestItem.respondedAt = now;
    requestItem.updatedAt = now;

    await wixData.update(collectionName, requestItem, { suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        message: "Solicitud rechazada."
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message
      }
    });
  }
}

/* MS ACTUALIZAR ALIAS DE CONTACTO */

export function options_msupdatecontactalias(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_msupdatecontactalias(request) {
  try {
    const body = await request.body.json();

    const memberId = String(body.memberId || "").trim();
    const contactMemberId = String(body.contactMemberId || "").trim();
    const contactAlias = String(body.contactAlias || "").trim();

    if (!memberId) throw new Error("Falta memberId");
    if (!contactMemberId) throw new Error("Falta contactMemberId");

    if (contactAlias.length > 40) {
      throw new Error("El alias no puede exceder 40 caracteres.");
    }

    const result = await wixData
      .query("MS_Contacts")
      .eq("ownerMemberId", memberId)
      .eq("contactMemberId", contactMemberId)
      .limit(1)
      .find({ suppressAuth: true });

    if (!result.items.length) {
      throw new Error("Contacto no encontrado en tu lista.");
    }

    const item = result.items[0];

    if (item.blocked === true || item.status === "blocked") {
      throw new Error("No se puede editar el alias de un contacto bloqueado.");
    }

    item.contactAlias = contactAlias;
    item.updatedAt = new Date();

    const updated = await wixData.update("MS_Contacts", item, {
      suppressAuth: true
    });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        message: contactAlias ? "Alias guardado." : "Alias eliminado.",
        contact: {
          _id: updated._id,
          ownerMemberId: updated.ownerMemberId || "",
          contactMemberId: updated.contactMemberId || "",
          contactAlias: updated.contactAlias || "",
          displayName: updated.displayName || "",
          scadCode: updated.scadCode || ""
        }
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message,
        message: err.message
      }
    });
  }
}

/* MS ELIMINAR CONTACTO */

export function options_msremovecontact(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_msremovecontact(request) {
  try {
    const body = await request.body.json();

    const memberId = body.memberId;
    const contactMemberId = body.contactMemberId;

    if (!memberId) throw new Error("Falta memberId");
    if (!contactMemberId) throw new Error("Falta contactMemberId");

    const conversation = await findDirectConversation(memberId, contactMemberId);

    let deletedMessages = 0;

    if (conversation && conversation.conversationId) {
      deletedMessages = await deleteMessagesByConversationId(conversation.conversationId);
      await resetConversationPreview(conversation);
    }

    const contactResult = await wixData
      .query("MS_Contacts")
      .eq("ownerMemberId", memberId)
      .eq("contactMemberId", contactMemberId)
      .limit(100)
      .find({ suppressAuth: true });

    for (const contact of contactResult.items || []) {
      await wixData.remove("MS_Contacts", contact._id, {
        suppressAuth: true
      });
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        message: "Contacto eliminado de tu lista.",
        deletedMessages,
        removedContacts: contactResult.items.length
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message,
        message: err.message
      }
    });
  }
}

/* MS CONVERSACIÓN */

export function options_msconversation(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_msconversation(request) {
  try {
    const memberId = request.query.memberId;
    const contactMemberId = request.query.contactMemberId;

    const conversation = await getOrCreateConversation(memberId, contactMemberId);

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        conversation
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message
      }
    });
  }
}

export async function post_msconversation(request) {
  try {
    const body = await request.body.json();

    const conversation = await getOrCreateConversation(
      body.memberId,
      body.contactMemberId
    );

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        conversation
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message
      }
    });
  }
}

async function getOrCreateConversation(memberId, contactMemberId) {
  if (!memberId) throw new Error("Falta memberId");
  if (!contactMemberId) throw new Error("Falta contactMemberId");

  await assertCanStartOrSend(memberId, contactMemberId);

  // Siempre asegurar que quien abre/inicia el chat vea al otro en Conversaciones.
  await ensureDirectContactIndex(memberId, contactMemberId, "DIRECT");

  const existingA = await wixData
    .query("MS_Conversations")
    .eq("participantA", memberId)
    .eq("participantB", contactMemberId)
    .eq("type", "direct")
    .limit(1)
    .find({ suppressAuth: true });

  if (existingA.items.length) {
    return existingA.items[0];
  }

  const existingB = await wixData
    .query("MS_Conversations")
    .eq("participantA", contactMemberId)
    .eq("participantB", memberId)
    .eq("type", "direct")
    .limit(1)
    .find({ suppressAuth: true });

  if (existingB.items.length) {
    return existingB.items[0];
  }

  const now = new Date();

  const newConversation = {
    conversationId: `CONV-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    resourceKey: "MS",
    type: "direct",
    status: "active",
    participantA: memberId,
    participantB: contactMemberId,
    participants: `${memberId},${contactMemberId}`,
    lastMessage: "",
    lastMessageAt: now,
    lastSenderMemberId: "",
    createdAt: now,
    updatedAt: now
  };

  return await wixData.insert("MS_Conversations", newConversation, {
    suppressAuth: true
  });
}

/* MS MENSAJES */

export function options_msmessages(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_msmessages(request) {
  try {
    const conversationId = request.query.conversationId;

    if (!conversationId) throw new Error("Falta conversationId");

    const result = await wixData
      .query("MS_Messages")
      .eq("conversationId", conversationId)
      .ne("status", "deleted")
      .ascending("createdAt")
      .limit(100)
      .find({ suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        conversationId,
        total: result.totalCount,
        messages: result.items || []
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message
      }
    });
  }
}

/* MS ENVIAR MENSAJE */

export function options_mssendmessage(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_mssendmessage(request) {
  try {
    const body = await request.body.json();

    const memberId = body.memberId;
    const contactMemberId = body.contactMemberId;
    const conversationId = body.conversationId;
    const text = String(body.text || "").trim();

    if (!memberId) throw new Error("Falta memberId");
    if (!contactMemberId) throw new Error("Falta contactMemberId");
    if (!conversationId) throw new Error("Falta conversationId");
    if (!text) throw new Error("Mensaje vacío");

    try {
      await assertCanStartOrSend(memberId, contactMemberId);
    } catch (err) {
      if (
        String(err.message || "").includes("Por el momento no es posible iniciar conversación")
      ) {
        throw new Error(
          "Por el momento no es posible enviar mensajes a este usuario. El mensaje no fue enviado."
        );
      }

      throw err;
    }

    const convResult = await wixData
      .query("MS_Conversations")
      .eq("conversationId", conversationId)
      .limit(1)
      .find({ suppressAuth: true });

    if (!convResult.items.length) {
      throw new Error("Conversación no encontrada.");
    }

    const conversation = convResult.items[0];

    const isParticipant =
      conversation.participantA === memberId ||
      conversation.participantB === memberId;

    if (!isParticipant) {
      throw new Error("No tienes acceso a esta conversación.");
    }

    const expectedReceiver =
      conversation.participantA === memberId
        ? conversation.participantB
        : conversation.participantA;

    if (expectedReceiver !== contactMemberId) {
      throw new Error("El destinatario no corresponde a la conversación.");
    }

    const now = new Date();

    const message = {
      messageId: `MSG-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      conversationId,
      senderMemberId: memberId,
      receiverMemberId: contactMemberId,
      text,
      messageType: "text",
      status: "sent",
      sourceResource: "MS",
      deletedFor: "",
      metadata: "",
      createdAt: now,
      updatedAt: now
    };

    const inserted = await wixData.insert("MS_Messages", message, {
      suppressAuth: true
    });

    conversation.lastMessage = text.length > 120
      ? `${text.substring(0, 120)}...`
      : text;

    conversation.lastMessageAt = now;
    conversation.lastSenderMemberId = memberId;
    conversation.updatedAt = now;

    await wixData.update("MS_Conversations", conversation, {
      suppressAuth: true
    });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        message: inserted
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message,
        message: err.message
      }
    });
  }
}

/* MS PENDIENTES */

export function options_mspending(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_mspending(request) {
  try {
    const memberId = request.query.memberId;

    if (!memberId) throw new Error("Falta memberId");

    const messagesResult = await wixData
      .query("MS_Messages")
      .eq("receiverMemberId", memberId)
      .ne("status", "read")
      .ne("status", "deleted")
      .descending("createdAt")
      .limit(1000)
      .find({ suppressAuth: true });

    const messages = messagesResult.items || [];
    const grouped = {};

    messages.forEach((message) => {
      const senderId = message.senderMemberId;

      if (!senderId) return;
      if (senderId === memberId) return;

      if (!grouped[senderId]) {
        grouped[senderId] = {
          contactMemberId: senderId,
          count: 0,
          lastMessage: "",
          lastMessageAt: null
        };
      }

      grouped[senderId].count += 1;

      const currentDate = new Date(message.createdAt || message._createdDate || 0);
      const storedDate = new Date(grouped[senderId].lastMessageAt || 0);

      if (!grouped[senderId].lastMessageAt || currentDate > storedDate) {
        grouped[senderId].lastMessage = message.text || message.message || "";
        grouped[senderId].lastMessageAt = message.createdAt || message._createdDate || null;
      }
    });

    const pending = Object.values(grouped);

    for (let i = 0; i < pending.length; i++) {
      const item = pending[i];

      const profileResult = await wixData
        .query("MS_Members")
        .eq("memberId", item.contactMemberId)
        .limit(1)
        .find({ suppressAuth: true });

      const profile = profileResult.items[0] || null;

      item.displayName =
        profile?.displayName ||
        profile?.fullName ||
        profile?.name ||
        profile?.title ||
        profile?.nombre ||
        profile?.scadCode ||
        `Contacto ${i + 1}`;

      item.scadCode = profile?.scadCode || "";
      item.photo = profile?.photo || profile?.profilePhoto || profile?.image || "";
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        memberId,
        total: pending.reduce((sum, item) => sum + item.count, 0),
        contacts: pending
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message
      }
    });
  }
}

/* MS MARCAR LEÍDO */

export function options_msmarkread(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_msmarkread(request) {
  try {
    const body = await request.body.json();

    const memberId = body.memberId;
    const contactMemberId = body.contactMemberId;
    const conversationId = body.conversationId || "";

    if (!memberId) throw new Error("Falta memberId");
    if (!contactMemberId) throw new Error("Falta contactMemberId");

    let query = wixData
      .query("MS_Messages")
      .eq("receiverMemberId", memberId)
      .eq("senderMemberId", contactMemberId)
      .ne("status", "read")
      .ne("status", "deleted")
      .limit(1000);

    if (conversationId) {
      query = query.eq("conversationId", conversationId);
    }

    const result = await query.find({ suppressAuth: true });
    const messages = result.items || [];
    const now = new Date();

    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];

      message.status = "read";
      message.readAt = now;
      message.updatedAt = now;

      await wixData.update("MS_Messages", message, {
        suppressAuth: true
      });
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        memberId,
        contactMemberId,
        conversationId,
        updated: messages.length
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message,
        message: err.message
      }
    });
  }
}

/* MS ELIMINAR CONVERSACIÓN */

export function options_msdeleteconversation(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_msdeleteconversation(request) {
  try {
    const body = await request.body.json();

    const memberId = body.memberId;
    const conversationId = body.conversationId;

    if (!memberId) throw new Error("Falta memberId");
    if (!conversationId) throw new Error("Falta conversationId");

    const conversation = await getConversationForDelete(conversationId, memberId);

    const deletedMessages = await deleteMessagesByConversationId(conversationId);
    await resetConversationPreview(conversation);

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        message: "Chat vaciado.",
        deletedMessages
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message,
        message: err.message
      }
    });
  }
}

/* MS MI PERFIL */

export function options_msmyprofile(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_msmyprofile(request) {
  try {
    const memberId = request.query.memberId;

    if (!memberId) throw new Error("Falta memberId");

    const result = await wixData
      .query("MS_Members")
      .eq("memberId", memberId)
      .limit(1)
      .find({ suppressAuth: true });

    const profile = result.items[0] || null;

    if (!profile || profile.status !== "active") {
      return ok({
        headers: HEADERS,
        body: {
          ok: false,
          reason: "PROFILE_NOT_FOUND",
          message: "Activar mensajería"
        }
      });
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        profile: publicMember(profile)
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message,
        message: err.message
      }
    });
  }
}

/* MS BLOQUEAR USUARIO */

export function options_msblockcontact(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_msblockcontact(request) {
  try {
    const body = await request.body.json();

    const memberId = body.memberId;
    const contactMemberId = body.contactMemberId;

    if (!memberId) throw new Error("Falta memberId");
    if (!contactMemberId) throw new Error("Falta contactMemberId");
    if (memberId === contactMemberId) throw new Error("No puedes bloquearte a ti mismo.");

    const now = new Date();

    const conversation = await findDirectConversation(memberId, contactMemberId);

    let deletedMessages = 0;

    if (conversation && conversation.conversationId) {
      deletedMessages = await deleteMessagesByConversationId(conversation.conversationId);
      await resetConversationPreview(conversation);
    }

    const existing = await wixData
      .query("MS_Contacts")
      .eq("ownerMemberId", memberId)
      .eq("contactMemberId", contactMemberId)
      .limit(1)
      .find({ suppressAuth: true });

    if (existing.items.length) {
      const item = existing.items[0];

      item.blocked = true;
      item.status = "blocked";
      item.blockedAt = now;
      item.updatedAt = now;

      await wixData.update("MS_Contacts", item, {
        suppressAuth: true
      });

    } else {
      const profile = await getMSMemberProfile(contactMemberId);

      await wixData.insert("MS_Contacts", {
        ownerMemberId: memberId,
        contactMemberId,
        displayName: getDisplayName(profile),
        scadCode: profile?.scadCode || "",
        photo: profile?.photo || profile?.profilePhoto || profile?.image || "",
        status: "blocked",
        blocked: true,
        sourceRequestId: "BLOCK",
        createdAt: now,
        acceptedAt: null,
        blockedAt: now,
        updatedAt: now
      }, {
        suppressAuth: true
      });
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        message: "Usuario bloqueado.",
        deletedMessages
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message,
        message: err.message
      }
    });
  }
}

/* MS DESBLOQUEAR USUARIO */

export function options_msunblockcontact(request) {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_msunblockcontact(request) {
  try {
    const body = await request.body.json();

    const memberId = body.memberId;
    const contactmemberId = body.contactmemberId;

    if (!memberId) throw new Error("Falta memberId");
    if (!contactmemberId) throw new Error("Falta contactmemberId");

    const result = await wixData
      .query("MS_Contacts")
      .eq("ownermemberId", memberId)
      .eq("contactmemberId", contactmemberId)
      .limit(1)
      .find({ suppressAuth: true });

    if (result.items.length) {
      const item = result.items[0];

      item.blocked = false;
      item.status = "accepted";
      item.unblockedAt = new Date();
      item.updatedAt = new Date();

      await wixData.update("MS_Contacts", item, { suppressAuth: true });
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        message: "Usuario desbloqueado."
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message,
        message: err.message
      }
    });
  }
}

export function options_msactivateprofile(request) {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function post_msactivateprofile(request) {
  try {
    const body = await request.body.json();
    const memberId = body.memberId;

    if (!memberId) {
      throw new Error("Falta memberId");
    }

    const now = new Date();
    const wixMemberData = await getWixMemberData(memberId);

    const existing = await wixData
      .query("MS_Members")
      .eq("memberId", memberId)
      .limit(1)
      .find({ suppressAuth: true });

    if (existing.items.length) {
      const profile = existing.items[0];

      profile.memberId = profile.memberId || memberId;
      profile.status = "active";
      profile.smsEnabled = true;
      profile.lastSyncAt = now;
      profile.updatedAt = now;

      if (!profile.scadCode) {
        profile.scadCode = generateScadCode();
      }

      if (!profile.displayName || profile.displayName === "Usuario SCaD") {
        profile.displayName = wixMemberData.displayName;
      }

      if (!profile.email) {
        profile.email = wixMemberData.email;
      }

      if (!profile.photo) {
        profile.photo = wixMemberData.photo;
      }

      profile.searchText = buildMemberSearchText(profile);

      const updated = await wixData.update("MS_Members", profile, {
        suppressAuth: true
      });

      return ok({
        headers: HEADERS,
        body: {
          ok: true,
          profile: publicMember(updated),
          message: "Mensajería activada."
        }
      });
    }

    const newProfile = {
      memberId: memberId,
      displayName: wixMemberData.displayName,
      email: wixMemberData.email,
      photo: wixMemberData.photo,
      scadCode: generateScadCode(),
      status: "active",
      smsEnabled: true,
      lastSyncAt: now,
      createdAt: now,
      updatedAt: now
    };

    newProfile.searchText = buildMemberSearchText(newProfile);

    const created = await wixData.insert("MS_Members", newProfile, {
      suppressAuth: true
    });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        profile: publicMember(created),
        message: "Mensajería activada."
      }
    });

  } catch (err) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err.message,
        message: err.message
      }
    });
  }
}

/* ======================================================
   SPRIV / PWA / MIS SERVICIOS GUARDIA
   Endpoints:
   GET  /_functions/sprivMisServicios
   POST /_functions/sprivConfirmarServicio
   POST /_functions/sprivEnRutaServicio
   POST /_functions/sprivPresenteServicio
====================================================== */

const SPRIV_CORS_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function sprivOk(body) {
  return ok({
    headers: SPRIV_CORS_HEADERS,
    body
  });
}

function sprivBadRequest(message) {
  return badRequest({
    headers: SPRIV_CORS_HEADERS,
    body: {
      ok: false,
      error: message
    }
  });
}

function sprivForbidden(message) {
  return forbidden({
    headers: SPRIV_CORS_HEADERS,
    body: {
      ok: false,
      error: message
    }
  });
}

function sprivServerError(err) {
  console.error("SPRIV MIS SERVICIOS API ERROR:", err);

  return serverError({
    headers: SPRIV_CORS_HEADERS,
    body: {
      ok: false,
      error: "Error interno del servidor."
    }
  });
}

/* =========================
   OPTIONS
========================= */

export function options_sprivMisServicios() {
  return sprivOk({ ok: true });
}

export function options_sprivConfirmarServicio() {
  return sprivOk({ ok: true });
}

export function options_sprivEnRutaServicio() {
  return sprivOk({ ok: true });
}

export function options_sprivPresenteServicio() {
  return sprivOk({ ok: true });
}

/* =========================
   CONTEXTO PWA / ROLES FUNCIONALES
   GET /_functions/sprivPwaContext
========================= */

export function options_sprivPwaContext() {
  return sprivOk({ ok: true });
}

export async function get_sprivPwaContext(request) {
  try {
    let personalId = String(request.query.personalId || "").trim();
    const memberId = String(request.query.memberId || "").trim();
    const email = String(request.query.email || "").trim();

    if (!personalId && memberId) {
      personalId = await resolverPersonalIdPorMemberIdSPRIV(memberId, email);
    }

    if (!personalId) {
      return sprivOk({
        ok: true,
        autorizado: false,
        reason: "NO_PERSONAL_ID",
        personalId: "",
        nombre: "",
        rolesFuncionales: [],
        canCoord: false,
        canSup: false
      });
    }

    const personal = await wixData.get("SPRIV_Personal", personalId, {
      suppressAuth: true
    });

    if (!personal || personal.activo === false || personal.accesoActivo === false) {
      return sprivOk({
        ok: true,
        autorizado: false,
        reason: "PERSONAL_INACTIVE_OR_NOT_FOUND",
        personalId,
        nombre: "",
        rolesFuncionales: [],
        canCoord: false,
        canSup: false
      });
    }

let nombreComercialEO = "";
let codigoEO = "";
let scadEoId = "";

if (personal.empresaOperadoraId) {
  try {
    const empresaOperadora = await wixData.get(
      "SCaD_EO",
      personal.empresaOperadoraId,
      { suppressAuth: true }
    );

    if (
      empresaOperadora &&
      empresaOperadora.activo === true &&
      String(empresaOperadora.app || "").trim().toUpperCase() === "OPER"
    ) {
      nombreComercialEO = String(
        empresaOperadora.nombreVisible ||
        empresaOperadora.nombre ||
        ""
      ).trim();
    }

    codigoEO = String(empresaOperadora.codigoEO || "").trim().toUpperCase();
    scadEoId = String(empresaOperadora._id || "").trim();

  } catch (err) {
    console.warn(
      "No se pudo resolver SCaD_EO:",
      personal.empresaOperadoraId,
      err
    );
  }
}

    const rolesRaw = normalizarRolesFuncionalesSPRIV(personal.rolesFuncionales);
    const rolSistemaRaw = normalizarRolesFuncionalesSPRIV(personal.rolDelSistema);

    const rolesMap = {};

    rolesRaw.forEach((rol) => {
      if (["ADM", "PROG", "SUP"].includes(rol)) {
        rolesMap[rol] = true;
      }
    });

    rolSistemaRaw.forEach((rol) => {
      if (["ADM", "PROG", "SUP"].includes(rol)) {
        rolesMap[rol] = true;
      }
    });

    const rolesFuncionales = Object.keys(rolesMap);

return sprivOk({
  ok: true,
  autorizado: true,
  personalId: personal._id,
  memberId: personal.memberId || personal.usuarioPwa || personal.wixMemberId || memberId || "",

  nombre:
    personal.nombreParaMostrar ||
    personal.nombreMostrar ||
    personal.nombreCompleto ||
    personal.title ||
    "Usuario SEGPRIV",

  nombreParaMostrar:
    personal.nombreParaMostrar ||
    personal.nombreMostrar ||
    personal.nombreCompleto ||
    personal.title ||
    "Usuario SEGPRIV",

  nombreCompleto:
    personal.nombreCompleto ||
    personal.title ||
    "",

puesto: personal.puesto || "",
fotoPersonal: personal.fotoPersonal || "",
empresaOperadoraId: personal.empresaOperadoraId || "",
nombreComercialEO,
codigoEO,
scadEoId,

  correo: personal.correo || personal.email || email || "",
  email: personal.correo || personal.email || email || "",
  activo: personal.activo === true,
  accesoActivo: personal.accesoActivo !== false,

  perfilPersonal: {
    _id: personal._id,
    personalId: personal._id,
    memberId: personal.memberId || personal.usuarioPwa || personal.wixMemberId || memberId || "",
    nombreParaMostrar:
      personal.nombreParaMostrar ||
      personal.nombreMostrar ||
      personal.nombreCompleto ||
      personal.title ||
      "Usuario SEGPRIV",
    nombreCompleto:
      personal.nombreCompleto ||
      personal.title ||
      "",
    puesto: personal.puesto || "",
    fotoPersonal: personal.fotoPersonal || "",
    empresaOperadoraId: personal.empresaOperadoraId || "",

    correo: personal.correo || personal.email || email || "",
    email: personal.correo || personal.email || email || "",
    activo: personal.activo === true,
    accesoActivo: personal.accesoActivo !== false,

    rolesFuncionales,
    rolDelSistema: personal.rolDelSistema || ""
  },

  rolesFuncionales,
  canCoord: rolesFuncionales.includes("PROG"),
  canSup: rolesFuncionales.includes("SUP"),

  debugRoles: {
    rolesFuncionalesRaw: personal.rolesFuncionales || null,
    rolDelSistemaRaw: personal.rolDelSistema || null
  }
});

  } catch (err) {
    return sprivServerError(err);
  }
}

/* =========================
   GET MIS SERVICIOS
========================= */

export async function get_sprivMisServicios(request) {
  try {
let personalId = String(request.query.personalId || "").trim();
const memberId = String(request.query.memberId || "").trim();
const email = String(request.query.email || "").trim();
const clavePersonal = String(request.query.clavePersonal || "").trim();

const fechaInicioTxt = request.query.fechaInicio;
const fechaFinTxt = request.query.fechaFin;
const estatus = normalizarEstatusSPRIV(request.query.estatus || "TODOS");

if (!personalId && memberId) {
  personalId = await resolverPersonalIdPorMemberIdSPRIV(memberId, email);
}

if (!personalId && clavePersonal) {
  const resPersonal = await wixData.query("SPRIV_Personal")
    .eq("clavePersonal", clavePersonal)
    .limit(1)
    .find({ suppressAuth: true });

  if (resPersonal.items.length) {
    personalId = resPersonal.items[0]._id;
  }
}

if (!personalId) {
  return sprivBadRequest("Falta personalId, memberId o clavePersonal.");
}

    const guardia = await obtenerGuardiaActivoSPRIV(personalId);

    if (!guardia) {
      return sprivForbidden("Guardia no válido, inactivo o sin acceso.");
    }

    const fechaInicio = fechaInicioTxt
      ? normalizarInicioDiaSPRIV(new Date(fechaInicioTxt))
      : normalizarInicioDiaSPRIV(new Date());

    const fechaFin = fechaFinTxt
      ? normalizarFinDiaSPRIV(new Date(fechaFinTxt))
      : normalizarFinDiaSPRIV(sumarDiasSPRIV(new Date(), 30));

    if (fechaFin < fechaInicio) {
      return sprivBadRequest("La fecha final no puede ser anterior a la fecha inicial.");
    }

    let query = wixData.query("SPRIV_CoberturasServicio")
      .eq("guardiaAsignado", personalId)
      .ge("fechaCobertura", fechaInicio)
      .le("fechaCobertura", fechaFin);

    if (estatus && estatus !== "TODOS") {
      query = query.eq("estadoCobertura", estatus);
    }

const res = await query
  .ascending("fechaCobertura")
  .ascending("horaInicioProgramada")
  .ascending("numeroCobertura")
  .limit(1000)
  .find({ suppressAuth: true });

    const items = await prepararCoberturasGuardiaSPRIV(res.items);

    return sprivOk({
      ok: true,
guardia: {
  id: guardia._id,
  nombre:
    guardia.nombreParaMostrar ||
    guardia.nombreCompleto ||
    guardia.title ||
    "Guardia",
  nombreParaMostrar:
    guardia.nombreParaMostrar ||
    guardia.nombreCompleto ||
    guardia.title ||
    "Guardia",
  nombreCompleto:
    guardia.nombreCompleto ||
    guardia.title ||
    "",
  puesto: guardia.puesto || "",
  fotoPersonal: guardia.fotoPersonal || ""
},
      total: items.length,
      items
    });

  } catch (err) {
    return sprivServerError(err);
  }
}

/* =========================
   POST CONFIRMAR SERVICIO
========================= */

export async function post_sprivConfirmarServicio(request) {
  try {
    const body = await request.body.json();

    const personalId = body.personalId;
    const coberturaId = body.coberturaId;

    if (!personalId || !coberturaId) {
      return sprivBadRequest("Falta personalId o coberturaId.");
    }

    const validacion = await validarCoberturaDeGuardiaSPRIV({
      personalId,
      coberturaId,
      estadoEsperado: "PROG"
    });

    if (!validacion.ok) {
      return sprivForbidden(validacion.error);
    }

    const cobertura = validacion.cobertura;

    const item = {
      ...cobertura,
      estadoCobertura: "CONF",
      confirmoConocimiento: true,
      fechaConfirmacionConocimiento: new Date()
    };

    const saved = await wixData.update("SPRIV_CoberturasServicio", item, {
  suppressAuth: true
});

    return sprivOk({
      ok: true,
      coberturaId: saved._id,
      estadoCobertura: "CONF",
      mensaje: "Conocimiento confirmado correctamente."
    });

  } catch (err) {
    return sprivServerError(err);
  }
}

/* =========================
   POST EN RUTA
========================= */

export async function post_sprivEnRutaServicio(request) {
  try {
    const body = await request.body.json();

    const personalId = body.personalId;
    const coberturaId = body.coberturaId;

    if (!personalId || !coberturaId) {
      return sprivBadRequest("Falta personalId o coberturaId.");
    }

    const validacion = await validarCoberturaDeGuardiaSPRIV({
      personalId,
      coberturaId,
      estadoEsperado: "CONF"
    });

    if (!validacion.ok) {
      return sprivForbidden(validacion.error);
    }

  const cobertura = validacion.cobertura;

const ventanaRuta = validarVentanaMarcajeGuardiaSPRIV(cobertura, "RUTA");

if (!ventanaRuta.ok) {
  return sprivForbidden(ventanaRuta.error);
}

    const item = {
      ...cobertura,
      estadoCobertura: "RUTA",
      enRuta: true,
      fechaEnRuta: new Date()
    };

    const saved = await wixData.update("SPRIV_CoberturasServicio", item, {
  suppressAuth: true
});

    return sprivOk({
      ok: true,
      coberturaId: saved._id,
      estadoCobertura: "RUTA",
      mensaje: "Estado actualizado a EN RUTA."
    });

  } catch (err) {
    return sprivServerError(err);
  }
}

/* =========================
   POST PRESENTE
========================= */

export async function post_sprivPresenteServicio(request) {
  try {
    const body = await request.body.json();

    const personalId = body.personalId;
    const coberturaId = body.coberturaId;

    if (!personalId || !coberturaId) {
      return sprivBadRequest("Falta personalId o coberturaId.");
    }

    const validacion = await validarCoberturaDeGuardiaSPRIV({
      personalId,
      coberturaId,
      estadoEsperado: "RUTA"
    });

    if (!validacion.ok) {
      return sprivForbidden(validacion.error);
    }

const cobertura = validacion.cobertura;

const ventanaPresente = validarVentanaMarcajeGuardiaSPRIV(cobertura, "PRES");

if (!ventanaPresente.ok) {
  return sprivForbidden(ventanaPresente.error);
}

    const item = {
      ...cobertura,
      estadoCobertura: "PRES",
      enServicio: true,
      fechaEnServicio: new Date()
    };

    const saved = await wixData.update("SPRIV_CoberturasServicio", item, {
  suppressAuth: true
});

    return sprivOk({
      ok: true,
      coberturaId: saved._id,
      estadoCobertura: "PRES",
      mensaje: "Presencia notificada correctamente."
    });

  } catch (err) {
    return sprivServerError(err);
  }
}

/* =========================
   VALIDACIONES
========================= */

async function resolverPersonalIdPorMemberIdSPRIV(memberId, email = "") {
  if (!memberId) return "";

  try {
    const perfilResult = await getPerfilPersonalDocumentosSegpriv(memberId, email);

    if (perfilResult?.ok && perfilResult?.perfil) {
      const perfil = perfilResult.perfil;

      return (
        perfil._id ||
        perfil.personalId ||
        perfil.id ||
        ""
      );
    }
  } catch (err) {
    console.warn("No se pudo resolver personal por getPerfilPersonalDocumentosSegpriv:", err);
  }

  const posiblesCampos = [
    "usuarioPwa",
    "memberId",
    "wixMemberId"
  ];

  for (const campo of posiblesCampos) {
    try {
      const res = await wixData
        .query("SPRIV_Personal")
        .eq(campo, memberId)
        .limit(1)
        .find({ suppressAuth: true });

      if (res.items.length) {
        return res.items[0]._id;
      }
    } catch (err) {
      console.warn(`No se pudo buscar SPRIV_Personal por ${campo}:`, err);
    }
  }

  return "";
}

async function obtenerGuardiaActivoSPRIV(personalId) {
  try {
const guardia = await wixData.get("SPRIV_Personal", personalId, {
  suppressAuth: true
});

    if (!guardia) {
      return null;
    }

    if (!guardia.activo) {
      return null;
    }

    if (guardia.accesoActivo === false) {
      return null;
    }

    return guardia;

  } catch (err) {
    console.error("Guardia no encontrado:", err);
    return null;
  }
}

function validarVentanaMarcajeGuardiaSPRIV(cobertura, accion) {
  const inicio = obtenerInicioCoberturaSPRIV(cobertura);
  const fin = obtenerFinCoberturaSPRIV(cobertura);
  const ahora = new Date();

  if (!inicio || !fin) {
    return {
      ok: false,
      error: "Marcaje no disponible: la cobertura no tiene horario operativo completo."
    };
  }

  let apertura = null;
  let etiqueta = "";

  if (accion === "RUTA") {
    apertura = sumarHorasSPRIV(inicio, -5);
    etiqueta = "En ruta";
  }

  if (accion === "PRES") {
    apertura = sumarHorasSPRIV(inicio, -1);
    etiqueta = "Presente";
  }

  if (!apertura) {
    return {
      ok: false,
      error: "Marcaje no disponible: acción no reconocida."
    };
  }

  if (ahora < apertura) {
    return {
      ok: false,
      error: `${etiqueta} disponible desde ${formatearFechaHoraOperativaSPRIV(apertura)}.`
    };
  }

  if (ahora > fin) {
    return {
      ok: false,
      error: `${etiqueta} no disponible: la cobertura ya terminó.`
    };
  }

  return {
    ok: true
  };
}

function obtenerInicioCoberturaSPRIV(cobertura) {
  if (!cobertura || !cobertura.fechaCobertura) return null;

  const fechaKey = formatearFechaISOSPRIV(cobertura.fechaCobertura);
  const horaTexto = String(cobertura.horaInicioProgramada || "").trim();

  return crearFechaHoraOperativaSPRIV(fechaKey, horaTexto);
}

function obtenerFinCoberturaSPRIV(cobertura) {
  if (!cobertura || !cobertura.fechaCobertura) return null;

  const inicio = obtenerInicioCoberturaSPRIV(cobertura);
  const fechaKey = formatearFechaISOSPRIV(cobertura.fechaCobertura);
  let horaTexto = String(cobertura.horaFinProgramada || "").trim();

  if (!horaTexto && cobertura.horario) {
    const horas = String(cobertura.horario).match(/\d{1,2}:\d{2}/g);
    if (horas && horas.length >= 2) {
      horaTexto = horas[1];
    }
  }

  const fin = crearFechaHoraOperativaSPRIV(fechaKey, horaTexto);

  if (!inicio || !fin) return null;

  if (fin <= inicio || cobertura.cruzaDia === true) {
    fin.setDate(fin.getDate() + 1);
  }

  return fin;
}

function crearFechaHoraOperativaSPRIV(fechaKey, horaTexto) {
  const partesFecha = String(fechaKey || "").split("-");
  const partesHora = String(horaTexto || "").split(":");

  if (partesFecha.length !== 3 || partesHora.length < 2) {
    return null;
  }

  const y = Number(partesFecha[0]);
  const m = Number(partesFecha[1]);
  const d = Number(partesFecha[2]);
  const h = Number(partesHora[0]);
  const min = Number(partesHora[1]);

  if ([y, m, d, h, min].some((n) => isNaN(n))) {
    return null;
  }

  // Horario operativo México centro, sin horario de verano.
  return new Date(Date.UTC(y, m - 1, d, h + 6, min, 0, 0));
}

function sumarHorasSPRIV(fecha, horas) {
  const nueva = new Date(fecha);
  nueva.setHours(nueva.getHours() + Number(horas || 0));
  return nueva;
}

function formatearFechaHoraOperativaSPRIV(value) {
  const d = new Date(value);

  if (isNaN(d.getTime())) {
    return "";
  }

  return d.toLocaleString("es-MX", {
    timeZone: "America/Mexico_City",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

async function validarCoberturaDeGuardiaSPRIV({
  personalId,
  coberturaId,
  estadoEsperado
}) {
  const guardia = await obtenerGuardiaActivoSPRIV(personalId);

  if (!guardia) {
    return {
      ok: false,
      error: "Guardia no válido, inactivo o sin acceso."
    };
  }

  let cobertura;

  try {
cobertura = await wixData.get("SPRIV_CoberturasServicio", coberturaId, {
  suppressAuth: true
});
  } catch (err) {
    return {
      ok: false,
      error: "Cobertura no encontrada."
    };
  }

  const guardiaAsignadoId =
    cobertura.guardiaAsignado?._id || cobertura.guardiaAsignado;

  if (guardiaAsignadoId !== personalId) {
    return {
      ok: false,
      error: "La cobertura no corresponde al guardia."
    };
  }

  const estadoActual = normalizarEstatusSPRIV(cobertura.estadoCobertura);

  if (estadoActual !== estadoEsperado) {
    return {
      ok: false,
      error: `Acción no permitida. Estado actual: ${estadoActual}.`
    };
  }

  return {
    ok: true,
    guardia,
    cobertura
  };
}

/* =========================
   DATOS PARA PWA
========================= */

async function prepararCoberturasGuardiaSPRIV(coberturas) {
  const items = [];

  for (const c of coberturas) {
    const servicioInfo = await obtenerInfoServicioSPRIV(c.servicio);
    const posicionInfo = await obtenerInfoPosicionSPRIV(c.posicion);
    const turnoInfo = await obtenerInfoTurnoSPRIV(c.turno);

    const estado = normalizarEstatusSPRIV(c.estadoCobertura);

    items.push({
      coberturaId: c._id,

      fecha: formatearFechaISOSPRIV(c.fechaCobertura),
      fechaKey: formatearFechaISOSPRIV(c.fechaCobertura),

      horario: construirHorarioSPRIV(c),
      horaInicio: c.horaInicioProgramada || "",
      horaFin: c.horaFinProgramada || "",
      cruzaDia: Boolean(c.cruzaDia),
      duracionHoras: Number(c.duracionHoras || 0),

      claveCliente: servicioInfo.claveCliente || "",
      servicio: servicioInfo.nombreServicio || "",
      posicion: posicionInfo.nombrePosicion || "",
      turno: turnoInfo.turnoMostrar || "",

      estado,
      estadoCobertura: estado,

      numeroCobertura: c.numeroCobertura || "",
      coberturaMostrar: c.coberturaMostrar || c.title || "",

      guardiaAsignado: c.guardiaAsignado?._id || c.guardiaAsignado || "",
      nombreGuardia: c.nombreGuardia || "",

      indicaciones:
        c.instruccionesRequerimiento ||
        c.indicaciones ||
        c.anotaciones ||
        "",

      confirmoConocimiento: Boolean(c.confirmoConocimiento),
      fechaConfirmacionConocimiento: c.fechaConfirmacionConocimiento || null,

      enRuta: Boolean(c.enRuta),
      fechaEnRuta: c.fechaEnRuta || null,

      enServicio: Boolean(c.enServicio),
      fechaEnServicio: c.fechaEnServicio || null,

      validacionSupervisor: c.validacionSupervisor || "",
      fechaValidacionSupervisor: c.fechaValidacionSupervisor || null
    });
  }

  return items;
}

async function obtenerInfoServicioSPRIV(servicioRef) {
  const servicioId = servicioRef?._id || servicioRef;

  if (!servicioId) {
    return {
      claveCliente: "",
      nombreServicio: "",
      identificadorServicio: ""
    };
  }

  try {
    const servicio = await wixData.get("SPRIV_Servicios", servicioId, {
      suppressAuth: true
    });

    let claveCliente = "";

    const clienteId = servicio.cliente?._id || servicio.cliente;

    if (clienteId) {
      try {
        const cliente = await wixData.get("SPRIV_Clientes", clienteId, {
          suppressAuth: true
        });

        claveCliente = cliente.claveCliente || "";
      } catch (err) {
        claveCliente = "";
      }
    }

    return {
      claveCliente,
      nombreServicio:
        servicio.nombreServicio ||
        servicio.title ||
        "",
      identificadorServicio:
        servicio.identificadorServicio ||
        ""
    };

  } catch (err) {
    return {
      claveCliente: "",
      nombreServicio: "",
      identificadorServicio: ""
    };
  }
}

async function obtenerInfoRequerimientoSPRIV(requerimientoRef) {
  const requerimientoId = requerimientoRef?._id || requerimientoRef;

  if (!requerimientoId) {
    return {
      requerimientoId: "",
      guardiasRequeridos: 0
    };
  }

  try {
    const requerimiento = await wixData.get(
      "SPRIV_RequerimientosServicio",
      requerimientoId,
      {
        suppressAuth: true
      }
    );

    return {
      requerimientoId,
      guardiasRequeridos: Number(
        requerimiento.guardiasRequeridos || 0
      )
    };

  } catch (err) {
    return {
      requerimientoId,
      guardiasRequeridos: 0
    };
  }
}

async function obtenerInfoPosicionSPRIV(posicionRef) {
  const posicionId = posicionRef?._id || posicionRef;

  if (!posicionId) {
    return {
      nombrePosicion: ""
    };
  }

  try {
const posicion = await wixData.get("SPRIV_Posiciones", posicionId, {
  suppressAuth: true
});

    return {
      nombrePosicion:
        posicion.posicionMostrar ||
        posicion.nombrePosicion ||
        posicion.title ||
        ""
    };

  } catch (err) {
    return {
      nombrePosicion: ""
    };
  }
}

async function obtenerInfoTurnoSPRIV(turnoRef) {
  const turnoId = turnoRef?._id || turnoRef;

  if (!turnoId) {
    return {
      turnoMostrar: ""
    };
  }

  try {
const turno = await wixData.get("SPRIV_Turnos", turnoId, {
  suppressAuth: true
});

    return {
      turnoMostrar:
        turno.turnoMostrar ||
        `${turno.codigoTurno || ""} | ${turno.horaInicio || ""} - ${turno.horaFin || ""}`
    };

  } catch (err) {
    return {
      turnoMostrar: ""
    };
  }
}

/* =========================
   HELPERS
========================= */

function normalizarEstatusSPRIV(valor) {
  const raw = String(valor || "").trim().toUpperCase();

  if (!raw) return "REQ";
  if (raw === "TODOS") return "TODOS";

  if (raw === "REQUERIMIENTO" || raw === "REQ") return "REQ";
  if (raw === "PENDIENTE") return "REQ";

  if (raw === "PROGRAMADO" || raw === "PROGRAMADA" || raw === "PROG") return "PROG";

  if (raw === "CONFIRMADO" || raw === "CONFIRMADA" || raw === "CONF") return "CONF";

  if (raw === "EN RUTA" || raw === "RUTA") return "RUTA";

  if (raw === "PRESENTE" || raw === "PRES") return "PRES";

  if (
    raw === "CUBIERTO" ||
    raw === "CUBIERTA" ||
    raw === "COBERTURA" ||
    raw === "COB" ||
    raw === "CUB"
  ) {
    return "CUB";
  }

  if (raw === "PENDIENTE COBERTURA" || raw === "PEND") return "PEND";

  if (
    raw === "NO CUB" ||
    raw === "NO CUBIERTO" ||
    raw === "NO CUBIERTA" ||
    raw === "SIN COB" ||
    raw === "SIN COBERTURA"
  ) {
    return "NO CUB";
  }

  if (raw === "FALTA") return "FALTA";

  if (
    raw === "CANCELADA" ||
    raw === "CANCELADO" ||
    raw === "CANC"
  ) {
    return "CANC";
  }

  return raw;
}

function construirHorarioSPRIV(cobertura) {
  const inicio = cobertura.horaInicioProgramada || "";
  const fin = cobertura.horaFinProgramada || "";

  if (inicio && fin) {
    return `${inicio}-${fin}`;
  }

  return "";
}

function normalizarInicioDiaSPRIV(valor) {
  const fecha = new Date(valor);
  fecha.setHours(0, 0, 0, 0);
  return fecha;
}

function normalizarFinDiaSPRIV(valor) {
  const fecha = new Date(valor);
  fecha.setHours(23, 59, 59, 999);
  return fecha;
}

function sumarDiasSPRIV(fecha, dias) {
  const nueva = new Date(fecha);
  nueva.setDate(nueva.getDate() + dias);
  return nueva;
}

function formatearFechaISOSPRIV(valor) {
  if (!valor) return "";

  const fecha = new Date(valor);

  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, "0");
  const d = String(fecha.getDate()).padStart(2, "0");

  return `${y}-${m}-${d}`;
}

/* ======================================================
   SEGPRIV / PWA / SUPERVISIÓN
   Endpoints:
   GET  /_functions/sprivSupervisorCoberturas
   POST /_functions/sprivSupervisorValidarAsistencia
   POST /_functions/sprivSupervisorRegistrarFalta
   POST /_functions/sprivSupervisorGuardarObservacion
   POST /_functions/sprivSupervisorRegistrarIncidencia
====================================================== */

export function options_sprivSupervisorCoberturas() {
  return sprivOk({ ok: true });
}

export function options_sprivSupervisorValidarAsistencia() {
  return sprivOk({ ok: true });
}

export function options_sprivSupervisorRegistrarFalta() {
  return sprivOk({ ok: true });
}

export function options_sprivSupervisorGuardarObservacion() {
  return sprivOk({ ok: true });
}

export function options_sprivSupervisorRegistrarIncidencia() {
  return sprivOk({ ok: true });
}

export async function get_sprivSupervisorCoberturas(request) {
  try {
    let personalId = String(request.query.personalId || "").trim();
    const memberId = String(request.query.memberId || "").trim();
    const email = String(request.query.email || "").trim();

    const fechaInicioTxt = request.query.fechaInicio;
    const fechaFinTxt = request.query.fechaFin;
    const estatus = normalizarEstatusSPRIV(request.query.estatus || "TODOS");

    if (!personalId && memberId) {
      personalId = await resolverPersonalIdPorMemberIdSPRIV(memberId, email);
    }

    if (!personalId) {
      return sprivBadRequest("Falta personalId o memberId.");
    }

    const supervisor = await obtenerSupervisorActivoSPRIV(personalId);

    if (!supervisor) {
      return sprivForbidden("Supervisor no válido, inactivo o sin acceso SUP.");
    }

    const fechaInicio = fechaInicioTxt
      ? normalizarInicioDiaSPRIV(new Date(fechaInicioTxt))
      : normalizarInicioDiaSPRIV(new Date());

    const fechaFin = fechaFinTxt
      ? normalizarFinDiaSPRIV(new Date(fechaFinTxt))
      : normalizarFinDiaSPRIV(sumarDiasSPRIV(new Date(), 30));

    if (fechaFin < fechaInicio) {
      return sprivBadRequest("La fecha final no puede ser anterior a la fecha inicial.");
    }

    const requerimientoIds = await obtenerRequerimientosSupervisorSPRIV(supervisor);

    if (!requerimientoIds.length) {
      return sprivOk({
        ok: true,
        supervisor: prepararSupervisorPublicoSPRIV(supervisor),
        total: 0,
        items: []
      });
    }

    let query = wixData.query("SPRIV_CoberturasServicio")
      .ge("fechaCobertura", fechaInicio)
      .le("fechaCobertura", fechaFin);

    if (supervisor.empresaOperadoraId) {
      query = query.eq("empresaOperadoraId", supervisor.empresaOperadoraId);
    }

    if (estatus && estatus !== "TODOS") {
      query = query.eq("estadoCobertura", estatus);
    }

    const res = await query
      .ascending("fechaCobertura")
      .ascending("horaInicioProgramada")
      .ascending("numeroCobertura")
      .limit(1000)
      .find({ suppressAuth: true });

    const filtradas = (res.items || []).filter((c) => {
      const reqId = c.requerimientoOrigen?._id || c.requerimientoOrigen || "";
      return requerimientoIds.includes(reqId);
    });

    const items = await prepararCoberturasSupervisorSPRIV(filtradas);

    return sprivOk({
      ok: true,
      supervisor: prepararSupervisorPublicoSPRIV(supervisor),
      total: items.length,
      items
    });

  } catch (err) {
    return sprivServerError(err);
  }
}

export async function post_sprivSupervisorValidarAsistencia(request) {
  try {
    const body = await request.body.json();

    const datos = await resolverDatosSupervisorPostSPRIV(body);
    const observacion = String(body.observacion || "").trim();

    if (!datos.ok) {
      return sprivForbidden(datos.error);
    }

    const cobertura = datos.cobertura;

    const item = {
      ...cobertura,
      validadoPorSupervisor: true,
      validacionSupervisor: "ASISTENCIA",
      supervisorValidador: datos.supervisor._id,
      fechaValidacionSupervisor: new Date(),
      observacionSupervisor: observacion || cobertura.observacionSupervisor || ""
    };

    const saved = await wixData.update("SPRIV_CoberturasServicio", item, {
      suppressAuth: true
    });

    return sprivOk({
      ok: true,
      coberturaId: saved._id,
      validacionSupervisor: "ASISTENCIA",
      mensaje: "Asistencia validada correctamente."
    });

  } catch (err) {
    return sprivServerError(err);
  }
}

export async function post_sprivSupervisorRegistrarFalta(request) {
  try {
    const body = await request.body.json();

    const datos = await resolverDatosSupervisorPostSPRIV(body);
    const observacion = String(body.observacion || "").trim();

    if (!datos.ok) {
      return sprivForbidden(datos.error);
    }

    const cobertura = datos.cobertura;

    const item = {
      ...cobertura,
      validadoPorSupervisor: true,
      validacionSupervisor: "FALTA",
      supervisorValidador: datos.supervisor._id,
      fechaValidacionSupervisor: new Date(),
      observacionSupervisor: observacion || cobertura.observacionSupervisor || ""
    };

    const saved = await wixData.update("SPRIV_CoberturasServicio", item, {
      suppressAuth: true
    });

    return sprivOk({
      ok: true,
      coberturaId: saved._id,
      validacionSupervisor: "FALTA",
      mensaje: "Falta registrada correctamente."
    });

  } catch (err) {
    return sprivServerError(err);
  }
}

export async function post_sprivSupervisorGuardarObservacion(request) {
  try {
    const body = await request.body.json();

    const datos = await resolverDatosSupervisorPostSPRIV(body);
    const observacion = String(body.observacion || "").trim();

    if (!datos.ok) {
      return sprivForbidden(datos.error);
    }

    if (!observacion) {
      return sprivBadRequest("Captura una observación.");
    }

    const cobertura = datos.cobertura;

    const item = {
      ...cobertura,
      observacionSupervisor: observacion,
      supervisorValidador: datos.supervisor._id,
      fechaValidacionSupervisor: cobertura.fechaValidacionSupervisor || new Date()
    };

    const saved = await wixData.update("SPRIV_CoberturasServicio", item, {
      suppressAuth: true
    });

    return sprivOk({
      ok: true,
      coberturaId: saved._id,
      mensaje: "Observación guardada correctamente."
    });

  } catch (err) {
    return sprivServerError(err);
  }
}

export async function post_sprivSupervisorRegistrarIncidencia(request) {
  try {
    const body = await request.body.json();

    const datos = await resolverDatosSupervisorPostSPRIV(body);
    const tipoIncidencia = String(body.tipoIncidencia || "").trim();
    const descripcion = String(body.descripcion || "").trim();

    if (!datos.ok) {
      return sprivForbidden(datos.error);
    }

    if (!tipoIncidencia) {
      return sprivBadRequest("Selecciona el tipo de incidencia.");
    }

    if (!descripcion) {
      return sprivBadRequest("Describe la incidencia.");
    }

    const cobertura = datos.cobertura;

    const item = {
      ...cobertura,
      validadoPorSupervisor: true,
      validacionSupervisor: "OBSERVADO",
      supervisorValidador: datos.supervisor._id,
      fechaValidacionSupervisor: new Date(),
      tipoIncidenciaSupervisor: tipoIncidencia,
      incidenciaSupervisor: descripcion
    };

    const saved = await wixData.update("SPRIV_CoberturasServicio", item, {
      suppressAuth: true
    });

    await wixData.insert("SPRIV_IncidenciasTurno", {
      title: `${tipoIncidencia} | ${saved.coberturaMostrar || saved.title || "Cobertura"}`,
      empresaOperadoraId: saved.empresaOperadoraId || "",
      cobertura: saved._id,
      servicio: saved.servicio || "",
      guardia: saved.guardiaAsignado || "",
      supervisor: datos.supervisor._id,
      fechaIncidencia: new Date(),
      tipoIncidencia,
      descripcionIncidencia: descripcion,
      estatusIncidencia: "ABIERTA",
      registradoPor: datos.supervisor._id,
      activo: true
    }, {
      suppressAuth: true
    });

    return sprivOk({
      ok: true,
      coberturaId: saved._id,
      validacionSupervisor: "OBSERVADO",
      mensaje: "Incidencia registrada correctamente."
    });

  } catch (err) {
    return sprivServerError(err);
  }
}

/* =========================
   HELPERS SUPERVISIÓN
========================= */

async function resolverDatosSupervisorPostSPRIV(body = {}) {
  let personalId = String(body.personalId || "").trim();
  const memberId = String(body.memberId || "").trim();
  const email = String(body.email || "").trim();
  const coberturaId = String(body.coberturaId || "").trim();

  if (!personalId && memberId) {
    personalId = await resolverPersonalIdPorMemberIdSPRIV(memberId, email);
  }

  if (!personalId || !coberturaId) {
    return {
      ok: false,
      error: "Falta personalId/memberId o coberturaId."
    };
  }

  return await validarCoberturaDeSupervisorSPRIV({
    personalId,
    coberturaId
  });
}

async function obtenerSupervisorActivoSPRIV(personalId) {
  try {
    const supervisor = await wixData.get("SPRIV_Personal", personalId, {
      suppressAuth: true
    });

    if (!supervisor) return null;
    if (!supervisor.activo) return null;
    if (supervisor.accesoActivo === false) return null;

    const roles = normalizarRolesFuncionalesSPRIV(supervisor.rolesFuncionales);

    if (!roles.includes("SUP")) {
      return null;
    }

    return supervisor;

  } catch (err) {
    console.error("Supervisor no encontrado:", err);
    return null;
  }
}

function normalizarRolesFuncionalesSPRIV(valor) {
  if (Array.isArray(valor)) {
    return valor
      .map((r) => String(r || "").trim().toUpperCase())
      .filter(Boolean);
  }

  return String(valor || "")
    .split(/[,\n;|]/)
    .map((r) => r.trim().toUpperCase())
    .filter(Boolean);
}

function prepararSupervisorPublicoSPRIV(supervisor) {
  return {
    id: supervisor._id,
    nombre:
      supervisor.nombreParaMostrar ||
      supervisor.nombreCompleto ||
      supervisor.title ||
      "Supervisor",
    empresaOperadoraId: supervisor.empresaOperadoraId || ""
  };
}

async function obtenerRequerimientosSupervisorSPRIV(supervisor) {
  const empresaOperadoraId = supervisor.empresaOperadoraId || "";
  const supervisorId = supervisor._id;

  let query = wixData.query("SPRIV_RequerimientosServicio");

  if (empresaOperadoraId) {
    query = query.eq("empresaOperadoraId", empresaOperadoraId);
  }

  const res = await query
    .limit(1000)
    .find({ suppressAuth: true });

  const ids = [];

  for (const req of res.items || []) {
    const asignado = await requerimientoIncluyeSupervisorSPRIV(req._id, supervisorId);

    if (asignado) {
      ids.push(req._id);
    }
  }

  return ids;
}

async function requerimientoIncluyeSupervisorSPRIV(requerimientoId, supervisorId) {
  if (!requerimientoId || !supervisorId) return false;

  try {
    const refs = await wixData.queryReferenced(
      "SPRIV_RequerimientosServicio",
      requerimientoId,
      "supervisoresResponsables",
      { suppressAuth: true }
    );

    return (refs.items || []).some((p) => p._id === supervisorId);

  } catch (err) {
    console.warn("No se pudo consultar supervisoresResponsables del REQ:", err);
    return false;
  }
}

async function validarCoberturaDeSupervisorSPRIV({
  personalId,
  coberturaId
}) {
  const supervisor = await obtenerSupervisorActivoSPRIV(personalId);

  if (!supervisor) {
    return {
      ok: false,
      error: "Supervisor no válido, inactivo o sin acceso SUP."
    };
  }

  let cobertura;

  try {
    cobertura = await wixData.get("SPRIV_CoberturasServicio", coberturaId, {
      suppressAuth: true
    });
  } catch (err) {
    return {
      ok: false,
      error: "Cobertura no encontrada."
    };
  }

  if (supervisor.empresaOperadoraId && cobertura.empresaOperadoraId !== supervisor.empresaOperadoraId) {
    return {
      ok: false,
      error: "La cobertura no corresponde a la empresa operadora del supervisor."
    };
  }

  const reqId = cobertura.requerimientoOrigen?._id || cobertura.requerimientoOrigen || "";

  if (!reqId) {
    return {
      ok: false,
      error: "La cobertura no tiene requerimiento origen."
    };
  }

  const asignado = await requerimientoIncluyeSupervisorSPRIV(reqId, personalId);

  if (!asignado) {
    return {
      ok: false,
      error: "La cobertura no está asignada a este supervisor."
    };
  }

  return {
    ok: true,
    supervisor,
    cobertura
  };
}

async function prepararCoberturasSupervisorSPRIV(coberturas) {
  const items = [];

  for (const c of coberturas) {
  const servicioInfo = await obtenerInfoServicioSPRIV(c.servicio);
  const posicionInfo = await obtenerInfoPosicionSPRIV(c.posicion);
  const turnoInfo = await obtenerInfoTurnoSPRIV(c.turno);
  const guardiaInfo = await obtenerInfoPersonalSPRIV(c.guardiaAsignado);
  const requerimientoInfo = await obtenerInfoRequerimientoSPRIV(
  c.requerimientoOrigen
);

    const estado = normalizarEstatusSPRIV(c.estadoCobertura);
    const validacionSupervisor = String(c.validacionSupervisor || "").trim().toUpperCase();

    items.push({
      coberturaId: c._id,

      fecha: formatearFechaISOSPRIV(c.fechaCobertura),
      fechaKey: formatearFechaISOSPRIV(c.fechaCobertura),

      horario: construirHorarioSPRIV(c),
      horaInicio: c.horaInicioProgramada || "",
      horaFin: c.horaFinProgramada || "",
      cruzaDia: Boolean(c.cruzaDia),
      duracionHoras: Number(c.duracionHoras || 0),

      claveCliente: servicioInfo.claveCliente || "",
      servicio: servicioInfo.nombreServicio || "",
      codigoServicio: servicioInfo.identificadorServicio || "",
      identificadorServicio: servicioInfo.identificadorServicio || "",

      requerimientoId: requerimientoInfo.requerimientoId || "",
      cantidadGuardias: Number(
      requerimientoInfo.guardiasRequeridos || 0
      ),

      posicion: posicionInfo.nombrePosicion || "",
      turno: turnoInfo.turnoMostrar || "",

      estado,
      estadoCobertura: estado,

      validacionSupervisor: validacionSupervisor || "NO_REGISTRADO",
      estadoSupervisor: validacionSupervisor || estado,

      numeroCobertura: c.numeroCobertura || "",
      coberturaMostrar: c.coberturaMostrar || c.title || "",
      tipoCobertura: c.tipoCobertura || "",

guardiaAsignado: c.guardiaAsignado?._id || c.guardiaAsignado || "",
nombreGuardia:
  c.nombreGuardia ||
  guardiaInfo.nombre ||
  "No asignado",

fotoPersonal: guardiaInfo.fotoPersonal || "",
fotoUrl: guardiaInfo.fotoUrl || "",
codigoPersonal: guardiaInfo.codigoPersonal || "",
clavePersonal: guardiaInfo.clavePersonal || "",
puestoGuardia: guardiaInfo.puestoGuardia || "Guardia",

      indicaciones:
        c.instruccionesRequerimiento ||
        c.indicaciones ||
        c.anotaciones ||
        "",

      confirmoConocimiento: Boolean(c.confirmoConocimiento),
      fechaConfirmacionConocimiento: c.fechaConfirmacionConocimiento || null,

      enRuta: Boolean(c.enRuta),
      fechaEnRuta: c.fechaEnRuta || null,

      enServicio: Boolean(c.enServicio),
      fechaEnServicio: c.fechaEnServicio || null,

      observacionSupervisor: c.observacionSupervisor || "",
      tipoIncidenciaSupervisor: c.tipoIncidenciaSupervisor || "",
      incidenciaSupervisor: c.incidenciaSupervisor || "",
      fechaValidacionSupervisor: c.fechaValidacionSupervisor || null
    });
  }

  return items;
}

async function obtenerInfoPersonalSPRIV(personalRef) {
  const personalId = personalRef?._id || personalRef;

  if (!personalId) {
    return {
      nombre: "",
      fotoPersonal: "",
      fotoUrl: "",
      codigoPersonal: "",
      clavePersonal: "",
      puestoGuardia: ""
    };
  }

  try {
    const personal = await wixData.get("SPRIV_Personal", personalId, {
      suppressAuth: true
    });

    return {
      nombre:
        personal.nombreParaMostrar ||
        personal.nombreCompleto ||
        personal.title ||
        "",

      fotoPersonal: personal.fotoPersonal || "",
      fotoUrl: personal.fotoPersonal || "",

      codigoPersonal: personal.clavePersonal || personal.codigoPersonal || "",
      clavePersonal: personal.clavePersonal || "",

      puestoGuardia:
        personal.puesto ||
        personal.rolDelSistema ||
        "Guardia"
    };

  } catch (err) {
    return {
      nombre: "",
      fotoPersonal: "",
      fotoUrl: "",
      codigoPersonal: "",
      clavePersonal: "",
      puestoGuardia: ""
    };
  }
}

async function getPerfilPersonalDocumentosSegpriv(memberId, email = "") {
  const mid = String(memberId || "").trim();
  const mail = String(email || "").trim().toLowerCase();

  if (!mid) {
    return {
      ok: false,
      perfil: null,
      message: "Falta memberId."
    };
  }

  try {
    let res = await wixData
      .query("SPRIV_Personal")
      .eq("memberId", mid)
      .limit(2)
      .find({ suppressAuth: true });

    if ((!res.items || res.items.length === 0) && mail) {
      res = await wixData
        .query("SPRIV_Personal")
        .eq("email", mail)
        .limit(2)
        .find({ suppressAuth: true });
    }

    const perfil = res.items?.[0] || null;

    if (!perfil) {
      return {
        ok: false,
        perfil: null,
        message: "No existe perfil operativo para el usuario."
      };
    }

    return {
      ok: true,
      perfil
    };

  } catch (err) {
    return {
      ok: false,
      perfil: null,
      message: err?.message || "No fue posible resolver el perfil operativo."
    };
  }
}

/* ======================================================
   SEGPRIV / PWA / DOCUMENTOS
   Endpoint:
   GET /_functions/sprivDocumentos?memberId=
   Colección CMS:
   SP_Documentos / ID interno Wix: Import6
====================================================== */

const SPRIV_DOCUMENTOS_COLLECTION = "Import6";

export function options_sprivDocumentos() {
  return sprivOk({ ok: true });
}

export async function get_sprivDocumentos(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();
    const email = String(request.query.email || "").trim();
    const categoria = String(request.query.categoria || "").trim();
    const q = String(request.query.q || "").trim();

    if (!memberId) {
      return sprivBadRequest("Falta memberId.");
    }

    const perfilResult = await getPerfilPersonalDocumentosSegpriv(memberId, email);

    if (!perfilResult.ok || !perfilResult.perfil) {
      return sprivForbidden(
        perfilResult.message || "Usuario no autorizado para consultar documentos SEGPRIV."
      );
    }

    const perfil = perfilResult.perfil;
    const rolUsuario = normalizarTextoDocumento(
      perfil.rolSegpriv ||
      perfil.rol ||
      perfil.rolDelSistema ||
      perfil.tipoUsuario ||
      "STAFF"
    );

    let query = wixData
      .query(SPRIV_DOCUMENTOS_COLLECTION)
      .ascending("orden")
      .ascending("titulo")
      .limit(1000);

    const res = await query.find({ suppressAuth: true });
    let documentos = res.items || [];

    documentos = documentos.filter((doc) => {
      if (!documentoEstaActivo(doc)) return false;
      if (!documentoEstaVigente(doc)) return false;
      if (!documentoCoincideRol(doc, rolUsuario)) return false;
      if (!documentoCoincideUsuario(doc, memberId, perfil)) return false;
      if (!documentoCoincideServicio(doc, perfil)) return false;
      if (!documentoCoincideCliente(doc, perfil)) return false;
      if (!documentoCoincideCategoria(doc, categoria)) return false;
      if (!documentoCoincideBusqueda(doc, q)) return false;

      return true;
    });

    const categorias = construirCategoriasDocumentos(documentos);

    const items = documentos.map(prepararDocumentoPwa);

    return sprivOk({
      ok: true,
      memberId,
      rol: rolUsuario,
      total: items.length,
      categorias,
      items
    });

  } catch (err) {
    return sprivServerError(err);
  }
}

/* =========================
   HELPERS DOCUMENTOS
========================= */

function documentoEstaActivo(doc) {
  const value = doc.activo;

  if (value === true) return true;
  if (value === false) return false;

  const raw = String(value || "").trim().toLowerCase();

  if (!raw) return false;

  return ["true", "sí", "si", "activo", "1", "yes"].includes(raw);
}

function documentoEstaVigente(doc) {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);

  const inicio = convertirFechaDocumento(doc.vigenciaInicio);
  const fin = convertirFechaDocumento(doc.vigenciaFin);

  if (inicio && hoy < inicio) return false;
  if (fin && hoy > fin) return false;

  return true;
}

function convertirFechaDocumento(value) {
  if (!value) return null;

  const fecha = new Date(value);

  if (isNaN(fecha.getTime())) {
    return null;
  }

  fecha.setHours(0, 0, 0, 0);
  return fecha;
}

function documentoCoincideRol(doc, rolUsuario) {
  const permitido = String(doc.rolPermitido || "").trim();

  if (!permitido) return true;

  const roles = splitListaDocumento(permitido).map(normalizarTextoDocumento);

  if (!roles.length) return true;

  return (
    roles.includes("TODOS") ||
    roles.includes("ALL") ||
    roles.includes("GENERAL") ||
    roles.includes(rolUsuario)
  );
}

function documentoCoincideUsuario(doc, memberId, perfil) {
  const permitido = String(doc.usuarioPermitido || "").trim();

  if (!permitido) return true;

  const usuarios = splitListaDocumento(permitido).map(normalizarTextoDocumento);

  if (!usuarios.length) return true;

  const posibles = [
    memberId,
    perfil.memberId,
    perfil._id,
    perfil.personalId,
    perfil.clavePersonal,
    perfil.email,
    perfil.correo
  ]
    .filter(Boolean)
    .map(normalizarTextoDocumento);

  return usuarios.some((usuario) => posibles.includes(usuario));
}

function documentoCoincideServicio(doc, perfil) {
  const permitido = String(doc.servicioRelacionado || "").trim();

  if (!permitido) return true;

  const serviciosDoc = splitListaDocumento(permitido).map(normalizarTextoDocumento);

  if (!serviciosDoc.length) return true;

  const serviciosUsuario = [
    perfil.servicioId,
    perfil.servicio,
    perfil.servicioRelacionado,
    perfil.servicioActual,
    perfil.servicioIds
  ]
    .filter(Boolean)
    .flatMap(splitListaDocumento)
    .map(normalizarTextoDocumento);

  if (!serviciosUsuario.length) return false;

  return serviciosDoc.some((servicio) => serviciosUsuario.includes(servicio));
}

function documentoCoincideCliente(doc, perfil) {
  const permitido = String(doc.clienteRelacionado || "").trim();

  if (!permitido) return true;

  const clientesDoc = splitListaDocumento(permitido).map(normalizarTextoDocumento);

  if (!clientesDoc.length) return true;

  const clientesUsuario = [
    perfil.clienteId,
    perfil.cliente,
    perfil.clienteRelacionado,
    perfil.clienteActual,
    perfil.empresaId
  ]
    .filter(Boolean)
    .flatMap(splitListaDocumento)
    .map(normalizarTextoDocumento);

  if (!clientesUsuario.length) return false;

  return clientesDoc.some((cliente) => clientesUsuario.includes(cliente));
}

function documentoCoincideCategoria(doc, categoria) {
  if (!categoria) return true;

  return normalizarTextoDocumento(doc.categoria) === normalizarTextoDocumento(categoria);
}

function documentoCoincideBusqueda(doc, q) {
  if (!q) return true;

  const needle = normalizarTextoDocumento(q);

  const haystack = normalizarTextoDocumento([
    doc.titulo,
    doc.descripcion,
    doc.categoria,
    doc.tipoDocumento,
    doc.etiquetas,
    doc.versionDocumento
  ].filter(Boolean).join(" "));

  return haystack.includes(needle);
}

function prepararDocumentoPwa(doc) {
  return {
    id: doc._id,
    titulo: doc.titulo || doc.title || "Documento",
    descripcion: doc.descripcion || "",
    categoria: doc.categoria || "General",
    tipoDocumento: doc.tipoDocumento || "",
    urlDocumento: doc.urlDocumento || "",
    urlVistaPrevia: doc.urlVistaPrevia || doc.urlDocumento || "",
    descargable: valorBooleanoDocumento(doc.descargable),
    versionDocumento: doc.versionDocumento || "",
    fechaActualizacion: doc.fechaActualizacion || doc._updatedDate || null,
    etiquetas: doc.etiquetas || "",
    orden: Number(doc.orden || 0)
  };
}

function construirCategoriasDocumentos(documentos) {
  const map = {};

  documentos.forEach((doc) => {
    const categoria = String(doc.categoria || "General").trim() || "General";
    map[categoria] = true;
  });

  return Object.keys(map).sort((a, b) => a.localeCompare(b, "es"));
}

function valorBooleanoDocumento(value) {
  if (value === true) return true;
  if (value === false) return false;

  const raw = String(value || "").trim().toLowerCase();

  return ["true", "sí", "si", "1", "yes"].includes(raw);
}

function splitListaDocumento(value) {
  if (Array.isArray(value)) {
    return value
      .map((v) => String(v || "").trim())
      .filter(Boolean);
  }

  return String(value || "")
    .split(/[,\n;|]/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function normalizarTextoDocumento(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/* ======================================================
   MORENA QRO / PWA / API
   Versión de control: v1
   Endpoints:
   GET /_functions/morUsuario?memberId=
   No modificar bloques MS / SPRIV / SEGPRIV.
====================================================== */

export function options_morUsuario() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function get_morUsuario(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();

    const resultado = await obtenerUsuarioPwa(memberId);

    return ok({
      headers: HEADERS,
      body: resultado
    });

  } catch (err) {
    console.error("MORENA QRO / morUsuario error:", err);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor."
      }
    });
  }
}

export function options_morDocumentos() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function get_morDocumentos(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();

    const resultado = await obtenerDocumentosPwa(memberId);

    return ok({
      headers: HEADERS,
      body: resultado
    });

  } catch (err) {
    console.error("MORENA QRO / morDocumentos error:", err);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        documentos: []
      }
    });
  }
}

export function options_morActividades() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function get_morActividades(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();

    const resultado = await obtenerActividadesPwa(memberId);

    return ok({
      headers: HEADERS,
      body: resultado
    });

  } catch (err) {
    console.error("MORENA QRO / morActividades error:", err);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        actividades: []
      }
    });
  }
}

export function options_morMultimedia() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function get_morMultimedia(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();

    const resultado = await obtenerMultimediaPwa(memberId);

    return ok({
      headers: HEADERS,
      body: resultado
    });

  } catch (err) {
    console.error("MORENA QRO / morMultimedia error:", err);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        multimedia: []
      }
    });
  }
}

/* ======================================================
   MORENA QRO / PWA / MENSAJES
   Versión de control: v1.4
====================================================== */

export function options_morMensajesPerfil() {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_morMensajesPerfil(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();
    const resultado = await obtenerPerfilMensajesPwa(memberId);
    return ok({ headers: HEADERS, body: resultado });
  } catch (err) {
    console.error("MORENA QRO / morMensajesPerfil error:", err);
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        perfil: null
      }
    });
  }
}

export function options_morContactosBuscar() {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_morContactosBuscar(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();
    const q = String(request.query.q || "").trim();
    const limit = Number(request.query.limit || 20);

    const resultado = await buscarContactosMensajesPwa(memberId, q, limit);
    return ok({ headers: HEADERS, body: resultado });
  } catch (err) {
    console.error("MORENA QRO / morContactosBuscar error:", err);
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        contactos: []
      }
    });
  }
}

/* ======================================================
   MORENA QRO / PWA / CONTACTOS REGULARES
====================================================== */

export function options_morContactosRegulares() {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_morContactosRegulares(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();
    const limit = Number(request.query.limit || 50);

    const resultado = await obtenerContactosRegularesPwa(memberId, limit);
    return ok({ headers: HEADERS, body: resultado });

  } catch (err) {
    console.error("MORENA QRO / morContactosRegulares error:", err);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        contactos: []
      }
    });
  }
}

export function options_morContactoAgregar() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_morContactoAgregar(request) {
  try {
    const body = await request.body.json();

    const memberId = String(body.memberId || body.ownerMemberId || "").trim();
    const contactMemberId = String(body.contactMemberId || body.contactoMemberId || "").trim();
    const contactAlias = String(body.contactAlias || "").trim();

    const resultado = await agregarContactoRegularPwa(memberId, contactMemberId, contactAlias);
    return ok({ headers: HEADERS, body: resultado });

  } catch (err) {
    console.error("MORENA QRO / morContactoAgregar error:", err);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        contacto: null
      }
    });
  }
}

export function options_morContactoEliminarRegular() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_morContactoEliminarRegular(request) {
  try {
    const body = await request.body.json();

    const memberId = String(body.memberId || body.ownerMemberId || "").trim();
    const contactMemberId = String(body.contactMemberId || body.contactoMemberId || "").trim();

    const resultado = await eliminarContactoRegularPwa(memberId, contactMemberId);
    return ok({ headers: HEADERS, body: resultado });

  } catch (err) {
    console.error("MORENA QRO / morContactoEliminarRegular error:", err);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        contacto: null
      }
    });
  }
}

export function options_morContactoAlias() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_morContactoAlias(request) {
  try {
    const body = await request.body.json();

    const memberId = String(body.memberId || body.ownerMemberId || "").trim();
    const contactMemberId = String(body.contactMemberId || body.contactoMemberId || "").trim();
    const contactAlias = String(body.contactAlias || "").trim();

    const resultado = await actualizarAliasContactoPwa(memberId, contactMemberId, contactAlias);
    return ok({ headers: HEADERS, body: resultado });

  } catch (err) {
    console.error("MORENA QRO / morContactoAlias error:", err);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        contacto: null
      }
    });
  }
}

export function options_morConversaciones() {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_morConversaciones(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();
    const limit = Number(request.query.limit || 30);

    const resultado = await obtenerConversacionesPwa(memberId, limit);
    return ok({ headers: HEADERS, body: resultado });
  } catch (err) {
    console.error("MORENA QRO / morConversaciones error:", err);
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        conversaciones: []
      }
    });
  }
}

export function options_morConversacionAbrir() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_morConversacionAbrir(request) {
  try {
    const body = await request.body.json();

    const memberId = String(body.memberId || "").trim();
    const contactoMemberId = String(body.contactoMemberId || body.contactMemberId || "").trim();

    const resultado = await abrirConversacionPwa(memberId, contactoMemberId);
    return ok({ headers: HEADERS, body: resultado });
  } catch (err) {
    console.error("MORENA QRO / morConversacionAbrir error:", err);
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        conversacion: null
      }
    });
  }
}

export function options_morConversacionMensajes() {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_morConversacionMensajes(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();
    const conversacionId = String(request.query.conversacionId || "").trim();
    const limit = Number(request.query.limit || 80);

    const resultado = await obtenerMensajesConversacionPwa(memberId, conversacionId, limit);
    return ok({ headers: HEADERS, body: resultado });
  } catch (err) {
    console.error("MORENA QRO / morConversacionMensajes error:", err);
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        mensajes: []
      }
    });
  }
}

export function options_morMensajeEnviar() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_morMensajeEnviar(request) {
  try {
    const body = await request.body.json();

    const memberId = String(body.memberId || "").trim();
    const contactoMemberId = String(body.contactoMemberId || body.contactMemberId || "").trim();
    const conversacionId = String(body.conversacionId || "").trim();
    const mensaje = String(body.mensaje || body.message || "").trim();

    const resultado = await enviarMensajePwa(memberId, contactoMemberId, conversacionId, mensaje);
    return ok({ headers: HEADERS, body: resultado });
  } catch (err) {
    console.error("MORENA QRO / morMensajeEnviar error:", err);
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor."
      }
    });
  }
}

export function options_morMensajesPendientes() {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_morMensajesPendientes(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();

    const resultado = await obtenerPendientesMensajesPwa(memberId);
    return ok({ headers: HEADERS, body: resultado });
  } catch (err) {
    console.error("MORENA QRO / morMensajesPendientes error:", err);
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        total: 0,
        pendientes: []
      }
    });
  }
}

export function options_morMensajesMarcarLeido() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_morMensajesMarcarLeido(request) {
  try {
    const body = await request.body.json();

    const memberId = String(body.memberId || "").trim();
    const conversacionId = String(body.conversacionId || "").trim();

    const resultado = await marcarConversacionLeidaPwa(memberId, conversacionId);
    return ok({ headers: HEADERS, body: resultado });
  } catch (err) {
    console.error("MORENA QRO / morMensajesMarcarLeido error:", err);
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        updated: 0
      }
    });
  }
}

export function options_morAvisosSistema() {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_morAvisosSistema(request) {
  try {
    const memberId = String(request.query.memberId || "").trim();

    const resultado = await obtenerAvisosSistemaPwa(memberId);
    return ok({ headers: HEADERS, body: resultado });
  } catch (err) {
    console.error("MORENA QRO / morAvisosSistema error:", err);
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_SERVIDOR",
        mensaje: err.message || "Error interno del servidor.",
        avisos: []
      }
    });
  }
}

/* =========================================================
   GYM · ENTRENADORES PÚBLICOS
   GET /_functions/gymEntrenadoresPublicos
   ========================================================= */

export function options_gymEntrenadoresPublicos() {
  return ok({
    headers: HEADERS,
    body: { ok: true }
  });
}

export async function get_gymEntrenadoresPublicos(request) {
  try {
    const result = await wixData
      .query("GYM_Entrenadores")
      .eq("publico", true)
      .limit(100)
      .find({ suppressAuth: true });

const entrenadores = (result.items || []).map((item) => ({
  nombreMostrar: item.nombreMostrar || "",
  avatarEntrenador: item.avatarEntrenador || "",
  refEntrenador: item.refEntrenador || "",
  referenciaUrl: item.referenciaUrl || ""
}));

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        total: entrenadores.length,
        entrenadores
      }
    });

  } catch (err) {
    console.error("GYM / gymEntrenadoresPublicos error:", err);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: err?.message || String(err),
        entrenadores: []
      }
    });
  }
}

/* =========================================================
   CONTEXTO PWA GYM / CVC v0.1.4
   GET /_functions/gymPwaContext
   Se: miembro Wix válido
   Em: correo recibido coincide con el miembro Wix
   Us: suscripción GYM activa sincronizada en UsuariosPrograma
   En: entrenador activo en GYM_Entrenadores
   ========================================================= */

export function options_gymPwaContext() {
  return ok({ headers: HEADERS, body: { ok: true } });
}

export async function get_gymPwaContext(request) {
  const memberId = String(request.query.memberId || "").trim();
  const emailRecibido = String(request.query.email || "")
    .trim()
    .toLowerCase();

  const contexto = {
    ok: true,
    se: false,
    em: false,
    us: false,
    en: false,
    nombre: "",
    nombreApp: "",
    foto: "",
    programa: "",
    slug: "",
    cvc: "Se0Em0Us0En0"
  };

  if (!memberId) {
    return ok({ headers: HEADERS, body: contexto });
  }

  try {
    const member = await elevatedGetMember(memberId);
    const emailWix = String(member?.loginEmail || "")
      .trim()
      .toLowerCase();

    contexto.se = Boolean(member?._id);
    contexto.slug = String(member?.profile?.slug || "").trim();
    contexto.em = Boolean(
      contexto.se &&
      emailRecibido &&
      emailWix &&
      emailRecibido === emailWix
    );

    const [usuarioResult, entrenadorResult] = await Promise.all([
      wixData
        .query("UsuariosPrograma")
        .eq("memberid", memberId)
        .eq("programa", "ENTRENAMIENTO EN GIMNASIO")
        .limit(1)
        .find({ suppressAuth: true }),

      wixData
        .query("GYM_Entrenadores")
        .eq("memberId", memberId)
        .eq("activo", true)
        .eq("estatus", "ACTIVO")
        .limit(1)
        .find({ suppressAuth: true })
    ]);

    const usuario = usuarioResult.items[0] || null;

    contexto.us = Boolean(
      usuario &&
      (
        usuario.activo === true ||
        usuario.activacionmanual === true
      )
    );

    if (usuario) {
      contexto.nombre = String(usuario.nombre || "").trim();
      contexto.nombreApp = String(usuario.nombreApp || "").trim();
      contexto.foto = usuario.foto || "";
      contexto.programa = String(usuario.programa || "").trim();
    }

    if (usuario) {
      const estatusEsperado = contexto.us
        ? "Activo"
        : "Inactivo";

      await wixData.update(
        "UsuariosPrograma",
        {
          ...usuario,
          estatususuario: estatusEsperado,
          ultimaVerificacionSuscripcion: new Date()
        },
        { suppressAuth: true }
      );
    }

    contexto.en = entrenadorResult.items.length > 0;
        try {
      const tvResult = await scadGetPwaContext({ app: "GYM", memberId });
      contexto.tv = tvResult?.ok ? tvResult.tv : null;
    } catch (errorTv) {
      console.error("GYM / gymPwaContext tv", errorTv);
      contexto.tv = null;
    }
    contexto.cvc =
      `Se${contexto.se ? 1 : 0}` +
      `Em${contexto.em ? 1 : 0}` +
      `Us${contexto.us ? 1 : 0}` +
      `En${contexto.en ? 1 : 0}`;

    return ok({ headers: HEADERS, body: contexto });
  } catch (err) {
    console.error("GYM / gymPwaContext error:", err);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        se: false,
        em: false,
        us: false,
        en: false,
        nombre: "",
        nombreApp: "",
        foto: "",
        programa: "",
        cvc: "Se0Em0Us0En0",
        error: "No fue posible validar el contexto GYM."
      }
    });
  }
}

/* =========================================================
   PERFIL PWA GYM v0.1.4
   POST /_functions/gymPwaProfile
   Actualiza exclusivamente nombreApp y/o foto del registro
   GYM vigente en UsuariosPrograma.
   ========================================================= */

export function options_gymPwaProfile() {
  return ok({ headers: HEADERS, body: { ok: true } });
}

export async function post_gymPwaProfile(request) {
  try {
    const body = await request.body.json();
    const memberId = String(body?.memberId || "").trim();
    const hasNombreApp = Object.prototype.hasOwnProperty.call(body || {}, "nombreApp");
    const nombreApp = String(body?.nombreApp || "").trim();
    const foto = body?.foto || null;

    if (!memberId) {
      return badRequest({
        headers: HEADERS,
        body: { ok: false, error: "Falta memberId." }
      });
    }

    if (hasNombreApp && nombreApp.length > 60) {
      return badRequest({
        headers: HEADERS,
        body: { ok: false, error: "nombreApp excede 60 caracteres." }
      });
    }

    const member = await elevatedGetMember(memberId);
    if (!member?._id) {
      return forbidden({
        headers: HEADERS,
        body: { ok: false, error: "Sesión GYM no válida." }
      });
    }

    const usuarioResult = await wixData
      .query("UsuariosPrograma")
      .eq("memberid", memberId)
      .eq("programa", "ENTRENAMIENTO EN GIMNASIO")
      .limit(1)
      .find({ suppressAuth: true });

    const usuario = usuarioResult.items[0] || null;
    if (!usuario) {
      return forbidden({
        headers: HEADERS,
        body: { ok: false, error: "Usuario GYM no localizado." }
      });
    }

    const cambios = {};
    if (hasNombreApp) cambios.nombreApp = nombreApp;

    if (foto?.base64) {
      const mimeType = String(foto.mimeType || "").toLowerCase();
      const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
      if (!allowedTypes.includes(mimeType)) {
        return badRequest({
          headers: HEADERS,
          body: { ok: false, error: "Formato de imagen no permitido." }
        });
      }

      const base64 = String(foto.base64).replace(/^data:[^;]+;base64,/, "");
      const buffer = Buffer.from(base64, "base64");
      if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
        return badRequest({
          headers: HEADERS,
          body: { ok: false, error: "La fotografía debe pesar máximo 5 MB." }
        });
      }

      const extension = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
      const uploaded = await mediaManager.upload(
        "/gym/perfiles",
        buffer,
        `gym-${memberId}-${Date.now()}.${extension}`,
        {
          mediaOptions: { mimeType, mediaType: "image" },
          metadataOptions: { isPrivate: false, isVisitorUpload: false }
        }
      );

      cambios.foto = uploaded.fileUrl || "";
    }

    if (!Object.keys(cambios).length) {
      return badRequest({
        headers: HEADERS,
        body: { ok: false, error: "No se recibieron cambios." }
      });
    }

    const actualizado = await wixData.update(
      "UsuariosPrograma",
      { ...usuario, ...cambios },
      { suppressAuth: true }
    );

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        nombre: String(actualizado.nombre || "").trim(),
        nombreApp: String(actualizado.nombreApp || "").trim(),
        foto: actualizado.foto || ""
      }
    });
  } catch (err) {
    console.error("GYM / gymPwaProfile error:", err);
    return serverError({
      headers: HEADERS,
      body: { ok: false, error: "No fue posible actualizar el perfil GYM." }
    });
  }
}

const GYM_MSG_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "https://gym.scad.mx",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function gymMsgResponse(status, body) {
  const response = {
    headers: GYM_MSG_HEADERS,
    body
  };

  if (status === 403) {
    return forbidden(response);
  }

  if (status >= 500) {
    return serverError(response);
  }

  if (status >= 400) {
    return badRequest(response);
  }

  return ok(response);
}

function gymMsgError(error) {
  console.error("GYM Mensajeria:", error);
  const message = String(error?.message || error || "Error interno.");
  const denied = /no autorizado|no esta reconocida|no participa|acceso/i.test(message);
  return gymMsgResponse(denied ? 403 : 400, { ok: false, error: message });
}

async function gymMsgBody(request) {
  try {
    return await request.body.json();
  } catch (_) {
    return {};
  }
}

export async function options_gymMensajeriaBandeja() {
  return gymMsgResponse(204, {});
}

export async function get_gymMensajeriaBandeja(request) {
  try {
    return gymMsgResponse(200, await gymMensajeriaBandeja(request.query.memberId));
  } catch (error) {
    return gymMsgError(error);
  }
}

export async function options_gymMensajeriaMensajes() {
  return gymMsgResponse(204, {});
}

export async function get_gymMensajeriaMensajes(request) {
  try {
    const result = await gymMensajeriaMensajes(
      request.query.memberId,
      request.query.conversationId,
      request.query.limit
    );
    return gymMsgResponse(200, result);
  } catch (error) {
    return gymMsgError(error);
  }
}

export async function options_gymMensajeriaEnviar() {
  return gymMsgResponse(204, {});
}

export async function post_gymMensajeriaEnviar(request) {
  try {
    const body = await gymMsgBody(request);
    return gymMsgResponse(200, await gymMensajeriaEnviar(
      body.memberId,
      body.conversationId,
      body.mensaje
    ));
  } catch (error) {
    return gymMsgError(error);
  }
}

export async function options_gymMensajeriaMarcarLeida() {
  return gymMsgResponse(204, {});
}

export async function post_gymMensajeriaMarcarLeida(request) {
  try {
    const body = await gymMsgBody(request);
    return gymMsgResponse(200, await gymMensajeriaMarcarLeida(
      body.memberId,
      body.conversationId
    ));
  } catch (error) {
    return gymMsgError(error);
  }
}

export async function options_gymMensajeriaPendientes() {
  return gymMsgResponse(204, {});
}

export async function get_gymMensajeriaPendientes(request) {
  try {
    return gymMsgResponse(200, await gymMensajeriaPendientes(request.query.memberId));
  } catch (error) {
    return gymMsgError(error);
  }
}

/* =========================================================
   SYS VIDEOLLAMADAS · app del usuario · v0.2.0
   GET  /_functions/sysVideollamada?app=GYM&memberId=…
   POST /_functions/sysVideollamadaResponder { app, memberId, videollamadaId, respuesta: "Ok" | "No por ahora" }
   ========================================================= */

export async function options_sysVideollamada() {
  return gymMsgResponse(204, {});
}

export async function get_sysVideollamada(request) {
  try {
    return gymMsgResponse(200, await sysVideollamadaUsuario(request.query.app, request.query.memberId));
  } catch (error) {
    return gymMsgError(error);
  }
}

export async function options_sysVideollamadaResponder() {
  return gymMsgResponse(204, {});
}

export async function post_sysVideollamadaResponder(request) {
  try {
    const body = await gymMsgBody(request);
    return gymMsgResponse(200, await sysVideollamadaResponder(body.app, body.memberId, body.videollamadaId, body.respuesta));
  } catch (error) {
    return gymMsgError(error);
  }
}

/* =========================================================
   QRO TV DIGITAL / TRANSMISIÓN PÚBLICA
   GET /_functions/qtdTransmision
   ========================================================= */

const QTD_COLECCION_TRANSMISION = "QTD_Transmision";
const QTD_COLECCION_PLAYLIST = "QTD_Playlist";
const QTD_COLECCION_ELEMENTOS = "QTD_PlaylistElementos";

function qtdNormalizarModo(valor) {
  const modo = String(valor || "").trim().toUpperCase();

if (modo === "PROGRAMACION") return "PROGRAMACION";
if (modo === "PLAYLIST") return "PLAYLIST";
if (modo === "SENAL_EXTERNA") return "SENAL_EXTERNA";
if (modo === "FUERA_DEL_AIRE") return "FUERA_DEL_AIRE";

  return "FUERA_DEL_AIRE";
}

function qtdNormalizarTipoFuente(valor) {
  const fuente = String(valor || "").trim().toUpperCase();

  if (fuente === "YOUTUBE") return "YOUTUBE";
  if (fuente === "HLS") return "HLS";
  if (fuente === "VIMEO") return "VIMEO";
  if (fuente === "MP4") return "MP4";
  if (fuente === "IFRAME") return "IFRAME";

  return fuente || "OTRO";
}

function qtdLeyendaEstado(modo, enVivo) {
if (modo === "FUERA_DEL_AIRE") return "FUERA DEL AIRE";
if (modo === "PROGRAMACION") return "PROGRAMACIÓN";
if (enVivo === true) return "EN VIVO";
if (modo === "PLAYLIST") return "TRANSMISIÓN CONTINUA";
return "SEÑAL EXTERNA";
}

export function options_qtdTransmision() {
  return ok({
    headers: HEADERS,
    body: { ok: true }
  });
}

export async function get_qtdTransmision() {
  try {
    const resultadoTransmision = await wixData
      .query(QTD_COLECCION_TRANSMISION)
      .eq("activa", true)
      .ascending("orden")
      .limit(1)
      .find({
        suppressAuth: true,
        consistentRead: true
      });

    const registro = resultadoTransmision.items[0] || null;

    if (!registro) {
      return ok({
        headers: HEADERS,
        body: {
          ok: false,
          codigo: "SIN_TRANSMISION_ACTIVA",
          mensaje: "No existe una transmisión activa.",
          transmision: null,
          playlist: null,
          elementos: []
        }
      });
    }

      const modoEmision = qtdNormalizarModo(registro.modoEmision);
      const tipoFuente = qtdNormalizarTipoFuente(registro.tipoFuente);
      const enVivo = registro.enVivo === true;

      const respuesta = {
      ok: true,
      transmision: {
        id: registro._id,
        registroTransmision: registro.registroTransmision || "",
        nombre: registro.nombre || "",
        descripcion: registro.descripcion || "",
        activa: registro.activa === true,
        modoEmision,
        tipoFuente,
        enVivo,
        urlTransmision: registro.urlTransmision || "",
        playlistId: registro.playlistId || "",
        imagenPortada: registro.imagenPortada || "",
        leyendaEstado:
        qtdLeyendaEstado(modoEmision, enVivo),
        tituloActual: registro.tituloActual || "",
        descripcionActual: registro.descripcionActual || "",
        inicioEmision: registro.inicioEmision || null,
        tituloSiguiente: registro.tituloSiguiente || "",
        fechaActualizacion:
          registro.fechaActualizacion ||
          registro._updatedDate ||
          null
      },
      playlist: null,
      elementos: []
    };

    if (modoEmision === "SENAL_EXTERNA") {
      if (!respuesta.transmision.urlTransmision) {
        return ok({
          headers: HEADERS,
          body: {
            ...respuesta,
            ok: false,
            codigo: "SENAL_EXTERNA_SIN_URL",
            mensaje:
              "La señal externa está seleccionada, pero no tiene una URL configurada."
          }
        });
      }

      return ok({
        headers: HEADERS,
        body: respuesta
      });
    }

    if (modoEmision === "FUERA_DEL_AIRE") {
      return ok({
        headers: HEADERS,
        body: respuesta
      });
    }

    if (!respuesta.transmision.playlistId) {
      return ok({
        headers: HEADERS,
        body: {
          ...respuesta,
          ok: false,
          codigo: "PLAYLIST_NO_CONFIGURADA",
          mensaje:
            "El modo Playlist está seleccionado, pero no hay una playlist asignada."
        }
      });
    }

    try {
      const playlist = await wixData.get(
        QTD_COLECCION_PLAYLIST,
        respuesta.transmision.playlistId,
        {
          suppressAuth: true,
          consistentRead: true
        }
      );

      respuesta.playlist = {
        id: playlist._id,
        nombre: playlist.nombre || "",
        descripcion: playlist.descripcion || "",
        activa: playlist.activa !== false,
        repetir: playlist.repetir !== false,
        orden: Number(playlist.orden) || 1
      };
    } catch (errorPlaylist) {
      console.warn(
        "QRO TV: no fue posible recuperar la playlist:",
        errorPlaylist
      );

      return ok({
        headers: HEADERS,
        body: {
          ...respuesta,
          ok: false,
          codigo: "PLAYLIST_NO_ENCONTRADA",
          mensaje:
            "La playlist asignada a la transmisión no existe o no está disponible."
        }
      });
    }

    const resultadoElementos = await wixData
      .query(QTD_COLECCION_ELEMENTOS)
      .eq("playlistId", respuesta.transmision.playlistId)
      .eq("activo", true)
      .ascending("orden")
      .limit(1000)
      .find({
        suppressAuth: true,
        consistentRead: true
      });

    respuesta.elementos = resultadoElementos.items.map((item) => ({
      id: item._id,
      titulo: item.titulo || "",
      descripcion: item.descripcion || "",
      tipoFuente: qtdNormalizarTipoFuente(
        item.tipoFuente || "YOUTUBE"
      ),
      referenciaVideo: item.referenciaVideo || "",
      imagenPortada: item.imagenPortada || "",
      duracionSegundos: Math.max(
        0,
        Number(item.duracionSegundos) || 0
      ),
      orden: Math.max(
        1,
        Number(item.orden) || 1
      ),
      activo: item.activo !== false
    }));

    if (!respuesta.elementos.length) {
      return ok({
        headers: HEADERS,
        body: {
          ...respuesta,
          ok: false,
          codigo: "PLAYLIST_SIN_CONTENIDO",
          mensaje:
            "La playlist asignada no contiene videos activos."
        }
      });
    }

    return ok({
      headers: HEADERS,
      body: respuesta
    });

  } catch (error) {
    console.error("QRO TV / qtdTransmision error:", error);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_QTD_TRANSMISION",
        mensaje:
          error?.message ||
          "No fue posible obtener la transmisión.",
        transmision: null,
        playlist: null,
        elementos: []
      }
    });
  }
}

/* =========================================================
   QRO TV DIGITAL / CATÁLOGO DE PROGRAMAS
   GET /_functions/qtdCatalogoProgramas
   CMS: TVD_Catalogo_Programas
   ========================================================= */

const QTD_COLECCION_CATALOGO_PROGRAMAS = "TVD_Catalogo_Programas";

function qtdImagenPublica(valor) {
  if (!valor) return "";

  if (typeof valor === "object") {
    if (valor.src) return qtdImagenPublica(valor.src);
    if (valor.url) return qtdImagenPublica(valor.url);
    if (valor.imageInfo?.url) return qtdImagenPublica(valor.imageInfo.url);
    return "";
  }

  const src = String(valor).trim();

  if (
    src.startsWith("https://") ||
    src.startsWith("http://")
  ) {
    return src;
  }

  if (src.startsWith("wix:image://v1/")) {
    const resto = src.slice("wix:image://v1/".length);
    const mediaId = resto.split("/")[0];

    if (mediaId) {
      return `https://static.wixstatic.com/media/${mediaId}`;
    }
  }

  return "";
}

export function options_qtdCatalogoProgramas() {
  return ok({
    headers: HEADERS,
    body: { ok: true }
  });
}

export async function get_qtdCatalogoProgramas() {
  try {
    const resultado = await wixData
      .query(QTD_COLECCION_CATALOGO_PROGRAMAS)
      .eq("activo", true)
      .ascending("orden")
      .limit(1000)
      .find({
        suppressAuth: true,
        consistentRead: true
      });

    const programas = resultado.items.map((item) => ({
      id: item._id,
      nombrePrograma: String(item.nombrePrograma || "").trim(),
      imagen: qtdImagenPublica(item.imagen),
      urlPlaylist: String(item.urlPlaylist || "").trim(),
      descripcion: String(item.descripcion || "").trim(),
      orden: Number(item.orden || 0)
    }));

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        total: programas.length,
        programas
      }
    });

  } catch (error) {
    console.error(
      "QRO TV / qtdCatalogoProgramas error:",
      error
    );

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        codigo: "ERROR_QTD_CATALOGO_PROGRAMAS",
        mensaje:
          error?.message ||
          "No fue posible obtener el catálogo de programas.",
        total: 0,
        programas: []
      }
    });
  }
}

/* =========================================================
   SCaD RESIDENCIAL / AUTORIZACIÓN ADMINISTRATIVA POR MÓDULO
   v0.47
   - Administrador General: acceso total.
   - Usuarios delegados: sólo módulos expresamente asignados.
   - Permisos Especiales y rol Administrador NO son delegables.
   ========================================================= */

async function resMemberActual() {
  const response = await members.getCurrentMember();
  const member = response?.member || null;
  return {
    member,
    memberId: String(member?._id || "").trim()
  };
}

async function resAccesoModuloActual(modulo) {
  const sesion = await resMemberActual();

  if (!sesion.memberId) {
    return {
      ok: false,
      autorizado: false,
      administradorGeneral: false,
      reason: "NO_AUTHENTICATED_MEMBER",
      memberId: ""
    };
  }

  const acceso = await consultarAccesoModuloResidencial(
    sesion.memberId,
    modulo
  );

  return {
    ...acceso,
    memberId: sesion.memberId
  };
}

/* =========================================================
   SCaD RESIDENCIAL / AUTORIZACIÓN PWA
   GET /_functions/resAuthorization
   CMS: RES_Usuarios
   v0.7
   ========================================================= */

export async function get_resAuthorization(request) {
  try {
    const response = await members.getCurrentMember();
    const member = response?.member;
    const memberId = String(member?._id || "").trim();

    const denegar = (reason) => ok({
      headers: HEADERS,
      body: {
        authorized: false,
        reason,
        memberId
      }
    });

    if (!memberId) {
      return denegar("NO_AUTHENTICATED_MEMBER");
    }

    const result = await wixData
      .query("RES_Usuarios")
      .eq("memberId", memberId)
      .limit(2)
      .find({ suppressAuth: true });

    if (!result.items.length) {
      return denegar("MEMBER_NOT_IN_RES_USUARIOS");
    }

    if (result.items.length > 1) {
      return denegar("EO_SELECTION_REQUIRED");
    }

    const registro = result.items[0];

    if (registro.activo !== true) {
      return denegar("USER_INACTIVE");
    }

    const enteOperador = String(
      registro.enteOperador || ""
    ).trim();

    if (!enteOperador) {
      return denegar("EO_NOT_ASSIGNED");
    }

    const eoResult = await wixData
      .query("SCaD_EO")
      .eq("codigoContexto", enteOperador)
      .eq("app", "RESID")
      .eq("activo", true)
      .limit(2)
      .find({ suppressAuth: true });

    if (eoResult.items.length !== 1) {
      return denegar("EO_NOT_AVAILABLE");
    }

    const eo = eoResult.items[0];

    const nombreEO = String(
      eo.nombreVisible || eo.nombre || ""
    ).trim();

    const esAdministradorGeneral =
      String(registro.rolResidencial || "")
        .trim().toLowerCase() === "administrador";

    let permisosEspeciales = [];

    if (esAdministradorGeneral) {
      permisosEspeciales = [
        "ADMIN_USUARIOS",
        "ADMIN_GRUPOS",
        "ADMIN_DOCUMENTACION",
        "ADMIN_PROGRAMACION",
        "ADMIN_REPORTES",
        "CONTROL_ACCESOS"
      ];
    } else {
      const pq = await wixData
        .query("RES_Permisos_Modulos")
        .eq("enteOperador", enteOperador)
        .eq("tipoAsignacion", "USUARIO")
        .eq("valorAsignacion", memberId)
        .eq("activo", true)
        .limit(100)
        .find({ suppressAuth: true });

      permisosEspeciales = [...new Set(
        (pq.items || [])
          .map(p => String(p.modulo || "")
            .trim().toUpperCase())
          .filter(Boolean)
      )];
    }

    return ok({
      headers: HEADERS,
      body: {
        authorized: true,
        reason: "AUTHORIZED",
        memberId,
        user: {
          memberId: registro.memberId || "",
          nombreCompleto: registro.nombreCompleto || "",
          nombreMostrar: registro.nombreMostrar ||
            registro.nombreCompleto || registro.nombre || "",
          email: registro.email || "",
          rolResidencial: registro.rolResidencial || "",
          imagen: registro.imagen || null,
          administradorGeneral: esAdministradorGeneral,
          permisosEspeciales,
          app: "RESID",
          enteOperador,
          codigoEO: eo.codigoEO || "",
          codigoContexto: enteOperador,
          nombreEO,
          eoId: eo._id
        }
      }
    });

  } catch (error) {
    console.error("SCaD Residencial / resAuthorization:", error);

    return serverError({
      headers: HEADERS,
      body: {
        authorized: false,
        reason: "AUTHORIZATION_VALIDATION_ERROR",
        memberId: ""
      }
    });
  }
}

/* =========================================================
   SCaD RESIDENCIAL / PANEL ADM / USUARIOS
   GET /_functions/resAdminUsuarios
   CMS: RES_Usuarios
   Administrador General o permiso ADMIN_USUARIOS
   v0.47
   ========================================================= */

export async function get_resAdminUsuarios(request) {
  try {
    const acceso = await resAccesoModuloActual("ADMIN_USUARIOS");

    if (!acceso.ok || !acceso.autorizado) {
      return ok({
        headers: HEADERS,
        body: {
          ok: false,
          reason: acceso.reason || "ADMIN_USUARIOS_REQUERIDO",
          users: []
        }
      });
    }

    const result = await wixData
      .query("RES_Usuarios")
      .limit(1000)
      .find({
        suppressAuth: true,
        consistentRead: true
      });

    // El detalle de Permisos Especiales sólo se entrega
    // al Administrador General. Un delegado de ADMIN_USUARIOS
    // no puede consultar ni administrar esa matriz.
    let permisos = [];

    if (acceso.administradorGeneral === true) {
      const permisosResult = await wixData
        .query("RES_Permisos_Modulos")
        .eq("tipoAsignacion", "USUARIO")
        .eq("activo", true)
        .limit(1000)
        .find({ suppressAuth: true });

      permisos = permisosResult.items || [];
    }

    const modulos = [
      "ADMIN_USUARIOS",
      "ADMIN_GRUPOS",
      "ADMIN_DOCUMENTACION",
      "ADMIN_PROGRAMACION",
      "ADMIN_REPORTES",
      "CONTROL_ACCESOS"
    ];

    const users = (result.items || []).map((item) => {
      const memberIdUsuario = String(item.memberId || "").trim();
      const esAdministrador =
        String(item.rolResidencial || "").trim().toLowerCase() === "administrador";

      const permisosEspeciales = {};

      for (const modulo of modulos) {
        const directo = permisos.some(
          p =>
            String(p.modulo || "").trim().toUpperCase() === modulo &&
            String(p.tipoAsignacion || "").trim().toUpperCase() === "USUARIO" &&
            String(p.valorAsignacion || "").trim() === memberIdUsuario
        );

        permisosEspeciales[modulo] =
          esAdministrador || directo;
      }

      return {
        id: item._id || "",
        memberId: item.memberId || "",
        nombreCompleto: item.nombreCompleto || "",
        email: item.email || "",
        telefono: item.telefono || "",
        vivienda: item.vivienda || "",
        rolResidencial: item.rolResidencial || "",
        estatus: item.estatus || (item.activo === true ? "Activo" : "Pendiente"),
        activo: item.activo === true,
        imagen: item.imagen || null,

        administradorGeneral: esAdministrador,

        // Compatibilidad con frontend actual:
        controlAccesos: permisosEspeciales.CONTROL_ACCESOS === true,
        controlAccesosHeredado: esAdministrador,
        controlAccesosDirecto:
          esAdministrador
            ? false
            : permisosEspeciales.CONTROL_ACCESOS === true,

        // Sólo Administrador General puede consumir esta matriz.
        permisosEspeciales:
          acceso.administradorGeneral === true
            ? permisosEspeciales
            : undefined
      };
    });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        total: users.length,
        administradorGeneral: acceso.administradorGeneral === true,
        users
      }
    });

  } catch (error) {
    console.error(
      "SCaD Residencial / resAdminUsuarios error:",
      error
    );

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        reason: "ADMIN_USERS_ERROR",
        users: []
      }
    });
  }
}

/* =========================================================
   SCaD RESIDENCIAL / SOLICITUD DE ACCESO
   POST /_functions/resSolicitudAcceso
   CMS:
   - RES_Usuarios
   - RES_Historial_Estatus
   ========================================================= */

export function options_resSolicitudAcceso(request) {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function post_resSolicitudAcceso(request) {
  try {
    const response = await members.getCurrentMember();
    const member = response?.member || null;
    const memberId = String(member?._id || "").trim();

    if (!memberId) {
      return ok({
        headers: HEADERS,
        body: {
          ok: false,
          reason: "NO_AUTHENTICATED_MEMBER"
        }
      });
    }

    const body = await request.body.json();

    const nombre = String(body?.nombre || "").trim();
    const apellidoPaterno = String(body?.apellidoPaterno || "").trim();
    const apellidoMaterno = String(body?.apellidoMaterno || "").trim();
    const telefono = String(body?.telefono || "").trim();
    const vivienda = String(body?.vivienda || "").trim();

    if (!nombre || !apellidoPaterno || !apellidoMaterno || !vivienda) {
      return ok({
        headers: HEADERS,
        body: {
          ok: false,
          reason: "DATOS_INCOMPLETOS"
        }
      });
    }

    const nombreCompleto = [
      nombre,
      apellidoPaterno,
      apellidoMaterno
    ]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    const nombreMostrar = [
      nombre,
      apellidoPaterno
    ]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    const email = String(
      member?.loginEmail ||
      member?.contact?.emails?.[0] ||
      ""
    ).trim();

    const existente = await wixData
      .query("RES_Usuarios")
      .eq("memberId", memberId)
      .limit(1)
      .find({ suppressAuth: true });

    if (existente.items.length) {
      const usuario = existente.items[0];

      return ok({
        headers: HEADERS,
        body: {
          ok: true,
          alreadyExists: true,
          estatus: usuario.estatus || "",
          usuarioId: usuario._id
        }
      });
    }

    const now = new Date();

    const nuevoUsuario = await wixData.insert(
      "RES_Usuarios",
      {
        memberId,
        nombre,
        apellidoPaterno,
        apellidoMaterno,
        nombreCompleto,
        nombreMostrar,
        email,
        telefono,
        vivienda,
        rolResidencial: "Residente",
        estatus: "Pendiente",
        activo: false
      },
      {
        suppressAuth: true
      }
    );

    await wixData.insert(
      "RES_Historial_Estatus",
      {
        usuarioId: nuevoUsuario._id,
        usuarioNombre: nombreCompleto,
        autorizaId: "",
        autorizaNombre: "",
        estatusAnterior: "Sin registro",
        estatusNuevo: "Pendiente",
        fechaCambio: now,
        motivo: "Solicitud de activación iniciada por el usuario"
      },
      {
        suppressAuth: true
      }
    );

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        usuarioId: nuevoUsuario._id,
        memberId,
        estatus: "Pendiente",
        nombreCompleto,
        nombreMostrar
      }
    });

  } catch (error) {
    console.error(
      "SCaD Residencial / resSolicitudAcceso error:",
      error
    );

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        reason: "SOLICITUD_ACCESO_ERROR",
        error: error?.message || String(error)
      }
    });
  }
}

export function options_resAdminUsuarioEstatus() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function post_resAdminUsuarioEstatus(request) {
  try {
    const response = await members.getCurrentMember();
    const member = response?.member || null;

    const adminMemberId = String(member?._id || "").trim();

    if (!adminMemberId) {
      return ok({
        headers: HEADERS,
        body: {
          ok: false,
          reason: "NO_AUTHENTICATED_MEMBER"
        }
      });
    }

    const body = await request.body.json();

    const usuarioId = String(body?.usuarioId || "").trim();

    // Permisos Especiales:
    // únicamente el Administrador General puede asignarlos o retirarlos.
    // La validación estricta vive en resResidencial.jsw.
    if (
      body?.permisoModulo &&
      typeof body.permisoModulo === "object"
    ) {
      const modulo = String(body.permisoModulo.modulo || "").trim();
      const activo = body.permisoModulo.activo === true ||
        body.permisoModulo.permitir === true;

      const resultadoPermiso =
        await actualizarPermisoModuloResidencial(
          adminMemberId,
          usuarioId,
          String(body?.memberId || "").trim(),
          modulo,
          activo
        );

      return ok({
        headers: HEADERS,
        body: resultadoPermiso
      });
    }

    // Compatibilidad temporal con el frontend actual
    // de Control de Accesos.
    if (typeof body?.permisoControlAccesos === "boolean") {
      const resultadoPermiso =
        await actualizarPermisoModuloResidencial(
          adminMemberId,
          usuarioId,
          String(body?.memberId || "").trim(),
          "CONTROL_ACCESOS",
          body.permisoControlAccesos
        );

      return ok({
        headers: HEADERS,
        body: resultadoPermiso
      });
    }

    const estatusNuevo = String(body?.estatusNuevo || "").trim();

    const resultado = await cambiarEstatusUsuarioResidencial(
      adminMemberId,
      usuarioId,
      estatusNuevo,
      String(body?.rolResidencial || "").trim()
    );

    // Si Administración suspende o da de baja al usuario,
    // liberar el estado operativo de sesión en el mismo RES_Usuarios.
    if (resultado?.ok && estatusNuevo !== "Activo") {
      try {
        const uq = await wixData.query("RES_Usuarios")
          .eq("_id", usuarioId)
          .limit(1)
          .find({ suppressAuth: true });

        const usuario = uq.items?.[0] || null;
        if (usuario) {
          usuario.enSesion = false;
          usuario.sessionIdActual = "";
          await wixData.update("RES_Usuarios", usuario, { suppressAuth: true });
        }
      } catch (sessionError) {
        console.error("SCaD Residencial / liberar sesión por estatus:", sessionError);
      }
    }

    return ok({
      headers: HEADERS,
      body: resultado
    });

  } catch (error) {
    console.error(
      "SCaD Residencial / resAdminUsuarioEstatus error:",
      error
    );

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        reason: "STATUS_UPDATE_ERROR",
        error: error?.message || String(error)
      }
    });
  }
}

// SCaD Residencial — Gestión de Grupos
// BLOQUE PARA AGREGAR AL FINAL de Backend > http-functions.js
// Frontend compatible: residencial.scad.mx v0.22
// NO sustituye las funciones existentes.

const RES_GRUPOS_MAX_ACTIVOS = 5;

function resGruposClean(v) {
  return String(v ?? '').trim();
}

async function resGruposAdminActual(modulo = "ADMIN_GRUPOS") {
  const acceso = await resAccesoModuloActual(modulo);

  if (!acceso.ok || !acceso.autorizado) {
    return null;
  }

  const q = await wixData.query('RES_Usuarios')
    .eq('memberId', acceso.memberId)
    .limit(1)
    .find({ suppressAuth: true });

  return q.items?.[0] || null;
}

async function resGruposLeerBody(request) {
  try {
    return await request.body.json();
  } catch (e) {
    return {};
  }
}

async function resGruposBuscar(grupoId) {
  const q = await wixData.query('RES_Grupos')
    .eq('grupoId', resGruposClean(grupoId))
    .limit(1)
    .find({ suppressAuth: true });
  return q.items?.[0] || null;
}

async function resGruposSiguienteId() {
  const q = await wixData.query('RES_Grupos')
    .limit(100)
    .find({ suppressAuth: true });

  let max = 0;
  for (const g of q.items || []) {
    const m = resGruposClean(g.grupoId).match(/^GRP-(\d+)$/i);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `GRP-${String(max + 1).padStart(3, '0')}`;
}

async function resGruposActivos() {
  const q = await wixData.query('RES_Grupos')
    .eq('activo', true)
    .limit(100)
    .find({ suppressAuth: true });
  return q.items?.length || 0;
}

function resGruposUsuarioPublico(u) {
  return {
    memberId: resGruposClean(u.memberId),
    nombreCompleto: resGruposClean(u.nombreCompleto || u.nombre),
    email: resGruposClean(u.email),
    vivienda: resGruposClean(u.vivienda || u.residencia),
    rolResidencial: resGruposClean(u.rolResidencial)
  };
}


export function options_resAdminGrupos() { return ok({ headers: HEADERS, body: {} }); }
export function options_resAdminGrupoGuardar() { return ok({ headers: HEADERS, body: {} }); }
export function options_resAdminGrupoEstado() { return ok({ headers: HEADERS, body: {} }); }
export function options_resAdminGrupoUsuarios() { return ok({ headers: HEADERS, body: {} }); }
export function options_resAdminGrupoIntegrantes() { return ok({ headers: HEADERS, body: {} }); }
export function options_resAdminGrupoMiembro() { return ok({ headers: HEADERS, body: {} }); }

// GET — lista de grupos
export async function get_resAdminGrupos(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_GRUPOS")) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'NO_AUTORIZADO'}
    });
    }

    const [gq, rq] = await Promise.all([
      wixData.query('RES_Grupos').ascending('nombre').limit(100).find({ suppressAuth: true }),
      wixData.query('RES_Grupos_Usuarios').eq('activo', true).limit(1000).find({ suppressAuth: true })
    ]);

    const conteo = {};
    for (const r of rq.items || []) {
      conteo[r.grupoId] = (conteo[r.grupoId] || 0) + 1;
    }

    const grupos = (gq.items || []).map(g => ({
      grupoId: resGruposClean(g.grupoId),
      nombre: resGruposClean(g.nombre),
      descripcion: resGruposClean(g.descripcion),
      activo: g.activo === true,
      integrantes: conteo[g.grupoId] || 0
    }));

    return ok({
      headers: HEADERS,
      body: {ok: true,
      limite: RES_GRUPOS_MAX_ACTIVOS,
      activos: grupos.filter(g => g.activo).length,
      grupos}
    });
  } catch (error) {
    console.error('get_resAdminGrupos:', error);
    return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'GRUPOS_ERROR'}
    });
  }
}

// POST — crear o editar grupo
export async function post_resAdminGrupoGuardar(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_GRUPOS")) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'NO_AUTORIZADO'}
    });
    }

    const body = await resGruposLeerBody(request);
    const grupoId = resGruposClean(body.grupoId);
    const nombre = resGruposClean(body.nombre);
    const descripcion = resGruposClean(body.descripcion);

    if (!nombre) return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'NOMBRE_REQUERIDO'}
    });

    if (!grupoId) {
      if (await resGruposActivos() >= RES_GRUPOS_MAX_ACTIVOS) {
        return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'LIMITE_5_GRUPOS_ACTIVOS'}
    });
      }

      const duplicado = await wixData.query('RES_Grupos')
        .eq('nombre', nombre)
        .limit(1)
        .find({ suppressAuth: true });

      if (duplicado.items?.length) {
        return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'NOMBRE_DUPLICADO'}
    });
      }

      const created = await wixData.insert('RES_Grupos', {
        grupoId: await resGruposSiguienteId(),
        nombre,
        descripcion,
        activo: true
      }, { suppressAuth: true });

      return ok({
        headers: HEADERS,
        body: {
          ok: true,
          grupo: {
            grupoId: created.grupoId,
            nombre: created.nombre,
            descripcion: created.descripcion || '',
            activo: true,
            integrantes: 0
          }
        }
      });
    }

    const grupo = await resGruposBuscar(grupoId);
    if (!grupo) return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'GRUPO_NO_ENCONTRADO'}
    });

    const duplicado = await wixData.query('RES_Grupos')
      .eq('nombre', nombre)
      .limit(10)
      .find({ suppressAuth: true });

    if ((duplicado.items || []).some(x => x.grupoId !== grupoId)) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'NOMBRE_DUPLICADO'}
    });
    }

    grupo.nombre = nombre;
    grupo.descripcion = descripcion;
    await wixData.update('RES_Grupos', grupo, { suppressAuth: true });

    return ok({
  headers: HEADERS,
  body: {
    ok: true,
    grupo: {
      grupoId,
      nombre,
      descripcion,
      activo: grupo.activo === true
    }
  }
});
  } catch (error) {
    console.error('post_resAdminGrupoGuardar:', error);
    return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'GUARDAR_GRUPO_ERROR'}
    });
  }
}

// POST — activar/desactivar grupo
export async function post_resAdminGrupoEstado(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_GRUPOS")) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'NO_AUTORIZADO'}
    });
    }

    const body = await resGruposLeerBody(request);
    const grupoId = resGruposClean(body.grupoId);
    const activo = body.activo === true;
    const grupo = await resGruposBuscar(grupoId);

    if (!grupo) return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'GRUPO_NO_ENCONTRADO'}
    });

    if (activo && grupo.activo !== true && await resGruposActivos() >= RES_GRUPOS_MAX_ACTIVOS) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'LIMITE_5_GRUPOS_ACTIVOS'}
    });
    }

    grupo.activo = activo;
    await wixData.update('RES_Grupos', grupo, { suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: {ok: true, grupoId, activo}
    });
  } catch (error) {
    console.error('post_resAdminGrupoEstado:', error);
    return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'ESTADO_GRUPO_ERROR'}
    });
  }
}

// GET — usuarios disponibles para integrar grupos
export async function get_resAdminGrupoUsuarios(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_GRUPOS")) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'NO_AUTORIZADO'}
    });
    }

    const q = await wixData.query('RES_Usuarios')
      .eq('activo', true)
      .ascending('nombreCompleto')
      .limit(500)
      .find({ suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: {ok: true,
      usuarios: (q.items || [])
        .filter(u => resGruposClean(u.memberId))
        .map(resGruposUsuarioPublico)}
    });
  } catch (error) {
    console.error('get_resAdminGrupoUsuarios:', error);
    return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'USUARIOS_GRUPO_ERROR'}
    });
  }
}

// POST — integrantes de un grupo
export async function post_resAdminGrupoIntegrantes(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_GRUPOS")) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'NO_AUTORIZADO'}
    });
    }

    const body = await resGruposLeerBody(request);
    const grupoId = resGruposClean(body.grupoId);
    if (!await resGruposBuscar(grupoId)) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'GRUPO_NO_ENCONTRADO'}
    });
    }

    const rq = await wixData.query('RES_Grupos_Usuarios')
      .eq('grupoId', grupoId)
      .eq('activo', true)
      .limit(500)
      .find({ suppressAuth: true });

    const integrantes = [];
    for (const rel of rq.items || []) {
      const uq = await wixData.query('RES_Usuarios')
        .eq('memberId', rel.memberId)
        .limit(1)
        .find({ suppressAuth: true });

      if (uq.items?.[0]) integrantes.push(resGruposUsuarioPublico(uq.items[0]));
    }

    integrantes.sort((a, b) => a.nombreCompleto.localeCompare(b.nombreCompleto, 'es'));
    return ok({
      headers: HEADERS,
      body: {ok: true, grupoId, integrantes}
    });
  } catch (error) {
    console.error('post_resAdminGrupoIntegrantes:', error);
    return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'INTEGRANTES_ERROR'}
    });
  }
}

// POST — agregar/quitar integrante
export async function post_resAdminGrupoMiembro(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_GRUPOS")) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'NO_AUTORIZADO'}
    });
    }

    const body = await resGruposLeerBody(request);
    const grupoId = resGruposClean(body.grupoId);
    const memberId = resGruposClean(body.memberId);
    const accion = resGruposClean(body.accion).toLowerCase();

    if (!grupoId || !memberId || !['add', 'remove'].includes(accion)) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'DATOS_INCOMPLETOS'}
    });
    }

    if (!await resGruposBuscar(grupoId)) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'GRUPO_NO_ENCONTRADO'}
    });
    }

    const uq = await wixData.query('RES_Usuarios')
      .eq('memberId', memberId)
      .limit(1)
      .find({ suppressAuth: true });

    if (!uq.items?.[0] || uq.items[0].activo !== true) {
      return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'USUARIO_NO_DISPONIBLE'}
    });
    }

    const rq = await wixData.query('RES_Grupos_Usuarios')
      .eq('grupoId', grupoId)
      .eq('memberId', memberId)
      .limit(1)
      .find({ suppressAuth: true });

    const existente = rq.items?.[0];

    if (accion === 'remove') {
      if (existente) {
        existente.activo = false;
        await wixData.update('RES_Grupos_Usuarios', existente, { suppressAuth: true });
      }
      return ok({
      headers: HEADERS,
      body: {ok: true}
    });
    }

    if (existente) {
      existente.activo = true;
      await wixData.update('RES_Grupos_Usuarios', existente, { suppressAuth: true });
      return ok({
      headers: HEADERS,
      body: {ok: true}
    });
    }

    await wixData.insert('RES_Grupos_Usuarios', {
      relacionId: `GRU-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      grupoId,
      memberId,
      activo: true
    }, { suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: {ok: true}
    });
  } catch (error) {
    console.error('post_resAdminGrupoMiembro:', error);
    return ok({
      headers: HEADERS,
      body: {ok: false, reason: 'MIEMBRO_GRUPO_ERROR'}
    });
  }
}

// ============================================================
// SCaD RESIDENCIAL — DOCUMENTACIÓN ADMIN v0.23
// Colecciones:
//   RES_Documentos
//   RES_Documentos_Audiencias
// ============================================================

async function resDocsBody(request) {
  try { return await request.body.json(); } catch (e) { return {}; }
}

async function resDocsFind(documentoId) {
  const q = await wixData.query('RES_Documentos')
    .eq('documentoId', String(documentoId || '').trim())
    .limit(1)
    .find({ suppressAuth: true });
  return q.items?.[0] || null;
}

async function resDocsNextId() {
  const q = await wixData.query('RES_Documentos').limit(1000).find({ suppressAuth: true });
  let max = 0;
  for (const d of q.items || []) {
    const m = String(d.documentoId || '').trim().match(/^DOC-(\d+)$/i);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `DOC-${String(max + 1).padStart(3, '0')}`;
}

async function resDocsAudience(documentoId) {
  const q = await wixData.query('RES_Documentos_Audiencias')
    .eq('documentoId', documentoId)
    .eq('activo', true)
    .limit(10)
    .find({ suppressAuth: true });
  return q.items?.[0] || null;
}

async function resDocsAudienceName(tipo, valor) {
  if (tipo === 'TODOS') return 'Todos';
  if (tipo === 'ROL') return valor;

  if (tipo === 'GRUPO') {
    const q = await wixData.query('RES_Grupos')
      .eq('grupoId', valor).limit(1).find({ suppressAuth: true });
    return q.items?.[0]?.nombre || valor;
  }

  if (tipo === 'USUARIO') {
    const q = await wixData.query('RES_Usuarios')
      .eq('memberId', valor).limit(1).find({ suppressAuth: true });
    return q.items?.[0]?.nombreCompleto || q.items?.[0]?.nombre || q.items?.[0]?.email || valor;
  }

  return valor;
}

export function options_resAdminDocumentos() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resAdminDocumentoGuardar() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resAdminDocumentoEstado() {
  return ok({ headers: HEADERS, body: {} });
}


function resDocsPublicUrl(value) {
  const url = String(value || '').trim();
  if (!url) return '';

  if (/^https?:\/\//i.test(url)) return url;

  const m = url.match(/^wix:document:\/\/v1\/([^/]+)(?:\/.*)?$/i);
  if (m?.[1]) {
    return `https://e9c5ce53-8342-4146-acd9-3468abb10cb0.usrfiles.com/ugd/${m[1]}`;
  }

  return url;
}

// GET — listado administrativo de documentos
export async function get_resAdminDocumentos(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_DOCUMENTACION")) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTORIZADO' } });
    }

    const q = await wixData.query('RES_Documentos')
      .ascending('orden')
      .ascending('titulo')
      .limit(500)
      .find({ suppressAuth: true });

    const documentos = [];
    for (const d of q.items || []) {
      const aud = await resDocsAudience(d.documentoId);
      const tipoAudiencia = String(aud?.tipoAudiencia || 'TODOS').trim().toUpperCase();
      const valorAudiencia = String(aud?.valorAudiencia || '').trim();

      documentos.push({
        documentoId: String(d.documentoId || '').trim(),
        titulo: String(d.titulo || '').trim(),
        descripcion: String(d.descripcion || '').trim(),
        categoria: String(d.categoria || '').trim(),
        archivoUrl: resDocsPublicUrl(d.archivoUrl),
        nombreArchivo: String(d.nombreArchivo || '').trim(),
        fechaDocumento: String(d.fechaDocumento || '').trim(),
        fechaPublicacion: String(d.fechaPublicacion || '').trim(),
        orden: Number(d.orden || 0),
        activo: d.activo === true,
        descargable: d.descargable === true,
        tipoAudiencia,
        valorAudiencia,
        audienciaNombre: await resDocsAudienceName(tipoAudiencia, valorAudiencia)
      });
    }

    return ok({ headers: HEADERS, body: { ok: true, documentos } });
  } catch (error) {
    console.error('get_resAdminDocumentos:', error);
    return ok({ headers: HEADERS, body: { ok: false, reason: 'DOCUMENTOS_ERROR' } });
  }
}

// POST — crear / editar documento y su audiencia
export async function post_resAdminDocumentoGuardar(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_DOCUMENTACION")) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTORIZADO' } });
    }

    const body = await resDocsBody(request);
    let documentoId = String(body.documentoId || '').trim();
    const titulo = String(body.titulo || '').trim();
    const descripcion = String(body.descripcion || '').trim();
    const categoria = String(body.categoria || '').trim();
    const archivoUrl = resDocsPublicUrl(body.archivoUrl);
    const nombreArchivo = String(body.nombreArchivo || '').trim();
    const fechaDocumento = String(body.fechaDocumento || '').trim();
    const orden = Number(body.orden || 0);
    const descargable = body.descargable === true;
    const tipoAudiencia = String(body.tipoAudiencia || 'TODOS').trim().toUpperCase();
    const valorAudiencia = String(body.valorAudiencia || '').trim();

    if (!titulo) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'TITULO_REQUERIDO' } });
    }
    if (!archivoUrl || !/\.pdf(?:$|[?#])/i.test(archivoUrl)) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'PDF_REQUERIDO' } });
    }
    if (!['TODOS', 'ROL', 'USUARIO', 'GRUPO'].includes(tipoAudiencia)) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'AUDIENCIA_INVALIDA' } });
    }
    if (tipoAudiencia !== 'TODOS' && !valorAudiencia) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'AUDIENCIA_REQUERIDA' } });
    }
    if (tipoAudiencia === 'ROL' && !['Administrador','Residente','Proveedor','Invitado'].includes(valorAudiencia)) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'ROL_INVALIDO' } });
    }

    let doc = documentoId ? await resDocsFind(documentoId) : null;

    if (!documentoId) {
      documentoId = await resDocsNextId();
    }

    if (!doc) {
      doc = await wixData.insert('RES_Documentos', {
        documentoId,
        titulo,
        descripcion,
        categoria,
        archivoUrl,
        nombreArchivo,
        fechaDocumento,
        fechaPublicacion: new Date().toISOString().slice(0, 10),
        orden: String(orden),
        activo: true,
        descargable
      }, { suppressAuth: true });
    } else {
      doc.titulo = titulo;
      doc.descripcion = descripcion;
      doc.categoria = categoria;
      doc.archivoUrl = archivoUrl;
      doc.nombreArchivo = nombreArchivo;
      doc.fechaDocumento = fechaDocumento;
      doc.orden = String(orden);
      doc.descargable = descargable;
      await wixData.update('RES_Documentos', doc, { suppressAuth: true });
    }

    // v1 del Panel: una sola modalidad de audiencia por documento.
    // La colección relacional permite combinaciones futuras sin rediseño.
    const aq = await wixData.query('RES_Documentos_Audiencias')
      .eq('documentoId', documentoId)
      .limit(100)
      .find({ suppressAuth: true });

    for (const a of aq.items || []) {
      if (a.activo === true) {
        a.activo = false;
        await wixData.update('RES_Documentos_Audiencias', a, { suppressAuth: true });
      }
    }

    await wixData.insert('RES_Documentos_Audiencias', {
      relacionId: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      documentoId,
      tipoAudiencia,
      valorAudiencia: tipoAudiencia === 'TODOS' ? '' : valorAudiencia,
      activo: true
    }, { suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: { ok: true, documentoId }
    });
  } catch (error) {
    console.error('post_resAdminDocumentoGuardar:', error);
    return ok({ headers: HEADERS, body: { ok: false, reason: 'GUARDAR_DOCUMENTO_ERROR' } });
  }
}

// POST — activar / desactivar documento
export async function post_resAdminDocumentoEstado(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_DOCUMENTACION")) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTORIZADO' } });
    }

    const body = await resDocsBody(request);
    const documentoId = String(body.documentoId || '').trim();
    const doc = await resDocsFind(documentoId);

    if (!doc) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'DOCUMENTO_NO_ENCONTRADO' } });
    }

    doc.activo = body.activo === true;
    await wixData.update('RES_Documentos', doc, { suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: { ok: true, documentoId, activo: doc.activo }
    });
  } catch (error) {
    console.error('post_resAdminDocumentoEstado:', error);
    return ok({ headers: HEADERS, body: { ok: false, reason: 'ESTADO_DOCUMENTO_ERROR' } });
  }
}

// ============================================================
// SCaD RESIDENCIAL — CARGA PDF A WIX MEDIA MANAGER v0.24
// Carpeta: Archivos del sitio / SCaD Residencial / Documentacion
// folderId: c67c7dbb0f9a4d4aa27c8c14a3553858
// ============================================================
export function options_resAdminDocumentoUploadUrl() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_resAdminDocumentoUploadUrl(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_DOCUMENTACION")) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTORIZADO' } });
    }

    const body = await resDocsBody(request);
    const originalName = String(body.fileName || '').trim();
    const base64 = String(body.base64 || '').replace(/^data:application\/pdf;base64,/i, '');

    if (!originalName || !/\.pdf$/i.test(originalName) || !base64) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'PDF_REQUERIDO' } });
    }

    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'PDF_VACIO' } });
    }

    let documentoId = String(body.documentoId || '').trim();
    if (!documentoId) documentoId = await resDocsNextId();

    const safeBase = originalName
      .replace(/\.pdf$/i, '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'documento';

    const fileName = `${documentoId}_${safeBase}.pdf`;

    const uploaded = await mediaManager.upload(
      '/SCaD Residencial/Documentacion',
      buffer,
      fileName,
      {
        mediaOptions: { mimeType: 'application/pdf', mediaType: 'document' },
        metadataOptions: { isPrivate: false, isVisitorUpload: false }
      }
    );

    const archivoUrl = resDocsPublicUrl(uploaded?.fileUrl);
    if (!archivoUrl) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'UPLOAD_RESPONSE_ERROR' } });
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        documentoId,
        archivoUrl,
        nombreArchivo: fileName
      }
    });
  } catch (error) {
    console.error('post_resAdminDocumentoUploadUrl:', error);
    return ok({ headers: HEADERS, body: { ok: false, reason: 'UPLOAD_PDF_ERROR' } });
  }
}

// ============================================================
// SCaD RESIDENCIAL — DOCUMENTACIÓN FUNCIONAL v0.27
// Documentos visibles para el usuario autenticado.
// Audiencias soportadas: TODOS / ROL / USUARIO / GRUPO
// ============================================================

export function options_resDocumentosDisponibles() {
  return ok({ headers: HEADERS, body: {} });
}

async function resDocsUsuarioActual() {
  const response = await members.getCurrentMember();
  const member = response?.member || null;
  const memberId = String(member?._id || '').trim();
  if (!memberId) return null;

  const q = await wixData.query('RES_Usuarios')
    .eq('memberId', memberId)
    .limit(1)
    .find({ suppressAuth: true });

  const u = q.items?.[0] || null;
  if (!u) return null;
  if (u.activo !== true) return null;

  return {
    memberId,
    rolResidencial: String(u.rolResidencial || '').trim(),
    usuario: u
  };
}

async function resDocsGruposUsuario(memberId) {
  const rq = await wixData.query('RES_Grupos_Usuarios')
    .eq('memberId', memberId)
    .eq('activo', true)
    .limit(100)
    .find({ suppressAuth: true });

  const ids = [...new Set((rq.items || [])
    .map(r => String(r.grupoId || '').trim())
    .filter(Boolean))];

  if (!ids.length) return new Set();

  const gq = await wixData.query('RES_Grupos')
    .eq('activo', true)
    .limit(100)
    .find({ suppressAuth: true });

  const activos = new Set((gq.items || [])
    .map(g => String(g.grupoId || '').trim())
    .filter(Boolean));

  return new Set(ids.filter(id => activos.has(id)));
}

function resDocsAudienciaAutoriza(aud, ctx, grupos) {
  const tipo = String(aud?.tipoAudiencia || '').trim().toUpperCase();
  const valor = String(aud?.valorAudiencia || '').trim();

  if (tipo === 'TODOS') return true;

  if (tipo === 'ROL') {
    return valor.toLowerCase() === ctx.rolResidencial.toLowerCase();
  }

  if (tipo === 'USUARIO') {
    return valor === ctx.memberId;
  }

  if (tipo === 'GRUPO') {
    return grupos.has(valor);
  }

  return false;
}

export async function get_resDocumentosDisponibles(request) {
  try {
    const ctx = await resDocsUsuarioActual();
    if (!ctx) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'NO_AUTORIZADO', documentos: [] }
      });
    }

    const [dq, aq, grupos] = await Promise.all([
      wixData.query('RES_Documentos')
        .eq('activo', true)
        .ascending('orden')
        .ascending('titulo')
        .limit(500)
        .find({ suppressAuth: true }),
      wixData.query('RES_Documentos_Audiencias')
        .eq('activo', true)
        .limit(1000)
        .find({ suppressAuth: true }),
      resDocsGruposUsuario(ctx.memberId)
    ]);

    const audienciasPorDocumento = {};
    for (const aud of aq.items || []) {
      const documentoId = String(aud.documentoId || '').trim();
      if (!documentoId) continue;
      if (!audienciasPorDocumento[documentoId]) audienciasPorDocumento[documentoId] = [];
      audienciasPorDocumento[documentoId].push(aud);
    }

    const documentos = [];
    for (const d of dq.items || []) {
      const documentoId = String(d.documentoId || '').trim();
      const audiencias = audienciasPorDocumento[documentoId] || [];

      if (!audiencias.some(aud => resDocsAudienciaAutoriza(aud, ctx, grupos))) {
        continue;
      }

      documentos.push({
        documentoId,
        titulo: String(d.titulo || '').trim(),
        descripcion: String(d.descripcion || '').trim(),
        categoria: String(d.categoria || '').trim(),
        fechaDocumento: String(d.fechaDocumento || '').trim(),
        archivoUrl: resDocsPublicUrl(d.archivoUrl),
        nombreArchivo: String(d.nombreArchivo || '').trim(),
        descargable: d.descargable === true
      });
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        rolResidencial: ctx.rolResidencial,
        documentos
      }
    });
  } catch (error) {
    console.error('get_resDocumentosDisponibles:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, reason: 'DOCUMENTOS_DISPONIBLES_ERROR', documentos: [] }
    });
  }
}

// ============================================================
// SCaD RESIDENCIAL — PROGRAMACIÓN ADMIN v0.29
// Colecciones:
//   RES_Programacion
//   RES_Programacion_Audiencias
// ============================================================

async function resProgBody(request) {
  try { return await request.body.json(); } catch (e) { return {}; }
}

async function resProgFind(programacionId) {
  const q = await wixData.query('RES_Programacion')
    .eq('programacionId', String(programacionId || '').trim())
    .limit(1)
    .find({ suppressAuth: true });
  return q.items?.[0] || null;
}

async function resProgNextId() {
  const q = await wixData.query('RES_Programacion').limit(1000).find({ suppressAuth: true });
  let max = 0;
  for (const item of q.items || []) {
    const m = String(item.programacionId || '').trim().match(/^PROG-(\d+)$/i);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `PROG-${String(max + 1).padStart(3, '0')}`;
}

async function resProgAudience(programacionId) {
  const q = await wixData.query('RES_Programacion_Audiencias')
    .eq('programacionId', programacionId)
    .eq('activo', true)
    .limit(10)
    .find({ suppressAuth: true });
  return q.items?.[0] || null;
}

async function resProgAudienceName(tipo, valor) {
  if (tipo === 'TODOS') return 'Todos';
  if (tipo === 'ROL') return valor;

  if (tipo === 'GRUPO') {
    const q = await wixData.query('RES_Grupos')
      .eq('grupoId', valor)
      .limit(1)
      .find({ suppressAuth: true });
    return q.items?.[0]?.nombre || valor;
  }

  if (tipo === 'USUARIO') {
    const q = await wixData.query('RES_Usuarios')
      .eq('memberId', valor)
      .limit(1)
      .find({ suppressAuth: true });
    return q.items?.[0]?.nombreCompleto || q.items?.[0]?.nombre || q.items?.[0]?.email || valor;
  }

  return valor;
}

function resProgIso(value) {
  if (!value) return '';
  try {
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  } catch (e) {
    return '';
  }
}

export function options_resAdminProgramacion() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resAdminProgramacionGuardar() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resAdminProgramacionEstado() {
  return ok({ headers: HEADERS, body: {} });
}

// GET — listado administrativo de programación
export async function get_resAdminProgramacion(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_PROGRAMACION")) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTORIZADO' } });
    }

    const q = await wixData.query('RES_Programacion')
      .ascending('fechaInicio')
      .limit(500)
      .find({ suppressAuth: true });

    const programaciones = [];
    for (const p of q.items || []) {
      const aud = await resProgAudience(p.programacionId);
      const tipoAudiencia = String(aud?.tipoAudiencia || 'TODOS').trim().toUpperCase();
      const valorAudiencia = String(aud?.valorAudiencia || '').trim();

      programaciones.push({
        programacionId: String(p.programacionId || '').trim(),
        titulo: String(p.titulo || '').trim(),
        descripcion: String(p.descripcion || '').trim(),
        categoria: String(p.categoria || '').trim(),
        fechaInicio: resProgIso(p.fechaInicio),
        fechaFin: resProgIso(p.fechaFin),
        todoElDia: p.todoElDia === true,
        ubicacion: String(p.ubicacion || '').trim(),
        fechaPublicacion: resProgIso(p.fechaPublicacion),
        activo: p.activo === true,
        tipoAudiencia,
        valorAudiencia,
        audienciaNombre: await resProgAudienceName(tipoAudiencia, valorAudiencia)
      });
    }

    return ok({ headers: HEADERS, body: { ok: true, programaciones } });
  } catch (error) {
    console.error('get_resAdminProgramacion:', error);
    return ok({ headers: HEADERS, body: { ok: false, reason: 'PROGRAMACION_ERROR' } });
  }
}

// POST — crear / editar programación y audiencia
export async function post_resAdminProgramacionGuardar(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_PROGRAMACION")) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTORIZADO' } });
    }

    const body = await resProgBody(request);
    let programacionId = String(body.programacionId || '').trim();
    const titulo = String(body.titulo || '').trim();
    const descripcion = String(body.descripcion || '').trim();
    const categoria = String(body.categoria || '').trim();
    const ubicacion = String(body.ubicacion || '').trim();
    const todoElDia = body.todoElDia === true;
    const tipoAudiencia = String(body.tipoAudiencia || 'TODOS').trim().toUpperCase();
    const valorAudiencia = String(body.valorAudiencia || '').trim();

    const categorias = ['Actividades','Servicios','Mantenimiento','Afectaciones','Otros'];
    if (!titulo) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'TITULO_REQUERIDO' } });
    }
    if (!categorias.includes(categoria)) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'CATEGORIA_INVALIDA' } });
    }

    const fechaInicio = body.fechaInicio ? new Date(body.fechaInicio) : null;
    const fechaFin = body.fechaFin ? new Date(body.fechaFin) : null;

    if (!fechaInicio || Number.isNaN(fechaInicio.getTime())) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'FECHA_INICIO_REQUERIDA' } });
    }
    if (fechaFin && Number.isNaN(fechaFin.getTime())) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'FECHA_FIN_INVALIDA' } });
    }
    if (fechaFin && fechaFin.getTime() < fechaInicio.getTime()) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'FECHA_FIN_ANTERIOR' } });
    }

    if (!['TODOS', 'ROL', 'USUARIO', 'GRUPO'].includes(tipoAudiencia)) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'AUDIENCIA_INVALIDA' } });
    }
    if (tipoAudiencia !== 'TODOS' && !valorAudiencia) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'AUDIENCIA_REQUERIDA' } });
    }
    if (tipoAudiencia === 'ROL' && !['Administrador','Residente','Proveedor','Invitado'].includes(valorAudiencia)) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'ROL_INVALIDO' } });
    }

    let item = programacionId ? await resProgFind(programacionId) : null;
    if (!programacionId) programacionId = await resProgNextId();

    const data = {
      programacionId,
      titulo,
      descripcion,
      categoria,
      fechaInicio,
      fechaFin: fechaFin || null,
      todoElDia,
      ubicacion,
      activo: body.activo !== false
    };

    if (!item) {
      data.fechaPublicacion = new Date();
      item = await wixData.insert('RES_Programacion', data, { suppressAuth: true });
    } else {
      Object.assign(item, data);
      await wixData.update('RES_Programacion', item, { suppressAuth: true });
    }

    // Primera versión: una modalidad de audiencia por programación.
    // La colección relacional permite combinaciones futuras.
    const aq = await wixData.query('RES_Programacion_Audiencias')
      .eq('programacionId', programacionId)
      .limit(100)
      .find({ suppressAuth: true });

    for (const a of aq.items || []) {
      if (a.activo === true) {
        a.activo = false;
        await wixData.update('RES_Programacion_Audiencias', a, { suppressAuth: true });
      }
    }

    await wixData.insert('RES_Programacion_Audiencias', {
      relacionId: `PAUD-${Date.now()}-${Math.random().toString(36).slice(2,7).toUpperCase()}`,
      programacionId,
      tipoAudiencia,
      valorAudiencia: tipoAudiencia === 'TODOS' ? '' : valorAudiencia,
      activo: true
    }, { suppressAuth: true });

    return ok({ headers: HEADERS, body: { ok: true, programacionId } });
  } catch (error) {
    console.error('post_resAdminProgramacionGuardar:', error);
    return ok({ headers: HEADERS, body: { ok: false, reason: 'GUARDAR_PROGRAMACION_ERROR' } });
  }
}

// POST — activar / desactivar programación
export async function post_resAdminProgramacionEstado(request) {
  try {
    if (!await resGruposAdminActual("ADMIN_PROGRAMACION")) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTORIZADO' } });
    }

    const body = await resProgBody(request);
    const programacionId = String(body.programacionId || '').trim();
    const item = await resProgFind(programacionId);

    if (!item) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'PROGRAMACION_NO_ENCONTRADA' } });
    }

    item.activo = body.activo === true;
    await wixData.update('RES_Programacion', item, { suppressAuth: true });

    return ok({ headers: HEADERS, body: { ok: true, programacionId, activo: item.activo } });
  } catch (error) {
    console.error('post_resAdminProgramacionEstado:', error);
    return ok({ headers: HEADERS, body: { ok: false, reason: 'ESTADO_PROGRAMACION_ERROR' } });
  }
}

// ============================================================
// SCaD RESIDENCIAL — PROGRAMACIÓN FUNCIONAL v0.30
// Devuelve únicamente registros activos autorizados al usuario actual.
// Audiencias: TODOS / ROL / USUARIO / GRUPO
// ============================================================

export function options_resProgramacionDisponible() {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_resProgramacionDisponible(request) {
  try {
    const ctx = await resDocsUsuarioActual();
    if (!ctx) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTORIZADO' } });
    }

    const memberId = ctx.memberId;
    const rol = ctx.rolResidencial;
    const groupSet = await resDocsGruposUsuario(memberId);
    const groupIds = [...groupSet];

    const q = await wixData.query('RES_Programacion')
      .eq('activo', true)
      .ascending('fechaInicio')
      .limit(500)
      .find({ suppressAuth: true });

    const result = [];

    for (const p of q.items || []) {
      const aq = await wixData.query('RES_Programacion_Audiencias')
        .eq('programacionId', String(p.programacionId || '').trim())
        .eq('activo', true)
        .limit(100)
        .find({ suppressAuth: true });

      const allowed = (aq.items || []).some(a => {
        const tipo = String(a.tipoAudiencia || '').trim().toUpperCase();
        const valor = String(a.valorAudiencia || '').trim();

        if (tipo === 'TODOS') return true;
        if (tipo === 'ROL') return valor.toLowerCase() === rol.toLowerCase();
        if (tipo === 'USUARIO') return valor === memberId;
        if (tipo === 'GRUPO') return groupIds.includes(valor);
        return false;
      });

      if (!allowed) continue;

      result.push({
        programacionId: String(p.programacionId || '').trim(),
        titulo: String(p.titulo || '').trim(),
        descripcion: String(p.descripcion || '').trim(),
        categoria: String(p.categoria || '').trim(),
        fechaInicio: resProgIso(p.fechaInicio),
        fechaFin: resProgIso(p.fechaFin),
        todoElDia: p.todoElDia === true,
        ubicacion: String(p.ubicacion || '').trim()
      });
    }

    return ok({
      headers: HEADERS,
      body: { ok: true, programaciones: result }
    });
  } catch (error) {
    console.error('get_resProgramacionDisponible:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, reason: 'PROGRAMACION_DISPONIBLE_ERROR' }
    });
  }
}

// ============================================================
// SCaD RESIDENCIAL — SESIÓN ÚNICA v0.42
// Estado operativo directo en RES_Usuarios.
// Campos: enSesion (Boolean), sessionIdActual (Text)
// ============================================================

async function resSesionBody(request) {
  try { return await request.body.json(); } catch (e) { return {}; }
}

export function options_resSesionAbrir() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resSesionCerrar() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_resSesionAbrir(request) {
  try {
    const ctx = await resDocsUsuarioActual();
    if (!ctx) return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTORIZADO' } });

    const body = await resSesionBody(request);
    const sesionId = String(body.sesionId || '').trim();
    if (!sesionId) return ok({ headers: HEADERS, body: { ok: false, reason: 'SESION_ID_REQUERIDO' } });

    const memberId = String(ctx.memberId || '').trim();
    const q = await wixData.query('RES_Usuarios').eq('memberId', memberId).limit(1).find({ suppressAuth: true });
    const usuario = q.items?.[0] || null;
    if (!usuario) return ok({ headers: HEADERS, body: { ok: false, reason: 'USUARIO_NO_ENCONTRADO' } });

    const enSesion = usuario.enSesion === true;
    const actual = String(usuario.sessionIdActual || '').trim();

    if (enSesion && actual === sesionId) {
      return ok({ headers: HEADERS, body: { ok: true, sesionId, memberId, estado: 'MISMA_SESION' } });
    }

    if (enSesion) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'SESION_ACTIVA_EN_OTRA_INSTANCIA' } });
    }

    usuario.enSesion = true;
    usuario.sessionIdActual = sesionId;
    await wixData.update('RES_Usuarios', usuario, { suppressAuth: true });

    return ok({ headers: HEADERS, body: { ok: true, sesionId, memberId, estado: 'SESION_ABIERTA' } });
  } catch (error) {
    console.error('post_resSesionAbrir:', error);
    return ok({ headers: HEADERS, body: { ok: false, reason: 'SESION_ABRIR_ERROR' } });
  }
}

export async function post_resSesionCerrar(request) {
  try {
    const response = await members.getCurrentMember();
    const memberId = String(response?.member?._id || '').trim();
    if (!memberId) return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTHENTICATED_MEMBER' } });

    const body = await resSesionBody(request);
    const sesionId = String(body.sesionId || '').trim();
    if (!sesionId) return ok({ headers: HEADERS, body: { ok: false, reason: 'SESION_ID_REQUERIDO' } });

    const q = await wixData.query('RES_Usuarios').eq('memberId', memberId).limit(1).find({ suppressAuth: true });
    const usuario = q.items?.[0] || null;
    if (!usuario) return ok({ headers: HEADERS, body: { ok: false, reason: 'USUARIO_NO_ENCONTRADO' } });

    const actual = String(usuario.sessionIdActual || '').trim();
    if (usuario.enSesion === true && actual && actual !== sesionId) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'SESION_NO_CORRESPONDE' } });
    }

    usuario.enSesion = false;
    usuario.sessionIdActual = '';
    await wixData.update('RES_Usuarios', usuario, { suppressAuth: true });

    return ok({ headers: HEADERS, body: { ok: true, estado: 'SESION_CERRADA' } });
  } catch (error) {
    console.error('post_resSesionCerrar:', error);
    return ok({ headers: HEADERS, body: { ok: false, reason: 'SESION_CERRAR_ERROR' } });
  }
}

// ============================================================
// SCaD RESIDENCIAL — VISITANTES / PREAUTORIZACIÓN v0.32
// Flujo inicial:
//   PREAUTORIZADA -> DENTRO -> CERRADA
// Estados adicionales:
//   CANCELADA / VENCIDA / INCONSISTENCIA
// En esta etapa se implementa la preautorización para
// Residente y Administrador. Entrada / salida de Caseta se
// implementan en el siguiente bloque funcional.
// ============================================================

async function resVisitantesBody(request) {
  try { return await request.body.json(); } catch (e) { return {}; }
}

function resVisitantesRoleAllowed(role) {
  const r = String(role || '').trim().toLowerCase();
  return r === 'residente' || r === 'administrador';
}

function resVisitantesIso(value) {
  if (!value) return '';
  try {
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  } catch (e) {
    return '';
  }
}

function resVisitantesPublic(item) {
  return {
    autorizacionId: String(item.autorizacionId || '').trim(),
    memberId: String(item.memberId || '').trim(),
    viviendaId: String(item.viviendaId || '').trim(),
    nombreVisitante: String(item.nombreVisitante || '').trim(),
    numeroVisitantes: String(item.numeroVisitantes || '').trim(),
    fechaInicioVigencia: resVisitantesIso(item.fechaInicioVigencia),
    fechaFinVigencia: resVisitantesIso(item.fechaFinVigencia),
    estatus: String(item.estatus || '').trim(),
    fechaRegistro: resVisitantesIso(item.fechaRegistro),
    fechaCancelacion: resVisitantesIso(item.fechaCancelacion),
    observaciones: String(item.observaciones || '').trim(),
    codigoAcceso: String(item.codigoAcceso || '').trim(),
    fechaEntrada: resVisitantesIso(item.fechaEntrada),
    fechaSalida: resVisitantesIso(item.fechaSalida),
    activo: item.activo === true
  };
}

async function resVisitantesCodigoUnico() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }

    const q = await wixData.query('RES_Visitantes')
      .eq('codigoAcceso', code)
      .limit(1)
      .find({ suppressAuth: true });

    if (!q.items?.length) return code;
  }

  throw new Error('NO_FUE_POSIBLE_GENERAR_CODIGO');
}

function resVisitantesAutorizacionId() {
  return `VIS-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

async function resVisitantesActualizarEstadoTemporal(item, now = new Date()) {
  const estatus = String(item.estatus || '').trim();
  let nuevo = '';

  if (
    estatus === 'Preautorizada' &&
    item.fechaFinVigencia &&
    new Date(item.fechaFinVigencia).getTime() < now.getTime()
  ) {
    nuevo = 'Vencida';
  }

  if (
    estatus === 'Dentro' &&
    item.fechaEntrada &&
    !item.fechaSalida
  ) {
    const limite = new Date(item.fechaEntrada).getTime() + (24 * 60 * 60 * 1000);
    if (now.getTime() >= limite) nuevo = 'Inconsistencia';
  }

  if (nuevo && nuevo !== estatus) {
    item.estatus = nuevo;
    await wixData.update('RES_Visitantes', item, { suppressAuth: true });
  }

  return item;
}

export function options_resVisitantesPropios() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resVisitantePreautorizar() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resVisitanteCancelar() {
  return ok({ headers: HEADERS, body: {} });
}

// GET — preautorizaciones del usuario autenticado.
export async function get_resVisitantesPropios(request) {
  try {
    const ctx = await resDocsUsuarioActual();
    if (!ctx || !resVisitantesRoleAllowed(ctx.rolResidencial)) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'NO_AUTORIZADO', visitantes: [] }
      });
    }

    const q = await wixData.query('RES_Visitantes')
      .eq('memberId', ctx.memberId)
      .descending('fechaRegistro')
      .limit(500)
      .find({ suppressAuth: true });

    const visitantes = [];
    const now = new Date();

    for (const raw of q.items || []) {
      const item = await resVisitantesActualizarEstadoTemporal(raw, now);
      const publico = resVisitantesPublic(item);
      publico.comentarios = resVisitantesComentariosPublic(item);
      visitantes.push(publico);
    }

    return ok({
      headers: HEADERS,
      body: { ok: true, visitantes }
    });
  } catch (error) {
    console.error('get_resVisitantesPropios:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, reason: 'VISITANTES_LISTAR_ERROR', visitantes: [] }
    });
  }
}

// POST — genera una nueva preautorización.
// El visitante principal es la referencia responsable.
// numeroVisitantes se usa como campo abierto de acompañantes opcionales.
export async function post_resVisitantePreautorizar(request) {
  try {
    const ctx = await resDocsUsuarioActual();
    if (!ctx || !resVisitantesRoleAllowed(ctx.rolResidencial)) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'NO_AUTORIZADO' }
      });
    }

    const body = await resVisitantesBody(request);

    const nombreVisitante = String(body.nombreVisitante || '').trim();
    const numeroVisitantes = String(body.numeroVisitantes || '').trim();
    const observaciones = String(body.observaciones || '').trim();
    const viviendaId = String(body.viviendaId || '').trim();

    if (!nombreVisitante) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'NOMBRE_VISITANTE_REQUERIDO' }
      });
    }

    const fechaInicioVigencia = body.fechaInicioVigencia
      ? new Date(body.fechaInicioVigencia)
      : null;

    const fechaFinVigencia = body.fechaFinVigencia
      ? new Date(body.fechaFinVigencia)
      : null;

    if (
      !fechaInicioVigencia ||
      Number.isNaN(fechaInicioVigencia.getTime()) ||
      !fechaFinVigencia ||
      Number.isNaN(fechaFinVigencia.getTime())
    ) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'VIGENCIA_INVALIDA' }
      });
    }

    if (fechaFinVigencia.getTime() <= fechaInicioVigencia.getTime()) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'FIN_VIGENCIA_INVALIDO' }
      });
    }

    const autorizacionId = resVisitantesAutorizacionId();
    const codigoAcceso = await resVisitantesCodigoUnico();
    const fechaRegistro = new Date();

    await wixData.insert('RES_Visitantes', {
      title: `${nombreVisitante} · ${codigoAcceso}`,
      autorizacionId,
      memberId: ctx.memberId,
      viviendaId,
      nombreVisitante,
      numeroVisitantes,
      fechaInicioVigencia,
      fechaFinVigencia,
      estatus: 'Preautorizada',
      fechaRegistro,
      observaciones,
      activo: true,
      codigoAcceso
    }, { suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        autorizacionId,
        codigoAcceso,
        nombreVisitante,
        estatus: 'Preautorizada'
      }
    });
  } catch (error) {
    console.error('post_resVisitantePreautorizar:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, reason: 'VISITANTE_GUARDAR_ERROR' }
    });
  }
}

// POST — cancelar una preautorización propia.
// Administración puede cancelar cualquier autorización si envía el ID.
export async function post_resVisitanteCancelar(request) {
  try {
    const ctx = await resDocsUsuarioActual();
    if (!ctx || !resVisitantesRoleAllowed(ctx.rolResidencial)) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'NO_AUTORIZADO' }
      });
    }

    const body = await resVisitantesBody(request);
    const autorizacionId = String(body.autorizacionId || '').trim();

    if (!autorizacionId) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'AUTORIZACION_ID_REQUERIDO' }
      });
    }

    const q = await wixData.query('RES_Visitantes')
      .eq('autorizacionId', autorizacionId)
      .limit(1)
      .find({ suppressAuth: true });

    const item = q.items?.[0] || null;

    if (!item) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'AUTORIZACION_NO_ENCONTRADA' }
      });
    }

    const esAdmin = String(ctx.rolResidencial || '').trim().toLowerCase() === 'administrador';
    const esPropia = String(item.memberId || '').trim() === ctx.memberId;

    if (!esAdmin && !esPropia) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'NO_AUTORIZADO' }
      });
    }

    await resVisitantesActualizarEstadoTemporal(item, new Date());

    if (String(item.estatus || '').trim() !== 'Preautorizada') {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'ESTATUS_NO_CANCELABLE' }
      });
    }

    item.estatus = 'Cancelada';
    item.fechaCancelacion = new Date();
    item.canceladoPorMemberId = ctx.memberId;

    await wixData.update('RES_Visitantes', item, { suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        autorizacionId,
        estatus: 'Cancelada'
      }
    });
  } catch (error) {
    console.error('post_resVisitanteCancelar:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, reason: 'VISITANTE_CANCELAR_ERROR' }
    });
  }
}


// ============================================================
// SCaD RESIDENCIAL — COMENTARIOS DE VISITANTES v0.34 CORREGIDA
// Sin colección adicional.
// Los comentarios de seguimiento se acumulan en
// RES_Visitantes.comentariosSeguimiento como JSON.
// ============================================================

function resVisitantesComentariosParse(raw) {
  const value = String(raw || '').trim();
  if (!value) return [];

  try {
    const arr = JSON.parse(value);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(x => x && typeof x === 'object')
      .map(x => ({
        comentarioId: String(x.comentarioId || '').trim(),
        autorizacionId: String(x.autorizacionId || '').trim(),
        memberId: String(x.memberId || '').trim(),
        comentario: String(x.comentario || '').trim(),
        momento: String(x.momento || '').trim(),
        fechaRegistro: String(x.fechaRegistro || '').trim()
      }))
      .filter(x => x.comentario);
  } catch (e) {
    return [];
  }
}

function resVisitantesComentariosPublic(item) {
  const out = [];

  const inicial = String(item?.observaciones || '').trim();
  if (inicial) {
    out.push({
      comentarioId: 'INICIAL',
      autorizacionId: String(item?.autorizacionId || '').trim(),
      memberId: String(item?.memberId || '').trim(),
      comentario: inicial,
      momento: 'Preautorización',
      fechaRegistro: resVisitantesIso(item?.fechaRegistro)
    });
  }

  return out.concat(
    resVisitantesComentariosParse(item?.comentariosSeguimiento)
  );
}

function resVisitantesComentarioNuevo({ autorizacionId, memberId, comentario, momento }) {
  return {
    comentarioId: `COM-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    autorizacionId: String(autorizacionId || '').trim(),
    memberId: String(memberId || '').trim(),
    comentario: String(comentario || '').trim(),
    momento: String(momento || 'Durante estancia').trim(),
    fechaRegistro: new Date().toISOString()
  };
}

export function options_resVisitanteComentarioAgregar() {
  return ok({ headers: HEADERS, body: {} });
}

// POST — agrega comentario sin crear otra colección.
// Residente: sólo sobre sus propias autorizaciones.
// Control de Accesos: sobre cualquier autorización si tiene permiso.
export async function post_resVisitanteComentarioAgregar(request) {
  try {
    const ctx = await resDocsUsuarioActual();
    if (!ctx) {
      return ok({ headers: HEADERS, body: { ok: false, reason: 'NO_AUTORIZADO' } });
    }

    const body = await resVisitantesBody(request);
    const autorizacionId = String(body.autorizacionId || '').trim();
    const comentario = String(body.comentario || '').trim();
    let momento = String(body.momento || 'Durante estancia').trim();

    if (!autorizacionId || !comentario) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'COMENTARIO_REQUERIDO' }
      });
    }

    const q = await wixData.query('RES_Visitantes')
      .eq('autorizacionId', autorizacionId)
      .limit(1)
      .find({ suppressAuth: true });

    const visita = q.items?.[0] || null;
    if (!visita) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'AUTORIZACION_NO_ENCONTRADA' }
      });
    }

    const propia = String(visita.memberId || '').trim() === ctx.memberId;
    let controlAutorizado = false;

    if (!propia) {
      try {
        const auth = await resControlAccesosContextoAutorizado();
        controlAutorizado = auth.authorized === true;
      } catch (e) {}
    }

    if (!propia && !controlAutorizado) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'NO_AUTORIZADO' }
      });
    }

    if (propia && !controlAutorizado) momento = 'Residente';

    const comentarios = resVisitantesComentariosParse(visita.comentariosSeguimiento);
    comentarios.push(resVisitantesComentarioNuevo({
      autorizacionId,
      memberId: ctx.memberId,
      comentario,
      momento
    }));

    visita.comentariosSeguimiento = JSON.stringify(comentarios);

    await wixData.update('RES_Visitantes', visita, { suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        comentarios: resVisitantesComentariosPublic(visita)
      }
    });
  } catch (error) {
    console.error('post_resVisitanteComentarioAgregar:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, reason: 'COMENTARIO_GUARDAR_ERROR' }
    });
  }
}

// ============================================================
// SCaD RESIDENCIAL — CONTROL DE ACCESOS v0.33
// Autorización por módulo:
//   Administrador General = acceso total.
//   Usuario adicional = permiso especial directo.
//   RES_Permisos_Modulos:
//   modulo = CONTROL_ACCESOS
//   tipoAsignacion = USUARIO
//   valorAsignacion = memberId
// Flujo:
//   validar código -> registrar entrada -> Dentro
//   visitas dentro -> registrar salida -> Cerrada
// ============================================================

async function resControlAccesosBody(request) {
  try { return await request.body.json(); } catch (e) { return {}; }
}

async function resControlAccesosContextoAutorizado() {
  const acceso = await resAccesoModuloActual("CONTROL_ACCESOS");

  if (!acceso.ok || !acceso.autorizado) {
    return {
      ok: acceso.ok === true,
      authorized: false,
      reason: acceso.reason || "SIN_PERMISO_CONTROL_ACCESOS",
      ctx: null
    };
  }

  const ctx = await resDocsUsuarioActual();

  return {
    ok: true,
    authorized: true,
    administradorGeneral: acceso.administradorGeneral === true,
    ctx,
    reason: ""
  };
}

async function resControlAccesosDestino(item) {
  const ownerMemberId = String(item?.memberId || '').trim();
  const viviendaId = String(item?.viviendaId || '').trim();

  let nombre = '';
  if (ownerMemberId) {
    try {
      const q = await wixData.query('RES_Usuarios')
        .eq('memberId', ownerMemberId)
        .limit(1)
        .find({ suppressAuth: true });

      const u = q.items?.[0] || null;
      nombre = String(
        u?.nombreCompleto ||
        u?.nombre ||
        ''
      ).trim();
    } catch (e) {}
  }

  if (viviendaId && nombre) return `${viviendaId} · ${nombre}`;
  if (viviendaId) return viviendaId;
  if (nombre) return nombre;
  return 'Destino registrado';
}

async function resControlAccesosOperadorNombre(memberId) {
  const mid = String(memberId || '').trim();
  if (!mid) return '';

  try {
    const q = await wixData.query('RES_Usuarios')
      .eq('memberId', mid)
      .limit(1)
      .find({ suppressAuth: true });

    const u = q.items?.[0] || null;
    return String(u?.nombreCompleto || u?.nombre || '').trim();
  } catch (e) {
    return '';
  }
}

async function resControlAccesosPublic(item) {
  const entradaPorMemberId = String(item.entradaPorMemberId || '').trim();
  const salidaPorMemberId = String(item.salidaPorMemberId || '').trim();

  return {
    autorizacionId: String(item.autorizacionId || '').trim(),
    codigoAcceso: String(item.codigoAcceso || '').trim(),
    nombreVisitante: String(item.nombreVisitante || '').trim(),
    numeroVisitantes: String(item.numeroVisitantes || '').trim(),
    observaciones: String(item.observaciones || '').trim(),
    fechaInicioVigencia: resVisitantesIso(item.fechaInicioVigencia),
    fechaFinVigencia: resVisitantesIso(item.fechaFinVigencia),
    fechaEntrada: resVisitantesIso(item.fechaEntrada),
    fechaSalida: resVisitantesIso(item.fechaSalida),
    estatus: String(item.estatus || '').trim(),
    destino: await resControlAccesosDestino(item),
    entradaPorMemberId,
    salidaPorMemberId,
    entradaPorNombre: await resControlAccesosOperadorNombre(entradaPorMemberId),
    salidaPorNombre: await resControlAccesosOperadorNombre(salidaPorMemberId),
    comentarios: resVisitantesComentariosPublic(item)
  };
}

function resControlAccesosMensajeNoUtilizable(item, now = new Date()) {
  const estatus = String(item?.estatus || '').trim();

  if (estatus === 'Cancelada') return 'La preautorización fue cancelada.';
  if (estatus === 'Vencida') return 'La vigencia de esta preautorización ya terminó.';
  if (estatus === 'Dentro') return 'Esta visita ya tiene una entrada registrada.';
  if (estatus === 'Cerrada') return 'Esta visita ya concluyó su ciclo de entrada y salida.';
  if (estatus === 'Inconsistencia') return 'Esta visita tiene una inconsistencia pendiente.';
  if (estatus !== 'Preautorizada') return 'Esta autorización no está disponible para registrar entrada.';

  const ini = item?.fechaInicioVigencia ? new Date(item.fechaInicioVigencia) : null;
  const fin = item?.fechaFinVigencia ? new Date(item.fechaFinVigencia) : null;

  if (ini && !Number.isNaN(ini.getTime()) && now.getTime() < ini.getTime()) {
    return 'La vigencia de esta preautorización todavía no inicia.';
  }

  if (fin && !Number.isNaN(fin.getTime()) && now.getTime() > fin.getTime()) {
    return 'La vigencia de esta preautorización ya terminó.';
  }

  return '';
}

async function resControlAccesosBuscarAutorizacion(autorizacionId) {
  const aid = String(autorizacionId || '').trim();
  if (!aid) return null;

  const q = await wixData.query('RES_Visitantes')
    .eq('autorizacionId', aid)
    .limit(1)
    .find({ suppressAuth: true });

  return q.items?.[0] || null;
}

export function options_resControlAccesosContext() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resControlAccesosValidarCodigo() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resControlAccesosDentro() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resControlAccesosEntrada() {
  return ok({ headers: HEADERS, body: {} });
}
export function options_resControlAccesosSalida() {
  return ok({ headers: HEADERS, body: {} });
}

// GET — determina si el usuario autenticado puede operar Control de Accesos.
export async function get_resControlAccesosContext(request) {
  try {
    const auth = await resControlAccesosContextoAutorizado();

    return ok({
      headers: HEADERS,
      body: {
        ok: auth.ok,
        authorized: auth.authorized === true,
        reason: auth.reason || ''
      }
    });
  } catch (error) {
    console.error('get_resControlAccesosContext:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, authorized: false, reason: 'CONTROL_ACCESOS_CONTEXT_ERROR' }
    });
  }
}

// POST — localiza una preautorización por código y determina si es utilizable.
export async function post_resControlAccesosValidarCodigo(request) {
  try {
    const auth = await resControlAccesosContextoAutorizado();
    if (!auth.authorized) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: auth.reason || 'NO_AUTORIZADO' }
      });
    }

    const body = await resControlAccesosBody(request);
    const codigoAcceso = String(body.codigoAcceso || '').trim().toUpperCase();

    if (!codigoAcceso) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'CODIGO_REQUERIDO' }
      });
    }

    const q = await wixData.query('RES_Visitantes')
      .eq('codigoAcceso', codigoAcceso)
      .limit(1)
      .find({ suppressAuth: true });

    let item = q.items?.[0] || null;

    if (!item) {
      return ok({
        headers: HEADERS,
        body: { ok: true, found: false }
      });
    }

    const now = new Date();
    item = await resVisitantesActualizarEstadoTemporal(item, now);

    const publicItem = await resControlAccesosPublic(item);
    const message = resControlAccesosMensajeNoUtilizable(item, now);
    const usable = !message && String(item.estatus || '').trim() === 'Preautorizada';

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        found: true,
        usable,
        message,
        ...publicItem
      }
    });
  } catch (error) {
    console.error('post_resControlAccesosValidarCodigo:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, reason: 'CONTROL_ACCESOS_VALIDAR_ERROR' }
    });
  }
}

// GET — visitas con ciclo abierto: Dentro e Inconsistencia.
export async function get_resControlAccesosDentro(request) {
  try {
    const auth = await resControlAccesosContextoAutorizado();
    if (!auth.authorized) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: auth.reason || 'NO_AUTORIZADO', visitantes: [], historial: [] }
      });
    }

    const q = await wixData.query('RES_Visitantes')
      .descending('fechaEntrada')
      .limit(500)
      .find({ suppressAuth: true });

    const now = new Date();
    const visitantes = [];
    const historial = [];

    for (const raw of q.items || []) {
      const item = await resVisitantesActualizarEstadoTemporal(raw, now);
      const st = String(item.estatus || '').trim();

      if (st === 'Dentro' || st === 'Inconsistencia') {
        visitantes.push(await resControlAccesosPublic(item));
      }

      if (st === 'Cerrada' || st === 'Inconsistencia') {
        historial.push(await resControlAccesosPublic(item));
      }
    }

    return ok({
      headers: HEADERS,
      body: { ok: true, visitantes, historial }
    });
  } catch (error) {
    console.error('get_resControlAccesosDentro:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, reason: 'CONTROL_ACCESOS_DENTRO_ERROR', visitantes: [], historial: [] }
    });
  }
}

// POST — registra Entrada. Revalida permiso, estatus y vigencia en backend.
export async function post_resControlAccesosEntrada(request) {
  try {
    const auth = await resControlAccesosContextoAutorizado();
    if (!auth.authorized) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: auth.reason || 'NO_AUTORIZADO' }
      });
    }

    const body = await resControlAccesosBody(request);
    const autorizacionId = String(body.autorizacionId || '').trim();

    let item = await resControlAccesosBuscarAutorizacion(autorizacionId);
    if (!item) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'AUTORIZACION_NO_ENCONTRADA' }
      });
    }

    const now = new Date();
    item = await resVisitantesActualizarEstadoTemporal(item, now);

    const message = resControlAccesosMensajeNoUtilizable(item, now);
    if (message || String(item.estatus || '').trim() !== 'Preautorizada') {
      return ok({
        headers: HEADERS,
        body: {
          ok: false,
          reason: 'AUTORIZACION_NO_UTILIZABLE',
          message
        }
      });
    }

    item.fechaEntrada = now;
    item.entradaPorMemberId = auth.ctx.memberId;
    item.estatus = 'Dentro';

    await wixData.update('RES_Visitantes', item, { suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        autorizacionId,
        estatus: 'Dentro',
        fechaEntrada: now.toISOString()
      }
    });
  } catch (error) {
    console.error('post_resControlAccesosEntrada:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, reason: 'CONTROL_ACCESOS_ENTRADA_ERROR' }
    });
  }
}

// POST — registra Salida y cierra el ciclo.
export async function post_resControlAccesosSalida(request) {
  try {
    const auth = await resControlAccesosContextoAutorizado();
    if (!auth.authorized) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: auth.reason || 'NO_AUTORIZADO' }
      });
    }

    const body = await resControlAccesosBody(request);
    const autorizacionId = String(body.autorizacionId || '').trim();

    let item = await resControlAccesosBuscarAutorizacion(autorizacionId);
    if (!item) {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'AUTORIZACION_NO_ENCONTRADA' }
      });
    }

    item = await resVisitantesActualizarEstadoTemporal(item, new Date());
    const st = String(item.estatus || '').trim();

    if (st !== 'Dentro' && st !== 'Inconsistencia') {
      return ok({
        headers: HEADERS,
        body: { ok: false, reason: 'ESTATUS_NO_PERMITE_SALIDA' }
      });
    }

    const now = new Date();
    item.fechaSalida = now;
    item.salidaPorMemberId = auth.ctx.memberId;
    item.estatus = 'Cerrada';

    await wixData.update('RES_Visitantes', item, { suppressAuth: true });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        autorizacionId,
        estatus: 'Cerrada',
        fechaSalida: now.toISOString()
      }
    });
  } catch (error) {
    console.error('post_resControlAccesosSalida:', error);
    return ok({
      headers: HEADERS,
      body: { ok: false, reason: 'CONTROL_ACCESOS_SALIDA_ERROR' }
    });
  }
}

/* =========================================================
   SCaD RESIDENCIAL / REPORTES
   Puentes HTTP mínimos. La lógica vive en resResidencial.jsw.
   ========================================================= */

async function resMemberIdActual() {
  const response = await members.getCurrentMember();
  return String(response?.member?._id || "").trim();
}

export function options_resReportesPropios() {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_resReportesPropios(request) {
  try {
    const memberId = await resMemberIdActual();

    const resultado = await listarReportesPropiosResidencial(
      memberId
    );

    return ok({
      headers: HEADERS,
      body: resultado
    });
  } catch (error) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        reason: "REPORTES_LISTAR_ERROR",
        reportes: []
      }
    });
  }
}

export function options_resReporteCrear() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_resReporteCrear(request) {
  try {
    const memberId = await resMemberIdActual();
    const body = await request.body.json();

    const resultado = await crearReporteResidencial(
      memberId,
      body || {}
    );

    return ok({
      headers: HEADERS,
      body: resultado
    });
  } catch (error) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        reason: "REPORTE_GUARDAR_ERROR"
      }
    });
  }
}

export function options_resAdminReportes() {
  return ok({ headers: HEADERS, body: {} });
}

export async function get_resAdminReportes(request) {
  try {
    const memberId = await resMemberIdActual();

    const resultado = await listarReportesAdminResidencial(
      memberId
    );

    return ok({
      headers: HEADERS,
      body: resultado
    });
  } catch (error) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        reason: "ADMIN_REPORTES_ERROR",
        reportes: []
      }
    });
  }
}

export function options_resAdminReporteEstatus() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_resAdminReporteEstatus(request) {
  try {
    const memberId = await resMemberIdActual();
    const body = await request.body.json();

    const resultado =
      await cambiarEstatusReporteAdminResidencial(
        memberId,
        body?.reporteId,
        body?.estatusNuevo,
        body?.seguimiento
      );

    return ok({
      headers: HEADERS,
      body: resultado
    });
  } catch (error) {
    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        reason: "ADMIN_REPORTE_ESTATUS_ERROR"
      }
    });
  }
}

/* =========================================================
   SCaD RESIDENCIAL / PERFIL DE IDENTIDAD v0.47
   POST /_functions/resPerfilActualizar
   Puente HTTP mínimo: lógica en backend/resResidencial.jsw
   ========================================================= */

export function options_resPerfilActualizar() {
  return ok({ headers: HEADERS, body: {} });
}

export async function post_resPerfilActualizar(request) {
  try {
    let body = {};
    try { body = await request.body.json(); } catch (e) {}

    const memberId = String(body?.memberId || "").trim();
    const sesionId = String(body?.sesionId || "").trim();

    if (!memberId) {
      return ok({ headers: HEADERS, body: { ok: false, reason: "NO_MEMBER_ID" } });
    }
    if (!sesionId) {
      return ok({ headers: HEADERS, body: { ok: false, reason: "NO_SESSION_ID" } });
    }

    const resultado = await actualizarPerfilResidencial(memberId, body || {}, sesionId);
    return ok({ headers: HEADERS, body: resultado });
  } catch (error) {
    console.error("SCaD Residencial / resPerfilActualizar error:", error);
    return serverError({
      headers: HEADERS,
      body: { ok: false, reason: "PERFIL_ACTUALIZAR_ERROR", error: error?.message || String(error) }
    });
  }
}

function msgResponse(fn, data) {
  return fn({
    headers: HEADERS,
    body: data
  });
}

function msgError(error) {
  const reason = String(error?.message || error || 'MENSAJERIA_ERROR');

  if (
    reason === 'NO_AUTHENTICATED_MEMBER' ||
    reason === 'MEMBER_NOT_IN_RES_USUARIOS' ||
    reason === 'USER_INACTIVE' ||
    reason === 'CONVERSATION_ACCESS_DENIED' ||
    reason === 'CONVERSATION_REPLY_DISABLED'
  ) {
    return msgResponse(forbidden, {
      ok: false,
      reason
    });
  }

  if (
    reason === 'CONVERSATION_NOT_FOUND' ||
    reason === 'DESTINATION_USER_NOT_FOUND'
  ) {
    return msgResponse(notFound, {
      ok: false,
      reason
    });
  }

  if (
    reason === 'DESTINO_REQUIRED' ||
    reason === 'SELF_CONVERSATION_NOT_ALLOWED' ||
    reason === 'CONVERSACION_ID_REQUIRED' ||
    reason === 'MESSAGE_REQUIRED'
  ) {
    return msgResponse(badRequest, {
      ok: false,
      reason
    });
  }

  console.error('SCaD Residencial Mensajería:', error);

  return msgResponse(serverError, {
    ok: false,
    reason: 'MENSAJERIA_INTERNAL_ERROR'
  });
}

async function msgBody(request) {
  try {
    return await request.body.json();
  } catch {
    return {};
  }
}

export function options_resMensajeriaBandeja() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function get_resMensajeriaBandeja(request) {
  try {
    const data = await obtenerBandeja();
    return msgResponse(ok, data);
  } catch (error) {
    return msgError(error);
  }
}

export function options_resMensajeriaPendientes() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function get_resMensajeriaPendientes(request) {
  try {
    const data = await obtenerPendientes();
    return msgResponse(ok, data);
  } catch (error) {
    return msgError(error);
  }
}

export function options_resMensajeriaUsuarios() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function get_resMensajeriaUsuarios(request) {
  try {
    const q = String(
      request?.query?.query ||
      request?.query?.q ||
      ''
    ).trim();

    const data = await obtenerUsuarios(q);
    return msgResponse(ok, data);
  } catch (error) {
    return msgError(error);
  }
}

export function options_resMensajeriaConversacion() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function post_resMensajeriaConversacion(request) {
  try {
    const body = await msgBody(request);
    const data = await crearConversacion(body);
    return msgResponse(ok, data);
  } catch (error) {
    return msgError(error);
  }
}

export function options_resMensajeriaMensajes() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function get_resMensajeriaMensajes(request) {
  try {
    const conversacionId = String(
      request?.query?.conversacionId || ''
    ).trim();

    const data = await obtenerMensajes(conversacionId);
    return msgResponse(ok, data);
  } catch (error) {
    return msgError(error);
  }
}

export function options_resMensajeriaEnviar() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function post_resMensajeriaEnviar(request) {
  try {
    const body = await msgBody(request);
    const data = await enviarMensaje(body);
    return msgResponse(ok, data);
  } catch (error) {
    return msgError(error);
  }
}

export function options_resMensajeriaLeidos() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function post_resMensajeriaLeidos(request) {
  try {
    const body = await msgBody(request);
    const data = await marcarLeidos(body.conversacionId);
    return msgResponse(ok, data);
  } catch (error) {
    return msgError(error);
  }
}

export function options_resMensajeriaEliminar() {
  return ok({
    headers: HEADERS,
    body: {}
  });
}

export async function post_resMensajeriaEliminar(request) {
  try {
    const body = await msgBody(request);
    const data = await eliminarConversacion(
      body.conversacionId
    );

    return msgResponse(ok, data);
  } catch (error) {
    return msgError(error);
  }
}

/* =========================================================
   CPC / MENSAJERÍA PWA
   Endpoints autenticados para https://cpc.scad.mx
   Usa: CPC_Usuario, CPC_Conversaciones, CPC_Mensajes
   Requiere imports YA existentes:
   - ok, serverError from wix-http-functions
   - members from wix-members.v2
   - wixData from wix-data
   ========================================================= */

function cpcMsgClean(value) {
  return String(value ?? "").trim();
}

function cpcMsgNombreUsuario(user = {}) {
  return (
    cpcMsgClean(user.nombreCompleto) ||
    [user.nombre, user.apellidoPaterno, user.apellidoMaterno]
      .map(cpcMsgClean)
      .filter(Boolean)
      .join(" ") ||
    cpcMsgClean(user.email) ||
    "Usuario CPC"
  );
}

function cpcMsgDirectConversationId(memberA, memberB) {
  const ids = [cpcMsgClean(memberA), cpcMsgClean(memberB)]
    .filter(Boolean)
    .sort();

  if (ids.length !== 2) {
    throw new Error("Participantes inválidos.");
  }

  return `CPC_USUARIO_${ids[0]}_${ids[1]}`;
}

function cpcMsgAdminConversationId(memberId) {
  const id = cpcMsgClean(memberId);
  if (!id) throw new Error("Usuario inválido.");
  return `CPC_ADMINISTRACION_${id}`;
}

async function cpcMsgSesionActual() {
  const response = await members.getCurrentMember();
  const member = response?.member || null;
  const memberId = cpcMsgClean(member?._id);

  if (!memberId) {
    throw new Error("AUTH_REQUIRED");
  }

  const result = await wixData
    .query("CPC_Usuario")
    .eq("memberId", memberId)
    .eq("activo", true)
    .limit(1)
    .find({ suppressAuth: true });

  const user = result.items?.[0] || null;

  if (!user) {
    throw new Error("CPC_USER_NOT_FOUND");
  }

  return { member, memberId, user };
}

async function cpcMsgUsuarioPorMemberId(memberId) {
  const id = cpcMsgClean(memberId);
  if (!id) return null;

  const result = await wixData
    .query("CPC_Usuario")
    .eq("memberId", id)
    .limit(1)
    .find({ suppressAuth: true });

  return result.items?.[0] || null;
}

async function cpcMsgConversacionPorCodigo(conversationId) {
  const code = cpcMsgClean(conversationId);
  if (!code) return null;

  const result = await wixData
    .query("CPC_Conversaciones")
    .eq("conversationId", code)
    .limit(1)
    .find({ suppressAuth: true });

  return result.items?.[0] || null;
}

function cpcMsgEsParticipante(conversation, memberId) {
  if (!conversation || !memberId) return false;

  const type = cpcMsgClean(conversation.tipoConversacion).toUpperCase();

  if (type === "USUARIO") {
    return (
      cpcMsgClean(conversation.usuario1MemberId) === memberId ||
      cpcMsgClean(conversation.usuario2MemberId) === memberId
    );
  }

  if (type === "ADMINISTRACION" || type === "SISTEMA") {
    return cpcMsgClean(conversation.usuarioMemberId) === memberId;
  }

  return false;
}

function cpcMsgPermiteRespuesta(conversation) {
  return (
    conversation?.permiteRespuesta !== false &&
    cpcMsgClean(conversation?.tipoConversacion).toUpperCase() !== "SISTEMA"
  );
}

async function cpcMsgEnsureAdminConversation(user) {
  const memberId = cpcMsgClean(user?.memberId);
  if (!memberId) throw new Error("El usuario CPC no tiene memberId.");

  const conversationId = cpcMsgAdminConversationId(memberId);
  const existing = await cpcMsgConversacionPorCodigo(conversationId);

  if (existing) return existing;

  return wixData.insert(
    "CPC_Conversaciones",
    {
      title: "ATENCIÓN A USUARIO",
      conversationId,
      tipoConversacion: "ADMINISTRACION",
      usuarioMemberId: memberId,
      activo: true,
      permiteRespuesta: true,
      ultimoMensaje: "",
      ultimoRemitenteMemberId: "",
      ultimoRemitenteNombreVisible: ""
    },
    { suppressAuth: true }
  );
}

async function cpcMsgEnsureDirectConversation(currentUser, targetUser) {
  const currentMemberId = cpcMsgClean(currentUser?.memberId);
  const targetMemberId = cpcMsgClean(targetUser?.memberId);

  if (!currentMemberId || !targetMemberId) {
    throw new Error("Ambos usuarios deben tener memberId.");
  }

  if (currentMemberId === targetMemberId) {
    throw new Error("No puedes iniciar una conversación contigo mismo.");
  }

  const conversationId = cpcMsgDirectConversationId(
    currentMemberId,
    targetMemberId
  );

  const existing = await cpcMsgConversacionPorCodigo(conversationId);
  if (existing) return existing;

  const ids = [currentMemberId, targetMemberId].sort();

  return wixData.insert(
    "CPC_Conversaciones",
    {
      title: `${cpcMsgNombreUsuario(currentUser)} · ${cpcMsgNombreUsuario(targetUser)}`,
      conversationId,
      tipoConversacion: "USUARIO",
      usuario1MemberId: ids[0],
      usuario2MemberId: ids[1],
      activo: true,
      permiteRespuesta: true,
      ultimoMensaje: "",
      ultimoRemitenteMemberId: "",
      ultimoRemitenteNombreVisible: ""
    },
    { suppressAuth: true }
  );
}

function cpcMsgCodigoMensaje() {
  const stamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `MSG-${stamp}-${random}`;
}

async function cpcMsgInsertar({
  conversation,
  remitenteId,
  remitenteNombreVisible,
  destinatarioTipo,
  destinatarioId,
  mensaje,
  tipoMensaje = "DIRECTO",
  permiteRespuesta = true
}) {
  const body = cpcMsgClean(mensaje);
  if (!body) throw new Error("El mensaje está vacío.");

  const now = new Date();

  const saved = await wixData.insert(
    "CPC_Mensajes",
    {
      codigoMensaje: cpcMsgCodigoMensaje(),
      conversationId: cpcMsgClean(conversation.conversationId),
      remitenteId: cpcMsgClean(remitenteId),
      remitenteNombreVisible: cpcMsgClean(remitenteNombreVisible),
      destinatarioTipo: cpcMsgClean(destinatarioTipo),
      destinatarioId: cpcMsgClean(destinatarioId),
      asunto: "",
      mensaje: body,
      tipoMensaje: cpcMsgClean(tipoMensaje) || "DIRECTO",
      fechaEnvio: now,
      leido: false,
      estado: "ENVIADO",
      activo: true,
      permiteRespuesta: permiteRespuesta !== false
    },
    { suppressAuth: true }
  );

  await wixData.update(
    "CPC_Conversaciones",
    {
      ...conversation,
      ultimoMensaje: body,
      fechaUltimoMensaje: now,
      ultimoRemitenteMemberId: cpcMsgClean(remitenteId),
      ultimoRemitenteNombreVisible: cpcMsgClean(remitenteNombreVisible),
      activo: true,
      _id: conversation._id
    },
    { suppressAuth: true }
  );

  return saved;
}

async function cpcMsgNoLeidos(conversationId, memberId) {
  const result = await wixData
    .query("CPC_Mensajes")
    .eq("conversationId", cpcMsgClean(conversationId))
    .eq("leido", false)
    .ne("remitenteId", cpcMsgClean(memberId))
    .limit(1000)
    .find({ suppressAuth: true });

  return result.items?.length || 0;
}

async function cpcMsgVistaConversacion(conversation, memberId) {
  const type = cpcMsgClean(conversation.tipoConversacion).toUpperCase();
  let nombre = cpcMsgClean(conversation.title);
  let counterpartMemberId = "";

  if (type === "USUARIO") {
    counterpartMemberId =
      cpcMsgClean(conversation.usuario1MemberId) === memberId
        ? cpcMsgClean(conversation.usuario2MemberId)
        : cpcMsgClean(conversation.usuario1MemberId);

    const counterpart = await cpcMsgUsuarioPorMemberId(counterpartMemberId);
    nombre = counterpart ? cpcMsgNombreUsuario(counterpart) : "Usuario CPC";
  } else if (type === "ADMINISTRACION") {
    nombre = "ATENICÓN A USUARIO";
  } else if (type === "SISTEMA") {
    nombre = "SISTEMA";
  }

  return {
    _id: conversation._id,
    conversationId: conversation.conversationId || "",
    tipoConversacion: type,
    nombre,
    counterpartMemberId,
    permiteRespuesta: cpcMsgPermiteRespuesta(conversation),
    ultimoMensaje: conversation.ultimoMensaje || "",
    fechaUltimoMensaje: conversation.fechaUltimoMensaje || "",
    ultimoRemitenteMemberId: conversation.ultimoRemitenteMemberId || "",
    ultimoRemitenteNombreVisible: conversation.ultimoRemitenteNombreVisible || "",
    ultimoRemitenteAvatar: conversation.ultimoRemitenteAvatar || "",
    noLeidos: await cpcMsgNoLeidos(conversation.conversationId, memberId)
  };
}

async function cpcMsgMarcarLeidos(conversationId, memberId) {
  const result = await wixData
    .query("CPC_Mensajes")
    .eq("conversationId", cpcMsgClean(conversationId))
    .eq("leido", false)
    .ne("remitenteId", cpcMsgClean(memberId))
    .limit(1000)
    .find({ suppressAuth: true });

  const now = new Date();
  let updated = 0;

  for (const item of result.items || []) {
    await wixData.update(
      "CPC_Mensajes",
      {
        ...item,
        leido: true,
        fechaLectura: now,
        _id: item._id
      },
      { suppressAuth: true }
    );
    updated += 1;
  }

  return updated;
}

function cpcMsgErrorResponse(error) {
  const message = error?.message || String(error || "ERROR");

  return serverError({
    headers: HEADERS,
    body: {
      ok: false,
      error: message
    }
  });
}

/* CPC MENSAJERÍA / BANDEJA */
export function options_cpcMensajeriaBandeja() {
  return ok({ headers: HEADERS, body: { ok: true } });
}

export async function get_cpcMensajeriaBandeja() {
  try {
    const { memberId } = await cpcMsgSesionActual();

    const result = await wixData
      .query("CPC_Conversaciones")
      .eq("activo", true)
      .limit(1000)
      .find({ suppressAuth: true });

    const mine = (result.items || []).filter((conversation) =>
      cpcMsgEsParticipante(conversation, memberId)
    );

    const conversations = [];

    for (const conversation of mine) {
      conversations.push(
        await cpcMsgVistaConversacion(conversation, memberId)
      );
    }

    conversations.sort(
      (a, b) =>
        new Date(b.fechaUltimoMensaje || 0).getTime() -
        new Date(a.fechaUltimoMensaje || 0).getTime()
    );

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        conversations,
        totalNoLeidos: conversations.reduce(
          (sum, item) => sum + Number(item.noLeidos || 0),
          0
        )
      }
    });
  } catch (error) {
    return cpcMsgErrorResponse(error);
  }
}

/* CPC MENSAJERÍA / BUSCAR USUARIOS */
export function options_cpcMensajeriaUsuarios() {
  return ok({ headers: HEADERS, body: { ok: true } });
}

export async function get_cpcMensajeriaUsuarios(request) {
  try {
    const { memberId } = await cpcMsgSesionActual();
    const term = cpcMsgClean(request?.query?.q).toLowerCase();

    // Sin término de búsqueda no se devuelve ningún usuario.
    if (!term) {
      return ok({
        headers: HEADERS,
        body: {
          ok: true,
          users: []
        }
      });
    }

    const result = await wixData
      .query("CPC_Usuario")
      .eq("activo", true)
      .limit(1000)
      .find({ suppressAuth: true });

    const users = (result.items || [])
      .filter(
        (user) =>
          cpcMsgClean(user.memberId) &&
          cpcMsgClean(user.memberId) !== memberId
      )
      .filter((user) => {
        const nombre = cpcMsgNombreUsuario(user).toLowerCase();
        const email = cpcMsgClean(user.email).toLowerCase();

        // Sólo coincidencia completa de nombre o correo.
        return nombre === term || email === term;
      })
      .slice(0, 1)
      .map((user) => ({
        _id: user._id,
        memberId: user.memberId || "",
        nombreCompleto: cpcMsgNombreUsuario(user),
        email: user.email || ""
      }));

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        users
      }
    });
  } catch (error) {
    return cpcMsgErrorResponse(error);
  }
}

/* CPC MENSAJERÍA / CREAR-ABRIR CONVERSACIÓN DIRECTA */
export function options_cpcMensajeriaCrearConversacion() {
  return ok({ headers: HEADERS, body: { ok: true } });
}

export async function post_cpcMensajeriaCrearConversacion(request) {
  try {
    const { user } = await cpcMsgSesionActual();
    const body = await request.body.json();
    const targetMemberId = cpcMsgClean(body?.targetMemberId);

    if (!targetMemberId) {
      throw new Error("Selecciona un usuario.");
    }

    const target = await cpcMsgUsuarioPorMemberId(targetMemberId);

    if (!target || target.activo !== true) {
      throw new Error("El usuario seleccionado no está disponible.");
    }

    const conversation = await cpcMsgEnsureDirectConversation(user, target);

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        conversationId: conversation.conversationId,
        tipoConversacion: conversation.tipoConversacion
      }
    });
  } catch (error) {
    return cpcMsgErrorResponse(error);
  }
}

/* CPC MENSAJERÍA / ADMINISTRACIÓN */
export function options_cpcMensajeriaAdministracion() {
  return ok({ headers: HEADERS, body: { ok: true } });
}

export async function post_cpcMensajeriaAdministracion() {
  try {
    const { user } = await cpcMsgSesionActual();
    const conversation = await cpcMsgEnsureAdminConversation(user);

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        conversationId: conversation.conversationId,
        tipoConversacion: conversation.tipoConversacion
      }
    });
  } catch (error) {
    return cpcMsgErrorResponse(error);
  }
}

/* CPC MENSAJERÍA / MENSAJES */
export function options_cpcMensajeriaMensajes() {
  return ok({ headers: HEADERS, body: { ok: true } });
}

export async function get_cpcMensajeriaMensajes(request) {
  try {
    const { memberId } = await cpcMsgSesionActual();
    const conversationId = cpcMsgClean(
      request?.query?.conversationId
    );

    const conversation = await cpcMsgConversacionPorCodigo(
      conversationId
    );

    if (
      !conversation ||
      !cpcMsgEsParticipante(conversation, memberId)
    ) {
      throw new Error("La conversación no está disponible.");
    }

    const result = await wixData
      .query("CPC_Mensajes")
      .eq("conversationId", conversationId)
      .limit(1000)
      .find({ suppressAuth: true });

    const messages = (result.items || [])
      .filter((message) => message.activo === true)
      .sort(
        (a, b) =>
          new Date(a.fechaEnvio || 0).getTime() -
          new Date(b.fechaEnvio || 0).getTime()
      )
      .slice(-200)
      .map((message) => ({
        _id: message._id,
        codigoMensaje: message.codigoMensaje || "",
        conversationId: message.conversationId || "",
        remitenteId: message.remitenteId || "",
        remitenteNombreVisible:
          message.remitenteNombreVisible || "",
        remitenteAvatar: message.remitenteAvatar || "",
        destinatarioTipo: message.destinatarioTipo || "",
        destinatarioId: message.destinatarioId || "",
        mensaje: message.mensaje || "",
        tipoMensaje: message.tipoMensaje || "",
        fechaEnvio: message.fechaEnvio || "",
        leido: message.leido === true,
        fechaLectura: message.fechaLectura || "",
        permiteRespuesta:
          message.permiteRespuesta !== false,
        eventoOrigen: message.eventoOrigen || "",
        enlaceDestino: message.enlaceDestino || ""
      }));

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        conversation:
          await cpcMsgVistaConversacion(
            conversation,
            memberId
          ),
        messages
      }
    });
  } catch (error) {
    return cpcMsgErrorResponse(error);
  }
}

/* CPC MENSAJERÍA / ENVIAR */
export function options_cpcMensajeriaEnviar() {
  return ok({ headers: HEADERS, body: { ok: true } });
}

export async function post_cpcMensajeriaEnviar(request) {
  try {
    const { memberId, user } = await cpcMsgSesionActual();
    const body = await request.body.json();

    const conversation = await cpcMsgConversacionPorCodigo(
      body?.conversationId
    );

    if (!conversation || !cpcMsgEsParticipante(conversation, memberId)) {
      throw new Error("La conversación no está disponible.");
    }

    if (!cpcMsgPermiteRespuesta(conversation)) {
      throw new Error("Esta conversación es únicamente informativa.");
    }

    const type = cpcMsgClean(
      conversation.tipoConversacion
    ).toUpperCase();

    let destinatarioTipo = "";
    let destinatarioId = "";

    if (type === "USUARIO") {
      destinatarioTipo = "USUARIO";
      destinatarioId =
        cpcMsgClean(conversation.usuario1MemberId) === memberId
          ? cpcMsgClean(conversation.usuario2MemberId)
          : cpcMsgClean(conversation.usuario1MemberId);
    } else if (type === "ADMINISTRACION") {
      destinatarioTipo = "ADMINISTRACION";
      destinatarioId = "ADMINISTRACION";
    } else {
      throw new Error("Este tipo de conversación no admite mensajes.");
    }

    const saved = await cpcMsgInsertar({
      conversation,
      remitenteId: memberId,
      remitenteNombreVisible: cpcMsgNombreUsuario(user),
      destinatarioTipo,
      destinatarioId,
      mensaje: body?.mensaje,
      tipoMensaje: "DIRECTO",
      permiteRespuesta: true
    });

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        _id: saved._id,
        codigoMensaje: saved.codigoMensaje,
        conversationId: conversation.conversationId
      }
    });
  } catch (error) {
    return cpcMsgErrorResponse(error);
  }
}

/* CPC MENSAJERÍA / MARCAR LEÍDA */
export function options_cpcMensajeriaMarcarLeida() {
  return ok({ headers: HEADERS, body: { ok: true } });
}

export async function post_cpcMensajeriaMarcarLeida(request) {
  try {
    const { memberId } = await cpcMsgSesionActual();
    const body = await request.body.json();

    const conversation = await cpcMsgConversacionPorCodigo(
      body?.conversationId
    );

    if (!conversation || !cpcMsgEsParticipante(conversation, memberId)) {
      throw new Error("La conversación no está disponible.");
    }

    const updated = await cpcMsgMarcarLeidos(
      conversation.conversationId,
      memberId
    );

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        updated
      }
    });
  } catch (error) {
    return cpcMsgErrorResponse(error);
  }
}

/* CPC MENSAJERÍA / PENDIENTES */
export function options_cpcMensajeriaPendientes() {
  return ok({ headers: HEADERS, body: { ok: true } });
}

export async function get_cpcMensajeriaPendientes() {
  try {
    const { memberId } = await cpcMsgSesionActual();

    const conversationsRes = await wixData
      .query("CPC_Conversaciones")
      .eq("activo", true)
      .limit(1000)
      .find({ suppressAuth: true });

    let total = 0;

    for (const conversation of conversationsRes.items || []) {
      if (!cpcMsgEsParticipante(conversation, memberId)) continue;
      total += await cpcMsgNoLeidos(
        conversation.conversationId,
        memberId
      );
    }

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        total
      }
    });
  } catch (error) {
    return cpcMsgErrorResponse(error);
  }
}

/* =========================================================
   QRO TV DIGITAL / URL COMPARTIBLE CON IMAGEN PREVIA
   GET /_functions/tvdShare?img=&t=&d=
   v1.0.0

   - No usa colección CMS.
   - La captura fija vive en Wix Media.
   - Facebook / WhatsApp / X / LinkedIn pueden leer
     metadatos Open Graph de esta respuesta HTML.
   - El visitante humano es enviado al monitor público.
   ========================================================= */

const QTD_SHARE_MONITOR_URL = 'https://qrotv.scad.mx/?monitor=1';
const QTD_SHARE_BASE_URL = 'https://www.scad.mx/_functions/tvdShare';
const QTD_SHARE_TITULO_DEFAULT = 'TV Digital INTERNET · En vivo';
const QTD_SHARE_DESCRIPCION_DEFAULT = 'Sigue nuestra transmisión en vivo.';

function qtdShareEscaparHtml(valor = '') {
  return String(valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function qtdShareLimitar(valor = '', maximo = 500) {
  return String(valor || '').trim().slice(0, maximo);
}

function qtdShareImagenWixValida(valor = '') {
  try {
    const url = new URL(String(valor || '').trim());
    const host = url.hostname.toLowerCase();

    if (
      url.protocol !== 'https:' ||
      !(
        host === 'static.wixstatic.com' ||
        host.endsWith('.wixstatic.com')
      )
    ) {
      return '';
    }

    return url.toString();
  } catch (_) {
    return '';
  }
}

function qtdShareCanonical({ imagen, titulo, descripcion }) {
  const params = new URLSearchParams();

  if (imagen) params.set('img', imagen);
  if (titulo) params.set('t', titulo);
  if (descripcion) params.set('d', descripcion);

  const query = params.toString();

  return query
    ? `${QTD_SHARE_BASE_URL}?${query}`
    : QTD_SHARE_BASE_URL;
}

export function get_tvdShare(request) {
  const query = request?.query || {};

  const imagen = qtdShareImagenWixValida(query.img || '');

  const titulo = qtdShareLimitar(
    query.t || QTD_SHARE_TITULO_DEFAULT,
    180
  ) || QTD_SHARE_TITULO_DEFAULT;

  const descripcion = qtdShareLimitar(
    query.d || QTD_SHARE_DESCRIPCION_DEFAULT,
    500
  ) || QTD_SHARE_DESCRIPCION_DEFAULT;

  const canonical = qtdShareCanonical({
    imagen,
    titulo,
    descripcion
  });

  const tituloHtml = qtdShareEscaparHtml(titulo);
  const descripcionHtml = qtdShareEscaparHtml(descripcion);
  const canonicalHtml = qtdShareEscaparHtml(canonical);
  const imagenHtml = qtdShareEscaparHtml(imagen);
  const monitorHtml = qtdShareEscaparHtml(QTD_SHARE_MONITOR_URL);

  const metadatosImagen = imagen
    ? `
  <meta property="og:image" content="${imagenHtml}">
  <meta property="og:image:secure_url" content="${imagenHtml}">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="1280">
  <meta property="og:image:height" content="720">
  <meta name="twitter:image" content="${imagenHtml}">`
    : '';

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">

  <title>${tituloHtml}</title>
  <meta name="description" content="${descripcionHtml}">
  <link rel="canonical" href="${canonicalHtml}">

  <meta property="og:type" content="website">
  <meta property="og:locale" content="es_MX">
  <meta property="og:site_name" content="TV Digital INTERNET">
  <meta property="og:title" content="${tituloHtml}">
  <meta property="og:description" content="${descripcionHtml}">
  <meta property="og:url" content="${canonicalHtml}">
  ${metadatosImagen}

  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${tituloHtml}">
  <meta name="twitter:description" content="${descripcionHtml}">

  <script>
    window.location.replace(${JSON.stringify(QTD_SHARE_MONITOR_URL)});
  </script>
</head>

<body style="margin:0;background:#0b0c0e;color:#fff;font-family:system-ui,-apple-system,Segoe UI,sans-serif">
  <main style="min-height:100vh;display:grid;place-items:center;padding:24px;text-align:center">
    <div>
      <strong>${tituloHtml}</strong>
      <p>${descripcionHtml}</p>
      <a href="${monitorHtml}" style="color:#fff">Abrir transmisión</a>
    </div>
  </main>

  <noscript>
    <meta http-equiv="refresh" content="0;url=${monitorHtml}">
  </noscript>
</body>
</html>`;

  return response({
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300'
    },
    body: html
  });
}

/* =========================================================
   SCaD MENSAJERÍA / MNS / PUENTE HTTP
   POST /_functions/mnsBridge
   Versión: 0.1.4

   - Reutiliza la identidad autenticada de Wix.
   - El cliente NO envía memberId como identidad de autorización.
   - APP + EO siguen siendo validados por mnsCore.web.js.
   - Sólo expone acciones MNS expresamente permitidas.
   ========================================================= */

function mnsRequestOrigin(request) {
  return String(
    request?.headers?.origin ||
    request?.headers?.Origin ||
    ''
  ).trim();
}

async function mnsResolveAppRequest(request, payload = {}) {
  const requestedAppId = String(payload?.appId || '').trim();
  const mnsKey = String(payload?.mnsKey || '').trim();

  let app = null;

  if (requestedAppId) {
    app = await wixData.get(
      'MNS_Apps',
      requestedAppId,
      { suppressAuth: true }
    );
  } else if (mnsKey) {
    const result = await wixData
      .query('MNS_Apps')
      .eq('appKey', mnsKey)
      .limit(1)
      .find({ suppressAuth: true });

    app = result.items?.[0] || null;
  } else {
    throw new Error('Falta identificar la APP MNS.');
  }

  if (!app || app.activo === false) {
    throw new Error('APP MNS inexistente o inactiva.');
  }

  const appId = String(app._id || '').trim();
  const appCode = String(app.nombre || '').trim().toUpperCase();
  const mode = String(app.modoEO || 'MULTIEMPRESA').trim().toUpperCase();

  if (!appCode) {
    throw new Error('La APP MNS no tiene clave SYS utilizable.');
  }

  let eoId = String(payload?.eoId || '').trim();
  let eo = null;

  if (mode === 'UNIEMPRESA') {
    /*
     * Se conserva la resolución UNIEMPRESA vigente.
     */
    eoId =
      typeof app.eoPredeterminado === 'string'
        ? app.eoPredeterminado
        : String(app.eoPredeterminado?._id || '').trim();

    if (!eoId) {
      throw new Error('Falta identificar el Ente Operador MNS.');
    }

    eo = await wixData.get(
      'MNS_EntesOperadores',
      eoId,
      { suppressAuth: true }
    );

    if (!eo || eo.activo === false) {
      throw new Error('Ente Operador MNS inexistente o inactivo.');
    }

    const eoAppId =
      typeof eo.app === 'string'
        ? eo.app
        : String(eo.app?._id || '').trim();

    if (eoAppId !== appId) {
      throw new Error('El Ente Operador no pertenece a la APP MNS.');
    }
  } else if (mode === 'MULTIEMPRESA') {
    /*
     * MULTIEMPRESA normalizado:
     * la APP entrega codigoEO y la EO se resuelve exclusivamente en SCaD_EO.
     */
    const eoKey = String(
      payload?.eoKey || payload?.codigoEO || ''
    ).trim().toUpperCase();

    if (!eoKey) {
      throw new Error('Falta identificar el Ente Operador MNS.');
    }

    const eoResult = await wixData
      .query('SCaD_EO')
      .eq('app', appCode)
      .eq('codigoEO', eoKey)
      .limit(2)
      .find({ suppressAuth: true });

    if ((eoResult.items || []).length > 1) {
      throw new Error(
        `Existe más de una SCaD_EO para ${appCode} / ${eoKey}.`
      );
    }

    eo = eoResult.items?.[0] || null;

    if (!eo || eo.activo !== true) {
      throw new Error(
        'Empresa Operadora SYS inexistente o inactiva.'
      );
    }

    eoId = String(eo._id || '').trim();

    if (!String(eo.codigoContexto || '').trim()) {
      throw new Error(
        'SCaD_EO no tiene código de contexto.'
      );
    }
  } else {
    throw new Error(`Modo EO MNS no soportado: ${mode}.`);
  }

  return {
    app,
    eo,
    appId,
    eoId,
    appCode,
    mode,
    origin: mnsRequestOrigin(request)
  };
}

async function mnsEnsureSourceUser(context, payload = {}) {
  const requestedMemberId = String(
    payload?.memberId || ''
  ).trim();

  let sessionMemberId = '';

  try {
    const response = await members.getCurrentMember();
    sessionMemberId = String(
      response?.member?._id || ''
    ).trim();
  } catch (_) {
    sessionMemberId = '';
  }

  if (
    sessionMemberId &&
    requestedMemberId &&
    sessionMemberId !== requestedMemberId
  ) {
    throw new Error(
      'La identidad MNS no coincide con la sesión activa.'
    );
  }

  const memberId =
    sessionMemberId || requestedMemberId;

  if (!memberId) {
    throw new Error(
      'Debes iniciar sesión en la APP para usar Mensajería.'
    );
  }

  if (context.mode !== 'MULTIEMPRESA') {
    /*
     * UNIEMPRESA conserva su autenticación Wix vigente.
     */
    if (!sessionMemberId) {
      throw new Error(
        'Debes iniciar sesión para usar Mensajería.'
      );
    }

    return memberId;
  }

  const eoContext = String(
    context?.eo?.codigoContexto || ''
  ).trim();

  if (!eoContext) {
    throw new Error(
      'SCaD_EO no tiene código de contexto.'
    );
  }

const sysContext = await scadGetPwaContext({
  app: context.appCode,
  memberId,
  enteOperador: eoContext,
  authToken: String(payload?.__authToken || "")
});

if (!sysContext?.ok) {
  throw new Error(
    sysContext?.mensaje ||
    'No fue posible resolver el contexto SYS para MNS.'
  );
}

return memberId;
}

const MNS_HTTP_ACTIONS = Object.freeze({
  mnsInit,
  mnsGetDirectory,
  mnsGetInbox,
  mnsOpenDirect,
  mnsOpenAdmin,
  mnsOpenSystem,
  mnsOpenRole,
  mnsGetMessages,
  mnsSendMessage,
  mnsMarkConversationRead,
  mnsSearchUserExact
});

export async function options_mnsBridge(request) {
  const origin = mnsRequestOrigin(request);

  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Credentials": "true",
    "Cache-Control": "no-store"
  };

  try {
    if (!origin) {
      return forbidden({
        headers,
        body: {
          ok: false,
          error: "Origen MNS no identificado."
        }
      });
    }

    const r = await wixData
      .query("MNS_Apps")
      .eq("origen", origin)
      .eq("activo", true)
      .limit(1)
      .find({ suppressAuth: true });

    if (!r.items.length) {
      return forbidden({
        headers,
        body: {
          ok: false,
          error: "Origen no autorizado para MNS."
        }
      });
    }

    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";

    return ok({
      headers,
      body: {
        ok: true
      }
    });

  } catch (error) {
    console.error("SCaD MNS / OPTIONS error:", error);

    return serverError({
      headers,
      body: {
        ok: false,
        error: "Error validando origen MNS."
      }
    });
  }
}

export async function post_mnsBridge(request) {
  const origin = mnsRequestOrigin(request);

const headers = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Credentials": "true",
  "Cache-Control": "no-store"
};

if (origin) {
  const originCheck = await wixData
    .query("MNS_Apps")
    .eq("origen", origin)
    .eq("activo", true)
    .limit(1)
    .find({ suppressAuth: true });

  if (originCheck.items.length) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
}

  try {
    const body = await request.body.json();

    const action = String(body?.action || "").trim();

    const payload =
      body?.payload && typeof body.payload === "object"
        ? body.payload
        : {};

    if (
      !action ||
      !Object.prototype.hasOwnProperty.call(MNS_HTTP_ACTIONS, action)
    ) {
      return badRequest({
        headers,
        body: {
          ok: false,
          error: "Acción MNS no permitida."
        }
      });
    }

    const context = await mnsResolveAppRequest(request, payload);



    const allowedOrigin = String(context?.app?.origen || "").trim();

    if (!origin || !allowedOrigin || origin !== allowedOrigin) {
      return forbidden({
        headers,
        body: {
          ok: false,
          error: "Origen no autorizado para esta APP MNS."
        }
      });
    }

    headers["Access-Control-Allow-Origin"] = allowedOrigin;
    headers["Vary"] = "Origin";

    // Token SYS (paso 3c): para NEXUS la identidad sale del token, no de payload.memberId.
    // Las demás apps MNS conservan su mecanismo actual (pendiente de migrar).
    if (context.appCode === "NEXUS") {
      const auth = await nexusAuth(request, { headers, app: "NEXUS" });
      if (!auth.ok) return auth.response;
      payload.memberId = auth.memberId;
      payload.__authToken = auth.token;
    }

const sourceMemberId =
  await mnsEnsureSourceUser(context, payload);

// Identidad firmada para mnsCore (vigencia 2 min); el memberId en texto ya no se acepta.
const { __authToken: _omitAuthToken, ...payloadSinToken } = payload;
const bridgeFirmado = await signNexusToken({
  memberId: sourceMemberId,
  app: "MNS",
  eo: context.appCode,
  ttlSec: 120
});

const resolvedPayload = {
  ...payloadSinToken,
  appId: context.appId,
  eoId: context.eoId,
  __mnsBridgeToken: bridgeFirmado.token
};

const result =
  await MNS_HTTP_ACTIONS[action](resolvedPayload);

    if (result?.ok === false) {
      return badRequest({
        headers,
        body: {
          ok: false,
          error:
            result.message ||
            result.error ||
            "No fue posible completar la operación."
        }
      });
    }

    return ok({
      headers,
      body: {
        ok: true,
        data: result
      }
    });

  } catch (error) {
    console.error("SCaD MNS / mnsBridge error:", error);

    const message = String(
      error?.message || "Error interno MNS."
    );

    const denied =
      /no autorizado|sesión|inicia sesión|no pertenece|inactivo|acceso|origen/i
        .test(message);

    if (denied) {
      return forbidden({
        headers,
        body: {
          ok: false,
          error: message
        }
      });
    }

    return serverError({
      headers,
      body: {
        ok: false,
        error: message
      }
    });
  }
}

export function options_comPwaContext() {
  return response({
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "https://comunidad.scad.mx",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, Cache-Control",
      "Access-Control-Max-Age": "86400"
    },
    body: ""
  });
}

export async function get_comPwaContext(request) {
  try {
    const memberId = String(
      request?.query?.memberId || ""
    ).trim();

    if (!memberId) {
      return forbidden({
        headers: HEADERS,
        body: {
          ok: false,
          code: "NO_MEMBER_ID",
          mensaje: "Falta memberId."
        }
      });
    }

    const member =
      await elevatedGetMember(memberId);

    if (!member?._id) {
      return forbidden({
        headers: HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

    const result =
      await scadGetPwaContext({
        app: "COM",
        memberId
      });

    if (!result?.ok) {
      return forbidden({
        headers: HEADERS,
        body: result
      });
    }

    return ok({
      headers: HEADERS,
      body: result
    });

  } catch (error) {
    console.error(
      "SCaD Comunidad / comPwaContext:",
      error
    );

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        code: "PWA_CONTEXT_ERROR",
        mensaje:
          error?.message ||
          String(error)
      }
    });
  }
}

// =====================================================
// CPC PWA · CONTEXTO OPERATIVO / TV CAPACITACIÓN
// Agregar a backend/http-functions.js actual.
// Requiere que ya exista:
//   import { scadGetPwaContext } from "backend/sys.web";
//   const elevatedGetMember = elevate(members.getMember);
// =====================================================

export function options_cpcPwaContext() {
  return response({
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "https://cpc.scad.mx",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "X-CPC-Session, Authorization, Content-Type, Cache-Control",
      "Access-Control-Max-Age": "86400"
    },
    body: ""
  });
}

// =====================================================
// CPC PWA · CONTEXTO OPERATIVO / TV CAPACITACIÓN · v1.1.0
// v1.1.0: con ?primeraEntrada=1 o ?perfil=1 el contexto incluye el perfil SYS
//         del usuario (usuario.avatar, usuario.nombreVisibleSys, usuario.telefono),
//         leído de SCaD_USR. Las consultas de la TV no lo piden.
// v1.0.0: identidad sólo por X-CPC-Session; primera entrada sólo con
//         ?primeraEntrada=1.
// =====================================================

export async function get_cpcPwaContext(request) {
  const CPC_HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "https://cpc.scad.mx",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "X-CPC-Session, Authorization, Content-Type, Cache-Control"
  };

  try {
    const headers = request?.headers || {};
    const sessionToken = String(
      headers["x-cpc-session"] || headers["X-CPC-Session"] || ""
    ).trim();

    if (!sessionToken) {
      return forbidden({
        headers: CPC_HEADERS,
        body: {
          ok: false,
          code: "AUTH_REQUIRED",
          mensaje: "Inicia sesión para continuar."
        }
      });
    }

    // Identidad verificada contra Wix.
    const verificacion = await cpcVerificarSesionApp(sessionToken);
    if (!verificacion.ok) {
      return forbidden({
        headers: CPC_HEADERS,
        body: {
          ok: false,
          code: verificacion.code || "AUTH_REQUIRED",
          mensaje: verificacion.mensaje || "Sesión no válida."
        }
      });
    }

    const memberId = verificacion.memberId;
    const pideEntrada = String(request?.query?.primeraEntrada || "") === "1";
    const pidePerfil = pideEntrada || String(request?.query?.perfil || "") === "1";
    let primeraEntrada = null;

    // Único disparador: el arranque de sesión de la app.
    if (pideEntrada) {
      try {
        primeraEntrada = await cpcPrimeraEntrada({
          memberId,
          email: verificacion.email
        });
      } catch (error) {
        console.error("CPC / cpcPwaContext · primera entrada:", error);
        primeraEntrada = { ok: false, mensaje: "No fue posible procesar la primera entrada." };
      }
    }

    const member = await elevatedGetMember(memberId);
    if (!member?._id) {
      return forbidden({
        headers: CPC_HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

    const result = await scadGetPwaContext({
      app: "CPC",
      memberId
    });

    if (!result?.ok) {
      return forbidden({
        headers: CPC_HEADERS,
        body: {
          ...result,
          primeraEntrada
        }
      });
    }

    // Perfil SYS (el avatar vive sólo en SCaD_USR).
    let usuario = result.usuario;
    if (pidePerfil) {
      try {
        const perfil = await sysPerfilParaMostrar({ memberId, app: "CPC" });
        usuario = {
          ...(result.usuario || {}),
          avatar: perfil.avatarUrl || "",
          nombreVisibleSys: perfil.nombreVisible || "",
          telefono: perfil.telefono || ""
        };
      } catch (error) {
        console.error("CPC / cpcPwaContext · perfil:", error);
      }
    }

    let miPersonal = false;
    try {
      miPersonal = !!(await cpcClienteDeEnlace(memberId));
    } catch (error) {
      console.error("CPC / cpcPwaContext · miPersonal:", error);
    }

    return ok({
      headers: CPC_HEADERS,
      body: {
        ...result,
        usuario,
        primeraEntrada,
        miPersonal
      }
    });
  } catch (error) {
    console.error(
      "CPC / cpcPwaContext:",
      error
    );
    return serverError({
      headers: CPC_HEADERS,
      body: {
        ok: false,
        code: "PWA_CONTEXT_ERROR",
        mensaje:
          error?.message ||
          String(error)
      }
    });
  }
}

// =====================================================
// CPC PWA · PERFIL (nombre visible, teléfono, avatar) · v0.1.0
// Misma regla de guardado que post_sysPwaProfile (Nexus), con la identidad
// de la app CPC (X-CPC-Session). Guarda sólo en SCaD_USR (app CPC).
// =====================================================

export function options_cpcPwaProfile() {
  return response({
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "https://cpc.scad.mx",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "X-CPC-Session, Content-Type",
      "Access-Control-Max-Age": "86400"
    },
    body: ""
  });
}

export async function post_cpcPwaProfile(request) {
  const CPC_HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "https://cpc.scad.mx",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "X-CPC-Session, Content-Type"
  };

  try {
    const headers = request?.headers || {};
    const sessionToken = String(
      headers["x-cpc-session"] || headers["X-CPC-Session"] || ""
    ).trim();
    if (!sessionToken) {
      return forbidden({
        headers: CPC_HEADERS,
        body: { ok: false, code: "AUTH_REQUIRED", mensaje: "Inicia sesión para continuar." }
      });
    }

    const verificacion = await cpcVerificarSesionApp(sessionToken);
    if (!verificacion.ok) {
      return forbidden({
        headers: CPC_HEADERS,
        body: { ok: false, code: verificacion.code || "AUTH_REQUIRED", mensaje: verificacion.mensaje || "Sesión no válida." }
      });
    }

    const body = await request.body.json().catch(() => ({}));
    const has = (k) => Object.prototype.hasOwnProperty.call(body || {}, k);

    const resultado = await sysActualizarPerfil({
      memberId: verificacion.memberId,
      app: "CPC",
      nombreVisible: has("nombreVisible") ? body.nombreVisible : undefined,
      telefono: has("telefono") ? body.telefono : undefined,
      foto: body?.foto || null
    });

    if (!resultado.ok) {
      return badRequest({
        headers: CPC_HEADERS,
        body: { ok: false, mensaje: resultado.mensaje || "No fue posible actualizar el perfil." }
      });
    }

    return ok({
      headers: CPC_HEADERS,
      body: {
        ok: true,
        nombreVisible: resultado.nombreVisible,
        telefono: resultado.telefono,
        avatar: resultado.avatarUrl
      }
    });
  } catch (error) {
    console.error("CPC / cpcPwaProfile:", error);
    return serverError({
      headers: CPC_HEADERS,
      body: { ok: false, mensaje: "No fue posible actualizar el perfil." }
    });
  }
}

// =====================================================
// CPC PWA · CONSTANCIAS CPC DEL ALUMNO · v0.1.0
// GET /_functions/cpcPwaConstancia
//   sin parámetros            → lista de constancias VIGENTES del alumno
//   ?inscripcion=<id>         → datos de esa constancia para generar el PDF
// Identidad sólo por X-CPC-Session. Sólo responde inscripciones del propio
// alumno (CPC_Usuario.memberId = miembro en sesión). Los datos salen de la
// "fotografía" guardada en SYS_Constancias (motor SYS).
// =====================================================

const CPC_CONSTANCIA_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "https://cpc.scad.mx",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "X-CPC-Session, Content-Type, Cache-Control"
};

export function options_cpcPwaConstancia() {
  return response({
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "https://cpc.scad.mx",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "X-CPC-Session, Content-Type, Cache-Control",
      "Access-Control-Max-Age": "86400"
    },
    body: ""
  });
}

export async function get_cpcPwaConstancia(request) {
  const H = CPC_CONSTANCIA_HEADERS;
  const OPTS = { suppressAuth: true };
  const clean = (v) => String(v ?? "").trim();
  try {
    const headers = request?.headers || {};
    const sessionToken = clean(headers["x-cpc-session"] || headers["X-CPC-Session"]);
    if (!sessionToken) {
      return forbidden({ headers: H, body: { ok: false, code: "AUTH_REQUIRED", mensaje: "Inicia sesión para continuar." } });
    }
    const verificacion = await cpcVerificarSesionApp(sessionToken);
    if (!verificacion.ok) {
      return forbidden({ headers: H, body: { ok: false, code: verificacion.code || "AUTH_REQUIRED", mensaje: verificacion.mensaje || "Sesión no válida." } });
    }

    // Usuario CPC del miembro en sesión.
    const usuarios = await wixData.query("CPC_Usuario")
      .eq("memberId", clean(verificacion.memberId))
      .eq("activo", true)
      .limit(2)
      .find(OPTS);
    const usuario = usuarios.items?.length === 1 ? usuarios.items[0] : null;
    if (!usuario) {
      return ok({ headers: H, body: { ok: true, constancias: [] } });
    }

    const inscripcionId = clean(request?.query?.inscripcion);

    // Una constancia: sólo si la inscripción es del propio alumno.
    if (inscripcionId) {
      const ins = await wixData.get("CPC_Inscripciones", inscripcionId, OPTS).catch(() => null);
      if (!ins || clean(ins.usuario?._id || ins.usuario) !== clean(usuario._id) || ins.activo === false) {
        return notFound({ headers: H, body: { ok: false, code: "NOT_FOUND", mensaje: "Constancia no disponible." } });
      }
      const c = await sysConstanciaVigentePorOrigen({ app: "CPC", origenTipo: "CPC_INSCRIPCION", origenId: inscripcionId });
      if (!c) {
        return notFound({ headers: H, body: { ok: false, code: "NOT_FOUND", mensaje: "Este curso aún no tiene constancia vigente." } });
      }
      return ok({
        headers: H,
        body: {
          ok: true,
          documento: {
            folio: c.folio,
            codigoVerificacion: c.codigoVerificacion,
            fechaExpedicion: c.fechaExpedicion,
            datos: c.datos
          }
        }
      });
    }

    // Lista: inscripciones activas del alumno con folio CPC.
    const ins = await wixData.query("CPC_Inscripciones")
      .eq("usuario", clean(usuario._id))
      .eq("activo", true)
      .isNotEmpty("constanciaCpcFolio")
      .limit(100)
      .find(OPTS);
    const constancias = [];
    for (const item of ins.items || []) {
      const c = await sysConstanciaVigentePorOrigen({ app: "CPC", origenTipo: "CPC_INSCRIPCION", origenId: item._id });
      if (!c) continue;
      constancias.push({
        inscripcionId: item._id,
        folio: c.folio,
        fechaExpedicion: c.fechaExpedicion,
        cursoCodigo: clean(c.datos?.curso?.codigo),
        cursoNombre: clean(c.datos?.curso?.nombre),
        horas: c.datos?.curso?.horas || null
      });
    }
    constancias.sort((a, b) => new Date(b.fechaExpedicion).getTime() - new Date(a.fechaExpedicion).getTime());
    return ok({ headers: H, body: { ok: true, constancias } });
  } catch (error) {
    console.error("CPC / cpcPwaConstancia:", error);
    return serverError({ headers: H, body: { ok: false, code: "CONSTANCIA_ERROR", mensaje: "No fue posible consultar la constancia." } });
  }
}

// =====================================================
// NEXUS PWA · CONTEXTO OPERATIVO
// Versión: v0.2.2 · token SYS obligatorio + identidad firmada hacia módulos web + renovación de token
// =====================================================

export function options_nexusPwaContext() {
  return response({
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, Cache-Control",
      "Access-Control-Max-Age": "86400"
    },
    body: ""
  });
}

export async function get_nexusPwaContext(request) {
  const NEXUS_HEADERS = {
    ...HEADERS,
    "Access-Control-Allow-Origin": "https://nexus.scad.mx"
  };

  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const memberId = auth.memberId;

    const enteOperador = auth.eo;

    if (!memberId) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "NO_MEMBER_ID",
          mensaje: "Falta memberId."
        }
      });
    }

    const member = await elevatedGetMember(memberId);

    if (!member?._id) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

      const result = await scadGetPwaContext({
        authToken: auth.token,
        app: "NEXUS",
        memberId,
        enteOperador
      });

    if (!result?.ok) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: result
      });
    }

      return ok({
        headers: NEXUS_HEADERS,
        body: {
        ...result,
        slug: String(member?.profile?.slug || "").trim()
  }
});

  } catch (error) {
    console.error("[NEXUS_PWA_CONTEXT]", error);

    return serverError({
      headers: NEXUS_HEADERS,
      body: {
        ok: false,
        code: "PWA_CONTEXT_ERROR",
        mensaje:
          error?.message ||
          String(error)
      }
    });
  }
}

// =====================================================
// NEXUS PWA · RENOVACIÓN SILENCIOSA DEL TOKEN · v0.2.2
// =====================================================
// La app conserva la sesión en el teléfono. Antes de que el token venza
// (o hasta 30 días después del login original) pide uno nuevo aquí.
// Se vuelve a validar que el usuario siga activo en su EO; si no, 401.
const NEXUS_SESSION_MAX_SEC = 30 * 24 * 60 * 60;

export function options_nexusTokenRefresh() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    },
    body: ""
  });
}

export async function post_nexusTokenRefresh(request) {
  const NEXUS_HEADERS = { ...HEADERS, "Access-Control-Allow-Origin": "https://nexus.scad.mx" };
  const denied = () => response({
    status: 401,
    headers: NEXUS_HEADERS,
    body: JSON.stringify({ ok: false, code: "AUTH_REQUIRED" })
  });

  try {
    const raw = String(request?.headers?.authorization || request?.headers?.Authorization || "");
    const m = /^Bearer\s+(.+)$/i.exec(raw.trim());
    if (!m) return denied();

    const v = await verifyNexusToken(m[1].trim(), { app: "NEXUS", allowExpiredSec: NEXUS_SESSION_MAX_SEC });
    if (!v.ok) return denied();

    const now = Math.floor(Date.now() / 1000);
    if (!v.auth || now - v.auth > NEXUS_SESSION_MAX_SEC) return denied();

    const firmado = await signNexusToken({ memberId: v.memberId, app: "NEXUS", eo: v.eo, authAt: v.auth });

    // El usuario debe seguir activo en la misma EO.
    const ctx = await scadGetPwaContext({
      app: "NEXUS",
      memberId: v.memberId,
      enteOperador: v.eo,
      authToken: firmado.token
    });
    if (!ctx?.ok) return denied();

    return ok({ headers: NEXUS_HEADERS, body: { ok: true, token: firmado.token, exp: firmado.exp } });
  } catch (error) {
    console.error("[NEXUS_TOKEN_REFRESH]", error);
    return serverError({ headers: NEXUS_HEADERS, body: { ok: false, code: "TOKEN_REFRESH_ERROR" } });
  }
}

// =====================================================
// NEXUS PWA · BITÁCORA OPERATIVA
// Versión: v0.2.0 · Local First Registro
// =====================================================

export function options_nexusBitacoraState() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Cache-Control, Authorization"
    },
    body: ""
  });
}

// Preflight para nexusCteState (necesario al enviar el token en Authorization)
export function options_nexusCteState() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Cache-Control, Authorization"
    },
    body: ""
  });
}

export async function get_nexusCteState(request) {
  const NEXUS_HEADERS = { ...HEADERS, "Access-Control-Allow-Origin": "https://nexus.scad.mx" };
  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const memberId = auth.memberId;
    const codigoEO = String(request?.query?.codigoEO || "").trim();

    if (!memberId || !codigoEO) {
      return badRequest({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "CTE_CONTEXT_REQUIRED",
          mensaje: "Faltan memberId o codigoEO."
        }
      });
    }

    const member = await elevatedGetMember(memberId);

    if (!member?._id) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

    const result = await sysCteGetState({ authToken: auth.token,
      app: "NEXUS",
      memberId,
      codigoEO
    });

    if (!result?.ok) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: result
      });
    }

    return ok({
      headers: NEXUS_HEADERS,
      body: result
    });
  } catch (error) {
    console.error("[NEXUS_CTE_STATE]", error);

    return serverError({
      headers: NEXUS_HEADERS,
      body: {
        ok: false,
        code: "CTE_STATE_ERROR",
        mensaje: error?.message || "No fue posible cargar Atención al Cliente."
      }
    });
  }
}

export function options_nexusCteEvent() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    },
    body: ""
  });
}

export async function post_nexusCteEvent(request) {
  const NEXUS_HEADERS = { ...HEADERS, "Access-Control-Allow-Origin": "https://nexus.scad.mx" };

  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const body = await request.body.json();
    const memberId = auth.memberId;
    const codigoEO = String(body?.codigoEO || "").trim();

    if (!memberId || !codigoEO) {
      return badRequest({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "CTE_CONTEXT_REQUIRED",
          mensaje: "Faltan memberId o codigoEO."
        }
      });
    }

    const member = await elevatedGetMember(memberId);

    if (!member?._id) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

    const result = await sysCteRegisterEvent({ authToken: auth.token,
      app: "NEXUS",
      memberId,
      codigoEO,
      evento: body?.evento || {}
    });

    if (!result?.ok) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: result
      });
    }

    return ok({
      headers: NEXUS_HEADERS,
      body: result
    });
  } catch (error) {
    console.error("[NEXUS_CTE_EVENT]", error);

    return serverError({
      headers: NEXUS_HEADERS,
      body: {
        ok: false,
        code: "CTE_EVENT_ERROR",
        mensaje: error?.message || "No fue posible registrar el ticket."
      }
    });
  }
}

export async function get_nexusBitacoraState(request) {
  const NEXUS_HEADERS = {
    ...HEADERS,
    "Access-Control-Allow-Origin": "https://nexus.scad.mx"
  };

  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const memberId = auth.memberId;

    const codigoEO = String(
      request?.query?.codigoEO || ""
    ).trim();

    if (!memberId || !codigoEO) {
      return badRequest({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "BIT_CONTEXT_REQUIRED",
          mensaje: "Faltan memberId o codigoEO."
        }
      });
    }

    const member = await elevatedGetMember(memberId);

    if (!member?._id) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

    const result = await sysBitacoraGetAppState({ authToken: auth.token,
      app: "NEXUS",
      memberId,
      codigoEO
    });

    if (!result?.ok) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: result
      });
    }

    return ok({
      headers: NEXUS_HEADERS,
      body: result
    });

  } catch (error) {
    console.error("[NEXUS_BITACORA_STATE]", error);

    return serverError({
      headers: NEXUS_HEADERS,
      body: {
        ok: false,
        code: "BITACORA_STATE_ERROR",
        mensaje:
          error?.message ||
          "No fue posible cargar Bitácora."
      }
    });
  }
}

export function options_nexusBitacoraEvent() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    },
    body: ""
  });
}

export async function post_nexusBitacoraEvent(request) {
  const NEXUS_HEADERS = {
    ...HEADERS,
    "Access-Control-Allow-Origin": "https://nexus.scad.mx"
  };

  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const body = await request.body.json();

    const memberId = auth.memberId;

    const codigoEO = String(
      body?.codigoEO || ""
    ).trim();

    if (!memberId || !codigoEO) {
      return badRequest({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "BIT_CONTEXT_REQUIRED",
          mensaje: "Faltan memberId o codigoEO."
        }
      });
    }

    const member = await elevatedGetMember(memberId);

    if (!member?._id) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

    const result = await sysBitacoraRegisterEvent({ authToken: auth.token,
      app: "NEXUS",
      memberId,
      codigoEO,
      evento: body?.evento || {}
    });

    return ok({
      headers: NEXUS_HEADERS,
      body: result
    });

  } catch (error) {
    console.error("[NEXUS_BITACORA_EVENT]", error);

    return serverError({
      headers: NEXUS_HEADERS,
      body: {
        ok: false,
        code: "BITACORA_EVENT_ERROR",
        mensaje:
          error?.message ||
          "No fue posible registrar el evento."
      }
    });
  }
}

export function options_nexusBitacoraEvidencePrepare() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    },
    body: ""
  });
}

export async function post_nexusBitacoraEvidencePrepare(request) {
  const NEXUS_HEADERS = { ...HEADERS, "Access-Control-Allow-Origin": "https://nexus.scad.mx" };
  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const body = await request.body.json();
    const memberId = auth.memberId;
    const codigoEO = String(body?.codigoEO || "").trim();
    if (!memberId || !codigoEO) return badRequest({ headers: NEXUS_HEADERS, body: { ok: false, code: "BIT_CONTEXT_REQUIRED", mensaje: "Faltan memberId o codigoEO." } });
    const member = await elevatedGetMember(memberId);
    if (!member?._id) return forbidden({ headers: NEXUS_HEADERS, body: { ok: false, code: "MEMBER_NOT_FOUND", mensaje: "Miembro Wix no válido." } });

    const result = await sysBitacoraPrepareEvidenceUpload({ authToken: auth.token,
      app: "NEXUS", memberId, codigoEO,
      localId: body?.localId, evidenceId: body?.evidenceId,
      fileName: body?.fileName, mimeType: body?.mimeType, size: body?.size
    });
    return ok({ headers: NEXUS_HEADERS, body: result });
  } catch (error) {
    console.error("[NEXUS_BITACORA_EVIDENCE_PREPARE]", error);
    return serverError({ headers: NEXUS_HEADERS, body: { ok: false, code: "BIT_EVIDENCE_PREPARE_ERROR", mensaje: error?.message || "No fue posible preparar la evidencia." } });
  }
}

export function options_nexusBitacoraEvidenceFinalize() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    },
    body: ""
  });
}

export async function post_nexusBitacoraEvidenceFinalize(request) {
  const NEXUS_HEADERS = { ...HEADERS, "Access-Control-Allow-Origin": "https://nexus.scad.mx" };
  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const body = await request.body.json();
    const memberId = auth.memberId;
    const codigoEO = String(body?.codigoEO || "").trim();
    if (!memberId || !codigoEO) return badRequest({ headers: NEXUS_HEADERS, body: { ok: false, code: "BIT_CONTEXT_REQUIRED", mensaje: "Faltan memberId o codigoEO." } });
    const member = await elevatedGetMember(memberId);
    if (!member?._id) return forbidden({ headers: NEXUS_HEADERS, body: { ok: false, code: "MEMBER_NOT_FOUND", mensaje: "Miembro Wix no válido." } });

    const result = await sysBitacoraFinalizeEvidence({ authToken: auth.token,
      app: "NEXUS", memberId, codigoEO,
      localId: body?.localId, evidenceId: body?.evidenceId,
      fileName: body?.fileName, mimeType: body?.mimeType, upload: body?.upload
    });
    return ok({ headers: NEXUS_HEADERS, body: result });
  } catch (error) {
    console.error("[NEXUS_BITACORA_EVIDENCE_FINALIZE]", error);
    return serverError({ headers: NEXUS_HEADERS, body: { ok: false, code: "BIT_EVIDENCE_FINALIZE_ERROR", mensaje: error?.message || "No fue posible vincular la evidencia." } });
  }
}

export function options_nexusBitacoraFollowup() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    },
    body: ""
  });
}

export async function post_nexusBitacoraFollowup(request) {
  const NEXUS_HEADERS = {
    ...HEADERS,
    "Access-Control-Allow-Origin": "https://nexus.scad.mx"
  };

  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const body = await request.body.json();

    const memberId = auth.memberId;

    const codigoEO = String(
      body?.codigoEO || ""
    ).trim();

    const eventoId = String(
      body?.eventoId || ""
    ).trim();

    const nota = String(
      body?.nota || ""
    ).trim();

    if (!memberId || !codigoEO || !eventoId || !nota) {
      return badRequest({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "BIT_FOLLOWUP_REQUIRED",
          mensaje:
            "Faltan datos requeridos para el seguimiento."
        }
      });
    }

    const member = await elevatedGetMember(memberId);

    if (!member?._id) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

    const result = await sysBitacoraAddFollowup({ authToken: auth.token,
      app: "NEXUS",
      memberId,
      codigoEO,
      eventoId,
      nota
    });

    return ok({
      headers: NEXUS_HEADERS,
      body: result
    });

  } catch (error) {
    console.error("[NEXUS_BITACORA_FOLLOWUP]", error);

    return serverError({
      headers: NEXUS_HEADERS,
      body: {
        ok: false,
        code: "BITACORA_FOLLOWUP_ERROR",
        mensaje:
          error?.message ||
          "No fue posible guardar el seguimiento."
      }
    });
  }
}

// =====================================================
// NEXUS PWA · BITÁCORA · ASIGNACIÓN DE SEGUIMIENTO
// =====================================================

export function options_nexusBitacoraTakeFollowup() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    },
    body: ""
  });
}

export async function post_nexusBitacoraTakeFollowup(request) {
  const NEXUS_HEADERS = {
    ...HEADERS,
    "Access-Control-Allow-Origin": "https://nexus.scad.mx"
  };

  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const body = await request.body.json();

    const memberId = auth.memberId;

    const codigoEO = String(
      body?.codigoEO || ""
    ).trim();

    const eventoId = String(
      body?.eventoId || ""
    ).trim();

    if (!memberId || !codigoEO || !eventoId) {
      return badRequest({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "BIT_FOLLOWUP_ASSIGN_REQUIRED",
          mensaje: "Faltan datos requeridos para tomar el seguimiento."
        }
      });
    }

    const member = await elevatedGetMember(memberId);

    if (!member?._id) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

    const result = await sysBitacoraTakeFollowup({ authToken: auth.token,
      app: "NEXUS",
      memberId,
      codigoEO,
      eventoId
    });

    return ok({
      headers: NEXUS_HEADERS,
      body: result
    });

  } catch (error) {
    console.error("[NEXUS_BITACORA_TAKE_FOLLOWUP]", error);

    return serverError({
      headers: NEXUS_HEADERS,
      body: {
        ok: false,
        code: "BITACORA_TAKE_FOLLOWUP_ERROR",
        mensaje:
          error?.message ||
          "No fue posible tomar el seguimiento."
      }
    });
  }
}

export function options_nexusBitacoraReleaseFollowup() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    },
    body: ""
  });
}

export async function post_nexusBitacoraReleaseFollowup(request) {
  const NEXUS_HEADERS = {
    ...HEADERS,
    "Access-Control-Allow-Origin": "https://nexus.scad.mx"
  };

  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const body = await request.body.json();

    const memberId = auth.memberId;

    const codigoEO = String(
      body?.codigoEO || ""
    ).trim();

    const eventoId = String(
      body?.eventoId || ""
    ).trim();

    if (!memberId || !codigoEO || !eventoId) {
      return badRequest({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "BIT_FOLLOWUP_RELEASE_REQUIRED",
          mensaje: "Faltan datos requeridos para liberar el seguimiento."
        }
      });
    }

    const member = await elevatedGetMember(memberId);

    if (!member?._id) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

    const result = await sysBitacoraReleaseFollowup({ authToken: auth.token,
      app: "NEXUS",
      memberId,
      codigoEO,
      eventoId
    });

    return ok({
      headers: NEXUS_HEADERS,
      body: result
    });

  } catch (error) {
    console.error("[NEXUS_BITACORA_RELEASE_FOLLOWUP]", error);

    return serverError({
      headers: NEXUS_HEADERS,
      body: {
        ok: false,
        code: "BITACORA_RELEASE_FOLLOWUP_ERROR",
        mensaje:
          error?.message ||
          "No fue posible liberar el seguimiento."
      }
    });
  }
}

export function options_nexusBitacoraMarkFollowupAttended() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "https://nexus.scad.mx",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    },
    body: ""
  });
}

export async function post_nexusBitacoraMarkFollowupAttended(request) {
  const NEXUS_HEADERS = {
    ...HEADERS,
    "Access-Control-Allow-Origin": "https://nexus.scad.mx"
  };

  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: NEXUS_HEADERS, app: "NEXUS" });
    if (!auth.ok) return auth.response;

    const body = await request.body.json();

    const memberId = auth.memberId;

    const codigoEO = String(
      body?.codigoEO || ""
    ).trim();

    const eventoId = String(
      body?.eventoId || ""
    ).trim();

    if (!memberId || !codigoEO || !eventoId) {
      return badRequest({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "BIT_FOLLOWUP_ATTENDED_REQUIRED",
          mensaje: "Faltan datos requeridos para marcar el seguimiento como atendido."
        }
      });
    }

    const member = await elevatedGetMember(memberId);

    if (!member?._id) {
      return forbidden({
        headers: NEXUS_HEADERS,
        body: {
          ok: false,
          code: "MEMBER_NOT_FOUND",
          mensaje: "Miembro Wix no válido."
        }
      });
    }

    const result = await sysBitacoraMarkFollowupAttended({ authToken: auth.token,
      app: "NEXUS",
      memberId,
      codigoEO,
      eventoId
    });

    return ok({
      headers: NEXUS_HEADERS,
      body: result
    });

  } catch (error) {
    console.error("[NEXUS_BITACORA_MARK_ATTENDED]", error);

    return serverError({
      headers: NEXUS_HEADERS,
      body: {
        ok: false,
        code: "BITACORA_MARK_ATTENDED_ERROR",
        mensaje:
          error?.message ||
          "No fue posible marcar el seguimiento como atendido."
      }
    });
  }
}

// =====================================================
// SYS PWA · PERFIL TRANSVERSAL
// Versión: v1.0.0
// Consumidores: NEXUS y futuras apps normalizadas SYS
// Colección: SCaD_USR
// Identidad: memberId + app
// =====================================================

export function options_sysPwaProfile() {
  return response({
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    },
    body: ""
  });
}

export async function post_sysPwaProfile(request) {
  try {
    // Token SYS (paso 3c): la identidad sale del token, nunca del body/query.
    const auth = await nexusAuth(request, { headers: HEADERS });
    if (!auth.ok) return auth.response;

    const body = await request.body.json();
    const memberId = auth.memberId;
    const app = String(body?.app || "").trim().toUpperCase();

    const hasNombreVisible =
      Object.prototype.hasOwnProperty.call(body || {}, "nombreVisible") ||
      Object.prototype.hasOwnProperty.call(body || {}, "nombreApp");
    const nombreVisible = String(
      body?.nombreVisible ?? body?.nombreApp ?? ""
    ).trim();

    const hasTelefono =
      Object.prototype.hasOwnProperty.call(body || {}, "telefono");
    const telefono = String(body?.telefono || "").trim();

    const foto = body?.foto || null;

    if (!memberId) {
      return badRequest({
        headers: HEADERS,
        body: { ok: false, error: "Falta memberId." }
      });
    }

    if (app && app !== auth.app) {
      return forbidden({
        headers: HEADERS,
        body: { ok: false, error: "El token no corresponde a esta app." }
      });
    }

    if (!app) {
      return badRequest({
        headers: HEADERS,
        body: { ok: false, error: "Falta app." }
      });
    }

    if (hasNombreVisible && nombreVisible.length > 80) {
      return badRequest({
        headers: HEADERS,
        body: { ok: false, error: "nombreVisible excede 80 caracteres." }
      });
    }

    if (hasTelefono && telefono.length > 30) {
      return badRequest({
        headers: HEADERS,
        body: { ok: false, error: "telefono excede 30 caracteres." }
      });
    }

    const member = await elevatedGetMember(memberId);
    if (!member?._id) {
      return forbidden({
        headers: HEADERS,
        body: { ok: false, error: "Miembro Wix no válido." }
      });
    }

    const usuarioResult = await wixData
      .query("SCaD_USR")
      .eq("memberId", memberId)
      .eq("app", app)
      .limit(1)
      .find({ suppressAuth: true });

    const usuario = usuarioResult.items?.[0] || null;

    if (!usuario) {
      return forbidden({
        headers: HEADERS,
        body: {
          ok: false,
          error: `Usuario SYS no localizado para ${app}.`
        }
      });
    }

    const cambios = {};

    if (hasNombreVisible) cambios.nombreVisible = nombreVisible;
    if (hasTelefono) cambios.telefono = telefono;

    const fotoWix = foto?.base64 ? await actualizarAvatarWix(memberId, app, foto) : null;
    if (fotoWix && !fotoWix.ok) {
      return badRequest({ headers: HEADERS, body: { ok: false, error: fotoWix.mensaje } });
    }

    if (!fotoWix && !Object.keys(cambios).length) {
      return badRequest({
        headers: HEADERS,
        body: { ok: false, error: "No se recibieron cambios." }
      });
    }

    const actualizado = Object.keys(cambios).length ? await wixData.update(
      "SCaD_USR",
      { ...usuario, ...cambios },
      { suppressAuth: true }
    ) : usuario;

    return ok({
      headers: HEADERS,
      body: {
        ok: true,
        app,
        memberId,
        nombreVisible: String(actualizado.nombreVisible || "").trim(),
        // Compatibilidad con consumidores que usan nombreApp.
        nombreApp: String(actualizado.nombreVisible || "").trim(),
        telefono: String(actualizado.telefono || "").trim(),
        avatar: fotoWix?.avatar || (await sysPerfilParaMostrar({ memberId, app })).avatarUrl
      }
    });

  } catch (error) {
    console.error("SYS / sysPwaProfile error:", error);

    return serverError({
      headers: HEADERS,
      body: {
        ok: false,
        error: "No fue posible actualizar el perfil SYS."
      }
    });
  }
}

// CPC APP · INSTRUCTOR · v1.0.0
export async function post_cpcInstructor(request) {
  return cpcInstructorHttp(request);
}

// =====================================================
// REDES APP · CONTEXTO Y RENOVACIÓN DE TOKEN · v1
// =====================================================
const REDES_ORIGEN = 'https://redes.scad.mx';
const REDES_SESSION_MAX_SEC = 30 * 24 * 60 * 60;
const REDES_HEADERS = { ...HEADERS, 'Access-Control-Allow-Origin': REDES_ORIGEN };

function redesJson(status, body) {
  return response({ status, headers: REDES_HEADERS, body: JSON.stringify(body) });
}

async function redesIdentidad(memberId) {
  const member = await elevatedGetMember(memberId, { fieldsets: ['FULL'] }).catch(() => null);
  if (!member || !member._id) return null;
  return { memberId: member._id, loginEmail: String(member.loginEmail || '').trim(), nativo: false };
}

export function options_redesPwaContext() {
  return response({
    status: 204,
    headers: {
      ...REDES_HEADERS,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, Cache-Control',
      'Access-Control-Max-Age': '86400'
    },
    body: ''
  });
}

export async function get_redesPwaContext(request) {
  try {
    const auth = await nexusAuth(request, { headers: REDES_HEADERS, app: 'REDES' });
    if (!auth.ok) return auth.response;

    const ident = await redesIdentidad(auth.memberId);
    if (!ident) return redesJson(401, { ok: false, code: 'AUTH_REQUIRED' });

    const r = await redesContextoApp(ident, { eo: auth.eo });
    if (!r.ok) {
      const sinAcceso = ['NOAUTH', 'SIN_ACCESO'].includes(r.error && r.error.code);
      return redesJson(sinAcceso ? 401 : 500, {
        ok: false,
        code: sinAcceso ? 'AUTH_REQUIRED' : 'REDES_CONTEXT_ERROR',
        mensaje: r.error && r.error.message
      });
    }
    return ok({ headers: REDES_HEADERS, body: { ok: true, ...r.data } });
  } catch (error) {
    console.error('[REDES_PWA_CONTEXT]', error);
    return serverError({ headers: REDES_HEADERS, body: { ok: false, code: 'REDES_CONTEXT_ERROR' } });
  }
}

export function options_redesTokenRefresh() {
  return response({
    status: 204,
    headers: {
      ...REDES_HEADERS,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    },
    body: ''
  });
}

export async function post_redesTokenRefresh(request) {
  const denied = () => redesJson(401, { ok: false, code: 'AUTH_REQUIRED' });
  try {
    const raw = String((request && request.headers && (request.headers.authorization || request.headers.Authorization)) || '');
    const m = /^Bearer\s+(.+)$/i.exec(raw.trim());
    if (!m) return denied();

    const v = await verifyNexusToken(m[1].trim(), { app: 'REDES', allowExpiredSec: REDES_SESSION_MAX_SEC });
    if (!v.ok) return denied();
    const now = Math.floor(Date.now() / 1000);
    if (!v.auth || now - v.auth > REDES_SESSION_MAX_SEC) return denied();

    const ident = await redesIdentidad(v.memberId);
    if (!ident) return denied();
    const ctx = await redesContextoApp(ident, { eo: v.eo });
    if (!ctx.ok) return denied();

    const firmado = await signNexusToken({ memberId: v.memberId, app: 'REDES', eo: v.eo, authAt: v.auth });
    return ok({ headers: REDES_HEADERS, body: { ok: true, token: firmado.token, exp: firmado.exp } });
  } catch (error) {
    console.error('[REDES_TOKEN_REFRESH]', error);
    return serverError({ headers: REDES_HEADERS, body: { ok: false, code: 'TOKEN_REFRESH_ERROR' } });
  }
}

/* =========================================================
   TV DIGITAL · PANEL MULTICANAL (tvdPublico.js)
   ========================================================= */
import * as tvdPublico from 'backend/tvdPublico';

export function options_tvdTransmision() {
  return tvdPublico.options_tvdTransmision();
}

export function get_tvdTransmision(request) {
  return tvdPublico.get_tvdTransmision(request);
}

export function options_tvdCanales() {
  return tvdPublico.options_tvdCanales();
}

export function get_tvdCanales(request) {
  return tvdPublico.get_tvdCanales(request);
}

export function options_tvdPrecarga() { return tvdPublico.options_tvdPrecarga(); }
export function get_tvdPrecarga(request) { return tvdPublico.get_tvdPrecarga(request); }
export function options_tvdAlAire() { return tvdPublico.options_tvdAlAire(); }
export function post_tvdAlAire(request) { return tvdPublico.post_tvdAlAire(request); }
export function options_tvdSalidas() { return tvdPublico.options_tvdSalidas(); }
export function get_tvdSalidas(request) { return tvdPublico.get_tvdSalidas(request); }
export function options_tvdSalidaEstado() { return tvdPublico.options_tvdSalidaEstado(); }
export function post_tvdSalidaEstado(request) { return tvdPublico.post_tvdSalidaEstado(request); }

// LOTERÍA · sala autenticada
import { lotOptions, lotContext, lotEntry, lotState } from 'backend/lotSala';
export function options_lotSalaContexto(request) { return lotOptions(request); }
export function get_lotSalaContexto(request) { return lotContext(request); }
export function options_lotSalaEntrada(request) { return lotOptions(request); }
export function post_lotSalaEntrada(request) { return lotEntry(request); }
export function options_lotSalaEstado(request) { return lotOptions(request); }
export function get_lotSalaEstado(request) { return lotState(request); }

// LOT PCP: salida de presencia temporal
import { lotExit as lotExitPCP } from 'backend/lotSala';
export function options_lotSalaSalida(request) { return lotOptions(request); }
export function post_lotSalaSalida(request) { return lotExitPCP(request); }

// LOT: listado de partidas del ente autenticado
import { lotGames as lotGamesLobby } from 'backend/lotSala';
export function options_lotSalaPartidas(request) { return lotOptions(request); }
export function get_lotSalaPartidas(request) { return lotGamesLobby(request); }


// =====================================================
// SYS · GOOGLE DRIVE · regreso de Google (OAuth) · v0.1.0
// Dirección autorizada en Google Cloud (proyecto SCaD, cliente "SCaD SYS Drive"):
//   https://www.scad.mx/_functions/sysGoogleCallback
// =====================================================
import { sysDriveProcesarRegreso } from 'backend/sysGoogleDrive';
export async function get_sysGoogleCallback(request) {
  const destino = await sysDriveProcesarRegreso((request && request.query) || {});
  return response({
    status: 302,
    headers: { Location: destino, 'Cache-Control': 'no-store' },
    body: ''
  });
}

// =====================================================
// SCaD GESTIÓN · App operativa (https://gestion.scad.mx) · v0.1.0
// La lógica vive en backend/gestionCore.js; aquí sólo se publican
// los endpoints. Identidad: token SYS (app GESTION).
// =====================================================
import {
  gestionOpciones,
  gestionContexto,
  gestionRenovarToken,
  gestionApi as gestionApiCore,
  gestionArchivo as gestionArchivoCore
} from 'backend/gestionCore';

export function options_gestionPwaContext(request) { return gestionOpciones(request); }
export function get_gestionPwaContext(request) { return gestionContexto(request); }
export function options_gestionTokenRefresh(request) { return gestionOpciones(request); }
export function post_gestionTokenRefresh(request) { return gestionRenovarToken(request); }
export function options_gestionApi(request) { return gestionOpciones(request); }
export function post_gestionApi(request) { return gestionApiCore(request); }
export function options_gestionArchivo(request) { return gestionOpciones(request); }
export function post_gestionArchivo(request) { return gestionArchivoCore(request); }




// =====================================================
// GESTIÓN · Google Calendar · retorno OAuth
// URI autorizada: https://www.scad.mx/_functions/gestionGoogleCalendarCallback
// Requiere el módulo sysGoogleCalendarOAuth.js ya publicado.
//
// Secret Manager: GESTION_GCAL_OAUTH_CONFIG (JSON con clientId, clientSecret
// y tokenKeyHex; tokenKeyHex es una clave aleatoria de 32 bytes en hexadecimal).
// Colecciones privadas, sin permisos de visitante ni miembro:
// SCaD_GCalOAuthEstados: identidad (objeto), verifier (texto),
//   expiraEn (número Unix en ms). El inicio OAuth usará _id = "s-" + hash.
//   El callback añade "u-" + hash como marca de uso. Depurar ambos tipos
//   solo después de expiraEn.
// SCaD_GCalConexiones: app, eoId, usrId, memberId, googleSubject, estado
//   y tokenCifrado (texto); autorizadoEn (fecha/hora).
// Esta etapa registra la primera autorización. La reconexión y el cambio
// de cuenta requieren un flujo específico antes de habilitarlos.
// =====================================================
import { secrets as gcalSecrets } from 'wix-secrets-backend.v2';
import { fetch as gcalFetch } from 'wix-fetch';
import { createCipheriv as gcalCipher, createHash as gcalHash, randomBytes as gcalRandom } from 'crypto';
import { crearGoogleCalendarOAuth } from 'backend/sysGoogleCalendarOAuth';
import { gestionGcalRegistrarConexion } from 'backend/sysGoogleCalendarConexion';
import { identidadCalendarGym } from 'backend/gymGoogleCalendar';

const GESTION_GCAL_URI = 'https://www.scad.mx/_functions/gestionGoogleCalendarCallback';
const GESTION_GCAL_ESTADOS = 'SCaD_GCalOAuthEstados';
const GESTION_GCAL_CONEXIONES = 'SCaD_GCalConexiones';
const GESTION_GCAL_ESCRITURA = { suppressAuth: true };
const GESTION_GCAL_LECTURA = { ...GESTION_GCAL_ESCRITURA, consistentRead: true };

function gestionGcalTexto(status, body) {
  return response({
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer'
    },
    body
  });
}

async function gestionGcalConsumirEstado(hash) {
  const pendiente = await wixData.get(GESTION_GCAL_ESTADOS, 's-' + hash, GESTION_GCAL_LECTURA);
  if (!pendiente || !Number.isFinite(pendiente.expiraEn) || pendiente.expiraEn <= Date.now()) return null;

  // El _id único impide que dos callbacks canjeen el mismo código.
  const usoId = 'u-' + hash;
  try {
    await wixData.insert(GESTION_GCAL_ESTADOS, {
      _id: usoId,
      expiraEn: pendiente.expiraEn
    }, GESTION_GCAL_ESCRITURA);
  } catch (error) {
    if (await wixData.get(GESTION_GCAL_ESTADOS, usoId, GESTION_GCAL_LECTURA)) return null;
    throw error;
  }
  return pendiente;
}

async function gestionGcalGuardarAutorizacion({ identidad, googleSubject, refreshToken }, clave) {
  const { app, eoId, usrId, memberId } = identidad;
  if (!['GESTION', 'GYM'].includes(app) || !eoId || !usrId || !memberId) throw new Error('GCAL_IDENTIDAD_INVALIDA');
  if (app === 'GYM') {
    const vigente = await identidadCalendarGym(memberId);
    if (vigente.eoId !== eoId || vigente.usrId !== usrId) throw new Error('GCAL_IDENTIDAD_INVALIDA');
  } else {

  const [usr, eo] = await Promise.all([
    wixData.get('SCaD_USR', usrId, GESTION_GCAL_LECTURA),
    wixData.get('SCaD_EO', eoId, GESTION_GCAL_LECTURA)
  ]);
  if (usr?.activo !== true || eo?.activo !== true || usr.app !== app || eo.app !== app
    || String(usr.memberId || '').trim() !== memberId
    || !String(eo.codigoContexto || '').trim()
    || String(usr.enteOperador || '').trim() !== String(eo.codigoContexto).trim()) {
    throw new Error('GCAL_IDENTIDAD_INVALIDA');
  }

  }

  const id = gcalHash('sha256').update(JSON.stringify([app, eoId, usrId])).digest('hex');
  const iv = gcalRandom(12);
  const cipher = gcalCipher('aes-256-gcm', clave, iv);
  cipher.setAAD(Buffer.from(JSON.stringify([id, googleSubject])));
  const cifrado = Buffer.concat([cipher.update(refreshToken, 'utf8'), cipher.final()]);
  const tokenCifrado = [iv, cipher.getAuthTag(), cifrado].map(bytes => bytes.toString('base64')).join('.');

  await gestionGcalRegistrarConexion(identidad, {
    _id: id, app, eoId, usrId, memberId, googleSubject, tokenCifrado,
    ...(app === 'GYM' ? { timeZone: identidad.timeZone } : {}),
    autorizadoEn: new Date()
  });
}

function gestionGcalVolverApp(resultado, diagnostico = '', app = 'GESTION') {
  const parametros = new URLSearchParams({ gcal: resultado });
  if (diagnostico) parametros.set('gcalCode', diagnostico);

  return response({
    status: 303,
    headers: {
      Location: (app === 'GYM' ? 'https://www.scad.mx/gym-mi-entrenamiento?' :
        'https://gestion.scad.mx/#/programacion?') + parametros.toString(),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer'
    },
    body: ''
  });
}

export async function get_gestionGoogleCalendarCallback(request) {
  const { state, code, error } = request?.query || {};
  if (typeof state !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(state)
    || (typeof code !== 'string' && typeof error !== 'string')) {
    return gestionGcalTexto(
      400,
      'Abre GESTIÓN para iniciar la conexión con Google Calendar.'
    );
  }

  let oauth;
  let appRetorno = 'GESTION';

  try {
    const { value } = await elevate(gcalSecrets.getSecretValue)(
      'GESTION_GCAL_OAUTH_CONFIG'
    );
    const { clientId, clientSecret, tokenKeyHex } = JSON.parse(value);

    if (typeof tokenKeyHex !== 'string' || !/^[a-f\d]{64}$/i.test(tokenKeyHex)) {
      throw new Error('GCAL_CLAVE');
    }

    const clave = Buffer.from(tokenKeyHex, 'hex');
    oauth = crearGoogleCalendarOAuth({
      clientId,
      clientSecret,
      redirectUri: GESTION_GCAL_URI,
      fetchGoogle: gcalFetch,
      estados: { consumir: async hash => {
        const pendiente = await gestionGcalConsumirEstado(hash);
        if (pendiente?.identidad?.app === 'GYM') appRetorno = 'GYM';
        return pendiente;
      } },
      conexiones: {
        guardarAutorizacion: registro =>
          gestionGcalGuardarAutorizacion(registro, clave)
      }
    });
  } catch {
    return gestionGcalVolverApp('error', 'GCAL_CONFIG');
  }

  try {
    const resultado = await oauth.completar({ state, code, error });
    return gestionGcalVolverApp(
      resultado.conectado ? 'conectado' : 'cancelado', '', appRetorno
    );
  } catch (fallo) {
    const mensaje = String(fallo?.message || '');
    const codigoWix = String(fallo?.code || '');
    const diagnostico = /^GCAL_[A-Z_]{1,50}$/.test(mensaje)
      ? mensaje
      : /^WDE\d{4}$/.test(codigoWix)
        ? codigoWix
        : 'GCAL_ERROR_NO_CLASIFICADO';

    return gestionGcalVolverApp('error', diagnostico, appRetorno);
  }
}
// =====================================================
// CPC PWA · MI PERSONAL (enlace de cliente) · v0.1.0 · solo lectura
// =====================================================
export function options_cpcMiPersonal() {
  return response({ status: 204, headers: { "Access-Control-Allow-Origin": "https://cpc.scad.mx", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "X-CPC-Session, Authorization, Content-Type, Cache-Control", "Access-Control-Max-Age": "86400" }, body: "" });
}

export async function get_cpcMiPersonal(request) {
  const CPC_HEADERS = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "https://cpc.scad.mx", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "X-CPC-Session, Authorization, Content-Type, Cache-Control" };
  try {
    const token = String((request?.headers || {})["x-cpc-session"] || (request?.headers || {})["X-CPC-Session"] || "").trim();
    if (!token) return forbidden({ headers: CPC_HEADERS, body: { ok: false, code: "AUTH_REQUIRED" } });
    const verificacion = await cpcVerificarSesionApp(token);
    if (!verificacion.ok) return forbidden({ headers: CPC_HEADERS, body: { ok: false, code: verificacion.code || "AUTH_REQUIRED" } });
    const enlace = await cpcClienteDeEnlace(verificacion.memberId);
    if (!enlace) return forbidden({ headers: CPC_HEADERS, body: { ok: false, code: "NO_AUTORIZADO", mensaje: "Tu cuenta no es enlace de un cliente." } });
    const OPTS = { suppressAuth: true, consistentRead: true };
    const usuarios = (await wixData.query("CPC_Usuario").eq("cliente", enlace.clienteId).eq("activo", true).limit(1000).find(OPTS)).items;
    const ids = usuarios.map(u => u._id);
    const inscripciones = ids.length ? (await wixData.query("CPC_Inscripciones").hasSome("usuario", ids).eq("activo", true).limit(1000).find(OPTS)).items : [];
    const cursoIds = [...new Set(inscripciones.map(i => i.curso).filter(Boolean))];
    const cursos = cursoIds.length ? (await wixData.query("CPC_Cursos").hasSome("_id", cursoIds).limit(1000).find(OPTS)).items : [];
    const cursoMap = new Map(cursos.map(c => [c._id, { codigo: c.codigoCurso || '', nombre: c.nombreCurso || c.title || '' }]));
    const porUsuario = new Map();
    for (const i of inscripciones) { if (!porUsuario.has(i.usuario)) porUsuario.set(i.usuario, []); const c = cursoMap.get(i.curso); if (c) porUsuario.get(i.usuario).push(c); }
    const personal = usuarios.map(u => ({ id: u._id, nombre: u.nombreCompleto || [u.nombre, u.apellidoPaterno, u.apellidoMaterno].filter(Boolean).join(' '), email: u.email || '', codigo: u.codigoUsuario || '', cursos: porUsuario.get(u._id) || [] }));
    const reportes = await cpcMiPersonalReportes(enlace.clienteId);
    return ok({ headers: CPC_HEADERS, body: { ok: true, cliente: enlace.cliente, ...reportes, personal: reportes.personal } });
  } catch (error) {
    console.error("CPC / cpcMiPersonal:", error);
    return serverError({ headers: CPC_HEADERS, body: { ok: false, code: "MI_PERSONAL_ERROR", mensaje: error?.message || String(error) } });
  }
}

export { get_cfcxRevista } from 'backend/cfcxRevistaPublica';

// TVD · audiencia pública anónima
export function options_tvdAudiencia(request) { return tvdPublico.options_tvdAudiencia(request); }
export function post_tvdAudiencia(request) { return tvdPublico.post_tvdAudiencia(request); }


import { get_tvdProgramacion as programacionPublica } from 'backend/tvdProgramacion';
import { get_tvdAvisoInicio as avisoInicio, get_tvdAvisoRetorno as avisoRetorno } from 'backend/tvdProgramacionOAuthHttp';

export function get_tvdProgramacion(request) { return programacionPublica(request); }
export function get_tvdAvisoInicio(request) { return avisoInicio(request); }
export function get_tvdAvisoRetorno(request) { return avisoRetorno(request); }

import { get_tvdAvisoConexion as leerConexion, post_tvdAvisoConexion as operarConexion } from 'backend/tvdProgramacionOAuthHttp';
export function get_tvdAvisoConexion(request) { return leerConexion(request); }
export function post_tvdAvisoConexion(request) { return operarConexion(request); }

// MRD · Rutas de sesión SYS · v0.0.3

export function options_mrdPwaContext(request) {
    return mrdOpciones(request);
}

export function get_mrdPwaContext(request) {
    return mrdContexto(request);
}

export function options_mrdTokenRefresh(request) {
    return mrdOpciones(request);
}

export function post_mrdTokenRefresh(request) {
    return mrdRenovarToken(request);
}


// MRD | Fuente HTML navegador pública | v1.0.0
// Ruta de solo lectura.

export async function get_mrdHtml(request) {
  const headers = {
    'Cache-Control': 'no-store, max-age=0',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https://static.wixstatic.com data:; media-src https://video.wixstatic.com https://static.wixstatic.com data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
  };

  try {
    const token = request.query?.token;
    const data = request.query?.data === '1';
    const pub = await obtenerHtmlPublico(token);

    if (!pub || data && !pub.spec) {
      return response({
        status: 404,
        headers: {
          ...headers,
          'Content-Type': 'application/json; charset=utf-8'
        },
        body: JSON.stringify({
          error: 'FUENTE_NO_DISPONIBLE'
        })
      });
    }

    if (data) {
      return response({
        status: 200,
        headers: {
          ...headers,
          'Content-Type': 'application/json; charset=utf-8'
        },
        body: JSON.stringify({
          revision: pub.revision,
          spec: pub.spec
        })
      });
    }

    return response({
      status: 200,
      headers: {
        ...headers,
        'Content-Type': 'text/html; charset=utf-8'
      },
      body: mrdHtmlDocument(
        pub.spec,
        true,
        false,
        pub.revision
      )
    });

  } catch (e) {
    console.error(
      '[MRD HTML] Error de fuente pública',
      String(e?.code || 'ERROR')
    );

    return response({
      status: 503,
      headers: {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify({
        error: 'FUENTE_NO_DISPONIBLE'
      })
    });
  }
}

import { opcionesAportacion, recibirAportacion } from 'backend/mrdAportacionesHttp';
export function options_mrdAportacion(request){return opcionesAportacion(request);}
export function post_mrdAportacion(request){return recibirAportacion(request);}

// Conservar el import existente de opcionesAportacion y recibirAportacion.
// Agregar únicamente estas dos funciones al final de http-functions.js.
export function options_mrdReporte(request){return opcionesAportacion(request);}
export function post_mrdReporte(request){return recibirAportacion(request);}

// SCaD Asistente IA E07 · v0.1.0 · añadir a http-functions.js sin quitar otras funciones.
import { response as iaGestionResponse } from 'wix-http-functions';
import { runGestionAssistant } from 'backend/scadIaEngine';

const IA_GESTION_ORIGIN='https://gestion.scad.mx';
function iaGestionReply(status,body){
 return iaGestionResponse({status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',
  'Access-Control-Allow-Origin':IA_GESTION_ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'Content-Type, Authorization','Vary':'Origin'},body:JSON.stringify(body)});
}
export function options_scadIaGestion(request){
 if(request.headers.origin!==IA_GESTION_ORIGIN)return iaGestionReply(403,{ok:false});
 return iaGestionReply(200,{ok:true});
}
export async function post_scadIaGestion(request){
 if(request.headers.origin!==IA_GESTION_ORIGIN)return iaGestionReply(403,{ok:false});
 try{
  const auth=request.headers.authorization;
  const match=typeof auth==='string'?/^Bearer ([^\s]+)$/.exec(auth):null;
  if(auth!==undefined&&!match)return iaGestionReply(401,{ok:false,mensaje:'Inicia sesión nuevamente.'});
  const raw=await request.body.text();
  if(raw.length>6000)return iaGestionReply(400,{ok:false,mensaje:'Consulta demasiado extensa.'});
  let input;try{input=JSON.parse(raw);}catch(_){return iaGestionReply(400,{ok:false,mensaje:'Consulta inválida.'});}
  if(!input||!['status','ask'].includes(input.action))return iaGestionReply(400,{ok:false,mensaje:'Operación inválida.'});
  const result=await runGestionAssistant({action:input.action,question:input.question,previousQuestion:input.previousQuestion},match?match[1]:'');
  return iaGestionReply(200,{ok:true,...result});
 }catch(e){
  if(['AUTH_REQUIRED','CONTEXT_AMBIGUOUS'].includes(e?.code))return iaGestionReply(401,{ok:false,mensaje:'Tu sesión no es válida. Inicia sesión nuevamente.'});
  if(e?.code==='QUESTION_INVALID')return iaGestionReply(400,{ok:false,mensaje:e.message});
  if(e?.code==='PILOT_BUDGET'||e?.code==='PILOT_LOCKED')return iaGestionReply(429,{ok:false,mensaje:'El asistente alcanzó un límite temporal. Intenta más tarde.'});
  console.warn('SCAD_IA_GESTION | operación no completada');
  return iaGestionReply(503,{ok:false,mensaje:'El asistente no está disponible por el momento.'});
 }
}

// SCaD VENTAS · rutas públicas v0.1.0
// Agregar al http-functions.js vigente, sin sustituir los demás endpoints.
import {venHTTP,venOptions} from 'backend/venHttp';
export function options_venTiendas(r){return venOptions(r);}
export function get_venTiendas(r){return venHTTP(r,'tiendas');}
export function options_venCatalogo(r){return venOptions(r);}
export function get_venCatalogo(r){return venHTTP(r,'catalogo');}
export function options_venContexto(r){return venOptions(r);}
export function get_venContexto(r){return venHTTP(r,'contexto');}
export function options_venPedidos(r){return venOptions(r);}
export function get_venPedidos(r){return venHTTP(r,'pedidos');}
export function options_venCrearPedido(r){return venOptions(r);}
export function post_venCrearPedido(r){return venHTTP(r,'crearPedido');}

export function options_venFavoritos(r){return venOptions(r);}
export function post_venFavoritos(r){return venHTTP(r,'favorito');}
