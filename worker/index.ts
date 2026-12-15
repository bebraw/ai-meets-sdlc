import { handleOrganizers, applyOrganizers } from "./organizers.ts";
import {
  eventPath,
  isEventPath,
  parseEventPath,
} from "../shared/event-paths.ts";
import {
  currentEvent,
  eventEnvironment,
  eventRouteAvailable,
  eventWorkspaces,
  sharedEnvironment,
} from "./event-workspaces.ts";
import { eventRequest, eventResponse } from "./event-responses.ts";
import { getArchiveRedirect } from "./archive.ts";
import { handleEventPhotos, backupEventPhotoReviews } from "./event-photos.ts";
import { handleIntroVideoRequest } from "./intro-video.ts";
import { handleQaRequest } from "./qa.ts";
export { QaRoom } from "./qa-room.ts";
export { QaUpdates } from "./qa-updates.ts";
import { handleBadgeWorkspace } from "./badge-workspace.ts";
import { handleAttendeesRequest } from "./attendees.ts";
import { handleAttendeeMessages } from "./attendee-messages.ts";
import {
  handleFeedbackRequest,
  privateFeedbackResponse,
  purgeExpiredFeedback,
} from "./feedback.ts";
import { handleNewsletterRequest, purgeNewsletterData } from "./newsletter.ts";
import { handlePublicationQueue } from "./publication-queue.ts";
import { privateMailResponse } from "./mail-utils.ts";
import { backupMailingData } from "./mail-backups.ts";
import { runMailrelaySync } from "./mailrelay.ts";
import { handleAttendeeCatering } from "./attendee-catering.ts";
import {
  handleDinnerDietReview,
  readDinnerCatering,
} from "./dinner-catering.ts";
import {
  sendPosterReviewDigest,
  sendDataChangeDigest,
} from "./organizer-digests.ts";
import {
  isSpeakerDinnerPath,
  readSpeakerDinnerAdminItems,
  readSpeakerDinnerSharedAdminItems,
  readSpeakerDinnerSharedInvite,
  formatSpeakerDinnerCsv,
  handleSpeakerDinnerInvite,
  handleSpeakerDinnerSharedInvite,
  handleSpeakerDinnerPurge,
  withSpeakerDinnerSecurityHeaders,
  handleSpeakerDinnerStatus,
  handleSpeakerDinnerResponse,
  handleSpeakerDinnerSharedStatus,
  handleSpeakerDinnerSharedResponse,
  handleAdminDinnerGuest,
  handleAdminDinnerGuestEmail,
  handleAdminSpeakerDinnerAttendance,
  shouldPurgeSpeakerDinnerData,
  purgeSpeakerDinnerData,
} from "./speaker-dinner.ts";
import {
  isInternalAdminSlidesPath,
  getAdminSlideRedirect,
  calendarResponse,
  getAssetRequest,
  acceptsHtml,
  serveNotFound,
  injectRuntimeConfig,
  withStaticAssetCache,
} from "./static-responses.ts";
import { jsonResponse, requireAdminAction } from "./form-utils.ts";
import {
  readInterestContacts,
  readInterestListVersion,
  emptyInterestList,
  formatContactsCsv,
  handleInterest,
} from "./interests.ts";
import {
  readPosterProposals,
  formatPosterProposalsCsv,
  handlePosterProposalStatus,
  handlePosterProposal,
} from "./poster-proposals.ts";
import {
  backupInterests,
  backupPosterProposals,
  backupCanonicalSpeakerContent,
  backupAttendees,
  backupPublicationQueue,
} from "./backups.ts";
import {
  establishAdminSessionForBasicAuth,
  isAdminProtectedPath,
  handleAdminAuthRequest,
  requireAdmin,
  withAdminSecurityHeaders,
} from "./admin-auth.ts";
import {
  isSpeakerWorkspacePath,
  withSpeakerWorkspaceSecurityHeaders,
  handleSpeakerWorkspaceRequest,
  purgeExpiredSpeakerWorkspaceData,
} from "./speaker-workspace.ts";
import {
  serveCanonicalSpeakerPhoto,
  isCanonicalPublicHtmlPath,
  isTalkPreviewHtmlPath,
  isPublishedTalkHtmlPath,
  applyCanonicalContentToResponse,
} from "./public-content.ts";
import {
  handleSocialRenderRequest,
  handleSpeakerPromotionManifestRequest,
} from "./social-renderer.ts";
import {
  isSpeakerSlideExportPath,
  requireSlideExportAccess,
} from "./slide-export-auth.ts";
import { readPublicCanonicalSpeakers } from "./canonical-content.ts";
import type { PublishedSlideLink } from "../site/scripts/speaker-slides-model.ts";
import {
  readPublishedSlideLinks,
  servePublishedSlides,
} from "./speaker-slides.ts";
import { backupSpeakerReceipts } from "./receipt-backups.ts";
import { handleEventFeed } from "./event-feed.ts";
import { handleVolunteersRequest } from "./volunteers.ts";
import { handleScheduleOrder, readScheduleOrder } from "./schedule-order.ts";
import { handleSpeakerEmailReview } from "./speaker-email-review.ts";
import {
  handleActivityList,
  recordSuccessfulActivity,
  shouldRecordActivity,
} from "./activity-log.ts";
import {
  sendSpeakerReviewDigest,
  purgeSpeakerReviewDigests,
  speakerReviewDigestCron,
} from "./speaker-review-digest.ts";

import { handleTickets, maintainTickets } from "./tickets.ts";
const innerHandler = {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const archiveRedirect = getArchiveRedirect(url);
    if (archiveRedirect) return Response.redirect(archiveRedirect, 308);
    const emailReview = await handleSpeakerEmailReview(request, env);
    if (emailReview) return emailReview;
    const feedPath = url.pathname.replace(/^\/2026(?=\/event\.)/u, "");
    if (feedPath === "/event.json" || feedPath === "/event.schema.json") {
      return handleEventFeed(
        new Request(new URL(feedPath + url.search, url.origin), request),
        env,
      );
    }
    const isAdminProtected = isAdminProtectedPath(url.pathname);
    const isSpeakerSlideExport = isSpeakerSlideExportPath(url.pathname);
    const isSpeakerDinnerPrivate = isSpeakerDinnerPath(url.pathname);
    const isSpeakerWorkspacePrivate = isSpeakerWorkspacePath(url.pathname);

    if (url.pathname.startsWith("/media/talks/")) {
      try {
        return (
          (await servePublishedSlides(request, env)) ??
          new Response("Slides not found.", {
            status: 404,
            headers: { "cache-control": "no-store" },
          })
        );
      } catch {
        console.error(
          JSON.stringify({
            message: "Published slides unavailable",
            pathname: url.pathname,
          }),
        );
        return new Response("Slides temporarily unavailable.", {
          status: 503,
          headers: { "cache-control": "no-store", "retry-after": "60" },
        });
      }
    }

    try {
      const canonicalPhotoResponse = await serveCanonicalSpeakerPhoto(
        request,
        env,
      );

      if (canonicalPhotoResponse) return canonicalPhotoResponse;
    } catch (error) {
      console.error("canonical_speaker_photo_error", {
        error: error instanceof Error ? error.message : String(error),
        pathname: url.pathname,
      });
      return new Response("Speaker photo temporarily unavailable.", {
        status: 503,
        headers: { "cache-control": "no-store", "retry-after": "60" },
      });
    }

    if (isInternalAdminSlidesPath(url.pathname)) {
      return new Response("Not found.", {
        status: 404,
        headers: {
          "cache-control": "no-store",
          "content-type": "text/plain; charset=utf-8",
          "x-robots-tag": "noindex, nofollow, noarchive",
        },
      });
    }

    if (url.pathname === "/admin") {
      return Response.redirect(`${url.origin}/admin/`, 308);
    }

    if (url.pathname === "/speaker") {
      return withSpeakerWorkspaceSecurityHeaders(
        Response.redirect(`${url.origin}/speaker/`, 308),
      );
    }

    const adminAuthResponse = await handleAdminAuthRequest(request, env);

    if (adminAuthResponse) return adminAuthResponse;

    if (isAdminProtected) {
      const unauthorizedResponse = await requireAdmin(request, env);

      if (unauthorizedResponse) return unauthorizedResponse;
    }

    if (isSpeakerSlideExport) {
      const unauthorizedResponse = await requireSlideExportAccess(request, env);
      if (unauthorizedResponse) return unauthorizedResponse;
    }

    const eventPhotosResponse = await handleEventPhotos(request, env, ctx);
    if (eventPhotosResponse) return eventPhotosResponse;

    const introVideoResponse = await handleIntroVideoRequest(request, env);
    if (introVideoResponse) return introVideoResponse;

    const socialRenderResponse = await handleSocialRenderRequest(
      request,
      env,
      ctx,
    );

    if (socialRenderResponse)
      return withAdminSecurityHeaders(socialRenderResponse);

    const promotionManifestResponse =
      await handleSpeakerPromotionManifestRequest(request, env);

    if (promotionManifestResponse)
      return withAdminSecurityHeaders(promotionManifestResponse);

    const messageResponse = await handleAttendeeMessages(request, env);
    if (messageResponse)
      return isAdminProtected
        ? withAdminSecurityHeaders(messageResponse)
        : messageResponse;
    const newsletterEnv = sharedEnvironment(env);
    const newsletterResponse = await handleNewsletterRequest(
      request,
      newsletterEnv,
    );
    if (newsletterResponse) {
      if (
        request.method === "POST" &&
        newsletterResponse.ok &&
        [
          "/api/newsletter/confirm",
          "/api/newsletter/unsubscribe",
          "/api/admin/newsletter",
        ].includes(url.pathname)
      )
        ctx.waitUntil(runMailrelaySync(newsletterEnv));
      return isAdminProtected
        ? withAdminSecurityHeaders(newsletterResponse)
        : newsletterResponse;
    }
    if (url.pathname === "/api/admin/publication-queue")
      return handlePublicationQueue(request, env);
    const attendeeResponse = await handleAttendeesRequest(request, env);
    if (attendeeResponse) return attendeeResponse;
    if (url.pathname === "/api/admin/attendees/catering")
      return handleAttendeeCatering(request, env);

    const qaResponse = await handleQaRequest(request, env);
    if (qaResponse) return qaResponse;

    if (
      url.pathname === "/api/admin/change-history" ||
      url.pathname === "/api/admin/activity"
    ) {
      return handleActivityList(request, env);
    }

    const speakerWorkspaceResponse = await handleSpeakerWorkspaceRequest(
      request,
      env,
      ctx,
    );

    if (speakerWorkspaceResponse) return speakerWorkspaceResponse;
    if (url.pathname === "/api/admin/schedule")
      return handleScheduleOrder(request, env);

    if (
      url.pathname === "/api/admin/volunteers" ||
      url.pathname.startsWith("/api/admin/volunteers/")
    ) {
      return handleVolunteersRequest(request, env);
    }

    if (url.pathname === "/api/admin/organizers")
      return handleOrganizers(request, env);
    if (url.pathname === "/api/admin/badges")
      return handleBadgeWorkspace(request, env);

    const adminSlideRedirect = getAdminSlideRedirect(url);

    if (adminSlideRedirect) {
      return withAdminSecurityHeaders(
        Response.redirect(adminSlideRedirect, 308),
      );
    }

    if (url.pathname === "/api/admin/interests") {
      if (request.method === "DELETE") {
        const forbiddenResponse = requireAdminAction(
          request,
          "empty-interest-list",
        );
        if (forbiddenResponse) return forbiddenResponse;
        return withAdminSecurityHeaders(await emptyInterestList(request, env));
      }
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const [contacts, version] = await Promise.all([
        readInterestContacts(env),
        readInterestListVersion(env),
      ]);

      return jsonResponse({ contacts, count: contacts.length, version }, 200, {
        "cache-control": "no-store",
      });
    }

    if (url.pathname === "/api/admin/interests.csv") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const contacts = await readInterestContacts(env);

      return new Response(formatContactsCsv(contacts), {
        headers: {
          "cache-control": "no-store",
          "content-disposition": 'attachment; filename="sdlcai-interests.csv"',
          "content-type": "text/csv; charset=utf-8",
        },
      });
    }

    if (url.pathname === "/api/admin/poster-proposals") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const proposals = await readPosterProposals(env);

      return jsonResponse({ proposals, count: proposals.length }, 200, {
        "cache-control": "no-store",
      });
    }

    if (url.pathname === "/api/admin/poster-proposals.csv") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const proposals = await readPosterProposals(env);

      return new Response(formatPosterProposalsCsv(proposals), {
        headers: {
          "cache-control": "no-store",
          "content-disposition":
            'attachment; filename="sdlcai-poster-proposals.csv"',
          "content-type": "text/csv; charset=utf-8",
        },
      });
    }

    if (url.pathname === "/api/admin/poster-proposals/status") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const forbiddenResponse = requireAdminAction(
        request,
        "update-poster-status",
      );

      if (forbiddenResponse) return forbiddenResponse;

      return handlePosterProposalStatus(request, env);
    }

    if (url.pathname === "/api/admin/speaker-dinner") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const [speakers, sharedResponses, sharedInvite] = await Promise.all([
        readSpeakerDinnerAdminItems(env),
        readSpeakerDinnerSharedAdminItems(env),
        readSpeakerDinnerSharedInvite(request, env),
      ]);

      return withAdminSecurityHeaders(
        jsonResponse({
          count: speakers.length + sharedResponses.length,
          catering: await readDinnerCatering(env, [
            ...speakers,
            ...sharedResponses,
          ]),
          shared_invite_active: sharedInvite.active,
          shared_invite_url: sharedInvite.invite_url,
          shared_responses: sharedResponses,
          speakers,
        }),
      );
    }

    if (url.pathname === "/api/admin/speaker-dinner.csv") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const [speakers, sharedResponses] = await Promise.all([
        readSpeakerDinnerAdminItems(env),
        readSpeakerDinnerSharedAdminItems(env),
      ]);

      return withAdminSecurityHeaders(
        new Response(
          formatSpeakerDinnerCsv(
            speakers,
            sharedResponses,
            (await readDinnerCatering(env, [...speakers, ...sharedResponses]))
              .reviews,
          ),
          {
            headers: {
              "content-disposition":
                'attachment; filename="sdlcai-speaker-dinner-caterer.csv"',
              "content-type": "text/csv; charset=utf-8",
            },
          },
        ),
      );
    }

    if (url.pathname === "/api/admin/speaker-dinner/attendance") {
      if (request.method !== "POST")
        return jsonResponse({ error: "Method not allowed" }, 405);
      const forbiddenResponse = requireAdminAction(
        request,
        "manage-speaker-dinner-attendance",
      );
      if (forbiddenResponse) return forbiddenResponse;
      return withAdminSecurityHeaders(
        await handleAdminSpeakerDinnerAttendance(request, env),
      );
    }

    if (url.pathname === "/api/admin/speaker-dinner/diet-review")
      return handleDinnerDietReview(request, env);

    if (url.pathname === "/api/admin/speaker-dinner/invite") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const forbiddenResponse = requireAdminAction(
        request,
        "rotate-speaker-dinner-invite",
      );

      if (forbiddenResponse) return forbiddenResponse;

      return withAdminSecurityHeaders(
        await handleSpeakerDinnerInvite(request, env),
      );
    }

    if (url.pathname === "/api/admin/speaker-dinner/shared-invite") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const forbiddenResponse = requireAdminAction(
        request,
        "rotate-speaker-dinner-shared-invite",
      );

      if (forbiddenResponse) return forbiddenResponse;

      return withAdminSecurityHeaders(
        await handleSpeakerDinnerSharedInvite(request, env),
      );
    }

    if (url.pathname === "/api/admin/speaker-dinner/guests") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }
      const forbiddenResponse = requireAdminAction(request, "add-dinner-guest");
      if (forbiddenResponse) return forbiddenResponse;
      return withAdminSecurityHeaders(
        await handleAdminDinnerGuest(request, env),
      );
    }

    if (url.pathname === "/api/admin/speaker-dinner/guest-email") {
      if (request.method !== "PUT")
        return jsonResponse({ error: "Method not allowed" }, 405);
      const forbiddenResponse = requireAdminAction(
        request,
        "manage-dinner-guest-email",
      );
      if (forbiddenResponse) return forbiddenResponse;
      return withAdminSecurityHeaders(
        await handleAdminDinnerGuestEmail(request, env),
      );
    }

    if (url.pathname === "/api/admin/speaker-dinner/purge") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const forbiddenResponse = requireAdminAction(
        request,
        "purge-speaker-dinner-data",
      );

      if (forbiddenResponse) return forbiddenResponse;

      return withAdminSecurityHeaders(
        await handleSpeakerDinnerPurge(request, env),
      );
    }

    if (url.pathname === "/api/interest") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      return handleInterest(request, env);
    }

    if (url.pathname === "/api/poster-proposals") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      return handlePosterProposal(request, env);
    }

    if (url.pathname === "/api/speaker-dinner") {
      if (request.method === "GET") {
        return withSpeakerDinnerSecurityHeaders(
          await handleSpeakerDinnerStatus(request, env),
        );
      }

      if (request.method === "POST") {
        return withSpeakerDinnerSecurityHeaders(
          await handleSpeakerDinnerResponse(request, env),
        );
      }

      return withSpeakerDinnerSecurityHeaders(
        jsonResponse({ error: "Method not allowed" }, 405),
      );
    }

    if (url.pathname === "/api/speaker-dinner/shared") {
      if (request.method === "GET") {
        return withSpeakerDinnerSecurityHeaders(
          await handleSpeakerDinnerSharedStatus(request, env),
        );
      }

      if (request.method === "POST") {
        return withSpeakerDinnerSecurityHeaders(
          await handleSpeakerDinnerSharedResponse(request, env),
        );
      }

      return withSpeakerDinnerSecurityHeaders(
        jsonResponse({ error: "Method not allowed" }, 405),
      );
    }

    if (url.pathname === "/calendar.ics") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      return calendarResponse();
    }

    const feedbackResponse = await handleFeedbackRequest(request, env);
    if (feedbackResponse) return feedbackResponse;

    const assetUrl =
      url.pathname === "/admin/" && env !== sharedEnvironment(env)
        ? new URL("/admin/event-workspace/", url)
        : url;
    const assetRequest = getAssetRequest(
      new Request(assetUrl, request),
      assetUrl,
    );
    let response = await env.ASSETS.fetch(assetRequest);

    if (response.status === 404 && acceptsHtml(request)) {
      response = await serveNotFound(request, env, response);
    } else if (response.headers.get("content-type")?.includes("text/html")) {
      response = await injectRuntimeConfig(response, env);
    }

    if (
      response.ok &&
      request.method !== "HEAD" &&
      isCanonicalPublicHtmlPath(url.pathname)
    ) {
      try {
        const [records, schedule, slides] = await Promise.all([
          readPublicCanonicalSpeakers(env),
          readScheduleOrder(env),
          url.pathname === "/2026/schedule/" ||
          isTalkPreviewHtmlPath(url.pathname) ||
          isPublishedTalkHtmlPath(url.pathname)
            ? readPublishedSlideLinks(env)
            : Promise.resolve(new Map<string, PublishedSlideLink[]>()),
        ]);
        response = await applyCanonicalContentToResponse(
          response.clone(),
          records,
          { private: isAdminProtected, schedule, slides },
        );
      } catch (error) {
        console.error("canonical_public_content_fallback", {
          error: error instanceof Error ? error.message : String(error),
          pathname: url.pathname,
        });
        const headers = new Headers(response.headers);
        headers.set("cache-control", "no-store");
        headers.set("x-sdlcai-content-source", "bundled-fallback");
        response = new Response(response.body, {
          headers,
          status: response.status,
          statusText: response.statusText,
        });
      }
    }

    if (url.pathname === "/2026/" && response.ok && request.method !== "HEAD") {
      try {
        response = await applyOrganizers(response.clone(), env);
      } catch {
        response = new Response(response.body, {
          status: response.status,
          headers: response.headers,
        });
        response.headers.set("cache-control", "no-store");
      }
    }
    if (isAdminProtected) {
      return withAdminSecurityHeaders(
        await establishAdminSessionForBasicAuth(request, env, response),
      );
    }

    if (isSpeakerDinnerPrivate) {
      return withSpeakerDinnerSecurityHeaders(response);
    }

    if (isSpeakerWorkspacePrivate) {
      return withSpeakerWorkspaceSecurityHeaders(response);
    }

    if (
      url.pathname.startsWith("/subscribe/") ||
      url.pathname === "/event-email/unsubscribe/"
    )
      return privateMailResponse(response);
    if (url.pathname.startsWith("/feedback/"))
      return privateFeedbackResponse(response);
    return withStaticAssetCache(response, url);
  },

  async scheduled(
    controller: ScheduledController,
    root: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    // Shared consent/provider state is maintained exactly once, independently of editions.
    if (controller.cron === speakerReviewDigestCron)
      ctx.waitUntil(runMailrelaySync(root, 10));
    else {
      ctx.waitUntil(purgeNewsletterData(root));
      if (root.INTEREST_BACKUPS)
        ctx.waitUntil(backupMailingData(root, "shared"));
    }
    for (const workspace of eventWorkspaces(root)) {
      const env = await eventEnvironment(root, workspace);
      if (workspace.ticketing) ctx.waitUntil(maintainTickets(env));
      if (controller.cron === speakerReviewDigestCron) {
        ctx.waitUntil(
          sendPosterReviewDigest(env, new Date(controller.scheduledTime)),
        );
        ctx.waitUntil(
          sendDataChangeDigest(env, new Date(controller.scheduledTime)),
        );
        ctx.waitUntil(
          sendSpeakerReviewDigest(env, new Date(controller.scheduledTime)),
        );
        continue;
      }
      // The hourly digest must not repeat the existing daily backups and cleanup.
      if (env.INTEREST_BACKUPS) {
        ctx.waitUntil(backupInterests(env));
        ctx.waitUntil(backupPosterProposals(env));
        ctx.waitUntil(backupCanonicalSpeakerContent(env));
        if (!workspace.ticketing) ctx.waitUntil(backupAttendees(env));
        ctx.waitUntil(backupPublicationQueue(env));
        ctx.waitUntil(backupEventPhotoReviews(env));
        if (!workspace.ticketing)
          ctx.waitUntil(backupMailingData(env, "event"));
        ctx.waitUntil(backupSpeakerReceipts(env));
      }

      if (shouldPurgeSpeakerDinnerData(env)) {
        ctx.waitUntil(purgeSpeakerDinnerData(env));
      }

      ctx.waitUntil(purgeExpiredSpeakerWorkspaceData(env));
      ctx.waitUntil(purgeExpiredFeedback(env));
      ctx.waitUntil(purgeSpeakerReviewDigests(env));
    }
  },
} satisfies ExportedHandler<Env>;

export default {
  ...innerHandler,
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const originalRequest = request;
    const url = new URL(request.url);
    const parsed = parseEventPath(url.pathname);
    let events;
    try {
      events = eventWorkspaces(env);
    } catch {
      return new Response("Event configuration is unavailable.", {
        status: 503,
        headers: { "cache-control": "no-store" },
      });
    }
    const shared =
      (!parsed && ["/admin", "/admin/"].includes(url.pathname)) ||
      !isEventPath(parsed?.path ?? url.pathname);
    const workspace = parsed
      ? events.find((item) => item.id === parsed.id)
      : shared
        ? null
        : events.find((item) => item.id === "2026");
    if (url.pathname === "/admin/events")
      return Response.redirect(`${url.origin}/admin/events/${url.search}`, 308);
    if (
      (url.pathname.startsWith("/events/") ||
        (url.pathname.startsWith("/admin/events/") &&
          url.pathname !== "/admin/events/")) &&
      (!parsed || !workspace)
    )
      return new Response("Event not found.", {
        status: 404,
        headers: { "cache-control": "no-store" },
      });
    if (parsed) {
      const localPath = parsed.path === "/" ? "/admin/" : parsed.path;
      if (isEventPath(localPath) && localPath.startsWith("/admin")) {
        const canonical = eventPath(localPath, parsed.id);
        if (canonical !== url.pathname)
          return Response.redirect(
            `${url.origin}${canonical}${url.search}`,
            308,
          );
      }
      if (
        !isEventPath(parsed.path) &&
        !/^\/(?:api\/(?:admin\/newsletter|newsletter\/)|admin\/newsletter\/)/u.test(
          parsed.path,
        )
      )
        return new Response("Not found.", { status: 404 });
      if (isAdminProtectedPath(url.pathname)) {
        const denied = await requireAdmin(originalRequest, env);
        if (denied) return denied;
      }
      if (workspace && !eventRouteAvailable(parsed.path, workspace))
        return withAdminSecurityHeaders(
          new Response("This workspace has no content for this event.", {
            status: 404,
          }),
        );
      url.pathname = parsed.path;
      request = eventRequest(request, url, parsed.id);
    }
    if (workspace && !shared && parsed) {
      try {
        env = await eventEnvironment(env, workspace);
      } catch {
        return withAdminSecurityHeaders(
          new Response("Event storage is unavailable.", { status: 503 }),
        );
      }
    }
    if (
      parsed &&
      workspace?.ticketing &&
      /^\/(?:tickets\/|admin\/tickets\/|api\/(?:admin\/)?tickets(?:\/webhook)?)$/u.test(
        parsed.path,
      )
    ) {
      return handleTickets(request, env, ctx);
    }
    const audit = shouldRecordActivity(request);
    const bodyRequest =
      audit &&
      request.headers.get("content-type")?.startsWith("application/json") &&
      Number(request.headers.get("content-length") ?? 0) <= 65536
        ? request.clone()
        : null;
    const response = await innerHandler.fetch(request, env, ctx);
    if (
      url.pathname === "/exchange/" &&
      events.some((e) => e.id === "exchange" && e.ticketing) &&
      response.ok &&
      request.method === "GET"
    ) {
      return new HTMLRewriter()
        .on('main a[href="/subscribe/"]', {
          element(element) {
            element.before(
              '<a class="mt-5 mr-5 inline-flex min-h-11 items-center border border-ink bg-ink px-5 font-bold text-paper" href="/events/exchange/tickets/">Tickets &amp; sponsors →</a>',
              { html: true },
            );
          },
        })
        .transform(response);
    }
    if (audit) {
      try {
        await recordSuccessfulActivity(request, bodyRequest, response, env);
      } catch (error) {
        console.error("activity_log_write_failed", {
          error: error instanceof Error ? error.message : String(error),
          pathname: new URL(request.url).pathname,
        });
      }
    }
    const adminHtml =
      isAdminProtectedPath(url.pathname) &&
      !url.pathname.startsWith("/api/") &&
      response.headers.get("content-type")?.includes("text/html");
    return parsed || adminHtml
      ? eventResponse(
          response,
          originalRequest,
          events,
          shared ? null : currentEvent(env),
          Boolean(parsed),
        )
      : response;
  },
} satisfies ExportedHandler<Env>;
